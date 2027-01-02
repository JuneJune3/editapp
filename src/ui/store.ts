import { oneMore } from './streak'
import { create } from 'zustand'
import { applyPatches, enablePatches, produce, setAutoFreeze, type Patch } from 'immer'
import { FX } from '../core/effects'
import type { Comp, Effect, Ease, Key, Layer, Mask, MatteMode, Project, Prop, PropRef, Val } from '../core/types'
import { animated, evalProp, keyBefore, LINEAR, mkKey, num, setKey, sourceTime, uid } from '../core/anim'
import { fitScale, layerFromAsset, mkComp, mkEffect, mkLayer, mkProject, pr } from '../core/factory'
import { beatVelocity, buildFx, velocityKeys, type Preset, type Transition } from '../core/presets'
import { applyOps, diff, type Op } from '../cloud/ops'
import { locked, lockedFx, opened, withoutNewPlus } from '../plus/gate'
import { isPlusFx } from '../plus/list'
import { detectBeats, monoOf } from '../engine/audio'
import { closeMedia, io, probe } from '../engine/media'
import { layerSize } from '../engine/renderer'
import { desktop, idb, pickFiles } from './platform'
setAutoFreeze(true)
enablePatches() // needed to send changes to the other people in a shared project

export type Tool = 'select' | 'hand' | 'zoom' | 'rotate' | 'anchor' | 'shape' | 'pen' | 'mask' | 'text' | 'camera'
type Dialog = null | 'comp' | 'newcomp' | 'export' | 'keys' | 'about' | 'savepreset'
export interface Toast {
  id: number
  text: string
  bad?: boolean
  act?: { label: string; run: () => void }
  /** what it's about, so it can go once that's been seen */ tag?: string
}
interface S {
  view: 'home' | 'edit' | 'photo' | 'studio'
  mode: 'mobile' | 'pro' | null
  booted: boolean
  /** id in the on-device library; null for a project kept as a file */
  lib: string | null
  project: Project
  path: string | null
  saved: Project | null
  past: { p: Project; label: string }[]
  future: { p: Project; label: string }[]
  comp: string
  open: string[]
  sel: string[]
  keys: string[]
  fx: string | null
  mask: string | null
  active: PropRef | null
  time: number
  playing: boolean
  quality: number
  blur: boolean
  loop: boolean
  pps: number
  scroll: number
  twirl: Record<string, boolean>
  tool: Tool
  shape: string
  graph: boolean
  snap: boolean
  guides: boolean
  follow: boolean
  tab: 'project' | 'fx'
  dialog: Dialog
  toasts: Toast[]
  busy: string | null
  missing: string[]
  cached: number
  userPresets: Preset[]
  fonts: string[]
  clip: any
  /** Whether the web app managed to keep a copy of itself for offline use. */
  offline: 'ready' | 'no' | null
}
const first = mkProject()
export const useS = create<S>(() => ({
  view: 'home',
  mode: null,
  booted: false,
  lib: null,
  project: first,
  path: null,
  saved: first,
  past: [],
  future: [],
  comp: first.order[0],
  open: [first.order[0]],
  sel: [],
  keys: [],
  fx: null,
  mask: null,
  active: null,
  time: 0,
  playing: false,
  quality: 0.5,
  blur: true,
  loop: true,
  pps: 60,
  scroll: 0,
  twirl: {},
  tool: 'select',
  shape: 'Rectangle',
  graph: false,
  snap: true,
  guides: false,
  follow: true,
  tab: 'project',
  dialog: null,
  toasts: [],
  busy: null,
  missing: [],
  cached: 0,
  userPresets: [],
  fonts: [],
  clip: null,
  offline: null,
}))
export const get = useS.getState
export const set = useS.setState
export const comp = (s = get()): Comp => s.project.comps[s.comp]
export const layer = (id: string, s = get()) => comp(s).layers.find(l => l.id === id)
export const selected = (s = get()) => comp(s).layers.filter(l => s.sel.includes(l.id))
export const snapT = (t: number, c = comp()) => Math.round(t * c.fps) / c.fps
let tid = 0
export function toast(text: string, bad = false, act?: Toast['act'], tag?: string) {
  const id = ++tid
  set(s => ({ toasts: [...s.toasts.filter(t => t.text !== text && !(tag && t.tag === tag)).slice(-2), { id, text, bad, act, tag }] }))
  setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), bad || act ? 8000 : 3200)
}
export const untoast = (tag: string) => set(s => (s.toasts.some(t => t.tag === tag) ? { toasts: s.toasts.filter(t => t.tag !== tag) } : s))
export const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e), true)

/** Keep things that depend on each other in step after every edit. */
function tidy(c: Comp, p: Project) {
  // the main track has no gaps
  const main = c.layers.filter(l => l.main).sort((a, b) => a.in - b.in)
  let t = 0
  main.forEach((l, i) => {
    const d = t - l.in
    if (Math.abs(d) > 1e-6) {
      l.start += d
      l.in += d
      l.out += d
    }
    t = l.out
    if (!i && l.effects.some(e => e.tr === 'in')) l.effects = l.effects.filter(e => e.tr !== 'in')
    if (i === main.length - 1 && l.effects.some(e => e.tr === 'out')) l.effects = l.effects.filter(e => e.tr !== 'out')
  })
  // transitions stay glued to their cut when a clip is trimmed
  for (const l of c.layers)
    for (const e of l.effects)
      if (e.tr) {
        let lo = Infinity,
          hi = -Infinity
        for (const q of Object.values(e.p))
          if (q.k?.length) {
            lo = Math.min(lo, q.k[0].t)
            hi = Math.max(hi, q.k[q.k.length - 1].t)
          }
        const d = e.tr === 'in' ? l.in - l.start - lo : l.out - l.start - hi
        if (Number.isFinite(d) && Math.abs(d) > 1e-5)
          for (const q of Object.values(e.p))
            q.k?.forEach(k => {
              k.t += d
            })
      }
  if (c.auto) {
    const d = Math.max(0.5, ...c.layers.filter(l => l.type !== 'camera').map(l => l.out))
    if (Math.abs(d - c.dur) > 1e-6) {
      for (const l of c.layers) if (l.type === 'camera') l.out = d
      c.dur = d
      c.work = [0, d]
    }
  }
  void p
}
// ---- history ------------------------------------------------------------
let mergeKey = '',
  mergeAt = 0
/** Change the project. Calls sharing a merge key within a moment become one undo step (dragging a slider). */
export function edit(label: string, fn: (p: Project) => void, merge = '') {
  const s = get(),
    step = (d: Project) => {
      fn(d)
      const c = d.comps[s.comp]
      if (c) tidy(c, d)
    }
  const made = produce(s.project, step)
  if (made === s.project) return
  // Plus effects only go in for people who have Plus; everyone else hears why
  const next = withoutNewPlus(s.project, made, (p, f) => produce(p, f))
  if (next !== made && !diff(s.project, next).length) return
  const now = performance.now(),
    join = merge && merge === mergeKey && (now - mergeAt < 900 || document.body.classList.contains('dragging')) && s.past.length
  mergeKey = merge
  mergeAt = now
  if (!join) oneMore()
  set({ project: next, past: join ? s.past : [...s.past.slice(-199), { p: s.project, label }], future: [] })
  sendEdit?.(diff(s.project, next), s.project)
}
/** Set while a project is shared, so every change (undo and redo too) also goes to the others. */
let sendEdit: ((ops: Op[], before: Project) => void) | null = null
export const watchEdits = (f: typeof sendEdit) => {
  sendEdit = f
}
/** A change someone else made. It isn't an undo step of ours, but our undo
 *  steps get it too, so undoing our own work can't wipe out theirs. */
function take(change: (p: Project) => Project) {
  const s = get()
  let next: Project
  try {
    next = change(s.project)
  } catch {
    return
  }
  if (next === s.project) return
  const fix = (p: Project) => {
    try {
      return change(p)
    } catch {
      return p
    }
  }
  const cid = next.comps[s.comp] ? s.comp : next.order[0]
  const ids = new Set(next.comps[cid]?.layers.map(l => l.id) ?? [])
  set({
    project: next,
    comp: cid,
    open: s.open.filter(i => next.comps[i]).length ? s.open.filter(i => next.comps[i]) : [cid],
    sel: s.sel.filter(i => ids.has(i)),
    keys: [],
    past: s.past.slice(-60).map(h => ({ ...h, p: fix(h.p) })),
    future: s.future.slice(0, 60).map(h => ({ ...h, p: fix(h.p) })),
  })
  endMerge()
}
export const takeOps = (ops: Op[]) => {
  if (ops.length)
    take(p =>
      produce(p, d => {
        applyOps(d as Project, ops)
      }),
    )
}
/** The same, from version 0.2, which named layers by their place in the list. */
export const takeEdit = (patches: Patch[]) => take(p => applyPatches(p, patches))
export const endMerge = () => {
  mergeKey = ''
}
export const editComp = (label: string, fn: (c: Comp, p: Project) => void, merge = '') => {
  const id = get().comp
  edit(label, p => fn(p.comps[id], p), merge)
}
export const editLayers = (label: string, ids: string[], fn: (l: Layer, c: Comp, p: Project) => void, merge = '') =>
  editComp(
    label,
    (c, p) => {
      for (const l of c.layers) if (ids.includes(l.id) && !l.locked) fn(l, c, p)
    },
    merge,
  )
function restore(p: Project) {
  const s = get(),
    open = s.open.filter(i => p.comps[i]),
    cid = p.comps[s.comp] ? s.comp : (open[0] ?? p.order[0])
  const ids = new Set(p.comps[cid].layers.map(l => l.id))
  set({ project: p, comp: cid, open: open.length ? open : [cid], sel: s.sel.filter(i => ids.has(i)), keys: [] })
  endMerge()
}
export function undo() {
  const s = get(),
    h = s.past[s.past.length - 1]
  if (!h) return
  set({ past: s.past.slice(0, -1), future: [{ p: s.project, label: h.label }, ...s.future] })
  restore(h.p)
  sendEdit?.(diff(s.project, h.p), s.project)
}
export function redo() {
  const s = get(),
    h = s.future[0]
  if (!h) return
  set({ future: s.future.slice(1), past: [...s.past, { p: s.project, label: h.label }] })
  restore(h.p)
  sendEdit?.(diff(s.project, h.p), s.project)
}

export function loadProject(p: Project, path: string | null) {
  for (const id of Object.keys(get().project.assets))
    if (!p.assets[id]) {
      closeMedia(id)
      io.blobs.delete(id)
    }
  endMerge()
  set({
    view: 'edit',
    lib: null,
    project: p,
    saved: p,
    path,
    past: [],
    future: [],
    comp: p.order[0],
    open: [p.order[0]],
    sel: [],
    keys: [],
    fx: null,
    mask: null,
    active: null,
    time: 0,
    playing: false,
    twirl: {},
    tab: 'project',
    graph: false,
    scroll: 0,
  })
  opened.tell?.(p)
}

// ---- properties ---------------------------------------------------------
/** A setting of an effect. One that didn't exist yet when the project was made has its usual value. */
const fxProp = (e: Effect | undefined, n: string): Prop | undefined => {
  const d = e && !e.p[n] ? FX[e.type]?.params.find(q => q.id === n) : undefined
  return d ? { v: d.def as Val } : e?.p[n]
}
export function propOf(l: Layer, r: PropRef): Prop | undefined {
  return r.group === 'p'
    ? l.p[r.name]
    : r.group === 'fx'
      ? fxProp(
          l.effects.find(e => e.id === r.item),
          r.name,
        )
      : l.masks.find(m => m.id === r.item)?.p[r.name]
}
function putProp(l: Layer, r: PropRef, p: Prop) {
  if (r.group === 'p') l.p[r.name] = p
  else {
    const o = r.group === 'fx' ? l.effects.find(e => e.id === r.item) : l.masks.find(m => m.id === r.item)
    if (o) o.p[r.name] = p
  }
}
const refKey = (r: PropRef) => `${r.layer}/${r.group}/${r.item ?? ''}/${r.name}`
/** Set a value; animated properties get a keyframe at the playhead. */
export function setProp(r: PropRef, v: Val, label = 'Change value') {
  const t = get().time
  editLayers(
    label,
    [r.layer],
    l => {
      const p = propOf(l, r)
      if (p) putProp(l, r, animated(p) ? setKey(p, t - l.start, v) : { ...p, v })
    },
    refKey(r),
  )
}
export function toggleAnim(r: PropRef) {
  const t = get().time
  editLayers('Toggle animation', [r.layer], l => {
    const p = propOf(l, r)
    if (p) putProp(l, r, animated(p) ? { v: evalProp(p, t - l.start) } : { v: p.v, k: [mkKey(t - l.start, p.v)] })
  })
  set({ active: r })
}
export function toggleKey(r: PropRef) {
  const t = get().time
  editLayers('Keyframe', [r.layer], l => {
    const p = propOf(l, r)
    if (!p) return
    const lt = t - l.start,
      at = p.k?.findIndex(k => Math.abs(k.t - lt) < 1e-3) ?? -1
    if (at >= 0) {
      const k = p.k!.filter((_, i) => i !== at)
      putProp(l, r, k.length ? { ...p, k } : { v: evalProp(p, lt) })
    } else putProp(l, r, setKey(p, lt, evalProp(p, lt)))
  })
}
export function jumpKey(r: PropRef, dir: number) {
  const l = layer(r.layer),
    p = l && propOf(l, r)
  if (!l || !p?.k) return
  const lt = get().time - l.start,
    k = dir > 0 ? p.k.find(k => k.t > lt + 1e-3) : [...p.k].reverse().find(k => k.t < lt - 1e-3)
  if (k) seek(k.t + l.start)
}
export function* allProps(l: Layer): Generator<[PropRef, Prop]> {
  for (const n in l.p) yield [{ layer: l.id, group: 'p', name: n }, l.p[n]]
  for (const e of l.effects) for (const n in e.p) yield [{ layer: l.id, group: 'fx', item: e.id, name: n }, e.p[n]]
  for (const m of l.masks) for (const n in m.p) yield [{ layer: l.id, group: 'mask', item: m.id, name: n }, m.p[n]]
}
/** Run fn on every keyframe list that holds a selected key. */
function eachKeyed(label: string, ids: string[], fn: (k: Key[], l: Layer) => Key[], merge = '') {
  const want = new Set(ids)
  editComp(
    label,
    c => {
      for (const l of c.layers)
        if (!l.locked)
          for (const [r, p] of allProps(l))
            if (p.k?.some(k => want.has(k.id))) {
              const last = p.k[p.k.length - 1]
              const k = fn(p.k as Key[], l)
              putProp(l, r, k.length ? { ...p, k } : { v: last.v })
            }
    },
    merge,
  )
}
export function moveKeys(base: Map<string, number>, dt: number) {
  const f = 1 / comp().fps
  eachKeyed(
    'Move keyframes',
    [...base.keys()],
    ks => {
      const moved = ks.map(k => (base.has(k.id) ? { ...k, t: Math.round((base.get(k.id)! + dt) * 1e6) / 1e6 } : k)),
        own = moved.filter(k => base.has(k.id))
      return moved.filter(k => base.has(k.id) || !own.some(o => Math.abs(o.t - k.t) < f / 3)).sort((a, b) => a.t - b.t)
    },
    'movekeys',
  )
}
export const deleteKeys = (ids = get().keys) => {
  eachKeyed('Delete keyframes', ids, k => k.filter(x => !ids.includes(x.id)))
  set({ keys: [] })
}
export function easeKeys(e: Ease | 'hold' | 'in' | 'out', ids = get().keys) {
  eachKeyed('Ease', ids, ks =>
    ks.map((k, i) => {
      const me = ids.includes(k.id),
        next = ks[i + 1] && ids.includes(ks[i + 1].id)
      if (e === 'hold') return me ? { ...k, hold: !k.hold } : k
      if (e === 'in' || e === 'out') {
        let q: Ease = [...k.e]
        if (me && e === 'out') q = [0.33, 0, q[2], q[3]]
        if (next && e === 'in') q = [q[0], q[1], 0.67, 1]
        return { ...k, e: q }
      }
      if (e[0] === 0.33 && e[1] === 0) {
        let q: Ease = [...k.e]
        if (me) q = [0.33, 0, q[2], q[3]]
        if (next) q = [q[0], q[1], 0.67, 1]
        return { ...k, hold: undefined, e: q }
      } // easy ease touches both sides
      return me ? { ...k, hold: undefined, e: [...e] as Ease } : k
    }),
  )
}
export function setEase(r: PropRef, keyId: string, e: Ease) {
  editLayers(
    'Edit curve',
    [r.layer],
    l => {
      const p = propOf(l, r)
      if (p?.k) putProp(l, r, { ...p, k: p.k.map(k => (k.id === keyId ? { ...k, e, hold: undefined } : k)) })
    },
    'ease' + keyId,
  )
}
export function setKeyAt(r: PropRef, keyId: string, t: number, v: Val) {
  editLayers(
    'Edit keyframe',
    [r.layer],
    l => {
      const p = propOf(l, r)
      if (!p?.k) return
      const i = p.k.findIndex(k => k.id === keyId)
      if (i < 0) return
      const f = 1 / comp().fps,
        lo = i ? p.k[i - 1].t + f : -1e9,
        hi = i < p.k.length - 1 ? p.k[i + 1].t - f : 1e9
      putProp(l, r, { ...p, k: p.k.map((k, j) => (j === i ? { ...k, t: Math.max(lo, Math.min(hi, t)), v } : k)) })
    },
    'key' + keyId,
  )
}

// ---- transport ----------------------------------------------------------
export function seek(t: number) {
  const c = comp()
  set({ time: Math.max(0, Math.min(c.dur - 1 / c.fps, snapT(t, c))) })
}
export const step = (n: number) => seek(get().time + n / comp().fps)

// ---- layers -------------------------------------------------------------
export function addLayer(l: Layer, label = `Add ${l.type}`) {
  editComp(label, c => {
    const at = Math.max(
      0,
      c.layers.findIndex(x => get().sel.includes(x.id)),
    )
    c.layers.splice(at < 0 ? 0 : at, 0, l)
  })
  set({ sel: [l.id], tab: 'fx', keys: [] })
}
const nextName = (c: Comp, n: string) => {
  let i = 1
  while (c.layers.some(l => l.name === `${n} ${i}`)) i++
  return `${n} ${i}`
}
export function newLayer(kind: 'text' | 'solid' | 'adjust' | 'null' | 'camera' | 'shape', o: Partial<Layer> = {}, p = {}) {
  const c = comp(),
    t = get().time,
    names = { text: 'Text', solid: 'Solid', adjust: 'Adjustment', null: 'Null', camera: 'Camera', shape: 'Shape' }
  const l = mkLayer(
    kind,
    c,
    {
      name: nextName(c, names[kind]),
      in: kind === 'camera' ? 0 : t,
      start: kind === 'camera' ? 0 : t,
      out: kind === 'text' || kind === 'shape' ? Math.min(c.dur, t + 5) : c.dur,
      ...o,
    },
    kind === 'null' ? [100, 100] : undefined,
    p,
  )
  addLayer(l)
  return l
}
export async function importMedia(
  files?: File[] | string[],
  place = false,
  accept = 'video/*,image/*,audio/*,.mkv,.mov,.glb,.gltf,.obj,.stl',
) {
  let list: { name: string; blob?: Blob; path?: string }[]
  if (!files && desktop) files = await desktop.pickMedia()
  if (!files) files = await pickFiles(accept)
  if (typeof files[0] === 'string') list = (files as string[]).map(p => ({ path: p, name: p.split(/[\\/]/).pop()! }))
  else
    list = await Promise.all(
      (files as File[]).map(async f => {
        const path = desktop ? await desktop.pathFor(f) : ''
        return path ? { name: f.name, path } : { name: f.name, blob: f }
      }),
    )
  const ids: string[] = []
  for (const [i, f] of list.entries()) {
    set({ busy: `Importing ${i + 1} of ${list.length}` })
    try {
      const a = await probe(uid('a'), f.name, f)
      if (f.blob) await idb('media', 'readwrite', s => s.put(f.blob, a.id))
      edit('Import', p => {
        p.assets[a.id] = a
      })
      ids.push(a.id)
    } catch (e) {
      fail(e)
    }
  }
  set({ busy: null })
  if (place && ids.length) placeAssets(ids)
  return ids
}
export function placeAssets(ids: string[], t = get().time) {
  const s = get(),
    c = comp(),
    made = ids
      .map(i => s.project.assets[i])
      .filter(Boolean)
      .map(a => layerFromAsset(a, c, snapT(t)))
  if (!made.length) return
  editComp('Add to timeline', c => {
    // an untouched comp takes the length of the first clip that is longer
    if (!c.layers.length) {
      const need = Math.max(...made.map(l => l.out))
      if (need > c.dur) {
        c.dur = Math.min(need, 600)
        c.work = [0, c.dur]
      }
    }
    for (const l of made)
      if (l.type === 'audio') c.layers.push(l)
      else c.layers.unshift(l)
  })
  set({ sel: made.map(l => l.id) })
}
export async function relink(id: string) {
  const a = get().project.assets[id]
  if (!a) return
  let src: { path?: string; blob?: Blob } | null = null,
    name = a.name
  if (desktop) {
    const p = await desktop.relink(a.name)
    if (p) {
      src = { path: p }
      name = p.split(/[\\/]/).pop()!
    }
  } else {
    const [f] = await pickFiles('', false)
    if (f) {
      src = { blob: f }
      name = f.name
    }
  }
  if (!src) return
  closeMedia(id)
  io.blobs.delete(id)
  try {
    const n = await probe(id, name, src)
    if (src.blob) await idb('media', 'readwrite', s => s.put(src!.blob, id))
    if (n.kind !== a.kind) throw new Error(`“${name}” is ${n.kind}, but this item is ${a.kind}.`)
    edit('Relink', p => {
      p.assets[id] = n
    })
  } catch (e) {
    fail(e)
  }
}
export function deleteSel() {
  const s = get()
  if (s.keys.length) return deleteKeys()
  if (s.mask && s.sel.length) {
    const m = s.mask
    editLayers('Delete mask', s.sel, l => {
      l.masks = l.masks.filter(x => x.id !== m)
    })
    return set({ mask: null })
  }
  if (s.fx && s.sel.length) {
    const f = s.fx
    editLayers('Delete effect', s.sel, l => {
      l.effects = l.effects.filter(x => x.id !== f)
    })
    return set({ fx: null })
  }
  editComp('Delete layers', c => {
    const gone = new Set(c.layers.filter(l => s.sel.includes(l.id) && !l.locked).map(l => l.id))
    c.layers = c.layers.filter(l => !gone.has(l.id))
    for (const l of c.layers) {
      if (l.parent && gone.has(l.parent)) delete l.parent
      if (l.matte && gone.has(l.matte.layer)) delete l.matte
    }
  })
  set({ sel: [] })
}
/** Fresh ids everywhere so a copy never shares keyframes with its source. */
export function cloneLayer(l: Layer): Layer {
  const n: Layer = structuredClone(l)
  n.id = uid('l')
  n.effects.forEach(e => {
    e.id = uid('e')
  })
  n.masks.forEach(m => {
    m.id = uid('m')
  })
  for (const [, p] of allProps(n))
    p.k?.forEach(k => {
      k.id = uid('k')
    })
  return n
}
export function duplicate() {
  const ids: string[] = []
  editComp('Duplicate', c => {
    for (let i = c.layers.length - 1; i >= 0; i--)
      if (get().sel.includes(c.layers[i].id)) {
        const n = cloneLayer(JSON.parse(JSON.stringify(c.layers[i])))
        ids.push(n.id)
        c.layers.splice(i, 0, n)
      }
  })
  set({ sel: ids, keys: [] })
}
export function split(times = [get().time], ids = get().sel) {
  const made: string[] = []
  let n = 0
  editComp('Split', c => {
    for (const t of [...times].sort((a, b) => b - a))
      for (let i = c.layers.length - 1; i >= 0; i--) {
        const l = c.layers[i]
        if (l.locked || (ids.length ? !ids.includes(l.id) : false) || t <= l.in + 1e-3 || t >= l.out - 1e-3) continue
        const b = cloneLayer(JSON.parse(JSON.stringify(l)))
        b.in = t
        l.out = t
        l.effects = l.effects.filter(e => e.tr !== 'out')
        b.effects = b.effects.filter(e => e.tr !== 'in')
        if (l.text) {
          b.text!.animIn = 'None'
          l.text.animOut = 'None'
        }
        if (l.p.fadeOut && num(l.p.fadeOut, 0)) l.p.fadeOut = pr(0)
        if (b.p.fadeIn && num(b.p.fadeIn, 0)) b.p.fadeIn = pr(0)
        c.layers.splice(i, 0, b)
        made.push(b.id)
        n++
      }
  })
  if (made.length) set({ sel: times.length > 1 ? [...ids, ...made] : made })
  return n
}
export function trim(side: 'in' | 'out') {
  const t = get().time,
    f = 1 / comp().fps
  editLayers('Trim', get().sel, l => {
    if (side === 'in') {
      if (t < l.out - f / 2) l.in = clampIn(l, t)
    } else if (t + f > l.in + f / 2) l.out = clampOut(l, t + f)
  })
}
export function slideTo(side: 'in' | 'out') {
  const t = get().time
  editLayers('Move layer', get().sel, l => {
    const d = side === 'in' ? t - l.in : t + 1 / comp().fps - l.out
    l.start += d
    l.in += d
    l.out += d
  })
}
/** Media layers can't reveal frames that don't exist (unless speed is keyframed or remapped). */
function mediaSpan(l: Layer, p = get().project): [number, number] | null {
  const d = l.asset ? p.assets[l.asset]?.dur : l.comp ? p.comps[l.comp]?.dur : 0
  if (!d || l.type === 'image' || l.remapOn || animated(l.p.speed)) return null
  const s = Math.abs(num(l.p.speed, 0, 100)) / 100
  return s < 1e-3 ? null : [l.start, l.start + d / s]
}
export const clampIn = (l: Layer, t: number) => {
  const m = mediaSpan(l)
  return m ? Math.max(m[0], t) : t
}
export const clampOut = (l: Layer, t: number) => {
  const m = mediaSpan(l)
  return m ? Math.min(m[1], t) : t
}
export function reorder(ids: string[], to: number) {
  editComp('Reorder', c => {
    const mv = c.layers.filter(l => ids.includes(l.id))
    let at = 0
    for (let i = 0; i < to; i++) if (!ids.includes(c.layers[i]?.id)) at++
    c.layers = c.layers.filter(l => !ids.includes(l.id))
    c.layers.splice(at, 0, ...mv)
  })
}
export function nudgeOrder(d: number) {
  const c = comp(),
    i = c.layers.findIndex(l => get().sel.includes(l.id))
  if (i >= 0) reorder(get().sel, Math.max(0, Math.min(c.layers.length, d < 0 ? i - 1 : i + get().sel.length + 1)))
}
export function sequence() {
  editComp('Sequence layers', c => {
    let t: number | null = null
    for (const l of [...c.layers].reverse().filter(l => get().sel.includes(l.id))) {
      if (t !== null) {
        const d: number = t - l.in
        l.start += d
        l.in += d
        l.out += d
      }
      t = l.out
    }
    if (t && t > c.dur) {
      c.dur = t
      c.work[1] = t
    }
  })
}
export function closeGaps() {
  editComp('Close gaps', c => {
    let t = -1
    for (const l of c.layers.filter(l => get().sel.includes(l.id)).sort((a, b) => a.in - b.in)) {
      const d: number = (t < 0 ? l.in : t) - l.in
      l.start += d
      l.in += d
      l.out += d
      t = l.out
    }
  })
}
export function precompose() {
  const s = get(),
    c = comp(),
    ls = c.layers.filter(l => s.sel.includes(l.id))
  if (!ls.length) return toast('Select the layers to group first')
  const t0 = Math.min(...ls.map(l => l.in)),
    t1 = Math.max(...ls.map(l => l.out)),
    single = ls.length === 1 && ls[0].asset
  const k = mkComp({
    name: single ? ls[0].name : `Group ${s.project.order.length}`,
    w: c.w,
    h: c.h,
    fps: c.fps,
    dur: t1 - t0,
    shutter: c.shutter,
  })
  const ids = new Set(ls.map(l => l.id))
  k.layers = JSON.parse(JSON.stringify(ls))
  for (const l of k.layers) {
    l.start -= t0
    l.in -= t0
    l.out -= t0
    if (l.parent && !ids.has(l.parent)) delete l.parent
    if (l.matte && !ids.has(l.matte.layer)) delete l.matte
  }
  const outer = mkLayer('comp', c, { name: k.name, comp: k.id, start: t0, in: t0, out: t1, audio: ls.some(l => l.audio) })
  edit('Precompose', p => {
    p.comps[k.id] = k
    p.order.push(k.id)
    const q = p.comps[c.id],
      at = q.layers.findIndex(l => ids.has(l.id))
    q.layers = q.layers.filter(l => !ids.has(l.id))
    q.layers.splice(at, 0, outer)
    for (const l of q.layers) if (l.parent && ids.has(l.parent)) l.parent = outer.id
  })
  set({ sel: [outer.id], keys: [] })
}
export function openComp(id: string) {
  set(s => ({
    comp: id,
    open: s.open.includes(id) ? s.open : [...s.open, id],
    sel: [],
    keys: [],
    fx: null,
    mask: null,
    active: null,
    time: Math.min(s.time, s.project.comps[id].dur - 0.01),
    playing: false,
  }))
}
export function closeTab(id: string) {
  const s = get(),
    open = s.open.filter(x => x !== id)
  if (!open.length) return
  set({ open })
  if (s.comp === id) openComp(open[open.length - 1])
}
/** Would putting comp `inner` inside `outer` loop forever? */
function nests(p: Project, inner: string, outer: string): boolean {
  return inner === outer || p.comps[inner].layers.some(l => l.comp && nests(p, l.comp, outer))
}
export function placeComp(id: string, t = get().time) {
  const s = get(),
    k = s.project.comps[id]
  if (nests(s.project, id, s.comp)) return toast('A comp can’t be placed inside itself', true)
  addLayer(mkLayer('comp', comp(), { name: k.name, comp: id, start: t, in: t, out: t + k.dur, audio: true }, [k.w, k.h]))
}
export function removeAsset(id: string) {
  edit('Remove from project', p => {
    delete p.assets[id]
    for (const c of Object.values(p.comps)) {
      c.layers = c.layers.filter(l => l.asset !== id && l.mesh?.file !== id)
      // a solid stays when a picture on it goes
      for (const l of c.layers) for (const [k, v] of Object.entries(l.mesh?.pics ?? {})) if (v === id) delete l.mesh!.pics![k]
    }
  })
  set({ sel: [] })
}
export function removeComp(id: string) {
  const s = get()
  if (s.project.order.length < 2) return toast('A project needs at least one comp')
  edit('Delete comp', p => {
    delete p.comps[id]
    p.order = p.order.filter(x => x !== id)
    for (const c of Object.values(p.comps)) c.layers = c.layers.filter(l => l.comp !== id)
  })
  if (s.comp === id) restore(get().project)
}

// ---- effects ------------------------------------------------------------
const canFx = (l: Layer) => !['audio', 'null', 'camera'].includes(l.type)
export function addEffect(type: string, ids = get().sel) {
  const ls = comp().layers.filter(l => ids.includes(l.id) && canFx(l))
  if (!ls.length) return toast('Select a layer first, then add the effect')
  if (lockedFx(type)) return
  let last = ''
  editLayers(
    'Add effect',
    ls.map(l => l.id),
    l => {
      const e = mkEffect(type)
      last = e.id
      l.effects.push(e)
      if (type === 'shake') l.motionBlur = true
    },
  )
  set({ tab: 'fx', fx: last, sel: ls.map(l => l.id) })
}
export function applyPreset(p: Preset, ids = get().sel) {
  const ls = comp().layers.filter(l => ids.includes(l.id) && canFx(l))
  if (!ls.length) return toast('Select a layer first, then add the preset')
  if (p.fx.some(f => isPlusFx(f.type)) && locked('animation', p.name, 'p-' + p.id)) return
  editLayers(
    `Preset: ${p.name}`,
    ls.map(l => l.id),
    l => {
      l.effects.push(...buildFx(p.fx, l))
      if (p.mb) l.motionBlur = true
    },
  )
  set({ tab: 'fx' })
}
/** Set, change or remove the transition on one cut. */
export function setTransition(a: string, b: string, tr: Transition | null, dur = tr?.dur ?? 0) {
  if (tr?.plus && locked('transition', tr.name, tr.id)) return
  editComp(
    tr ? `Transition: ${tr.name}` : 'Remove transition',
    c => {
      for (const [id, side] of [
        [a, 'out'],
        [b, 'in'],
      ] as [string, 'in' | 'out'][]) {
        const l = c.layers.find(x => x.id === id)
        if (!l) continue
        l.effects = l.effects.filter(e => e.tr !== `${side}`)
        if (!tr) continue
        const f = buildFx(tr[side], l as Layer, side, Math.min(dur, (l.out - l.in) * 0.5))
        for (const e of f) {
          e.tr = side
          e.trId = tr.id
        }
        l.effects.push(...f)
        if (f.some(e => e.type === 'transform')) l.motionBlur = true
      }
    },
    'tr' + a + b,
  )
}
/** Put a transition on the cut nearest the playhead, or on the ends of the selected layers. */
export function applyTransition(tr: Transition) {
  if (tr.plus && locked('transition', tr.name, tr.id)) return
  const s = get(),
    c = comp(),
    vis = c.layers.filter(l => canFx(l) && l.type !== 'adjust' && l.type !== 'text' && l.type !== 'shape'),
    pool = s.sel.length ? vis.filter(l => s.sel.includes(l.id)) : vis
  let best: [Layer, Layer] | null = null,
    bd = 1e9
  for (const a of pool)
    for (const b of vis)
      if (a !== b && Math.abs(a.out - b.in) < 0.06) {
        const d = Math.abs(a.out - s.time)
        if (d < bd) {
          bd = d
          best = [a, b]
        }
      }
  for (const b of pool)
    for (const a of vis)
      if (a !== b && Math.abs(a.out - b.in) < 0.06) {
        const d = Math.abs(a.out - s.time)
        if (d < bd) {
          bd = d
          best = [a, b]
        }
      }
  const put = (l: Layer, side: 'in' | 'out', len: number) => {
    const f = buildFx(tr[side], l, side, Math.min(tr.dur, len * 0.5))
    for (const e of f) {
      e.tr = side
      e.trId = tr.id
    }
    l.effects = l.effects.filter(e => e.tr !== side)
    l.effects.push(...f)
    if (f.some(e => e.type === 'transform')) l.motionBlur = true
  }
  if (best) {
    const [a, b] = best
    editComp(`Transition: ${tr.name}`, k => {
      for (const l of k.layers) {
        if (l.id === a.id) put(l, 'out', l.out - l.in)
        if (l.id === b.id) put(l, 'in', l.out - l.in)
      }
    })
    seek(b.in - tr.dur)
    return
  }
  if (!pool.length || !s.sel.length) return toast('Put two clips end to end, or select a clip, then pick a transition')
  editLayers(
    `Transition: ${tr.name}`,
    pool.map(l => l.id),
    l => {
      if (tr.in.length) put(l, 'in', l.out - l.in)
      else put(l, 'out', l.out - l.in)
    },
  )
  toast('Added to the start of the clip')
}
export const editFx = (lid: string, eid: string, label: string, fn: (e: Effect, l: Layer) => void) =>
  editLayers(label, [lid], l => {
    const e = l.effects.find(x => x.id === eid)
    if (e) fn(e, l)
  })
export const editMask = (lid: string, mid: string, label: string, fn: (m: Mask) => void, merge = '') =>
  editLayers(
    label,
    [lid],
    l => {
      const m = l.masks.find(x => x.id === mid)
      if (m) fn(m)
    },
    merge,
  )
export function moveFx(lid: string, eid: string, to: number) {
  editLayers('Reorder effects', [lid], l => {
    const i = l.effects.findIndex(e => e.id === eid)
    if (i < 0) return
    const [e] = l.effects.splice(i, 1)
    l.effects.splice(to > i ? to - 1 : to, 0, e)
  })
}

// ---- velocity and beats -------------------------------------------------
/** A speed curve that would run off the end of the clip is slowed as a whole, so its shape and timing survive. */
function fitSpeed(l: Layer, p: Prop, dur: number): Prop {
  const test = { ...l, p: { ...l.p, speed: p }, remapOn: false } as Layer,
    s0 = sourceTime(test, l.in, dur),
    need = sourceTime(test, l.out, dur) - s0,
    have = dur - s0
  if (!p.k || need <= have + 0.02 || have <= 0.05) return p
  const k = have / need
  return { ...p, k: p.k.map(x => ({ ...x, v: Math.round((x.v as number) * k * 10) / 10 })) }
}
const srcDur = (l: Layer, p = get().project) => (l.asset ? p.assets[l.asset].dur : p.comps[l.comp!].dur)
export function applyVelocity(pts: [number, number][]) {
  const ls = selected().filter(l => l.p.speed)
  if (!ls.length) return toast('Select a video clip first')
  editLayers(
    'Velocity',
    ls.map(l => l.id),
    l0 => {
      const l = ls.find(x => x.id === l0.id)!
      l0.p.speed = fitSpeed(l, velocityKeys(l, pts), srcDur(l))
      l0.remapOn = false
      if (pts.length && l.type === 'video') l0.interp = 'flow'
    },
  )
}
export function beatSync() {
  const ls = selected().filter(l => l.p.speed && l.type !== 'audio')
  if (!ls.length) return toast('Select a video clip first')
  if (!comp().markers.length) return toast('Find the beats first: add your song and press “Find beats”')
  if (!velocityOnBeats(ls.map(l => l.id))) toast('No beats fall inside this clip')
}
/** Fast on every beat, slow in between, for any number of clips. Returns how many it changed. */
export function velocityOnBeats(ids: string[], fast = 420, slow = 40): number {
  const c = comp(),
    ls = c.layers.filter(l => ids.includes(l.id) && l.p.speed && l.type !== 'audio' && !l.locked),
    made = new Map(ls.map(l => [l.id, beatVelocity(l, c, fast, slow)]).filter((x): x is [string, Prop] => !!x[1]))
  if (made.size)
    editLayers('Sync speed to beats', [...made.keys()], l0 => {
      const l = ls.find(x => x.id === l0.id)!
      l0.p.speed = fitSpeed(l, made.get(l.id)!, srcDur(l))
      l0.remapOn = false
      if (l.type === 'video') l0.interp = 'flow'
    })
  return made.size
}
export function splitAtBeats() {
  if (!comp().markers.length) return toast('Find the beats first: add your song and press “Find beats”')
  if (!get().sel.length) return toast('Select the clip to cut first')
  const n = split(comp().markers.map(m => snapT(m.t)))
  toast(n ? `Made ${n} cuts on the beat` : 'No beats fall inside this clip')
}
export async function findBeats(mode: 'beats' | 'hits' = 'beats') {
  const s = get(),
    c = comp(),
    snd = (l: Layer) => !!l.asset && !!s.project.assets[l.asset]?.hasAudio,
    l =
      selected().find(l => l.type === 'audio') ??
      c.layers.find(l => l.type === 'audio' && l.audio) ??
      selected().find(snd) ??
      c.layers.find(snd)
  if (!l) return toast('Add a song to the timeline first')
  const a = s.project.assets[l.asset!],
    from = Math.max(0, sourceTime(l, l.in, a.dur)),
    to = Math.min(a.dur, sourceTime(l, l.out, a.dur), from + 600)
  set({ busy: 'Listening for beats' })
  await new Promise(r => setTimeout(r, 30))
  try {
    const r = detectBeats(await monoOf(a, from, to)),
      list = mode === 'beats' ? r.beats : r.hits,
      k = Math.abs(num(l.p.speed, 0, 100)) / 100 || 1
    if (!list.length) return toast('No clear beat was found in this audio')
    editComp('Beat markers', c => {
      c.markers = [
        ...c.markers.filter(m => m.kind === 'user'),
        ...list.map(t => ({ t: l.in + t / k, kind: 'beat' as const })).filter(m => m.t < Math.min(l.out, c.dur)),
      ].sort((x, y) => x.t - y.t)
    })
    toast(mode === 'beats' ? `Found ${list.length} beats at ${Math.round(r.bpm * k)} BPM` : `Marked ${list.length} hits`)
    return r
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
export function addMarker(t = get().time) {
  editComp('Marker', c => {
    const i = c.markers.findIndex(m => Math.abs(m.t - t) < 0.5 / c.fps)
    if (i >= 0) c.markers.splice(i, 1)
    else {
      c.markers.push({ t, kind: 'user' })
      c.markers.sort((a, b) => a.t - b.t)
    }
  })
}
/** Constant speed; the layer keeps its content, so it gets longer or shorter. */
export function setSpeed(id: string, v: number) {
  editLayers(
    'Speed',
    [id],
    (l, _c, p) => {
      const old = num(l.p.speed, 0, 100),
        d = l.asset ? p.assets[l.asset].dur : p.comps[l.comp!].dur
      const s0 = sourceTime(l as Layer, l.in, d),
        len = ((l.out - l.in) * Math.abs(old)) / Math.max(1, Math.abs(v))
      l.p.speed = pr(v)
      l.remapOn = false
      l.out = l.in + len
      const src = v < 0 ? (old < 0 ? s0 : s0 + (len * Math.abs(v)) / 100) : old < 0 ? s0 - (len * Math.abs(v)) / 100 : s0
      l.start = v < 0 ? l.in - (src - d) / (v / 100) : l.in - src / (v / 100)
    },
    'speed' + id,
  )
}
export function toggleRemap(id: string) {
  editLayers('Time remap', [id], (l, _c, p) => {
    if (l.remapOn) {
      l.remapOn = false
      return
    }
    const d = l.asset ? p.assets[l.asset].dur : p.comps[l.comp!].dur,
      a = sourceTime(l as Layer, l.in, d),
      b = sourceTime(l as Layer, l.out, d)
    l.p.remap = { v: a, k: [mkKey(l.in - l.start, a), mkKey(l.out - l.start, b)] }
    l.remapOn = true
  })
  set({ active: { layer: id, group: 'p', name: 'remap' } })
}
export function freeze() {
  const t = get().time
  editLayers('Freeze frame', get().sel, (l, _c, p) => {
    if (!l.p.speed) return
    const d = l.asset ? p.assets[l.asset].dur : p.comps[l.comp!].dur,
      s = sourceTime(l as Layer, t, d)
    l.p.remap = pr(s)
    l.remapOn = true
  })
}

// ---- clipboard ----------------------------------------------------------
export function copy() {
  const s = get()
  if (s.keys.length) {
    const out: { r: PropRef; type?: string; k: Key[] }[] = []
    let t0 = 1e9
    for (const l of comp().layers)
      for (const [r, p] of allProps(l)) {
        const k = p.k?.filter(k => s.keys.includes(k.id))
        if (k?.length) {
          out.push({ r, type: r.group === 'fx' ? l.effects.find(e => e.id === r.item)!.type : undefined, k })
          t0 = Math.min(t0, k[0].t)
        }
      }
    return set({ clip: { kind: 'keys', t0, items: out } })
  }
  if (s.fx) {
    const e = selected()[0]?.effects.find(e => e.id === s.fx)
    if (e) return set({ clip: { kind: 'fx', in: selected()[0].in - selected()[0].start, items: [e] } })
  }
  const ls = selected()
  if (ls.length) set({ clip: { kind: 'layers', items: ls } })
}
export function copyEffects() {
  const l = selected()[0]
  if (!l?.effects.length) return toast('This layer has no effects to copy')
  set({ clip: { kind: 'fx', in: l.in - l.start, items: l.effects } })
  toast('Effects copied. Select other layers and paste.')
}
export function paste() {
  const s = get(),
    c = s.clip
  if (!c) return
  if (c.kind === 'layers') {
    const map = new Map<string, string>(),
      n = (c.items as Layer[]).map(l => {
        const k = cloneLayer(l)
        map.set(l.id, k.id)
        return k
      }),
      have = new Set(comp().layers.map(l => l.id))
    for (const l of n) {
      if (l.parent) {
        const q = map.get(l.parent) ?? (have.has(l.parent) ? l.parent : undefined)
        if (q) l.parent = q
        else delete l.parent
      }
      if (l.matte) {
        const q = map.get(l.matte.layer) ?? (have.has(l.matte.layer) ? l.matte.layer : undefined)
        if (q) l.matte.layer = q
        else delete l.matte
      }
    }
    const ok = n.filter(
      l =>
        (!l.asset || s.project.assets[l.asset]) &&
        (!l.mesh?.file || s.project.assets[l.mesh.file]) &&
        (!l.comp || (s.project.comps[l.comp] && !nests(s.project, l.comp, s.comp))),
    )
    editComp('Paste', k => {
      const at = Math.max(
        0,
        k.layers.findIndex(l => s.sel.includes(l.id)),
      )
      k.layers.splice(at, 0, ...ok)
    })
    return set({ sel: ok.map(l => l.id) })
  }
  if (!s.sel.length) return toast('Select a layer to paste onto')
  if (c.kind === 'fx')
    return editLayers('Paste effects', s.sel, l => {
      if (!canFx(l as Layer)) return
      const d = l.in - l.start - c.in
      for (const e of c.items as Effect[]) {
        const n: Effect = structuredClone(e)
        n.id = uid('e')
        for (const p of Object.values(n.p))
          p.k?.forEach(k => {
            k.id = uid('k')
            k.t += d
          })
        l.effects.push(n)
      }
    })
  editLayers('Paste keyframes', s.sel, l => {
    const at = s.time - l.start
    for (const it of c.items as { r: PropRef; type?: string; k: Key[] }[]) {
      const r = { ...it.r, layer: l.id }
      if (r.group === 'fx') {
        let e = l.effects.find(e => e.id === r.item) ?? l.effects.find(e => e.type === it.type)
        if (!e) {
          e = mkEffect(it.type!)
          l.effects.push(e)
        }
        r.item = e.id
      }
      let p = propOf(l as Layer, r)
      if (!p) continue
      p = JSON.parse(JSON.stringify(p)) as Prop
      for (const k of it.k) {
        const t = at + k.t - c.t0,
          list: Key[] = (p.k ?? []).filter(x => Math.abs(x.t - t) > 1e-3),
          i: number = keyBefore(list, t)
        list.splice(i + 1, 0, { ...k, id: uid('k'), e: [...(k.e ?? LINEAR)] as Ease, t })
        p = { ...p, k: list }
      }
      putProp(l as Layer, r, p)
    }
  })
}

/** Change a comp's size and settings, keeping everything centred. */
export function resizeComp(k: Comp, v: Partial<Pick<Comp, 'name' | 'w' | 'h' | 'fps' | 'dur' | 'bg' | 'shutter'>>, p?: Project) {
  const w = v.w ?? k.w,
    h = v.h ?? k.h,
    dx = (w - k.w) / 2,
    dy = (h - k.h) / 2
  if (dx || dy)
    for (const l of k.layers) {
      if (p && l.main && l.p.scale && !l.p.scale.k) {
        const [a, b] = layerSize(p, k, l as Layer),
          r = fitScale({ ...k, w, h } as Comp, a, b, true) / fitScale(k as Comp, a, b, true),
          q = l.p.scale.v as number[]
        l.p.scale = pr([q[0] * r, q[1] * r, q[2] ?? 100])
      }
      if (!l.p.pos || l.parent) continue
      const q = l.p.pos,
        mv = (a: any) => [a[0] + dx, a[1] + dy, a[2] ?? 0]
      l.p.pos = q.k ? { v: q.v, k: q.k.map(x => ({ ...x, v: mv(x.v) })) } : { v: mv(q.v) }
      if (l.p.poi) {
        const o = l.p.poi
        l.p.poi = o.k ? { v: o.v, k: o.k.map(x => ({ ...x, v: mv(x.v) })) } : { v: mv(o.v) }
      }
      if (['text', 'shape', 'adjust'].includes(l.type)) {
        const a = l.p.anchor.v as number[]
        l.p.anchor = { v: [a[0] + dx, a[1] + dy, 0] }
      }
    }
  const full = Math.abs(k.work[1] - k.dur) < 1e-3,
    dur = v.dur ?? k.dur
  Object.assign(k, v)
  k.work = [Math.min(k.work[0], dur - 0.1), full ? dur : Math.min(k.work[1], dur)]
}
// ---- misc ---------------------------------------------------------------
export const setParent = (id: string, parent?: string) => {
  const c = comp()
  for (let p = parent; p; p = c.layers.find(l => l.id === p)?.parent) if (p === id) return toast('That would make a loop', true)
  editLayers('Parent', [id], l => {
    if (parent) l.parent = parent
    else delete l.parent
  })
}
export const setMatte = (id: string, m?: string, mode: MatteMode = 'alpha') =>
  editComp('Track matte', c => {
    const l = c.layers.find(l => l.id === id)
    if (!l) return
    if (!m) {
      delete l.matte
      return
    }
    l.matte = { layer: m, mode }
    const k = c.layers.find(l => l.id === m)
    if (k) k.visible = false
  })
export function fit(cover: boolean) {
  const p = get().project
  editLayers(cover ? 'Fill frame' : 'Fit to frame', get().sel, (l, c) => {
    if (!l.p.scale || l.type === 'text' || l.type === 'shape') return
    const [w, h] = layerSize(p, c as Comp, l as Layer),
      s = fitScale(c as Comp, w, h, cover)
    l.p.scale = pr([s, s, 100])
    l.p.pos = pr([c.w / 2, c.h / 2, 0])
    l.p.anchor = pr([w / 2, h / 2, 0])
  })
}
export function toggle3D() {
  editLayers('3D layer', get().sel, l => {
    if (!['audio', 'camera', 'adjust', 'mesh'].includes(l.type)) l.threeD = !l.threeD
  })
}
