import { lockedFx } from '../plus/gate'
import { create } from 'zustand'
import { animated, evalProp, keyBefore, mkKey, num, setKey, sourceTime } from '../core/anim'
import { FX } from '../core/effects'
import { fitScale, layerFromAsset, mkEffect, mkLayer, pr } from '../core/factory'
import type { Comp, Ease, Layer, Prop, Props, Val } from '../core/types'
import { allProps, cloneLayer, comp, editComp, editLayers, get, importMedia, seek, selected, set, toast } from '../ui/store'

export type Kind = 'main' | 'overlay' | 'text' | 'fx' | 'audio'
export interface Sheet {
  n: string
  id?: string
  a?: string
  b?: string
}
/** Which row of tools is open: the first one, or what's behind one of its buttons. */
export type Menu = '' | 'audio' | 'text' | 'effects' | 'overlay' | '3d'
/** View state that only the mobile layout has. */
export const useM = create<{ sheet: Sheet | null; menu: Menu; full: boolean }>(() => ({ sheet: null, menu: '', full: false }))
export const open = (n: string, o: Partial<Sheet> = {}) => useM.setState({ sheet: { n, ...o } })
export const close = () => {
  useM.setState({ sheet: null })
  set({ fx: null, mask: null, tool: 'select' })
}

export const kindOf = (l: Layer): Kind =>
  l.main ? 'main' : l.type === 'audio' ? 'audio' : l.type === 'text' ? 'text' : l.type === 'adjust' ? 'fx' : 'overlay'
export const mains = (c = comp()) => c.layers.filter(l => l.main).sort((a, b) => a.in - b.in)
/** Pack layers into as few rows as possible, front-most first. */
export function lanes(c: Comp): { kind: Kind; ls: Layer[] }[] {
  const o: { kind: Kind; ls: Layer[] }[] = []
  for (const kind of ['overlay', 'text', 'fx', 'audio'] as Kind[]) {
    const rows: Layer[][] = []
    for (const l of c.layers.filter(l => kindOf(l) === kind)) {
      const r = rows.find(r => r.every(x => x.out <= l.in + 1e-4 || x.in >= l.out - 1e-4))
      if (r) r.push(l)
      else rows.push([l])
    }
    o.push(...rows.map(ls => ({ kind, ls })))
  }
  return o
}
const visualEnd = (c: Comp) => {
  let i = c.layers.length
  while (i > 0 && c.layers[i - 1].type === 'audio') i--
  return i
}
/** Drop clips on the main track at the cut nearest the playhead. */
export function addMain(ids: string[]) {
  const p = get().project,
    c = comp(),
    t = get().time,
    ms = mains(c),
    i = ms.findIndex(l => t < (l.in + l.out) / 2),
    at = i < 0 ? ms.reduce((m, l) => Math.max(m, l.out), 0) : ms[i].in,
    made: Layer[] = []
  for (const [k, id] of ids.entries()) {
    const a = p.assets[id]
    if (!a) continue
    if (a.kind === 'audio') {
      addSound(id)
      continue
    }
    const l = layerFromAsset(a, c, 0)
    l.main = true
    const d = a.kind === 'image' ? 3 : a.dur
    l.start = l.in = at - 0.001 + k * 1e-5
    l.out = l.in + d
    made.push(l)
  }
  if (!made.length) return
  // times stay exact: tidy() lays the clips end to end, ordered by start
  editComp('Add clips', c => {
    for (const l of c.layers)
      if (l.main && l.in >= at - 1e-6) {
        l.in += 0.01
        l.out += 0.01
        l.start += 0.01
      }
    c.layers.splice(visualEnd(c as Comp), 0, ...made)
  })
  set({ sel: [made[0].id] })
  seek(layerNow(made[0].id)!.in)
}
const layerNow = (id: string) => comp().layers.find(l => l.id === id)
function addOverlay(ids: string[]) {
  const p = get().project,
    c = comp(),
    t = get().time,
    made = ids
      .map(i => p.assets[i])
      .filter(a => a && a.kind !== 'audio')
      .map(a => {
        const l = layerFromAsset(a, c, t),
          s = Math.round(fitScale(c, a.w, a.h, false) * 7) / 10
        l.p.scale = pr([s, s, 100])
        if (a.kind === 'image') l.out = t + 3
        return l
      })
  ids.filter(i => p.assets[i]?.kind === 'audio').forEach(i => addSound(i))
  if (!made.length) return
  editComp('Add overlay', c => {
    c.layers.unshift(...made)
  })
  set({ sel: [made[0].id] })
}
export function addSound(id: string, t = get().time) {
  const a = get().project.assets[id]
  if (!a?.hasAudio) return toast('That file has no sound')
  const l = mkLayer('audio', comp(), { name: a.name.replace(/\.[^.]+$/, ''), asset: id, in: t, start: t, out: t + a.dur, audio: true })
  for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
  editComp('Add sound', c => {
    c.layers.push(l)
  })
  set({ sel: [l.id] })
}
export async function pick(to: 'main' | 'overlay' | 'sound', accept = to === 'sound' ? 'audio/*,video/*' : 'video/*,image/*') {
  const ids = await importMedia(undefined, false, accept)
  if (!ids?.length) return
  if (to === 'main') addMain(ids)
  else if (to === 'overlay') addOverlay(ids)
  else ids.forEach(i => addSound(i))
  return true
}
export function addLayerFor(kind: 'text' | 'shape' | 'adjust' | 'camera', o: Partial<Layer> = {}, p: Props = {}): Layer {
  const c = comp(),
    t = get().time,
    l = mkLayer(
      kind,
      c,
      {
        name: { text: 'Text', shape: 'Shape', adjust: 'Effect', camera: 'Camera' }[kind],
        ...(kind === 'camera' ? { in: 0, start: 0, out: c.dur } : { in: t, start: t, out: t + 3 }),
        ...o,
      },
      undefined,
      p,
    )
  editComp(`Add ${l.name.toLowerCase()}`, c => {
    const at =
      kind === 'adjust' ? c.layers.findIndex(x => x.type !== 'adjust' && x.type !== 'camera' && x.type !== 'text' && x.type !== 'shape') : 0
    c.layers.splice(Math.max(0, at), 0, l)
  })
  set({ sel: [l.id], keys: [] })
  return layerNow(l.id)!
}
/** Effects go on the selected clip, or become a block on the effects track. */
export function addFx(type: string): { l: string; e: string } | null {
  if (lockedFx(type)) return null
  let l = selected().find(l => !['audio', 'null', 'camera'].includes(l.type))
  const e = mkEffect(type)
  if (!l) l = addLayerFor('adjust', { effects: [e], motionBlur: true, name: FX[type].name })
  else
    editLayers('Add effect', [l.id], x => {
      x.effects.push(e)
      if (type === 'shake') x.motionBlur = true
    })
  set({ fx: e.id })
  return { l: l.id, e: e.id }
}
/** One effect of a kind per clip: filters and adjustments change it rather than stacking up. */
export function oneFx(type: string, p: Record<string, Val>) {
  const l =
    selected().find(l => !['audio', 'null', 'camera'].includes(l.type)) ??
    comp().layers.find(
      l => l.type === 'adjust' && l.effects.length === 1 && l.effects[0].type === type && l.in <= get().time && l.out > get().time,
    )
  if (!l) return void addLayerFor('adjust', { effects: [mkEffect(type, p)], start: 0, in: 0, out: Math.max(comp().dur, 0.5) })
  editLayers(
    'Look',
    [l.id],
    x => {
      const e = x.effects.find(e => e.type === type && !e.tr)
      if (e) for (const k in p) e.p[k] = { v: p[k] }
      else x.effects.push(mkEffect(type, p))
    },
    'one' + type,
  )
  set({ sel: [l.id] })
}
export const dropFx = (type: string) => {
  const l = selected()[0]
  if (l)
    editLayers('Remove look', [l.id], x => {
      x.effects = x.effects.filter(e => e.type !== type || e.tr)
    })
}

// ---- keyframes ----------------------------------------------------------
const POSE = ['pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity', 'poi']
export const poseKeys = (l: Layer) => {
  const s = new Set<number>()
  for (const [, p] of allProps(l)) for (const k of p.k ?? []) s.add(Math.round((k.t + l.start) * 1000) / 1000)
  return [...s].sort((a, b) => a - b)
}
export const keyHere = (l: Layer, t: number) => poseKeys(l).some(k => Math.abs(k - t) < 0.5 / comp().fps)
/** One tap keyframes the whole pose; a second tap on the same frame removes it. */
export function toggleKey() {
  const l = selected()[0]
  if (!l) return toast('Select a clip first')
  const t = get().time,
    lt = t - l.start,
    near = (k: { t: number }) => Math.abs(k.t - lt) < 0.5 / comp().fps
  if (keyHere(l, t))
    return editLayers('Remove keyframe', [l.id], x => {
      for (const [, p] of allProps(x as Layer))
        if (p.k?.some(near)) {
          const v = evalProp(p, lt),
            k = p.k.filter(q => !near(q))
          if (k.length) p.k = k
          else {
            p.v = v
            delete p.k
          }
        }
    })
  editLayers('Keyframe', [l.id], x => {
    for (const n of l.type === 'audio' ? ['volume'] : POSE) {
      const p = x.p[n] as Prop | undefined
      if (!p || (!x.threeD && x.type !== 'camera' && (n === 'rotX' || n === 'rotY'))) continue
      x.p[n] = setKey(p as Prop, lt, evalProp(p as Prop, lt))
    }
  })
}
/** The ease between the keyframes around the playhead. */
export function easeHere(l: Layer, t: number): Ease | null {
  const lt = t - l.start
  for (const [, p] of allProps(l))
    if (p.k && p.k.length > 1) {
      const i = Math.min(p.k.length - 2, Math.max(0, keyBefore(p.k, lt)))
      return p.k[i].e
    }
  return null
}
export const setEaseHere = (id: string, e: Ease) => {
  const t = get().time
  editLayers(
    'Curve',
    [id],
    l => {
      const lt = t - l.start
      for (const [, p] of allProps(l as Layer))
        if (p.k && p.k.length > 1) {
          const i = Math.min(p.k.length - 2, Math.max(0, keyBefore(p.k, lt)))
          p.k[i].e = [...e] as Ease
          delete p.k[i].hold
        }
    },
    'eh',
  )
}

// ---- clip actions -------------------------------------------------------
export function reverse() {
  editLayers('Reverse', get().sel, (l, _c, p) => {
    if (!l.p.speed || !l.asset) return
    const d = p.assets[l.asset].dur,
      a = sourceTime(l as Layer, l.in, d),
      b = sourceTime(l as Layer, l.out, d)
    if (animated(l.p.speed as Prop) || l.remapOn) {
      l.p.remap = { v: b, k: [mkKey(l.in - l.start, b), mkKey(l.out - l.start, a)] }
      l.remapOn = true
      return
    }
    const v = num(l.p.speed as Prop, 0, 100)
    l.p.speed = pr(-v)
    l.start = v > 0 ? l.in - (b - d) / (-v / 100) : l.in - b / (-v / 100)
  })
}
/** Insert a still of the current frame into the clip. */
export function freezeHere(len = 1) {
  const l = selected()[0],
    t = get().time
  if (!l?.p.speed || l.type === 'audio') return toast('Select a video clip first')
  if (t <= l.in || t >= l.out) return toast('Move the playhead inside the clip')
  const p = get().project,
    d = l.asset ? p.assets[l.asset].dur : p.comps[l.comp!].dur,
    s = sourceTime(l, t, d)
  editComp('Freeze frame', c => {
    const i = c.layers.findIndex(x => x.id === l.id),
      a = c.layers[i],
      raw = JSON.parse(JSON.stringify(a)) as Layer,
      f = cloneLayer(raw),
      b = cloneLayer(raw)
    a.out = t
    a.effects = a.effects.filter(e => e.tr !== 'out')
    f.effects = f.effects.filter(e => !e.tr)
    b.effects = b.effects.filter(e => e.tr !== 'in')
    f.in = t
    f.out = t + len
    f.p.remap = pr(s)
    f.remapOn = true
    b.in = t + len
    b.start += len
    b.out += len
    c.layers.splice(i, 0, b, f)
  })
}
export function detach() {
  const l = selected()[0]
  if (!l?.asset || !get().project.assets[l.asset].hasAudio) return toast('This clip has no sound')
  const a = cloneLayer(JSON.parse(JSON.stringify(l)))
  a.type = 'audio'
  a.main = undefined
  a.effects = []
  a.masks = []
  a.color = 2
  a.name = l.name + ' sound'
  for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete a.p[k]
  editComp('Extract sound', c => {
    c.layers.find(x => x.id === l.id)!.audio = false
    c.layers.push(a)
  })
  set({ sel: [a.id] })
}
export function toTrack(main: boolean) {
  editLayers(main ? 'Move to main track' : 'Move to overlay', get().sel, (l, c) => {
    if (main) {
      l.main = true
      const i = c.layers.indexOf(l)
      c.layers.splice(i, 1)
      c.layers.splice(visualEnd(c as Comp), 0, l)
    } else {
      delete l.main
      l.effects = l.effects.filter(e => !e.tr)
    }
  })
}
export function orderMain(ids: string[]) {
  editComp('Reorder clips', c => {
    ids.forEach((id, i) => {
      const l = c.layers.find(l => l.id === id)!,
        d = i * 1e4 - l.in
      l.start += d
      l.in += d
      l.out += d
    })
  })
}
export function dup() {
  const l = selected()[0]
  if (!l) return
  const n = cloneLayer(JSON.parse(JSON.stringify(l)))
  editComp('Duplicate', c => {
    const i = c.layers.findIndex(x => x.id === l.id)
    if (l.main) {
      const d = l.out - l.in - 0.001
      n.start += d
      n.in += d
      n.out += d
      n.effects = n.effects.filter(e => !e.tr)
    }
    c.layers.splice(i, 0, n)
  })
  set({ sel: [n.id] })
}
export async function replaceClip() {
  const l = selected()[0]
  if (!l) return
  const [id] = (await importMedia(undefined, false, 'video/*,image/*')) ?? []
  if (!id) return
  const a = get().project.assets[id]
  if (a.kind !== 'video' && a.kind !== 'image') return toast('Pick a video or a picture')
  const c = comp(),
    n = layerFromAsset(a, c, l.in)
  editLayers('Replace', [l.id], x => {
    x.type = a.kind as 'video' | 'image'
    x.asset = id
    x.name = n.name
    x.audio = a.hasAudio
    x.p.anchor = n.p.anchor
    if (!x.p.scale.k) x.p.scale = l.main ? n.p.scale : pr([fitScale(c, a.w, a.h, false) * 0.7, fitScale(c, a.w, a.h, false) * 0.7, 100])
    for (const k of ['speed', 'volume', 'fadeIn', 'fadeOut']) if (n.p[k]) x.p[k] ??= n.p[k]
    x.start = x.in
    x.remapOn = false
    x.p.speed = pr(100)
    if (a.kind === 'video') x.out = Math.min(x.out, x.in + a.dur)
  })
}
export const label = (l: Layer, names: Record<string, { name: string }>) =>
  l.type === 'adjust'
    ? l.effects.map(e => names[e.type]?.name).join(', ') || 'Effect'
    : l.type === 'text'
      ? l.text!.text.replace(/\n/g, ' ')
      : l.name
