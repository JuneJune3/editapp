import type { RT, Tex } from '../../engine/gl'
import { num, yes, type FilterDef } from './kit'
import type { Param } from '../types'
import { similar } from './blur'
import { denoise } from './noise'
import { clamp, COPY, def, LIB, side, sv, type Work } from './tools'

const pct = (k: string, name: string, d = 0, min = -100) => num(k, name, min, 100, d, { step: 1 })
const head = (k: string, name: string): Param => ({ k, name, t: 'head' })
/** The eight colors that can be changed on their own, and where each sits on the color wheel (degrees). */
export const MIX: [string, string, number][] = [
  ['red', 'Reds', 0],
  ['orange', 'Oranges', 30],
  ['yellow', 'Yellows', 58],
  ['green', 'Greens', 120],
  ['aqua', 'Aquas', 180],
  ['blue', 'Blues', 225],
  ['purple', 'Purples', 272],
  ['magenta', 'Magentas', 318],
]

/**
 * The calm part of the picture's brightness: smooth inside shapes, but it follows real edges, so nothing glows around them.
 * Gives a small map to use with `calm(map, uv, brightness)`; the haze estimate comes along in blue and alpha.
 */
function base(t: Work, i: Tex, r: number, eps: number): RT {
  let f = 1
  while (r / f > 5) f *= 2
  const s = t.small(i, f, true),
    far = t.blur(s, Math.max(1, r / f)),
    m = t.p(
      s,
      `${LIB} uniform sampler2D far; void main(){ vec4 q=textureLod(tex,uv,0.),z=un(textureLod(far,uv,0.)); vec3 c=mix(z.rgb,un(q).rgb,q.a); float I=min(lum(c),4.),D=min(c.r,min(c.g,c.b)); o=vec4(I,I*I,D,I*D); }`,
      { far },
      { hdr: true },
    )
  if (s !== i) t.drop(s)
  t.drop(far)
  const b = t.blur(m, r / f),
    k = t.p(
      b,
      `uniform float e; void main(){ vec4 m=textureLod(tex,uv,0.); float v=max(0.,m.y-m.x*m.x),a=v/(v+e),d=(m.w-m.x*m.z)/(v+e); o=vec4(a,m.x*(1.-a),d,m.z-d*m.x); }`,
      { e: eps },
      { hdr: true },
    )
  t.drop(m, b)
  const o = t.blur(k, Math.max(0.6, (r / f) * 0.55))
  t.drop(k)
  return o
}
const CALM = `float calm(sampler2D k, vec2 u, float I){ vec4 a=textureLod(k,u,0.); return a.r*I+a.g; }
float softly(float d,float k){ return d/(1.+abs(d)*k); }
`
/** Vibrance: more for dull colors, less for strong ones and for skin. k from -1 to 1. */
const VIBE = `vec3 vibe(vec3 c,float vb,float st){ float l=lum(c),M=max(c.r,max(c.g,c.b)),m=min(c.r,min(c.g,c.b)),s0=(M-m)/max(M,.04); float skin=smoothstep(.0,.25,c.r-c.g)*smoothstep(-.02,.12,c.g-c.b)*(1.-smoothstep(.55,.85,s0)); float k=vb>0.?vb*pow(1.-clamp(s0,0.,1.),1.3)*(1.-skin*.6)*1.25:vb*(1.-s0*.6)*.85; return l+(c-l)*max(0.,(1.+k)*(1.+(st>0.?st*1.15:st))); }
`
/** Bright values bend toward white instead of cutting off. `k` is where that starts. */
const ROLL = `vec3 roll(vec3 c,float k){ vec3 r=k+(1.-k)*(1.-exp(-(max(c,k)-k)/max(1.-k,1e-4))); float M=max(c.r,max(c.g,c.b)); vec3 h=M>k?c*(k+(1.-k)*(1.-exp(-(M-k)/max(1.-k,1e-4))))/M:c; vec3 x=mix(c,r,step(k,c)); return mix(h,x,.55); }
`
const OPEN = `${LIB} uniform vec3 wb; uniform float ex; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; if(ex!=1.||wb!=vec3(1)) c=gam(lin(c)*wb*ex); o=vec4(c*q.a,q.a); }`
/** Color rims at hard edges lose their purple and green and take the color of the calmest pixels around. */
const FRINGE = `${LIB} uniform float k; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 y=ycc(q.rgb); float lo=y.x,hi=y.x,w=.02; vec2 m=y.yz*.02; for(int i=0;i<20;i++){ float x=float(i); vec4 z=un(textureLod(tex,uv+vec2(cos(x*GA),sin(x*GA))*(1.2+x*.24)/res,0.)); if(z.a<.5) continue; vec3 e=ycc(z.rgb); lo=min(lo,e.x); hi=max(hi,e.x); float g=exp(-dot(e.yz,e.yz)*260.)+1e-4; m+=e.yz*g; w+=g; } m/=w; float ed=smoothstep(.10,.34,hi-lo),ch=length(y.yz),pu=smoothstep(.0,.05,y.y)*smoothstep(-.05,.03,y.z),gr=smoothstep(.0,.05,-y.z)*smoothstep(.10,-.02,y.y),cy=smoothstep(.02,.08,y.y)*smoothstep(.02,.08,-y.z); float a=ed*clamp(max(pu,max(gr*.8,cy))*1.2,0.,1.)*smoothstep(.0,.03,ch-length(m))*k; y.yz=mix(y.yz,m,a); o=vec4(clamp(ycr(y),0.,1.)*q.a,q.a); }`

/** Cheap lenses draw red and blue a little larger or smaller than green. This measures by how much, from every edge in the picture, and brings them back over each other. */
function align(t: Work, src: RT, k: number): RT {
  let cur = src
  if (!t.c.g.hdrOk) return cur
  for (const r of [2, 0.8]) {
    const b = t.blur(cur, r, true),
      w = t.blur(cur, r * 4, true)
    let z = t.p(
      b,
      `${LIB} uniform sampler2D w; void main(){ vec2 e=1./res; vec4 q=textureLod(tex,uv,0.); vec3 h=q.rgb-textureLod(w,uv,0.).rgb; vec2 p=(uv-.5)*res/length(res*.5); vec2 g=vec2(textureLod(tex,uv+vec2(e.x,0),0.).g-textureLod(tex,uv-vec2(e.x,0),0.).g,textureLod(tex,uv+vec2(0,e.y),0.).g-textureLod(tex,uv-vec2(0,e.y),0.).g)*.5; float D=dot(p,g)*step(.99,q.a); o=vec4((h.r-h.g)*D,(h.b-h.g)*D,D*D+1e-7,1.)*vec4(256.,256.,256.,1.); }`,
      { w },
      { hdr: true },
    )
    t.drop(b, w)
    while (z.w > 1 || z.h > 1) {
      const x = t.p(z, REDUCE, { sz: [z.w, z.h] }, { w: Math.ceil(z.w / 4), h: Math.ceil(z.h / 4), hdr: true })
      t.drop(z)
      z = x
    }
    const n = t.p(
      cur,
      `${LIB} uniform sampler2D z; uniform float k; void main(){ vec4 a=textureLod(z,vec2(.5),0.); float H=length(res*.5); vec2 d=clamp(a.xy/max(a.z,1e-6),-H*.006,H*.006)/H*k; vec4 c=textureLod(tex,uv,0.); c.r=textureLod(tex,.5+(uv-.5)*(1.-d.x),0.).r; c.b=textureLod(tex,.5+(uv-.5)*(1.-d.y),0.).b; o=vec4(min(c.rgb,c.a),c.a); }`,
      { z, k },
      { hdr: src.hdr },
    )
    t.drop(z)
    if (cur !== src) t.drop(cur)
    cur = n
  }
  return cur
}
const REDUCE = `uniform vec2 sz; void main(){ vec4 a=vec4(0); vec2 k=sz/res,b=(uv*res-.5)*k; for(int y=0;y<4;y++) for(int x=0;x<4;x++) a+=textureLod(tex,(b+(vec2(x,y)+.5)*k/4.)/sz,0.); o=a/16.; }`

const MAIN =
  `${LIB}${CALM}${VIBE}${ROLL} uniform sampler2D k1,k2,fine,air; uniform float con,hi,sh,wh,bl,tx,cl,hz,vb,st,ev,mixon,bal; uniform float mh[8],ms[8],ml[8]; uniform vec3 T1,T2;
float curve(float B){ if(hi<0.){ float x=max(0.,B-.38); B-=x-x/(1.-hi*.85*x); } else { float x=clamp((B-.38)/.62,0.,1.); B+=hi*.62*x*x*(1.-x)*1.5; } float w=1.-smoothstep(0.,.66,B); B*=1.+(sh>0.?sh*1.2:sh*.72)*w; return B; }
void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; float I=max(lum(c),1e-4),B=calm(k1,uv,I),C=calm(k2,uv,I); vec4 ff=textureLod(fine,uv,0.);
 if(hz!=0.){ vec3 A=clamp(textureLod(air,vec2(.5),0.).rgb,.35,1.); vec4 k=textureLod(k1,uv,0.); float dk=clamp(k.b*I+k.a,0.,1.); if(hz>0.){ float tr=max(.12,1.-hz*.92*clamp(dk/lum(A),0.,1.)); c=(c-A*(1.-tr))/tr; float la=lum(A); B=(B-la*(1.-tr))/tr; C=(C-la*(1.-tr))/tr; c=max(c,-.05); c=vibe(c,hz*.25,0.); } else { float d=-hz*(.32+.5*smoothstep(0.,.8,dk)); vec3 H=mix(A,vec3(lum(A)),.4)*.94; c=mix(c,H,d); B=mix(B,lum(H),d); C=mix(C,lum(H),d); } I=max(lum(c),1e-4); }
 float B0=max(B,1e-3),N=curve(B0),g=N/B0; float L=mix(N+(I-B),I*g,g>1.?.7:.55);
 L+=wh*(wh>0.?.24:.20)*smoothstep(.25,1.,N)*max(N,0.); L+=bl*(bl>0.?.13:.17)*pow(1.-smoothstep(0.,.62,N),1.5);
 if(con!=0.){ float x=clamp(L,0.,1.); L+=con*1.7*x*(1.-x)*(x-.46); if(con<0.) L=mix(L,.5+(L-.5)*.74,-con); }
 float md=1.-.75*pow(abs(clamp(N,0.,1.)*2.-1.),2.); if(cl!=0.){ float D=I-C; L+=cl>0.?softly(D,2.2)*cl*1.15*md+cl*.35*x3(D)*md:-softly(D,1.)*-cl*.62; }
 if(tx!=0.){ float D=ff.r-ff.g; L+=tx>0.?D*exp(-abs(D)*9.)*tx*2.1:-softly(D,3.)*-tx*.85; }
 L=max(L,0.); vec3 m1=c*(L/I),a1=c+(L-I); c=mix(a1,m1,.78); c=max(c,0.); if(ev>0.||hi>0.||wh>0.) c=roll(c,1.-.30*clamp(ev*.8+max(hi,0.)*.25+max(wh,0.)*.35,0.,1.));
 if(mixon>.5){ c=clamp(c,0.,1.); vec3 h=rgb2hsl(c); float M=max(c.r,max(c.g,c.b)),ch=(M-min(c.r,min(c.g,c.b))),ww=smoothstep(.015,.16,ch); float cs[9]; cs[0]=0.; cs[1]=30./360.; cs[2]=58./360.; cs[3]=120./360.; cs[4]=.5; cs[5]=225./360.; cs[6]=272./360.; cs[7]=318./360.; cs[8]=1.; vec3 a=vec3(0); for(int i=0;i<8;i++){ if(h.x>=cs[i]&&h.x<cs[i+1]){ float f=smoothstep(0.,1.,(h.x-cs[i])/(cs[i+1]-cs[i])); int j=i==7?0:i+1; a=mix(vec3(mh[i],ms[i],ml[i]),vec3(mh[j],ms[j],ml[j]),f); } }
  float l=lum(c); vec3 k=hsl2rgb(vec3(fract(h.x+a.x*ww*(34./360.)),h.y,h.z)); k=setl(k,l); k=l+(k-l)*max(0.,1.+(a.y>0.?a.y*.9:a.y)*mix(1.,ww,step(0.,a.y))); float z=a.z*ww*smoothstep(0.,.45,ch+.12); c=setl(k,z>0.?l+z*(1.-l)*.55:l*(1.+z*.62)); }
 c=vibe(c,vb,st); float l=lum(c); vec2 w=vec2(1.-smoothstep(bal-.42,bal+.42,l),smoothstep(bal-.42,bal+.42,l)); vec3 tt=T1*w.x+T2*w.y; c+=tt*(.25+.75*(1.-abs(2.*clamp(l,0.,1.)-1.))); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`.replace(
    'void main',
    `float x3(float d){ return d*abs(d)*2.; }\nvoid main`,
  )

/** Sharpness, dark corners and grain come last, on the finished colors. */
const LAST = `${LIB} uniform sampler2D b; uniform float sp,vg,vm,vf,gr,gz,gg; uniform vec2 mi,hf,sd; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; if(sp>0.){ vec4 z=un(textureLod(b,uv,0.)); float e=lum(c)-(z.a>.01?lum(z.rgb):lum(c)); float a=abs(e); e*=smoothstep(.002,.018,a); e=e/(1.+a*(e>0.?5.5:3.)); c+=e*sp*2.4; }
 vec2 d=uv*res+org; if(vg!=0.){ vec2 v=(uv*res-mi)/hf; float r=length(v)/1.4142,n=pow(pow(abs(v.x),3.4)+pow(abs(v.y),3.4),1./3.4)*.82; r=mix(r,n,.25); float s0=mix(.18,1.02,vm),w=mix(.06,.85,vf); float k=smoothstep(s0-w*.5,s0+w*.62,r); if(vg<0.){ float l=lum(c); vec3 x=lin(c)*exp2(vg*3.6*k); c=mix(gam(x),c,smoothstep(.75,1.,l)*.18*(1.-k)); } else { vec3 x=gam(lin(c)*exp2(vg*1.6*k)); c=mix(min(x,1.),vec3(1),k*k*vg*.75); } }
 if(gr>0.){ vec2 g=(d+sd)/gz; float n=mix(gn(g*.85)*.75+gn(g*1.7+9.)*.35,(h21(floor(d))-.5)*.6+gn(g*1.25+31.)*.7+gn(g*2.7+7.)*.55,gg); float l=lum(c); c+=n*gr*.36*(.30+1.1*sqrt(clamp(l*(1.-l),0.,1.))*1.5)*.8; } o=vec4(clamp(c,0.,1.)*q.a,q.a); }`

const tint = (h: number, s: number) => {
  const k = (n: number) => clamp(Math.abs(((((h / 60 + n) % 6) + 6) % 6) - 3) - 1),
    c = [k(0), k(4), k(2)],
    l = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114
  return c.map(v => (((v - l) * s) / 100) * 0.34)
}

export const LIGHT: FilterDef[] = [
  def(
    'light',
    'Light & Color',
    'Light',
    [
      head('h1', 'White Balance'),
      pct('temp', 'Temperature'),
      pct('tint', 'Tint'),
      head('h2', 'Light'),
      num('ex', 'Exposure', -5, 5, 0, { step: 0.05 }),
      pct('con', 'Contrast'),
      pct('hi', 'Highlights'),
      pct('sh', 'Shadows'),
      pct('wh', 'Whites'),
      pct('bl', 'Blacks'),
      head('h3', 'Presence'),
      pct('tex', 'Texture'),
      pct('cla', 'Clarity'),
      pct('haze', 'Dehaze'),
      pct('vib', 'Vibrance'),
      pct('sat', 'Saturation'),
      head('h4', 'Color Mixer: Hue'),
      ...MIX.map(m => pct('h_' + m[0], m[1])),
      head('h5', 'Color Mixer: Saturation'),
      ...MIX.map(m => pct('s_' + m[0], m[1])),
      head('h6', 'Color Mixer: Brightness'),
      ...MIX.map(m => pct('l_' + m[0], m[1])),
      head('h7', 'Split Toning'),
      num('sth', 'Shadows Hue', 0, 360, 220, { step: 1, unit: '°' }),
      pct('sts', 'Shadows Saturation', 0, 0),
      num('hth', 'Highlights Hue', 0, 360, 45, { step: 1, unit: '°' }),
      pct('hts', 'Highlights Saturation', 0, 0),
      pct('bal', 'Balance'),
      head('h8', 'Detail'),
      num('shp', 'Sharpening', 0, 150, 0, { step: 1 }),
      num('shr', 'Sharpening Radius', 0.5, 3, 1, { step: 0.1, unit: 'px' }),
      pct('nr', 'Noise Reduction', 0, 0),
      pct('nrc', 'Color Noise Reduction', 0, 0),
      pct('ca', 'Remove Color Fringes', 0, 0),
      head('h9', 'Vignette'),
      pct('vig', 'Amount'),
      pct('vmid', 'Midpoint', 50, 0),
      pct('vfe', 'Feather', 50, 0),
      head('h10', 'Grain'),
      pct('gr', 'Amount', 0, 0),
      pct('grs', 'Size', 25, 0),
      pct('grr', 'Roughness', 50, 0),
    ],
    (t, p, src, c) => {
      const n = (k: string) => (p[k] ?? 0) / 100,
        S = side(c),
        on = (...k: string[]) => k.some(x => p[x]),
        mix = MIX.map(m => m[0])
      let cur: RT = src
      const next = (r: RT) => {
        if (r !== cur && cur !== src) t.drop(cur)
        cur = r
      }
      if (on('nr', 'nrc')) next(denoise(t, cur, n('nr'), n('nrc'), 0.45, src.hdr))
      if (on('ca')) next(align(t, cur, n('ca')))
      if (on('ca')) next(t.p(cur, FRINGE, { k: n('ca') }, { hdr: src.hdr }))
      const mixer = mix.some(m => on('h_' + m, 's_' + m, 'l_' + m))
      if (mixer || on('temp', 'tint', 'ex', 'con', 'hi', 'sh', 'wh', 'bl', 'tex', 'cla', 'haze', 'vib', 'sat', 'sts', 'hts')) {
        const T = n('temp'),
          M = n('tint'),
          g = [2 ** (0.46 * T + 0.12 * M), 2 ** (-0.05 * Math.abs(T) - 0.3 * M), 2 ** (-0.72 * T + 0.12 * M)],
          l = g[0] * 0.2126 + g[1] * 0.7152 + g[2] * 0.0722
        const A = t.p(cur, OPEN, { wb: g.map(v => v / l), ex: 2 ** (p.ex ?? 0) }, { hdr: true }),
          k1 = base(t, A, Math.max(6, S * 0.022), 0.012),
          k2 = base(t, A, Math.max(5, S * 0.012), 0.05)
        const y = t.p(A, `${LIB} void main(){ float v=lum(un(textureLod(tex,uv,0.)).rgb); o=vec4(v,v,0,1); }`, {}, { hdr: true }),
          fa = on('tex') ? t.blur(y, 0.55) : y,
          fb = on('tex') ? t.blur(y, 3.2) : y,
          fine = on('tex')
            ? t.p(
                fa,
                `uniform sampler2D b; void main(){ o=vec4(textureLod(tex,uv,0.).r,textureLod(b,uv,0.).r,0,1); }`,
                { b: fb },
                { hdr: true },
              )
            : y
        let air: RT = y
        if (on('haze')) {
          // the color of the haze: the average of where even the darkest channel is bright
          let f = 1
          while (Math.max(src.w, src.h) / f > 96) f *= 2
          const s = t.small(A, f, true)
          let z = t.p(
            s,
            `${LIB} void main(){ vec4 q=un(textureLod(tex,uv,0.)); float m=1.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec4 e=un(textureLod(tex,uv+vec2(x,y)/res,0.)); if(e.a>.5) m=min(m,min(e.r,min(e.g,e.b))); } float w=pow(clamp(m,0.,1.)+.02,7.)*q.a+1e-6; o=vec4(min(q.rgb,1.)*w,w)*64.; }`,
            {},
            { hdr: true },
          )
          while (z.w > 1 || z.h > 1) {
            const x = t.p(z, REDUCE, { sz: [z.w, z.h] }, { w: Math.ceil(z.w / 4), h: Math.ceil(z.h / 4), hdr: true })
            t.drop(z)
            z = x
          }
          air = t.p(z, `void main(){ vec4 q=textureLod(tex,uv,0.); o=vec4(q.rgb/max(q.a,1e-7),1.); }`, {}, { hdr: true })
        }
        next(
          t.p(
            A,
            MAIN,
            {
              k1,
              k2,
              fine,
              air,
              con: n('con'),
              hi: n('hi'),
              sh: n('sh'),
              wh: n('wh'),
              bl: n('bl'),
              tx: n('tex'),
              cl: n('cla'),
              hz: n('haze'),
              vb: n('vib'),
              st: n('sat'),
              ev: Math.max(0, p.ex ?? 0),
              mixon: mixer,
              mh: mix.map(m => n('h_' + m)),
              ms: mix.map(m => n('s_' + m)),
              ml: mix.map(m => n('l_' + m)),
              T1: tint(p.sth ?? 0, p.sts ?? 0),
              T2: tint(p.hth ?? 0, p.hts ?? 0),
              bal: 0.5 - n('bal') * 0.4,
            },
            { hdr: on('shp', 'vig', 'gr') || src.hdr },
          ),
        )
        t.drop(A, k1, k2, y, fa, fb, fine, air)
      }
      if (on('shp', 'vig', 'gr')) {
        const b = on('shp') ? t.blur(cur, p.shr ?? 1) : cur
        return t.out(cur, LAST, {
          b,
          sp: n('shp'),
          vg: n('vig'),
          vm: p.vmid / 100,
          vf: p.vfe / 100,
          gr: n('gr'),
          gz: 0.75 + (p.grs / 100) * 3.4,
          gg: p.grr / 100,
          mi: [c.dw / 2 - c.x, c.dh / 2 - c.y],
          hf: [c.dw / 2, c.dh / 2],
          sd: sv(3),
        })
      }
      return cur === src || cur.hdr !== src.hdr ? t.out(cur, COPY) : cur
    },
    { also: 'exposure contrast white balance develop temperature clarity dehaze vignette grain color grade basic' },
  ),

  def(
    'skin',
    'Skin Smoothing',
    'Light',
    [
      num('a', 'Amount', 0, 100, 55, { unit: '%' }),
      num('r', 'Blemish Size', 2, 60, 9, { unit: 'px', curve: true }),
      num('dt', 'Detail Kept', 0, 100, 45, { unit: '%' }),
      num('tone', 'Even Out Color', 0, 100, 30, { unit: '%' }),
      yes('only', 'Only Skin Colors', true),
    ],
    (t, p, src) => {
      // three bands: pores stay, spots and blotches between pores and shapes go, shapes stay
      const s = similar(t, src, p.r * 1.3, 0.045 + (p.a / 100) * 0.05, false, true),
        b = t.blur(s, p.r * 0.22),
        pores = t.blur(src, Math.max(0.7, p.r * 0.16), true),
        wide = t.blur(s, p.r * 1.6)
      const m = t.blur(
        t.p(
          b,
          `${LIB} void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb,h=rgb2hsl(c); float hh=h.x>.5?h.x-1.:h.x,M=max(c.r,max(c.g,c.b)),sa=(M-min(c.r,min(c.g,c.b)))/max(M,.02); float k=smoothstep(-.06,-.005,hh)*(1.-smoothstep(.115,.155,hh))*smoothstep(.05,.16,sa)*(1.-smoothstep(.72,.90,sa))*smoothstep(.07,.2,M); o=vec4(vec3(k*q.a),1.); }`,
          {},
          { hdr: true },
        ),
        p.r * 0.35 + 1,
      )
      return t.out(
        src,
        `${LIB} uniform sampler2D s0,b,po,wd,m; uniform float a,dt,tn,only; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 f=un(textureLod(s0,uv,0.)).rgb,g=un(textureLod(b,uv,0.)).rgb,h=un(textureLod(po,uv,0.)).rgb,w=un(textureLod(wd,uv,0.)).rgb; vec3 fine=q.rgb-h; float ed=smoothstep(.10,.28,abs(lum(h)-lum(g))); vec3 calm=mix(mix(f,g,.35),q.rgb-fine*.5,ed); vec3 y=ycc(calm),z=ycc(w); y.yz=mix(y.yz,z.yz,tn*.65*(1.-ed)*(1.-smoothstep(.02,.12,length(y.yz-z.yz)))); vec3 r=ycr(y)+fine*mix(.18,1.05,dt); float k=a*(only>.5?smoothstep(.05,.6,textureLod(m,uv,0.).r):1.); o=vec4(clamp(mix(q.rgb,r,k),0.,1.)*q.a,q.a); }`,
        { s0: s, b, po: pores, wd: wide, m, a: Math.min(1, (p.a / 100) * 1.15), dt: p.dt / 100, tn: p.tone / 100, only: !!p.only },
      )
    },
    { also: 'beauty retouch face portrait pores smooth' },
  ),
  def(
    'hdr',
    'HDR Toning',
    'Light',
    [
      num('r', 'Radius', 1, 500, 60, { unit: 'px', curve: true }),
      num('k', 'Strength', 0, 100, 55, { unit: '%' }),
      num('gm', 'Gamma', 0.1, 4, 1, { step: 0.01 }),
      num('ex', 'Exposure', -5, 5, 0, { step: 0.05 }),
      num('dt', 'Detail', -100, 300, 60, { unit: '%' }),
      pct('sh', 'Shadows', 15),
      pct('hi', 'Highlights'),
      pct('vb', 'Vibrance', 20),
      pct('st', 'Saturation', 10),
    ],
    (t, p, src) => {
      const k1 = base(t, src, Math.max(2, p.r), 0.03),
        k2 = base(t, src, Math.max(1.5, Math.min(p.r * 0.25, 14)), 0.006),
        gl = t.blur(src, Math.max(1, p.r * 0.8))
      return t.out(
        src,
        `${LIB}${CALM}${VIBE}${ROLL} uniform sampler2D k1,k2,gl; uniform float k,dt,gm,ex,sh,hi,vb,st; float lg(float x){ return log2(max(x,0.)+.03); } void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; float I=lum(c),A=calm(k1,uv,I),B=calm(k2,uv,I); vec4 z=textureLod(gl,uv,0.); float G=z.a>.01?lum(z.rgb/z.a):I; float a=lg(mix(A,G,.28*k)),b=lg(B),i=lg(I),m=-.72; float w=smoothstep(-4.5,-.2,a); float x=m+(a-m)*(1.-.55*k)+(b-a)*(1.+.55*k+dt*.35)+(i-b)*(1.+dt*1.15+k*.3); x+=sh*1.1*(1.-w)*(1.-w)*1.4+hi*.7*w*w; float L=pow(max(exp2(x)-.03,0.),1./gm)*exp2(ex*.8); vec3 r=c*(L/max(I,.004)); r=mix(c+(L-I),r,.72); r=roll(max(r,0.),.86); r=vibe(r,vb,st); o=vec4(clamp(r,0.,1.)*q.a,q.a); }`,
        { k1, k2, gl, k: p.k / 100, dt: p.dt / 100, gm: p.gm, ex: p.ex, sh: p.sh / 100, hi: p.hi / 100, vb: p.vb / 100, st: p.st / 100 },
      )
    },
    { also: 'tone mapping dramatic local contrast' },
  ),
  def(
    'shadowhi',
    'Shadows/Highlights',
    'Light',
    [
      head('h1', 'Shadows'),
      num('sa', 'Amount', 0, 100, 35, { unit: '%' }),
      num('sw', 'Tone Width', 0, 100, 50, { unit: '%' }),
      num('sr', 'Radius', 0, 2500, 30, { unit: 'px', curve: true }),
      head('h2', 'Highlights'),
      num('ha', 'Amount', 0, 100, 0, { unit: '%' }),
      num('hw', 'Tone Width', 0, 100, 50, { unit: '%' }),
      num('hr', 'Radius', 0, 2500, 30, { unit: 'px', curve: true }),
      head('h3', 'Adjustments'),
      pct('co', 'Color', 20),
      pct('mc', 'Midtone Contrast'),
    ],
    (t, p, src) => {
      const ks = base(t, src, clamp(p.sr, 1, 600), 0.016),
        kh = p.hr === p.sr ? ks : base(t, src, clamp(p.hr, 1, 600), 0.016)
      return t.out(
        src,
        `${LIB}${CALM} uniform sampler2D ks,kh; uniform float sa,sw,ha,hw,co,mc; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; float I=max(lum(c),1e-3),S=clamp(calm(ks,uv,I),0.,1.),H=clamp(calm(kh,uv,I),0.,1.); float w=pow(1.-smoothstep(0.,mix(.12,1.05,sw),S),1.15),v=pow(smoothstep(1.-mix(.12,1.05,hw),1.,H),1.15); float L=I; float ns=S+(1.-S)*S*2.3*sa*w+.05*sa*w*(1.-S); L=mix(ns+(I-S),I*ns/max(S,.02),.6*smoothstep(.0,.06,S)); float nh=H-H*(H-.22)*.95*ha*v; L+=nh-H; L+=mc*1.6*clamp(L,0.,1.)*(1.-clamp(L,0.,1.))*(clamp(L,0.,1.)-.5); L=clamp(L,0.,1.); vec3 r=mix(c+(L-I),c*(L/I),.6); float l=lum(r),ch=clamp(abs(L-I)*5.,0.,1.); r=l+(r-l)*(1.+co*ch*.9); o=vec4(clamp(r,0.,1.)*q.a,q.a); }`,
        { ks, kh, sa: p.sa / 100, sw: p.sw / 100, ha: p.ha / 100, hw: p.hw / 100, co: p.co / 100, mc: p.mc / 100 },
      )
    },
    { also: 'backlight recover dark bright' },
  ),
]
