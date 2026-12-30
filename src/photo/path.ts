import type { Knot, ShapeData, SubPath } from './types'
import { uid } from '../core/anim'

export const pt = (x: number, y: number): Knot => ({ x, y, ix: x, iy: y, ox: x, oy: y })
const mapKnot = (k: Knot, f: (x: number, y: number) => [number, number]): Knot => {
  const a = f(k.x, k.y),
    i = f(k.ix, k.iy),
    o = f(k.ox, k.oy)
  return { ...k, x: a[0], y: a[1], ix: i[0], iy: i[1], ox: o[0], oy: o[1] }
}
export const mapSubs = (s: SubPath[], f: (x: number, y: number) => [number, number]): SubPath[] =>
  s.map(p => ({ ...p, pts: p.pts.map(k => mapKnot(k, f)) }))
export const moveSubs = (s: SubPath[], dx: number, dy: number) => mapSubs(s, (x, y) => [x + dx, y + dy])
function trace(
  x: {
    moveTo(x: number, y: number): void
    bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void
    closePath(): void
  },
  s: SubPath,
) {
  const p = s.pts
  if (!p.length) return
  x.moveTo(p[0].x, p[0].y)
  for (let i = 1; i < p.length; i++) x.bezierCurveTo(p[i - 1].ox, p[i - 1].oy, p[i].ix, p[i].iy, p[i].x, p[i].y)
  if (s.closed && p.length > 1) {
    const a = p[p.length - 1],
      b = p[0]
    x.bezierCurveTo(a.ox, a.oy, b.ix, b.iy, b.x, b.y)
    x.closePath()
  }
}
export const toPath = (subs: SubPath[]) => {
  const p = new Path2D()
  for (const s of subs) trace(p, s)
  return p
}
export function subsBox(subs: SubPath[]): [number, number, number, number] | null {
  let r: [number, number, number, number] | null = null
  for (const s of subs)
    for (const [x, y] of flat(s, 12)) r = r ? [Math.min(r[0], x), Math.min(r[1], y), Math.max(r[2], x), Math.max(r[3], y)] : [x, y, x, y]
  return r
}
/** Points along a path. */
export function flat(s: SubPath, n = 20): [number, number][] {
  const o: [number, number][] = [],
    p = s.pts
  if (!p.length) return o
  o.push([p[0].x, p[0].y])
  const seg = (a: Knot, b: Knot) => {
    if (a.ox === a.x && a.oy === a.y && b.ix === b.x && b.iy === b.y) return void o.push([b.x, b.y])
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        u = 1 - t,
        c0 = u * u * u,
        c1 = 3 * u * u * t,
        c2 = 3 * u * t * t,
        c3 = t * t * t
      o.push([c0 * a.x + c1 * a.ox + c2 * b.ix + c3 * b.x, c0 * a.y + c1 * a.oy + c2 * b.iy + c3 * b.y])
    }
  }
  for (let i = 1; i < p.length; i++) seg(p[i - 1], p[i])
  if (s.closed && p.length > 1) seg(p[p.length - 1], p[0])
  return o
}
/** Put a new point on a segment without changing its shape. */
export function splitAt(s: SubPath, i: number, t: number): SubPath {
  const p = s.pts,
    a = p[i],
    j = (i + 1) % p.length,
    b = p[j],
    L = (x: number, y: number) => x + (y - x) * t,
    q = (x0: number, y0: number, x1: number, y1: number): [number, number] => [L(x0, x1), L(y0, y1)]
  const p01 = q(a.x, a.y, a.ox, a.oy),
    p12 = q(a.ox, a.oy, b.ix, b.iy),
    p23 = q(b.ix, b.iy, b.x, b.y),
    p012 = q(...p01, ...p12),
    p123 = q(...p12, ...p23),
    m = q(...p012, ...p123)
  const n = [...p]
  n[i] = { ...a, ox: p01[0], oy: p01[1] }
  n[j] = { ...b, ix: p23[0], iy: p23[1] }
  n.splice(i + 1, 0, { x: m[0], y: m[1], ix: p012[0], iy: p012[1], ox: p123[0], oy: p123[1], smooth: true })
  return { ...s, pts: n }
}
/** The closest place on a path to a point. */
export function nearest(s: SubPath, x: number, y: number): { i: number; t: number; d: number } {
  let best = { i: 0, t: 0, d: 1e9 }
  const p = s.pts,
    n = s.closed ? p.length : p.length - 1
  for (let i = 0; i < n; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length]
    for (let k = 0; k <= 24; k++) {
      const t = k / 24,
        u = 1 - t,
        X = u * u * u * a.x + 3 * u * u * t * a.ox + 3 * u * t * t * b.ix + t * t * t * b.x,
        Y = u * u * u * a.y + 3 * u * u * t * a.oy + 3 * u * t * t * b.iy + t * t * t * b.y,
        d = Math.hypot(X - x, Y - y)
      if (d < best.d) best = { i, t, d }
    }
  }
  return best
}
export const canvas2d = (w: number, h: number) => {
  const c = new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)))
  return { c, x: c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D }
}
/** Paint the combined area of several paths, each one adding, cutting away or keeping only the overlap. */
export function fillSubs(x: OffscreenCanvasRenderingContext2D, subs: SubPath[]) {
  const plain = subs.every(s => !s.op || s.op === 'add')
  x.save()
  if (plain || subs.every((s, i) => !i || s.op === 'xor' || !s.op)) {
    x.fill(toPath(subs), subs.some(s => s.op === 'xor') ? 'evenodd' : 'nonzero')
    x.restore()
    return
  }
  subs.forEach((s, i) => {
    x.globalCompositeOperation =
      !i || !s.op || s.op === 'add' ? 'source-over' : s.op === 'sub' ? 'destination-out' : s.op === 'int' ? 'destination-in' : 'xor'
    if (!i && s.op === 'sub') {
      x.save()
      x.setTransform(1, 0, 0, 1, 0, 0)
      x.globalCompositeOperation = 'source-over'
      x.fillRect(0, 0, x.canvas.width, x.canvas.height)
      x.restore()
      x.globalCompositeOperation = 'destination-out'
    }
    x.fill(toPath([s]))
  })
  x.restore()
}
/** The area inside a path as one byte per pixel, cut to its box (and to the document plus a margin). */
export function rasterPath(
  subs: SubPath[],
  W: number,
  H: number,
  aa = true,
): { x: number; y: number; w: number; h: number; a: Uint8Array } {
  const b = subs[0]?.op === 'sub' ? [0, 0, W, H] : (subsBox(subs) ?? [0, 0, 0, 0]),
    x0 = Math.max(-64, Math.floor(b[0]) - 1),
    y0 = Math.max(-64, Math.floor(b[1]) - 1),
    x1 = Math.min(W + 64, Math.ceil(b[2]) + 1),
    y1 = Math.min(H + 64, Math.ceil(b[3]) + 1),
    w = Math.max(1, x1 - x0),
    h = Math.max(1, y1 - y0)
  const { x } = canvas2d(w, h)
  x.translate(-x0, -y0)
  fillSubs(
    x,
    subs.filter(s => s.pts.length > 1),
  )
  const d = x.getImageData(0, 0, w, h).data,
    a = new Uint8Array(w * h)
  for (let i = 0; i < a.length; i++) a[i] = aa ? d[i * 4 + 3] : d[i * 4 + 3] >= 128 ? 255 : 0
  return { x: x0, y: y0, w, h, a }
}
// ---- ready-made outlines ----
const K = 0.5522847498
export function rectPath(x: number, y: number, w: number, h: number, r: number[] = [0, 0, 0, 0]): SubPath {
  const m = Math.min(Math.abs(w), Math.abs(h)) / 2,
    [a, b, c, d] = [0, 1, 2, 3].map(i => Math.max(0, Math.min(m, r[i] ?? r[0] ?? 0))),
    pts: Knot[] = [],
    q = (px: number, py: number, ix: number, iy: number, ox: number, oy: number) => pts.push({ x: px, y: py, ix, iy, ox, oy })
  const X = x + w,
    Y = y + h
  if (a) {
    q(x, y + a, x, y + a, x, y + a - a * K)
    q(x + a, y, x + a - a * K, y, x + a, y)
  } else pts.push(pt(x, y))
  if (b) {
    q(X - b, y, X - b, y, X - b + b * K, y)
    q(X, y + b, X, y + b - b * K, X, y + b)
  } else pts.push(pt(X, y))
  if (c) {
    q(X, Y - c, X, Y - c, X, Y - c + c * K)
    q(X - c, Y, X - c + c * K, Y, X - c, Y)
  } else pts.push(pt(X, Y))
  if (d) {
    q(x + d, Y, x + d, Y, x + d - d * K, Y)
    q(x, Y - d, x, Y - d + d * K, x, Y - d)
  } else pts.push(pt(x, Y))
  return { pts, closed: true }
}
export function ellipsePath(x: number, y: number, w: number, h: number): SubPath {
  const cx = x + w / 2,
    cy = y + h / 2,
    a = w / 2,
    b = h / 2,
    k = (px: number, py: number, tx: number, ty: number): Knot => ({
      x: px,
      y: py,
      ix: px - tx,
      iy: py - ty,
      ox: px + tx,
      oy: py + ty,
      smooth: true,
    })
  return { closed: true, pts: [k(cx, y, a * K, 0), k(x + w, cy, 0, b * K), k(cx, y + h, -a * K, 0), k(x, cy, 0, -b * K)] }
}
export function polyPath(x: number, y: number, w: number, h: number, n: number, inset = 0, round = 0): SubPath {
  const cx = x + w / 2,
    cy = y + h / 2,
    v: [number, number][] = [],
    m = inset > 0 ? n * 2 : n
  for (let i = 0; i < m; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / m,
      r = inset > 0 && i % 2 ? 1 - inset / 100 : 1
    v.push([cx + ((Math.cos(a) * w) / 2) * r, cy + ((Math.sin(a) * h) / 2) * r])
  }
  if (round <= 0) return { pts: v.map(p => pt(...p)), closed: true }
  const pts: Knot[] = []
  v.forEach((p, i) => {
    const a = v[(i + m - 1) % m],
      b = v[(i + 1) % m],
      la = Math.hypot(a[0] - p[0], a[1] - p[1]),
      lb = Math.hypot(b[0] - p[0], b[1] - p[1]),
      r = Math.min(round, la / 2, lb / 2),
      s = [p[0] + ((a[0] - p[0]) * r) / la, p[1] + ((a[1] - p[1]) * r) / la],
      e = [p[0] + ((b[0] - p[0]) * r) / lb, p[1] + ((b[1] - p[1]) * r) / lb],
      c = 0.6
    pts.push(
      { x: s[0], y: s[1], ix: s[0], iy: s[1], ox: s[0] + (p[0] - s[0]) * c, oy: s[1] + (p[1] - s[1]) * c },
      { x: e[0], y: e[1], ix: e[0] + (p[0] - e[0]) * c, iy: e[1] + (p[1] - e[1]) * c, ox: e[0], oy: e[1] },
    )
  })
  return { pts, closed: true }
}
/** A straight line with a thickness, and arrowheads if wanted. */
export function linePath(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  head: { start?: boolean; end?: boolean; w?: number; l?: number } = {},
): SubPath {
  const L = Math.hypot(x1 - x0, y1 - y0) || 1,
    ux = (x1 - x0) / L,
    uy = (y1 - y0) / L,
    hw = (t * (head.w ?? 500)) / 200,
    hl = Math.min(L, (t * (head.l ?? 700)) / 100),
    P = (d: number, o: number) => pt(x0 + ux * d - uy * o, y0 + uy * d + ux * o),
    v: Knot[] = [],
    h = t / 2
  if (head.start) v.push(P(hl, h), P(hl, hw), P(0, 0), P(hl, -hw), P(hl, -h))
  else v.push(P(0, h), P(0, -h))
  if (head.end) v.push(P(L - hl, -h), P(L - hl, -hw), P(L, 0), P(L - hl, hw), P(L - hl, h))
  else v.push(P(L, -h), P(L, h))
  return { pts: v, closed: true }
}
/** The outline of a shape layer from what it was drawn as. */
export function liveSubs(l: NonNullable<ShapeData['live']>, custom?: SubPath[]): SubPath[] {
  const { x, y, w, h } = l
  return l.k === 'rect'
    ? [rectPath(x, y, w, h, l.r)]
    : l.k === 'ellipse'
      ? [ellipsePath(x, y, w, h)]
      : l.k === 'polygon'
        ? [polyPath(x, y, w, h, l.sides ?? 5, 0, l.r?.[0])]
        : l.k === 'star'
          ? [polyPath(x, y, w, h, l.sides ?? 5, l.inset ?? 50, l.r?.[0])]
          : l.k === 'custom' && custom
            ? mapSubs(custom, (a, b) => [x + a * w, y + b * h])
            : []
}
export const newPath = (name: string, subs: SubPath[]) => ({ id: uid('w'), name, subs })
