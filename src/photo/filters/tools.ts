import type { RT, Tex, Uni } from '../../engine/gl'
import { pass, type FCtx, type FilterDef, type Group } from './kit'
import type { Param } from '../types'

type P = Record<string, any>
type Us = Record<string, Uni>
type Out = { w?: number; h?: number; hdr?: boolean }
export const rad = (d: number) => (d * Math.PI) / 180
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
/** Where an angle points in the picture: 0 is right, 90 is up. */
export const dir = (d: number, k = 1) => [Math.cos(rad(d)) * k, -Math.sin(rad(d)) * k]
/** Where a point setting (parts of the document) lands in the buffer, in pixels. */
export const spot = (c: FCtx, p: [number, number]) => [p[0] * c.dw - c.x, p[1] * c.dh - c.y]
/** The shorter side of the document, which % sizes are measured by. */
export const side = (c: FCtx) => Math.min(c.dw, c.dh)
/** A seed as an offset into the noise. */
export const sv = (n: number) =>
  [12.9898, 78.233].map(k => {
    const x = Math.sin((n + 1) * k) * 43758.5453
    return Math.floor((x - Math.floor(x)) * 3000)
  })
/** Random numbers from 0 to 1 that are the same on every device. */
export const dice = (n: number) => {
  let a = Math.floor(n * 7919 + 1013) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Shader helpers on top of the ones in HEAD. Noise is tied to the document, so it stays put when the buffer grows. */
export const LIB = `uniform vec2 org;
const float GA=2.39996323;
vec4 T(vec2 p){ return textureLod(tex,p/res,0.); }
vec4 T(sampler2D t, vec2 p){ return textureLod(t,p/res,0.); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec3 h23(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
mat2 rot(float a){ float x=cos(a),y=sin(a); return mat2(x,y,-y,x); }
vec2 gd(vec2 i){ float a=h21(i)*6.2831853; return vec2(cos(a),sin(a)); }
float gn(vec2 p){ vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); return 1.4*mix(mix(dot(gd(i),f),dot(gd(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(gd(i+vec2(0,1)),f-vec2(0,1)),dot(gd(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y); }
float oc(vec2 p,int n){ float a=.5,r=0.; for(int i=0;i<9;i++){ if(i>=n) break; r+=a*gn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+19.7; a*=.5; } return r; }
vec3 lin(vec3 c){ return pow(max(c,0.),vec3(2.2)); }
vec3 gam(vec3 c){ return pow(max(c,0.),vec3(1./2.2)); }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
vec3 ycc(vec3 c){ return vec3(lum(c),dot(c,vec3(-.1687,-.3313,.5)),dot(c,vec3(.5,-.4187,-.0813))); }
vec3 ycr(vec3 y){ return vec3(y.x+1.402*y.z,y.x-.3441*y.y-.7141*y.z,y.x+1.772*y.y); }
float sq(float x){ return x*x; }
float sat1(float x){ return clamp(x,0.,1.); }
vec3 setl(vec3 c,float l){ vec3 r=c+(l-lum(c)); float m=min(r.r,min(r.g,r.b)),M=max(r.r,max(r.g,r.b)); l=clamp(l,0.,1.); if(m<0.) r=l+(r-l)*l/max(l-m,1e-4); if(M>1.) r=l+(r-l)*(1.-l)/max(M-l,1e-4); return clamp(r,0.,1.); }
`
/** A shader that changes plain color `c`. `p` is the place in the buffer and `d` in the document, in pixels. */
export const col = (body: string, uni = '') =>
  `${LIB}${uni} void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb; vec2 p=uv*res, d=p+org; ${body} o=vec4(clamp(c,0.,1.)*q.a,q.a); }`
export const COPY = `void main(){ o=textureLod(tex,uv,0.); }`
const GAUSS = `uniform vec2 d; uniform float sg; void main(){ vec4 a=textureLod(tex,uv,0.); float w=1.; for(int i=1;i<=12;i++){ float x=float(i),k=exp(-x*x/(2.*sg*sg)); a+=(textureLod(tex,uv+d*x,0.)+textureLod(tex,uv-d*x,0.))*k; w+=2.*k; } o=a/w; }`
const UP = `uniform vec2 sz; void main(){ vec2 p=uv*sz-.5,i=floor(p),f=p-i,g=1.-f; vec2 a=g*g*g/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,d=f*f*f/6.,c=1.-a-b-d; vec2 s0=a+b,s1=c+d; vec2 u0=(i-.5+b/s0)/sz,u1=(i+1.5+d/s1)/sz;
  o=(textureLod(tex,u0,0.)*s0.x+textureLod(tex,vec2(u1.x,u0.y),0.)*s1.x)*s0.y+(textureLod(tex,vec2(u0.x,u1.y),0.)*s0.x+textureLod(tex,u1,0.)*s1.x)*s1.y; }`

/** Keeps the books on borrowed buffers: whatever a filter took is let go at the end, except its result. */
export class Work {
  private all = new Set<RT>()
  constructor(
    readonly c: FCtx,
    readonly src: RT,
  ) {}
  keep(r: RT) {
    this.all.add(r)
    return r
  }
  /** One pass into a new buffer the size of `i`. */
  p(i: Tex, frag: string, u: Us = {}, o: Out = {}) {
    return this.keep(pass(this.c, i, frag, u, o))
  }
  /** The last pass: always the size and depth of the picture. */
  out(i: Tex, frag: string, u: Us = {}) {
    return this.keep(pass(this.c, i, frag, u, { w: this.src.w, h: this.src.h, hdr: this.src.hdr }))
  }
  /** Gaussian blur; past the edge it goes on with the color of the edge. */
  blur(i: Tex, r: number, hdr = (i as RT).hdr ?? false): RT {
    if (r < 0.05) return this.p(i, COPY, {}, { hdr })
    // big ones run on a copy small enough that no pixel is skipped, and come back up smoothly
    let f = 1
    while (r / f > 4 && Math.min(i.w, i.h) / f > 24) f *= 2
    let cur = f > 1 ? this.small(i, f, true) : i,
      sg = Math.max(0.3, r / f)
    const n = Math.min(4, Math.ceil((sg / 4) ** 2)),
      k = sg / Math.sqrt(n),
      st = Math.max(1, k / 4)
    for (let j = 0; j < n * 2; j++) {
      const last = j === n * 2 - 1 && f === 1,
        x = this.p(cur, GAUSS, { d: j % 2 ? [0, st / cur.h] : [st / cur.w, 0], sg: k / st }, { hdr: last ? hdr : true })
      if (cur !== i) this.drop(cur)
      cur = x
    }
    if (f > 1) {
      const x = this.up(cur, hdr, i.w, i.h)
      this.drop(cur)
      cur = x
    }
    return cur as RT
  }
  /** A copy that's `f` (1, 2, 4…) times smaller. */
  small(i: Tex, f: number, hdr = (i as RT).hdr ?? false) {
    let cur: Tex = i
    for (let k = 1; k < f; k *= 2) {
      const n = this.p(cur, COPY, {}, { w: Math.max(1, Math.round(cur.w / 2)), h: Math.max(1, Math.round(cur.h / 2)), hdr })
      if (cur !== i) this.drop(cur)
      cur = n
    }
    return cur as RT
  }
  /** Back to full size, smoothly. */
  up(i: Tex, hdr = (i as RT).hdr ?? false, w = this.src.w, h = this.src.h) {
    return this.p(i, UP, { sz: [i.w, i.h] }, { w, h, hdr })
  }
  drop(...ts: (Tex | null | undefined)[]) {
    for (const t of ts) if (t && t !== this.src && this.all.delete(t as RT)) this.c.g.free(t)
  }
  end(r: RT | null) {
    for (const t of this.all) if (t !== r) this.c.g.free(t)
    this.all.clear()
  }
}
type Run = (t: Work, p: P, src: RT, c: FCtx) => RT
const run =
  (f: Run): FilterDef['run'] =>
  (c, src, p) => {
    const t = new Work(c, src)
    try {
      let r = f(t, p, src, c)
      if (r === src) r = t.out(src, COPY)
      t.end(r)
      return r
    } catch (e) {
      t.end(null)
      throw e
    }
  }
export const def = (id: string, name: string, group: Group, params: Param[], f: Run, more: Partial<FilterDef> = {}): FilterDef => ({
  id,
  name,
  group,
  params,
  run: run(f),
  ...more,
})

// ---- which way things run in the picture
const TENSOR = `${LIB} vec3 S(vec2 d){ vec4 q=textureLod(tex,uv+d/res,0.); return q.rgb; }
void main(){ vec3 a=S(vec2(-1,-1)),b=S(vec2(0,-1)),c=S(vec2(1,-1)),d=S(vec2(-1,0)),e=S(vec2(1,0)),f=S(vec2(-1,1)),g=S(vec2(0,1)),h=S(vec2(1,1));
 vec3 x=(c+2.*e+h-a-2.*d-f)*.25,y=(f+2.*g+h-a-2.*b-c)*.25; float F=dot(x,y); o=vec4(dot(x,x),dot(y,y),max(F,0.),max(-F,0.)); }`
/** Reads the flow map: the direction along the edges, and how clear it is (0 to 1). */
export const FLOW = `vec3 flow(sampler2D t, vec2 u){ vec4 q=textureLod(t,u,0.); float F=q.z-q.w,e=q.x-q.y; float a=.5*atan(2.*F,e+1e-9)+PI*.5; return vec3(cos(a),sin(a),sqrt(e*e+4.*F*F)/(q.x+q.y+1e-6)); }
`
/** The direction of edges, smoothed over `r` pixels. Flat areas follow the edges around them, and a gentle swirl where there are none. */
export function flowOf(t: Work, i: Tex, r: number): RT {
  const f = r > 6 ? 2 : 1,
    s = f > 1 ? t.small(i, f) : i,
    k = t.p(s, TENSOR, {}, { hdr: true }),
    a = t.blur(k, Math.max(0.8, r / f)),
    b = t.blur(k, Math.max(4, (r * 5) / f))
  t.drop(k)
  if (s !== i) t.drop(s)
  const o = t.p(
    a,
    `${LIB} uniform sampler2D b; void main(){ vec2 d=(uv*res)/min(res.x,res.y)*2.2+3.; float g=gn(d)*3.; vec2 v=vec2(cos(g),sin(g)); float F=v.x*v.y; o=textureLod(tex,uv,0.)+textureLod(b,uv,0.)*.06+vec4(v.x*v.x,v.y*v.y,max(F,0.),max(-F,0.))*2e-5; }`,
    { b },
    { hdr: true },
  )
  t.drop(a, b)
  return o
}
/** Smears `i` along the flow, `len` pixels to each side. */
export const lic = (t: Work, i: Tex, fl: Tex, len: number, o: Out = {}) =>
  t.p(
    i,
    `${LIB}${FLOW} uniform sampler2D fl; uniform float len;
void main(){ vec4 a=textureLod(tex,uv,0.); float w=1.; vec2 d0=flow(fl,uv).xy; for(int k=0;k<2;k++){ vec2 u=uv,d=k==0?d0:-d0; for(int i=1;i<=15;i++){ u+=d*len/15./res; vec2 n=flow(fl,u).xy; d=dot(n,d)<0.?-n:n; float x=float(i)/15.,g=exp(-2.5*x*x); a+=textureLod(tex,u,0.)*g; w+=g; } } o=a/w; }`,
    { fl, len },
    o,
  )
/** Flattens a picture into clean patches with crisp edges that follow the shapes in it. */
export const paint = (t: Work, i: Tex, fl: Tex, r: number, sharp = 8) =>
  t.p(
    i,
    `${LIB}${FLOW} uniform sampler2D fl; uniform float r,qq;
void main(){ vec3 f=flow(fl,uv); float A=f.z,a=r*clamp(1.+A*.9,.3,2.),b=r/clamp(1.+A*.9,.5,2.); vec4 m[8]; vec3 s2[8]; for(int k=0;k<8;k++){ m[k]=vec4(0); s2[k]=vec3(0); } float al=0.; vec4 c0=textureLod(tex,uv,0.); float zt=2./max(r,2.),et=(zt+.836)/.3;
 for(int i=0;i<60;i++){ float x=float(i),l=sqrt(x/60.); vec2 v=vec2(cos(x*GA),sin(x*GA))*l; vec4 q=un(textureLod(tex,uv+(f.xy*v.x*a+vec2(-f.y,f.x)*v.y*b)/res,0.)); vec3 c=q.rgb; float w[8]; float vx=zt-et*v.x*v.x,vy=zt-et*v.y*v.y,z,S=0.;
  z=max(0.,v.y+vx); w[0]=z*z; z=max(0.,-v.x+vy); w[2]=z*z; z=max(0.,-v.y+vx); w[4]=z*z; z=max(0.,v.x+vy); w[6]=z*z; vec2 e=.70710678*vec2(v.x-v.y,v.x+v.y); vx=zt-et*e.x*e.x; vy=zt-et*e.y*e.y;
  z=max(0.,e.y+vx); w[1]=z*z; z=max(0.,-e.x+vy); w[3]=z*z; z=max(0.,-e.y+vx); w[5]=z*z; z=max(0.,e.x+vy); w[7]=z*z; for(int k=0;k<8;k++) S+=w[k]; float g=exp(-3.125*l*l)/max(S,1e-5)*max(q.a,1e-3); for(int k=0;k<8;k++){ float y=w[k]*g; m[k]+=vec4(c*y,y); s2[k]+=c*c*y; } }
 vec4 R=vec4(0); for(int k=0;k<8;k++){ float y=max(m[k].w,1e-6); vec3 c=m[k].rgb/y,v=abs(s2[k]/y-c*c); float g=1./(1.+pow(255.*(v.r+v.g+v.b)*8.,.5*qq)); R+=vec4(c*g,g); } vec3 c=R.rgb/max(R.w,1e-9); o=vec4(c*c0.a,c0.a); }`,
    { fl, r, qq: sharp },
    { hdr: (i as RT).hdr },
  )

// ---- surfaces to paint on
export const SURFACES: [string, string][] = [
  ['canvas', 'Canvas'],
  ['burlap', 'Burlap'],
  ['brick', 'Brick'],
  ['sandstone', 'Sandstone'],
  ['paper', 'Paper'],
]
const KIND = ['canvas', 'burlap', 'brick', 'sandstone', 'paper', 'frosted', 'blocks', 'lens']
/** Heights (0 to 1, in red) of a surface, `sc` 1 for its natural size. */
export const surface = (t: Work, kind: string, sc: number, i: Tex = t.src) =>
  t.p(
    i,
    `${LIB} uniform float k,sc;
float weave(vec2 q,float ir){ vec2 w=vec2(gn(q*.13+3.),gn(q*.13+41.))*ir; q+=w; vec2 i=floor(q),f=fract(q)-.5; float ov=mod(i.x+i.y,2.); float a=sqrt(max(0.,1.-f.y*f.y*3.4))*(.62+.38*cos(f.x*PI)*(ov<.5?1.:-1.)),b=sqrt(max(0.,1.-f.x*f.x*3.4))*(.62+.38*cos(f.y*PI)*(ov<.5?-1.:1.)); return max(a*(1.-ir*.5*h21(vec2(i.y,7.))),b*(1.-ir*.5*h21(vec2(i.x,3.)))); }
void main(){ vec2 d=(uv*res+org)/sc; float h; 
 if(k<.5) h=weave(d/4.2,.35)*.92+.08*vn(d*.9);
 else if(k<1.5) h=weave(d/8.5,.9)*.78+.22*vn(d*vec2(.55,.55))*vn(d*.9);
 else if(k<2.5){ vec2 q=d/vec2(46.,19.); float r=floor(q.y); q.x+=mod(r,2.)*.5; vec2 f=fract(q),e=min(f,1.-f)*vec2(46.,19.); e+=gn(d*.16)*1.1+gn(d*.45)*.5; float m=smoothstep(.9,3.4,min(e.x,e.y)); h=mix(.22+.12*vn(d*.7),.72+.16*(h21(vec2(floor(q.x),r))-.5)+.2*oc(d*.09,5),m); }
 else if(k<3.5) h=clamp(.5+.55*oc(d*.07,3)+.75*oc(d*.33,3),0.,1.);
 else if(k<4.5) h=clamp(.55+.45*oc(d*.11,2)+.6*oc(d*.36+9.,3),0.,1.);
 else if(k<5.5) h=clamp(.5+.8*oc(d*.16,3),0.,1.);
 else if(k<6.5){ vec2 f=abs(fract(d/22.)-.5)*2.; float m=max(f.x,f.y); h=1.-smoothstep(.55,1.,m); }
 else { vec2 f=fract(d/12.)*2.-1.; h=sqrt(max(0.,1.-dot(f,f)*.98)); }
 o=vec4(h,h,h,1.); }`,
    { k: Math.max(0, KIND.indexOf(kind)), sc },
    { hdr: true },
  )
/** How a height map (in red) catches light from `l` (a direction): around 0, lit is above. */
export const RELIEF = `float relief(sampler2D t, vec2 u, vec2 l){ vec2 e=1./res; float x=textureLod(t,u+vec2(e.x,0),0.).r-textureLod(t,u-vec2(e.x,0),0.).r,y=textureLod(t,u+vec2(0,e.y),0.).r-textureLod(t,u-vec2(0,e.y),0.).r; return -(x*l.x+y*l.y); }
`
/** Long thin noise, `len` by `wid` pixels, along the direction `v`; 0 to 1. */
export const STROKES = `float strokes(vec2 p, vec2 v, float len, float wid){ vec2 q=vec2(dot(p,v),dot(p,vec2(-v.y,v.x))); q.x+=vn(q*vec2(.2/len,.15/wid))*len; float r=q.y/wid+.35*gn(q/len*.7),i=floor(r),f=r-i; f=f*f*(3.-2.*f); float a=vn(vec2(q.x/len+h11(i+3.7)*91.,i*7.)),b=vn(vec2(q.x/len+h11(i+4.7)*91.,i*7.+7.)); return mix(a,b,f); }
`
/** How strongly the picture changes at each spot, measured over `r` pixels, in red; the color of the change is in the rest. */
export const EDGE = `vec3 edge3(sampler2D t, vec2 u, float r){ vec2 e=r/res; vec3 a=textureLod(t,u+vec2(-e.x,-e.y),0.).rgb,b=textureLod(t,u+vec2(0,-e.y),0.).rgb,c=textureLod(t,u+vec2(e.x,-e.y),0.).rgb,d=textureLod(t,u+vec2(-e.x,0),0.).rgb,f=textureLod(t,u+vec2(e.x,0),0.).rgb,g=textureLod(t,u+vec2(-e.x,e.y),0.).rgb,h=textureLod(t,u+vec2(0,e.y),0.).rgb,i=textureLod(t,u+vec2(e.x,e.y),0.).rgb; vec3 x=c+2.*f+i-a-2.*d-g,y=g+2.*h+i-a-2.*b-c; return sqrt(x*x+y*y); }
`
