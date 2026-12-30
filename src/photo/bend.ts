import type { Doc, Layer } from './types'
import type { RT } from '../engine/gl'
import { cut, uni2, type Rect } from './gpu'
import { chosen, each, find, mapL, patch, walk } from './doc'
import { doc, edit, ps, pset, revert, say, show } from './store'
import { gpu, invalidate, redraw } from './engine'
import { bendTex, docRect, layerBox, lift, movable, setSel, sink, transformed, type Bend } from './ops'
import { boxQuad, invM, mapM, mapQuad, mulM, netOf, quadBox, quadToQuad, surfUp, type Interp, type M3, type Quad } from './transform'
import { mkSel } from './select'
import { Surface } from './surface'
import { warpMesh, bezier } from './transform'

/** Free Transform: the box with handles, and showing the result before it's final. */
export interface Xf {
  ids: string[]
  from: Quad
  quad: Quad
  net: number[] | null
  style: string
  bend: number
  hd: number
  vd: number
  piv: [number, number]
  kind: 'free' | 'scale' | 'rotate' | 'skew' | 'distort' | 'perspective' | 'warp'
  how: Interp
  lifted: { id: string; base: string } | null
  /** reshaping the selection itself */ sel: boolean
  aspect: boolean
}
export const xf: { v: Xf | null; start: Doc | null; src: Map<string, { t: RT; at: Rect; mask: boolean }> } = {
  v: null,
  start: null,
  src: new Map(),
}
export let last: { m: M3; from: Quad } | null = null
export function begin(kind: Xf['kind'] = 'free', sel = false) {
  if (ps().mode) return
  let d = doc()
  let c = chosen(d)
  let lifted: Xf['lifted'] = null,
    b: Rect | null,
    ids = c.map(l => l.id)
  if (sel) {
    if (!d.sel) return say('Select something first.')
    b = d.sel.box
  } else {
    if (!c.length) return say('Pick a layer first.')
    if (!movable()) return
    d = doc()
    c = chosen(d)
    ids = c.map(l => l.id)
    xf.start = d
    const f = lift(d)
    if (f) {
      lifted = { id: f.id, base: f.base }
      d = f.d
      ids = [f.id]
      show(d)
    }
    b = ids.map(i => find(d.layers, i)!).reduce<Rect | null>((q, l) => uni2(q, layerBox(l)), null)
    if (!b && c.every(l => l.kind === 'fill' || l.kind === 'adjust') && c[0].mask) b = docRect(d)
    if (!b) {
      xf.start = null
      return say('There’s nothing on this layer to transform.', true)
    }
  }
  xf.start ??= d
  const q = boxQuad(b!)
  xf.v = {
    ids,
    from: q,
    quad: q,
    net: kind === 'warp' ? netOf(q) : null,
    style: 'custom',
    bend: 0,
    hd: 0,
    vd: 0,
    piv: [(b![0] + b![2]) / 2, (b![1] + b![3]) / 2],
    kind,
    how: 'bicubic',
    lifted,
    sel,
    aspect: true,
  }
  if (!sel) for (const id of ids) for (const { l } of walk([find(d.layers, id)!])) load(l)
  pset({ mode: 'transform' })
}
function load(l: Layer) {
  const gp = gpu(),
    max = gp.g.maxTex
  const add = (k: string, s: Surface, x: number, y: number, mask: boolean) => {
    const b = s.box
    if (!b) return
    const r = cut(b, [b[0], b[1], b[0] + max, b[1] + max])!
    xf.src.set(k, { t: surfUp(gp, s, r), at: [r[0] + x, r[1] + y, r[2] + x, r[3] + y], mask })
  }
  if (l.pix) add(l.id, l.pix, l.x, l.y, false)
}
export const bendOf = (v: Xf): Bend =>
  v.net ? { net: v.net, from: v.from, how: v.how } : { m: quadToQuad(v.from, v.quad), from: v.from, how: v.how }
/** Change the box and show it. */
export function change(p: Partial<Xf>) {
  const v = (xf.v = { ...xf.v!, ...p })
  if (!v.sel) {
    const gp = gpu(),
      b = bendOf(v),
      d = doc()
    for (const [id, s] of xf.src) {
      const was = gp.live.get(id)
      if (was) {
        gp.g.free(was.t)
        gp.live.delete(id)
      }
      const r = bendTex(s.t, s.at, b, d)
      if (r) gp.live.set(id, { t: r.t, x: r.r[0], y: r.r[1], pm: true })
    }
    invalidate(null)
  }
  pset(s => ({ tick: s.tick + 1 }))
  redraw()
}
/** Numbers for the options bar. */
export function numbers(v: Xf) {
  const q = v.quad,
    f = v.from,
    w = Math.hypot(q[2] - q[0], q[3] - q[1]),
    h = Math.hypot(q[6] - q[0], q[7] - q[1]),
    a = Math.atan2(q[3] - q[1], q[2] - q[0]),
    c = Math.cos(a),
    s = Math.sin(a),
    sk = -Math.atan2((q[6] - q[0]) * c + (q[7] - q[1]) * s, -(q[6] - q[0]) * s + (q[7] - q[1]) * c),
    b = quadBox(q)
  return {
    x: (b[0] + b[2]) / 2,
    y: (b[1] + b[3]) / 2,
    w: (w / (f[2] - f[0])) * 100,
    h: ((h * Math.cos(sk)) / (f[7] - f[1])) * 100,
    a: (a * 180) / Math.PI,
    sk: (sk * 180) / Math.PI,
  }
}
export function setNumbers(p: Partial<ReturnType<typeof numbers>>) {
  const v = xf.v!,
    n = { ...numbers(v), ...p },
    f = v.from,
    w = f[2] - f[0],
    h = f[7] - f[1],
    a = (n.a * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    k = Math.tan((-n.sk * Math.PI) / 180),
    sx = n.w / 100,
    sy = n.h / 100,
    m: M3 = mulM([c, -s, n.x, s, c, n.y, 0, 0, 1], mulM([1, k, 0, 0, 1, 0, 0, 0, 1], [sx, 0, 0, 0, sy, 0, 0, 0, 1]))
  change({ quad: mapQuad(m, [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2]), piv: [n.x, n.y] })
}
/** Turn, flip or stretch what's in the box. */
export const applyM = (m: M3) => {
  const v = xf.v!
  change(
    v.net
      ? { net: mapNet(v.net, m), quad: mapQuad(m, v.quad), piv: mapM(m, ...v.piv) }
      : { quad: mapQuad(m, v.quad), piv: mapM(m, ...v.piv) },
  )
}
const mapNet = (n: number[], m: M3) => mapQuad(m, n)
export const about = (x: number, y: number, a: number, b: number, c: number, d: number): M3 => [
  a,
  b,
  x - a * x - b * y,
  c,
  d,
  y - c * x - d * y,
  0,
  0,
  1,
]
export function quick(k: 'cw' | 'ccw' | '180' | 'h' | 'v') {
  const [x, y] = xf.v!.piv
  applyM(
    k === 'cw'
      ? about(x, y, 0, -1, 1, 0)
      : k === 'ccw'
        ? about(x, y, 0, 1, -1, 0)
        : k === '180'
          ? about(x, y, -1, 0, 0, -1)
          : k === 'h'
            ? about(x, y, -1, 0, 0, 1)
            : about(x, y, 1, 0, 0, -1),
  )
}
export const toWarp = (on: boolean) => {
  const v = xf.v!
  change(on ? { kind: 'warp', net: v.net ?? netOf(v.quad), style: 'custom' } : { kind: 'free', net: null })
}
/** A ready-made bend, as a net of 16 points. */
export function warpStyle(style: string, bend = 50, hd = 0, vd = 0) {
  const v = xf.v!,
    b = quadBox(v.quad),
    pos = warpMesh(style, bend, hd, vd, b, 3),
    n = style === 'none' || style === 'custom' ? netOf(v.quad) : fitNet(pos)
  change({ kind: 'warp', style, bend, hd, vd, net: n })
}
/** Handles that make the surface pass through 4x4 points. */
function fitNet(p: number[]): number[] {
  const M = [
      [1, 0, 0, 0],
      [-5 / 6, 3, -1.5, 1 / 3],
      [1 / 3, -1.5, 3, -5 / 6],
      [0, 0, 0, 1],
    ],
    o = new Array(32).fill(0)
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++)
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++) for (let k = 0; k < 2; k++) o[(j * 4 + i) * 2 + k] += M[j][a] * M[i][b] * p[(a * 4 + b) * 2 + k]
  return o
}
const free = () => {
  const gp = gpu()
  for (const s of xf.src.values()) gp.g.free(s.t)
  xf.src.clear()
  gp.dropLive()
}
export function cancel() {
  const v = xf.v
  if (!v) return
  free()
  xf.v = null
  xf.start = null
  pset({ mode: null })
  revert()
}
export function commit() {
  const v = xf.v
  if (!v) return
  const b = bendOf(v),
    start = xf.start!,
    lifted = v.lifted,
    same = !v.net && v.quad.every((q, i) => Math.abs(q - v.from[i]) < 1e-6)
  free()
  xf.v = null
  xf.start = null
  pset({ mode: null })
  if (same) return revert()
  if (v.sel) {
    const d = doc()
    const px = new Uint8Array(d.w * d.h * 4)
    for (let i = 0; i < d.w * d.h; i++) {
      px[i * 4] = 255
      px[i * 4 + 3] = d.sel!.a[i]
    }
    const t = transformed(
        { id: 's', name: '', kind: 'pixel', vis: true, op: 100, fill: 100, blend: 'normal', x: 0, y: 0, pix: Surface.from(px, d.w, d.h) },
        b,
        d,
      ),
      r = t.pix!.read(-t.x, -t.y, d.w, d.h),
      a = new Uint8Array(d.w * d.h)
    for (let i = 0; i < a.length; i++) a[i] = r[i * 4 + 3]
    return setSel('Transform Selection', mkSel(d.w, d.h, a))
  }
  if (b.m) last = { m: b.m, from: v.from }
  let d = lifted ? lift(start)!.d : start
  if (lifted) {
    const f = d.layers.length && [...walk(d.layers)].find(w => w.l.name === '~')!.l,
      n = transformed(f as Layer, b, d)
    d = patch(d, n.id, () => n)
    d = sink(d, n.id, lifted.base)
    const s = start.sel!
    const t = transformed({ ...(f as Layer), pix: Surface.from(selPx(s.a), s.w, s.h), x: 0, y: 0, id: 's' }, b, start),
      r = t.pix!.read(-t.x, -t.y, s.w, s.h),
      a = new Uint8Array(s.w * s.h)
    for (let i = 0; i < a.length; i++) a[i] = r[i * 4 + 3]
    d = { ...d, sel: mkSel(s.w, s.h, a), act: start.act }
  } else d = patch(d, v.ids, l => transformed(l, b, d))
  edit(v.net ? 'Warp' : 'Free Transform', () => d)
}
const selPx = (a: Uint8Array) => {
  const p = new Uint8Array(a.length * 4)
  for (let i = 0; i < a.length; i++) {
    p[i * 4] = 255
    p[i * 4 + 3] = a[i]
  }
  return p
}
/** Do the last transform again. */
export const repeat = (copy = false) => {
  const t = last
  if (!t) return say('Nothing to repeat yet.')
  edit('Transform Again', d => {
    const ids = chosen(d).map(l => l.id)
    if (!copy) return patch(d, ids, l => transformed(l, { m: t.m, from: t.from }, d))
    const act: string[] = []
    const layers = mapL(d.layers, ids, l => {
      const n = transformed(
        each(l, q => ({ ...q, id: q.id + 'c' + Math.random().toString(36).slice(2, 6) })),
        { m: t.m, from: t.from },
        d,
      )
      act.push(n.id)
      return [{ ...n, name: l.name.replace(/( copy)?$/, ' copy') }, l]
    })
    return { ...d, layers, act }
  })
}
/** Pull on the net: a handle, or anywhere on the surface. */
export function pull(net: number[], i: number, dx: number, dy: number): number[] {
  const n = [...net],
    mv = (k: number) => {
      n[k * 2] += dx
      n[k * 2 + 1] += dy
    }
  mv(i)
  const c: Record<number, number[]> = { 0: [1, 4, 5], 3: [2, 7, 6], 12: [8, 13, 9], 15: [14, 11, 10] }
  c[i]?.forEach(mv)
  return n
}
export function pullAt(net: number[], u: number, v: number, dx: number, dy: number): number[] {
  const B = (t: number) => {
      const s = 1 - t
      return [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
    },
    a = B(u),
    b = B(v),
    n = [...net]
  let sum = 0
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) sum += (a[i] * b[j]) ** 2
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const w = (a[i] * b[j]) / (sum || 1)
      n[(j * 4 + i) * 2] += dx * w
      n[(j * 4 + i) * 2 + 1] += dy * w
    }
  return n
}
/** Which spot of the net is under a point. */
export function under(net: number[], x: number, y: number): [number, number] | null {
  let best: [number, number] | null = null,
    bd = 1e9
  for (let j = 0; j <= 20; j++)
    for (let i = 0; i <= 20; i++) {
      const p = bezier(net, i / 20, j / 20),
        d = Math.hypot(p[0] - x, p[1] - y)
      if (d < bd) {
        bd = d
        best = [i / 20, j / 20]
      }
    }
  const b = quadBox(net)
  return x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3] ? best : null
}
export { invM }
