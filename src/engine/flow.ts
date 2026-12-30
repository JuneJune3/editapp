import type { GL, RT, Tex } from './gl'
/**
 * Smooth slow motion. Finds the motion between two frames with a coarse-to-fine Lucas-Kanade solver that works
 * directly on the in-between frame's own grid, so nothing has to be splatted and there are no holes.
 */
const GRAY = `uniform sampler2D b; void main(){ vec3 p=vec3(0),q=vec3(0); vec2 d=.25/res; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1)*2.-1.; p+=textureLod(tex,uv+k*d,0.).rgb; q+=textureLod(b,uv+k*d,0.).rgb; } o=vec4(luma(p)*.25,luma(q)*.25,0,1); }`
const HALF = `void main(){ vec2 d=.5/vec2(textureSize(tex,0)); o=(textureLod(tex,uv+d,0.)+textureLod(tex,uv-d,0.)+textureLod(tex,uv+vec2(d.x,-d.y),0.)+textureLod(tex,uv+vec2(-d.x,d.y),0.))*.25; }`
const GRAD = `uniform sampler2D fl; uniform float u; void main(){ vec2 f=textureLod(fl,uv,0.).xy; vec2 d=1./res; vec2 a=uv-f*u,b=uv+f*(1.-u);
  vec2 ga=vec2(textureLod(tex,a+vec2(d.x,0),0.).r-textureLod(tex,a-vec2(d.x,0),0.).r, textureLod(tex,a+vec2(0,d.y),0.).r-textureLod(tex,a-vec2(0,d.y),0.).r)*.5;
  vec2 gb=vec2(textureLod(tex,b+vec2(d.x,0),0.).g-textureLod(tex,b-vec2(d.x,0),0.).g, textureLod(tex,b+vec2(0,d.y),0.).g-textureLod(tex,b-vec2(0,d.y),0.).g)*.5;
  float I=textureLod(tex,b,0.).g-textureLod(tex,a,0.).r; o=vec4(ga*u+gb*(1.-u),I,1); }`
const SOLVE = `uniform sampler2D fl; uniform float lam; void main(){ vec2 d=1./res; float xx=0.,xy=0.,yy=0.,xt=0.,yt=0.,w=0.; vec2 fa=vec2(0); float wf=0.;
  for(int j=-3;j<=3;j++) for(int i=-3;i<=3;i++){ vec2 k=vec2(i,j); float g=exp(-dot(k,k)/7.); vec3 q=textureLod(tex,uv+k*d,0.).xyz; float rb=1./(1.+q.z*q.z*60.); g*=rb; xx+=g*q.x*q.x; xy+=g*q.x*q.y; yy+=g*q.y*q.y; xt+=g*q.x*q.z; yt+=g*q.y*q.z; w+=g;
    if(abs(i)<2&&abs(j)<2){ float h=exp(-dot(k,k)/1.5); fa+=textureLod(fl,uv+k*d,0.).xy*h; wf+=h; } }
  fa/=wf; vec2 f0=textureLod(fl,uv,0.).xy; float l=lam*w; float D=(xx+l)*(yy+l)-xy*xy; vec2 df=-vec2((yy+l)*xt-xy*yt,(xx+l)*yt-xy*xt)/max(D,1e-9); df=clamp(df,-1.5,1.5);
  float tr=xx+yy; float conf=tr/(tr+l*6.); o=vec4(clamp(mix(fa,f0,conf*.7)+df*d,-.35,.35),conf,1); }`
const WARP = `uniform sampler2D b,fl,er; uniform float u; void main(){ vec2 f=textureLod(fl,uv,0.).xy; vec4 A=textureLod(tex,clamp(uv-f*u,0.,1.),0.),B=textureLod(b,clamp(uv+f*(1.-u),0.,1.),0.);
  vec2 pa=uv-f*u,pb=uv+f*(1.-u); float oa=step(0.,min(min(pa.x,pa.y),min(1.-pa.x,1.-pa.y))),ob=step(0.,min(min(pb.x,pb.y),min(1.-pb.x,1.-pb.y))); float k=u; if(oa<.5&&ob>.5) k=1.; else if(ob<.5&&oa>.5) k=0.;
  float e=0.; for(int j=0;j<4;j++) for(int i=0;i<4;i++) e+=textureLod(er,(vec2(i,j)+.5)/4.,0.).r; e/=16.; vec4 r=mix(A,B,k); vec4 cut=u<.5?textureLod(tex,uv,0.):textureLod(b,uv,0.); o=mix(r,cut,smoothstep(.13,.17,e)); }`
const ERR = `uniform sampler2D fl; uniform float u; void main(){ vec2 f=textureLod(fl,uv,0.).xy; o=vec4(abs(textureLod(tex,uv-f*u,0.).r-textureLod(tex,uv+f*(1.-u),0.).g)); }`
const MIX = `uniform sampler2D b; uniform float u; void main(){ o=mix(textureLod(tex,uv,0.),textureLod(b,uv,0.),u); }`

export function interpolate(g: GL, a: Tex, b: Tex, u: number, flow: boolean): RT {
  const r = g.rt(a.w, a.h)
  if (!flow || !g.hdrOk) {
    g.pass(MIX, { tex: a, b, u }, r)
    return r
  }
  const k = Math.min(1, 448 / Math.max(a.w, a.h)),
    pyr: RT[] = []
  let base = g.rt(a.w * k, a.h * k, true)
  g.pass(GRAY, { tex: a, b }, base)
  pyr.push(base)
  while (Math.min(base.w, base.h) > 18 && pyr.length < 6) {
    const n = g.rt(base.w / 2, base.h / 2, true)
    g.pass(HALF, { tex: base }, n)
    pyr.push(n)
    base = n
  }
  let f = g.rt(base.w, base.h, true, true)
  for (let i = pyr.length - 1; i >= 0; i--) {
    const im = pyr[i]
    if (f.w !== im.w || f.h !== im.h) {
      const n = g.rt(im.w, im.h, true)
      g.pass(`void main(){ o=textureLod(tex,uv,0.); }`, { tex: f }, n)
      g.free(f)
      f = n
    }
    for (let it = 0; it < (i === 0 ? 3 : 6); it++) {
      const gr = g.rt(im.w, im.h, true)
      g.pass(GRAD, { tex: im, fl: f, u }, gr)
      const n = g.rt(im.w, im.h, true)
      g.pass(SOLVE, { tex: gr, fl: f, lam: 0.0004 }, n)
      g.free(gr, f)
      f = n
    }
  }
  let e = g.rt(pyr[0].w, pyr[0].h, true)
  g.pass(ERR, { tex: pyr[0], fl: f, u }, e)
  while (Math.max(e.w, e.h) > 8) {
    const n = g.rt(Math.max(4, e.w / 2), Math.max(4, e.h / 2), true)
    g.pass(HALF, { tex: e }, n)
    g.free(e)
    e = n
  }
  g.pass(WARP, { tex: a, b, fl: f, er: e, u }, r)
  g.free(f, e, ...pyr)
  return r
}
