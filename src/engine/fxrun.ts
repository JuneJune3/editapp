import type { GL, RT, Tex, Uni } from './gl'
import type { Val } from '../core/types'

export interface FxCtx {
  g: GL
  /** layer size in layer pixels, and buffer pixels per layer pixel */
  w: number
  h: number
  s: number
  /** seconds since layer time 0 / since the layer's in point / comp time */
  t: number
  tin: number
  ct: number
  /** quad may be drawn larger than the layer, sampling with this edge mode */
  ext: [number, number]
  edge: number
}
export type P = Record<string, Val>
export type Run = (c: FxCtx, i: Tex, p: P) => Tex

const N = (v: Val) => v as number
const V = (v: Val) => v as number[]
const rad = (d: Val) => ((d as number) * Math.PI) / 180
const pc = (v: Val) => V(v).map(x => x / 100)

export function out(c: FxCtx, i: Tex, frag: string, u: Record<string, Uni>, scale = 1, hdr = false): RT {
  const r = c.g.rt(i.w * scale, i.h * scale, hdr)
  c.g.pass(frag, { tex: i, s: c.s, time: c.t, ...u }, r)
  return r
}

export const COPY = `void main(){ o=textureLod(tex,uv,0.); }`
const BLUR1 = `uniform vec2 d; uniform float edge; uniform float sig;
void main(){ vec4 a=se(tex,uv,edge); float w=1.; for(int i=1;i<=12;i++){ float f=float(i); float k=exp(-f*f/(2.*sig*sig)); a+=(se(tex,uv+d*f,edge)+se(tex,uv-d*f,edge))*k; w+=2.*k; } o=a/w; }`
/** Gaussian blur with radius in buffer pixels; big radii run on a smaller copy. */
export function blur(c: FxCtx, i: Tex, rx: number, ry: number, edge = 1, hdr = false): RT {
  const m = Math.max(rx, ry)
  let f = 1
  while (m / f > 14 && f < 32) f *= 2
  let cur: Tex = i
  for (let k = 1; k < f; k *= 2) {
    const n = out(c, cur, COPY, {}, 0.5, hdr)
    if (cur !== i) c.g.free(cur)
    cur = n
  }
  const pass = (dx: number, dy: number) => {
    const r = dx || dy
    if (r < 0.05) return
    const sg = Math.max(0.35, r / f / 2)
    const st = Math.max(1, sg / 4) // 12 taps cover 3 sigma
    const n = out(c, cur, BLUR1, { d: [dx ? st / cur.w : 0, dy ? st / cur.h : 0], edge, sig: sg / st }, 1, hdr)
    if (cur !== i) c.g.free(cur)
    cur = n
  }
  pass(rx, 0)
  pass(0, ry)
  if (cur.w !== i.w || cur.h !== i.h || cur === i) {
    const n = c.g.rt(i.w, i.h, hdr)
    c.g.pass(COPY, { tex: cur }, n)
    if (cur !== i) c.g.free(cur)
    cur = n
  }
  return cur as RT
}

// ---- deterministic noise so every machine and every export matches the preview
const fr = (x: number) => x - Math.floor(x)
const hash = (n: number, s: number) => fr(Math.sin(n * 127.1 + s * 311.7) * 43758.5453)
function noise(x: number, s: number) {
  const i = Math.floor(x),
    f = x - i,
    u = f * f * f * (f * (f * 6 - 15) + 10)
  return (hash(i, s) + (hash(i + 1, s) - hash(i, s)) * u) * 2 - 1
}

const XF = `uniform vec4 m; uniform vec2 off; uniform vec2 piv; uniform float asp; uniform float edge; uniform float op;
void main(){ vec2 p=(uv-piv)*vec2(asp,1.)-off; p=vec2(m.x*p.x+m.z*p.y, m.y*p.x+m.w*p.y); o=se(tex,p/vec2(asp,1.)+piv,edge)*op; }`
/** 2D move/scale/rotate of the layer picture around a pivot. x,y in layer px. */
function xform(c: FxCtx, i: Tex, x: number, y: number, sc: number, rot: number, piv: number[], edge: number, op = 1, skew = 0) {
  const k = 1 / Math.max(1e-4, sc),
    co = Math.cos(-rot),
    si = Math.sin(-rot),
    sk = Math.tan((skew * Math.PI) / 180)
  // inverse: scale^-1 * skew^-1 * rot^-1
  const a = co * k - sk * si * k,
    b = si * k,
    d = -si * k - sk * co * k,
    e = co * k
  return out(c, i, XF, { m: [a, b, d, e], off: [x / c.h, y / c.h], piv, asp: c.w / c.h, edge, op })
}
const decay = (c: FxCtx, d: Val) => (N(d) > 0 ? Math.exp(-N(d) * Math.max(0, c.tin)) : 1)

const BRIGHT = `uniform float thr; uniform vec3 tint; void main(){ vec4 c=textureLod(tex,uv,0.); float l=max(c.r,max(c.g,c.b)); float k=smoothstep(thr,min(1.,thr+.35)+1e-3,l); o=vec4(c.rgb*k*tint,c.a*k); }`
const ADDG = `uniform sampler2D gl; uniform float k; void main(){ vec4 c=textureLod(tex,uv,0.),g=textureLod(gl,uv,0.)*k; vec3 r=c.rgb+g.rgb*(1.-clamp(c.rgb,0.,1.)*.35); o=vec4(r,clamp(max(c.a,c.a+(1.-c.a)*clamp(max(g.r,max(g.g,g.b)),0.,1.)),0.,1.)); }`

export const COLOR = (body: string, uni = '') =>
  `${uni} void main(){ vec4 t=textureLod(tex,uv,0.); vec4 q=un(t); vec3 c=q.rgb; ${body} o=vec4(clamp(c,0.,1.)*q.a,q.a); }`
const LOOK = COLOR(
  `vec3 z=c; float l=luma(c);
  if(k<.5){ vec3 sh=vec3(-.04,.03,.07), hi=vec3(.09,.03,-.07); z=c+mix(sh,hi,smoothstep(.2,.8,l)); z=(z-.5)*1.12+.5; z=mix(vec3(luma(z)),z,1.15); }
  else if(k<1.5){ z=c*.82+.09; z=mix(vec3(luma(z)),z,.78); z+=vec3(.02,.005,.03)*(1.-l); }
  else if(k<2.5){ z=c*vec3(.88,.98,1.14); z=(z-.5)*1.1+.5; z=mix(vec3(luma(z)),z,.85); }
  else if(k<3.5){ z=c*vec3(1.14,1.02,.82)+vec3(.03,.01,0.); z=mix(z,smoothstep(0.,1.,z),.35); }
  else if(k<4.5){ vec3 b=vec3(l); z=mix(2.*c*b,1.-2.*(1.-c)*(1.-b),step(.5,l)); z=mix(vec3(luma(z)),z,.6); }
  else if(k<5.5){ z=vec3(smoothstep(.08,.85,l)); }
  else if(k<6.5){ z=mix(vec3(.08,.0,.22),vec3(.1,.85,1.),smoothstep(0.,.75,l)); z=mix(z,vec3(1.,.35,.85),smoothstep(.45,1.,c.r)*.6); z=mix(c,z,.6); z=(z-.5)*1.15+.5; }
  else { z=mix(c,smoothstep(0.,1.,c),.55); z=mix(vec3(luma(z)),z,1.28); }
  c=mix(c,z,amt);`,
  'uniform float k,amt;',
)

const WIPE = (body: string, uni = '') =>
  `uniform float p,soft; uniform float asp; ${uni} void main(){ vec4 c=textureLod(tex,uv,0.); float f; ${body} float e=max(soft,.0005); o=c*smoothstep(p*(1.+e)-e,p*(1.+e),f); }`

export const RUN: Record<string, Run> = {
  shake(c, i, p) {
    const s = N(p.seed) * 13.7,
      d = decay(c, p.decay),
      st = N(p.style)
    const x = c.t * N(p.freq)
    const f = (k: number) =>
      st === 1
        ? hash(Math.floor(x), s + k) * 2 - 1
        : st === 2
          ? noise(x, s + k) * Math.pow(Math.abs(noise(x * 0.37, s + k + 50)), 2) * 3
          : noise(x, s + k) * 0.75 + noise(x * 2.1, s + k + 9) * 0.35
    const a = N(p.amp) * d
    return xform(
      c,
      i,
      (f(1) * a * N(p.x)) / 100,
      (f(2) * a * N(p.y)) / 100,
      1 + (((Math.abs(f(3)) * 0.7 + 0.3) * N(p.zoom)) / 100) * d,
      f(4) * rad(p.rot) * d,
      [0.5, 0.5],
      N(p.edge),
    )
  },
  transform: (c, i, p) => xform(c, i, N(p.x), N(p.y), N(p.scale) / 100, rad(p.rot), pc(p.center), N(p.edge), N(p.opacity) / 100, N(p.skew)),
  tile(c, i, p) {
    c.ext = [Math.max(c.ext[0], N(p.ow) / 100), Math.max(c.ext[1], N(p.oh) / 100)]
    c.edge = p.mirror ? 2 : 3
    const tw = N(p.tw) / 100,
      th = N(p.th) / 100,
      ce = pc(p.center)
    if (tw === 1 && th === 1 && ce[0] === 0.5 && ce[1] === 0.5) return out(c, i, COPY, {})
    return out(c, i, `uniform vec2 k,ce; uniform float edge; void main(){ o=se(tex,(uv-ce)/k+.5,edge); }`, {
      k: [tw, th],
      ce,
      edge: c.edge,
    })
  },
  pulse(c, i, p) {
    const b = 60 / Math.max(1, N(p.bpm)),
      ph = fr((c.ct - N(p.offset)) / b) * b
    return xform(c, i, 0, 0, 1 + (N(p.amt) / 100) * Math.exp(-ph * N(p.sharp)), 0, pc(p.center), N(p.edge))
  },
  swing: (c, i, p) =>
    xform(c, i, 0, 0, 1, rad(p.angle) * Math.sin(c.tin * N(p.freq) * Math.PI * 2) * decay(c, p.decay), pc(p.center), N(p.edge)),
  wave: (c, i, p) =>
    out(
      c,
      i,
      `uniform float amp,len,sp,dir,edge; uniform vec2 sz; void main(){ vec2 q=uv*sz; vec2 d=vec2(cos(dir),sin(dir)); float f=sin((dot(q,vec2(-d.y,d.x))/len+time*sp)*2.*PI)*amp; o=se(tex,(q+d*f)/sz,edge); }`,
      { amp: N(p.amp), len: N(p.len), sp: N(p.speed), dir: rad(p.dir), edge: N(p.edge), sz: [c.w, c.h] },
    ),
  ripple: (c, i, p) =>
    out(
      c,
      i,
      `uniform float amp,len,sp,fall,edge; uniform vec2 sz,ce; void main(){ vec2 q=(uv-ce)*sz; float r=length(q); float f=sin((r/len-time*sp)*2.*PI)*amp*exp(-fall*r/sz.y); o=se(tex,uv+q/max(r,1.)*f/sz,edge); }`,
      { amp: N(p.amp), len: N(p.len), sp: N(p.speed), fall: N(p.fall), edge: N(p.edge), sz: [c.w, c.h], ce: pc(p.center) },
    ),
  twirl: (c, i, p) =>
    out(
      c,
      i,
      `uniform float a,r,edge,asp; uniform vec2 ce; void main(){ vec2 q=(uv-ce)*vec2(asp,1.); float d=length(q)/r; float k=max(0.,1.-d); float g=-a*k*k; q=mat2(cos(g),sin(g),-sin(g),cos(g))*q; o=se(tex,q/vec2(asp,1.)+ce,edge); }`,
      { a: rad(p.angle), r: N(p.radius) / 100, edge: N(p.edge), asp: c.w / c.h, ce: pc(p.center) },
    ),
  bulge: (c, i, p) =>
    out(
      c,
      i,
      `uniform float a,r,edge,asp; uniform vec2 ce; void main(){ vec2 q=(uv-ce)*vec2(asp,1.); float d=length(q)/r; if(d<1.) q*=a>0.?mix(1.,pow(d,a)+1e-4,1.-d*d*.0):mix(1.,1.-a*(1.-d),1.); o=se(tex,q/vec2(asp,1.)+ce,edge); }`,
      { a: N(p.amt), r: N(p.radius) / 100, edge: N(p.edge), asp: c.w / c.h, ce: pc(p.center) },
    ),
  lens: (c, i, p) =>
    out(
      c,
      i,
      `uniform float a,z,edge,asp; void main(){ vec2 q=(uv-.5)*vec2(asp,1.); q*=(1.+a*dot(q,q)*2.)/z; o=se(tex,q/vec2(asp,1.)+.5,edge); }`,
      { a: N(p.amt), z: N(p.zoom) / 100, edge: N(p.edge), asp: c.w / c.h },
    ),
  turb: (c, i, p) =>
    out(
      c,
      i,
      `uniform float amp,sz,sp,seed,edge; uniform vec2 ls; void main(){ vec2 q=uv*ls/sz+seed*7.; float t=time*sp; vec2 d=vec2(fbm(q+vec2(t,3.1)),fbm(q+vec2(5.2,-t)+9.))-.47; o=se(tex,uv+d*2.*amp/ls,edge); }`,
      { amp: N(p.amp), sz: N(p.size), sp: N(p.speed), seed: N(p.seed), edge: N(p.edge), ls: [c.w, c.h] },
    ),
  reflect: (c, i, p) =>
    out(
      c,
      i,
      `uniform float a,asp; uniform vec2 ce; void main(){ vec2 q=(uv-ce)*vec2(asp,1.); vec2 n=vec2(cos(a),sin(a)); float d=dot(q,n); if(d>0.) q-=2.*d*n; o=se(tex,q/vec2(asp,1.)+ce,2.); }`,
      { a: rad(p.angle), asp: c.w / c.h, ce: pc(p.center) },
    ),
  kaleido: (c, i, p) =>
    out(
      c,
      i,
      `uniform float n,a,z,asp; uniform vec2 ce; void main(){ vec2 q=(uv-.5)*vec2(asp,1.)/z; float g=atan(q.y,q.x)+a, r=length(q), k=2.*PI/n; g=abs(mod(g,k)-k*.5); o=se(tex,vec2(cos(g),sin(g))*r/vec2(asp,1.)+ce,2.); }`,
      { n: Math.round(N(p.seg)), a: rad(p.rot), z: N(p.zoom) / 100, asp: c.w / c.h, ce: pc(p.center) },
    ),
  gblur(c, i, p) {
    const r = N(p.r) * c.s,
      d = N(p.dim)
    return blur(c, i, d === 2 ? 0 : r, d === 1 ? 0 : r, p.clamp ? 1 : 0)
  },
  dblur: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 d; uniform float edge; void main(){ float j=h21(gl_FragCoord.xy)-.5; vec4 a=vec4(0); for(int k=0;k<32;k++) a+=se(tex,uv+d*((float(k)+.5+j)/32.-.5),edge); o=a/32.; }`,
      { d: [(Math.cos(rad(p.angle)) * N(p.len)) / c.w, (Math.sin(rad(p.angle)) * N(p.len)) / c.h], edge: N(p.edge) },
    ),
  zblur: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 ce; uniform float a,edge; void main(){ float j=h21(gl_FragCoord.xy); vec4 r=vec4(0); for(int k=0;k<32;k++){ float z=1.-a*(float(k)+j)/32.; r+=se(tex,(uv-ce)*z+ce,edge); } o=r/32.; }`,
      { ce: pc(p.center), a: (N(p.amt) / 100) * 0.6, edge: N(p.edge) },
    ),
  sblur: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 ce; uniform float a,edge,asp; void main(){ float j=h21(gl_FragCoord.xy); vec4 r=vec4(0); vec2 q=(uv-ce)*vec2(asp,1.); for(int k=0;k<32;k++){ float g=a*((float(k)+j)/32.-.5); r+=se(tex,mat2(cos(g),sin(g),-sin(g),cos(g))*q/vec2(asp,1.)+ce,edge); } o=r/32.; }`,
      { ce: pc(p.center), a: rad(p.angle), edge: N(p.edge), asp: c.w / c.h },
    ),
  bokeh: (c, i, p) =>
    out(
      c,
      i,
      `uniform float r,hi; void main(){ vec4 a=vec4(0); float w=0.; float j=h21(gl_FragCoord.xy)*.6; for(int k=0;k<72;k++){ float f=float(k); float d=sqrt((f+.5)/72.)*r; float g=f*2.39996+j; vec4 c=textureLod(tex,clamp(uv+vec2(cos(g),sin(g))*d/res,0.,1.),0.); float q=1.+hi*pow(luma(c.rgb),4.)*4.; a+=c*q; w+=q; } o=a/w; }`,
      { r: N(p.r) * c.s, hi: N(p.hi) },
    ),
  sharp(c, i, p) {
    const b = blur(c, i, N(p.r) * c.s, N(p.r) * c.s)
    const r = out(
      c,
      i,
      `uniform sampler2D b; uniform float k; void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(clamp(c.rgb+(c.rgb-textureLod(b,uv,0.).rgb)*k,0.,c.a),c.a); }`,
      { b, k: N(p.amt) / 100 },
    )
    c.g.free(b)
    return r
  },
  glow(c, i, p) {
    const a = out(c, i, BRIGHT, { thr: N(p.thr) / 100, tint: V(p.tint) }, 1, true),
      b = blur(c, a, N(p.r) * c.s, N(p.r) * c.s, 0, true)
    const r = out(c, i, ADDG, { gl: b, k: N(p.int) * 1.4 })
    c.g.free(a, b)
    return r
  },
  dglow(c, i, p) {
    const src = out(c, i, BRIGHT, { thr: N(p.thr) / 100, tint: V(p.tint) }, 1, true)
    let acc: Tex | null = null,
      cur: Tex = src
    for (let k = 0; k < 5; k++) {
      const R = N(p.r) * c.s * Math.pow(2, k - 4),
        b = blur(c, cur, R, R, 0, true)
      const n: RT = acc
        ? out(
            c,
            acc,
            `uniform sampler2D b; uniform float w; void main(){ o=textureLod(tex,uv,0.)+textureLod(b,uv,0.)*w; }`,
            { b, w: 1 / (1 + k * 0.45) },
            1,
            true,
          )
        : out(c, b, COPY, {}, 1, true)
      c.g.free(acc)
      acc = n
      c.g.free(b)
    }
    const ca = N(p.ca)
    const r = out(
      c,
      i,
      `uniform sampler2D gl; uniform float k,ca; void main(){ vec4 c=textureLod(tex,uv,0.); vec2 d=(uv-.5)*ca*.04; vec4 m=textureLod(gl,uv,0.); vec3 g=vec3(textureLod(gl,uv+d,0.).r,m.g,textureLod(gl,uv-d,0.).b)*k; vec3 x=c.rgb+g; x=max(c.rgb,mix(x,1.-exp(-x*1.2),smoothstep(.7,1.6,max(x.r,max(x.g,x.b))))); o=vec4(x,clamp(max(c.a,max(g.r,max(g.g,g.b))),0.,1.)); }`,
      { gl: acc!, k: N(p.exp) * 0.55, ca },
    )
    c.g.free(src, acc)
    return r
  },
  rays(c, i, p) {
    const b = out(c, i, BRIGHT, { thr: N(p.thr) / 100, tint: V(p.tint) }, 0.5, true)
    const q = out(
      c,
      b,
      `uniform vec2 ce; uniform float a; void main(){ float j=h21(gl_FragCoord.xy); vec4 r=vec4(0); float w=0.; for(int k=0;k<48;k++){ float f=(float(k)+j)/48.; float g=1.-f; r+=se(tex,mix(uv,ce,f*a),0.)*g; w+=g; } o=r/w; }`,
      { ce: pc(p.center), a: Math.min(0.98, N(p.len) / 100) },
      1,
      true,
    )
    const r = out(c, i, ADDG, { gl: q, k: N(p.int) * 1.5 })
    c.g.free(b, q)
    return r
  },
  // Each spark is found from its angle, so a burst costs the same however many it has.
  fireworks: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 A,B,C; uniform float k,sz,rt,sd,asp;
void main(){ vec4 c=textureLod(tex,uv,0.); vec3 g=vec3(0); vec2 P=uv*vec2(asp,1.); float m=min(asp,1.);
 for(int n=0;n<5;n++){ float f=float(n),T=time*rt*.62+f*.37+fract(sd*.37)*7.,I=floor(T),u=T-I; vec2 h=vec2(h21(vec2(I+sd,f*7.3+1.)),h21(vec2(I+31.7,f*3.1+sd))); vec2 O=vec2((.12+.76*h.x)*asp,.14+.38*h.y); float q=h21(vec2(I*1.7,f+sd)); vec3 K=q<.34?A:q<.67?B:C;
  if(u<.2){ float v=u/.2; vec2 d=P-vec2(O.x,mix(1.04,O.y,1.-(1.-v)*(1.-v))); d.y*=d.y>0.?.16:1.; g+=vec3(1.,.8,.55)*exp(-dot(d,d)/(.000022*m))*(1.-v*.5); continue; }
  float b=(u-.2)/.8,fade=pow(1.-b,1.4),R=.34*m*sz*(.7+.6*q)*(1.-exp(-4.2*b)); vec2 d=P-O; d.y-=.13*m*b*b; float r=length(d); g+=K*exp(-r*r/(.0016*m*sz*sz))*exp(-b*20.)*1.5; if(r>R*1.2+.03) continue; float an=atan(d.y,d.x);
  for(int j=0;j<4;j++){ float J=float(j),N=34.-J*7.,off=J*.37,id=floor((an-off)/(2.*PI)*N+.5); float hk=h21(vec2(mod(id,N)+J*40.,I+f*3.)),hj=h21(vec2(mod(id,N)*3.1+J,I*2.+f)); float a0=id*2.*PI/N+off+(hj-.5)*2.2/N; vec2 D=vec2(cos(a0),sin(a0)); float e=R*(1.-J*.2)*(.72+.36*hk),l=e*(.16+.5*pow(1.-b,2.5)); vec2 z=d-D*(e-l); float t=clamp(dot(z,D)/max(l,1e-4),0.,1.); float x=length(z-D*l*t),w=.0019*m*(1.+sz)*(.3+.7*t); float tw=.6+.4*sin(time*29.+hk*50.); g+=mix(K,vec3(1.,.97,.9),t*t*.6)*t*(exp(-x*x/(w*w))+.14*exp(-x/(w*4.)))*fade*mix(1.,tw,smoothstep(.25,.6,b))*1.25; }
}
 g*=k; o=vec4(c.rgb+g*(1.-clamp(c.rgb,0.,1.)*.35),clamp(max(c.a,max(g.r,max(g.g,g.b))),0.,1.)); }`,
      { A: V(p.a), B: V(p.b), C: V(p.c), k: N(p.int), sz: N(p.size) / 100, rt: N(p.rate), sd: N(p.seed), asp: c.w / c.h },
    ),
  confetti: (c, i, p) =>
    out(
      c,
      i,
      `uniform float n,sz,sp,sd,asp;
void main(){ vec4 c=textureLod(tex,uv,0.); for(int l=3;l>=0;l--){ float f=float(l),z=(5.5+f*2.6)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y-=time*sp*(1.9+f*.25); q.x+=f*3.7+sin(time*.7*sp+f)*.25; vec2 I=floor(q); float h=h21(I+f*19.+sd*3.1); if(h>n) continue; float h2=h21(I*1.3+f*7.+sd),h3=h21(I*2.1+f+sd); vec2 d=q-I-vec2(.5+.34*sin(time*sp*1.6+h2*6.3)*.6,.5+(h3-.5)*.4); float a=h2*6.3+time*sp*(h3-.5)*4.; d=mat2(cos(a),sin(a),-sin(a),cos(a))*d; float fl=cos(time*sp*(3.+h3*3.)+h*30.); d.y/=max(.12,abs(fl)); float e=.9*z/res.y*s; float k=smoothstep(e,-e,max(abs(d.x)-.12,abs(d.y)-.19)); float w=h3*6.; vec3 K=w<1.?vec3(1.,.35,.3):w<2.?vec3(1.,.79,.2):w<3.?vec3(.27,.8,.5):w<4.?vec3(.25,.6,1.):w<5.?vec3(.75,.42,1.):vec3(1.,.5,.75); K*=.72+.28*fl; c=mix(c,vec4(K,1.),k); } o=c; }`,
      { n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), sd: N(p.seed), asp: c.w / c.h },
    ),
  snow: (c, i, p) =>
    out(
      c,
      i,
      `uniform float n,sz,sp,w,sd,asp;
void main(){ vec4 c=textureLod(tex,uv,0.); float a=0.; for(int l=0;l<6;l++){ float f=float(l),z=(3.4+f*3.1)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y-=time*sp*(1.15+f*.12); q.x-=time*w*sp*(1.+f*.1)+f*5.3; vec2 I=floor(q); float h=h21(I+f*23.+sd*1.7); if(h>n) continue; float h2=h21(I*1.9+f*3.+sd); vec2 d=q-I-vec2(.5+.26*sin(time*sp*.8+h2*6.3),.5+(h2-.5)*.4); float r=.045+.1*h2; a+=smoothstep(r,r*.1,length(d))*mix(.95,.45,f/5.); } a=min(a,1.); o=vec4(mix(c.rgb,vec3(1.),a),max(c.a,a)); }`,
      { n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), w: N(p.wind), sd: N(p.seed), asp: c.w / c.h },
    ),
  hearts: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 K; uniform float n,sz,sp,sd,asp;
void main(){ vec4 c=textureLod(tex,uv,0.); for(int l=2;l>=0;l--){ float f=float(l),z=(4.5+f*2.6)/sz/min(asp,1.); vec2 q=uv*vec2(asp,1.)*z; q.y+=time*sp*(.75+f*.1); q.x+=f*4.1; vec2 I=floor(q); float h=h21(I+f*13.+sd*2.3); if(h>n) continue; float h2=h21(I*1.7+f*5.+sd),u=.55+.45*h2; vec2 d=(q-I-vec2(.5+.17*sin(time*sp*1.3+h2*6.3),.5))/(.3*u); float a=.25*sin(time*sp+h2*9.); d=mat2(cos(a),sin(a),-sin(a),cos(a))*d; d.y=-d.y+.1; d.x=abs(d.x); float x=d.x*d.x+d.y*d.y-.55; float v=x*x*x-d.x*d.x*d.y*d.y*d.y*1.1; float e=.012+.6*z/res.y*s; float k=smoothstep(e,-e,v)*step(length(d),1.6); vec3 C=mix(K,vec3(1.),.22*smoothstep(.5,.0,distance(d,vec2(.42,.42)))); c=mix(c,vec4(C,1.),k*mix(1.,.6,f/2.)); } o=c; }`,
      { K: V(p.color), n: N(p.amt) / 100, sz: N(p.size) / 100, sp: N(p.speed), sd: N(p.seed), asp: c.w / c.h },
    ),
  flash: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float a,md; void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(md<.5?min(c.rgb+col*a*c.a,c.a):mix(c.rgb,col*c.a,min(a,1.)),c.a); }`,
      { col: V(p.color), a: (N(p.amt) / 100) * decay(c, p.decay), md: N(p.mode) },
    ),
  strobe: (c, i, p) =>
    out(c, i, `uniform vec3 col; uniform float a; void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(mix(c.rgb,col*c.a,a),c.a); }`, {
      col: V(p.color),
      a: fr(c.t * N(p.freq)) < N(p.duty) / 100 ? N(p.amt) / 100 : 0,
    }),
  neon(c, i, p) {
    const e = out(
      c,
      i,
      `uniform float q; uniform vec3 col; void main(){ vec2 d=max(1.,s*1.5)/res; float x=0.,y=0.; for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++){ vec4 t=textureLod(tex,uv+vec2(a,b)*d,0.); float l=luma(t.rgb)+t.a*.5; x+=float(a)*l*(b==0?2.:1.); y+=float(b)*l*(a==0?2.:1.); } float k=smoothstep(.12,.9,length(vec2(x,y))); o=vec4(col*k*q,k); }`,
      { q: 1, col: V(p.color) },
      1,
      true,
    )
    const b = blur(c, e, N(p.r) * c.s, N(p.r) * c.s, 0, true)
    const r = out(
      c,
      i,
      `uniform sampler2D e,b; uniform float k,m; void main(){ vec4 c=textureLod(tex,uv,0.)*m,x=textureLod(e,uv,0.),y=textureLod(b,uv,0.); vec3 g=x.rgb*k+y.rgb*k*1.5+vec3(x.a*x.a*.35*min(k,1.)); o=vec4(min(c.rgb+g,1.),clamp(max(c.a,max(g.r,max(g.g,g.b))),0.,1.)); }`,
      { e, b, k: N(p.int), m: N(p.src) / 100 },
    )
    c.g.free(e, b)
    return r
  },
  leak: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 a,b; uniform float k,sp,sd; void main(){ vec4 c=textureLod(tex,uv,0.); float t=time*sp+sd*5.; float x=1.-smoothstep(0.,.9,distance(uv,vec2(-.05+.2*sin(t),.5+.45*sin(t*.7+1.)))); float y=1.-smoothstep(0.,.95,distance(uv,vec2(1.05+.2*cos(t*.8),.45+.45*cos(t*.6)))); vec3 l=(a*x*x+b*y*y)*k*(.8+.4*fbm(uv*2.+t)); o=vec4(1.-(1.-min(c.rgb,1.))*(1.-min(l,1.)*c.a),c.a); }`,
      { a: V(p.a), b: V(p.b), k: N(p.int), sp: N(p.speed), sd: N(p.seed) },
    ),
  bc: (c, i, p) => out(c, i, COLOR(`c=(c-.5)*k+.5+b;`, 'uniform float k,b;'), { k: 1 + N(p.c) / 100, b: N(p.b) / 200 }),
  exposure: (c, i, p) =>
    out(c, i, COLOR(`c=pow(max(vec3(0),pow(c,vec3(2.2))*e+f),vec3(1./2.2/g));`, 'uniform float e,f,g;'), {
      e: Math.pow(2, N(p.e)),
      f: N(p.off),
      g: N(p.g),
    }),
  hsl: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `vec3 h=rgb2hsl(c); h.x=fract(h.x+a.x); h.y=clamp(h.y*(1.+a.y),0.,1.); c=hsl2rgb(h); c=a.z>0.?mix(c,vec3(1),a.z):c*(1.+a.z);`,
        'uniform vec3 a;',
      ),
      { a: [N(p.h) / 360, N(p.s) / 100, N(p.l) / 100] },
    ),
  wheels: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `vec3 z=c; float l=luma(c); z+=(L-.5)*(1.-smoothstep(0.,.7,l)); z*=1.+(H-.5)*1.4*smoothstep(.2,1.,l); z=pow(max(z,0.),1./max(vec3(.2),1.+(M-.5)*1.4)); c=mix(c,z,k);`,
        'uniform vec3 L,M,H; uniform float k;',
      ),
      { L: V(p.lift), M: V(p.gamma), H: V(p.gain), k: N(p.amt) / 100 },
    ),
  look: (c, i, p) => out(c, i, LOOK, { k: N(p.look), amt: N(p.amt) / 100 }),
  tint: (c, i, p) =>
    out(c, i, COLOR(`c=mix(c,mix(a,b,luma(c)),k);`, 'uniform vec3 a,b; uniform float k;'), { a: V(p.a), b: V(p.b), k: N(p.amt) / 100 }),
  tri: (c, i, p) =>
    out(c, i, COLOR(`float l=luma(c); c=mix(c,l<.5?mix(A,B,l*2.):mix(B,C,l*2.-1.),k);`, 'uniform vec3 A,B,C; uniform float k;'), {
      A: V(p.a),
      B: V(p.b),
      C: V(p.c),
      k: N(p.amt) / 100,
    }),
  bw: (c, i, p) =>
    out(c, i, COLOR(`c=mix(c,vec3((luma(c)-.5)*ct+.5),k);`, 'uniform float k,ct;'), { k: N(p.amt) / 100, ct: 1 + N(p.c) / 100 }),
  invert: (c, i, p) => out(c, i, COLOR(`c=mix(c,1.-c,k);`, 'uniform float k;'), { k: N(p.amt) / 100 }),
  levels: (c, i, p) => out(c, i, COLOR(`c=floor(c*n*.9999)/(n-1.);`, 'uniform float n;'), { n: Math.max(2, Math.round(N(p.n))) }),
  vig: (c, i, p) =>
    out(
      c,
      i,
      COLOR(`float d=length((uv-.5)*1.414); float v=smoothstep(r,r+f,d)*k; c=v>0.?c*(1.-v):c+(-v)*(1.-c);`, 'uniform float r,f,k;'),
      { r: N(p.size) / 100, f: N(p.soft) / 100, k: N(p.amt) / 100 },
    ),
  rgb: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec2 d; uniform float rd; void main(){ vec2 k=rd>.5?(uv-.5)*2.*length(d):d; vec4 a=se(tex,uv+k,1.),b=textureLod(tex,uv,0.),c=se(tex,uv-k,1.); o=vec4(a.r,b.g,c.b,max(a.a,max(b.a,c.a))); }`,
      { d: [(Math.cos(rad(p.angle)) * N(p.amt)) / c.w, (Math.sin(rad(p.angle)) * N(p.amt)) / c.h], rd: p.radial as boolean },
    ),
  glitch: (c, i, p) =>
    out(
      c,
      i,
      `uniform float k,sz,st,sp,sd; uniform vec2 ls; void main(){ vec2 q=uv*ls; float n=st+sd*31.; float r=floor(q.y/(sz*(.3+h11(n)))); float g=step(1.-.45*k,h21(vec2(r,n))); float x=(h21(vec2(r,n+7.))-.5)*g*.35*k; vec2 bl=floor(q/vec2(sz*3.,sz*.7)); float b=step(1.-.12*k,h21(bl+n*1.7)); x+=(h21(bl+n)-.5)*b*.25; vec2 u=vec2(uv.x+x,uv.y); float e=sp*(g+b*.6)/ls.x; vec4 A=se(tex,u+vec2(e,0),2.),B=se(tex,u,2.),C=se(tex,u-vec2(e,0),2.); o=vec4(A.r,B.g,C.b,max(A.a,max(B.a,C.a))); }`,
      { k: N(p.amt) / 100, sz: N(p.size), st: Math.floor(c.t * N(p.speed)), sp: N(p.split), sd: N(p.seed), ls: [c.w, c.h] },
    ),
  vhs: (c, i, p) =>
    out(
      c,
      i,
      `uniform float bl,ln,ns,wp; uniform vec2 ls; void main(){ float y=uv.y*ls.y; float t=floor(time*24.); float w=(vn(vec2(y*.012,time*3.))-.5)*wp/ls.x + step(.985,h21(vec2(floor(y/6.),t)))*wp*3./ls.x*(h11(t)-.5); vec2 u=vec2(uv.x+w,uv.y); vec4 c=se(tex,u,1.); float Y=luma(c.rgb); vec3 cr=vec3(0); for(int k=0;k<8;k++){ vec3 q=se(tex,u-vec2(bl*float(k)/8./ls.x,0.),1.).rgb; cr+=q-luma(q); } vec3 r=Y+cr/8.*1.2; r*=1.-ln*.5*(.5+.5*sin(y*PI*.66)); r+=(h21(floor(uv*ls*.7)+t)-.5)*ns*.6*c.a; o=vec4(clamp(r,0.,1.)*1.,c.a); }`,
      { bl: N(p.bleed), ln: N(p.lines) / 100, ns: N(p.noise) / 100, wp: N(p.warp), ls: [c.w, c.h] },
    ),
  pixel: (c, i, p) =>
    out(c, i, `uniform vec2 n; void main(){ o=textureLod(tex,(floor(uv*n)+.5)/n,0.); }`, {
      n: [Math.max(1, c.w / Math.max(1, N(p.size))), Math.max(1, c.h / Math.max(1, N(p.size)))],
    }),
  half: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `vec2 q2=uv*ls; mat2 m=mat2(cos(a),sin(a),-sin(a),cos(a)); vec2 g=m*q2/z; vec2 f=fract(g)-.5; vec2 ce=transpose(m)*((floor(g)+.5)*z)/ls; vec3 k=un(textureLod(tex,clamp(ce,0.,1.),0.)).rgb; float l=luma(k); float r=sqrt(1.-l)*.72; float d=1.-smoothstep(r-.08,r+.08,length(f)); vec3 h=mo>.5?vec3(1.-d):mix(vec3(1),k*.8,d); c=mix(c,h,amt);`,
        'uniform vec2 ls; uniform float a,z,mo,amt;',
      ),
      { ls: [c.w, c.h], a: rad(p.angle), z: Math.max(2, N(p.size)), mo: p.mono as boolean, amt: N(p.amt) / 100 },
    ),
  ink(c, i, p) {
    const b = blur(c, i, 1.2 * c.s, 1.2 * c.s)
    const r = out(
      c,
      b,
      COLOR(
        `vec2 d=max(.75,w*s)/res; float x=0.,y=0.; for(int A=-1;A<=1;A++) for(int B=-1;B<=1;B++){ float l=luma(textureLod(tex,uv+vec2(A,B)*d,0.).rgb); x+=float(A)*l*(B==0?2.:1.); y+=float(B)*l*(A==0?2.:1.); } float e=smoothstep(.15,.7,length(vec2(x,y)))*k; float l=luma(c); float g=floor(l*n)/(n-1.); vec3 z=c/max(l,.02)*mix(l,g,.85); c=mix(textureLod(src,uv,0.).rgb/max(q.a,.001),clamp(z,0.,1.)*(1.-min(e,1.)),m);`,
        'uniform sampler2D src; uniform float w,k,n,m;',
      ),
      { src: i, w: N(p.w), k: (N(p.line) / 100) * 1.6, n: Math.round(N(p.lv)), m: N(p.amt) / 100 },
    )
    c.g.free(b)
    return r
  },
  grain: (c, i, p) =>
    out(
      c,
      i,
      COLOR(
        `vec2 q2=floor(uv*ls/z)+floor(time*24.)*1.37; vec3 g=vec3(h21(q2),h21(q2+91.),h21(q2+47.))-.5; if(cl<.5) g=vec3(g.x); c+=g*k*(1.-.5*luma(c));`,
        'uniform vec2 ls; uniform float z,k,cl;',
      ),
      { ls: [c.w, c.h], z: N(p.size), k: N(p.amt) / 100, cl: p.color as boolean },
    ),
  shadow(c, i, p) {
    const b = blur(c, i, N(p.soft) * c.s, N(p.soft) * c.s, 0)
    const r = out(
      c,
      i,
      `uniform sampler2D b; uniform vec3 col; uniform vec2 d; uniform float k; void main(){ vec4 c=textureLod(tex,uv,0.); float a=se(b,uv-d,0.).a*k; o=c+vec4(col*a,a)*(1.-c.a); }`,
      {
        b,
        col: V(p.color),
        d: [(Math.cos(rad(p.angle) - Math.PI / 2) * N(p.dist)) / c.w, (Math.sin(rad(p.angle) - Math.PI / 2) * N(p.dist)) / c.h],
        k: N(p.op) / 100,
      },
    )
    c.g.free(b)
    return r
  },
  stroke: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 col; uniform float w,k,only; void main(){ vec4 c=textureLod(tex,uv,0.); float a=c.a; for(int r=1;r<=3;r++) for(int j=0;j<24;j++){ float g=float(j)/24.*2.*PI; a=max(a,se(tex,uv+vec2(cos(g),sin(g))*w*float(r)/3./res,0.).a); } a*=k; o=only>.5?vec4(col,1.)*a*(1.-c.a):c+vec4(col,1.)*a*(1.-c.a); }`,
      { col: V(p.color), w: N(p.w) * c.s, k: N(p.op) / 100, only: p.only as boolean },
    ),
  chroma: (c, i, p) =>
    out(
      c,
      i,
      `uniform vec3 key; uniform float tl,sf,sl; vec2 cc(vec3 c){ return vec2(-.1687*c.r-.3313*c.g+.5*c.b,.5*c.r-.4187*c.g-.0813*c.b); } void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 k=cc(key),d=vec2(0); float x=0.; for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++){ x+=distance(cc(un(textureLod(tex,uv+vec2(a,b)/res,0.)).rgb),k); } x=mix(x/9.,distance(cc(q.rgb),k),.5); float m=smoothstep(tl*.5,tl*.5+max(sf*.5,.004),x); vec2 kn=normalize(k+1e-5); float sp=max(0.,dot(cc(q.rgb),kn)); vec3 c=q.rgb; vec3 g=c; float mx=max(key.r,max(key.g,key.b)); if(key.g==mx) g.g=min(c.g,max(c.r,c.b)); else if(key.b==mx) g.b=min(c.b,max(c.r,c.g)); else g.r=min(c.r,max(c.g,c.b)); c=mix(c,g,sl); o=vec4(c,1.)*q.a*m; }`,
      { key: V(p.key), tl: N(p.tol) / 100, sf: N(p.soft) / 100, sl: N(p.spill) / 100 },
    ),
  lkey: (c, i, p) =>
    out(
      c,
      i,
      `uniform float a,f,v; void main(){ vec4 c=textureLod(tex,uv,0.); float l=luma(un(c).rgb); if(v>.5) l=1.-l; o=c*smoothstep(a,a+f+1e-3,l); }`,
      { a: N(p.thr) / 100, f: N(p.soft) / 100, v: p.inv as boolean },
    ),
  wipe: (c, i, p) =>
    out(c, i, WIPE(`vec2 d=vec2(sin(a),-cos(a)); f=dot(uv-.5,d)/(abs(d.x)+abs(d.y))+.5;`, 'uniform float a;'), {
      p: N(p.p) / 100,
      soft: N(p.soft) / 100,
      a: rad(p.angle),
      asp: 1,
    }),
  rwipe: (c, i, p) =>
    out(c, i, WIPE(`vec2 q=(uv-ce)*vec2(asp,1.); f=fract((atan(q.x,-q.y)-a)/(2.*PI));`, 'uniform float a; uniform vec2 ce;'), {
      p: N(p.p) / 100,
      soft: N(p.soft) / 100,
      a: rad(p.angle),
      ce: pc(p.center),
      asp: c.w / c.h,
    }),
  iris: (c, i, p) =>
    out(c, i, WIPE(`f=1.-length((uv-ce)*vec2(asp,1.))/length(vec2(asp,1.)*(.5+abs(ce-.5)));`, 'uniform vec2 ce;'), {
      p: N(p.p) / 100,
      soft: N(p.soft) / 100,
      ce: pc(p.center),
      asp: c.w / c.h,
    }),
  blocks: (c, i, p) =>
    out(c, i, WIPE(`f=h21(floor(uv*ls/z)+sd*17.)*.999+.001;`, 'uniform vec2 ls; uniform float z,sd;'), {
      p: N(p.p) / 100,
      soft: 0.02,
      ls: [c.w, c.h],
      z: N(p.size),
      sd: N(p.seed),
      asp: 1,
    }),
  slices: (c, i, p) =>
    out(c, i, WIPE(`vec2 d=vec2(sin(a),-cos(a)); f=fract((dot(uv-.5,d)+.5)*n*.9999);`, 'uniform float a,n;'), {
      p: N(p.p) / 100,
      soft: N(p.soft) / 100,
      a: rad(p.angle),
      n: Math.round(N(p.n)),
      asp: 1,
    }),
  burn: (c, i, p) =>
    out(
      c,
      i,
      `uniform float p,z,w; uniform vec3 col; uniform vec2 ls; void main(){ vec4 c=textureLod(tex,uv,0.); float f=clamp((fbm(uv*ls/z)-.12)*1.35,0.,1.); float q=p*(1.+w)-w; float k=smoothstep(q,q+.02,f); float e=p<=0.?0.:1.-smoothstep(q,q+max(w,.001),f); vec3 r=mix(c.rgb,(col*1.6+pow(e,3.)*.6)*c.a,e); o=p>=1.?vec4(0):vec4(min(r,c.a),c.a)*(p<=0.?1.:k); }`,
      { p: N(p.p) / 100, z: N(p.size), w: N(p.w) / 100, col: V(p.color), ls: [c.w, c.h] },
    ),
}
