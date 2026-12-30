import type { RT, Tex } from '../../engine/gl'
import { angle, color, num, pick, seed, yes, type FilterDef } from './kit'
import { median } from './noise'
import { def, dir, EDGE, FLOW, flowOf, LIB, lic, paint, RELIEF, STROKES, SURFACES, surface, type Work } from './tools'

const G = { gallery: true }
/** The settings every textured surface has. */
export const SURF = (sc: number, rl: number, k = 'canvas') => [
  pick('tx', 'Texture', k, ...SURFACES),
  num('sc', 'Scaling', 50, 400, sc, { unit: '%' }),
  num('rl', 'Relief', 0, 50, rl),
  angle('la', 'Light Direction', 130),
  yes('inv', 'Invert'),
]
export const bump = (t: Work, p: Record<string, any>) => ({ hm: surface(t, p.tx, p.sc / 100), l: dir(p.la, p.inv ? -1 : 1), rl: p.rl })

// ---- painting with dabs of a brush
interface Dab {
  size: number
  long: number
  wide: number
  soft: number
  dry: number
  turn: number
  jit: number
  seed: number
  edge?: number
}
/** One layer of dabs over `under`. Each takes one color from the picture and lies along the shapes in it. Color in rgb, thickness of the paint in alpha. */
const DABS = `${LIB}${FLOW} uniform sampler2D under,fl,need; uniform float sz,ln,wd,sf,dry,turn,jit,cut,ed; uniform vec2 sd;
void main(){ vec2 P=uv*res+org; vec4 r=textureLod(under,uv,0.); for(int l=0;l<2;l++){ vec2 z=sd+float(l)*57.,i=floor(P/sz+float(l)*.5); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y),h=h22(e+z),c=(e+h-float(l)*.5)*sz,u=(c-org)/res; if(cut>0.&&textureLod(need,clamp(u,0.,1.),0.).r<cut) continue;
  vec2 v=P-c; if(dot(v,v)>sz*sz*1.6) continue; vec2 d=rot((h21(e+z+5.)-.5)*turn)*flow(fl,clamp(u,0.,1.)).xy; vec2 q=vec2(dot(v,d),dot(v,vec2(-d.y,d.x)))/(vec2(ln,wd)*sz*(.72+.5*h21(e+z+9.))); q.y+=q.x*q.x*(h.x-.5)*.5; if(abs(q.x)>1.15||abs(q.y)>1.15) continue;
  float br=vn(vec2(q.y*6.+h.x*90.,q.x*.9+h.y*50.))*.65+vn(vec2(q.y*15.+h.y*70.,q.x*1.6+h.x*30.))*.35,f=pow(pow(abs(q.x),3.2)+pow(abs(q.y),2.6),.36)+(br-.5)*.34*(1.-sf*.5); float a=1.-smoothstep(.93-sf*.75,1.02,f); a*=mix(1.,smoothstep(.0,.35,br+.62-dry*(.55+.75*max(q.x,-.3))),step(.01,dry)); if(a<=0.) continue;
  vec4 k=un(textureLod(tex,clamp(u,0.,1.),0.)); if(k.a<.02) continue; vec3 c1=k.rgb+(h21(e+z+3.)-.5)*jit+(h23(e+z+13.)-.5)*jit*.45; c1*=1.-ed*smoothstep(.55,.95,f)*.5; c1+=(br-.5)*.07; r=mix(r,vec4(clamp(c1,0.,1.),clamp(.25+.6*br+.35*smoothstep(.45,.9,abs(q.y)),0.,1.)),a); } } o=r; }`
function dabs(t: Work, i: Tex, under: Tex, fl: Tex, d: Dab, need?: Tex, cut = 0): RT {
  return t.p(
    i,
    DABS,
    {
      under,
      fl,
      need: need ?? under,
      cut: need ? cut : 0,
      sz: d.size,
      ln: d.long,
      wd: d.wide,
      sf: d.soft,
      dry: d.dry,
      turn: d.turn,
      jit: d.jit,
      ed: d.edge ?? 0,
      sd: [d.seed * 17 + 3, d.seed * 29 + 11],
    },
    { hdr: true },
  )
}
/** Big dabs first, then smaller ones only where the picture needs them, like a painter would. `detail` 0 to 1. */
function painting(t: Work, src: RT, d: Dab, detail: number, layers = 3): RT {
  const fl = flowOf(t, src, Math.max(2, d.size * 0.35))
  let cv = t.p(t.blur(src, d.size * 0.5), `void main(){ vec4 q=un(textureLod(tex,uv,0.)); o=vec4(q.rgb,.3); }`, {}, { hdr: true })
  for (let k = 0; k < layers; k++) {
    const size = Math.max(2.4, d.size / [1, 1.8, 3.4][k]),
      pic = t.blur(src, size * 0.22)
    let need: RT | undefined
    if (k) {
      const b = t.blur(cv, size * 0.3)
      need = t.blur(
        t.p(
          b,
          `${LIB} uniform sampler2D og; void main(){ vec4 q=un(textureLod(og,uv,0.)); vec3 e=abs(q.rgb-textureLod(tex,uv,0.).rgb); o=vec4(max(e.r,max(e.g,e.b))*q.a); }`,
          { og: src },
          { hdr: true },
        ),
        size * 0.3,
      )
      t.drop(b)
    }
    const n = dabs(t, pic, cv, fl, { ...d, size, seed: d.seed + k * 7 }, need, 0.15 - detail * 0.125)
    t.drop(cv, pic, need)
    cv = n
    if (size <= 2.4) break
  }
  t.drop(fl)
  return cv
}
/** Light on the thick paint, and the picture's own outline. */
const FINISH = `${LIB}${RELIEF} uniform sampler2D og; uniform vec2 l; uniform float k,ct,sh; float relA(vec2 u){ vec2 e=1./res; return -((textureLod(tex,u+vec2(e.x,0),0.).a-textureLod(tex,u-vec2(e.x,0),0.).a)*l.x+(textureLod(tex,u+vec2(0,e.y),0.).a-textureLod(tex,u-vec2(0,e.y),0.).a)*l.y); } void main(){ vec4 z=textureLod(tex,uv,0.); float a=textureLod(og,uv,0.).a; vec3 c=z.rgb; if(sh>0.){ vec3 m=c*4.; for(int i=0;i<4;i++) m-=textureLod(tex,uv+vec2(i<2?float(i)*2.-1.:0.,i<2?0.:float(i)*2.-5.)/res,0.).rgb; c+=m*sh; } c=(c-.5)*ct+.5; float r=relA(uv); c=c*(1.+r*k)+max(r,0.)*k*.12; o=vec4(clamp(c,0.,1.)*a,a); }`
const finish = (t: Work, cv: RT, src: RT, k: number, ct = 1, sh = 0) => t.out(cv, FINISH, { og: src, l: dir(125), k, ct, sh })

/** Smears along a slant in separate streaks, like the hairs of a brush: `slant(p, direction, length, width)`. */
const SLANT = `${STROKES} vec4 slant(vec2 p, vec2 v, float L, float w){ float n=strokes(p+org,v,L*1.3+4.,w); vec4 a=vec4(0); for(int i=0;i<9;i++) a+=T(p+v*L*((float(i)+.5)/9.-.5+(n-.5)*1.3)); return a/9.; }
`
const R45 = `const vec2 V1=vec2(.7071,-.7071),V2=vec2(.7071,.7071);
`
/** Cartoon outlines: dark where it's darker than its surroundings, in red. */
const lines = (t: Work, src: Tex, w: number, k: number) => {
  const a = t.blur(src, w * 0.6 + 0.3, true),
    b = t.blur(src, w * 1.7 + 0.8, true),
    r = t.p(
      a,
      `${LIB} uniform sampler2D b; uniform float k; void main(){ float x=lum(textureLod(tex,uv,0.).rgb),y=lum(textureLod(b,uv,0.).rgb); o=vec4(1.-smoothstep(0.,.10/k,y-x-.012)); }`,
      { b, k },
      { hdr: true },
    )
  t.drop(a, b)
  return r
}

/** Crisps up a painted picture and gives it back its outline. */
const SHARP = `uniform sampler2D og; uniform float k,ct,free; void main(){ vec4 q=textureLod(tex,uv,0.); vec3 m=q.rgb*4.; for(int i=0;i<4;i++) m-=textureLod(tex,uv+vec2(i<2?float(i)*2.-1.:0.,i<2?0.:float(i)*2.-5.)/res,0.).rgb; vec4 c=un(vec4(clamp(q.rgb+m*k*.5,0.,q.a),q.a)); float a=free>.5?q.a:textureLod(og,uv,0.).a; if(q.a<.004) c=un(textureLod(og,uv,0.)); o=vec4(clamp((c.rgb-.5)*ct+.5,0.,1.)*a,a); }`

export const ARTISTIC: FilterDef[] = [
  def(
    'pencil',
    'Colored Pencil',
    'Artistic',
    [num('w', 'Pencil Width', 1, 24, 4), num('pr', 'Stroke Pressure', 0, 15, 9), num('br', 'Paper Brightness', 0, 50, 46)],
    (t, p, src, c) => {
      const b = t.blur(src, 1),
        hm = surface(t, 'paper', 0.8)
      return t.out(
        src,
        `${LIB}${STROKES}${R45}${EDGE} uniform sampler2D b,hm; uniform vec3 bg; uniform float w,pr,br; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 d=uv*res+org; vec3 c=un(textureLod(b,uv,0.)).rgb*.5+q.rgb*.5; vec3 E=edge3(b,uv,1.); float e=max(E.r,max(E.g,E.b)),l=lum(c),D=1.-l,g=textureLod(hm,uv,0.).r; float a=strokes(d,V1,16.+w*3.,.75+w*.2),z=strokes(d+31.,V2,14.+w*3.,.75+w*.2),y=strokes(d+77.,vec2(.94,-.34),18.+w*3.,.8+w*.22); float mx=max(c.r,max(c.g,c.b)),sa=(mx-min(c.r,min(c.g,c.b)))/max(mx,.05); float need=(D*.92+sa*.4*l+.06)*(.55+pr*.75); float co=smoothstep(-.18,.22,need-a*.62-g*.42+.06); co=max(co,smoothstep(-.16,.2,need-.42-z*.6-g*.35)); co=max(co,smoothstep(-.16,.2,need*.9-.75-y*.5-g*.2)); co=max(co,smoothstep(.12,.5,e)*(.6+.4*step(.35,g))); co*=mix(1.,smoothstep(-.05,.42,a*.55+g*.35),.62); vec3 pc=setl(c+(c-l)*.55,l*.84+.05+(a-.45)*.16+(g-.5)*.05); vec3 pa=bg*br*(.95+.1*g); o=vec4(clamp(mix(pa,min(pc,pa*1.05),co*.96),0.,1.)*q.a,q.a); }`,
        { b, hm, bg: c.bg, w: p.w, pr: p.pr / 10, br: p.br / 50 },
      )
    },
    { ...G, also: 'crayon drawing sketch hatch' },
  ),
  def(
    'cutout',
    'Cutout',
    'Artistic',
    [
      num('n', 'Number of Levels', 2, 8, 4, { step: 1 }),
      num('sm', 'Edge Simplicity', 0, 10, 4),
      num('fi', 'Edge Fidelity', 1, 3, 2, { step: 1 }),
    ],
    (t, p, src) => {
      const r = 1.5 + p.sm * 1.5,
        m = median(t, src, r, true),
        fl = flowOf(t, m, 2 + p.sm * 0.4),
        k = paint(t, m, fl, 3 + p.sm * 0.6 * (3.4 - p.fi), 9)
      t.drop(m, fl)
      const b = t.blur(k, 0.5 + (3 - p.fi) * 0.8)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform float n; vec2 lv(vec2 u){ float x=lum(un(textureLod(b,u,0.)).rgb)*n,w=clamp(fwidth(x)*.8,.01,.4),f=fract(x),i=floor(x); return vec2(i+smoothstep(.5-w,.5+w,f)-.5,x); } vec3 tone(vec2 u,float L){ vec3 y=ycc(un(textureLod(b,u,0.)).rgb); float st=.055; vec2 q=y.yz/st,i=floor(q),w=clamp(fwidth(q)*.8,.01,.4),f=smoothstep(.5-w,.5+w,fract(q)); y.yz=(i+f)*st; return setl(ycr(vec3(y.x,y.yz*1.12)),clamp((L+.5)/n,0.02,.99)); } void main(){ vec4 q=textureLod(tex,uv,0.); float L=lv(uv).x; vec3 c=tone(uv,L); float s0=0.; for(int i=1;i<=3;i++) s0+=max(0.,lv(uv+vec2(-1.1,-1.6)*float(i)/res).x-L); c*=1.-min(s0,1.5)*.13; o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { b, n: Math.round(p.n) },
      )
    },
    { ...G, also: 'paper poster flat vector' },
  ),
  def(
    'drybrush',
    'Dry Brush',
    'Artistic',
    [num('sz', 'Brush Size', 0, 10, 2), num('dt', 'Brush Detail', 0, 10, 8), num('tx', 'Texture', 1, 3, 1)],
    (t, p, src) =>
      finish(
        t,
        painting(
          t,
          src,
          { size: 6 + p.sz * 2.2, long: 0.95, wide: 0.34, soft: 0.1, dry: 0.55 + p.tx * 0.12, turn: 0.7, jit: 0.035, seed: 1 },
          p.dt / 10,
        ),
        src,
        0.35 + p.tx * 0.3,
        1.06,
        0.1,
      ),
    { ...G, also: 'painting brush' },
  ),
  def(
    'filmgrain',
    'Film Grain',
    'Artistic',
    [num('gr', 'Grain', 0, 20, 5), num('hi', 'Highlight Area', 0, 20, 4), num('k', 'Intensity', 0, 10, 6), seed()],
    (t, p, src) =>
      t.out(
        src,
        `${LIB} uniform float gr,hi,k; uniform vec2 sd; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 d=uv*res+org+sd; vec3 c=q.rgb; float l=lum(c); float n=(gn(d*.83)*.62+gn(d*.47+31.)*.42+(h21(floor(d))-.5)*.55); float hl=smoothstep(1.02-hi*.62,1.2-hi*.45,l); c=mix(c,1.-(1.-c)*(1.-c*.7),hl*(.35+k*.4)); float a=gr*(.55+.45*smoothstep(0.,.3,l))*(1.-hl*.9)*(1.-l*.35); c+=n*a*.62; c=mix(c,(c-.5)*(1.+k*.18)+.5,1.-hl); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { gr: p.gr / 14, hi: p.hi / 20, k: p.k / 10, sd: [(p.seed * 17) % 997, (p.seed * 31) % 991] },
      ),
    { ...G, also: 'analog noise' },
  ),
  def(
    'fresco',
    'Fresco',
    'Artistic',
    [num('sz', 'Brush Size', 0, 10, 2), num('dt', 'Brush Detail', 0, 10, 8), num('tx', 'Texture', 1, 3, 1)],
    (t, p, src) => {
      const cv = painting(
          t,
          src,
          { size: 10 + p.sz * 2.4, long: 0.72, wide: 0.5, soft: 0.12, dry: 0.2, turn: 1.6, jit: 0.07, seed: 4, edge: 0.5 },
          p.dt / 10,
        ),
        hm = surface(t, 'paper', 1.1)
      return t.out(
        cv,
        `${LIB} uniform sampler2D og,hm; uniform float tx; void main(){ vec4 z=textureLod(tex,uv,0.); float a=textureLod(og,uv,0.).a,g=textureLod(hm,uv,0.).r; vec3 c=z.rgb; float l=lum(c); c=setl(c+(c-l)*.2,smoothstep(-.06,1.,l)*1.02-.05*(1.-l)); c*=1.-(1.-g)*.2*tx; c*=.9+.16*z.a; o=vec4(clamp(c,0.,1.)*a,a); }`,
        { og: src, hm, tx: p.tx },
      )
    },
    { ...G, also: 'wall painting plaster' },
  ),
  def(
    'neonglow',
    'Neon Glow',
    'Artistic',
    [num('sz', 'Glow Size', -24, 24, 6), num('br', 'Glow Brightness', 0, 50, 22), color('c', 'Glow Color', [0.12, 0.55, 1])],
    (t, p, src, c) => {
      const e = t.p(
          t.blur(src, 0.8),
          `${LIB}${EDGE} uniform float iv; void main(){ vec3 e=edge3(tex,uv,1.2); float x=smoothstep(.08,.8,max(e.r,max(e.g,e.b))),l=lum(textureLod(tex,uv,0.).rgb); o=vec4(x,l,0,1); }`,
          {},
          { hdr: true },
        ),
        r = Math.abs(p.sz),
        g = t.blur(e, 0.6 + r * 0.7),
        w = t.blur(e, 2 + r * 2.4)
      return t.out(
        src,
        `${LIB} uniform sampler2D e,g,w; uniform vec3 A,B,K; uniform float br,iv; void main(){ vec4 q=un(textureLod(tex,uv,0.)); float l=lum(q.rgb),x=textureLod(e,uv,0.).r,y=textureLod(g,uv,0.).r,z=textureLod(w,uv,0.).r; if(iv>.5) l=1.-l; vec3 c=mix(A,B,l*l*.5)*mix(vec3(1),K*.8+.2,.7)+K*l*.16; c+=K*(y*2.6+z*2.3)*br+mix(K,vec3(1),.75)*x*br*1.2; c=1.-exp(-c*1.5); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { e, g, w, A: c.fg, B: c.bg, K: p.c, br: p.br / 25, iv: p.sz < 0 },
      )
    },
    { ...G, also: 'light outline night' },
  ),
  def(
    'daubs',
    'Paint Daubs',
    'Artistic',
    [
      num('sz', 'Brush Size', 1, 50, 9),
      num('sh', 'Sharpness', 0, 40, 9),
      pick(
        'ty',
        'Brush Type',
        'simple',
        ['simple', 'Simple'],
        ['lrough', 'Light Rough'],
        ['drough', 'Dark Rough'],
        ['wsharp', 'Wide Sharp'],
        ['wblur', 'Wide Blurry'],
        ['spark', 'Sparkle'],
      ),
    ],
    (t, p, src) => {
      const w = p.ty === 'wsharp' || p.ty === 'wblur',
        r = p.ty === 'lrough' || p.ty === 'drough',
        cv = painting(
          t,
          src,
          {
            size: 5 + p.sz * 0.95,
            long: w ? 0.8 : 0.85,
            wide: w ? 0.62 : 0.42,
            soft: p.ty === 'wblur' ? 0.8 : p.ty === 'wsharp' ? 0 : 0.3,
            dry: r ? 0.75 : 0,
            turn: r ? 1.4 : 0.9,
            jit: p.ty === 'spark' ? 0.16 : 0.05,
            seed: 2,
          },
          0.55,
        )
      return t.out(
        cv,
        FINISH.replace(
          'float r=relA(uv);',
          `float r=relA(uv); ${p.ty === 'lrough' ? 'c=1.-(1.-c)*(1.-c*.28);' : p.ty === 'drough' ? 'c*=.62+.38*c;' : p.ty === 'spark' ? 'float L=lum(c); c=mix(c,c*1.7,smoothstep(.55,.85,L+(z.a-.5)*.5)); c=(c-.45)*1.15+.45;' : ''}`,
        ),
        { og: src, l: dir(125), k: p.ty === 'wblur' ? 0.3 : 0.8, ct: 1, sh: (p.sh / 40) * 0.7 },
      )
    },
    { ...G, also: 'brush strokes painting' },
  ),
  def(
    'knife',
    'Palette Knife',
    'Artistic',
    [num('sz', 'Stroke Size', 1, 50, 20), num('dt', 'Stroke Detail', 1, 3, 2), num('sf', 'Softness', 0, 10, 1)],
    (t, p, src) =>
      finish(
        t,
        painting(
          t,
          src,
          { size: 7 + p.sz * 0.95, long: 1, wide: 0.55, soft: p.sf / 14, dry: 0.18, turn: 1.1, jit: 0.07, seed: 6 },
          (p.dt / 3) * 0.8,
        ),
        src,
        1.1 - p.sf * 0.07,
        1.05,
        0.12,
      ),
    { ...G, also: 'painting thick impasto' },
  ),
  def(
    'plastic',
    'Plastic Wrap',
    'Artistic',
    [num('hi', 'Highlight Strength', 0, 20, 13), num('dt', 'Detail', 1, 15, 9), num('sm', 'Smoothness', 1, 15, 7)],
    (t, p, src) => {
      // film pulled tight: tones become hills, and thin bright lines run where the film bends toward the light
      const L = t.p(src, `${LIB} void main(){ vec4 q=textureLod(tex,uv,0.); o=vec4(vec3(lum(q.rgb)),1.); }`, {}, { hdr: true }),
        a = t.blur(L, 1 + p.sm * 0.55),
        b = t.blur(L, 3 + p.sm * 1.7),
        fl = flowOf(t, a, 2 + p.sm * 0.4),
        h0 = t.p(
          a,
          `${LIB} uniform sampler2D b; uniform float dt; void main(){ float x=textureLod(tex,uv,0.).r,y=textureLod(b,uv,0.).r; vec2 d=uv*res+org; o=vec4(mix(y,x,.35+dt*.6)+oc(d*.018,4)*.10+oc(d*.05,2)*.03,0,0,1); }`,
          { b, dt: p.dt / 15 },
          { hdr: true },
        ),
        h = lic(t, h0, fl, 2 + p.sm * 0.7, { hdr: true })
      t.drop(L, a, b, h0, fl)
      return t.out(
        src,
        `${LIB} uniform sampler2D h; uniform float k,dt,wd; float H(vec2 v){ return textureLod(h,uv+v*wd/res,0.).r; } void main(){ vec4 q=un(textureLod(tex,uv,0.)); float c0=H(vec2(0)),x=H(vec2(1,0))-H(vec2(-1,0)),y=H(vec2(0,1))-H(vec2(0,-1)),lp=(H(vec2(1,0))+H(vec2(-1,0))+H(vec2(0,1))+H(vec2(0,-1))-4.*c0); vec3 N=normalize(vec3(-vec2(x,y)*(9.+dt*16.),1.)); vec3 L1=normalize(vec3(-.45,-.62,.72)),L2=normalize(vec3(.65,.35,.6)); float s1=pow(max(0.,dot(N,normalize(L1+vec3(0,0,1)))),38.),s2=pow(max(0.,dot(N,normalize(L2+vec3(0,0,1)))),60.); float band=smoothstep(.80,.97,sin(c0*(26.+dt*22.)+dot(N.xy,vec2(1.4,2.2)))*.5+.5); float rg=smoothstep(.0015,.016,-lp*(1.+dt)); float g=s1*.95+s2*.6; g=smoothstep(.12,.92,g)*.75+rg*.42*(.35+s1)+band*.42*smoothstep(.02,.35,length(N.xy)); vec3 c=q.rgb*(.93-.16*smoothstep(.1,.8,length(N.xy))); c=1.-(1.-c)*(1.-clamp(g*k,0.,1.)*vec3(.97,.985,1.)); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { h, k: p.hi / 14, dt: p.dt / 15, wd: 1 + p.sm * 0.08 },
      )
    },
    { ...G, also: 'glossy shiny film foil' },
  ),
  def(
    'posteredges',
    'Poster Edges',
    'Artistic',
    [num('th', 'Edge Thickness', 0, 10, 2), num('k', 'Edge Intensity', 0, 10, 3), num('po', 'Posterization', 0, 6, 2)],
    (t, p, src) => {
      const e = lines(t, src, 0.3 + p.th * 0.32, 0.35 + p.k * 0.28),
        b = t.blur(src, 0.5)
      return t.out(
        src,
        `${LIB}${EDGE} uniform sampler2D e,b; uniform float n,k; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=un(textureLod(b,uv,0.)).rgb; float l=lum(c),x=l*n,w=clamp(fwidth(x),.02,.35),f=floor(x)+smoothstep(.5-w,.5+w,fract(x)); c=setl(c+(c-l)*.18,mix(l,f/n,.8)); vec3 E=edge3(b,uv,1.); float s0=smoothstep(.35,1.1,max(E.r,max(E.g,E.b)))*k*.5; c*=textureLod(e,uv,0.).r*(1.-s0); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { e, b, n: 13 - p.po * 1.65, k: p.k / 10 },
      )
    },
    { ...G, also: 'comic cartoon outline' },
  ),
  def(
    'pastels',
    'Rough Pastels',
    'Artistic',
    [num('ln', 'Stroke Length', 0, 40, 9), num('dt', 'Stroke Detail', 1, 20, 6), ...SURF(100, 18)],
    (t, p, src) => {
      const b = t.blur(src, 1.2),
        u = bump(t, p)
      return t.out(
        b,
        `${LIB}${SLANT}${R45}${RELIEF} uniform sampler2D og,hm; uniform vec2 l; uniform float L,rl,dt; void main(){ vec2 p0=uv*res,d=p0+org; float a=textureLod(og,uv,0.).a; vec4 z=un(slant(p0,V1,L,1.6)),y=un(slant(p0+vec2(3.),V1,L*.5,1.1)); vec3 c=mix(z.rgb,y.rgb,dt); float g=textureLod(hm,uv,0.).r,n=strokes(d+9.,V1,L*1.5+8.,1.35),v=lum(c); float gap=smoothstep(.16,.62,n*.62+g*.62-(1.-v)*.18); vec3 pa=mix(c*.55,vec3(.95,.92,.86)*(.45+.6*v),.7); c+=(c-v)*.4; c=mix(pa,c*1.06+.03,gap); float r=relief(hm,uv,l); c=c*(1.+r*rl*.9)+max(r,0.)*rl*.06; o=vec4(clamp(c,0.,1.)*a,a); }`,
        { ...u, og: src, L: 5 + p.ln * 1.1, rl: p.rl / 18, dt: p.dt / 24 },
      )
    },
    { ...G, also: 'chalk crayon canvas' },
  ),
  def(
    'smudge',
    'Smudge Stick',
    'Artistic',
    [num('ln', 'Stroke Length', 0, 10, 3), num('hi', 'Highlight Area', 0, 20, 4), num('k', 'Intensity', 0, 10, 6)],
    (t, p, src) =>
      t.out(
        src,
        `${LIB}${SLANT}${R45} uniform float L,hi,k; void main(){ vec2 p0=uv*res; vec4 q=textureLod(tex,uv,0.); vec4 z=slant(p0,V1,L,1.25); vec4 w=un(z); vec3 c=w.a>.01?w.rgb:un(q).rgb; float v=lum(c),n=strokes(p0+org+41.,V1,L+7.,1.); c=mix(c,un(q).rgb,smoothstep(.35,.95,v)*.35); float dk=1.-smoothstep(.1,.7,v); c*=1.-(n-.35)*dk*.55*k; float h=smoothstep(1.05-hi*.7,1.25-hi*.5,v+(n-.5)*.25); c=mix(c,1.-(1.-c)*(1.-c)*.85,h*k); c=mix(c,(c-.5)*1.18+.5,k*.5); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { L: 4 + p.ln * 3.2, hi: p.hi / 20, k: p.k / 10 },
      ),
    { ...G, also: 'pastel rub drawing' },
  ),
  def(
    'sponge',
    'Sponge',
    'Artistic',
    [num('sz', 'Brush Size', 0, 10, 2), num('df', 'Definition', 0, 25, 12), num('sm', 'Smoothness', 1, 15, 5)],
    (t, p, src) => {
      const m = median(t, src, 2 + p.sm * 0.45, true),
        b = t.blur(m, 0.5)
      return t.out(
        b,
        `${LIB} uniform sampler2D og; uniform float z,df,sm; void main(){ vec2 p0=uv*res,d=(p0+org)/z; float a=textureLod(og,uv,0.).a; vec2 w=vec2(gn(d*.9),gn(d*.9+37.)); vec4 k=un(T(p0+w*z*.9)); vec3 c=k.a>.01?k.rgb:un(textureLod(og,uv,0.)).rgb; float n=oc(d*.55+w*.5,4),h=1.-abs(oc(d*.8+9.,3))*2.2; float x=smoothstep(.0-sm*.04,.26+sm*.07,n*.8+(h-.55)*.33); float v=lum(c); c=setl(c,v*(1.-(1.-x)*df*.27)+x*df*.06); float e=smoothstep(.0,.12,abs(n*.8+(h-.55)*.33-.1)); c*=.93+.07*e; o=vec4(clamp(c,0.,1.)*a,a); }`,
        { og: src, z: 3.6 + p.sz * 2.4, df: p.df / 18, sm: p.sm / 5 },
      )
    },
    { ...G, also: 'dab painting blotch' },
  ),
  def(
    'underpaint',
    'Underpainting',
    'Artistic',
    [num('sz', 'Brush Size', 0, 40, 8), num('cv', 'Texture Coverage', 0, 40, 18), ...SURF(100, 14)],
    (t, p, src) => {
      const cv = painting(
          t,
          src,
          { size: 11 + p.sz * 0.9, long: 0.95, wide: 0.55, soft: 0.6, dry: 0.2, turn: 1, jit: 0.05, seed: 8 },
          0.28,
          2,
        ),
        b = t.blur(cv, 0.8),
        u = bump(t, p)
      return t.out(
        b,
        `${LIB}${RELIEF} uniform sampler2D og,hm; uniform vec2 l; uniform float rl,k; void main(){ float a=textureLod(og,uv,0.).a,g=textureLod(hm,uv,0.).r; vec3 c=textureLod(tex,uv,0.).rgb; float v=lum(c); float s0=smoothstep(.22,.62,g+.38-k*.5); c=mix(mix(vec3(.86,.82,.74),c,.45),c,s0); float r=relief(hm,uv,l); c=c*(1.+r*rl)+max(r,0.)*rl*.05; o=vec4(clamp(c,0.,1.)*a,a); }`,
        { ...u, og: src, rl: p.rl / 14, k: 1 - p.cv / 40 },
      )
    },
    { ...G, also: 'canvas painting base' },
  ),
  def(
    'watercolor',
    'Watercolor',
    'Artistic',
    [num('dt', 'Brush Detail', 1, 14, 8), num('sh', 'Shadow Intensity', 0, 10, 2), num('tx', 'Texture', 1, 3, 1.5)],
    (t, p, src) => {
      // flat washes with wobbly borders; pigment gathers at the rims, settles in the paper and drifts in the wet parts
      const s = 1 - (p.dt - 1) / 13,
        m = median(t, src, 2.5 + s * 6, true),
        fl = flowOf(t, m, 2 + s * 3),
        k = paint(t, m, fl, 3 + s * 5, 9)
      t.drop(m, fl)
      const w = t.p(
          k,
          `${LIB} uniform float a; void main(){ vec2 d=uv*res+org; vec2 v=vec2(oc(d*.045,4),oc(d*.045+51.,4))*a+vec2(gn(d*.33),gn(d*.33+9.))*a*.16; vec4 q=un(T(uv*res+v)); vec3 c=q.rgb; float l=lum(c)*7.,f=fract(l),i=floor(l); c=setl(c,mix(lum(c),(i+smoothstep(.25,.75,f))/7.,.55)); o=vec4(c,1.)*q.a; }`,
          { a: 4 + s * 7 },
          { hdr: true },
        ),
        b1 = t.blur(w, 1.1),
        b2 = t.blur(w, 4),
        hm = surface(t, 'paper', 0.9)
      return t.out(
        src,
        `${LIB}${EDGE}${RELIEF} uniform sampler2D w0,b1,b2,hm; uniform float sh,tx; vec3 pig(vec3 c,float d){ return c-(c-c*c)*(d-1.); } void main(){ vec4 q=textureLod(tex,uv,0.); vec2 d=uv*res+org; vec4 z=un(textureLod(w0,uv,0.)); vec3 c=z.a>.01?z.rgb:vec3(1); vec3 x=textureLod(b1,uv,0.).rgb,y=textureLod(b2,uv,0.).rgb; float df=max(0.,lum(y)-lum(x)),dc=length(y-x); vec3 E=edge3(b1,uv,1.); float e=smoothstep(.06,.55,max(E.r,max(E.g,E.b)))*.55+smoothstep(.012,.12,df)*.9+dc*.9; c=1.-(1.-c)*(1.-c*.30-.07); float l=lum(c); c+=(c-l)*.28; c=clamp(c,0.,1.); float fl=oc(d*.0085,5)*1.5+.25*oc(d*.05,3),g=textureLod(hm,uv,0.).r; float de=1.+e*.85+fl*.75+(.5-g)*.75*tx+sh*(1.-smoothstep(.1,.6,l))*1.1; c=pig(c,clamp(de,.15,3.6)); float lit=smoothstep(.80,.98,l+(g-.5)*.12); c=mix(c,vec3(.985,.975,.95),lit*.75); c*=1.+relief(hm,uv,vec2(-.6,-.8))*.16*tx; o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { w0: w, b1, b2, hm, sh: p.sh / 10, tx: p.tx / 1.5 },
      )
    },
    { ...G, also: 'aquarelle painting wash paper' },
  ),
]

export const BRUSHES: FilterDef[] = [
  def(
    'accent',
    'Accented Edges',
    'Brush Strokes',
    [num('w', 'Edge Width', 1, 14, 2), num('br', 'Edge Brightness', 0, 50, 38), num('sm', 'Smoothness', 1, 15, 5)],
    (t, p, src) => {
      const b = t.blur(src, 0.4 + p.sm * 0.3),
        fl = flowOf(t, b, 1.5 + p.sm * 0.2),
        k = paint(t, src, fl, 2 + p.sm * 0.35, 8),
        e = lic(
          t,
          t.p(
            b,
            `${LIB}${EDGE} uniform float w; void main(){ vec3 e=edge3(tex,uv,w); o=vec4(vec3(smoothstep(.07,.55,max(e.r,max(e.g,e.b)))),1.); }`,
            { w: Math.max(1, p.w * 0.55) },
            { hdr: true },
          ),
          fl,
          2 + p.sm * 0.5,
        )
      return t.out(
        k,
        `uniform sampler2D e,og; uniform float br; void main(){ vec4 q=un(textureLod(tex,uv,0.)); float a=textureLod(og,uv,0.).a,x=textureLod(e,uv,0.).r; vec3 c=q.rgb; c=br>0.?mix(c,1.-(1.-c)*(1.-min(1.,x*br*1.25))*(1.-c*x*br*.6),1.):c*(1.+x*br*.95); o=vec4(clamp(c,0.,1.)*a,a); }`,
        { e, og: src, br: (p.br - 25) / 25 },
      )
    },
    { ...G, also: 'outline chalk ink' },
  ),
  def(
    'angled',
    'Angled Strokes',
    'Brush Strokes',
    [num('ba', 'Direction Balance', 0, 100, 50), num('ln', 'Stroke Length', 3, 50, 15), num('sh', 'Sharpness', 0, 10, 3)],
    (t, p, src) =>
      t.out(
        t.p(
          src,
          `${LIB}${SLANT}${R45} uniform float L,ba; void main(){ vec2 p0=uv*res; float v=lum(un(textureLod(tex,uv,0.)).rgb); vec4 a=slant(p0,V1,L,1.5),b=slant(p0,V2,L,1.5); float m=gn((p0+org)*.03)*.12; o=mix(b,a,smoothstep(-.05,.05,v+m-ba)); }`,
          { L: p.ln, ba: 1 - p.ba / 100 },
          { hdr: true },
        ),
        SHARP,
        { og: src, k: (p.sh / 10) * 1.4, ct: 1.04 },
      ),
    { ...G, also: 'diagonal brush' },
  ),
  def(
    'crosshatch',
    'Crosshatch',
    'Brush Strokes',
    [num('ln', 'Stroke Length', 3, 50, 9), num('sh', 'Sharpness', 0, 20, 6), num('k', 'Strength', 1, 3, 1)],
    (t, p, src) => {
      let cur: RT = src
      for (let i = 0; i < Math.round(p.k); i++) {
        const n = t.p(
          cur,
          `${LIB}${SLANT}${R45} uniform float L; void main(){ vec2 p0=uv*res; vec4 a=slant(p0,V1,L,1.15),b=slant(p0+.7,V2,L,1.15); vec2 d=p0+org; float x=strokes(d,V1,L*1.4+3.,1.1),y=strokes(d+23.,V2,L*1.4+3.,1.1); vec4 z=mix(a,b,step(x,y)); float g=(max(x,y)-.62); o=vec4(clamp(z.rgb+g*.27*z.a,0.,z.a),z.a); }`,
          { L: p.ln },
          { hdr: true },
        )
        if (cur !== src) t.drop(cur)
        cur = n
      }
      return t.out(cur, SHARP, { og: src, k: (p.sh / 20) * 1.8, ct: 1.03 })
    },
    { ...G, also: 'pencil hatch drawing' },
  ),
  def(
    'darkstrokes',
    'Dark Strokes',
    'Brush Strokes',
    [num('ba', 'Balance', 0, 10, 5), num('bk', 'Black Intensity', 0, 10, 5), num('wh', 'White Intensity', 0, 10, 2)],
    (t, p, src) =>
      t.out(
        t.p(
          src,
          `${LIB}${SLANT}${R45} uniform float ba,bk,wh; void main(){ vec2 p0=uv*res,d=p0+org; float v=lum(un(textureLod(tex,uv,0.)).rgb); vec4 a=slant(p0,V2,7.,1.2),b=slant(p0,V1,20.,1.4); float m=smoothstep(-.12,.12,v-ba); vec4 z=un(mix(a,b,m)); float n=strokes(d,V2,11.,1.25),w=strokes(d+61.,V1,30.,1.5); vec3 c=z.rgb; c*=1.-(1.-smoothstep(ba*.55,ba*1.35,v+(n-.5)*.5))*bk*.95; c=mix(c,vec3(1),smoothstep(ba+.18,1.12,v+(w-.5)*.5)*wh*.85); o=vec4(clamp(c,0.,1.),1.)*z.a; }`,
          { ba: 0.12 + (p.ba / 10) * 0.62, bk: p.bk / 10, wh: p.wh / 10 },
          { hdr: true },
        ),
        SHARP,
        { og: src, k: 0.5, ct: 1.05 },
      ),
    { ...G, also: 'ink drama' },
  ),
  def(
    'inkoutlines',
    'Ink Outlines',
    'Brush Strokes',
    [num('ln', 'Stroke Length', 1, 50, 5), num('dk', 'Dark Intensity', 0, 50, 22), num('lt', 'Light Intensity', 0, 50, 12)],
    (t, p, src) => {
      const e = lines(t, src, 0.8, 1.2),
        z = t.p(
          src,
          `${LIB}${SLANT}${R45} uniform float L; void main(){ vec2 p0=uv*res; o=mix(slant(p0,V1,L,1.1),slant(p0,V2,L,1.1),smoothstep(-.1,.1,gn((p0+org)*.05))); }`,
          { L: 2 + p.ln },
          { hdr: true },
        )
      return t.out(
        z,
        `${LIB}${STROKES}${R45} uniform sampler2D e,og; uniform float dk,lt,L; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 d=uv*res+org; float a=textureLod(og,uv,0.).a; vec3 c=q.rgb; float v=lum(c),n=strokes(d,V1,L*2.+6.,.95),m=strokes(d+9.,V2,L*2.+6.,.95); float ink=1.-textureLod(e,uv,0.).r; ink=max(ink*1.15,(1.-smoothstep(.08,.5,v+(n-.35)*.75))*.9); ink=max(ink,(1.-smoothstep(.0,.28,v+(m-.35)*.6))*.8); c=mix(c,c*c*.35,clamp(ink*dk*1.5,0.,1.)); c=mix(c,1.-(1.-c)*(1.-c),smoothstep(.45,1.,v+(n-.5)*.3)*lt*1.3); o=vec4(clamp(c,0.,1.)*a,a); }`,
        { e, og: src, dk: p.dk / 50, lt: p.lt / 50, L: p.ln },
      )
    },
    { ...G, also: 'pen comic outline' },
  ),
  def(
    'spatter',
    'Spatter',
    'Brush Strokes',
    [num('r', 'Spray Radius', 0, 25, 10), num('sm', 'Smoothness', 1, 15, 5)],
    (t, p, src) =>
      t.out(
        src,
        `${LIB} uniform float r,z; vec4 S(vec2 p0){ vec2 d=(p0+org)/z; vec2 i=floor(d),b=vec2(0); float m=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y),h=e+h22(e); float k=length(d-h); if(k<m){ m=k; b=e; } } vec2 v=(h22(b+17.)-.5)*r*1.5; v*=.35+h21(b+5.); v+=vec2(gn(d*.31),gn(d*.31+43.))*r*.55; return T(p0+v); } void main(){ vec2 p0=uv*res; o=(S(p0+vec2(.25,.1))+S(p0-vec2(.25,.1))+S(p0+vec2(-.1,.3))+S(p0-vec2(-.1,.3)))*.25; }`,
        { r: p.r, z: 1 + p.sm * 0.42 },
      ),
    { ...G, also: 'spray airbrush' },
  ),
  def(
    'sprayed',
    'Sprayed Strokes',
    'Brush Strokes',
    [
      num('ln', 'Stroke Length', 0, 20, 12),
      num('r', 'Spray Radius', 0, 25, 7),
      pick('dir', 'Stroke Direction', 'rd', ['rd', 'Right Diagonal'], ['h', 'Horizontal'], ['ld', 'Left Diagonal'], ['v', 'Vertical']),
    ],
    (t, p, src) => {
      const v = { rd: [0.7071, -0.7071], h: [1, 0], ld: [0.7071, 0.7071], v: [0, 1] }[p.dir as string] ?? [1, 0]
      return t.out(
        t.p(
          src,
          `${LIB}${SLANT} uniform vec2 v; uniform float L,r; void main(){ vec2 p0=uv*res,d=p0+org; float n=strokes(d,v,L*1.6+4.,1.5)-.5,m=strokes(d+71.,v,L*.8+3.,1.)-.5; vec2 e=vec2(-v.y,v.x)*(n*1.4+m*.8)*r+v*m*r*1.3+(h22(floor(d))-.5)*r*.16; o=slant(p0+e,v,L*.8+1.,1.3); }`,
          { v, L: p.ln, r: p.r },
          { hdr: true },
        ),
        SHARP,
        { og: src, k: 0.5, ct: 1.03, free: 1 },
      )
    },
    { ...G, also: 'diagonal spray brush' },
  ),
  def(
    'sumie',
    'Sumi-e',
    'Brush Strokes',
    [num('w', 'Stroke Width', 3, 15, 8), num('pr', 'Stroke Pressure', 0, 15, 4), num('ct', 'Contrast', 0, 40, 14)],
    (t, p, src) => {
      const b = t.blur(src, p.w * 0.22),
        z = t.p(
          b,
          `${LIB}${SLANT}${R45} uniform float w; void main(){ vec2 p0=uv*res; vec4 a=slant(p0,V1,w*2.6,w*.42),b=slant(p0+5.,V1,w*1.2,w*.25); o=mix(a,b,.45); }`,
          { w: p.w },
          { hdr: true },
        ),
        e = lines(t, src, 1 + p.w * 0.16, 0.8)
      return t.out(
        z,
        `${LIB}${STROKES}${R45} uniform sampler2D e,og; uniform float pr,ct,w; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 d=uv*res+org; float a=textureLod(og,uv,0.).a; vec3 c=q.rgb; float v=lum(c),n=strokes(d+13.,V1,w*4.,w*.3); c=(c-.5)*(1.+ct*.9)+.5+ct*.05; float ink=(1.-smoothstep(.08,.5,v+(n-.5)*.55))*(.35+pr); ink=max(ink,(1.-textureLod(e,uv+(vec2(gn(d*.09),gn(d*.09+9.)))*w*.25/res,0.).r)*(.5+pr)*(.55+.6*n)); c=mix(c,c*c*.12,clamp(ink,0.,1.)); o=vec4(clamp(c,0.,1.)*a,a); }`,
        { e, og: src, pr: p.pr / 10, ct: p.ct / 40, w: p.w },
      )
    },
    { ...G, also: 'japanese ink wet brush' },
  ),
]
