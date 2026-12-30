import { uid } from '../core/anim'
import { run as algo } from './algo/client'
import type { Adjust, AdjustKind, Blend, Doc, Gradient, Layer, Mask, Paint, RGB, Sel, Styles, SubPath } from './types'
import { active, chosen, each, find, fresh, insert, mapL, mkDoc, mkLayer, nextName, patch, put, shiftMask, walk, where } from './doc'
import { isPhone } from '../ui/platform'
import { cut, uni2, type Rect } from './gpu'
import { act, doc, edit, fail, open, openDoc, pset, ps, quiet, say, switchTo, seal } from './store'
import { bake, flat, fit, gpu, invalidate, seen } from './engine'
import { adjustJob, clearPreview, filterJob, keep, run, through } from './proc'
import { filter } from './filters'
import { defaults } from './filters/kit'
import { adjDef, mkAdjust } from './adjust'
import { redo } from './smart'
import { Surface } from './surface'
import {
  bezier,
  invM,
  toQuad,
  boxQuad,
  download,
  drawMesh,
  drawQuad,
  mapM,
  mapQuad,
  mulM,
  netOf,
  quadBox,
  roundOut,
  surfUp,
  upload,
  type Interp,
  type M3,
  type Quad,
} from './transform'
import { allSel, combine, invert, mkSel, moveSel, selSurface, surfaceSel, type Combine } from './select'
import { mapSubs, moveSubs, newPath, rasterPath } from './path'
import { own } from './patterns'

/** Everything the menus do. Each one is a step in the history. */
const box = (l: Layer): Rect | null => {
  if (l.kind === 'group') return (l.kids ?? []).reduce<Rect | null>((r, k) => uni2(r, box(k)), null)
  if (l.kind === 'fill' || l.kind === 'adjust') return null
  const b = l.pix?.box
  return b ? [b[0] + l.x, b[1] + l.y, b[2] + l.x, b[3] + l.y] : null
}
export const layerBox = box
export const docRect = (d: Doc): Rect => [0, 0, d.w, d.h]
const need = (l: Layer | undefined): l is Layer => {
  if (!l) {
    say('Pick a layer first.')
    return false
  }
  return true
}
/** The layer can take paint and filters. Text, shapes and smart objects have to be turned into pixels first. */
export function paintable(l: Layer | undefined, on: Doc['on'] = doc().on): l is Layer {
  if (!need(l)) return false
  if (on === 'mask' && l.mask) return true
  if (l.lock?.all || l.lock?.paint) {
    say('This layer is locked. Unlock it in the Layers panel.', true)
    return false
  }
  if (l.kind === 'pixel') {
    if (!l.vis) {
      say('This layer is hidden. Show it first.', true)
      return false
    }
    return true
  }
  if (l.kind === 'group') say('Pick a layer inside the group.', true)
  else if (l.kind === 'adjust' || l.kind === 'fill')
    say(l.mask ? 'Pick this layer’s mask to paint on it.' : 'This layer has no pixels to paint on.', true)
  else pset({ dlg: { k: 'raster', id: l.id } })
  return false
}
// ---- layers ----
export const newLayer = (v: Partial<Layer> = {}) => edit('New Layer', d => put(d, [mkLayer({ name: nextName(d, 'Layer'), ...v })]))
export const setLayer = (label: string, f: (l: Layer) => Layer, o: { ids?: string[]; merge?: string } = {}) =>
  edit(label, d => patch(d, o.ids ?? d.act, f), { merge: o.merge && o.merge + (o.ids ?? doc().act).join() })
export const toggleVis = (id: string, solo = false) => {
  if (!solo) return edit(find(doc().layers, id)?.vis ? 'Hide Layer' : 'Show Layer', d => patch(d, id, l => ({ ...l, vis: !l.vis })))
  const d = doc(),
    others = [...walk(d.layers)].filter(
      w => w.l.id !== id && !w.up.some(u => u.id === id) && !where(d.layers, id)!.up.some(u => u.id === w.l.id),
    ),
    any = others.some(w => w.l.vis)
  edit(any ? 'Show Only This Layer' : 'Show All Layers', d => ({
    ...d,
    layers: mapL(
      d.layers,
      others.map(w => w.l.id),
      l => ({ ...l, vis: !any }),
    ),
  }))
}
export function group() {
  const c = chosen(doc())
  edit(c.length ? 'Group Layers' : 'New Group', d => {
    const g = mkLayer({ name: nextName(d, 'Group'), kind: 'group', blend: 'pass', kids: c, open: true })
    if (!c.length) return put(d, [g])
    // the group takes the place of the top layer that goes into it
    return {
      ...d,
      layers: mapL(
        d.layers,
        c.map(l => l.id),
        l => (l.id === c[0].id ? g : null),
      ),
      act: [g.id],
    }
  })
}
export const ungroup = () =>
  edit('Ungroup Layers', d => {
    const g = chosen(d).filter(l => l.kind === 'group')
    return {
      ...d,
      layers: mapL(
        d.layers,
        g.map(l => l.id),
        l => l.kids ?? [],
      ),
      act: g.flatMap(l => l.kids!.map(k => k.id)),
    }
  })
export function dup(via: 'copy' | 'cut' | 'whole' = 'whole') {
  const d = doc(),
    l = act()
  if (!need(l)) return
  if (d.sel && l.kind === 'pixel' && via !== 'whole') {
    const p = through(l.pix ?? new Surface(4), l.x, l.y, d.sel)
    if (!p.box) return say('Nothing is selected on this layer.', true)
    return edit(via === 'cut' ? 'Layer Via Cut' : 'Layer Via Copy', d => {
      const n = mkLayer({ name: nextName(d, 'Layer'), pix: p, x: l.x, y: l.y, fx: l.fx }),
        e = via === 'cut' ? patch(d, l.id, q => ({ ...q, pix: through(q.pix!, q.x, q.y, d.sel!, true) })) : d
      return { ...put(e, [n], l.id), sel: null }
    })
  }
  edit('Duplicate Layer', d => {
    const act: string[] = []
    const layers = mapL(
      d.layers,
      chosen(d).map(l => l.id),
      l => {
        const c = fresh({ ...l, name: l.name + ' copy', lock: undefined })
        act.push(c.id)
        return [c, l]
      },
    )
    return { ...d, layers, act }
  })
}
export function del() {
  const d = doc()
  if (d.on === 'mask' && act()?.mask) return maskOp('delete')
  if (!d.act.length) return
  edit('Delete Layer', d => {
    const w = where(d.layers, d.act[0]),
      next = w && (w.list[w.i + 1] ?? w.list[w.i - 1] ?? w.up[w.up.length - 1]),
      layers = mapL(
        d.layers,
        chosen(d)
          .filter(l => !l.lock?.all)
          .map(l => l.id),
        () => null,
      )
    return { ...d, layers, act: next && find(layers, next.id) ? [next.id] : layers[0] ? [layers[0].id] : [], on: 'pix' }
  })
}
/** Drag layers somewhere else in the list. */
export function moveTo(ids: string[], at: string | null, how: 'above' | 'below' | 'in') {
  edit('Layer Order', d => {
    const m = chosen({ ...d, act: ids })
    if (at && m.some(l => l.id === at || (l.kids && find(l.kids, at)))) return d
    const rest = mapL(d.layers, ids, () => null)
    return { ...d, layers: at ? insert(rest, m, at, how) : how === 'below' ? [...rest, ...m] : [...m, ...rest] }
  })
}
export function arrange(by: 'up' | 'down' | 'top' | 'bottom') {
  edit(by === 'up' ? 'Bring Forward' : by === 'down' ? 'Send Backward' : by === 'top' ? 'Bring to Front' : 'Send to Back', d => {
    const w = d.act[0] && where(d.layers, d.act[0])
    if (!w) return d
    const c = chosen(d).filter(l => w.list.includes(l)),
      rest = w.list.filter(l => !c.includes(l)),
      i =
        by === 'top'
          ? 0
          : by === 'bottom'
            ? rest.length
            : Math.max(0, Math.min(rest.length, w.list.indexOf(c[0]) + (by === 'up' ? -1 : 1))),
      list = [...rest.slice(0, i), ...c, ...rest.slice(i)],
      p = w.up[w.up.length - 1]
    return { ...d, layers: p ? patch(d, p.id, l => ({ ...l, kids: list })).layers : list }
  })
}
export const clip = () =>
  edit(act()?.clip ? 'Release Clipping Mask' : 'Create Clipping Mask', d => {
    const on = !active(d)?.clip
    return patch(d, d.act, l => ({ ...l, clip: on }))
  })
/** Draw layers into one picture. */
function melt(d: Doc, ls: Layer[], name: string, r?: Rect): Layer | null {
  const b = r ?? ls.reduce<Rect | null>((q, l) => uni2(q, l.kind === 'fill' ? docRect(d) : box(l)), null)
  if (!b) return null
  const pad = ls.some(l => l.fx?.on || l.kids) ? 300 : 0,
    q = r ?? cut([b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad], [-d.w, -d.h, d.w * 2, d.h * 2])!,
    max = gpu().g.maxTex
  if (q[2] - q[0] > max || q[3] - q[1] > max) {
    const c = cut(q, docRect(d))
    if (!c) return null
    return mkLayer({ name, pix: bake(ls, c, d), x: c[0], y: c[1] })
  }
  return mkLayer({ name, pix: bake(ls, q, d), x: q[0], y: q[1] })
}
export function mergeDown() {
  const d = doc(),
    c = chosen(d)
  if (c.length > 1)
    return edit('Merge Layers', d => {
      const m = melt(
        d,
        c.map(l => ({ ...l, vis: true })),
        c[0].name,
      )
      if (!m) return d
      return {
        ...d,
        layers: mapL(
          d.layers,
          c.map(l => l.id),
          l => (l.id === c[0].id ? m : null),
        ),
        act: [m.id],
      }
    })
  const l = c[0]
  if (!need(l)) return
  if (l.kind === 'group')
    return edit('Merge Group', d => {
      const m = melt(d, [l], l.name)
      return m ? { ...d, layers: mapL(d.layers, l.id, () => ({ ...m, clip: l.clip })), act: [m.id] } : d
    })
  const w = where(d.layers, l.id)!,
    u = w.list[w.i + 1]
  if (!u || u.kind === 'adjust' || u.kind === 'group') return say('There’s no layer underneath to merge with.', true)
  edit('Merge Down', d => {
    const m = melt(
      d,
      [
        { ...l, clip: l.clip && !u.clip ? true : false },
        { ...u, clip: false, op: 100, blend: 'normal' },
      ],
      u.name,
      l.kind === 'adjust' || l.kind === 'fill' ? docRect(d) : undefined,
    )
    if (!m) return d
    return {
      ...d,
      layers: mapL(d.layers, [l.id, u.id], q => (q.id === l.id ? null : { ...m, clip: u.clip, op: u.op, blend: u.blend })),
      act: [m.id],
    }
  })
}
export const mergeVisible = () =>
  edit('Merge Visible', d => {
    const m = melt(
      d,
      d.layers.filter(l => l.vis),
      'Merged',
      docRect(d),
    )
    if (!m) return d
    return { ...d, layers: [m, ...d.layers.filter(l => !l.vis)], act: [m.id] }
  })
export const flatten = () =>
  edit('Flatten Image', d => {
    const px = flat({ ...d, layers: [...d.layers, mkLayer({ name: '', kind: 'fill', paint: { k: 'color', c: [1, 1, 1] } })] }),
      m = mkLayer({ name: 'Background', pix: Surface.from(px, d.w, d.h), lock: { trans: true, pos: true } })
    return { ...d, layers: [m], act: [m.id] }
  })
export const stamp = () =>
  edit('Stamp Visible', d => {
    const m = mkLayer({ name: nextName(d, 'Layer'), pix: Surface.from(flat(d), d.w, d.h) }),
      top = active(d)
    return { ...d, layers: top ? insert(d.layers, [m], where(d.layers, top.id)!.up[0]?.id ?? top.id) : [m, ...d.layers], act: [m.id] }
  })
export const rasterize = (ids = doc().act, styles = false) =>
  edit(styles ? 'Rasterize Layer Style' : 'Rasterize Layer', d => {
    const f = (l: Layer): Layer => {
      if (styles && l.fx) {
        const m = melt(d, [{ ...l, op: 100, blend: 'normal', clip: false, mask: undefined, vis: true }], l.name)
        if (m)
          return {
            ...l,
            kind: 'pixel',
            pix: m.pix,
            x: m.x,
            y: m.y,
            fx: undefined,
            fill: 100,
            text: undefined,
            shape: undefined,
            smart: undefined,
            vmask: undefined,
          }
      }
      if (l.kind === 'fill') {
        const m = melt(d, [{ ...l, op: 100, blend: 'normal', clip: false, mask: undefined, vis: true }], l.name, docRect(d))!
        return { ...l, kind: 'pixel', pix: m.pix, x: 0, y: 0, paint: undefined }
      }
      return l.kind === 'text' || l.kind === 'shape' || l.kind === 'smart'
        ? { ...l, kind: 'pixel', text: undefined, shape: undefined, smart: undefined }
        : l
    }
    return patch(d, ids, l => each(l, f))
  })
export const newFill = (
  paint: Exclude<Paint, { k: 'none' }>,
  name = paint.k === 'color' ? 'Color Fill' : paint.k === 'gradient' ? 'Gradient Fill' : 'Pattern Fill',
) => edit('New Fill Layer', d => put(d, [mkLayer({ name: nextName(d, name), kind: 'fill', paint, mask: selMask(d) })]))
/** The layout shows the settings of a new adjustment. */
export const adjustAdded = { f: () => {} }
export const newAdjust = (k: AdjustKind, v?: Record<string, any>) => {
  edit('New Adjustment Layer', d =>
    put(d, [
      mkLayer({
        name: nextName(d, adjDef(k).name),
        kind: 'adjust',
        adj: mkAdjust(k, v),
        mask: selMask(d) ?? { s: new Surface(1, new Map(), 255), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 },
        clip: ps().opt['adjust.clip'] || undefined,
      }),
    ]),
  )
  adjustAdded.f()
}
export const setAdjust = (id: string, v: Record<string, any>, merge = 'adj') =>
  edit(
    'Modify ' + adjDef(find(doc().layers, id)!.adj!.k).name,
    d => patch(d, id, l => ({ ...l, adj: { ...l.adj!, v: { ...l.adj!.v, ...v } } })),
    { merge: merge + id },
  )
export const setStyles = (fx: Styles | undefined, label = 'Layer Style', merge?: string) =>
  edit(label, d => patch(d, d.act, l => ({ ...l, fx })), { merge })
export const clipStyle: { fx: Styles | null; op?: number; fill?: number; blend?: Blend } = { fx: null }
export const copyStyle = () => {
  const l = act()
  if (l) {
    Object.assign(clipStyle, { fx: l.fx ?? { on: true }, op: l.op, fill: l.fill, blend: l.blend })
    say('Layer style copied.')
  }
}
export const pasteStyle = () => {
  if (clipStyle.fx)
    edit('Paste Layer Style', d =>
      patch(d, d.act, l => ({ ...l, fx: clipStyle.fx!, op: clipStyle.op!, fill: clipStyle.fill!, blend: clipStyle.blend! })),
    )
}
// ---- masks ----
const selMask = (d: Doc, hide = false): Mask | undefined =>
  d.sel
    ? {
        s: Surface.from(hide ? d.sel.a.map(v => 255 - v) : d.sel.a, d.w, d.h, 1, 0, 0, hide ? 255 : 0),
        x: 0,
        y: 0,
        on: true,
        linked: true,
        density: 100,
        feather: 0,
      }
    : undefined
export function maskOp(k: 'reveal' | 'hide' | 'add' | 'addhide' | 'delete' | 'apply' | 'toggle' | 'link' | 'invert') {
  const l = act()
  if (!need(l)) return
  const L = {
    reveal: 'Add Layer Mask',
    hide: 'Add Layer Mask',
    add: 'Add Layer Mask',
    addhide: 'Add Layer Mask',
    delete: 'Delete Layer Mask',
    apply: 'Apply Layer Mask',
    toggle: l.mask?.on ? 'Disable Layer Mask' : 'Enable Layer Mask',
    link: 'Link Mask',
    invert: 'Invert Mask',
  }[k]
  if (k === 'apply' && l.kind !== 'pixel') return pset({ dlg: { k: 'raster', id: l.id } })
  edit(L, d => {
    const nl = patch(d, l.id, l => {
      const m = l.mask,
        blank = (v: number): Mask => ({ s: new Surface(1, new Map(), v), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 })
      switch (k) {
        case 'reveal':
          return { ...l, mask: blank(255) }
        case 'hide':
          return { ...l, mask: blank(0) }
        case 'add':
          return { ...l, mask: selMask(d) ?? blank(255) }
        case 'addhide':
          return { ...l, mask: selMask(d, true) ?? blank(0) }
        case 'delete':
          return { ...l, mask: undefined }
        case 'toggle':
          return m ? { ...l, mask: { ...m, on: !m.on } } : l
        case 'link':
          return m ? { ...l, mask: { ...m, linked: !m.linked } } : l
        case 'invert': {
          if (!m) return l
          const t = new Map<string, Uint8Array>()
          for (const [q, a] of m.s.tiles)
            t.set(
              q,
              a.map(v => 255 - v),
            )
          return { ...l, mask: { ...m, s: new Surface(1, t, 255 - m.s.def) } }
        }
        default: {
          if (!m) return l
          const a = new Uint8Array(m.s.read(-m.x, -m.y, d.w, d.h))
          return { ...l, mask: undefined, pix: through(l.pix ?? new Surface(4), l.x, l.y, { w: d.w, h: d.h, a, box: docRect(d) }) }
        }
      }
    })
    return {
      ...nl,
      on: k === 'delete' || k === 'apply' ? 'pix' : ['add', 'reveal', 'hide', 'addhide'].includes(k) ? 'mask' : d.on,
      sel: ['add', 'addhide'].includes(k) ? null : d.sel,
    }
  })
}
export const vmaskFromPath = () => {
  const d = doc(),
    p = d.paths.find(p => p.id === d.path)
  if (p) edit('Add Vector Mask', d => patch(d, d.act, l => ({ ...l, vmask: { subs: p.subs, on: true } })))
}
export const maskSel = (l: Layer, d: Doc): Sel | null =>
  l.mask ? mkSel(d.w, d.h, new Uint8Array(l.mask.s.read(-l.mask.x, -l.mask.y, d.w, d.h))) : null
// ---- selections ----
let last: Sel | null = null
export const setSel = (label: string, s: Sel | null) => {
  const o = doc().sel
  if (o && !s) last = o
  if (o !== s) edit(label, d => ({ ...d, sel: s }), { dirty: [0, 0, 0, 0] })
}
export const pickSel = (label: string, a: Uint8Array | null, how: Combine) => {
  const d = doc()
  setSel(label, combine(d.sel, a, d.w, d.h, how))
}
export const selectAll = () => {
    const d = doc()
    setSel('Select All', allSel(d.w, d.h))
  },
  deselect = () => setSel('Deselect', null),
  reselect = () => {
    const d = doc()
    if (last && last.w === d.w && last.h === d.h) setSel('Reselect', last)
  },
  inverse = () => {
    const d = doc()
    setSel('Select Inverse', invert(d.sel, d.w, d.h))
  }
export async function modSel(k: 'grow' | 'shrink' | 'feather' | 'border' | 'smooth', r: number) {
  const d = doc()
  if (!d.sel || r <= 0) return
  try {
    const a = await algo<Uint8Array>(k, d.sel.a, d.w, d.h, r)
    setSel({ grow: 'Expand', shrink: 'Contract', feather: 'Feather', border: 'Border', smooth: 'Smooth' }[k], mkSel(d.w, d.h, a))
  } catch (e) {
    fail(e)
  }
}
/** What a layer covers, as a selection. */
export function layerSel(l: Layer, d = doc()): Uint8Array {
  if (l.kind === 'adjust') return new Uint8Array(d.w * d.h).fill(255)
  const px = flat({
      ...d,
      layers: [
        { ...l, op: 100, fill: 100, vis: true, clip: false, blend: l.kind === 'group' ? 'pass' : 'normal', fx: undefined, mask: undefined },
      ],
    }),
    a = new Uint8Array(d.w * d.h)
  for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3]
  return a
}
export const loadLayer = (id: string, how: Combine = 'new', mask = false) => {
  const d = doc(),
    l = find(d.layers, id)
  if (l) pickSel('Load Selection', mask ? (maskSel(l, d)?.a ?? null) : layerSel(l, d), how)
}
export const saveSel = (name?: string) =>
  edit('Save Selection', d =>
    d.sel ? { ...d, chans: [...d.chans, { id: uid('c'), name: name || `Alpha ${d.chans.length + 1}`, sel: d.sel }] } : d,
  )
/** The brightness of a channel as a selection (Ctrl+click on a channel). */
export const chanSel = (c: string, how: Combine = 'new') => {
  const d = doc(),
    s = d.chans.find(x => x.id === c)
  if (s) return pickSel('Load Selection', s.sel.a, how)
  const px = seen(),
    a = new Uint8Array(d.w * d.h),
    k = { r: 0, g: 1, b: 2 }[c]
  for (let i = 0; i < a.length; i++) {
    const j = i * 4
    a[i] = ((k === undefined ? 0.3 * px[j] + 0.59 * px[j + 1] + 0.11 * px[j + 2] : px[j + k]) * px[j + 3]) / 255
  }
  pickSel('Load Selection', a, how)
}
export const quickMask = () => {
  const d = doc()
  d.quick
    ? edit('Leave Quick Mask', d => ({ ...d, quick: undefined, sel: surfaceSel(d.quick!, d.w, d.h) }), { dirty: [0, 0, 0, 0] })
    : edit('Quick Mask', d => ({ ...d, quick: d.sel ? selSurface(d.sel, d.w, d.h) : new Surface(1, new Map(), 255), sel: null }), {
        dirty: [0, 0, 0, 0],
      })
}
export const pathSel = async (how: Combine = 'new', feather = 0, subs?: SubPath[]) => {
  const d = doc(),
    p = subs ?? d.paths.find(p => p.id === d.path)?.subs
  if (!p?.length) return say('Draw a path first.')
  const r = rasterPath(p, d.w, d.h),
    s = new Surface(1).write(r.x, r.y, r.w, r.h, r.a)
  let a = new Uint8Array(s.read(0, 0, d.w, d.h))
  if (feather > 0) a = await algo('feather', a, d.w, d.h, feather)
  pickSel('Make Selection', a, how)
}
export async function selPath(tol = 1) {
  const d = doc()
  if (!d.sel) return say('Select something first.')
  try {
    const o = await algo<[number, number][][]>('outline', d.sel.a, d.w, d.h),
      subs: SubPath[] = []
    for (const p of o.filter(p => p.length > 6).slice(0, 400)) subs.push({ closed: true, pts: await algo('toKnots', p, tol) })
    edit('Make Work Path', d => {
      const n = newPath('Work Path', subs)
      return { ...d, paths: [...d.paths.filter(p => p.name !== 'Work Path'), n], path: n.id, sel: null }
    })
  } catch (e) {
    fail(e)
  }
}
// ---- the clipboard ----
export const board: { pix: Surface | null; x: number; y: number; layers?: Layer[]; fresh?: boolean } = { pix: null, x: 0, y: 0 }
/** The picture on the clipboard is the one copied here, so the app's own copy (with its layers) can be used. */
export const mineClip = (_f: File) => !!board.fresh
if (typeof addEventListener === 'function')
  addEventListener('blur', () => {
    board.fresh = false
  })
export const patchAct = (d: Doc, f: (l: Layer) => Layer) => patch(d, d.act, f)
export async function copy(cutIt = false, merged = false) {
  const d = doc(),
    l = act()
  let p: Surface | null = null,
    x = 0,
    y = 0
  if (merged) {
    p = Surface.from(flat(d), d.w, d.h)
    if (d.sel) p = through(p, 0, 0, d.sel)
  } else {
    if (!need(l)) return
    if (!d.sel && !cutIt) {
      board.layers = chosen(d)
    } else board.layers = undefined
    const s = l.kind === 'pixel' ? (l.pix ?? new Surface(4)) : null
    if (s) {
      p = d.sel ? through(s, l.x, l.y, d.sel) : s
      x = l.x
      y = l.y
    } else {
      p = Surface.from(flat({ ...d, layers: [l] }), d.w, d.h)
      if (d.sel) p = through(p, 0, 0, d.sel)
    }
  }
  if (merged) board.layers = undefined
  const b = p.box
  if (!b) return say('There’s nothing here to copy.', true)
  Object.assign(board, { pix: p, x, y, fresh: true })
  if (cutIt) clear('Cut')
  try {
    const w = b[2] - b[0],
      h = b[3] - b[1],
      c = new OffscreenCanvas(w, h)
    c.getContext('2d')!.putImageData(new ImageData(p.read(b[0], b[1], w, h), w, h), 0, 0)
    const blob = await c.convertToBlob({ type: 'image/png' })
    await navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': blob })])
  } catch {
    /* the app's own clipboard still has it */
  }
}
export function paste(how: 'center' | 'place' | 'into' = 'center') {
  const d = doc(),
    p = board.pix
  if (board.layers && how !== 'into') {
    const ls = board.layers.map(fresh)
    return edit('Paste', d => put(d, ls))
  }
  if (!p?.box) return
  const b = p.box
  let x = board.x,
    y = board.y
  if (how !== 'place') {
    const t = d.sel ? d.sel.box : docRect(d)
    x = Math.round((t[0] + t[2]) / 2 - (b[0] + b[2]) / 2)
    y = Math.round((t[1] + t[3]) / 2 - (b[1] + b[3]) / 2)
  }
  edit(how === 'into' ? 'Paste Into' : 'Paste', d => ({
    ...put(d, [
      mkLayer({
        name: nextName(d, 'Layer'),
        pix: p,
        x,
        y,
        mask: how === 'into' ? selMask(d) && { ...selMask(d)!, linked: false } : undefined,
      }),
    ]),
    sel: null,
  }))
}
export function clear(label = 'Clear') {
  const d = doc(),
    l = act()
  if (d.quick || !paintable(l)) return
  if (d.on === 'mask' && l.mask) return fillWith({ k: 'color', c: ps().bg }, label)
  edit(label, d => patch(d, l.id, l => ({ ...l, pix: d.sel ? through(l.pix ?? new Surface(4), l.x, l.y, d.sel, true) : new Surface(4) })))
}
// ---- filling and stroking ----
/** Put bytes covering the document into a layer through the selection. */
function pour(d: Doc, l: Layer, make: (r: Rect) => Uint8ClampedArray, o: { op?: number; blend?: Blend; keepAlpha?: boolean } = {}): Layer {
  const gp = gpu(),
    r = d.sel ? d.sel.box : docRect(d),
    w = r[2] - r[0],
    h = r[3] - r[1],
    px = make(r),
    mask = d.on === 'mask' && l.mask
  const tmp: Doc = { ...mkDoc('', w, h), light: d.light },
    base = mask ? null : (l.pix ?? new Surface(4)).read(r[0] - l.x, r[1] - l.y, w, h),
    sel =
      d.sel &&
      (() => {
        const a = new Uint8Array(w * h)
        for (let y = 0; y < h; y++) a.set(d.sel!.a.subarray((y + r[1]) * d.w + r[0], (y + r[1]) * d.w + r[2]), y * w)
        return { w, h, a }
      })()
  const bot =
    base ??
    (() => {
      const m = mask as Mask,
        a = m.s.read(r[0] - m.x, r[1] - m.y, w, h),
        q = new Uint8ClampedArray(w * h * 4)
      for (let i = 0; i < a.length; i++) {
        q[i * 4] = q[i * 4 + 1] = q[i * 4 + 2] = a[i]
        q[i * 4 + 3] = 255
      }
      return q
    })()
  tmp.layers = [
    mkLayer({
      name: '',
      pix: Surface.from(px, w, h),
      op: o.op ?? 100,
      blend: o.blend ?? 'normal',
      clip: o.keepAlpha || !!mask || undefined,
      mask: sel ? { s: Surface.from(sel.a, w, h, 1), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 } : undefined,
    }),
    mkLayer({ name: '', pix: Surface.from(bot, w, h) }),
  ]
  const res = gp.flat(tmp)
  if (mask) {
    const a = new Uint8Array(w * h)
    for (let i = 0; i < a.length; i++) a[i] = Math.round(0.3 * res[i * 4] + 0.59 * res[i * 4 + 1] + 0.11 * res[i * 4 + 2])
    return { ...l, mask: { ...mask, s: mask.s.write(r[0] - mask.x, r[1] - mask.y, w, h, a) } }
  }
  return { ...l, pix: (l.pix ?? new Surface(4)).write(r[0] - l.x, r[1] - l.y, w, h, res) }
}
/** A color, gradient or pattern as bytes for part of the document. */
export function paintPixels(d: Doc, p: Exclude<Paint, { k: 'none' }>, r: Rect, over: Rect = docRect(d)): Uint8ClampedArray {
  const gp = gpu(),
    s = gp.paintSrc(d, p, over)
  return gp.full(() => {
    const t = gp.g.rt(r[2] - r[0], r[3] - r[1])
    gp.g.pass(
      `${s.code} uniform vec2 org; void main(){ o=S(ivec2(gl_FragCoord.xy)+ivec2(org)); }`,
      { tex: gp.white(), ...s.u, org: [r[0], r[1]] },
      t,
    )
    const b = gp.readRT(t)
    gp.g.free(t)
    return b
  })
}
export function fillWith(p: Exclude<Paint, { k: 'none' }>, label = 'Fill', o: { op?: number; blend?: Blend; keepAlpha?: boolean } = {}) {
  const d = doc(),
    l = act()
  if (d.quick) {
    const v = p.k === 'color' ? Math.round((0.3 * p.c[0] + 0.59 * p.c[1] + 0.11 * p.c[2]) * 255) : 128
    return edit(label, d => ({ ...d, quick: Surface.from(new Uint8Array(d.w * d.h).fill(v), d.w, d.h, 1, 0, 0, d.quick!.def) }), {
      dirty: [0, 0, 0, 0],
    })
  }
  if (l && d.on === 'pix' && p.k === 'color' && !d.sel && (l.kind === 'text' || l.kind === 'shape' || l.kind === 'fill'))
    return edit(label, d =>
      patch(d, l.id, l =>
        redo(
          l.kind === 'text'
            ? { ...l, text: { ...l.text!, runs: l.text!.runs.map(r => ({ ...r, s: { ...r.s, c: p.c } })) } }
            : l.kind === 'shape'
              ? { ...l, shape: { ...l.shape!, fill: p } }
              : { ...l, paint: p },
          d,
        ),
      ),
    )
  if (!paintable(l)) return
  edit(label, d => patch(d, l.id, l => pour(d, l, r => paintPixels(d, p, r), { ...o, keepAlpha: o.keepAlpha || l.lock?.trans })))
}
export const applyGradient = (
  g: Gradient,
  kind: any,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  o: { op?: number; blend?: Blend; reverse?: boolean; dither?: boolean },
) => {
  const l = act(),
    d = doc()
  const px = (r: Rect) => {
    const gp = gpu(),
      s = gp.gradSrc(g, kind, x0, y0, x1, y1, o.reverse, o.dither)
    return gp.full(() => {
      const t = gp.g.rt(r[2] - r[0], r[3] - r[1])
      gp.g.pass(
        `${s.code} uniform vec2 org; void main(){ o=S(ivec2(gl_FragCoord.xy)+ivec2(org)); }`,
        { tex: gp.white(), ...s.u, org: [r[0], r[1]] },
        t,
      )
      const b = gp.readRT(t)
      gp.g.free(t)
      return b
    })
  }
  if (d.quick) {
    const p = px(docRect(d)),
      a = new Uint8Array(d.w * d.h)
    for (let i = 0; i < a.length; i++) a[i] = Math.round(0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2])
    return edit('Gradient', d => ({ ...d, quick: Surface.from(a, d.w, d.h, 1, 0, 0, d.quick!.def) }), { dirty: [0, 0, 0, 0] })
  }
  if (paintable(l)) edit('Gradient', d => patch(d, l.id, l => pour(d, l, px, { op: o.op, blend: o.blend, keepAlpha: l.lock?.trans })))
}
/** Fill the hole from what's around it. */
export async function contentAware(o: { newLayer?: boolean; seed?: number } = {}) {
  const d = doc(),
    l = act()
  if (!d.sel) return say('Select what should be filled first.', true)
  if (!o.newLayer && !paintable(l, 'pix')) return
  const s = d.sel,
    m = Math.max(48, Math.round(Math.max(s.box[2] - s.box[0], s.box[3] - s.box[1]) * 0.9)),
    r = cut([s.box[0] - m, s.box[1] - m, s.box[2] + m, s.box[3] + m], docRect(d))!,
    w = r[2] - r[0],
    h = r[3] - r[1]
  pset({ busy: 'Filling' })
  try {
    const src = o.newLayer || !l ? seen(r) : l.pix!.read(r[0] - l.x, r[1] - l.y, w, h),
      hole = new Uint8Array(w * h),
      allow = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        hole[i] = s.a[(y + r[1]) * d.w + x + r[0]]
        allow[i] = src[i * 4 + 3] > 200 && hole[i] === 0 ? 255 : 0
      }
    const out = await algo<Uint8ClampedArray>('contentFill', src, w, h, hole, { seed: o.seed ?? 1, allow })
    if (doc().id !== d.id) return
    edit('Content-Aware Fill', d => {
      if (o.newLayer || !l) {
        const p = through(Surface.from(out, w, h), r[0], r[1], s)
        return put(d, [mkLayer({ name: nextName(d, 'Layer'), pix: p, x: r[0], y: r[1] })])
      }
      return patch(d, l.id, q => ({ ...q, pix: q.pix!.write(r[0] - q.x, r[1] - q.y, w, h, out) }))
    })
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
export async function strokeSel(size: number, pos: 'inside' | 'center' | 'outside', c: RGB, op = 100, blend: Blend = 'normal') {
  const d = doc(),
    l = act()
  if (!paintable(l)) return
  let base = d.sel
  if (!base) {
    const a = layerSel(l, d)
    base = mkSel(d.w, d.h, a)
  }
  if (!base) return
  const out = pos === 'inside' ? base.a : await algo<Uint8Array>('grow', base.a, d.w, d.h, pos === 'center' ? size / 2 : size),
    inn = pos === 'outside' ? base.a : await algo<Uint8Array>('shrink', base.a, d.w, d.h, pos === 'center' ? size / 2 : size),
    ring = mkSel(
      d.w,
      d.h,
      out.map((v, i) => Math.max(0, v - inn[i])),
    )
  if (ring)
    edit('Stroke', d => ({
      ...patch({ ...d, sel: ring }, l.id, l =>
        pour({ ...d, sel: ring }, l, r => paintPixels(d, { k: 'color', c }, r), { op, blend, keepAlpha: l.lock?.trans }),
      ),
      sel: d.sel,
    }))
}
// ---- filters and adjustments on pixels ----
export let again: { f: string; p: Record<string, any> } | null = null
export function applyFilter(id: string, p: Record<string, any>, o: { op?: number; blend?: Blend } = {}) {
  const f = filter(id)!,
    l = act(),
    d = doc()
  p = { ...defaults(f.params), ...p }
  clearPreview()
  if (!l) return
  again = { f: id, p }
  if (l.kind === 'smart' && d.on === 'pix')
    return edit(f.name, d =>
      patch(d, l.id, l =>
        redo(
          {
            ...l,
            smart: {
              ...l.smart!,
              fon: true,
              filters: [...l.smart!.filters, { id: uid('u'), f: id, p, on: true, op: (o.op ?? 1) * 100, blend: o.blend ?? 'normal' }],
              fmask: l.smart!.fmask ?? (d.sel ? selMask(d) : undefined),
            },
          },
          d,
        ),
      ),
    )
  if (!paintable(l)) return
  const r = run(d, l, filterJob(f, p, o), d.on === 'mask' ? 'mask' : 'pix')
  if (r) edit(f.name, d => patch(d, l.id, l => keep(l, r)))
}
export function applyAdjust(a: Adjust) {
  const l = act(),
    d = doc()
  clearPreview()
  if (l?.kind === 'smart' && d.on === 'pix')
    return edit(adjDef(a.k).name, d =>
      patch(d, l.id, l =>
        redo(
          {
            ...l,
            smart: {
              ...l.smart!,
              fon: true,
              filters: [...l.smart!.filters, { id: uid('u'), f: 'adjust', p: a as any, on: true, op: 100, blend: 'normal' }],
            },
          },
          d,
        ),
      ),
    )
  if (!paintable(l)) return
  const r = run(d, l, adjustJob(a), d.on === 'mask' ? 'mask' : 'pix')
  if (r) edit(adjDef(a.k).name, d => patch(d, l.id, l => keep(l, r)))
}
export async function auto(k: 'tone' | 'contrast' | 'color') {
  const l = act()
  if (!paintable(l)) return
  const b = l.pix?.box
  if (!b) return
  try {
    const px = l.pix!.read(b[0], b[1], b[2] - b[0], b[3] - b[1]),
      r: any = await algo('levels', px, { clip: 0.001, perChannel: k !== 'contrast' }),
      m = r.mid ?? [1, 1, 1],
      ch = (i: number) => [r.black[i], k === 'color' ? m[i] : 1, r.white[i], 0, 255]
    applyAdjust(mkAdjust('levels', k === 'contrast' ? { rgb: [r.black[0], 1, r.white[0], 0, 255] } : { r: ch(0), g: ch(1), b: ch(2) }))
  } catch (e) {
    fail(e)
  }
}
// ---- smart objects ----
export function toSmart() {
  const d = doc(),
    c = chosen(d)
  if (!c.length) return need(undefined)
  const b = c.reduce<Rect | null>((q, l) => uni2(q, l.kind === 'fill' || l.kind === 'adjust' ? docRect(d) : box(l)), null) ?? docRect(d),
    r = cut(b, [-d.w * 2, -d.h * 2, d.w * 3, d.h * 3])!,
    one = c.length === 1,
    top = c[0]
  edit('Convert to Smart Object', d => {
    const mv = (l: Layer): Layer => each(l, q => shiftLayer(q, -r[0], -r[1])),
      inside = mkDoc(
        top.name,
        r[2] - r[0],
        r[3] - r[1],
        one
          ? [
              mv({
                ...top,
                op: 100,
                fill: 100,
                blend: top.kind === 'group' ? top.blend : 'normal',
                mask: undefined,
                clip: undefined,
                vis: true,
                fx: undefined,
                id: uid('y'),
              }),
            ]
          : c.map(l => mv({ ...l, id: uid('y') })),
      )
    inside.inner = d.inner
    inside.pats = d.pats
    const e = { ...d, inner: { ...d.inner, [inside.id]: inside } },
      s = redo(
        mkLayer({
          name: top.name,
          kind: 'smart',
          smart: { doc: inside.id, quad: boxQuad(r), filters: [], fon: true },
          ...(one
            ? { op: top.op, blend: top.blend === 'pass' ? 'normal' : top.blend, mask: top.mask, clip: top.clip, fx: top.fx, fill: top.fill }
            : {}),
        }),
        e,
      )
    return {
      ...e,
      layers: mapL(
        d.layers,
        c.map(l => l.id),
        l => (l.id === top.id ? s : null),
      ),
      act: [s.id],
    }
  })
}
export function shiftLayer(l: Layer, dx: number, dy: number): Layer {
  return {
    ...l,
    x: l.x + dx,
    y: l.y + dy,
    mask: l.mask && (l.mask.linked ? shiftMask(l.mask, dx, dy) : l.mask),
    vmask: l.vmask && { ...l.vmask, subs: moveSubs(l.vmask.subs, dx, dy) },
    text: l.text && { ...l.text, m: [l.text.m[0], l.text.m[1], l.text.m[2], l.text.m[3], l.text.m[4] + dx, l.text.m[5] + dy] },
    shape: l.shape && {
      ...l.shape,
      subs: moveSubs(l.shape.subs, dx, dy),
      live: l.shape.live && { ...l.shape.live, x: l.shape.live.x + dx, y: l.shape.live.y + dy },
    },
    smart: l.smart && {
      ...l.smart,
      quad: l.smart.quad.map((v, i) => v + (i % 2 ? dy : dx)),
      warp: l.smart.warp?.map((v, i) => v + (i % 2 ? dy : dx)),
      fmask: l.smart.fmask && shiftMask(l.smart.fmask, dx, dy),
    },
  }
}
export const openSmart = (id = act()?.id) => {
  const d = doc(),
    l = find(d.layers, id),
    o = open()!
  if (!l?.smart) return
  const i = d.inner[l.smart.doc],
    had = ps().docs.find(x => x.of?.id === o.id && x.of.inner === i.id)
  if (had) return switchTo(had.id)
  openDoc({ ...i, name: l.name }, { id: uid('o'), of: { id: o.id, layer: l.id, inner: i.id } })
}
/** Put an edited inside document back. Every layer that shows it is redrawn. */
export function saveSmart() {
  const o = open()
  if (!o?.of) return false
  const p = ps().docs.find(x => x.id === o.of!.id)
  if (!p) return false
  const inner = { ...o.doc, sel: null, quick: undefined },
    cur = o.id
  pset(s => ({ docs: s.docs.map(x => (x.id === cur ? { ...x, saved: x.doc } : x)), cur: p.id }))
  edit('Update Smart Object', d => {
    const e = { ...d, inner: { ...d.inner, [o.of!.inner]: inner } }
    return {
      ...e,
      layers: mapL(e.layers, null, l => (l.smart?.doc === o.of!.inner ? redo(scaleTo(l, d.inner[o.of!.inner], inner), e) : l)),
    }
  })
  pset({ cur })
  invalidate(null)
  say('Updated in ' + p.doc.name + '.')
  return true
}
const scaleTo = (l: Layer, was: Doc, now: Doc): Layer =>
  was.w === now.w && was.h === now.h
    ? l
    : {
        ...l,
        smart: {
          ...l.smart!,
          quad: mapQuad(mulM(quadM(l.smart!.quad), [now.w / was.w, 0, 0, 0, now.h / was.h, 0, 0, 0, 1]), [0, 0, 1, 0, 1, 1, 0, 1]),
        },
      }
const quadM = (q: Quad) => toQuad(1, 1, q)
export const setSmart = (
  id: string,
  f: (s: NonNullable<Layer['smart']>) => NonNullable<Layer['smart']>,
  label = 'Smart Filter',
  merge?: string,
) => edit(label, d => patch(d, id, l => redo({ ...l, smart: f(l.smart!) }, d)), { merge: merge && merge + id })
export const setText = (
  id: string,
  f: (t: NonNullable<Layer['text']>) => NonNullable<Layer['text']>,
  label = 'Edit Type Layer',
  merge?: string,
) => edit(label, d => patch(d, id, l => (l.text ? redo({ ...l, text: f(l.text) }, d) : l)), { merge: merge && merge + id })
export const setShape = (
  id: string,
  f: (s: NonNullable<Layer['shape']>) => NonNullable<Layer['shape']>,
  label = 'Edit Shape',
  merge?: string,
) => edit(label, d => patch(d, id, l => (l.shape ? redo({ ...l, shape: f(l.shape) }, d) : l)), { merge: merge && merge + id })
/** On a layer without see-through parts, like the Background, the hole shows the background color. */
function backed(s: Surface, ox: number, oy: number, sel: Sel): Surface {
  const r = cut([sel.box[0] - ox, sel.box[1] - oy, sel.box[2] - ox, sel.box[3] - oy], s.box ?? [0, 0, 0, 0])
  if (!r) return s
  const w = r[2] - r[0],
    h = r[3] - r[1],
    px = s.read(r[0], r[1], w, h),
    b = ps().bg.map(v => v * 255)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = sel.a[(y + r[1] + oy) * sel.w + x + r[0] + ox] / 255
      if (k) {
        const i = (y * w + x) * 4
        for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * (1 - k) + b[c] * k)
      }
    }
  return s.write(r[0], r[1], w, h, px)
}
/** Lift the selected pixels off the layer into a layer of their own, for moving or bending just that part. */
export function lift(d: Doc): { d: Doc; id: string; base: string } | null {
  const l = active(d)
  if (!d.sel || l?.kind !== 'pixel' || !l.pix || d.on !== 'pix') return null
  const p = through(l.pix, l.x, l.y, d.sel)
  if (!p.box) return null
  const f = mkLayer({ name: '~', pix: p, x: l.x, y: l.y, op: l.op, fill: l.fill, clip: l.clip }),
    base = { ...l, pix: l.lock?.trans ? backed(l.pix, l.x, l.y, d.sel) : through(l.pix, l.x, l.y, d.sel, true) }
  return { d: { ...d, layers: mapL(d.layers, l.id, () => [f, base]) }, id: f.id, base: l.id }
}
/** Put lifted pixels back into their layer. */
export function sink(d: Doc, id: string, base: string): Doc {
  const f = find(d.layers, id),
    b = find(d.layers, base)
  if (!f || !b) return d
  return {
    ...d,
    layers: mapL(
      mapL(d.layers, id, () => null),
      base,
      l => ({ ...l, pix: over(l.pix!, l.x, l.y, f.pix!, f.x, f.y) }),
    ),
  }
}
export function over(b: Surface, bx: number, by: number, f: Surface, fx: number, fy: number): Surface {
  const r = f.box
  if (!r) return b
  const w = r[2] - r[0],
    h = r[3] - r[1],
    x0 = r[0] + fx - bx,
    y0 = r[1] + fy - by,
    s = f.read(r[0], r[1], w, h),
    t = b.read(x0, y0, w, h)
  for (let i = 0; i < s.length; i += 4) {
    const a = s[i + 3] / 255
    if (a <= 0) continue
    const B = t[i + 3] / 255,
      A = a + B * (1 - a)
    for (let k = 0; k < 3; k++) t[i + k] = (s[i + k] * a + t[i + k] * B * (1 - a)) / A
    t[i + 3] = A * 255
  }
  return b.write(x0, y0, w, h, t)
}
// ---- moving, turning, bending ----
export interface Bend {
  m?: M3
  net?: number[]
  from: Quad
  how?: Interp
}
/** A layer after a transform. `from` is the box it started as; a net bends it. */
export function transformed(l: Layer, b: Bend, d: Doc): Layer {
  if (l.kids) return { ...l, kids: l.kids.map(k => transformed(k, b, d)), mask: tMask(l, b, d) }
  const m = b.m,
    aff = m && Math.abs(m[6]) < 1e-9 && Math.abs(m[7]) < 1e-9,
    f = (x: number, y: number): [number, number] => (b.net ? inNet(b, x, y) : mapM(m!, x, y))
  if (
    aff &&
    Math.abs(m[0] - 1) < 1e-9 &&
    Math.abs(m[4] - 1) < 1e-9 &&
    Math.abs(m[1]) < 1e-9 &&
    Math.abs(m[3]) < 1e-9 &&
    Number.isInteger(m[2]) &&
    Number.isInteger(m[5])
  )
    return shiftLayer(l, m[2], m[5])
  let o: Layer = { ...l, mask: tMask(l, b, d), vmask: l.vmask && { ...l.vmask, subs: mapSubs(l.vmask.subs, f) } }
  if (l.kind === 'text' && aff) {
    const t = l.text!.m
    const n = mulM(m, [t[0], t[2], t[4], t[1], t[3], t[5], 0, 0, 1])
    return redo({ ...o, text: { ...l.text!, m: [n[0], n[3], n[1], n[4], n[2], n[5]] } }, d)
  }
  if (l.kind === 'shape') return redo({ ...o, shape: { ...l.shape!, subs: mapSubs(l.shape!.subs, f), live: undefined } }, d)
  if (l.kind === 'smart') {
    const s = l.smart!
    return redo(
      {
        ...o,
        smart: {
          ...s,
          quad: b.net || s.warp ? s.quad : mapQuad(m!, s.quad),
          warp: s.warp ? mapNet(s.warp, f) : b.net ? mapNet(netOf(s.quad), f) : undefined,
        },
      },
      d,
    )
  }
  if (l.kind === 'text') o = { ...o, kind: 'pixel', text: undefined }
  if (!l.pix?.box) return o
  const gp = gpu(),
    bx = l.pix.box,
    src = surfUp(gp, l.pix, bx),
    at: Rect = [bx[0] + l.x, bx[1] + l.y, bx[2] + l.x, bx[3] + l.y]
  const r = bendTex(src, at, b, d)
  gp.g.free(src)
  if (!r) return { ...o, pix: new Surface(4) }
  const px = download(gp, r.t)
  gp.g.free(r.t)
  return { ...o, x: r.r[0], y: r.r[1], pix: Surface.from(px, r.r[2] - r.r[0], r.r[3] - r.r[1]) }
}
const mapNet = (n: number[], f: (x: number, y: number) => [number, number]) => {
  const o: number[] = []
  for (let i = 0; i < n.length; i += 2) o.push(...f(n[i], n[i + 1]))
  return o
}
const inNet = (b: Bend, x: number, y: number) => {
  const [u, v] = mapM(invM(toQuad(1, 1, b.from)), x, y)
  return bezier(b.net!, u, v)
}
/** Draw a premultiplied picture that sits at `at` through a transform. */
export function bendTex(src: import('../engine/gl').RT, at: Rect, b: Bend, d: Doc, edge = 0) {
  const gp = gpu(),
    lim: Rect = [-d.w - 64, -d.h - 64, d.w * 2 + 64, d.h * 2 + 64],
    w = at[2] - at[0],
    h = at[3] - at[1]
  return gp.full(() => {
    if (b.net) {
      const n = 40,
        pos: number[] = []
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(...inNet(b, at[0] + (w * i) / n, at[1] + (h * j) / n))
      const r = cut(roundOut(quadBox(pos), 1 + edge), lim)
      return r && fits(r, d) && { t: drawMesh(gp, src, pos, n, n, fits(r, d)), r: fits(r, d) }
    }
    const m = mulM(b.m!, [1, 0, at[0], 0, 1, at[1], 0, 0, 1]),
      r = cut(roundOut(quadBox(mapQuad(b.m!, boxQuad(at))), 1), lim)
    return r && { t: drawQuad(gp, src, m, fits(r, d), b.how), r: fits(r, d) }
  })
}
const fits = (r: Rect, d: Doc): Rect => {
  const m = gpu().g.maxTex
  return r[2] - r[0] <= m && r[3] - r[1] <= m
    ? r
    : (cut(r, [-256, -256, Math.min(d.w + 256, m - 256), Math.min(d.h + 256, m - 256)]) ?? [0, 0, 1, 1])
}
function tMask(l: Layer, b: Bend, d: Doc): Mask | undefined {
  const m = l.mask
  if (!m || !m.linked) return m
  const bx = m.s.box
  if (!bx) return m
  const inv = m.s.def === 255,
    gp = gpu(),
    w = bx[2] - bx[0],
    h = bx[3] - bx[1],
    a = m.s.read(bx[0], bx[1], w, h),
    px = new Uint8Array(w * h * 4)
  for (let i = 0; i < a.length; i++) {
    const v = inv ? 255 - a[i] : a[i]
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255
    px[i * 4 + 3] = v
  }
  const s = upload(gp, px, w, h),
    r = bendTex(s, [bx[0] + m.x, bx[1] + m.y, bx[2] + m.x, bx[3] + m.y], b, d)
  gp.g.free(s)
  if (!r) return m
  const o = gp.readRT(r.t),
    q = new Uint8Array(o.length / 4)
  gp.g.free(r.t)
  for (let i = 0; i < q.length; i++) q[i] = inv ? 255 - o[i * 4 + 3] : o[i * 4 + 3]
  return { ...m, x: r.r[0], y: r.r[1], s: Surface.from(q, r.r[2] - r.r[0], r.r[3] - r.r[1], 1, 0, 0, m.s.def) }
}
export const turnLayer = (k: 'cw' | 'ccw' | '180' | 'h' | 'v') => {
  if (!movable()) return
  const d = doc(),
    c = chosen(d),
    b = d.sel ? d.sel.box : c.reduce<Rect | null>((q, l) => uni2(q, box(l)), null)
  if (!b) return
  const m = turnM(k, b),
    L = { cw: 'Rotate 90° Clockwise', ccw: 'Rotate 90° Counterclockwise', 180: 'Rotate 180°', h: 'Flip Horizontal', v: 'Flip Vertical' }[k]
  edit(L, d =>
    patch(
      d,
      c.map(l => l.id),
      l => transformed(l, { m, from: boxQuad(b), how: 'nearest' }, d),
    ),
  )
}
const turnM = (k: string, b: Rect): M3 => {
  let cx = (b[0] + b[2]) / 2,
    cy = (b[1] + b[3]) / 2
  if (k === 'cw' || k === 'ccw') {
    if ((b[2] - b[0] + (b[3] - b[1])) % 2) {
      cx = Math.floor(cx) + 0.0
      cy = Math.floor(cy) + 0.0
      cx += (b[0] + b[2]) % 2 ? 0.5 : 0
      cy += 0.5 * ((b[0] + b[2]) % 2)
    }
  }
  const [a, c, e, f] =
    k === 'cw' ? [0, -1, 1, 0] : k === 'ccw' ? [0, 1, -1, 0] : k === '180' ? [-1, 0, 0, -1] : k === 'h' ? [-1, 0, 0, 1] : [1, 0, 0, -1]
  return [a, c, cx - a * cx - c * cy, e, f, cy - e * cx - f * cy, 0, 0, 1]
}
/** Can these layers be moved? Selected pixels of a layer that's held in place can. On a phone the Background just turns into a normal layer. */
export function movable(): boolean {
  const d = doc(),
    c = chosen(d)
  if (!c.some(l => l.lock?.pos || l.lock?.all)) return true
  if (d.sel && c.length === 1 && c[0].kind === 'pixel' && !c[0].lock?.all) return true
  if (isPhone && c.every(l => !l.lock?.pos || (l.name === 'Background' && !l.lock.all))) {
    quiet(d =>
      patch(
        d,
        c.map(l => l.id),
        l => (l.name === 'Background' ? { ...l, lock: undefined, name: 'Layer 0' } : l),
      ),
    )
    return true
  }
  say(
    c[0].name === 'Background'
      ? 'The Background is locked in place. Click its lock in the Layers panel to move it.'
      : 'This layer is locked in place. Unlock it in the Layers panel.',
    true,
  )
  return false
}
/** Arrow keys on selected pixels: they float until something else happens, so nothing under them is lost on the way. */
let afloat: { from: Doc; dx: number; dy: number; out: Doc } | null = null
export const nudge = (dx: number, dy: number) => {
  if (!movable()) return
  const d = doc()
  if (d.sel && d.on === 'pix') {
    const f = afloat?.out === d ? { from: afloat.from, dx: afloat.dx + dx, dy: afloat.dy + dy } : { from: d, dx, dy },
      u = lift(f.from)
    if (u) {
      if (afloat?.out !== d) seal()
      edit(
        'Nudge',
        () => ({
          ...sink(
            patch(u.d, u.id, l => shiftLayer(l, f.dx, f.dy)),
            u.id,
            u.base,
          ),
          act: d.act,
          sel: moveSel(f.from.sel!, f.dx, f.dy),
        }),
        { merge: 'nudge' },
      )
      afloat = { ...f, out: doc() }
      return
    }
  }
  edit(
    'Nudge',
    d =>
      patch(
        d,
        chosen(d).map(l => l.id),
        l => each(l, q => shiftLayer(q, dx, dy)),
      ),
    { merge: 'nudge' },
  )
}
export function align(k: 'l' | 'c' | 'r' | 't' | 'm' | 'b' | 'dh' | 'dv') {
  const d = doc(),
    c = chosen(d),
    bs = c.map(box)
  const to = d.sel?.box ?? (c.length > 1 ? bs.reduce<Rect | null>((a, b) => uni2(a, b), null) : docRect(d))
  if (!to) return
  const by = new Map<string, [number, number]>()
  if (k === 'dh' || k === 'dv') {
    const i = k === 'dh' ? 0 : 1,
      s = c
        .map((l, n) => ({ l, b: bs[n]! }))
        .filter(x => x.b)
        .sort((a, b) => a.b[i] + a.b[i + 2] - b.b[i] - b.b[i + 2])
    if (s.length < 3) return say('Pick three or more layers to spread them out evenly.')
    const m = (r: Rect) => (r[i] + r[i + 2]) / 2,
      a = m(s[0].b),
      z = m(s[s.length - 1].b)
    s.forEach((x, n) => {
      const v = Math.round(a + ((z - a) * n) / (s.length - 1) - m(x.b))
      by.set(x.l.id, i ? [0, v] : [v, 0])
    })
  } else
    c.forEach((l, n) => {
      const b = bs[n]
      if (b)
        by.set(l.id, [
          k === 'l' ? to[0] - b[0] : k === 'c' ? Math.round((to[0] + to[2] - b[0] - b[2]) / 2) : k === 'r' ? to[2] - b[2] : 0,
          k === 't' ? to[1] - b[1] : k === 'm' ? Math.round((to[1] + to[3] - b[1] - b[3]) / 2) : k === 'b' ? to[3] - b[3] : 0,
        ])
    })
  edit(k[0] === 'd' ? 'Distribute Layers' : 'Align Layers', d =>
    patch(d, [...by.keys()], l => each(l, q => shiftLayer(q, ...by.get(l.id)!))),
  )
}
// ---- the whole image ----
/** Give the document a new frame: everything moves by dx, dy and the size changes. */
export function reframe(d: Doc, w: number, h: number, dx: number, dy: number): Doc {
  dx = Math.round(dx)
  dy = Math.round(dy)
  const mv = (s: Sel): Sel | null => {
    const a = new Uint8Array(w * h)
    for (let y = Math.max(0, -dy); y < s.h && y + dy < h; y++) {
      const x0 = Math.max(0, -dx),
        x1 = Math.min(s.w, w - dx)
      if (x1 > x0) a.set(s.a.subarray(y * s.w + x0, y * s.w + x1), (y + dy) * w + x0 + dx)
    }
    return mkSel(w, h, a)
  }
  return {
    ...d,
    w,
    h,
    layers: mapL(d.layers, null, l => shiftLayer(l.kids ? l : l, dx, dy)),
    sel: d.sel && mv(d.sel),
    quick: undefined,
    chans: d.chans.flatMap(c => {
      const s = mv(c.sel)
      return s ? [{ ...c, sel: s }] : []
    }),
    paths: d.paths.map(p => ({ ...p, subs: moveSubs(p.subs, dx, dy) })),
    guides: { v: d.guides.v.map(v => v + dx), h: d.guides.h.map(v => v + dy) },
  }
}
export const canvasSize = (w: number, h: number, ax: number, ay: number, c?: RGB | null) => {
  edit('Canvas Size', d => {
    const dx = Math.round((w - d.w) * ax),
      dy = Math.round((h - d.h) * ay),
      e = reframe(d, w, h, dx, dy),
      b = e.layers[e.layers.length - 1]
    if (c && b && b.kind === 'pixel' && b.lock?.pos) {
      const px = flat({ ...e, layers: [{ ...b, op: 100 }, mkLayer({ name: '', kind: 'fill', paint: { k: 'color', c } })] })
      return { ...e, layers: mapL(e.layers, b.id, l => ({ ...l, x: 0, y: 0, pix: Surface.from(px, w, h) })) }
    }
    return e
  })
  fit()
}
export function cropTo(r: Rect, o: { del?: boolean; angle?: number; w?: number; h?: number; label?: string } = {}) {
  edit(o.label ?? 'Crop', d => {
    let e = d
    if (o.angle) {
      const c = Math.cos(o.angle),
        s = Math.sin(o.angle),
        x = (r[0] + r[2]) / 2,
        y = (r[1] + r[3]) / 2,
        m: M3 = [c, -s, x - c * x + s * y, s, c, y - s * x - c * y, 0, 0, 1]
      e = { ...d, sel: null, layers: d.layers.map(l => transformed(unlock(l), { m, from: boxQuad(docRect(d)) }, d)) }
    }
    const w = Math.max(1, Math.round(r[2] - r[0])),
      h = Math.max(1, Math.round(r[3] - r[1]))
    e = reframe(e, w, h, -r[0], -r[1])
    if (o.del !== false)
      e = {
        ...e,
        layers: mapL(e.layers, null, l =>
          l.kind === 'pixel' && l.pix?.box ? { ...l, pix: trimTo(l.pix, [-l.x, -l.y, w - l.x, h - l.y]) } : l,
        ),
      }
    if (o.w && o.h && (o.w !== w || o.h !== h)) e = resized(e, o.w, o.h, 'bicubic')
    return e
  })
  fit()
}
const unlock = (l: Layer) => l
const trimTo = (s: Surface, r: Rect): Surface => {
  const b = s.box
  if (!b || (b[0] >= r[0] && b[1] >= r[1] && b[2] <= r[2] && b[3] <= r[3])) return s
  const c = cut(b, r)
  if (!c) return new Surface(4)
  return Surface.from(s.read(c[0], c[1], c[2] - c[0], c[3] - c[1]), c[2] - c[0], c[3] - c[1], 4, c[0], c[1])
}
export function perspCrop(q: Quad) {
  const w = Math.round((Math.hypot(q[2] - q[0], q[3] - q[1]) + Math.hypot(q[4] - q[6], q[5] - q[7])) / 2),
    h = Math.round((Math.hypot(q[6] - q[0], q[7] - q[1]) + Math.hypot(q[4] - q[2], q[5] - q[3])) / 2)
  if (w < 2 || h < 2) return
  edit('Perspective Crop', d => {
    const m = invM(toQuad(w, h, q)) as M3,
      e = { ...d, sel: null, layers: d.layers.map(l => transformed(l, { m, from: boxQuad(docRect(d)) }, d)) }
    return reframe(e, w, h, 0, 0)
  })
  fit()
}
function resized(d: Doc, w: number, h: number, how: Interp, styles = true): Doc {
  const kx = w / d.w,
    ky = h / d.h,
    k = Math.sqrt(kx * ky),
    m: M3 = [kx, 0, 0, 0, ky, 0, 0, 0, 1],
    big = { ...d, w: Math.max(d.w, w), h: Math.max(d.h, h) },
    from = boxQuad(docRect(d))
  const f = (l: Layer): Layer => {
    const o = transformed(l, { m, from, how }, big)
    return o
  }
  const st = (l: Layer): Layer => (styles && l.fx ? { ...l, fx: scaleFx(l.fx, k) } : l)
  const sel = (s: Sel): Sel | null => {
    const a = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      const sy = Math.min(s.h - 1, Math.floor((y + 0.5) / ky))
      for (let x = 0; x < w; x++) a[y * w + x] = s.a[sy * s.w + Math.min(s.w - 1, Math.floor((x + 0.5) / kx))]
    }
    return mkSel(w, h, a)
  }
  return {
    ...d,
    w,
    h,
    layers: d.layers.map(l => each(f(l), st)),
    sel: d.sel && sel(d.sel),
    quick: undefined,
    chans: d.chans.flatMap(c => {
      const s = sel(c.sel)
      return s ? [{ ...c, sel: s }] : []
    }),
    paths: d.paths.map(p => ({ ...p, subs: mapSubs(p.subs, (x, y) => [x * kx, y * ky]) })),
    guides: { v: d.guides.v.map(v => v * kx), h: d.guides.h.map(v => v * ky) },
  }
}
export function scaleFx(f: Styles, k: number): Styles {
  const s = (o: any) =>
    o && {
      ...o,
      ...Object.fromEntries(
        ['size', 'dist', 'soften', 'x', 'y'].filter(q => typeof o[q] === 'number').map(q => [q, Math.round(o[q] * k * 100) / 100]),
      ),
      ...(o.pat ? { pat: { ...o.pat, scale: o.pat.scale * k } } : {}),
      ...(o.texture ? { texture: { ...o.texture, scale: o.texture.scale * k } } : {}),
    }
  return Object.fromEntries(
    Object.entries(f).map(([q, v]) => [q, Array.isArray(v) ? v.map(s) : v && typeof v === 'object' ? s(v) : v]),
  ) as any
}
export const imageSize = (w: number, h: number, how: Interp, styles = true, dpi?: number) => {
  edit('Image Size', d => ({ ...(w === d.w && h === d.h ? d : resized(d, w, h, how, styles)), dpi: dpi ?? d.dpi }))
  fit()
}
export const turnImage = (k: 'cw' | 'ccw' | '180' | 'h' | 'v' | number) => {
  edit(typeof k === 'number' ? 'Rotate Canvas' : k === 'h' || k === 'v' ? 'Flip Canvas' : 'Rotate Canvas', d => {
    const swap = k === 'cw' || k === 'ccw'
    let w = d.w,
      h = d.h,
      m: M3
    if (typeof k === 'number') {
      const a = (k * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a)
      w = Math.round(Math.abs(d.w * c) + Math.abs(d.h * s))
      h = Math.round(Math.abs(d.w * s) + Math.abs(d.h * c))
      m = [c, -s, w / 2 - (c * d.w) / 2 + (s * d.h) / 2, s, c, h / 2 - (s * d.w) / 2 - (c * d.h) / 2, 0, 0, 1]
    } else {
      if (swap) {
        w = d.h
        h = d.w
      }
      m =
        k === 'cw'
          ? [0, -1, d.h, 1, 0, 0, 0, 0, 1]
          : k === 'ccw'
            ? [0, 1, 0, -1, 0, d.w, 0, 0, 1]
            : k === '180'
              ? [-1, 0, d.w, 0, -1, d.h, 0, 0, 1]
              : k === 'h'
                ? [-1, 0, d.w, 0, 1, 0, 0, 0, 1]
                : [1, 0, 0, 0, -1, d.h, 0, 0, 1]
    }
    const big = { ...d, w: Math.max(w, d.w), h: Math.max(h, d.h) }
    return {
      ...reframe({ ...d, sel: null, chans: [], guides: { v: [], h: [] } }, w, h, 0, 0),
      layers: d.layers.map(l => transformed(l, { m, from: boxQuad(docRect(d)), how: typeof k === 'number' ? 'bicubic' : 'nearest' }, big)),
      paths: d.paths.map(p => ({ ...p, subs: mapSubs(p.subs, (x, y) => mapM(m, x, y)) })),
    }
  })
  fit()
}
export function trim(by: 'clear' | 'tl' | 'br') {
  const d = doc(),
    px = seen(),
    w = d.w,
    h = d.h,
    i0 = by === 'br' ? (w * h - 1) * 4 : 0,
    off = (i: number) =>
      by === 'clear'
        ? px[i + 3] === 0
        : Math.abs(px[i] - px[i0]) + Math.abs(px[i + 1] - px[i0 + 1]) + Math.abs(px[i + 2] - px[i0 + 2]) < 8 && px[i + 3] === px[i0 + 3]
  let x0 = w,
    y0 = h,
    x1 = 0,
    y1 = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (!off((y * w + x) * 4)) {
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        if (y >= y1) y1 = y + 1
      }
  if (x1 > x0) cropTo([x0, y0, x1, y1], { label: 'Trim' })
}
export const revealAll = () => {
  const d = doc(),
    b = d.layers.reduce<Rect | null>((q, l) => uni2(q, box(l)), docRect(d))!
  cropTo(b, { del: false, label: 'Reveal All' })
}
export const cropToSel = () => {
  const s = doc().sel
  if (s) cropTo(s.box)
}
export async function contentScale(w: number, h: number, protect?: string) {
  const d = doc(),
    l = act()
  if (!paintable(l)) return
  const b = l.pix?.box
  if (!b) return
  const W = b[2] - b[0],
    H = b[3] - b[1],
    c = d.chans.find(c => c.id === protect)
  pset({ busy: 'Scaling' })
  try {
    const p =
        c &&
        (() => {
          const a = new Uint8Array(W * H)
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
              const X = x + b[0] + l.x,
                Y = y + b[1] + l.y
              if (X >= 0 && Y >= 0 && X < d.w && Y < d.h) a[y * W + x] = c.sel.a[Y * d.w + X]
            }
          return a
        })(),
      o = await algo<Uint8ClampedArray>('contentScale', l.pix!.read(b[0], b[1], W, H), W, H, w, h, { protect: p })
    edit('Content-Aware Scale', d =>
      patch(d, l.id, l => ({
        ...l,
        x: Math.round(l.x + b[0] + (W - w) / 2),
        y: Math.round(l.y + b[1] + (H - h) / 2),
        pix: Surface.from(o, w, h),
      })),
    )
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
export const definePattern = () => {
  const d = doc(),
    r = d.sel?.box ?? docRect(d),
    w = Math.min(1024, r[2] - r[0]),
    h = Math.min(1024, r[3] - r[1]),
    id = uid('q')
  own.list = [{ id, name: d.name, w, h, px: new Uint8ClampedArray(seen([r[0], r[1], r[0] + w, r[1] + h])) }, ...own.list]
  pset({ pattern: id })
  void import('./io/keep').then(k => k.saveOwn())
  say('Pattern saved. It’s in the Patterns panel.')
}
export { quiet, moveSel }
