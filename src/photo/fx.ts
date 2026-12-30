import type { RT, Tex, Uni } from '../engine/gl'
import { blur as gblur } from '../engine/fxrun'
import type { Blend, Contour, Doc, Layer, Styles } from './types'
import { cut, solid, texSrc, type Cover, type Gpu, type Pair, type Rect, type Src } from './gpu'
import { contourLut } from './paint'

/** One thing to blend for a layer style: its color, where it shows, and how. */
export interface FxOp {
  src: Src
  cover: Cover[]
  blend: Blend
  op: number
  /** only recolors what's there */ inside?: boolean
}
const LIN = `uniform sampler2D ct; float cv(float v){ return texelFetch(ct,ivec2(int(clamp(v,0.,1.)*255.+.5),0),0).r; }`
/** How far the styles reach outside the layer. */
function reach(f: Styles) {
  let r = 2
  for (const s of f.shadow ?? []) if (s.on) r = Math.max(r, s.dist + s.size * 1.6 + 2)
  if (f.outerGlow?.on) r = Math.max(r, f.outerGlow.size * 1.6 + 2)
  for (const s of f.stroke ?? []) if (s.on && s.pos !== 'inside') r = Math.max(r, s.size + 2)
  const b = f.bevel
  if (b?.on && b.style !== 'inner') r = Math.max(r, b.size + b.soften + 2)
  return Math.ceil(r)
}
export function effects(gp: Gpu, l: Layer, src: Src, covers: Cover[], d: Doc, group: Pair | null): { under: FxOp[]; over: FxOp[] } | null {
  const f = l.fx!,
    pad = reach(f)
  // the part of the document (plus reach) the layer's shape can be in
  const lv = gp.live.get(l.id),
    box: Rect | null =
      group || l.kind === 'fill'
        ? [0, 0, d.w, d.h]
        : lv
          ? [lv.x, lv.y, lv.x + lv.t.w, lv.y + lv.t.h]
          : l.pix?.box
            ? [l.pix.box[0] + l.x, l.pix.box[1] + l.y, l.pix.box[2] + l.x, l.pix.box[3] + l.y]
            : null
  const b = box && cut(box, [-pad, -pad, d.w + pad, d.h + pad])
  if (!b) return null
  const key = [
      src.u.src ?? src.u.sc,
      l.pix,
      l.x,
      l.y,
      l.mask,
      l.vmask,
      f,
      d.light,
      b.join(),
      l.paint,
      lv,
      group || lv || gp.touched?.id === l.id || gp.touched?.id === l.id + ':m' ? gp.n : 0,
    ],
    had = gp.fxs.get(l.id)
  if (had && had.key.every((v, i) => v === key[i])) {
    had.used = gp.n
    return split(had.ops)
  }
  had?.free()
  const x = b[0] - pad,
    y = b[1] - pad,
    w = Math.min(gp.g.maxTex, b[2] - b[0] + pad * 2),
    h = Math.min(gp.g.maxTex, b[3] - b[1] + pad * 2),
    g = gp.g,
    keep: Tex[] = [],
    hdr = g.hdrOk
  const ops = gp.full(() => {
    if (l.kind !== 'fill' && !group && !lv) {
      const need: Rect = [x, y, x + w, y + h],
        s2 = gp.source(l, d, need)
      if (s2) src = s2
      covers = gp.covers(l, d, need)
    }
    const mk = (frag: string, u: Record<string, Uni>, hd = false) => {
        const r = g.rt(w, h, hd)
        g.pass(frag, u, r)
        return r
      },
      hold = <X extends Tex>(t: X) => {
        keep.push(t)
        return t
      }
    // the layer's shape
    const n = covers.map((_, i) => 'm' + i),
      u: Record<string, Uni> = { ...src.u, org: [x, y] }
    covers.forEach((c, i) =>
      Object.assign(u, {
        [`m${i}t`]: c.t,
        [`m${i}r`]: [c.x, c.y, c.t.w, c.t.h],
        [`m${i}c`]: c.ch ?? [1, 0, 0, 0],
        [`m${i}k`]: [c.out ?? 0, c.k ?? 1, 0],
      }),
    )
    const A = hold(
      mk(
        `${n.map(k => `uniform sampler2D ${k}t; uniform vec4 ${k}r,${k}c; uniform vec3 ${k}k; float ${k}(ivec2 P){ ivec2 q=P-ivec2(${k}r.xy); float v=${k}k.x; if(q.x>=0&&q.y>=0&&q.x<int(${k}r.z)&&q.y<int(${k}r.w)) v=dot(texelFetch(${k}t,q,0),${k}c); return mix(1.,v,${k}k.y); }`).join('')} uniform vec2 org; ${src.code} void main(){ ivec2 P=ivec2(gl_FragCoord.xy)+ivec2(org); float a=S(P).a${n.map(k => `*${k}(P)`).join('')}; o=vec4(a); }`,
        u,
      ),
    )
    const cov = (t: Tex, ch = [1, 0, 0, 0]): Cover => ({ t, x, y, ch }),
      inA: Cover = cov(A),
      notA = (t: Tex, k = 1) =>
        hold(
          mk(
            `uniform sampler2D sh; uniform float k; void main(){ ivec2 P=ivec2(gl_FragCoord.xy); o=vec4(texelFetch(tex,P,0).r*(1.-texelFetch(sh,P,0).r*k)); }`,
            { tex: t, sh: A, k },
          ),
        )
    // distance to the edge, both ways, by jump flooding: xy points to the nearest inside pixel, zw to the nearest outside one
    let DF: RT | null = null
    const dist = () => {
      if (DF) return DF
      const R = Math.max(
        4,
        ...(f.stroke ?? []).filter(s => s.on).map(s => s.size + 2),
        f.bevel?.on ? f.bevel.size + 2 : 0,
        ...(f.shadow ?? []).filter(s => s.on && s.spread).map(s => (s.size * s.spread) / 100 + 2),
        ...(f.innerShadow ?? []).filter(s => s.on && s.spread).map(s => (s.size * s.spread) / 100 + 2),
        ...[f.outerGlow, f.innerGlow].filter(s => s?.on).map(s => (s!.tech === 'precise' ? s!.size : (s!.size * s!.spread) / 100) + 2),
      )
      let a = mk(
        `void main(){ float v=texelFetch(tex,ivec2(gl_FragCoord.xy),0).r; o=vec4(v>=.5?vec2(0):vec2(9e3),v<.5?vec2(0):vec2(9e3)); }`,
        { tex: A },
        hdr,
      )
      let st = 1
      while (st < R) st *= 2
      for (const s of [
        ...(function* () {
          for (let k = st; k >= 1; k /= 2) yield k
        })(),
        1,
      ]) {
        const n = mk(
          `uniform float st; void main(){ ivec2 P=ivec2(gl_FragCoord.xy),z=textureSize(tex,0); vec4 b=texelFetch(tex,P,0); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; vec2 d=vec2(i,j)*st; ivec2 q=P+ivec2(d); if(q.x<0||q.y<0||q.x>=z.x||q.y>=z.y) continue; vec4 c=texelFetch(tex,q,0); if(c.x<8e3){ vec2 e=c.xy+d; if(dot(e,e)<dot(b.xy,b.xy)) b.xy=e; } if(c.z<8e3){ vec2 e=c.zw+d; if(dot(e,e)<dot(b.zw,b.zw)) b.zw=e; } } o=b; }`,
          { tex: a, st: s },
          hdr,
        )
        g.free(a)
        a = n
      }
      // as plain distances with the soft edge pixels taken into account: r outside, g inside (both 0 on the other side)
      const o2 = mk(
        `uniform sampler2D sh; void main(){ ivec2 P=ivec2(gl_FragCoord.xy),z=textureSize(tex,0); vec4 b=texelFetch(tex,P,0); float v=texelFetch(sh,P,0).r; float od=b.x>8e3?9e3:length(b.xy),id=b.z>8e3?9e3:length(b.zw); if(od>0.&&od<8e3){ float e=texelFetch(sh,clamp(P+ivec2(b.xy),ivec2(0),z-1),0).r; od=od-(e-.5)-v*.5; } if(id>0.&&id<8e3){ float e=texelFetch(sh,clamp(P+ivec2(b.zw),ivec2(0),z-1),0).r; id=id-(.5-e)-(1.-v)*.5; } o=vec4(max(0.,od),max(0.,id),v,1); }`,
        { tex: a, sh: A },
        hdr,
      )
      g.free(a)
      return (DF = hold(o2))
    }
    const blurred = (t: RT, r: number) =>
      r < 0.3 ? t : gblur({ g, w, h, s: 1, t: 0, tin: 0, ct: 0, ext: [1, 1], edge: 1 }, t, r, r, 1, hdr)
    const ct = (c?: Contour) => gp.table(c ?? LINEAR, () => ({ w: 256, h: 1, px: contourLut(c) })).t
    const dir = (a: number, gl: boolean) => {
      const r = ((gl ? d.light.angle : a) * Math.PI) / 180
      return [Math.cos(r), -Math.sin(r)]
    }
    /** The shape moved, thickened, softened, shaped by a contour. `inv` works on the outside instead. */
    const soft = (o: {
      dx?: number
      dy?: number
      size: number
      spread: number
      contour?: Contour
      noise?: number
      inv?: boolean
      range?: number
      gain?: number
    }) => {
      const th = (o.size * o.spread) / 100,
        bl = o.size * (1 - o.spread / 100)
      const a =
        th > 0.3
          ? mk(
              `uniform float r,inv; void main(){ vec4 q=texelFetch(tex,ivec2(gl_FragCoord.xy),0); float v=inv>.5?(q.g<=0.?1.:clamp(r+.5-q.g,0.,1.)):(q.r<=0.?1.:clamp(r+.5-q.r,0.,1.)); if(r<.3) v=inv>.5?1.-q.b:q.b; o=vec4(v); }`,
              { tex: dist(), r: th, inv: !!o.inv },
              hdr,
            )
          : mk(
              `uniform float inv; void main(){ float v=texelFetch(tex,ivec2(gl_FragCoord.xy),0).r; o=vec4(inv>.5?1.-v:v); }`,
              { tex: A, inv: !!o.inv },
              hdr,
            )
      const bb = blurred(a, bl),
        r = mk(
          `${LIN} uniform vec2 of; uniform float ns,rg,inv; void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec2 p=(vec2(P)+.5-of)/vec2(textureSize(tex,0)); float v=(p.x<0.||p.y<0.||p.x>1.||p.y>1.)?inv:textureLod(tex,p,0.).r; v=cv(clamp(v*rg,0.,1.)); if(ns>0.) v=mix(v,step(h21(vec2(P)+3.),v),ns); o=vec4(v); }`,
          { tex: bb, ct: ct(o.contour), of: [o.dx ?? 0, o.dy ?? 0], ns: (o.noise ?? 0) / 100, rg: o.range ?? 1, inv: !!o.inv },
        )
      if (bb !== a) g.free(bb)
      g.free(a)
      return hold(r)
    }
    const L = (s: Src, cover: Cover[], blend: Blend, op: number, over: boolean, inside = true): FxOp & { over: boolean } => ({
      src: s,
      cover,
      blend,
      op: op / 100,
      over,
      inside: over && inside,
    })
    const out: (FxOp & { over: boolean })[] = []
    // ---- behind the layer ----
    for (const s of [...(f.shadow ?? [])].reverse())
      if (s.on) {
        const v = dir(s.angle, s.global),
          t = soft({ dx: -v[0] * s.dist, dy: -v[1] * s.dist, size: s.size, spread: s.spread, contour: s.contour, noise: s.noise })
        out.push(L(solid(s.c), [cov(s.knock === false ? t : notA(t))], s.blend, s.op, false))
      }
    const glow = (s: NonNullable<Styles['outerGlow']>, inner: boolean) => {
      const center = inner && s.src === 'center',
        rng = 50 / Math.max(1, s.range)
      let t: RT
      if (s.tech === 'precise')
        t = hold(
          mk(
            `${LIN} uniform float r,k,inn,ce,rg,ns,j; void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 q=texelFetch(tex,P,0); float d=inn>.5?q.g:q.r; float v=clamp((r+.5-d)/max(1.,r*(1.-k)),0.,1.); if(ce>.5) v=1.-v; v=cv(clamp(v*rg,0.,1.)); if(ns>0.) v=mix(v,step(h21(vec2(P)+7.),v),ns); o=vec4(v); }`,
            {
              tex: dist(),
              ct: ct(s.contour),
              r: Math.max(1, s.size),
              k: (s.spread / 100) * 0.999,
              inn: inner,
              ce: center,
              rg: rng,
              ns: s.noise / 100,
              j: 0,
            },
          ),
        )
      else {
        t = soft({
          size: s.size,
          spread: s.spread,
          contour: s.contour,
          noise: s.noise,
          inv: inner && !center,
          range: center ? rng : rng * (inner ? 1.35 : 1.35),
        })
      }
      const vis = inner ? [cov(t), inA] : [cov(notA(t))]
      if (s.grad) {
        const c = hold(
          mk(
            `uniform sampler2D gr; uniform float j; void main(){ ivec2 P=ivec2(gl_FragCoord.xy); float v=texelFetch(tex,P,0).r; vec4 q=textureLod(gr,vec2(clamp(1.-v+(h21(vec2(P))-.5)*j,0.,1.)*.998+.001,.5),0.); o=vec4(q.rgb,q.a*smoothstep(0.,.02,v)); }`,
            { tex: t, gr: gp.grad(s.grad), j: s.jitter / 100 },
          ),
        )
        return L(texSrc(c, x, y), inner ? [inA] : [cov(notA(gp.white1(w, h, keep)))], s.blend, s.op, inner)
      }
      return L(solid(s.c), vis, s.blend, s.op, inner)
    }
    if (f.outerGlow?.on) out.push(glow(f.outerGlow, false))
    const bev = f.bevel?.on ? f.bevel : null
    let hl: RT | null = null
    if (bev) {
      // a height for every pixel, then light from the side
      const S = Math.max(1, bev.size),
        out_ = bev.style === 'outer',
        em = bev.style === 'emboss' || bev.style === 'pillow',
        st = bev.style === 'stroke' ? (f.stroke ?? []).find(s => s.on) : null
      let hm: RT
      if (bev.tech === 'smooth' && !st) {
        const a = mk(`void main(){ o=vec4(texelFetch(tex,ivec2(gl_FragCoord.xy),0).r); }`, { tex: A }, hdr),
          b1 = blurred(a, S * 0.62),
          b2 = blurred(b1, S * 0.25)
        hm = mk(
          `uniform float m; void main(){ float v=texelFetch(tex,ivec2(gl_FragCoord.xy),0).r; o=vec4(m<.5?clamp(v*2.-1.,0.,1.):m<1.5?clamp(v*2.,0.,1.):v); }`,
          { tex: b2, m: out_ ? 1 : em ? 2 : 0 },
          hdr,
        )
        for (const t of new Set([a, b1, b2])) if (t !== hm) g.free(t)
      } else {
        hm = mk(
          `uniform float S,m; uniform vec2 sk; void main(){ vec4 q=texelFetch(tex,ivec2(gl_FragCoord.xy),0); float sd=q.b>=.5?q.g:-q.r; float v=m<.5?clamp(sd/S,0.,1.):m<1.5?clamp(1.+sd/S,0.,1.):m<2.5?clamp(sd/S*.5+.5,0.,1.):0.; if(m>2.5){ float w=sk.y-sk.x,p=(sd-sk.x)/w; v=clamp(min(p,1.-p)*w/min(S,w*.5),0.,1.); } o=vec4(v); }`,
          {
            tex: dist(),
            S,
            m: st ? 3 : out_ ? 1 : em ? 2 : 0,
            sk: st ? (st.pos === 'outside' ? [-st.size, 0] : st.pos === 'inside' ? [0, st.size] : [-st.size / 2, st.size / 2]) : [0, 1],
          },
          hdr,
        )
        const b = blurred(hm, bev.tech === 'soft' ? Math.min(6, S * 0.25) : 0.6)
        if (b !== hm) {
          g.free(hm)
          hm = b
        }
      }
      const v = dir(bev.angle, bev.global),
        alt = ((bev.global ? d.light.alt : bev.alt) * Math.PI) / 180,
        tx = bev.texture ? gp.patSrc(d, bev.texture) : null
      let n = mk(
        `${LIN} ${tx ? tx.code : ''} uniform vec2 org; uniform vec3 li; uniform float dp,pl,td; uniform sampler2D ct2; float ht(ivec2 p){ ivec2 z=textureSize(tex,0); p=clamp(p,ivec2(0),z-1); float v=texelFetch(tex,p,0).r; return texelFetch(ct2,ivec2(int(clamp(v,0.,1.)*255.+.5),0),0).r*(1.-fract(clamp(v,0.,1.)*255.))+texelFetch(ct2,ivec2(min(255,int(clamp(v,0.,1.)*255.)+1),0),0).r*fract(clamp(v,0.,1.)*255.); }
void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec2 gr=vec2(ht(P+ivec2(1,0))-ht(P-ivec2(1,0)),ht(P+ivec2(0,1))-ht(P-ivec2(0,1)))*.5*dp; ${tx ? 'ivec2 Q=P+ivec2(org); vec3 k=vec3(.33); float t0=dot(S(Q-ivec2(1,0)).rgb,k),t1=dot(S(Q+ivec2(1,0)).rgb,k),t2=dot(S(Q-ivec2(0,1)).rgb,k),t3=dot(S(Q+ivec2(0,1)).rgb,k); gr+=vec2(t1-t0,t3-t2)*td;' : ''} vec3 N=normalize(vec3(-gr,1.)); float q=dot(N,li); float f0=li.z; float v=q>=f0?.5+.5*(q-f0)/max(1e-3,1.-f0):.5*q/max(1e-3,f0); v=clamp(v,0.,1.); float c=cv(v),c0=cv(.5); float e=c-c0; o=vec4(max(0.,e)/max(1e-3,1.-c0),max(0.,-e)/max(1e-3,c0),0.,1.); }`,
        {
          ...tx?.u,
          tex: hm,
          ct: ct(bev.gloss),
          ct2: ct(bev.contour),
          org: [x, y],
          li: [v[0] * Math.cos(alt), v[1] * Math.cos(alt), Math.sin(alt)],
          dp: (((bev.up ? 1 : -1) * bev.depth) / 100) * S * 0.5,
          td: bev.texture ? (bev.texture.depth / 100) * 3 * (bev.texture.invert ? -1 : 1) : 0,
          pl: 0,
        },
        hdr,
      )
      g.free(hm)
      if (bev.soften > 0) {
        const b = blurred(n, bev.soften)
        if (b !== n) {
          g.free(n)
          n = b
        }
      }
      if (bev.style === 'pillow') {
        const q = mk(
          `uniform sampler2D sh; void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(tex,P,0); float s=texelFetch(sh,P,0).r; o=vec4(mix(a.gr,a.rg,s),0,1); }`,
          { tex: n, sh: A },
          hdr,
        )
        g.free(n)
        n = q
      }
      hl = hold(n)
      const place = st ? [strokeCover(st)] : bev.style === 'inner' ? [inA] : out_ ? [cov(notA(gp.white1(w, h, keep)))] : []
      const mkOp = (over: boolean, cs: Cover[]) => [
        L(solid(bev.lo), [cov(hl!, [0, 1, 0, 0]), ...cs], bev.loBlend, bev.loOp, over, bev.style === 'inner'),
        L(solid(bev.hi), [cov(hl!), ...cs], bev.hiBlend, bev.hiOp, over, bev.style === 'inner'),
      ]
      if (out_) out.push(...mkOp(false, place))
      else late.push(...mkOp(true, place))
    }
    function strokeCover(s: NonNullable<Styles['stroke']>[number]) {
      return cov(
        hold(
          mk(
            `uniform vec2 k; void main(){ vec4 q=texelFetch(tex,ivec2(gl_FragCoord.xy),0); float a=q.b; float sd=a>=.999?q.g:a<=.001?-q.r:0.; float o1=k.x<=0.?1.-smoothstep(-.5,.5,-sd+k.x-0.):1.; float outer=k.x>=0.?a:(a>.001?1.:clamp(-k.x+.5-q.r,0.,1.)); float inner=k.y<=0.?a:(a<.999?0.:clamp(q.g-k.y+.5,0.,1.)); o=vec4(clamp(outer-inner,0.,1.)); }`,
            { tex: dist(), k: s.pos === 'outside' ? [-s.size, 0] : s.pos === 'inside' ? [0, s.size] : [-s.size / 2, s.size / 2] },
          ),
        ),
      )
    }
    // ---- on top, from the bottom up ----
    if (f.pattern?.on) {
      const p = gp.patSrc(d, f.pattern.pat, f.pattern.link ? l.x : 0, f.pattern.link ? l.y : 0)
      if (p) out.push(L(p, [inA], f.pattern.blend, f.pattern.op, true))
    }
    for (const s of [...(f.gradient ?? [])].reverse())
      if (s.on)
        out.push(
          L(
            gp.gradBox(s.grad, s.kind, s.angle, s.scale, s.align ? box! : [0, 0, d.w, d.h], s.reverse, s.x, s.y),
            [inA],
            s.blend,
            s.op,
            true,
          ),
        )
    for (const s of [...(f.color ?? [])].reverse()) if (s.on) out.push(L(solid(s.c), [inA], s.blend, s.op, true))
    if (f.satin?.on) {
      const s = f.satin,
        v = dir(s.angle, false),
        a = mk(`void main(){ o=vec4(texelFetch(tex,ivec2(gl_FragCoord.xy),0).r); }`, { tex: A }, hdr),
        bb = blurred(a, s.size),
        t = hold(
          mk(
            `${LIN} uniform vec2 of; uniform float inv; void main(){ vec2 z=vec2(textureSize(tex,0)),p=gl_FragCoord.xy; float a=textureLod(tex,(p-of)/z,0.).r,b=textureLod(tex,(p+of)/z,0.).r; float v=cv(abs(a-b)); o=vec4(inv>.5?1.-v:v); }`,
            { tex: bb, ct: ct(s.contour), of: [v[0] * s.dist, v[1] * s.dist], inv: s.invert },
          ),
        )
      if (bb !== a) g.free(bb)
      g.free(a)
      out.push(L(solid(s.c), [cov(t), inA], s.blend, s.op, true))
    }
    if (f.innerGlow?.on) out.push(glow(f.innerGlow, true))
    for (const s of [...(f.innerShadow ?? [])].reverse())
      if (s.on) {
        const v = dir(s.angle, s.global),
          t = soft({
            dx: -v[0] * s.dist,
            dy: -v[1] * s.dist,
            size: s.size,
            spread: s.spread,
            contour: s.contour,
            noise: s.noise,
            inv: true,
          })
        out.push(L(solid(s.c), [cov(t), inA], s.blend, s.op, true))
      }
    for (const s of [...(f.stroke ?? [])].reverse())
      if (s.on && s.size > 0) {
        const grow = s.pos === 'inside' ? 0 : s.pos === 'outside' ? s.size : s.size / 2,
          bb: Rect = [box![0] - grow, box![1] - grow, box![2] + grow, box![3] + grow]
        const c =
          s.fill === 'gradient' && s.grad
            ? gp.gradBox(s.grad, s.kind ?? 'linear', s.angle ?? 90, s.scale ?? 100, bb, s.reverse)
            : s.fill === 'pattern' && s.pat
              ? (gp.patSrc(d, s.pat) ?? solid(s.c))
              : solid(s.c)
        out.push(L(c, [strokeCover(s)], s.blend, s.op, true, false))
      }
    out.push(...late)
    return out
  })
  late.length = 0
  gp.fxs.set(l.id, { key, x, y, ops, free: () => g.free(...keep), used: gp.n })
  return split(ops)
}
const late: (FxOp & { over: boolean })[] = [],
  LINEAR: Contour = [
    [0, 0],
    [1, 1],
  ]
const split = (o: FxOp[]) => ({ under: o.filter(e => !(e as any).over), over: o.filter(e => (e as any).over) })
