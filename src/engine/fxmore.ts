import { curve, HUES, table, TABLE } from '../core/filters'
import type { GL, Tex, Uni } from './gl'
import type { Val } from '../core/types'
import { blur, COLOR, out, RUN, type FxCtx, type Run } from './fxrun'

const N = (v: Val) => v as number,
  V = (v: Val) => v as number[],
  rad = (d: Val) => ((d as number) * Math.PI) / 180,
  pc = (v: Val) => V(v).map(x => x / 100)

/** Small tables on the graphics chip, kept while they're in use. */
const kept = new WeakMap<GL, Map<string, Tex>>()
function lut(g: GL, key: string, w: number, h: number, px: () => Uint8ClampedArray<ArrayBuffer>): Tex {
  let m = kept.get(g)
  if (!m) kept.set(g, (m = new Map()))
  let t = m.get(key)
  if (t) {
    m.delete(key)
    m.set(key, t)
    return t
  }
  t = g.upload(new ImageData(px(), w, h), w, h)
  m.set(key, t)
  if (m.size > 40) {
    const [k, old] = m.entries().next().value!
    m.delete(k)
    g.del(old)
  }
  return t
}

const FILTER = COLOR(
  `float b=c.b*float(${TABLE.n - 1}),b0=min(floor(b),float(${TABLE.n - 2})); vec2 k=vec2((c.r*float(${TABLE.n - 1})+.5)/float(${TABLE.w}),(c.g*float(${TABLE.n - 1})+.5)/float(${TABLE.h}));
  vec3 z=mix(textureLod(lut,k+vec2(b0/float(${TABLE.n}),0.),0.).rgb,textureLod(lut,k+vec2((b0+1.)/float(${TABLE.n}),0.),0.).rgb,b-b0); c=mix(c,z,amt);`,
  'uniform sampler2D lut; uniform float amt;',
)
/** A filter that's a color table. */
const filter = (c: FxCtx, i: Tex, n: number, amt: number) =>
  out(c, i, FILTER, { lut: lut(c.g, 'f' + n, TABLE.w, TABLE.h, () => table(n)), amt })

const ADJUST = COLOR(
  `
  if(ex!=0.) c=pow(pow(c,vec3(2.2))*exp2(ex*1.6),vec3(1./2.2)); c+=br*.35*(1.-abs(c-.5)*.8);
  c*=vec3(1.+.3*tp.x,1.-.25*tp.y,1.-.3*tp.x)*vec3(1.+.1*tp.y,1.,1.+.1*tp.y);
  if(hu!=0.){ vec3 h=rgb2hsl(clamp(c,0.,1.)); h.x=fract(h.x+hu*.5); c=hsl2rgb(h); }
  float l=luma(c); c+=hs.x*.5*smoothstep(.35,1.,l)*(1.-abs(l-.75)*.6)*.6; c+=hs.y*.5*(1.-smoothstep(0.,.6,l))*smoothstep(-.05,.25,l)*.7;
  c+=wb.x*.4*smoothstep(.55,1.05,l); c+=wb.y*.3*(1.-smoothstep(0.,wb.y>0.?.55:.35,l));
  if(bi!=0.){ float d=1.-smoothstep(.0,.7,l),u=smoothstep(.45,1.,l); c+=c*bi*(.55*d-.18*u)+bi*.05*d; c=mix(c,c*c*(3.-2.*c),max(bi,0.)*.22); }
  c=(c-.5)*(1.+con)+.5; l=luma(c); float sa=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=mix(vec3(l),c,max(0.,1.+st.y+st.x*(1.-clamp(sa,0.,1.))+max(bi,0.)*.15));
  if(fa>0.) c=mix(c,mix(vec3(luma(c)),c,.72)*.74+.17,fa);
  if(gr>0.){ vec2 q2=floor(uv*ls/1.6)+floor(time*24.)*1.37; c+=(h21(q2)-.5)*gr*.5*(1.-.5*luma(c)); }
  if(vi!=0.){ float d=length((uv-.5)*1.414); float v=smoothstep(.35,1.05,d)*vi; c=v>0.?c*(1.-v):c-v*(1.-c); }`,
  'uniform vec2 tp,hs,wb,st,ls; uniform float con,ex,br,bi,fa,gr,vi,hu;',
)
const DETAIL = `uniform sampler2D A,B; uniform float cl,sh; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; if(cl!=0.){ vec3 a=un(textureLod(A,uv,0.)).rgb; float l=luma(c),d=l-luma(a); c+=d*cl*1.3*(1.-abs(l-.5)*1.2); } if(sh>0.){ vec3 b=un(textureLod(B,uv,0.)).rgb; c+=(c-b)*sh; } o=vec4(clamp(c,0.,1.)*q.a,q.a); }`

const over = (body: string, uni = '') =>
  `${uni} void main(){ vec4 c=textureLod(tex,uv,0.); vec3 L=vec3(0); ${body} o=vec4(min(c.rgb+L*c.a,vec3(c.a)),c.a); }`
const near = (x: number) => Math.min(1, x)
const SPLIT: [number, number][] = [
  [2, 1],
  [1, 2],
  [1, 3],
  [3, 1],
  [2, 2],
  [2, 3],
  [3, 3],
]

/** Everything that can be drawn: the ones in fxrun.ts, and these on top. */
export const MORE: Record<string, Run> = {
  ...RUN,
  look: (c, i, p) => (N(p.look) > 7 ? filter(c, i, Math.round(N(p.look)), N(p.amt) / 100) : RUN.look(c, i, p)),
  grade(c, i, p) {
    let src = i
    const cl = N(p.cla) / 100,
      sh = N(p.shp) / 100
    if (cl || sh > 0) {
      const A = cl ? blur(c, i, 28 * c.s, 28 * c.s) : null,
        B = sh > 0 ? blur(c, i, 1.8 * c.s, 1.8 * c.s) : null
      src = out(c, i, DETAIL, { A: A ?? i, B: B ?? i, cl, sh: sh * 2.2 })
      for (const t of [A, B]) if (t) c.g.free(t)
    }
    const r = out(c, src, ADJUST, {
      tp: [N(p.temp) / 100, N(p.tint) / 100],
      hs: [N(p.hi) / 100, N(p.sh) / 100],
      wb: [N(p.wh) / 100, N(p.bl) / 100],
      st: [N(p.vib) / 100, N(p.sat) / 100],
      ls: [c.w, c.h],
      con: N(p.con) / 100,
      ex: N(p.exp) / 100,
      br: N(p.bri) / 100,
      bi: N(p.brl) / 100,
      fa: N(p.fade) / 100,
      gr: N(p.gr) / 100,
      vi: N(p.vig) / 100,
      hu: N(p.hue) / 100,
    })
    if (src !== i) c.g.free(src as ReturnType<typeof blur>)
    return r
  },
  hslx(c, i, p) {
    const u: Record<string, Uni> = {}
    HUES.forEach(([k], j) => {
      u['k' + j] = [N(p[k + 'h']) / 100, N(p[k + 's']) / 100, N(p[k + 'l']) / 100]
    })
    // each color shares what's between it and the next one, so there are no edges
    const at = HUES.map(h => h[2]),
      w = HUES.map((_, j) => {
        const a = at[j],
          n = (at[(j + 1) % 8] - a + 360) % 360,
          b = (a - at[(j + 7) % 8] + 360) % 360
        return `{ float d=mod(H-${a}.+540.,360.)-180.; float w=d>=0.?1.-smoothstep(0.,${n}.,d):1.-smoothstep(0.,${b}.,-d); v+=w*k${j}; }`
      }).join(' ')
    return out(
      c,
      i,
      COLOR(
        `vec3 h=rgb2hsl(c); float H=h.x*360.; vec3 v=vec3(0); ${w} float C=smoothstep(.02,.2,max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b))); h.x=fract(h.x+v.x*C*.1); h.y=clamp(h.y*(1.+v.y*C),0.,1.); vec3 z=hsl2rgb(h); float q3=v.z*C*.55; c=q3>0.?mix(z,1.-(1.-z)*(1.-z),q3):z*(1.+q3);`,
        HUES.map((_, j) => `uniform vec3 k${j};`).join(''),
      ),
      u,
    )
  },
  curves(c, i, p) {
    const y = ['m', 'r', 'g', 'b'].map(k => [0, 1, 2, 3, 4].map(j => N(p[k + j]) / 100)),
      key =
        'c' +
        y
          .flat()
          .map(v => v.toFixed(3))
          .join()
    return out(
      c,
      i,
      COLOR(
        `for(int k=0;k<1;k++){ vec3 x=(c*255.+.5)/256.; c=vec3(textureLod(lut,vec2(x.r,.5),0.).r,textureLod(lut,vec2(x.g,.5),0.).g,textureLod(lut,vec2(x.b,.5),0.).b); }`,
        'uniform sampler2D lut;',
      ),
      {
        lut: lut(c.g, key, 256, 1, () => {
          const [m, ...ch] = y.map(curve),
            px = new Uint8ClampedArray(1024)
          for (let k = 0; k < 256; k++) {
            for (let q = 0; q < 3; q++) px[k * 4 + q] = Math.round(ch[q][Math.round(m[k] * 255)] * 255)
            px[k * 4 + 3] = 255
          }
          return px
        }),
      },
    )
  },
  // ---- retro
  oldfilm: (c, i, p) =>
    out(
      c,
      i,
      `uniform float k,sc,fl; uniform float asp; void main(){ float t=floor(time*16.); vec2 u=uv+vec2(h11(t)-.5,h11(t+9.)-.5)*.006*k; vec4 q=se(tex,u,1.); vec3 c=un(q).rgb; float l=luma(c); c=mix(c,mix(vec3(l),l*vec3(1.12,.98,.76)+vec3(.05,.03,0.),.75),k);
    c*=1.-fl*(h11(t*1.7)*.28); for(int j=0;j<4;j++){ float f=float(j),h=h11(t*.31+f*7.3); if(h>.55) continue; float x=h11(floor(time*3.)+f*3.1)+(h11(t+f)-.5)*.004; c+=(h>.28?1.:-1.)*sc*.35*(1.-smoothstep(.0,.0016,abs(uv.x-x)))*step(.25,vn(vec2(uv.y*4.,t+f))); }
    vec2 g=uv*vec2(asp,1.)*9.; vec2 I=floor(g+t*3.1); float h=h21(I); if(h>.93){ vec2 d=fract(g+t*3.1)-.5-(vec2(h21(I+3.),h21(I+5.))-.5)*.6; c-=sc*.8*(1.-smoothstep(.02,.05+.05*h21(I+8.),length(d*vec2(1.,.6+vn(d*20.+I))))); }
    float v=length((uv-.5)*vec2(1.25,1.25)); c*=1.-k*.75*smoothstep(.42,.86,v); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
      { k: N(p.amt) / 100, sc: N(p.dirt) / 100, fl: N(p.flick) / 100, asp: c.w / c.h },
    ),
  crt: (c, i, p) =>
    out(
      c,
      i,
      `uniform float cu,ln,gl; uniform vec2 ls; void main(){ vec2 d=uv*2.-1.; d*=1.+cu*.22*vec2(d.y*d.y,d.x*d.x); vec2 u=d*.5+.5; vec4 q=se(tex,u,0.); vec2 e=vec2(.0016,0.); q.r=se(tex,u+e,0.).r; q.b=se(tex,u-e,0.).b; float z=max(ls.x,ls.y)/540.; float y=uv.y*ls.y/z; q.rgb*=1.-ln*(.5+.5*sin(y*PI*.72))*.55; float m=mod(floor(uv.x*ls.x/z*1.1),3.); q.rgb*=1.+gl*.35*(m<.5?vec3(1.,-.4,-.4):m<1.5?vec3(-.4,1.,-.4):vec3(-.4,-.4,1.)); q.rgb*=1.+.16*ln; float b=fract(uv.y*.5-time*.09); q.rgb+=.05*smoothstep(.9,1.,b)*q.a; q.rgb*=1.-.45*cu*dot(d,d)*.4; o=vec4(min(q.rgb,vec3(q.a)),q.a); }`,
      { cu: N(p.curve) / 100, ln: N(p.lines) / 100, gl: N(p.mask) / 100, ls: [c.w, c.h] },
    ),
  camcorder: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float k,m,ds; uniform vec2 ls; float box(vec2 q,vec2 a,vec2 b){ vec2 d=max(a-q,q-b); return 1.-smoothstep(-.5,.5,max(d.x,d.y)); }
    void main(){ vec4 c=textureLod(tex,uv,0.); float z=min(ls.x,ls.y)/360.; vec2 q=uv*ls/z,L=ls/z; float w=2.4,g=m,n=26.,a=0.; vec2 e=min(q,L-q); a=max(box(e,vec2(g,g),vec2(g+n,g+w)),box(e,vec2(g,g),vec2(g+w,g+n))); vec2 h=abs(q-L*.5); a=max(a,max(box(h,vec2(-1.,-1.),vec2(10.,.7)),box(h,vec2(-1.,-1.),vec2(.7,10.)))*.8);
      vec2 r=q-vec2(g+18.,g+20.); float dot1=(1.-smoothstep(5.,6.2,length(r)))*step(fract(time),.6)*ds; vec2 b=q-vec2(L.x-g-44.,g+14.); float bt=max(box(b,vec2(0.),vec2(26.,12.))-box(b,vec2(1.8),vec2(24.2,10.2)),box(b,vec2(26.5,3.5),vec2(29.,8.5))); bt=max(bt,box(b,vec2(3.5),vec2(9.,8.5))); bt=max(bt,box(b,vec2(10.5,3.5),vec2(16.,8.5))); a=max(a,bt);
      vec3 z2=mix(c.rgb,col,a*k); z2=mix(z2,vec3(1.,.16,.14),dot1*k); float A=max(c.a,max(a,dot1)*k); o=vec4(z2,A); }`,
      { col: V(p.color), k: N(p.op) / 100, m: N(p.margin), ds: p.dot as boolean, ls: [c.w, c.h] },
    ),
  // ---- weather and particles
  rain: (c, i, p) =>
    out(
      c,
      i,
      over(
        `for(int j=0;j<5;j++){ float f=float(j),z=mix(14.,34.,f/4.); vec2 q=uv*vec2(asp,1.); q.x+=q.y*a; q.x*=z; float col=floor(q.x); float r=h11(col+f*37.); float y=q.y*(1.6+f*.35)-time*sp*(2.4+r*1.2)*(1.-f*.09)+r*17.; float I=floor(y),h=h21(vec2(col,I+f*11.)); if(h>n) continue; float v=fract(y),x=abs(fract(q.x)-.5); L+=vec3(.75,.85,1.)*(1.-smoothstep(.0,.055+.02*f,x))*smoothstep(0.,.25,v)*(1.-smoothstep(.25,.3+len,v))*(.5-.06*f); }`,
        'uniform float n,sp,len,a,asp;',
      ),
      { n: N(p.amt) / 100, sp: N(p.speed), len: 0.1 + (0.6 * N(p.len)) / 100, a: Math.tan(rad(p.angle)), asp: c.w / c.h },
    ),
  fog: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float k,sp,h,asp; void main(){ vec4 c=textureLod(tex,uv,0.); vec2 q=uv*vec2(asp,1.); float a=fbm(q*2.1+vec2(time*sp*.12,time*sp*.03)),b=fbm(q*4.3-vec2(time*sp*.17,-a)); float f=smoothstep(.18,.95,a*.65+b*.55)*smoothstep(1.-h*1.25,1.-h*1.25+.75,uv.y); c.rgb=mix(c.rgb,col*c.a,clamp(f*k*1.35,0.,1.)); o=c; }`,
      { col: V(p.color), k: N(p.amt) / 100, sp: N(p.speed), h: N(p.h) / 100, asp: c.w / c.h },
    ),
  embers: (c, i, p) =>
    out(
      c,
      i,
      over(
        `for(int j=0;j<5;j++){ float f=float(j),z=(5.+f*3.2)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y+=time*sp*(1.1+f*.22); q.x+=sin(q.y*.9+f*2.)*.35+f*3.7; vec2 I=floor(q); float h=h21(I+f*19.); if(h>n) continue; float h2=h21(I*1.7+f); vec2 d=q-I-vec2(.3+.4*h2,.3+.4*h21(I+7.)); float r=length(d*vec2(1.,.75)); float tw=.55+.45*sin(time*(5.+9.*h2)+h2*40.); L+=(col*exp(-r*r*(180.-50.*h2))*1.7+col*col*exp(-r*r*28.)*.35)*tw*smoothstep(.0,.5,uv.y+.15); }`,
        'uniform vec3 col; uniform float n,sz,sp,asp;',
      ),
      { col: V(p.color), n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), asp: c.w / c.h },
    ),
  sparkle: (c, i, p) =>
    out(
      c,
      i,
      over(
        `for(int j=0;j<4;j++){ float f=float(j),z=(4.+f*2.7)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z+f*5.7; vec2 I=floor(q); float T=time*sp*.8+h21(I+f*9.)*7.,K=floor(T),h=h21(I+K*3.1+f*13.); if(h>n) continue; vec2 ce=vec2(.3+.4*h21(I+K+2.),.3+.4*h21(I-K+4.)); vec2 at=(I+ce-f*5.7)/z/vec2(asp,1.); float g=on>.5?smoothstep(.55,.85,luma(textureLod(tex,clamp(at,0.,1.),0.).rgb)):1.; vec2 d=abs(q-I-ce); float a=sin(fract(T)*PI); a*=a; float r=.02+.02*h21(I+9.); float s1=r/(d.x*26.+r*.6)*exp(-d.y*9.)+r/(d.y*26.+r*.6)*exp(-d.x*9.)+exp(-dot(d,d)*300.); L+=col*min(s1,1.6)*a*g*smoothstep(.5,.2,max(d.x,d.y)); }`,
        'uniform vec3 col; uniform float n,sz,sp,on,asp;',
      ),
      { col: V(p.color), n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), on: p.bright as boolean, asp: c.w / c.h },
    ),
  bubbles: (c, i, p) =>
    out(
      c,
      i,
      over(
        `for(int j=0;j<4;j++){ float f=float(j),z=(2.6+f*1.9)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y+=time*sp*(.35+f*.09); q.x+=f*3.3+sin(time*.7+f)*.12; vec2 I=floor(q); float h=h21(I+f*17.); if(h>n) continue; float h2=h21(I+31.),R=.14+.2*h2; vec2 d=q-I-vec2(.5)-vec2(sin(time*1.1+h2*9.)*.1,0.); float r=length(d)/R; if(r>1.05) continue; float a=smoothstep(.72,1.,r)*(1.-smoothstep(1.,1.05,r)); vec3 rb=.5+.5*cos(6.3*(r*.5+d.x*1.6+h2)+vec3(0.,2.1,4.2)); L+=mix(vec3(1.),rb,.55)*a*.75+vec3(1.)*(1.-smoothstep(.0,.16,length(d/R-vec2(-.38,-.42))))*.85+.05; }`,
        'uniform float n,sz,sp,asp;',
      ),
      { n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), asp: c.w / c.h },
    ),
  bokehl: (c, i, p) =>
    out(
      c,
      i,
      over(
        `for(int j=0;j<4;j++){ float f=float(j),z=(2.+f*1.5)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z+vec2(time*sp*.09*(f-1.5),time*sp*.06)+f*4.1; vec2 I=floor(q); float h=h21(I+f*7.); if(h>n) continue; float h2=h21(I+13.); vec2 d=q-I-vec2(.35+.3*h2,.35+.3*h21(I+3.)); float R=.16+.17*h21(I+21.),r=length(d)/R; float tw=.45+.55*sin(time*(.6+h2)+h2*30.); L+=mix(A,B,h2)*(1.-smoothstep(.86,1.,r))*(.5+.5*smoothstep(.55,1.,r))*.42*tw; }`,
        'uniform vec3 A,B; uniform float n,sz,sp,asp;',
      ),
      { A: V(p.a), B: V(p.b), n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), asp: c.w / c.h },
    ),
  petals: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float n,sz,sp,w,asp; void main(){ vec4 c=textureLod(tex,uv,0.); for(int j=3;j>=0;j--){ float f=float(j),z=(4.2+f*2.4)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y-=time*sp*(.7+f*.1); q.x-=time*sp*w*(.8+f*.12)+f*5.1; vec2 I=floor(q); float h=h21(I+f*29.); if(h>n) continue; float h2=h21(I*1.3+f+5.); vec2 d=q-I-vec2(.5+.18*sin(time*1.3+h2*20.),.5); float a=time*(.8+h2*1.6)+h2*40.,co=cos(a),si=sin(a); d=mat2(co,si,-si,co)*d; d.y/=.35+.65*abs(sin(time*(.9+h2)+h2*17.)); float R=.15+.07*h2; d/=R; float e=length(vec2(d.x*(1.55-.45*d.y),d.y)); float m=1.-smoothstep(.93,1.02,e+max(0.,.35-abs(d.x)*3.)*smoothstep(.55,1.,d.y)); vec3 k=col*(.78+.3*h2+.16*d.y); c.rgb=mix(c.rgb,min(k,vec3(1))*c.a,m*(1.-f*.12)); } o=c; }`,
      { col: V(p.color), n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), w: N(p.wind), asp: c.w / c.h },
    ),
  // ---- light
  flare: (c, i, p) =>
    out(
      c,
      i,
      over(
        `vec2 A=vec2(asp,1.); vec2 u=(uv-.5)*A,P=(ce-.5)*A,d=u-P; float r=length(d),an=atan(d.y,d.x); L+=col*(.028/(r+.02)*.75+exp(-r*r*22.)*.5); L+=col*max(0.,.6+.4*sin(an*11.+3.)*sin(an*7.))*.02/(r+.06); L+=vec3(.55,.7,1.)*exp(-abs(d.y)*70.)*exp(-abs(d.x)*2.1)*.55; for(int j=0;j<6;j++){ float f=float(j); vec2 g=-P*(.35+f*.38)+P*.1; float R=.035+.05*h11(f+2.),q=length(u-g)/R; vec3 t=.5+.5*cos(f*1.9+vec3(0.,2.,4.)); L+=t*(1.-smoothstep(.85,1.,q))*(.35+.65*q*q)*.16; } float h=abs(length(u-P*.2)-.55); L+=(.5+.5*cos(h*90.+vec3(0.,2.1,4.2)))*exp(-h*60.)*.12; L*=k;`,
        'uniform vec3 col; uniform vec2 ce; uniform float k,asp;',
      ),
      { col: V(p.color), ce: pc(p.center), k: N(p.int), asp: c.w / c.h },
    ),
  rainbow: (c, i, p) =>
    out(
      c,
      i,
      over(
        `vec2 q=(uv-.5)*vec2(asp,1.); float x=dot(q,vec2(cos(a),sin(a)))+.12*sin(q.y*3.+time*sp)+(sp==0.?0.:sin(time*sp*.6)*.35)-of; float t=x/w; vec3 h=clamp(abs(mod(t*5.+vec3(5.,3.,1.),6.)-3.)-1.,0.,1.); L=h*smoothstep(0.,.18,t)*(1.-smoothstep(.82,1.,t))*k*(.6+.4*vn(q*3.+time*.2));`,
        'uniform float a,k,w,sp,of,asp;',
      ),
      { a: rad(p.angle), k: N(p.amt) / 100, w: N(p.w) / 100, sp: N(p.speed), of: N(p.pos) / 100, asp: c.w / c.h },
    ),
  scan: (c, i, p) =>
    out(
      c,
      i,
      over(
        `vec2 d=vec2(sin(a),-cos(a)); float x=dot(uv-.5,d)/(abs(d.x)+abs(d.y))+.5,q=fract(time*sp); float y=abs(x-mix(-.15,1.15,q)); vec2 e=1.5/res; float g=length(vec2(luma(textureLod(tex,uv+vec2(e.x,0.),0.).rgb)-luma(textureLod(tex,uv-vec2(e.x,0.),0.).rgb),luma(textureLod(tex,uv+vec2(0.,e.y),0.).rgb)-luma(textureLod(tex,uv-vec2(0.,e.y),0.).rgb))); L=col*k*(exp(-y*y/(w*w)*2.)*(.28+g*5.)+exp(-y*160.)*.8);`,
        'uniform vec3 col; uniform float a,sp,w,k;',
      ),
      { col: V(p.color), a: rad(p.angle), sp: N(p.speed), w: Math.max(0.01, N(p.w) / 100), k: N(p.int) },
    ),
  // ---- lens
  prism: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 d; uniform float k; void main(){ vec4 c=textureLod(tex,uv,0.); vec3 r=vec3(0),w=vec3(0); for(int j=-4;j<=4;j++){ float f=float(j)/4.; vec3 m=vec3(max(0.,f*1.4),max(0.,1.-abs(f)*1.5),max(0.,-f*1.4)); vec2 u=uv+d*f*(.35+length(uv-.5)*1.3); vec4 q=se(tex,u,2.); r+=q.rgb*m; w+=m; } r/=w; vec4 g=se(tex,uv+d*1.6,2.),h=se(tex,uv-d*1.6,2.); r=max(r,max(g.rgb*vec3(.5,.18,.32),h.rgb*vec3(.14,.34,.55))*k); o=vec4(min(r,vec3(max(c.a,max(g.a,h.a)))),max(c.a,max(g.a,h.a)*k)); }`,
      { d: [(Math.cos(rad(p.angle)) * N(p.amt)) / c.w, (Math.sin(rad(p.angle)) * N(p.amt)) / c.h], k: N(p.ghost) / 100 },
    ),
  double: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 d; uniform float k,z; void main(){ vec2 q=(uv-.5)*z+.5; vec4 a=se(tex,q+d,2.),b=se(tex,q-d,2.),c=se(tex,q,2.); o=mix(c,(a+b)*.5,k); }`,
      {
        d: [(Math.cos(c.t * N(p.speed) * 2.1) * N(p.amt)) / c.w, (Math.sin(c.t * N(p.speed) * 1.3) * N(p.amt) * 0.35) / c.h],
        k: N(p.mix) / 100,
        z: 1 + 0.015 * Math.sin(c.t * N(p.speed)),
      },
    ),
  soul: (c, i, p) => {
    const b = 60 / Math.max(1, N(p.bpm)),
      x = ((((c.ct - N(p.offset)) % b) + b) % b) / b
    return out(
      c,
      i,
      `uniform vec2 ce; uniform float z,k; void main(){ vec4 c=textureLod(tex,uv,0.); vec4 g=se(tex,(uv-ce)/z+ce,0.); o=c*(1.-g.a*k)+g*k; }`,
      { ce: pc(p.center), z: 1 + (N(p.size) / 100) * (1 - Math.pow(1 - x, 2)), k: (N(p.op) / 100) * Math.pow(1 - x, 1.4) },
    )
  },
  haze: (c, i, p) =>
    out(
      c,
      i,
      `uniform float k,z,sp,edge; uniform vec2 ls; void main(){ vec2 q=uv*ls/z; float a=fbm(q*vec2(1.,.45)+vec2(0.,time*sp*1.6)),b=fbm(q*vec2(1.3,.5)+vec2(7.,time*sp*2.1)); vec2 d=(vec2(a,b)-.47)*k/ls*vec2(2.,1.2)*smoothstep(-.1,.8,uv.y); o=se(tex,uv+d,edge); }`,
      { k: N(p.amp), z: Math.max(4, N(p.size)), sp: N(p.speed), edge: N(p.edge), ls: [c.w, c.h] },
    ),
  water: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float k,sp,tn,cs,asp; void main(){ vec2 q=uv*vec2(asp,1.); float t=time*sp; vec2 d=vec2(sin(q.y*9.+t*1.6)+sin(q.y*17.-t*2.1)*.5,cos(q.x*8.+t*1.3)+cos(q.x*15.+t*1.9)*.5)*k*.006; vec4 c=se(tex,uv+d,2.); vec2 p=q*5.; float w=0.; for(int j=0;j<3;j++){ float f=float(j); p+=vec2(sin(p.y*1.3+t*.8+f),cos(p.x*1.2-t*.7+f*2.))*.7; w+=1./(abs(sin(p.x+t*.4)+cos(p.y))*6.+.35); } float ca=pow(clamp(w/3.,0.,1.2),2.2)*cs; vec3 z=un(c).rgb; z=mix(z,z*col*1.5+col*.1,tn); z+=ca*mix(vec3(1.),col+.3,.4)*(1.-uv.y*.75); o=vec4(clamp(z,0.,1.)*c.a,c.a); }`,
      { col: V(p.color), k: N(p.amt) / 100, sp: N(p.speed), tn: N(p.tint) / 100, cs: N(p.caus) / 100, asp: c.w / c.h },
    ),
  // ---- screens
  split(c, i, p) {
    const [x, y] = SPLIT[N(p.kind)] ?? SPLIT[0],
      a = c.w / x / (c.h / y) / (c.w / c.h),
      z = 100 / Math.max(10, N(p.zoom))
    return out(
      c,
      i,
      `uniform vec2 n,k,ls; uniform float g,m; uniform vec3 col; void main(){ vec2 q=uv*n,I=min(floor(q),n-1.),f=q-I; if(m>.5){ if(mod(I.x,2.)>.5) f.x=1.-f.x; if(mod(I.y,2.)>.5) f.y=1.-f.y; } vec2 e=min(f,1.-f)*ls/n; vec4 c=se(tex,(f-.5)*k+.5,1.); float w=g<=0.?0.:1.-smoothstep(g*.5-.7,g*.5+.7,min((I.x<.5&&f.x<.5&&m<.5)||(I.x>n.x-1.5&&f.x>.5&&m<.5)?1e4:e.x,(I.y<.5&&f.y<.5&&m<.5)||(I.y>n.y-1.5&&f.y>.5&&m<.5)?1e4:e.y)); o=mix(c,vec4(col,1.),w); }`,
      { n: [x, y], k: [near(a) * z, near(1 / a) * z], g: N(p.gap), m: p.mirror as boolean, col: V(p.color), ls: [c.w, c.h] },
    )
  },
  bars: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float h,f; void main(){ vec4 c=textureLod(tex,uv,0.); float a=1.-smoothstep(h-f,h+f+1e-4,min(uv.y,1.-uv.y)); o=mix(c,vec4(col,1.),h<=0.?0.:a); }`,
      { col: V(p.color), h: N(p.size) / 200, f: N(p.soft) / 400 },
    ),
  blink: (c, i, p) => {
    const b = ((N(p.blur) * N(p.p)) / 100) * c.s,
      src = b > 0.3 ? blur(c, i, b, b) : i,
      r = out(
        c,
        src,
        `uniform float h,f; void main(){ vec4 c=textureLod(tex,uv,0.); float x=(uv.x-.5)*2.; float a=(1.-h)*1.28*(1.-.36*x*x); float d=abs(uv.y-.5)*2.; float k=h>=1.?0.:h<=0.?1.:1.-smoothstep(a-f*(.15+a),a+.004,d); o=vec4(c.rgb*k,c.a); }`,
        { h: N(p.p) / 100, f: N(p.soft) / 100 },
      )
    if (src !== i) c.g.free(src as ReturnType<typeof blur>)
    return r
  },
  bframe(c, i, p) {
    const b = blur(c, i, N(p.blur) * c.s, N(p.blur) * c.s),
      r = out(
        c,
        i,
        `uniform sampler2D b; uniform float z,dm,rr; uniform vec2 ls; void main(){ vec4 g=textureLod(b,(uv-.5)*.82+.5,0.); g.rgb*=1.-dm; vec2 q=(uv-.5)/z,h=ls*z*.5; vec2 d=abs(uv-.5)*ls-h+rr; float e=length(max(d,0.))+min(max(d.x,d.y),0.)-rr; vec4 c=textureLod(tex,clamp(q+.5,0.,1.),0.); float sh=exp(-max(e,0.)/(min(ls.x,ls.y)*.03))*.4; g.rgb*=1.-sh; o=mix(c,g,smoothstep(-.7,.7,e)); }`,
        { b, z: N(p.size) / 100, dm: N(p.dim) / 100, rr: (N(p.round) / 100) * Math.min(c.w, c.h) * 0.25, ls: [c.w, c.h] },
      )
    c.g.free(b)
    return r
  },
  // ---- art
  sketch(c, i, p) {
    const g = blur(c, i, 7 * c.s, 7 * c.s),
      r = out(
        c,
        i,
        `uniform sampler2D b; uniform float k,cl,m; uniform vec2 ls; void main(){ vec4 q=un(textureLod(tex,uv,0.)); float l=luma(q.rgb),w=luma(un(textureLod(b,uv,0.)).rgb); float d=clamp(l/max(w,.02),0.,1.); d=pow(d,1.+k*7.); vec2 p=uv*ls; float h=vn(vec2((p.x+p.y)*.42,(p.x-p.y)*.03))*vn(p*.8); d-=(1.-smoothstep(.1,.62,l))*(.25+.75*h)*.62*k; vec3 paper=vec3(.97,.96,.93)-.03*vn(p*.6); vec3 z=mix(paper*clamp(d,0.,1.)+vec3(.09)*(1.-clamp(d,0.,1.)),(q.rgb*.55+.45)*clamp(d,0.,1.),cl); z=mix(q.rgb,z,m); o=vec4(z*q.a,q.a); }`,
        { b: g, k: N(p.line) / 100, cl: p.color as boolean, m: N(p.amt) / 100, ls: [c.w, c.h] },
      )
    c.g.free(g)
    return r
  },
  paint: (c, i, p) =>
    out(
      c,
      i,
      `uniform float r,m; void main(){ vec4 q0=textureLod(tex,uv,0.); vec2 e=max(1.,r*s/3.)/res; vec3 best=q0.rgb; float mv=1e9; for(int k=0;k<4;k++){ vec2 g=vec2(k==0||k==2?-1.:1.,k<2?-1.:1.); vec3 a=vec3(0),b=vec3(0); for(int x=0;x<4;x++) for(int y=0;y<4;y++){ vec3 c=textureLod(tex,uv+g*vec2(x,y)*e,0.).rgb; a+=c; b+=c*c; } a/=16.; b=b/16.-a*a; float v=b.r+b.g+b.b; if(v<mv){ mv=v; best=a; } } best=mix(vec3(luma(best)),best,1.18); o=vec4(clamp(mix(q0.rgb,best,m),vec3(0),vec3(q0.a)),q0.a); }`,
      { r: N(p.size), m: N(p.amt) / 100 },
    ),
  emboss: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `vec2 d=vec2(cos(a),sin(a))*w*s/res; float e=luma(textureLod(tex,uv-d,0.).rgb)-luma(textureLod(tex,uv+d,0.).rgb); vec3 z=mix(vec3(.5),c,kp)+e*k; c=mix(c,z,m);`,
        'uniform float a,w,k,kp,m;',
      ),
      { a: rad(p.angle), w: N(p.w), k: N(p.str) / 40, kp: N(p.keep) / 100, m: N(p.amt) / 100 },
    ),
  hex: (c, i, p) =>
    out(
      c,
      i,
      `uniform float z,ln; uniform vec2 ls; void main(){ vec2 p=uv*ls/z,r=vec2(1.,1.7320508),h=r*.5; vec2 a=mod(p,r)-h,b=mod(p-h,r)-h,g=dot(a,a)<dot(b,b)?a:b,id=p-g; vec4 c=se(tex,id*z/ls,1.); vec2 q=abs(g); float e=.5-max(dot(q,normalize(r)),q.x); c.rgb*=1.-ln*(1.-smoothstep(.0,.06,e)); o=c; }`,
      { z: Math.max(2, N(p.size)), ln: N(p.line) / 100, ls: [c.w, c.h] },
    ),
  night: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `float l=pow(luma(c),.62)*k; l+=(h21(floor(uv*ls/2.)+floor(time*24.)*1.7)-.5)*ns*.6; l*=.9+.1*sin(uv.y*ls.y*1.4); vec3 z=l*vec3(.18,1.,.32)+pow(max(l,0.),4.)*.35; float d=length((uv-.5)*vec2(asp,1.))/min(asp,1.); z*=1.-vg*smoothstep(.34,.6,d); c=mix(c,z,m);`,
        'uniform vec2 ls; uniform float k,ns,vg,m,asp;',
      ),
      { ls: [c.w, c.h], k: N(p.gain) / 100, ns: N(p.noise) / 100, vg: N(p.vig) / 100, m: N(p.amt) / 100, asp: c.w / c.h },
    ),
  thermal: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `float l=clamp((luma(c)-.5)*ct+.5,0.,1.)*5.; vec3 a[6]=vec3[6](vec3(.02,.0,.16),vec3(.36,.0,.6),vec3(.85,.1,.42),vec3(1.,.45,.08),vec3(1.,.86,.2),vec3(1.,1.,.92)); int j=int(min(l,4.)); c=mix(c,mix(a[j],a[j+1],l-float(j)),m);`,
        'uniform float ct,m;',
      ),
      { ct: 1 + N(p.c) / 100, m: N(p.amt) / 100 },
    ),
}
