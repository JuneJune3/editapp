import type { Doc, Layer, Sel } from './types'
import { act, doc, edit, fail, opt, ps, pset, revert, say, show } from './store'
import { flat, redraw, vis, invalidate } from './engine'
import { run as algo } from './algo/client'
import { find, mapL, mkLayer, nextName, patch, put } from './doc'
import { mkSel } from './select'
import { Surface } from './surface'
import * as O from './ops'
import type { Drag, Ptr } from './tools'

/** Select and Mask: soften, shift and clean up the edge of a selection, brush over hair, and pick what comes out. */
export const rf: {
  base: Uint8Array | null
  band: Uint8Array | null
  out: Uint8Array | null
  px: Uint8ClampedArray | null
  busy: boolean
  again: boolean
  id: string
  old: Sel | null
} = { base: null, band: null, out: null, px: null, busy: false, again: false, id: '', old: null }
export function start() {
  const d = doc(),
    l = act()
  if (ps().mode) return
  if (!l || l.kids || l.kind === 'adjust') return say('Pick a layer with a picture first.', true)
  if (!d.sel && !l.mask) return say('Select something first.', true)
  rf.old = d.sel
  rf.base = (d.sel ?? O.maskSel(l, d))?.a.slice() ?? new Uint8Array(d.w * d.h)
  rf.band = new Uint8Array(d.w * d.h)
  rf.id = l.id
  rf.px = flat({ ...d, layers: [{ ...l, op: 100, fill: 100, mask: undefined, fx: undefined, clip: false, vis: true, blend: 'normal' }] })
  rf.out = rf.base
  pset({ mode: 'refine' })
  vis.f = view
  void update()
}
export async function update() {
  if (rf.busy) {
    rf.again = true
    return
  }
  if (!rf.base) return
  rf.busy = true
  const d = doc(),
    g = (k: string, v: number) => opt('refine', k, v)
  try {
    rf.out = await algo<Uint8Array>('refineEdge', rf.px!, d.w, d.h, rf.base, {
      radius: g('radius', 0),
      smart: opt('refine', 'smart', false),
      smooth: g('smooth', 0),
      feather: g('feather', 0),
      contrast: g('contrast', 0),
      shift: g('shift', 0),
      band: rf.band!,
    })
    if (ps().mode === 'refine') {
      invalidate(null)
      redraw()
    }
  } catch (e) {
    fail(e)
  } finally {
    rf.busy = false
    if (rf.again) {
      rf.again = false
      void update()
    }
  }
}
let shown: { a: Uint8Array; s: Surface } | null = null
const surf = (d: Doc) => {
  const a = rf.out!
  if (shown?.a !== a) shown = { a, s: Surface.from(a, d.w, d.h, 1) }
  return shown.s
}
/** The picture through the selection, over whatever makes the edge easy to judge. */
function view(d: Doc): Doc {
  const l = find(d.layers, rf.id),
    v = opt('refine', 'view', 'onion')
  if (!l || !rf.out) return d
  const m = { s: surf(d), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 },
    me: Layer = { ...l, vis: true, clip: false, mask: m },
    c = (k: number[], o = 100): Layer => ({
      ...mkLayer({ name: '', id: 'rf' + k.join(), kind: 'fill', paint: { k: 'color', c: k as any } }),
      op: o,
    })
  if (v === 'overlay') return { ...d, layers: [{ ...c([1, 0.1, 0.1], 50), id: 'rfo', mask: { ...m, s: inv(d) } }, ...d.layers] }
  if (v === 'black') return { ...d, layers: [me, c([0, 0, 0])] }
  if (v === 'white') return { ...d, layers: [me, c([1, 1, 1])] }
  if (v === 'bw') return { ...d, layers: [{ ...c([1, 1, 1]), id: 'rfw', mask: m }, c([0, 0, 0])] }
  if (v === 'layers') return { ...d, layers: mapL(d.layers, l.id, () => ({ ...me, clip: l.clip })) }
  return { ...d, layers: [me, { ...l, id: 'rfb', mask: undefined, clip: false, op: 100 - opt('refine', 'onion', 50), vis: true }] }
}
let ishown: { a: Uint8Array; s: Surface } | null = null
const inv = (d: Doc) => {
  const a = rf.out!
  if (ishown?.a !== a)
    ishown = {
      a,
      s: Surface.from(
        a.map(v => 255 - v),
        d.w,
        d.h,
        1,
      ),
    }
  return ishown.s
}
export function refineDown(e: Ptr): Drag | void {
  const d = doc(),
    t = opt('refine', 'tool', 'hair'),
    R = opt('refine', 'size', 40) / 2,
    minus = e.alt !== opt('refine', 'minus', false)
  if (!rf.base) return
  let last = e
  const dab = (a: Ptr, b: Ptr) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (R * 0.3 + 0.5))),
      to = t === 'hair' ? rf.band! : rf.base!
    for (let k = 1; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n,
        y = a.y + ((b.y - a.y) * k) / n
      for (let j = Math.max(0, Math.floor(y - R)); j < Math.min(d.h, y + R); j++)
        for (let i = Math.max(0, Math.floor(x - R)); i < Math.min(d.w, x + R); i++) {
          const q = Math.max(0, Math.min(1, R - Math.hypot(i + 0.5 - x, j + 0.5 - y) + 0.5))
          if (q <= 0) continue
          const o = j * d.w + i
          to[o] = minus ? Math.min(to[o], 255 * (1 - q)) : Math.max(to[o], 255 * q)
        }
    }
    if (t === 'hair') rf.band = to.slice()
    else rf.base = to.slice()
    void update()
  }
  dab(e, e)
  return {
    move(q) {
      dab(last, q)
      last = q
    },
    up() {},
  }
}
const end = () => {
  vis.f = null
  Object.assign(rf, { base: null, band: null, px: null, id: '' })
  pset({ mode: null })
  invalidate(null)
}
export const cancel = () => {
  end()
  revert()
}
export async function commit() {
  const d = doc(),
    a = rf.out,
    id = rf.id,
    px = rf.px,
    to = opt('refine', 'to', 'sel'),
    clean = opt('refine', 'clean', false) ? opt('refine', 'cleanAmt', 100) / 100 : 0
  if (rf.busy) return void setTimeout(commit, 60)
  if (!a) return cancel()
  const s = mkSel(d.w, d.h, a),
    l = find(d.layers, id)!
  let pix: Surface | null = null
  if (clean && s && px) {
    pset({ busy: 'Cleaning the edge' })
    try {
      pix = Surface.from(await algo<Uint8ClampedArray>('decontaminate', px, d.w, d.h, a, clean), d.w, d.h)
    } catch (e) {
      fail(e)
    } finally {
      pset({ busy: null })
    }
  }
  end()
  const m = { s: Surface.from(a, d.w, d.h, 1), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 }
  const src = (q: Layer): Layer => (pix ? { ...q, kind: 'pixel', pix, x: 0, y: 0, text: undefined, shape: undefined, smart: undefined } : q)
  if (to === 'sel' && !pix) return O.setSel('Select and Mask', s)
  if (!s) return O.setSel('Select and Mask', null)
  edit('Select and Mask', d => {
    if (to === 'mask') return { ...patch(d, id, q => ({ ...src(q), mask: m })), sel: null }
    const n = mkLayer({
      name: nextName(d, 'Layer'),
      ...(to === 'layer' || to === 'sel'
        ? { pix: throughAll(pix ?? Surface.from(px!, d.w, d.h), s), x: 0, y: 0 }
        : { ...src({ ...l, id: 'x' }), id: 'k' + Date.now().toString(36), name: l.name + ' copy', mask: m, lock: undefined }),
    })
    const e = put(d, [n], id)
    return { ...e, layers: mapL(e.layers, id, q => ({ ...q, vis: false })), sel: null }
  })
}
import { through } from './proc'
const throughAll = (p: Surface, s: Sel) => through(p, 0, 0, s)
export { show }
