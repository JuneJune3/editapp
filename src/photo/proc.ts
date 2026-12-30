import type { RT } from '../engine/gl'
import type { Adjust, Blend, Doc, FilterUse, Layer, Sel } from './types'
import { cut, type Gpu, type Rect } from './gpu'
import { gpu, redraw, invalidate } from './engine'
import { BGLSL } from './blend'
import { done, type FCtx, type FilterDef } from './filters/kit'
import { filter } from './filters'
import { ps } from './store'
import { Surface } from './surface'
import { download, surfUp } from './transform'
import { flat as flatPath } from './path'

/** Run something over a layer's pixels (or its mask): adjustments, filters, bending. The result can be shown first and kept later. */
export interface Out {
  rt: RT
  rect: Rect
  to: 'pix' | 'mask'
  id: string
}
export interface Job {
  grow?: number
  makes?: boolean
  run: (c: FCtx, src: RT) => RT
  op?: number
  blend?: Blend
  map?: string
}
const solidEdges = (d: Doc, b: Rect | null, l: Layer) => !!b && b[0] + l.x <= 0 && b[1] + l.y <= 0 && b[2] + l.x >= d.w && b[3] + l.y >= d.h
export const ctx = (gp: Gpu, d: Doc, r: Rect, extra: Partial<FCtx> = {}): FCtx => ({
  g: gp.g,
  w: r[2] - r[0],
  h: r[3] - r[1],
  x: r[0],
  y: r[1],
  dw: d.w,
  dh: d.h,
  fg: ps().fg,
  bg: ps().bg,
  path: (() => {
    const p = d.paths.find(p => p.id === d.path)
    return p?.subs.length ? p.subs.flatMap(s => flatPath(s, 24)) : undefined
  })(),
  ...extra,
})
export function run(d: Doc, l: Layer, j: Job, on: 'pix' | 'mask' = 'pix'): Out | null {
  const gp = gpu(),
    max = gp.g.maxTex,
    sel = d.sel,
    mk = on === 'mask' ? l.mask : null,
    s = mk ? mk.s : (l.pix ?? new Surface(4)),
    ox = mk ? mk.x : l.x,
    oy = mk ? mk.y : l.y
  const b = s.box,
    full: Rect = [0, 0, d.w, d.h],
    own: Rect | null = mk ? full : b ? [b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy] : null,
    keep = !mk && solidEdges(d, b, l)
  let r: Rect | null = j.makes || mk ? full : own
  if (!r) return null
  const g0 = Math.min(1024, Math.ceil(j.grow ?? 0))
  if (sel) {
    r = cut(r, [sel.box[0] - g0, sel.box[1] - g0, sel.box[2] + g0, sel.box[3] + g0])
    if (!r) return null
  }
  // room for what spreads out; layers that fill the picture get their edge colors repeated instead of fading away
  const pad = Math.min(g0, Math.floor((max - Math.max(r[2] - r[0], r[3] - r[1])) / 2)),
    w: Rect = [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad]
  if (w[2] - w[0] > max || w[3] - w[1] > max) {
    const q = cut(w, [-64, -64, d.w + 64, d.h + 64])!
    w.splice(0, 4, ...q)
  }
  return gp.full(() => {
    let src = surfUp(gp, s, [w[0] - ox, w[1] - oy, w[2] - ox, w[3] - oy])
    if ((keep || mk) && pad > 0) {
      const e = gp.g.rt(src.w, src.h),
        q = own!
      gp.g.pass(
        `uniform vec4 q; void main(){ o=texelFetch(tex,ivec2(clamp(gl_FragCoord.xy,q.xy+.5,q.zw-.5)),0); }`,
        { tex: src, q: [q[0] - w[0], q[1] - w[1], q[2] - w[0], q[3] - w[1]] },
        e,
      )
      gp.g.free(src)
      src = e
    }
    const c = ctx(gp, d, w),
      mapL = j.map ? gp.tex.get(j.map) : null
    if (mapL) c.map = mapL.t
    let res = j.run(c, src)
    const op = j.op ?? 1,
      bl = j.blend ?? 'normal'
    // only inside the selection, and only as strong as asked
    const m = gp.g.rt(src.w, src.h)
    gp.g.pass(
      `uniform sampler2D nw,sl; uniform vec4 so; uniform float op,sn,kp; ${BGLSL[bl]} void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(tex,P,0),b=texelFetch(nw,P,0); b=clamp(b,0.,1.); ${bl === 'normal' ? '' : 'vec4 ua=un(a),ub=un(b); b=pm(vec4(mix(ub.rgb,clamp(B(ua.rgb,ub.rgb),0.,1.),ua.a),b.a));'} float k=op; if(sn>.5){ ivec2 q=P+ivec2(so.xy); k*=q.x<0||q.y<0||q.x>=int(so.z)||q.y>=int(so.w)?0.:texelFetch(sl,q,0).r; } o=mix(a,b,k); if(kp>.5){ float A=a.a; o=A>0.?vec4(o.rgb/max(o.a,1e-4)*A,A):vec4(0); } }`,
      { tex: src, nw: res, sl: sel ? gp.sel(sel) : gp.white(), so: [w[0], w[1], d.w, d.h], sn: !!sel, op, kp: !!l.lock?.trans && !mk },
      m,
    )
    if (res !== src) gp.g.free(res)
    gp.g.free(src)
    let o: Rect = w
    if (keep || mk) {
      const q = cut(w, mk ? full : own!)!
      if (q.some((v, i) => v !== w[i])) {
        const k = gp.g.rt(q[2] - q[0], q[3] - q[1])
        gp.g.pass(
          `uniform vec2 of; void main(){ o=texelFetch(tex,ivec2(gl_FragCoord.xy+of),0); }`,
          { tex: m, of: [q[0] - w[0], q[1] - w[1]] },
          k,
        )
        gp.g.free(m)
        res = k
        o = q
        return { rt: res, rect: o, to: on, id: l.id }
      }
    }
    return { rt: m, rect: o, to: on, id: l.id }
  })
}
/** Show a result in place of the layer. The parts it doesn't cover come from the layer itself. */
export function preview(d: Doc, l: Layer, o: Out | null) {
  const gp = gpu(),
    where = o?.to === 'mask' ? gp.liveMask : gp.live,
    was = where.get(l.id)
  if (was) {
    gp.g.free(was.t)
    where.delete(l.id)
  }
  if (o) {
    const s = o.to === 'mask' ? l.mask! : l,
      b = o.to === 'mask' ? null : l.pix?.box,
      r: Rect =
        o.to === 'mask'
          ? [0, 0, d.w, d.h]
          : b
            ? [
                Math.min(o.rect[0], b[0] + s.x),
                Math.min(o.rect[1], b[1] + s.y),
                Math.max(o.rect[2], b[2] + s.x),
                Math.max(o.rect[3], b[3] + s.y),
              ]
            : o.rect
    if (r.every((v, i) => v === o.rect[i])) where.set(l.id, { t: o.rt, x: r[0], y: r[1], pm: o.to !== 'mask' })
    else {
      const base = surfUp(gp, o.to === 'mask' ? l.mask!.s : l.pix!, [r[0] - s.x, r[1] - s.y, r[2] - s.x, r[3] - s.y]),
        m = gp.g.rt(base.w, base.h)
      gp.full(() =>
        gp.g.pass(
          `uniform sampler2D nw; uniform vec4 q; void main(){ ivec2 P=ivec2(gl_FragCoord.xy),k=P-ivec2(q.xy); o=k.x>=0&&k.y>=0&&k.x<int(q.z)&&k.y<int(q.w)?texelFetch(nw,k,0):texelFetch(tex,P,0); }`,
          { tex: base, nw: o.rt, q: [o.rect[0] - r[0], o.rect[1] - r[1], o.rt.w, o.rt.h] },
          m,
        ),
      )
      gp.g.free(base, o.rt)
      where.set(l.id, { t: m, x: r[0], y: r[1], pm: o.to !== 'mask' })
    }
  }
  invalidate(null)
  redraw()
}
export const clearPreview = () => {
  const gp = gpu()
  if (gp.live.size || gp.liveMask.size) {
    gp.dropLive()
    invalidate(null)
  }
}
/** Turn a result into the layer's new pixels. */
export function keep(l: Layer, o: Out): Layer {
  const gp = gpu(),
    px = download(gp, o.rt),
    w = o.rt.w,
    h = o.rt.h
  gp.g.free(o.rt)
  if (o.to === 'mask') {
    const a = new Uint8Array(w * h)
    for (let i = 0; i < a.length; i++) a[i] = px[i * 4]
    const m = l.mask!
    return { ...l, mask: { ...m, s: m.s.write(o.rect[0] - m.x, o.rect[1] - m.y, w, h, a) } }
  }
  return { ...l, pix: (l.pix ?? new Surface(4)).write(o.rect[0] - l.x, o.rect[1] - l.y, w, h, px) }
}
export const adjustJob = (a: Adjust): Job => ({
  run: (c, src) => {
    const gp = gpu(),
      s = gp.adjSrc(a),
      r = c.g.rt(src.w, src.h)
    gp.g.pass(
      `vec4 bk; ${s.code} void main(){ vec4 c=texelFetch(tex,ivec2(gl_FragCoord.xy),0); bk=un(c); o=vec4(S(ivec2(0)).rgb*c.a,c.a); }`,
      { tex: src, ...s.u },
      r,
    )
    return r
  },
})
export const filterJob = (f: FilterDef, p: Record<string, any>, o: Partial<Job> = {}): Job => ({
  grow: f.grow?.(p) ?? 0,
  makes: f.makes,
  map: p.map,
  run: (c, s) => f.run(c, s, p),
  ...o,
})
/** Several filters one after another (smart filters, the gallery). Takes and gives premultiplied buffers. */
export function chain(c: FCtx, src: RT, fs: FilterUse[]): RT {
  let cur = src
  const gp = gpu()
  for (const u of fs) {
    const f = filter(u.f)
    if (!u.on || (!f && u.f !== 'adjust')) continue
    const r = f ? f.run(c, cur, u.p) : adjustJob(u.p as Adjust).run(c, cur)
    let n = r
    if (u.op < 100 || u.blend !== 'normal') {
      n = gp.g.rt(r.w, r.h)
      gp.g.pass(
        `uniform sampler2D nw; uniform float op; ${BGLSL[u.blend]} void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(tex,P,0),b=texelFetch(nw,P,0); vec4 x=un(a),y=un(b); b=pm(vec4(mix(y.rgb,clamp(B(x.rgb,y.rgb),0.,1.),x.a),y.a)); o=mix(a,b,op); }`,
        { tex: cur, nw: r, op: u.op / 100 },
        n,
      )
      gp.g.free(r)
    }
    if (cur !== src) done(c, cur)
    cur = n
  }
  return cur
}
export const reachOf = (fs: FilterUse[]) =>
  Math.min(
    1024,
    fs.reduce((n, u) => n + (u.on ? (filter(u.f)?.grow?.(u.p) ?? 0) : 0), 0),
  )
/** Multiply a picture's alpha by a selection (or by what's outside it). */
export function through(s: Surface, ox: number, oy: number, sel: Sel, out = false): Surface {
  const b = s.box
  if (!b) return s
  const w = b[2] - b[0],
    h = b[3] - b[1],
    px = s.read(b[0], b[1], w, h),
    c = s.ch
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const X = x + b[0] + ox,
        Y = y + b[1] + oy,
        v = X < 0 || Y < 0 || X >= sel.w || Y >= sel.h ? 0 : sel.a[Y * sel.w + X],
        k = out ? 255 - v : v
      if (k < 255) {
        const i = (y * w + x) * c + c - 1
        px[i] = Math.round((px[i] * k) / 255)
      }
    }
  return s.write(b[0], b[1], w, h, px)
}
