import type { RT } from '../../engine/gl'
import { angle, num, pick, seed, type FCtx, type FilterDef } from './kit'
import { bump, SURF } from './art'
import { def, dir, EDGE, flowOf, LIB, lic, RELIEF, STROKES, surface, sv, type Work } from './tools'

const G = { gallery: true }
/** Most sketches are drawn in the foreground color `A` on the background color `B`. */
const AB = `uniform vec3 A,B; `
const ink = (c: FCtx) => ({ A: c.fg, B: c.bg })
const V45 = `const vec2 V1=vec2(.7071,-.7071),V2=vec2(.7071,.7071);
`
/** Brightness of the picture, blurred, in red. */
const tone = (t: Work, src: RT, r: number) => {
  const a = t.p(src, `${LIB} void main(){ vec4 q=un(textureLod(tex,uv,0.)); o=vec4(vec3(mix(1.,lum(q.rgb),q.a)),1.); }`, {}, { hdr: true }),
    b = t.blur(a, r)
  t.drop(a)
  return b
}
const END = `o=vec4(clamp(c,0.,1.)*q.a,q.a); }`
const HEADER = `void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 p=uv*res,d=p+org; vec3 c=q.rgb; float v=lum(c); `

export const SKETCH: FilterDef[] = [
  def(
    'basrelief',
    'Bas Relief',
    'Sketch',
    [num('dt', 'Detail', 1, 15, 13), num('sm', 'Smoothness', 1, 15, 3), angle('la', 'Light', 130)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.3 + p.sm * 0.35 + (15 - p.dt) * 0.25),
        b = tone(t, src, 9 + p.sm)
      return t.out(
        src,
        `${LIB}${RELIEF}${AB} uniform sampler2D a,b; uniform vec2 l; uniform float k; ${HEADER} float h=textureLod(a,uv,0.).r,g=textureLod(b,uv,0.).r; float x=.5+relief(a,uv,l)*k+relief(b,uv,l)*k*1.4+(h-g)*.35+(g-.5)*.22; c=mix(A,B,smoothstep(.08,.92,x)); ${END}`,
        { ...ink(c), a, b, l: dir(p.la), k: 1.6 + p.dt * 0.16 + p.sm * 0.12 },
      )
    },
    { ...G, also: 'carved stone emboss' },
  ),
  def(
    'chalk',
    'Chalk & Charcoal',
    'Sketch',
    [num('ca', 'Charcoal Area', 0, 20, 8), num('cl', 'Chalk Area', 0, 20, 8), num('pr', 'Stroke Pressure', 0, 5, 1.5)],
    (t, p, src, c) => {
      const a = tone(t, src, 1),
        hm = surface(t, 'paper', 0.75)
      return t.out(
        src,
        `${LIB}${STROKES}${V45}${AB} uniform sampler2D a,hm; uniform float ca,cl,pr; ${HEADER} v=textureLod(a,uv,0.).r*.7+v*.3; float g=textureLod(hm,uv,0.).r,n=strokes(d,V1,16.,1.25),m=strokes(d+47.,V2,16.,1.25); float s0=.16+.18*(1.-pr); float k=smoothstep(-s0,s0,ca-v+(.5-n)*.42+(.5-g)*.34),w=smoothstep(-s0,s0,v-1.+cl+(.5-m)*.42+(g-.5)*.34); c=mix(mix(A,B,.55),B,clamp(w*(.62+.38*pr),0.,1.)); c=mix(c,A,clamp(k*(.68+.32*pr),0.,1.)); ${END}`,
        { ...ink(c), a, hm, ca: (p.ca / 20) * 0.95, cl: (p.cl / 20) * 0.95, pr: Math.min(1, (p.pr / 5) * 1.6) },
      )
    },
    { ...G, also: 'drawing pencil gray' },
  ),
  def(
    'charcoal',
    'Charcoal',
    'Sketch',
    [num('th', 'Charcoal Thickness', 1, 7, 2), num('dt', 'Detail', 0, 5, 4), num('ba', 'Light/Dark Balance', 0, 100, 50)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.6 + (5 - p.dt) * 0.7),
        hm = surface(t, 'paper', 0.8)
      return t.out(
        src,
        `${LIB}${EDGE}${STROKES}${V45}${AB} uniform sampler2D a,hm; uniform float th,ba,dt; ${HEADER} float x=textureLod(a,uv,0.).r,g=textureLod(hm,uv,0.).r,n=strokes(d,V1,22.,.8+th*.28),m=strokes(d+33.,V1,9.,.7+th*.15); vec2 w=vec2(gn(d*.07),gn(d*.07+19.))*1.3; float e=edge3(a,uv+w/res,.8+th*.45).r; float D=pow(clamp(1.-x+ba,0.,1.),1.5); float k=smoothstep(-.2,.24,D*1.18-n*.62-m*.2-g*.34+.12); k=max(k*.92,smoothstep(.09,.42,e*(.6+.55*g+.3*m))); k=max(k,smoothstep(.1,.6,D-.35)*(.35+.5*(1.-g))); c=mix(B,A,clamp(k,0.,1.)); ${END}`,
        { ...ink(c), a, hm, th: p.th, ba: ((p.ba - 50) / 100) * 0.9, dt: p.dt / 5 },
      )
    },
    { ...G, also: 'drawing coal' },
  ),
  def(
    'chrome',
    'Chrome',
    'Sketch',
    [num('dt', 'Detail', 0, 10, 4), num('sm', 'Smoothness', 0, 10, 7)],
    (t, p, src) => {
      // the tones become a wavy metal surface that mirrors a bright sky over a dark horizon
      const a = tone(t, src, 1.6 + p.sm * 0.95),
        b = tone(t, src, 7 + p.sm * 2.6),
        fl = flowOf(t, a, 3),
        h = lic(
          t,
          t.p(
            a,
            `uniform sampler2D b; uniform float k; void main(){ o=vec4(mix(textureLod(b,uv,0.).r,textureLod(tex,uv,0.).r,k),0,0,1); }`,
            { b, k: 0.45 + p.dt * 0.055 },
            { hdr: true },
          ),
          fl,
          2 + p.sm * 0.5,
          { hdr: true },
        )
      return t.out(
        src,
        `${LIB} uniform sampler2D h; uniform float dt; float H(vec2 e){ return textureLod(h,uv+e*1.5/res,0.).r; } float env(float y){ float w=clamp(fwidth(y),.03,.5); y=clamp(y,-1.,1.); float k=max(y,0.),j=max(-y,0.); return mix(mix(.04,.74,pow(j,1.3)),mix(1.,.40,pow(k,.65)),smoothstep(-w,w,y)); } ${HEADER} float z=H(vec2(0)); vec2 g=vec2(H(vec2(1,0))-H(vec2(-1,0)),H(vec2(0,1))-H(vec2(0,-1))); vec3 N=normalize(vec3(-g*(16.+dt*26.),1.)); float r=N.x*.45+N.y*1.05; float f=sin((z*(1.15+dt*1.7)+r*.55)*PI*2.); float x=env(f*.86+r*.18)*.78+env(-r*1.35+.12)*.34-.05; float sp=pow(max(0.,dot(N,normalize(vec3(-.4,-.62,1.5)))),50.); x=smoothstep(.02,.98,x)+sp*.35*smoothstep(.05,.3,length(N.xy)); c=vec3(x); ${END}`,
        { h, dt: p.dt / 10 },
      )
    },
    { ...G, also: 'metal liquid silver mirror' },
  ),
  def(
    'conte',
    'Conté Crayon',
    'Sketch',
    [num('fl', 'Foreground Level', 1, 15, 11), num('bl', 'Background Level', 1, 15, 7), ...SURF(100, 6)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.9),
        u = bump(t, p)
      return t.out(
        src,
        `${LIB}${RELIEF}${AB} uniform sampler2D a,hm; uniform vec2 l; uniform float rl,fl,bl; ${HEADER} v=textureLod(a,uv,0.).r*.6+v*.4; float g=textureLod(hm,uv,0.).r-.55,n=h21(floor(d))-.5,m=gn(d*.5)*.5; float k=smoothstep(-.1,.13,fl-v+g*.42+n*.12+m*.12),w=smoothstep(-.1,.13,v-1.+bl-g*.42+n*.12+m*.12); c=mix(mix(A,B,.5),B,w); c=mix(c,A,k*(1.-w)); c*=1.+relief(hm,uv,l)*rl; ${END}`,
        { ...ink(c), a, ...u, rl: (p.rl / 6) * 0.5, fl: (p.fl / 15) * 0.52, bl: (p.bl / 15) * 0.95 },
      )
    },
    { ...G, also: 'chalk drawing sanguine' },
  ),
  def(
    'graphicpen',
    'Graphic Pen',
    'Sketch',
    [
      num('ln', 'Stroke Length', 1, 15, 13),
      num('ba', 'Light/Dark Balance', 0, 100, 50),
      pick('dir', 'Stroke Direction', 'rd', ['rd', 'Right Diagonal'], ['h', 'Horizontal'], ['ld', 'Left Diagonal'], ['v', 'Vertical']),
    ],
    (t, p, src, c) => {
      const a = tone(t, src, 0.7),
        b = tone(t, src, 12),
        v = { rd: [0.7071, -0.7071], h: [1, 0], ld: [0.7071, 0.7071], v: [0, 1] }[p.dir as string] ?? [1, 0]
      return t.out(
        src,
        `${LIB}${STROKES}${AB} uniform sampler2D a,b; uniform vec2 v0; uniform float L,ba; float pen(vec2 d){ float x=textureLod(a,(d-org)/res,0.).r,y=textureLod(b,(d-org)/res,0.).r,n=strokes(d,v0,L,.62),m=strokes(d+57.,v0,L*1.8,1.1); x=x+(x-y)*.7; return smoothstep(-.035,.035,1.-x+ba-(.10+n*.62+m*.26)); } ${HEADER} float k=(pen(d+vec2(.25))+pen(d-vec2(.25))+pen(d+vec2(.25,-.25))+pen(d+vec2(-.25,.25)))*.25; c=mix(B,A,k); ${END}`,
        { ...ink(c), a, b, v0: v, L: 2 + p.ln * 2, ba: (p.ba - 50) / 100 },
      )
    },
    { ...G, also: 'ink lines drawing' },
  ),
  def(
    'halftone',
    'Halftone Pattern',
    'Sketch',
    [
      num('sz', 'Size', 1, 12, 3),
      num('ct', 'Contrast', 0, 50, 8),
      pick('md', 'Pattern Type', 'dot', ['circle', 'Circle'], ['dot', 'Dot'], ['line', 'Line']),
    ],
    (t, p, src, c) => {
      const n = 2 + p.sz * 1.7,
        a = tone(t, src, n * 0.28)
      return t.out(
        src,
        `${LIB}${AB} uniform sampler2D a; uniform float n,ct,md; float scr(vec2 p){ vec2 d=p+org; float x=textureLod(a,clamp(p/res,0.,1.),0.).r; x=clamp((x-.5)*(1.+ct*3.)+.5,0.,1.); float s0; if(md<.5){ float r=length(p-res*.5)/n; s0=.5+.5*cos(r*2.*PI); } else if(md<1.5){ vec2 g=rot(PI/4.)*d/n*PI*1.4142; s0=.5+.25*(cos(g.x)+cos(g.y)); } else s0=.5+.5*cos(d.y/n*2.*PI); float w=.5*(md>.5&&md<1.5?1.4142:2.)/n; return smoothstep(-w,w,x-mix(.03,.97,s0)); } ${HEADER} float k=(scr(p+vec2(.25,.12))+scr(p+vec2(-.12,.25))+scr(p-vec2(.25,.12))+scr(p+vec2(.12,-.25)))*.25; c=mix(A,B,k); ${END}`,
        { ...ink(c), a, n, ct: p.ct / 50, md: { circle: 0, dot: 1, line: 2 }[p.md as string] ?? 1 },
      )
    },
    { ...G, also: 'print newspaper dots screen' },
  ),
  def(
    'notepaper',
    'Note Paper',
    'Sketch',
    [num('ba', 'Image Balance', 0, 50, 25), num('gr', 'Graininess', 0, 20, 10), num('rl', 'Relief', 0, 25, 11)],
    (t, p, src, c) => {
      const a = tone(t, src, 1.6),
        h = t.p(
          a,
          `${LIB} uniform float ba,gr; void main(){ vec2 d=uv*res+org; float v=textureLod(tex,uv,0.).r; float m=smoothstep(-.035,.035,v-ba+gn(d*.12)*.025); float n=gn(d*.55)*.5+gn(d*.27+9.)*.4+(h21(floor(d))-.5)*.4; o=vec4(m*.8+n*gr*.32,m,0,1); }`,
          { ba: p.ba / 50, gr: p.gr / 20 },
          { hdr: true },
        ),
        b = t.blur(h, 0.7)
      return t.out(
        src,
        `${LIB}${RELIEF}${AB} uniform sampler2D b; uniform float rl; ${HEADER} vec4 z=textureLod(b,uv,0.); float r=relief(b,uv,vec2(-.6,-.8)); c=mix(mix(A,B,.42),mix(A,B,.86),z.g); c*=1.+r*rl; c+=max(r,0.)*rl*.12; ${END}`,
        { ...ink(c), b, rl: p.rl / 11 },
      )
    },
    { ...G, also: 'handmade paper cut emboss' },
  ),
  def(
    'photocopy',
    'Photocopy',
    'Sketch',
    [num('dt', 'Detail', 1, 24, 8), num('dk', 'Darkness', 1, 50, 12)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.5),
        b = tone(t, src, 1.5 + p.dt * 0.6)
      return t.out(
        src,
        `${LIB}${AB} uniform sampler2D a,b; uniform float k; ${HEADER} float x=textureLod(a,uv,0.).r,y=textureLod(b,uv,0.).r; float D=(y-x)/(y+.22); float i=smoothstep(.012,.34/k,D); i+=smoothstep(.30,.0,x)*.22; i*=.86+.28*(h21(floor(d))-.35)+.12*gn(d*.4); c=mix(B,A,clamp(i,0.,1.)); ${END}`,
        { ...ink(c), a, b, k: 0.5 + p.dk / 10 },
      )
    },
    { ...G, also: 'xerographic copy scan outline' },
  ),
  def(
    'plaster',
    'Plaster',
    'Sketch',
    [num('ba', 'Image Balance', 0, 50, 22), num('sm', 'Smoothness', 1, 15, 3), angle('la', 'Light', 90)],
    (t, p, src, c) => {
      const a = tone(t, src, 1.4 + p.sm * 0.5),
        h = t.p(
          a,
          `${LIB} uniform float ba; void main(){ float v=textureLod(tex,uv,0.).r; float m=1.-smoothstep(-.05,.05,v-ba); o=vec4(m,v,0,1); }`,
          { ba: p.ba / 50 },
          { hdr: true },
        ),
        b = t.blur(h, 1.4 + p.sm * 0.35),
        w = t.blur(h, 5 + p.sm)
      return t.out(
        src,
        `${LIB}${RELIEF}${AB} uniform sampler2D b,w; uniform vec2 l; ${HEADER} vec4 z=textureLod(b,uv,0.); float r=relief(b,uv,l)*1.5+relief(w,uv,l)*2.2; float x=mix(.78+.16*(1.-uv.y),.16+.12*uv.y,smoothstep(.35,.65,z.r)); float ao=textureLod(w,uv,0.).r*(1.-z.r); x=x-ao*.28+r*.62+pow(max(r,0.),2.)*.6; c=mix(A,B,clamp(x,0.,1.)); ${END}`,
        { ...ink(c), b, w, l: dir(p.la) },
      )
    },
    { ...G, also: 'molded 3d clay' },
  ),
  def(
    'reticulation',
    'Reticulation',
    'Sketch',
    [num('ds', 'Density', 0, 50, 14), num('fl', 'Foreground Level', 0, 50, 34), num('bl', 'Background Level', 0, 50, 12)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.9)
      return t.out(
        src,
        `${LIB}${AB} uniform sampler2D a; uniform float ds,fl,bl; ${HEADER} v=textureLod(a,uv,0.).r; float z=mix(.34,.85,ds); vec2 w=vec2(gn(d*z*.5),gn(d*z*.5+31.))*1.3; float n=1.-abs(gn(d*z+w))*1.7,m=h21(floor(d)); float x=n*.72+m*.28; float D=pow(clamp(1.-v,0.,1.),mix(1.9,.65,fl)); float k=smoothstep(-.17,.17,D*1.12-x*.98+.02); k=max(k,smoothstep(.62,1.02,D)*.9); k*=1.-bl*.55*smoothstep(.3,1.,v); c=mix(B,A,clamp(k,0.,1.)); ${END}`,
        { ...ink(c), a, ds: p.ds / 50, fl: p.fl / 50, bl: p.bl / 50 },
      )
    },
    { ...G, also: 'film emulsion grain' },
  ),
  def(
    'stamp',
    'Stamp',
    'Sketch',
    [num('ba', 'Light/Dark Balance', 0, 50, 25), num('sm', 'Smoothness', 1, 50, 5)],
    (t, p, src, c) => {
      const a = tone(t, src, 0.6 + p.sm * 0.4)
      return t.out(
        src,
        `${LIB}${AB} uniform sampler2D a; uniform float ba; ${HEADER} float x=textureLod(a,uv,0.).r+gn(d*.09)*.018+gn(d*.31)*.012; float w=max(fwidth(x)*.75,.004); float k=1.-smoothstep(-w,w,x-ba); float g=oc(d*.12,4)*.5+gn(d*.7)*.25; k*=1.-smoothstep(.30,.5,g)*.55; c=mix(B,A,k); ${END}`,
        { ...ink(c), a, ba: p.ba / 50 },
      )
    },
    { ...G, also: 'rubber ink threshold' },
  ),
  def(
    'torn',
    'Torn Edges',
    'Sketch',
    [num('ba', 'Image Balance', 0, 50, 25), num('sm', 'Smoothness', 1, 15, 11), num('ct', 'Contrast', 1, 25, 17)],
    (t, p, src, c) => {
      const a = tone(t, src, 1.2)
      return t.out(
        src,
        `${LIB}${AB} uniform sampler2D a; uniform float ba,sm,ct; ${HEADER} float r=mix(9.,2.,sm); vec2 w=vec2(oc(d*.16,4),oc(d*.16+77.,4))*r+(h22(floor(d))-.5)*r*.55; float x=textureLod(a,uv+w/res,0.).r+oc(d*.3,3)*.05; float s0=mix(.42,.02,ct); float k=smoothstep(-s0,s0,x-ba); float g=(h21(floor(d))-.5)*.1; c=mix(A,B,clamp(k*.96+.02+g*(1.-ct*.6),0.,1.)); ${END}`,
        { ...ink(c), a, ba: p.ba / 50, sm: p.sm / 15, ct: p.ct / 25 },
      )
    },
    { ...G, also: 'ragged paper' },
  ),
  def(
    'waterpaper',
    'Water Paper',
    'Sketch',
    [num('fl', 'Fiber Length', 3, 50, 15), num('br', 'Brightness', 0, 100, 60), num('ct', 'Contrast', 0, 100, 80)],
    (t, p, src) =>
      t.out(
        src,
        `${LIB}${STROKES} uniform float L,br,ct; vec3 run(vec2 p,vec2 v,float n){ vec3 a=vec3(0); float w=0.; for(int i=0;i<10;i++){ vec4 z=T(p+v*L*((float(i)+.5)/10.-.5+n)); a+=z.rgb; w+=z.a; } return w>.01?a/w:vec3(1); } ${HEADER} float a=strokes(d,vec2(1,0),L*1.5+5.,1.05),b=strokes(d+91.,vec2(0,1),L*1.5+5.,1.05); vec3 x=run(p,vec2(1,0),(a-.5)*1.5),y=run(p,vec2(0,1),(b-.5)*1.5); float m=smoothstep(-.14,.14,a-b); c=mix(y,x,m); float f=max(a,b); v=lum(c); c=(c-.5)*(.45+ct*.72)+.5+(br-.5)*.42; c*=.80+.34*f; c=mix(c,vec3(1),smoothstep(.62,1.,f)*.22*(.4+v)); ${END}`,
        { L: p.fl, br: p.br / 100, ct: p.ct / 100 },
      ),
    { ...G, also: 'wet fiber paint bleed' },
  ),
]

/** Closest and second closest cell point: where the closest is, how far the border is, and its random number. */
const CELLS = `uniform vec2 sd; vec4 cells(vec2 q,out vec2 id){ vec2 i=floor(q),b=vec2(0); float m=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y),h=e+.5+(h22(e+sd)-.5)*.82; float k=dot(q-h,q-h); if(k<m){ m=k; b=h; id=e; } } float z=9.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec2 e=i+vec2(x,y); if(e==id) continue; vec2 h=e+.5+(h22(e+sd)-.5)*.82,n=h-b; z=min(z,dot((h+b)*.5-q,normalize(n))); } return vec4(b,z,h21(id+sd+3.)); }
`
export const TEXTURE: FilterDef[] = [
  def(
    'craquelure',
    'Craquelure',
    'Texture',
    [num('sp', 'Crack Spacing', 2, 100, 24), num('dp', 'Crack Depth', 0, 10, 6), num('br', 'Crack Brightness', 0, 10, 5), seed()],
    (t, p, src) => {
      const h = t.p(
          src,
          `${LIB}${CELLS} uniform float n; void main(){ vec2 d=uv*res+org; vec2 w=vec2(oc(d/n*.8,4),oc(d/n*.8+31.,4)); vec2 id,q=d/n+w*.55; float a=cells(q*.8,id).z*n/.8,b=cells(q*2.1+7.,id).z*n/2.1; float on=smoothstep(.0,.3,gn(d/n*.45+3.)+.12); float x=.5+1.1*max(0.,.5+gn(d/n*.7)); float k=1.-smoothstep(.0,x*1.7,a),y=(1.-smoothstep(.0,x*1.,b))*on*.75; o=vec4(1.-max(k,y)+gn(d*.35)*.045+gn(d*.11)*.06,0,0,1); }`,
          { n: 6 + p.sp * 1.5, sd: sv(p.seed) },
          { hdr: true },
        ),
        b = t.blur(h, 0.55)
      return t.out(
        src,
        `${LIB}${RELIEF} uniform sampler2D b; uniform float dp,br; ${HEADER} float x=textureLod(b,uv,0.).r,r=relief(b,uv,vec2(-.6,-.8)); float k=clamp(1.-x,0.,1.); c*=1.-k*dp*mix(1.1,.35,br); c*=1.+r*dp*.8; c+=max(r,0.)*dp*.12; ${END}`,
        { b, dp: p.dp / 6, br: p.br / 10 },
      )
    },
    { ...G, also: 'cracks old paint' },
  ),
  def(
    'grain',
    'Grain',
    'Texture',
    [
      num('k', 'Intensity', 0, 100, 40, { unit: '%' }),
      num('ct', 'Contrast', 0, 100, 50, { unit: '%' }),
      pick(
        'ty',
        'Grain Type',
        'regular',
        ['regular', 'Regular'],
        ['soft', 'Soft'],
        ['sprinkles', 'Sprinkles'],
        ['clumped', 'Clumped'],
        ['contrasty', 'Contrasty'],
        ['enlarged', 'Enlarged'],
        ['stippled', 'Stippled'],
        ['horizontal', 'Horizontal'],
        ['vertical', 'Vertical'],
        ['speckle', 'Speckle'],
      ),
      seed(),
    ],
    (t, p, src, c) => {
      const n =
        (
          {
            regular: 'h23(floor(d))-.5',
            soft: 'vec3(gn(d*.7),gn(d*.7+31.),gn(d*.7+67.))*.55',
            sprinkles: 'vec3(0)',
            clumped: 'vec3(gn(d*.42)+gn(d*.9)*.5,gn(d*.42+31.)+gn(d*.9+3.)*.5,gn(d*.42+67.)+gn(d*.9+9.)*.5)*.6',
            contrasty: '(h23(floor(d))-.5)*1.5',
            enlarged: 'h23(floor(d/2.5))-.5',
            stippled: 'vec3(0)',
            horizontal:
              'vec3(vn(vec2(d.x/70.,floor(d.y)*1.7)),vn(vec2(d.x/70.+9.,floor(d.y)*1.7+5.)),vn(vec2(d.x/70.+19.,floor(d.y)*1.7+15.)))-.5',
            vertical:
              'vec3(vn(vec2(d.y/70.,floor(d.x)*1.7)),vn(vec2(d.y/70.+9.,floor(d.x)*1.7+5.)),vn(vec2(d.y/70.+19.,floor(d.x)*1.7+15.)))-.5',
            speckle: '(h23(floor(d))-.5)*(.35+1.7*smoothstep(-.1,.45,gn(d*.21)))',
          } as Record<string, string>
        )[p.ty] ?? 'vec3(0)'
      return t.out(
        src,
        `${LIB}${AB} uniform float k,ct; uniform vec2 sd; ${HEADER} d+=sd; vec3 n=${n}; ${p.ty === 'stippled' ? 'float x=h21(floor(d)); c=mix(c,mix(A,B,smoothstep(.02,-.02,x-smoothstep(0.,1.,v*(1.+ct*.4)))),k);' : p.ty === 'sprinkles' ? 'float x=vn(d*.62)*.7+h21(floor(d))*.3; c=mix(c,B,smoothstep(1.02-k*.42,1.08-k*.42,x+v*.12));' : 'c+=n*k*1.25;'} c=(c-.5)*(1.+(ct-.5)*.9)+.5; ${END}`,
        { ...ink(c), k: p.k / 100, ct: p.ct / 100, sd: sv(p.seed) },
      )
    },
    { ...G, also: 'noise film dust' },
  ),
  def(
    'mosaictiles',
    'Mosaic Tiles',
    'Texture',
    [num('sz', 'Tile Size', 2, 100, 14), num('gr', 'Grout Width', 1, 15, 3), num('lt', 'Lighten Grout', 0, 10, 8), seed()],
    (t, p, src) => {
      const n = 6 + p.sz * 1.3,
        h = t.p(
          src,
          `${LIB} uniform float n,g; uniform vec2 sd; void main(){ vec2 d=uv*res+org; d+=vec2(gn(d/n*.8+sd),gn(d/n*.8+sd+31.))*n*.17+vec2(gn(d/n*3.),gn(d/n*3.+9.))*n*.02; vec2 q=d/n; float r=floor(q.y); q.x+=h11(r+sd.x)*.6; vec2 i=vec2(floor(q.x),r),f=fract(q); vec2 e=min(f,1.-f)*n; float m=min(e.x,e.y)-max(0.,1.8-e.x-e.y); float x=smoothstep(g*.5-.7,g*.5+1.6,m); o=vec4(x*(.92+.16*h21(i+sd)),x,h21(i+sd+5.),1.); }`,
          { n, g: p.gr, sd: sv(p.seed) },
          { hdr: true },
        ),
        b = t.blur(h, 0.6)
      return t.out(
        src,
        `${LIB}${RELIEF} uniform sampler2D h,b; uniform float lt; ${HEADER} vec4 z=textureLod(h,uv,0.); float r=relief(b,uv,vec2(-.6,-.8)); vec3 g=mix(c*.32,vec3(.86,.84,.8)*(.35+.65*v),lt)*(.93+.14*gn(d*.5)); c=mix(g,c*(.93+.14*z.b),z.g); c=c*(1.+r*.85)+max(r,0.)*.09; ${END}`,
        { h, b, lt: p.lt / 10 },
      )
    },
    { ...G, also: 'ceramic grout' },
  ),
  def(
    'patchwork',
    'Patchwork',
    'Texture',
    [num('sz', 'Square Size', 0, 10, 4), num('rl', 'Relief', 0, 25, 8), seed()],
    (t, p, src) => {
      const n = Math.round(5 + p.sz * 2.4),
        a = t.p(
          src,
          `${LIB} uniform float n; void main(){ vec2 d=uv*res+org,i=floor(d/n); vec4 z=vec4(0); for(int y=0;y<5;y++) for(int x=0;x<5;x++) z+=textureLod(tex,clamp(((i+(vec2(x,y)+.5)/5.)*n-org)/res,0.,1.),0.); o=z/25.; }`,
          { n },
        )
      return t.out(
        src,
        `${LIB} uniform sampler2D a; uniform float n,rl; uniform vec2 sd; float hh(vec2 i){ vec4 z=un(textureLod(a,clamp(((i+.5)*n-org)/res,0.,1.),0.)); return mix(h21(i+sd),1.-lum(z.rgb),.45); } ${HEADER} vec2 i=floor(d/n),f=d/n-i; vec4 z=un(textureLod(a,uv,0.)); if(z.a>.01) c=z.rgb; float h=hh(i); float L=hh(i-vec2(1,0)),U=hh(i-vec2(0,1)),R=hh(i+vec2(1,0)),D=hh(i+vec2(0,1)); float w=2.2/n; float s0=max(0.,L-h)*(1.-smoothstep(0.,.55,f.x))+max(0.,U-h)*(1.-smoothstep(0.,.55,f.y)); float hi=(1.-smoothstep(0.,w,f.x))*max(0.,h-L)+(1.-smoothstep(0.,w,f.y))*max(0.,h-U),lo=smoothstep(1.-w,1.,f.x)*max(0.,h-R)+smoothstep(1.-w,1.,f.y)*max(0.,h-D); float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y))*n; c*=(1.-min(s0,1.)*.55*rl)*(1.-lo*.6*rl)*(1.-(1.-smoothstep(.0,1.2,e))*.22); c+=hi*.42*rl*(.35+.65*lum(c)); c*=.97+.06*h; ${END}`,
        { a, n, rl: Math.min(1.8, p.rl / 10), sd: sv(p.seed) },
      )
    },
    { ...G, also: 'squares quilt' },
  ),
  def(
    'stainedglass',
    'Stained Glass',
    'Texture',
    [num('sz', 'Cell Size', 2, 50, 12), num('bo', 'Border Thickness', 1, 20, 4), num('li', 'Light Intensity', 0, 10, 4), seed()],
    (t, p, src, c) => {
      const n = 4 + p.sz * 1.6,
        b = t.blur(src, n * 0.22)
      return t.out(
        src,
        `${LIB}${CELLS}${AB} uniform sampler2D b; uniform float n,bo,li; ${HEADER} vec2 id; vec4 z=cells(d/n,id); vec4 k=un(textureLod(b,clamp((z.xy*n-org)/res,0.,1.),0.)); if(k.a>.01) c=k.rgb; v=lum(c); c=c+(c-v)*.35; float w=oc(d*.045+z.w*40.,3); vec2 r=(d/n-z.xy); c*=.93+.12*z.w+w*.16+dot(r,vec2(-.5,-.7))*.16; float g=length((p-res*.5)/res); c=c*(1.+li*.75*exp(-g*g*5.5))+li*.10*exp(-g*g*8.); float e=z.z*n-bo*.5; float x=smoothstep(-.6,.6,e); c*=mix(.62,1.,smoothstep(0.,n*.12+1.5,e)); vec3 le=A+max(0.,.5-abs(e+bo*.28)/max(bo*.3,.5))*.28; c=mix(le,c,x); ${END}`,
        { ...ink(c), b, n, bo: p.bo, li: p.li / 10, sd: sv(p.seed) },
      )
    },
    { ...G, also: 'church window mosaic' },
  ),
  def(
    'texturizer',
    'Texturizer',
    'Texture',
    SURF(100, 10),
    (t, p, src) =>
      t.out(
        src,
        `${LIB}${RELIEF} uniform sampler2D hm; uniform vec2 l; uniform float rl; ${HEADER} float r=relief(hm,uv,l),g=textureLod(hm,uv,0.).r; c=c*(1.+r*rl)*(1.-(1.-g)*rl*.12)+max(r,0.)*rl*.07; ${END}`,
        { ...bump(t, p), rl: p.rl / 11 },
      ),
    { ...G, also: 'canvas brick burlap surface' },
  ),
]
