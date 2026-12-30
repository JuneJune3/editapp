import type { Doc, Knot, Layer, PathItem, RGB, SubPath } from './types'
import type { Rect } from './gpu'
import { chosen, each, find, mkLayer, nextName, patch, put, walk } from './doc'
import {
  act,
  brushOf,
  doc,
  edit,
  fail,
  open,
  opt,
  pick,
  ps,
  pset,
  quiet,
  revert,
  say,
  setBrush,
  setOpt,
  setView,
  show,
  type ToolId,
} from './store'
import { actual, flat, redraw, seen, toDoc, toScreen, turnTo, zoomAt, zoomStep } from './engine'
import * as O from './ops'
import { drawn, moveSel, type Combine } from './select'
import { lastPoint, paintStart, PAINTERS, type Paint } from './paintops'
import * as B from './bend'
import { boxQuad, invM, mapM, quadBox, quadToQuad, type M3, type Quad } from './transform'
import {
  ellipsePath,
  flat as flatPath,
  linePath,
  liveSubs,
  moveSubs,
  nearest,
  newPath,
  polyPath,
  pt,
  rectPath,
  splitAt,
  subsBox,
} from './path'
import { redo } from './smart'
import { caret, hit, layout, mat, mkText, TS0 } from './text'
import { CUSTOM_SHAPES } from './presets/shapes'
import { run as algo } from './algo/client'
import { liquifyDown } from './liquify'
import { typing } from './typing'
import { refineDown } from './refine'

export interface Ptr {
  x: number
  y: number
  sx: number
  sy: number
  p: number
  tilt: number
  shift: boolean
  alt: boolean
  ctrl: boolean
  touch: boolean
  button: number
}
export interface Drag {
  move(e: Ptr): void
  up(e: Ptr, moved: boolean): void
  cancel?(): void
}
/** What tools draw over the picture while they're being used. */
export const ov: {
  sel: { k: string; p: number[] } | null
  lasso: [number, number][] | null
  lassoOpen: boolean
  hover: Ptr | null
  line: number[] | null
  snap: { v: number[]; h: number[] }
  crop: { r: Rect; a: number } | null
  quad: Quad | null
  brush: { x: number; y: number } | null
  pen: { x: number; y: number } | null
  shape: SubPath[] | null
  tip: string
  zoom: number[] | null
  picking: { x: number; y: number; c: RGB } | null
} = {
  sel: null,
  lasso: null,
  lassoOpen: false,
  hover: null,
  line: null,
  snap: { v: [], h: [] },
  crop: null,
  quad: null,
  brush: null,
  pen: null,
  shape: null,
  tip: '',
  zoom: null,
  picking: null,
}
const Z = () => open()?.view?.z ?? 1
/** Which tool a key turns into another one while it's held. */
export const held: { t: ToolId | null } = { t: null }
export const toolNow = (): ToolId => held.t ?? ps().tool
export function setTool(t: ToolId) {
  const s = ps()
  if (s.mode === 'crop' || s.mode === 'pcrop') cropEnd(false)
  if (s.mode === 'type') typing.done()
  finishPoly(false)
  pset({ tool: t, pathPts: [], pathSub: -1 })
  const g = GROUPS.find(g => g.includes(t))
  if (g) pset(s => ({ face: { ...s.face, [g[0]]: t } }))
  if (t === 'crop') cropStart()
  ov.quad = null
  ov.pen = null
  redraw()
}
export const GROUPS: ToolId[][] = [
  ['move'],
  ['marquee', 'ellipse', 'row', 'column'],
  ['lasso', 'polylasso', 'maglasso'],
  ['object', 'quick', 'wand'],
  ['crop', 'pcrop'],
  ['eyedrop', 'sampler', 'ruler'],
  ['spot', 'heal', 'patch', 'camove', 'redeye'],
  ['brush', 'pencil', 'recolor', 'mixer'],
  ['clone', 'patstamp'],
  ['histbrush'],
  ['eraser', 'bgeraser', 'mageraser'],
  ['gradient', 'bucket'],
  ['blur', 'sharpen', 'smudge'],
  ['dodge', 'burn', 'sponge'],
  ['pen', 'freepen', 'addpt', 'delpt', 'convert'],
  ['type', 'vtype'],
  ['pathsel', 'direct'],
  ['rect', 'oval', 'polygon', 'star', 'line', 'custom'],
  ['hand', 'rotate'],
  ['zoom'],
]
export const how = (e: Ptr, t = 'sel'): Combine =>
  e.shift && e.alt ? 'int' : e.shift ? 'add' : e.alt ? 'sub' : (opt(t, 'mode', 'new') as Combine)
// ---- snapping ----
function lines(d: Doc, skip: string[]) {
  const v = [0, d.w / 2, d.w, ...d.guides.v],
    h = [0, d.h / 2, d.h, ...d.guides.h]
  for (const { l, up } of walk(d.layers)) {
    if (skip.includes(l.id) || up.some(u => skip.includes(u.id)) || !l.vis || l.kids) continue
    const b = O.layerBox(l)
    if (b) {
      v.push(b[0], (b[0] + b[2]) / 2, b[2])
      h.push(b[1], (b[1] + b[3]) / 2, b[3])
    }
    if (v.length > 240) break
  }
  return { v, h }
}
/** Nudge a box so its edges or middle land on something. */
function snapBox(b: Rect, dx: number, dy: number, L: { v: number[]; h: number[] }): [number, number] {
  ov.snap = { v: [], h: [] }
  if (!ps().show.snap) return [dx, dy]
  const t = 7 / Z(),
    f = (a: number[], ps_: number[], d: number, o: number[]) => {
      let best = t,
        r = d
      for (const p of a)
        for (const q of ps_) {
          const k = q - (p + d)
          if (Math.abs(k) < Math.abs(best)) {
            best = k
            r = d + k
            o.length = 0
            o.push(q)
          }
        }
      return r
    }
  return [f([b[0], (b[0] + b[2]) / 2, b[2]], L.v, dx, ov.snap.v), f([b[1], (b[1] + b[3]) / 2, b[3]], L.h, dy, ov.snap.h)]
}
const snapPt = (x: number, y: number): [number, number] => {
  const d = doc()
  if (!ps().show.snap) return [x, y]
  const t = 6 / Z(),
    f = (v: number, a: number[]) => a.find(q => Math.abs(q - v) < t) ?? v
  return [f(x, [0, d.w, ...d.guides.v]), f(y, [0, d.h, ...d.guides.h])]
}
// ---- move ----
/** The topmost visible thing under a point. */
export function layerAt(x: number, y: number, whole = false): Layer | null {
  const d = doc()
  for (const { l, up } of walk(d.layers)) {
    if (l.kids || !l.vis || up.some(u => !u.vis) || l.op < 5) continue
    const b = O.layerBox(l)
    if (!b || x < b[0] || y < b[1] || x >= b[2] || y >= b[3]) continue
    const p = l.pix!.read(Math.floor(x) - l.x, Math.floor(y) - l.y, 1, 1),
      m = l.mask?.on ? l.mask.s.read(Math.floor(x) - l.mask.x, Math.floor(y) - l.mask.y, 1, 1)[0] : 255
    if ((p[3] > 20 || l.kind === 'text') && m > 20) return whole && up.length ? up[0] : l
  }
  return null
}
function moveDown(e: Ptr): Drag | void {
  let d = doc()
  const auto = opt('move', 'auto', e.touch),
    grp = opt('move', 'group', false)
  if ((auto !== e.ctrl || e.touch) && !d.sel) {
    const l = layerAt(e.x, e.y, grp)
    if (l && auto !== e.ctrl && !d.act.includes(l.id)) {
      pick(e.shift ? [...d.act, l.id] : [l.id])
      d = doc()
    }
  }
  if (!chosen(d).length || !O.movable()) return
  d = doc()
  const c = chosen(d)
  let base = d,
    lifted: ReturnType<typeof O.lift> = null,
    ids = c.map(l => l.id),
    copy = e.alt
  const maskOnly = d.on === 'mask' && c.length === 1 && c[0].mask && !c[0].mask.linked
  if (d.sel && !maskOnly) {
    lifted = O.lift(d)
    if (lifted) {
      base = copy ? { ...lifted.d, layers: lifted.d.layers.length ? putBack(lifted.d, lifted.base, c[0]) : [] } : lifted.d
      ids = [lifted.id]
    }
  }
  const boxes = ids
      .map(i => O.layerBox(find(base.layers, i)!))
      .reduce<Rect | null>(
        (a, b) => (!a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]),
        null,
      ),
    L = lines(
      d,
      c.map(l => l.id),
    )
  let mx = 0,
    my = 0
  if (copy && !lifted) {
    const add: string[] = []
    const layers = O_dup(base, ids, add)
    base = { ...base, layers, act: add }
    ids = add
  }
  const at = (dx: number, dy: number) => {
    const n = patch(base, ids, l =>
      maskOnly ? { ...l, mask: { ...l.mask!, x: l.mask!.x + dx, y: l.mask!.y + dy } } : each(l, q => O.shiftLayer(q, dx, dy)),
    )
    return lifted && d.sel ? { ...n, sel: moveSel(d.sel, dx, dy) } : n
  }
  return {
    move(q) {
      let dx = q.x - e.x,
        dy = q.y - e.y
      if (q.shift) {
        if (Math.abs(dx) > Math.abs(dy) * 2) dy = 0
        else if (Math.abs(dy) > Math.abs(dx) * 2) dx = 0
        else dy = Math.sign(dy) * Math.abs(dx)
      }
      if (boxes && !q.ctrl) [dx, dy] = snapBox(boxes, dx, dy, L)
      mx = Math.round(dx)
      my = Math.round(dy)
      show(at(mx, my))
      ov.tip = `${mx}, ${my} px`
    },
    up(_q, moved) {
      ov.snap = { v: [], h: [] }
      ov.tip = ''
      if (!moved || (!mx && !my)) return revert()
      const n = at(mx, my)
      revert()
      edit(copy ? 'Move Copy' : 'Move', () => (lifted ? { ...O.sink(n, lifted.id, lifted.base), act: d.act } : n))
    },
    cancel() {
      ov.snap = { v: [], h: [] }
      revert()
    },
  }
}
const putBack = (d: Doc, id: string, l: Layer) => patch(d, id, q => ({ ...q, pix: l.pix })).layers
const O_dup = (d: Doc, ids: string[], add: string[]) =>
  patch(d, ids, l => {
    const n = each({ ...l, name: l.name + ' copy' }, q => ({ ...q, id: q.id + 'c' + Math.random().toString(36).slice(2, 7) }))
    add.push(n.id)
    return [n, l]
  }).layers
// ---- selections ----
const inSel = (x: number, y: number) => {
  const s = doc().sel
  x = Math.floor(x)
  y = Math.floor(y)
  return !!s && x >= 0 && y >= 0 && x < s.w && y < s.h && s.a[y * s.w + x] > 127
}
function dragSel(e: Ptr): Drag {
  const d = doc(),
    s = d.sel!
  let q = s
  return {
    move(p) {
      q = moveSel(s, Math.round(p.x - e.x), Math.round(p.y - e.y)) ?? s
      show({ ...d, sel: q }, [0, 0, 0, 0])
    },
    up(_p, m) {
      revert([0, 0, 0, 0])
      if (m) O.setSel('Move Selection', q)
      else O.deselect()
    },
    cancel() {
      revert([0, 0, 0, 0])
    },
  }
}
export async function softly(a: Uint8Array): Promise<Uint8Array> {
  const f = opt('sel', 'feather', 0),
    d = doc()
  return f > 0 ? algo<Uint8Array>('feather', a, d.w, d.h, f) : a
}
const take = (label: string, a: Uint8Array, h: Combine) => {
  void softly(a)
    .then(a => O.pickSel(label, a, h))
    .catch(fail)
}
/** The box between two points: Shift makes it even, Alt grows it from the middle. */
function spanBox(e: Ptr, q: Ptr, o: { even?: boolean; mid?: boolean; ratio?: number } = {}): Rect {
  let w = q.x - e.x,
    h = q.y - e.y
  const k = o.ratio ?? (o.even ? 1 : 0)
  if (k) {
    const m = Math.max(Math.abs(w), Math.abs(h) * k)
    w = m * (Math.sign(w) || 1)
    h = (m / k) * (Math.sign(h) || 1)
  }
  const x0 = o.mid ? e.x - w : e.x,
    y0 = o.mid ? e.y - h : e.y,
    x1 = e.x + w,
    y1 = e.y + h
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
}
function marqueeDown(e: Ptr, t: ToolId): Drag {
  const h = how(e),
    d = doc()
  if (t === 'row' || t === 'column') {
    const a = new Uint8Array(d.w * d.h),
      x = Math.floor(e.x),
      y = Math.floor(e.y)
    if (t === 'row') {
      if (y >= 0 && y < d.h) a.fill(255, y * d.w, y * d.w + d.w)
    } else if (x >= 0 && x < d.w) for (let i = 0; i < d.h; i++) a[i * d.w + x] = 255
    O.pickSel(t === 'row' ? 'Single Row Marquee' : 'Single Column Marquee', a, h)
    return { move() {}, up() {} }
  }
  if (h === 'new' && inSel(e.x, e.y)) return dragSel(e)
  const st = opt('sel', 'style', 'normal'),
    rw = opt('sel', 'rw', 1),
    rh = opt('sel', 'rh', 1),
    k0 = { ...e }
  let r: Rect = [e.x, e.y, e.x, e.y],
    sh = e.shift,
    al = e.alt
  ;[k0.x, k0.y] = snapPt(e.x, e.y)
  const calc = (q: Ptr) => {
    if (!q.shift) sh = false
    if (!q.alt) al = false
    const n = { ...q }
    ;[n.x, n.y] = snapPt(q.x, q.y)
    r =
      st === 'size'
        ? [n.x, n.y, n.x + rw, n.y + rh]
        : spanBox(k0, n, { even: q.shift && !sh, mid: q.alt && !al, ratio: st === 'ratio' ? rw / rh : undefined })
    if (t === 'marquee') r = r.map(Math.round) as Rect
    ov.sel = { k: t, p: r }
    ov.tip = `${Math.round(r[2] - r[0])} × ${Math.round(r[3] - r[1])} px`
    redraw()
  }
  if (st === 'size') calc(e)
  return {
    move: calc,
    up(_q, m) {
      ov.sel = null
      ov.tip = ''
      if (!m && st !== 'size') {
        if (h === 'new') O.deselect()
        return redraw()
      }
      if (r[2] - r[0] < 0.5 || r[3] - r[1] < 0.5) return
      take(
        t === 'marquee' ? 'Rectangular Marquee' : 'Elliptical Marquee',
        drawn(
          d.w,
          d.h,
          x => {
            if (t === 'marquee') x.fillRect(r[0], r[1], r[2] - r[0], r[3] - r[1])
            else {
              x.beginPath()
              x.ellipse((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, 0, 0, 7)
              x.fill()
            }
          },
          opt('sel', 'aa', true),
        ),
        h,
      )
    },
    cancel() {
      ov.sel = null
      ov.tip = ''
      redraw()
    },
  }
}
const lassoSel = (p: [number, number][], h: Combine, label: string) => {
  const d = doc()
  if (p.length < 3) {
    if (h === 'new') O.deselect()
    return
  }
  take(
    label,
    drawn(
      d.w,
      d.h,
      x => {
        x.beginPath()
        p.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q)))
        x.closePath()
        x.fill()
      },
      opt('sel', 'aa', true),
    ),
    h,
  )
}
function lassoDown(e: Ptr): Drag {
  const h = how(e)
  if (h === 'new' && inSel(e.x, e.y)) return dragSel(e)
  ov.lasso = [[e.x, e.y]]
  ov.lassoOpen = false
  return {
    move(q) {
      ov.lasso!.push([q.x, q.y])
      redraw()
    },
    up() {
      const p = ov.lasso!
      ov.lasso = null
      lassoSel(p, h, 'Lasso')
      redraw()
    },
    cancel() {
      ov.lasso = null
      redraw()
    },
  }
}
/** Corner by corner. The magnetic one follows edges in between. */
let poly: { h: Combine; fixed: [number, number][]; t: ToolId; wire: number } | null = null,
  wireId: Promise<number> | null = null,
  wireBusy = false
async function wireTo(x: number, y: number) {
  if (!poly || wireBusy || !wireId) return
  wireBusy = true
  try {
    const l = poly.fixed[poly.fixed.length - 1],
      w = await wireId,
      p = await algo<[number, number][]>('magneticPath', w, Math.round(l[0]), Math.round(l[1]), Math.round(x), Math.round(y))
    if (poly) {
      ov.lasso = [...poly.fixed, ...p]
      redraw()
    }
  } catch {
    ov.lasso = poly ? [...poly.fixed, [x, y]] : null
  } finally {
    wireBusy = false
  }
}
function polyDown(e: Ptr, t: ToolId): Drag {
  const p: [number, number] = [e.x, e.y]
  if (!poly) {
    poly = { h: how(e), fixed: [p], t, wire: 0 }
    if (t === 'maglasso') {
      const d = doc()
      const id = (wireId = algo<number>('magneticStart', seen(), d.w, d.h))
      id.catch(fail)
    }
  } else {
    const f = poly.fixed[0]
    if (poly.fixed.length > 2 && Math.hypot(...sub(toScreen(e.x, e.y), toScreen(...f))) < (e.touch ? 22 : 9)) {
      finishPoly(true)
      return { move() {}, up() {} }
    }
    if (t === 'maglasso' && ov.lasso) poly.fixed = [...ov.lasso, p]
    else poly.fixed.push(p)
  }
  ov.lasso = [...poly.fixed]
  ov.lassoOpen = true
  redraw()
  return {
    move(q) {
      polyHover(q)
    },
    up(q, m) {
      if (m && poly && t === 'polylasso') {
        poly.fixed.push([q.x, q.y])
        ov.lasso = [...poly.fixed]
      }
      redraw()
    },
  }
}
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1]] as [number, number]
function polyHover(q: Ptr) {
  if (!poly) return
  if (poly.t === 'maglasso') {
    void wireTo(q.x, q.y)
    const l = poly.fixed[poly.fixed.length - 1]
    if (ov.lasso && ov.lasso.length - poly.fixed.length > 60 / Math.max(0.3, Z()) && Math.hypot(q.x - l[0], q.y - l[1]) * Z() > 70) {
      const n = ov.lasso.length
      poly.fixed = ov.lasso.slice(0, Math.floor(poly.fixed.length + (n - poly.fixed.length) * 0.6))
    }
  } else {
    ov.lasso = [...poly.fixed, [q.x, q.y]]
    redraw()
  }
}
export function finishPoly(ok: boolean) {
  if (!poly) return false
  const p = poly
  poly = null
  const l = p.t === 'maglasso' && ov.lasso ? ov.lasso : p.fixed
  ov.lasso = null
  ov.lassoOpen = false
  if (ok) lassoSel(l, p.h, p.t === 'maglasso' ? 'Magnetic Lasso' : 'Polygonal Lasso')
  redraw()
  return true
}
export const polyBack = () => {
  if (!poly) return false
  if (poly.fixed.length > 1) {
    poly.fixed.pop()
    ov.lasso = [...poly.fixed]
  } else finishPoly(false)
  redraw()
  return true
}
export const polyOn = () => !!poly
const srcPx = (t: string) => {
  const d = doc(),
    l = act()
  return opt(t, 'all', false) || !l?.pix || l.kids
    ? seen()
    : flat({ ...d, layers: [{ ...l, op: 100, fill: 100, blend: 'normal', fx: undefined, mask: undefined, clip: false, vis: true }] })
}
async function wandAt(e: Ptr, t = 'wand'): Promise<Uint8Array> {
  const d = doc()
  return algo<Uint8Array>('wand', srcPx(t), d.w, d.h, Math.floor(e.x), Math.floor(e.y), {
    tolerance: opt(t, 'tol', 32),
    contiguous: opt(t, 'contig', true),
    antialias: opt(t, 'aa', true),
    sample: +opt(t, 'sample', '1'),
  })
}
function wandDown(e: Ptr): Drag {
  const h = how(e),
    d = doc()
  if (e.x >= 0 && e.y >= 0 && e.x < d.w && e.y < d.h)
    void wandAt(e)
      .then(a => O.pickSel('Magic Wand', a, h))
      .catch(fail)
  return { move() {}, up() {} }
}
function quickDown(e: Ptr): Drag {
  const d = doc(),
    sub_ = e.alt || opt('sel', 'mode', 'new') === 'sub',
    start = sub_ || e.shift || opt('sel', 'mode', 'new') === 'add' || (opt('quick', 'keep', true) && !!d.sel) ? d.sel : null,
    r = Math.max(1, (brushOf('quick')?.size ?? 40) / 2)
  let pts: [number, number][] = [[e.x, e.y]],
    busy = false,
    stop = false,
    over = false,
    last: Uint8Array | null = null
  ov.brush = null
  const id = algo<number>('quickStart', srcPx('quick'), d.w, d.h, start?.a ?? null)
  const go = async () => {
    if (busy || stop) return
    busy = true
    try {
      const p = pts
      pts = [p[p.length - 1]]
      const a = await algo<Uint8Array>(sub_ ? 'quickSub' : 'quickAdd', await id, p, r)
      if (stop) return
      last = a
      const s = O_combine(start, a, d, sub_)
      show({ ...doc(), sel: s }, [0, 0, 0, 0])
    } catch (x) {
      fail(x)
    } finally {
      busy = false
      if (over) end()
      else if (pts.length > 1) void go()
    }
  }
  const end = () => {
    if (stop) return
    stop = true
    revert([0, 0, 0, 0])
    if (last) O.setSel('Quick Selection', O_combine(start, last, d, sub_))
    void id.then(i => algo('quickEnd', i)).catch(() => {})
  }
  void go()
  return {
    move(q) {
      pts.push([q.x, q.y])
      void go()
    },
    up() {
      over = true
      if (!busy) {
        if (pts.length > 1) void go()
        else end()
      }
    },
    cancel() {
      stop = true
      revert([0, 0, 0, 0])
    },
  }
}
import { mkSel, combine } from './select'
const O_combine = (start: Doc['sel'], a: Uint8Array, d: Doc, sb: boolean) =>
  sb ? combine(start, a, d.w, d.h, 'sub') : start ? combine(start, a, d.w, d.h, 'add') : mkSel(d.w, d.h, a)
/** Draw a box around a thing and it finds the thing itself. */
function objectDown(e: Ptr): Drag {
  const h = how(e),
    d = doc()
  let r: Rect = [e.x, e.y, e.x, e.y]
  return {
    move(q) {
      r = spanBox(e, q)
      ov.sel = { k: 'marquee', p: r }
      redraw()
    },
    up(_q, m) {
      ov.sel = null
      redraw()
      void subject(m ? (r.map(Math.round) as Rect) : null)
        .then(a => a && O.pickSel('Object Selection', a, h))
        .catch(fail)
      void d
    },
    cancel() {
      ov.sel = null
      redraw()
    },
  }
}
export async function subject(r: Rect | null): Promise<Uint8Array | null> {
  const d = doc()
  pset({ busy: 'Finding the subject' })
  try {
    const { maskOf } = await import('../ai/cutout'),
      b = r ? [Math.max(0, r[0]), Math.max(0, r[1]), Math.min(d.w, r[2]), Math.min(d.h, r[3])] : [0, 0, d.w, d.h],
      w = b[2] - b[0],
      h = b[3] - b[1]
    if (w < 4 || h < 4) return null
    const px = seen(b as Rect),
      c = new OffscreenCanvas(w, h),
      x = c.getContext('2d')!
    x.putImageData(new ImageData(px, w, h), 0, 0)
    const m = await maskOf(c),
      k = new OffscreenCanvas(w, h),
      y = k.getContext('2d')!
    y.imageSmoothingQuality = 'high'
    y.drawImage(m, 0, 0, w, h)
    const g = y.getImageData(0, 0, w, h).data,
      s = new Uint8Array(w * h)
    for (let i = 0; i < s.length; i++) s[i] = g[i * 4]
    // the finder works on a small copy, so line the edge up with the picture at full size
    const f = await algo<Uint8Array>('refineEdge', px, w, h, s, {
        radius: Math.max(3, Math.round(Math.max(w, h) / 130)),
        smart: true,
        smooth: 0,
        feather: 0,
        contrast: 12,
        shift: 0,
      }),
      a = new Uint8Array(d.w * d.h)
    for (let j = 0; j < h; j++) a.set(f.subarray(j * w, j * w + w), (j + b[1]) * d.w + b[0])
    return a
  } finally {
    pset({ busy: null })
  }
}
export const selectSubject = () =>
  void subject(null)
    .then(a => a && O.pickSel('Select Subject', a, 'new'))
    .catch(fail)
export const removeBackground = () => {
  const l = act()
  if (!l) return
  void subject(null)
    .then(a => {
      if (!a) return
      edit(
        'Remove Background',
        d => {
          const n = patch(d, l.id, q => ({ ...q, lock: undefined, name: q.name === 'Background' ? 'Layer 0' : q.name }))
          return n
        },
        {},
      )
      const d = doc()
      pset({})
      O.setSel('Select Subject', mkSel(d.w, d.h, a))
      O.maskOp('add')
    })
    .catch(fail)
}
// ---- crop ----
export function cropStart() {
  const d = doc()
  ov.crop = { r: d.sel ? [...d.sel.box] : [0, 0, d.w, d.h], a: 0 }
  pset({ mode: 'crop' })
  fitRatio()
  redraw()
}
export const cropRatio = (): number => {
  const v = opt('crop', 'ratio', 'free'),
    d = doc()
  if (v === 'free') return 0
  if (v === 'orig') return d.w / d.h
  const [a, b] = v === 'custom' || v === 'size' ? [opt('crop', 'w', 1), opt('crop', 'h', 1)] : v.split(':').map(Number)
  return a / b || 0
}
export function fitRatio() {
  const c = ov.crop,
    k = cropRatio()
  if (!c || !k) return redraw()
  let w = c.r[2] - c.r[0],
    h = c.r[3] - c.r[1]
  const x = (c.r[0] + c.r[2]) / 2,
    y = (c.r[1] + c.r[3]) / 2
  if (w / h > k) w = h * k
  else h = w / k
  c.r = [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
  redraw()
}
export function cropEnd(ok: boolean) {
  const c = ov.crop,
    q = ov.quad
  ov.crop = null
  ov.quad = null
  const m = ps().mode
  pset({ mode: null })
  if (ok && m === 'pcrop' && q) O.perspCrop(q)
  else if (ok && c) {
    const s = opt('crop', 'ratio', 'free') === 'size'
    const d = doc()
    if (!c.a && c.r[0] === 0 && c.r[1] === 0 && c.r[2] === d.w && c.r[3] === d.h && !s) {
      if (ps().tool === 'crop') cropStart()
      return redraw()
    }
    O.cropTo(c.r.map(Math.round) as Rect, {
      del: opt('crop', 'del', true),
      angle: -c.a,
      ...(s ? { w: opt('crop', 'w', 1080), h: opt('crop', 'h', 1080) } : {}),
    })
  }
  if (ok && ps().tool === 'crop') cropStart()
  redraw()
}
const HANDLES: [number, number][] = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [0, 0.5],
]
export const cropPts = (r: Rect) => HANDLES.map(h => [r[0] + (r[2] - r[0]) * h[0], r[1] + (r[3] - r[1]) * h[1]])
function cropDown(e: Ptr): Drag {
  if (!ov.crop) cropStart()
  const c = ov.crop!,
    r0 = [...c.r] as Rect,
    a0 = c.a,
    near = e.touch ? 26 : 10,
    i = cropPts(r0).findIndex(p => Math.hypot(...sub(toScreen(p[0], p[1]), [e.sx, e.sy])) < near),
    inside = e.x > r0[0] && e.x < r0[2] && e.y > r0[1] && e.y < r0[3],
    k = cropRatio(),
    full = (() => {
      const d = doc()
      return r0[0] <= 0 && r0[1] <= 0 && r0[2] >= d.w && r0[3] >= d.h && !a0
    })()
  if (i < 0 && (!inside || (full && !e.touch))) {
    const cx = (r0[0] + r0[2]) / 2,
      cy = (r0[1] + r0[3]) / 2
    if (!inside) {
      const t0 = Math.atan2(e.y - cy, e.x - cx)
      return {
        move(q) {
          let a = a0 + Math.atan2(q.y - cy, q.x - cx) - t0
          if (q.shift) a = (Math.round(a / (Math.PI / 12)) * Math.PI) / 12
          c.a = a
          ov.tip = ((a * 180) / Math.PI).toFixed(1) + '°'
          redraw()
        },
        up() {
          ov.tip = ''
        },
      }
    }
    return {
      move(q) {
        c.r = spanBox(e, q, { ratio: k || (q.shift ? 1 : undefined) })
        redraw()
      },
      up(_q, m) {
        if (!m) c.r = r0
        redraw()
      },
    }
  }
  return {
    move(q) {
      const dx = q.x - e.x,
        dy = q.y - e.y
      if (i < 0) c.r = [r0[0] + dx, r0[1] + dy, r0[2] + dx, r0[3] + dy]
      else {
        const [hx, hy] = HANDLES[i],
          r = [...r0] as Rect
        const [x, y] = snapPt(q.x, q.y)
        if (hx === 0) r[0] = Math.min(x, r[2] - 1)
        if (hx === 1) r[2] = Math.max(x, r[0] + 1)
        if (hy === 0) r[1] = Math.min(y, r[3] - 1)
        if (hy === 1) r[3] = Math.max(y, r[1] + 1)
        const K = k || (q.shift ? (r0[2] - r0[0]) / (r0[3] - r0[1]) : 0)
        if (K) {
          let w = r[2] - r[0],
            h = r[3] - r[1]
          if (hx === 0.5) w = h * K
          else if (hy === 0.5) h = w / K
          else if (w / h > K) h = w / K
          else w = h * K
          if (hx === 0) r[0] = r[2] - w
          else if (hx === 1) r[2] = r[0] + w
          else {
            const m = (r0[0] + r0[2]) / 2
            r[0] = m - w / 2
            r[2] = m + w / 2
          }
          if (hy === 0) r[1] = r[3] - h
          else if (hy === 1) r[3] = r[1] + h
          else {
            const m = (r0[1] + r0[3]) / 2
            r[1] = m - h / 2
            r[3] = m + h / 2
          }
        }
        if (q.alt) {
          const ex = hx === 0.5 ? 0 : hx ? r[2] - r0[2] : r0[0] - r[0],
            ey = hy === 0.5 ? 0 : hy ? r[3] - r0[3] : r0[1] - r[1]
          r[0] = r0[0] - ex
          r[2] = r0[2] + ex
          r[1] = r0[1] - ey
          r[3] = r0[3] + ey
        }
        c.r = r
      }
      ov.tip = `${Math.round(c.r[2] - c.r[0])} × ${Math.round(c.r[3] - c.r[1])} px`
      redraw()
    },
    up() {
      ov.tip = ''
      redraw()
    },
    cancel() {
      c.r = r0
      redraw()
    },
  }
}
function pcropDown(e: Ptr): Drag {
  const near = e.touch ? 26 : 11
  if (ov.quad) {
    const q0 = [...ov.quad]
    let i = -1
    for (let k = 0; k < 4; k++) if (Math.hypot(...sub(toScreen(q0[k * 2], q0[k * 2 + 1]), [e.sx, e.sy])) < near) i = k
    return {
      move(q) {
        const n = [...q0]
        for (let k = 0; k < 4; k++)
          if (i < 0 || i === k) {
            n[k * 2] += q.x - e.x
            n[k * 2 + 1] += q.y - e.y
          }
        ov.quad = n
        redraw()
      },
      up() {},
    }
  }
  return {
    move(q) {
      ov.quad = boxQuad(spanBox(e, q))
      pset({ mode: 'pcrop' })
      redraw()
    },
    up(_q, m) {
      if (!m) ov.quad = null
      redraw()
    },
  }
}
// ---- free transform ----
export function xfHit(sx: number, sy: number, touch = false): { k: 'corner' | 'edge' | 'in' | 'out' | 'piv' | 'net' | 'rot'; i: number } {
  const v = B.xf.v!,
    near = touch ? 28 : 10,
    S = (x: number, y: number) => Math.hypot(...sub(toScreen(x, y), [sx, sy]))
  if (v.net) {
    for (let i = 0; i < 16; i++) if (S(v.net[i * 2], v.net[i * 2 + 1]) < near) return { k: 'net', i }
    const [x, y] = toDoc(sx, sy)
    return { k: B.under(v.net, x, y) ? 'in' : 'out', i: -1 }
  }
  const q = v.quad
  for (let i = 0; i < 4; i++) if (S(q[i * 2], q[i * 2 + 1]) < near) return { k: 'corner', i }
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    if (S((q[i * 2] + q[j * 2]) / 2, (q[i * 2 + 1] + q[j * 2 + 1]) / 2) < near) return { k: 'edge', i }
  }
  if (touch) {
    const [hx, hy] = rotKnob(q)
    if (Math.hypot(hx - sx, hy - sy) < near) return { k: 'rot', i: 0 }
  }
  if (!touch && S(...v.piv) < 7) return { k: 'piv', i: 0 }
  const [x, y] = toDoc(sx, sy)
  let c = false
  for (let i = 0, j = 3; i < 4; j = i++) {
    const xi = q[i * 2],
      yi = q[i * 2 + 1],
      xj = q[j * 2],
      yj = q[j * 2 + 1]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return { k: c ? 'in' : 'out', i: 0 }
}
/** The turning handle on phones: below the box, in screen pixels. */
export function rotKnob(q: Quad): [number, number] {
  const a = toScreen(q[6], q[7]),
    b = toScreen(q[4], q[5]),
    t = toScreen(q[0], q[1]),
    mx = (a[0] + b[0]) / 2,
    my = (a[1] + b[1]) / 2,
    dx = a[0] - t[0],
    dy = a[1] - t[1],
    L = Math.hypot(dx, dy) || 1
  return [mx + (dx / L) * 36, my + (dy / L) * 36]
}
function xfDown(e: Ptr): Drag {
  const v = B.xf.v!,
    h = xfHit(e.sx, e.sy, e.touch),
    q0 = [...v.quad],
    p0 = [...v.piv] as [number, number],
    f = v.from,
    L = lines(doc(), v.ids),
    bx = quadBox(q0)
  if (h.k === 'net') {
    const n0 = v.net!
    return {
      move(q) {
        B.change({ net: B.pull(n0, h.i, q.x - e.x, q.y - e.y), style: 'custom' })
      },
      up() {},
    }
  }
  if (h.k === 'piv')
    return {
      move(q) {
        B.change({ piv: [q.x, q.y] })
      },
      up() {},
    }
  if (v.net) {
    const n0 = v.net,
      uv = B.under(n0, e.x, e.y)
    if (!uv) return turn()
    return {
      move(q) {
        B.change({ net: B.pullAt(n0, uv[0], uv[1], q.x - e.x, q.y - e.y), style: 'custom' })
      },
      up() {},
    }
  }
  if (h.k === 'in')
    return {
      move(q) {
        let dx = q.x - e.x,
          dy = q.y - e.y
        if (q.shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0)
        if (!q.ctrl) [dx, dy] = snapBox(bx, dx, dy, L)
        dx = Math.round(dx)
        dy = Math.round(dy)
        B.change({ quad: q0.map((c, i) => c + (i % 2 ? dy : dx)), piv: [p0[0] + dx, p0[1] + dy] })
      },
      up() {
        ov.snap = { v: [], h: [] }
        redraw()
      },
    }
  if (h.k === 'out' || h.k === 'rot') return turn()
  function turn(): Drag {
    const t0 = Math.atan2(e.y - p0[1], e.x - p0[0]),
      n0 = v.net
    return {
      move(q) {
        let a = Math.atan2(q.y - p0[1], q.x - p0[0]) - t0
        if (q.shift || (q.touch && Math.abs(a - (Math.round(a / (Math.PI / 4)) * Math.PI) / 4) < 0.035)) {
          const s = q.shift ? Math.PI / 12 : Math.PI / 4
          a = Math.round(a / s) * s
        }
        const m = B.about(p0[0], p0[1], Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a))
        B.change({ quad: mapQ(m, q0), ...(n0 ? { net: mapQ(m, n0) } : {}) })
        ov.tip = ((a * 180) / Math.PI).toFixed(1) + '°'
      },
      up() {
        ov.tip = ''
      },
    }
  }
  const K = v.kind
  return {
    move(q) {
      const dx = q.x - e.x,
        dy = q.y - e.y,
        n = [...q0],
        M = quadToQuad(f, q0)
      if (h.k === 'corner' && (K === 'distort' || (q.ctrl && !(q.alt && q.shift)))) {
        n[h.i * 2] += dx
        n[h.i * 2 + 1] += dy
        return B.change({ quad: n })
      }
      if (h.k === 'corner' && (K === 'perspective' || (q.ctrl && q.alt && q.shift))) {
        const j = Math.abs(dx) > Math.abs(dy) ? [1, 0, 3, 2][h.i] : [3, 2, 1, 0][h.i]
        if (Math.abs(dx) > Math.abs(dy)) {
          n[h.i * 2] += dx
          n[j * 2] -= dx
        } else {
          n[h.i * 2 + 1] += dy
          n[j * 2 + 1] -= dy
        }
        return B.change({ quad: n })
      }
      if (h.k === 'edge' && (K === 'skew' || K === 'distort' || q.ctrl)) {
        const a = h.i,
          b = (h.i + 1) % 4
        let ex = dx,
          ey = dy
        if (K === 'skew' || q.shift) {
          const ux = q0[b * 2] - q0[a * 2],
            uy = q0[b * 2 + 1] - q0[a * 2 + 1],
            l = ux * ux + uy * uy || 1,
            t = (dx * ux + dy * uy) / l
          ex = ux * t
          ey = uy * t
        }
        for (const k of [a, b]) {
          n[k * 2] += ex
          n[k * 2 + 1] += ey
        }
        if (q.alt) {
          const c = (h.i + 2) % 4,
            g = (h.i + 3) % 4
          for (const k of [c, g]) {
            n[k * 2] -= ex
            n[k * 2 + 1] -= ey
          }
        }
        return B.change({ quad: n })
      }
      // stretch in the box's own directions, so it also works when it's turned
      const I = invM(M),
        a = mapM(I, e.x, e.y),
        b = mapM(I, q.x, q.y),
        x0 = f[0],
        y0 = f[1],
        x1 = f[2],
        y1 = f[5],
        w = x1 - x0,
        hh = y1 - y0,
        sx = h.k === 'corner' ? [-1, 1, 1, -1][h.i] : [0, 1, 0, -1][h.i],
        sy = h.k === 'corner' ? [-1, -1, 1, 1][h.i] : [-1, 0, 1, 0][h.i],
        mid = q.alt
      let kx = sx ? 1 + (((b[0] - a[0]) * sx) / w) * (mid ? 2 : 1) : 1,
        ky = sy ? 1 + (((b[1] - a[1]) * sy) / hh) * (mid ? 2 : 1) : 1
      if (h.k === 'corner' && v.aspect !== q.shift) {
        const k = Math.abs(kx - 1) * w > Math.abs(ky - 1) * hh ? kx : ky
        kx = ky = k
      }
      if (Math.abs(kx) * w < 1) kx = Math.sign(kx) / w || 1 / w
      if (Math.abs(ky) * hh < 1) ky = Math.sign(ky) / hh || 1 / hh
      const ax = mid ? (x0 + x1) / 2 : sx > 0 ? x0 : sx < 0 ? x1 : (x0 + x1) / 2,
        ay = mid ? (y0 + y1) / 2 : sy > 0 ? y0 : sy < 0 ? y1 : (y0 + y1) / 2,
        S = B.about(ax, ay, kx, 0, 0, ky),
        N = mulM(M, S),
        quad = mapQ(N, f),
        c = quadBox(quad)
      B.change({ quad, piv: [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2] })
      const u = B.numbers(B.xf.v!)
      ov.tip = `${u.w.toFixed(0)}% × ${u.h.toFixed(0)}%`
    },
    up() {
      ov.tip = ''
    },
    cancel() {
      B.change({ quad: q0, piv: p0 })
    },
  }
}
import { mulM } from './transform'
const mapQ = (m: M3 | number[], q: number[]) => {
  const o: number[] = []
  for (let i = 0; i < q.length; i += 2) o.push(...mapM(m, q[i], q[i + 1]))
  return o
}
// ---- picking colors ----
export function colorAt(
  x: number,
  y: number,
  n = +opt('eyedrop', 'sample', '1'),
  all = opt('eyedrop', 'from', 'all') === 'all',
): RGB | null {
  const d = doc(),
    h = (n - 1) / 2,
    r: Rect = [
      Math.max(0, Math.floor(x) - h),
      Math.max(0, Math.floor(y) - h),
      Math.min(d.w, Math.floor(x) + h + 1),
      Math.min(d.h, Math.floor(y) + h + 1),
    ]
  if (r[2] <= r[0] || r[3] <= r[1]) return null
  const l = act(),
    px = all || !l?.pix ? seen(r) : l.pix.read(r[0] - l.x, r[1] - l.y, r[2] - r[0], r[3] - r[1])
  let R = 0,
    G = 0,
    B_ = 0,
    A = 0
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3]
    R += px[i] * a
    G += px[i + 1] * a
    B_ += px[i + 2] * a
    A += a
  }
  return A ? [R / A / 255, G / A / 255, B_ / A / 255] : null
}
function eyeDown(e: Ptr): Drag {
  const f = (q: Ptr) => {
    const c = colorAt(q.x, q.y)
    if (c) {
      pset(q.alt || opt('eyedrop', 'to', 'fg') === 'bg' ? { bg: c } : { fg: c })
      ov.picking = { x: q.sx, y: q.sy, c }
      redraw()
    }
  }
  f(e)
  return {
    move: f,
    up() {
      ov.picking = null
      redraw()
      if (held.t !== 'eyedrop') addSwatch()
    },
  }
}
const addSwatch = () => {}
// ---- painting ----
let resize: { sx: number; sy: number; s: number; h: number } | null = null
function brushDown(e: Ptr, t: ToolId): Drag | void {
  if (e.button === 2 && e.alt) {
    const b = brushOf(t)!
    resize = { sx: e.sx, sy: e.sy, s: b.size, h: b.hard }
    ov.brush = { x: e.x, y: e.y }
    return {
      move(q) {
        setBrush(
          {
            size: Math.max(1, Math.min(5000, Math.round(resize!.s + (q.sx - e.sx) / Z()))),
            hard: Math.max(0, Math.min(100, Math.round(resize!.h - (q.sy - e.sy) / 2))),
          },
          t,
        )
        redraw()
      },
      up() {
        resize = null
      },
    }
  }
  if ((t === 'clone' || t === 'heal') && (e.alt || opt('clone', 'setting', false))) {
    pset({ clone: { doc: open()!.id === doc().id ? doc().id : doc().id, x: e.x, y: e.y, dx: 0, dy: 0, set: true } })
    setOpt('clone', 'setting', false)
    say('Source set. Now paint somewhere else.')
    return { move() {}, up() {} }
  }
  if (e.alt && ['brush', 'pencil', 'mixer', 'recolor', 'patstamp'].includes(t)) return eyeDown({ ...e, alt: false })
  const k = e.shift ? lastPoint() : null
  const P = paintStart(e.x, e.y, e.p, { tool: t, from: k })
  if (!P) return
  cur = P
  const ax = { x: e.x, y: e.y, d: '' }
  return {
    move(q) {
      let { x, y } = q
      if (q.shift && !k) {
        if (!ax.d && Math.hypot(x - ax.x, y - ax.y) > 4) ax.d = Math.abs(x - ax.x) > Math.abs(y - ax.y) ? 'h' : 'v'
        if (ax.d === 'h') y = ax.y
        if (ax.d === 'v') x = ax.x
      }
      P.go(x, y, q.p, q.tilt)
    },
    up(q) {
      cur = null
      const x = ax.d === 'v' ? ax.x : q.x,
        y = ax.d === 'h' ? ax.y : q.y
      P.end(x, y)
    },
    cancel() {
      cur = null
      P.drop()
    },
  }
}
let cur: Paint | null = null
export const strokeNow = () => cur
// ---- repairs with a selection ----
async function patchTool(e: Ptr, q: Ptr, t: ToolId) {
  const d = doc(),
    s = d.sel,
    l = act()
  if (!s || !O.paintable(l, 'pix')) return
  const dx = Math.round(q.x - e.x),
    dy = Math.round(q.y - e.y)
  if (!dx && !dy) return
  const src = opt('patch', 'mode', 'source') === 'source'
  pset({ busy: 'Patching' })
  try {
    const px = l.pix!.read(-l.x, -l.y, d.w, d.h),
      out =
        t === 'patch'
          ? await algo<Uint8ClampedArray>('patchFrom', px, d.w, d.h, s.a, dx, dy, src ? 'source' : 'destination')
          : await algo<Uint8ClampedArray>('moveContent', px, d.w, d.h, s.a, dx, dy, { keep: opt('camove', 'mode', 'move') === 'extend' })
    edit(t === 'patch' ? 'Patch Tool' : 'Content-Aware Move', d => ({
      ...patch(d, l.id, q => ({ ...q, pix: q.pix!.write(-q.x, -q.y, d.w, d.h, out) })),
      sel: t === 'patch' && src ? s : moveSel(s, dx, dy),
    }))
  } catch (x) {
    fail(x)
  } finally {
    pset({ busy: null })
  }
}
function patchDown(e: Ptr, t: ToolId): Drag {
  if (!inSel(e.x, e.y)) return lassoDown(e)
  const d = doc(),
    s = d.sel!
  return {
    move(q) {
      show({ ...d, sel: moveSel(s, Math.round(q.x - e.x), Math.round(q.y - e.y)) ?? s }, [0, 0, 0, 0])
    },
    up(q) {
      revert([0, 0, 0, 0])
      void patchTool(e, q, t)
    },
    cancel() {
      revert([0, 0, 0, 0])
    },
  }
}
async function redEyeAt(e: Ptr) {
  const l = act()
  if (!O.paintable(l, 'pix')) return
  const d = doc(),
    R = Math.round(Math.max(40, Math.min(d.w, d.h) * 0.12)),
    x0 = Math.round(e.x) - R,
    y0 = Math.round(e.y) - R
  try {
    const px = l.pix!.read(x0 - l.x, y0 - l.y, R * 2, R * 2),
      out = await algo<Uint8ClampedArray>('redEye', px, R * 2, R * 2, R, R, undefined, {
        size: opt('redeye', 'size', 50) / 50,
        darken: opt('redeye', 'dark', 50) / 100,
      })
    edit('Red Eye Tool', d => patch(d, l.id, q => ({ ...q, pix: q.pix!.write(x0 - q.x, y0 - q.y, R * 2, R * 2, out) })))
  } catch (x) {
    fail(x)
  }
}
async function bucket(e: Ptr, erase = false) {
  const d = doc(),
    l = act(),
    t = erase ? 'mageraser' : 'bucket'
  if (!O.paintable(l)) return
  if (e.x < 0 || e.y < 0 || e.x >= d.w || e.y >= d.h) return
  try {
    let a = d.on === 'mask' && l.mask && !opt(t, 'all', false) ? new Uint8Array(d.w * d.h).fill(255) : await wandAt(e, t)
    if (d.sel) a = a.map((v, i) => Math.min(v, d.sel!.a[i]))
    const s = mkSel(d.w, d.h, a)
    if (!s) return
    const keep = d.sel
    if (erase) {
      const { through } = await import('./proc')
      const o = opt(t, 'op', 100) / 100,
        k = o < 1 ? { ...s, a: s.a.map(v => v * o) } : s
      return edit('Magic Eraser', d =>
        patch(d, l.id, q => ({ ...q, lock: q.lock?.trans ? undefined : q.lock, pix: through(q.pix!, q.x, q.y, k, true) })),
      )
    }
    quiet(d => ({ ...d, sel: s }))
    O.fillWith(
      opt('bucket', 'with', 'fg') === 'pattern'
        ? { k: 'pattern', pat: { id: ps().pattern || 'dots', scale: 100 } }
        : { k: 'color', c: ps().fg },
      'Paint Bucket',
      { op: opt('bucket', 'op', 100), blend: opt('bucket', 'blend', 'normal') as any },
    )
    quiet(d => ({ ...d, sel: keep }))
  } catch (x) {
    fail(x)
  }
}
function gradDown(e: Ptr): Drag {
  let q2 = e
  return {
    move(q) {
      let x = q.x,
        y = q.y
      if (q.shift) {
        const a = (Math.round(Math.atan2(y - e.y, x - e.x) / (Math.PI / 4)) * Math.PI) / 4,
          L = Math.hypot(x - e.x, y - e.y)
        x = e.x + Math.cos(a) * L
        y = e.y + Math.sin(a) * L
      }
      q2 = { ...q, x, y }
      ov.line = [e.x, e.y, x, y]
      redraw()
    },
    up(_q, m) {
      ov.line = null
      if (!m) return redraw()
      O.applyGradient(liveGrad(), opt('gradient', 'kind', 'linear'), e.x, e.y, q2.x, q2.y, {
        op: opt('gradient', 'op', 100),
        blend: opt('gradient', 'blend', 'normal') as any,
        reverse: opt('gradient', 'reverse', false),
        dither: opt('gradient', 'dither', true),
      })
    },
    cancel() {
      ov.line = null
      redraw()
    },
  }
}
/** The gradient in use, with "foreground to…" filled in. */
export function liveGrad(g = ps().grad) {
  const { fg, bg } = ps()
  if (g.name === 'Foreground to Background')
    return {
      ...g,
      stops: [
        { at: 0, c: fg },
        { at: 1, c: bg },
      ],
      alpha: [
        { at: 0, a: 1 },
        { at: 1, a: 1 },
      ],
    }
  if (g.name === 'Foreground to Transparent')
    return {
      ...g,
      stops: [
        { at: 0, c: fg },
        { at: 1, c: fg },
      ],
      alpha: [
        { at: 0, a: 1 },
        { at: 1, a: 0 },
      ],
    }
  return g
}
// ---- paths ----
const isShape = () => {
  const l = act()
  return l?.kind === 'shape' && !doc().path ? l : null
}
/** The path being worked on: the picked one, a shape layer's outline, or a layer's vector mask. */
export function workPath(d = doc()): { subs: SubPath[]; put: (label: string, s: SubPath[], merge?: string) => void } | null {
  const p = d.paths.find(p => p.id === d.path)
  if (p)
    return {
      subs: p.subs,
      put: (label, subs, merge) =>
        edit(label, d => ({ ...d, paths: d.paths.map(x => (x.id === p.id ? { ...x, subs } : x)) }), { merge, dirty: [0, 0, 0, 0] }),
    }
  const l = isShape()
  if (l) return { subs: l.shape!.subs, put: (label, subs, merge) => O.setShape(l.id, s => ({ ...s, subs, live: undefined }), label, merge) }
  const a = act()
  if (a?.vmask)
    return {
      subs: a.vmask.subs,
      put: (label, subs, merge) => edit(label, d => patch(d, a.id, l => ({ ...l, vmask: { ...l.vmask!, subs } })), { merge }),
    }
  return null
}
const newWork = (subs: SubPath[], label: string) =>
  edit(
    label,
    d => {
      const p: PathItem = newPath(d.paths.some(p => p.name === 'Work Path') ? nextPath(d) : 'Work Path', subs)
      return { ...d, paths: [...d.paths, p], path: p.id }
    },
    { dirty: [0, 0, 0, 0] },
  )
const nextPath = (d: Doc) => {
  let n = 1
  while (d.paths.some(p => p.name === `Path ${n}`)) n++
  return `Path ${n}`
}
export function shapeStyle() {
  return {
    fill: opt('shape', 'fill', null as any) ?? { k: 'color' as const, c: ps().fg },
    stroke: opt('shape', 'stroke', null as any) ?? { k: 'none' as const },
    sw: opt('shape', 'sw', 3),
    align: opt('shape', 'align', 'center') as any,
    cap: 'butt' as const,
    join: 'miter' as const,
  }
}
export const addShape = (subs: SubPath[], name: string, live?: any) => {
  const sd = { ...shapeStyle(), subs, live }
  edit(name, d => put({ ...d, path: null }, [redo(mkLayer({ name: nextName(d, name), kind: 'shape', shape: sd }), d)]))
}
const near = (x: number, y: number, e: Ptr) => Math.hypot(...sub(toScreen(x, y), [e.sx, e.sy])) < (e.touch ? 22 : 8)
/** Which point or handle is under the pointer. */
function knotAt(subs: SubPath[], e: Ptr, picked: number[] = []): { s: number; i: number; k: 'p' | 'i' | 'o' } | null {
  for (let s = subs.length - 1; s >= 0; s--)
    for (let i = 0; i < subs[s].pts.length; i++) {
      const p = subs[s].pts[i]
      if (picked.length === 0 || picked.includes(s * 1e4 + i) || true) {
        if ((p.ox !== p.x || p.oy !== p.y) && near(p.ox, p.oy, e) && picked.includes(s * 1e4 + i)) return { s, i, k: 'o' }
        if ((p.ix !== p.x || p.iy !== p.y) && near(p.ix, p.iy, e) && picked.includes(s * 1e4 + i)) return { s, i, k: 'i' }
      }
      if (near(p.x, p.y, e)) return { s, i, k: 'p' }
    }
  return null
}
const lineAt = (subs: SubPath[], e: Ptr) => {
  let b: { s: number; i: number; t: number; d: number } | null = null
  subs.forEach((q, s) => {
    if (q.pts.length > 1) {
      const n = nearest(q, e.x, e.y)
      if (n.d * Z() < (e.touch ? 18 : 6) && (!b || n.d < b.d)) b = { s, ...n }
    }
  })
  return b as { s: number; i: number; t: number; d: number } | null
}
export const penOpen = () => {
  const w = workPath()
  const k = ps().pathSub
  return w && k >= 0 && w.subs[k] && !w.subs[k].closed ? { w, k } : null
}
export function penStop() {
  if (ps().pathSub >= 0) {
    pset({ pathSub: -1, pathPts: [] })
    ov.pen = null
    redraw()
    return true
  }
  return false
}
function penDown(e: Ptr, t: ToolId): Drag | void {
  const w = workPath()
  let [x, y] = t === 'pen' ? snapPt(e.x, e.y) : [e.x, e.y]
  if (e.ctrl) return directDown(e)
  if (w) {
    const k = knotAt(w.subs, e, ps().pathPts),
      op = penOpen()
    if (t === 'convert' || (e.alt && k)) return k ? convert(w, k, e) : undefined
    if (t === 'delpt') {
      if (k) dropPt(w, k.s, k.i)
      return
    }
    if (t === 'addpt') {
      const l = lineAt(w.subs, e)
      if (l) {
        const n = splitAt(w.subs[l.s], l.i, l.t)
        w.put(
          'Add Anchor Point',
          w.subs.map((s, i) => (i === l.s ? n : s)),
        )
        pset({ pathPts: [l.s * 1e4 + l.i + 1] })
      }
      return
    }
    if (op) {
      const sp = w.subs[op.k]
      if (k && k.s === op.k && k.i === 0 && sp.pts.length > 1) {
        // back at the first point: close it
        w.put(
          'Close Path',
          w.subs.map((s, i) => (i === op.k ? { ...s, closed: true } : s)),
        )
        pset({ pathSub: -1, pathPts: [] })
        ov.pen = null
        const first = sp.pts[0]
        return {
          move(q) {
            const n = workPath()!
            n.put(
              'Close Path',
              n.subs.map((s, i) =>
                i === op.k ? { ...s, pts: s.pts.map((p, j) => (j ? p : { ...first, ix: 2 * first.x - q.x, iy: 2 * first.y - q.y })) } : s,
              ),
              'pen',
            )
          },
          up() {
            finishShape()
          },
        }
      }
      if (e.shift && sp.pts.length) {
        const l = sp.pts[sp.pts.length - 1],
          a = (Math.round(Math.atan2(y - l.y, x - l.x) / (Math.PI / 4)) * Math.PI) / 4,
          L = Math.hypot(x - l.x, y - l.y)
        x = l.x + Math.cos(a) * L
        y = l.y + Math.sin(a) * L
      }
      const at = sp.pts.length
      w.put(
        'New Anchor Point',
        w.subs.map((s, i) => (i === op.k ? { ...s, pts: [...s.pts, pt(x, y)] } : s)),
      )
      pset({ pathPts: [op.k * 1e4 + at] })
      return bendKnot(op.k, at, x, y)
    }
    if (opt('pen', 'auto', true) && t === 'pen') {
      if (k?.k === 'p' && !w.subs[k.s].closed && (k.i === 0 || k.i === w.subs[k.s].pts.length - 1)) {
        if (k.i === 0)
          w.put(
            'Continue Path',
            w.subs.map((s, i) =>
              i === k.s ? { ...s, pts: [...s.pts].reverse().map(p => ({ ...p, ix: p.ox, iy: p.oy, ox: p.ix, oy: p.iy })) } : s,
            ),
          )
        pset({ pathSub: k.s, pathPts: [k.s * 1e4 + w.subs[k.s].pts.length - 1] })
        return
      }
      if (k?.k === 'p') {
        dropPt(w, k.s, k.i)
        return
      }
      const l = !k && lineAt(w.subs, e)
      if (l) {
        w.put(
          'Add Anchor Point',
          w.subs.map((s, i) => (i === l.s ? splitAt(s, l.i, l.t) : s)),
        )
        pset({ pathPts: [l.s * 1e4 + l.i + 1] })
        return
      }
    }
  }
  if (t !== 'pen') return
  const sp: SubPath = { pts: [pt(x, y)], closed: false, op: opt('pen', 'op', 'add') as any }
  if (doc().path && w) {
    w.put('New Subpath', [...w.subs, sp])
    pset({ pathSub: w.subs.length, pathPts: [w.subs.length * 1e4] })
    return bendKnot(w.subs.length, 0, x, y)
  }
  newWork([sp], 'New Work Path')
  pset({ pathSub: 0, pathPts: [0] })
  return bendKnot(0, 0, x, y)
}
function bendKnot(s: number, i: number, x: number, y: number): Drag {
  return {
    move(q) {
      const w = workPath()
      if (!w) return
      let ox = q.x,
        oy = q.y
      if (q.shift) {
        const a = (Math.round(Math.atan2(oy - y, ox - x) / (Math.PI / 4)) * Math.PI) / 4,
          L = Math.hypot(ox - x, oy - y)
        ox = x + Math.cos(a) * L
        oy = y + Math.sin(a) * L
      }
      w.put(
        'New Anchor Point',
        w.subs.map((p, k) =>
          k === s
            ? {
                ...p,
                pts: p.pts.map((n, j) =>
                  j === i ? { ...n, ox, oy, ix: q.alt ? n.ix : 2 * x - ox, iy: q.alt ? n.iy : 2 * y - oy, smooth: !q.alt } : n,
                ),
              }
            : p,
        ),
        'pen',
      )
    },
    up() {
      void import('./store').then(m => m.seal())
    },
  }
}
/** In shape mode a finished path becomes a shape layer. */
function finishShape() {
  if (opt('pen', 'mode', 'path') !== 'shape') return
  const d = doc(),
    p = d.paths.find(p => p.id === d.path)
  if (!p) return
  edit('Shape', d => ({ ...d, paths: d.paths.filter(x => x.id !== p.id), path: null }))
  addShape(p.subs, 'Shape')
}
const dropPt = (w: NonNullable<ReturnType<typeof workPath>>, s: number, i: number) => {
  w.put(
    'Delete Anchor Point',
    w.subs.flatMap((p, k) => (k !== s ? [p] : p.pts.length <= 1 ? [] : [{ ...p, pts: p.pts.filter((_, j) => j !== i) }])),
  )
  pset({ pathPts: [], pathSub: -1 })
}
function convert(w: NonNullable<ReturnType<typeof workPath>>, k: { s: number; i: number; k: string }, e: Ptr): Drag {
  const p = w.subs[k.s].pts[k.i],
    set_ = (n: Partial<Knot>, m?: string) => {
      const v = workPath()!
      v.put(
        'Convert Point',
        v.subs.map((s, a) => (a === k.s ? { ...s, pts: s.pts.map((q, b) => (b === k.i ? { ...q, ...n } : q)) } : s)),
        m,
      )
    }
  if (k.k !== 'p')
    return {
      move(q) {
        set_(k.k === 'o' ? { ox: q.x, oy: q.y, smooth: false } : { ix: q.x, iy: q.y, smooth: false }, 'conv')
      },
      up() {},
    }
  pset({ pathPts: [k.s * 1e4 + k.i] })
  void e
  return {
    move(q) {
      set_({ ox: q.x, oy: q.y, ix: 2 * p.x - q.x, iy: 2 * p.y - q.y, smooth: true }, 'conv')
    },
    up(_q, m) {
      if (!m) set_({ ox: p.x, oy: p.y, ix: p.x, iy: p.y, smooth: false })
    },
  }
}
function directDown(e: Ptr): Drag | void {
  const w = workPath()
  if (!w) {
    const l = layerAt(e.x, e.y)
    if (l?.kind === 'shape') pick([l.id])
    return
  }
  const s = ps(),
    k = knotAt(w.subs, e, s.pathPts)
  if (k && k.k !== 'p')
    return {
      move(q) {
        const v = workPath()!
        v.put(
          'Drag Handle',
          v.subs.map((p, a) =>
            a !== k.s
              ? p
              : {
                  ...p,
                  pts: p.pts.map((n, b) => {
                    if (b !== k.i) return n
                    const o = k.k === 'o',
                      r = o ? { ...n, ox: q.x, oy: q.y } : { ...n, ix: q.x, iy: q.y }
                    if (n.smooth && !q.alt) {
                      const L = o ? Math.hypot(n.ix - n.x, n.iy - n.y) : Math.hypot(n.ox - n.x, n.oy - n.y),
                        a = Math.atan2(q.y - n.y, q.x - n.x) + Math.PI
                      return o
                        ? { ...r, ix: n.x + Math.cos(a) * L, iy: n.y + Math.sin(a) * L }
                        : { ...r, ox: n.x + Math.cos(a) * L, oy: n.y + Math.sin(a) * L }
                    }
                    return { ...r, smooth: false }
                  }),
                },
          ),
          'handle',
        )
      },
      up() {},
    }
  let ids = s.pathPts
  if (k) {
    const id = k.s * 1e4 + k.i
    ids = e.shift ? (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]) : ids.includes(id) ? ids : [id]
    pset({ pathPts: ids })
  } else {
    const l = lineAt(w.subs, e)
    if (l) {
      ids = [l.s * 1e4 + l.i, l.s * 1e4 + ((l.i + 1) % w.subs[l.s].pts.length)]
      pset({ pathPts: ids })
    } else {
      let r: Rect = [e.x, e.y, e.x, e.y]
      return {
        move(q) {
          r = spanBox(e, q)
          ov.sel = { k: 'marquee', p: r }
          redraw()
        },
        up() {
          ov.sel = null
          pset({
            pathPts: w.subs.flatMap((p, a) =>
              p.pts.flatMap((n, b) => (n.x >= r[0] && n.x <= r[2] && n.y >= r[1] && n.y <= r[3] ? [a * 1e4 + b] : [])),
            ),
          })
        },
      }
    }
  }
  const base = w.subs
  return {
    move(q) {
      const dx = q.x - e.x,
        dy = q.y - e.y
      workPath()!.put(
        'Move Points',
        base.map((p, a) => ({
          ...p,
          pts: p.pts.map((n, b) =>
            ids.includes(a * 1e4 + b) ? { ...n, x: n.x + dx, y: n.y + dy, ix: n.ix + dx, iy: n.iy + dy, ox: n.ox + dx, oy: n.oy + dy } : n,
          ),
        })),
        'pts' + e.x + e.y,
      )
    },
    up() {},
  }
}
function pathselDown(e: Ptr): Drag | void {
  const w = workPath()
  if (!w) return directDown(e)
  let i = -1
  w.subs.forEach((s, k) => {
    const b = subsBox([s])
    if (b && e.x >= b[0] - 4 && e.x <= b[2] + 4 && e.y >= b[1] - 4 && e.y <= b[3] + 4) i = k
  })
  if (i < 0) return void pset({ pathPts: [] })
  pset({ pathPts: w.subs[i].pts.map((_, b) => i * 1e4 + b) })
  const base = w.subs,
    all = w.subs.length === 1
  return {
    move(q) {
      workPath()!.put(
        'Move Path',
        base.map((s, k) => (k === i || all ? moveSubs([s], q.x - e.x, q.y - e.y)[0] : s)),
        'mvp' + e.x + e.y,
      )
    },
    up() {},
  }
}
function freepenDown(e: Ptr): Drag {
  ov.lasso = [[e.x, e.y]]
  ov.lassoOpen = true
  return {
    move(q) {
      ov.lasso!.push([q.x, q.y])
      redraw()
    },
    up() {
      const p = ov.lasso!
      ov.lasso = null
      const shut = p.length > 8 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) * Z() < 14
      if (p.length > 2)
        void algo<Knot[]>('toKnots', shut ? [...p, p[0]] : p, 2 / Math.min(1, Z()))
          .then(pts => {
            newWork([{ pts, closed: shut }], 'Freeform Pen')
            if (shut) finishShape()
          })
          .catch(fail)
      redraw()
    },
  }
}
/** Delete or Backspace while points are picked. */
export function delPts() {
  const w = workPath(),
    s = ps()
  if (!w || !s.pathPts.length) return false
  w.put(
    'Delete Points',
    w.subs.flatMap((p, a) => {
      const pts = p.pts.filter((_, b) => !s.pathPts.includes(a * 1e4 + b))
      return pts.length > 1 ? [{ ...p, pts }] : []
    }),
  )
  pset({ pathPts: [], pathSub: -1 })
  return true
}
// ---- shapes ----
export function shapeFor(t: ToolId, r: Rect, e?: Ptr, q?: Ptr): { subs: SubPath[]; live?: any; name: string } {
  const [x, y] = r,
    w = r[2] - r[0],
    h = r[3] - r[1],
    rad = opt('shape', 'radius', 0),
    sides = opt('shape', t === 'star' ? 'points' : 'sides', t === 'star' ? 5 : 6),
    inset = opt('shape', 'inset', 50)
  switch (t) {
    case 'oval':
      return { subs: [ellipsePath(x, y, w, h)], live: { k: 'ellipse', x, y, w, h }, name: 'Ellipse' }
    case 'polygon':
      return {
        subs: [polyPath(x, y, w, h, sides, 0, rad)],
        live: { k: 'polygon', x, y, w, h, sides, r: [rad] },
        name: sides === 3 ? 'Triangle' : 'Polygon',
      }
    case 'star':
      return { subs: [polyPath(x, y, w, h, sides, inset, rad)], live: { k: 'star', x, y, w, h, sides, inset, r: [rad] }, name: 'Star' }
    case 'line':
      return {
        subs: [
          linePath(e!.x, e!.y, q!.x, q!.y, opt('shape', 'weight', 6), { start: opt('shape', 'as', false), end: opt('shape', 'ae', false) }),
        ],
        name: 'Line',
      }
    case 'custom': {
      const c = CUSTOM_SHAPES.find(s => s.id === (ps().shape || CUSTOM_SHAPES[0].id)) ?? CUSTOM_SHAPES[0]
      return { subs: liveSubs({ k: 'custom', x, y, w, h }, c.subs), live: { k: 'custom', x, y, w, h, id: c.id }, name: c.name }
    }
    default:
      return {
        subs: [rectPath(x, y, w, h, [rad, rad, rad, rad])],
        live: { k: 'rect', x, y, w, h, r: [rad, rad, rad, rad] },
        name: 'Rectangle',
      }
  }
}
export function placeShape(g: ReturnType<typeof shapeFor>) {
  const m = opt('shape', 'mode', 'shape')
  if (m === 'path') {
    const d = doc(),
      p = d.paths.find(p => p.id === d.path)
    if (p) workPath()!.put(g.name, [...p.subs, ...g.subs])
    else newWork(g.subs, g.name)
  } else if (m === 'pixels') {
    const s = shapeStyle(),
      l = act()
    if (O.paintable(l))
      edit(g.name, d => {
        const tmp = redo(mkLayer({ name: '', kind: 'shape', shape: { ...s, subs: g.subs } }), d)
        return patch(d, l.id, q => ({ ...q, pix: O.over(q.pix ?? new Surface(4), q.x, q.y, tmp.pix!, tmp.x, tmp.y) }))
      })
  } else addShape(g.subs, g.name, g.live)
}
import { Surface } from './surface'
function shapeDown(e: Ptr, t: ToolId): Drag {
  let g: ReturnType<typeof shapeFor> | null = null
  const s0 = { ...e }
  ;[s0.x, s0.y] = snapPt(e.x, e.y)
  return {
    move(q0) {
      const q = { ...q0 }
      ;[q.x, q.y] = snapPt(q.x, q.y)
      if (t === 'line' && q.shift) {
        const a = (Math.round(Math.atan2(q.y - e.y, q.x - e.x) / (Math.PI / 4)) * Math.PI) / 4,
          L = Math.hypot(q.x - e.x, q.y - e.y)
        q.x = e.x + Math.cos(a) * L
        q.y = e.y + Math.sin(a) * L
      }
      const c = t === 'custom' ? (CUSTOM_SHAPES.find(s => s.id === ps().shape) ?? CUSTOM_SHAPES[0]) : null,
        r = spanBox(s0, q, {
          even: q.shift || (q.touch && t !== 'rect' && t !== 'oval'),
          mid: q.alt,
          ratio: c && (q.shift || q.touch) ? c.ar || 1 : undefined,
        })
      g = shapeFor(t, t === 'rect' ? (r.map(Math.round) as Rect) : r, s0, q)
      ov.shape = g.subs
      ov.tip = `${Math.round(r[2] - r[0])} × ${Math.round(r[3] - r[1])} px`
      redraw()
    },
    up(_q, m) {
      ov.shape = null
      ov.tip = ''
      if (m && g) placeShape(g)
      else if (!e.touch) pset({ dlg: { k: 'shape', t, x: e.x, y: e.y } })
      redraw()
    },
    cancel() {
      ov.shape = null
      redraw()
    },
  }
}
// ---- type ----
export const textStyle = () => ({
  ...TS0,
  size: Math.max(12, Math.round(Math.min(doc().w, doc().h) / 10)),
  ...opt('type', 'style', {} as object),
  c: ps().fg,
})
export function textAt(x: number, y: number): Layer | null {
  for (const { l, up } of walk(doc().layers)) {
    if (l.kind !== 'text' || !l.vis || up.some(u => !u.vis)) continue
    const t = l.text!,
      p = mapM(invM(mat(t.m)), x, y),
      b = layout(t).box
    if (p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]) return l
  }
  return null
}
function typeDown(e: Ptr, t: ToolId): Drag | void {
  const ed = typing.id ? find(doc().layers, typing.id) : null
  if (ed) {
    const T = ed.text!,
      L = layout(T),
      P = (q: Ptr) => mapM(invM(mat(T.m)), q.x, q.y),
      p = P(e),
      b = L.box,
      m = 24 / Z()
    if (p[0] >= b[0] - m && p[0] <= b[2] + m && p[1] >= b[1] - m && p[1] <= b[3] + m) {
      if (T.box) {
        const cs = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          i = cs.findIndex(
            c =>
              Math.hypot(...sub(toScreen(...mapM(mat(T.m), T.x + T.box!.w * c[0], T.y + T.box!.h * c[1])), [e.sx, e.sy])) <
              (e.touch ? 24 : 9),
          )
        if (i >= 0)
          return {
            move(q) {
              const n = P(q),
                c = cs[i],
                x0 = c[0] ? T.x : n[0],
                y0 = c[1] ? T.y : n[1],
                x1 = c[0] ? n[0] : T.x + T.box!.w,
                y1 = c[1] ? n[1] : T.y + T.box!.h
              O.setText(
                ed.id,
                t => ({ ...t, x: x0, y: y0, box: { w: Math.max(20, x1 - x0), h: Math.max(20, y1 - y0) } }),
                'Resize Text Box',
                'tbox',
              )
            },
            up() {},
          }
      }
      if (e.ctrl) return moveDown(e)
      const a = hit(T, L, ...p)
      typing.select(e.shift ? typing.a : a, a)
      return {
        move(q) {
          typing.select(typing.a, hit(T, L, ...P(q)))
        },
        up() {
          typing.focus()
        },
      }
    }
    typing.done()
    if (!e.touch && !opt('type', 'chain', false)) return
  }
  const l = textAt(e.x, e.y)
  if (l) {
    pick([l.id])
    const T = l.text!,
      a = hit(T, layout(T), ...mapM(invM(mat(T.m)), e.x, e.y))
    typing.start(l.id, a)
    return {
      move() {},
      up() {
        typing.focus()
      },
    }
  }
  return {
    move(q) {
      ov.sel = { k: 'marquee', p: spanBox(e, q) }
      redraw()
    },
    up(q, m) {
      ov.sel = null
      const r = spanBox(e, q),
        al = opt('type', 'align', 'left') as any,
        T =
          m && r[2] - r[0] > 16 / Z()
            ? mkText(r[0], r[1], textStyle(), { w: r[2] - r[0], h: r[3] - r[1] }, al)
            : mkText(e.x, e.y, textStyle(), undefined, al)
      T.vertical = t === 'vtype' || undefined
      edit('New Type Layer', d => put({ ...d, path: null }, [redo(mkLayer({ name: nextName(d, 'Text'), kind: 'text', text: T }), d)]))
      typing.start(doc().act[0], 0, true)
      typing.focus()
    },
  }
}
// ---- view ----
function handDown(e: Ptr): Drag {
  const v = open()!.view!
  return {
    move(q) {
      setView({ x: v.x + q.sx - e.sx, y: v.y + q.sy - e.sy })
      redraw()
    },
    up() {},
  }
}
function rotateDown(e: Ptr): Drag {
  const { w, h } = sizeOf(),
    v = open()!.view!,
    a0 = Math.atan2(e.sy - h / 2, e.sx - w / 2)
  return {
    move(q) {
      let r = v.r + Math.atan2(q.sy - h / 2, q.sx - w / 2) - a0
      if (q.shift) r = (Math.round(r / (Math.PI / 12)) * Math.PI) / 12
      turnTo(r)
      ov.tip = Math.round((((((r * 180) / Math.PI) % 360) + 540) % 360) - 180) + '°'
      redraw()
    },
    up() {
      ov.tip = ''
    },
  }
}
import { size as sizeOf } from './engine'
function zoomDown(e: Ptr): Drag {
  const z0 = Z(),
    out = e.alt || opt('zoom', 'dir', 'in') === 'out'
  return {
    move(q) {
      zoomAt(z0 * Math.exp((q.sx - e.sx) / 140), e.sx, e.sy)
    },
    up(_q, m) {
      if (!m) zoomStep(out ? -1 : 1, e.sx, e.sy)
    },
  }
}
// ---- one place that starts them all ----
export function down(e: Ptr): Drag | void {
  const s = ps(),
    t = toolNow()
  if (!open()) return
  if (t === 'hand') return handDown(e)
  if (t === 'zoom') return zoomDown(e)
  if (t === 'rotate') return rotateDown(e)
  if (s.mode === 'liquify') return liquifyDown(e)
  if (s.mode === 'refine') return refineDown(e)
  if (s.mode === 'transform') return xfDown(e)
  if (s.dlg?.pickAt) {
    s.dlg.pickAt(e)
    return {
      move(q) {
        ps().dlg?.pickAt?.(q, true)
      },
      up() {},
    }
  }
  if (s.dlg) return s.dlg.dragAt?.(e) ?? handDown(e)
  if (s.mode === 'type') return typeDown(e, t)
  if (s.busy) return
  if (e.button === 2 && !(e.alt && PAINTERS.includes(t))) return
  if (PAINTERS.includes(t)) return brushDown(e, t)
  switch (t) {
    case 'move':
      if (s.show.guides && !e.touch) {
        const g = guideAt(e)
        if (g) return guideDown(g)
      }
      if (opt('move', 'controls', false) && !e.alt && act() && !doc().sel) {
        const b = O.layerBox(act()!)
        if (b) {
          const q = boxQuad(b),
            nearC = q.some((_, i) => i % 2 === 0 && Math.hypot(...sub(toScreen(q[i], q[i + 1]), [e.sx, e.sy])) < (e.touch ? 24 : 9))
          if (nearC) {
            B.begin()
            return B.xf.v ? xfDown(e) : undefined
          }
        }
      }
      return moveDown(e)
    case 'marquee':
    case 'ellipse':
    case 'row':
    case 'column':
      return marqueeDown(e, t)
    case 'lasso':
      return e.alt && !doc().sel ? polyDown(e, 'polylasso') : lassoDown(e)
    case 'polylasso':
    case 'maglasso':
      return polyDown(e, t)
    case 'object':
      return objectDown(e)
    case 'quick':
      return quickDown(e)
    case 'wand':
      return wandDown(e)
    case 'crop':
      return cropDown(e)
    case 'pcrop':
      return pcropDown(e)
    case 'eyedrop':
      return eyeDown(e)
    case 'sampler': {
      const i = s.samples.findIndex(p => near(p[0], p[1], e))
      if (e.alt && i >= 0) {
        pset({ samples: s.samples.filter((_, k) => k !== i) })
        return
      }
      if (i < 0)
        pset({
          samples: [...s.samples, [Math.floor(e.x), Math.floor(e.y)] as [number, number]].slice(-10),
          panels: { ...s.panels, info: true },
        })
      const k = i < 0 ? ps().samples.length - 1 : i
      return {
        move(q) {
          pset(s => ({ samples: s.samples.map((p, j) => (j === k ? ([Math.floor(q.x), Math.floor(q.y)] as [number, number]) : p)) }))
        },
        up() {},
      }
    }
    case 'ruler':
      return {
        move(q) {
          let x = q.x,
            y = q.y
          if (q.shift) {
            const a = (Math.round(Math.atan2(y - e.y, x - e.x) / (Math.PI / 4)) * Math.PI) / 4,
              L = Math.hypot(x - e.x, y - e.y)
            x = e.x + Math.cos(a) * L
            y = e.y + Math.sin(a) * L
          }
          pset({ ruler: [e.x, e.y, x, y] })
        },
        up(_q, m) {
          if (!m) pset({ ruler: null })
        },
      }
    case 'patch':
    case 'camove':
      return patchDown(e, t)
    case 'redeye':
      void redEyeAt(e)
      return
    case 'mageraser':
      void bucket(e, true)
      return
    case 'bucket':
      void bucket(e)
      return
    case 'gradient':
      return gradDown(e)
    case 'pen':
    case 'addpt':
    case 'delpt':
    case 'convert':
      return penDown(e, t)
    case 'freepen':
      return freepenDown(e)
    case 'type':
    case 'vtype':
      return typeDown(e, t)
    case 'pathsel':
      return pathselDown(e)
    case 'direct':
      return directDown(e)
    case 'rect':
    case 'oval':
    case 'polygon':
    case 'star':
    case 'line':
    case 'custom':
      return shapeDown(e, t)
  }
}
export function hover(e: Ptr | null) {
  ov.hover = e
  if (!e) {
    ov.brush = null
    ov.pen = null
  } else {
    polyHover(e)
    const t = toolNow()
    ov.brush = PAINTERS.includes(t) || t === 'quick' ? (resize ? ov.brush : { x: e.x, y: e.y }) : null
    ov.pen = t === 'pen' && penOpen() ? { x: e.x, y: e.y } : null
  }
  redraw()
}
export function guideAt(e: Ptr): { k: 'v' | 'h'; i: number } | null {
  const g = doc().guides,
    t = 5 / Z(),
    v = g.v.findIndex(x => Math.abs(x - e.x) < t),
    h = g.h.findIndex(y => Math.abs(y - e.y) < t)
  return v >= 0 ? { k: 'v', i: v } : h >= 0 ? { k: 'h', i: h } : null
}
export function guideDown(g: { k: 'v' | 'h'; i: number }): Drag {
  const base = doc()
  let v = NaN
  const w = (d: Doc) => ({
      ...d,
      guides: {
        ...d.guides,
        [g.k]: g.i < 0 ? [...d.guides[g.k], v] : d.guides[g.k].flatMap((q, i) => (i === g.i ? (off() ? [] : [v]) : [q])),
      },
    }),
    off = () => v < 0 || v > (g.k === 'v' ? base.w : base.h)
  return {
    move(q) {
      v = Math.round(g.k === 'v' ? q.x : q.y)
      show(w(base), [0, 0, 0, 0])
    },
    up() {
      revert([0, 0, 0, 0])
      if (!isNaN(v) && !(g.i < 0 && off())) edit(g.i < 0 ? 'New Guide' : 'Move Guide', w, { dirty: [0, 0, 0, 0] })
    },
  }
}
/** Enter: finish what's being done. Escape: drop it. */
export function confirm(): boolean {
  const m = ps().mode
  if (finishPoly(true)) return true
  if (m === 'transform') {
    B.commit()
    return true
  }
  if (m === 'crop' || m === 'pcrop') {
    cropEnd(true)
    return true
  }
  if (m === 'type') {
    typing.done()
    return true
  }
  if (penOpen()) {
    penStop()
    finishOpen()
    return true
  }
  return false
}
const finishOpen = () => finishShape()
export function escape(): boolean {
  const m = ps().mode
  if (finishPoly(false)) return true
  if (m === 'transform') {
    B.cancel()
    return true
  }
  if (m === 'crop' || m === 'pcrop') {
    ov.crop = null
    ov.quad = null
    pset({ mode: null })
    if (ps().tool === 'crop') cropStart()
    redraw()
    return true
  }
  if (m === 'type') {
    typing.done()
    return true
  }
  return penStop()
}
export { actual, caret, flatPath, invM }
