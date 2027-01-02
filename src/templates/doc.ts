import { sourceTime } from '../core/anim'
import { soundId } from '../sounds/id'
import { assetsOf, SIDES } from '../core/mesh'
import type { Asset, Comp, Layer, Project } from '../core/types'

/** What whoever makes a template decides: what each spot is called, and which words stay as they are. */
export interface Choices {
  names?: Record<string, string>
  fixed?: string[]
}
/** The words people get to change: the texts on the main timeline that aren't locked, in the order they show up. */
export const wordsOf = (c: Comp, all = false) =>
  c.layers
    .filter(l => l.type === 'text' && !l.locked && (all || !l.fixed))
    .sort((a, b) => a.in - b.in || c.layers.indexOf(b) - c.layers.indexOf(a))
    .slice(0, 24)

/** The same for a whole edit. When it was put together from several templates, each part's words come along. */
export const allWords = (p: Project) => {
  const m = p.comps[p.order[0]]
  return m
    ? [
        m,
        ...m.layers
          .filter(l => l.type === 'comp' && l.main && l.comp && p.comps[l.comp])
          .sort((a, b) => a.in - b.in)
          .map(l => p.comps[l.comp!]),
      ]
        .flatMap(c => wordsOf(c))
        .slice(0, 48)
    : []
}
/** Only the comps the shared comp uses, with every media file turned into an empty slot. */
export function toTemplateDoc(p: Project, compId: string, o: Choices = {}): { doc: Project; slots: number } {
  const need = new Set<string>(),
    walk = (id: string) => {
      if (need.has(id)) return
      need.add(id)
      for (const l of p.comps[id].layers) if (l.comp && p.comps[l.comp]) walk(l.comp)
    }
  walk(compId)
  const comps: Project['comps'] = Object.fromEntries([...need].map(id => [id, JSON.parse(JSON.stringify(p.comps[id]))]))
  // notes and parts are between the people who made it, and the cover is a picture of their own footage
  for (const c of Object.values(comps)) {
    delete c.talk
    delete c.parts
    delete c.cover
  }
  for (const l of comps[compId].layers)
    if (l.type === 'text') {
      if (o.fixed?.includes(l.id)) l.fixed = true
      else if (o.fixed) delete l.fixed
    }
  // a 3D model is somebody's file, so the layer it's on stays behind
  for (const c of Object.values(comps)) c.layers = c.layers.filter(l => !l.mesh?.file)
  const used = new Set<string>()
  for (const c of Object.values(comps)) for (const l of c.layers as Layer[]) for (const id of assetsOf(l)) if (p.assets[id]) used.add(id)
  // media goes in the order it first appears on the main comp's timeline, so slots read like the edit
  const order = [...used].sort((a, b) => first(p, compId, a) - first(p, compId, b))
  const assets: Record<string, Asset> = {}
  order.forEach((id, i) => {
    const a = p.assets[id]
    assets[id] = {
      id,
      name: o.names?.[id]?.trim().slice(0, 40) || spotName(a, i),
      kind: a.kind,
      w: a.w,
      h: a.h,
      dur: a.dur,
      fps: a.fps,
      hasAudio: a.hasAudio,
      bytes: 0,
      ...(a.kind === 'audio' && soundId(a.sound) ? { sound: a.sound } : {}),
    }
  })
  // the names of your files are yours: clips on the timeline are called what their spot is
  for (const c of Object.values(comps)) for (const l of c.layers) if (l.asset && assets[l.asset]) l.name = assets[l.asset].name
  return {
    doc: { format: 1, id: 'tpl', name: p.comps[compId].name, assets, comps, order: [compId, ...[...need].filter(x => x !== compId)] },
    slots: order.length,
  }
}
/** The template as someone else gets it. The spots get new ids, because this device still has the clips behind the old ones and would draw them. */
export function bareDoc(doc: Project): Project {
  const p: Project = JSON.parse(JSON.stringify(doc)),
    to = new Map(Object.keys(p.assets).map(id => [id, 'spot-' + id]))
  p.assets = Object.fromEntries(Object.values(p.assets).map(a => [to.get(a.id)!, { ...a, id: to.get(a.id)! }]))
  for (const c of Object.values(p.comps))
    for (const l of c.layers) {
      if (l.asset) l.asset = to.get(l.asset) ?? l.asset
      for (const [k, id] of Object.entries(l.mesh?.pics ?? {})) l.mesh!.pics![k] = to.get(id) ?? id
    }
  return p
}
const spotName = (a: Asset, i: number) => `${a.kind === 'audio' ? 'Song' : a.kind === 'image' ? 'Photo' : 'Clip'} ${i + 1}`
/** The spots an edit would have, in order. */
export const spotsOf = (p: Project, compId: string) =>
  Object.values(toTemplateDoc(p, compId).doc.assets).map(a => ({ ...a, at: first(p, compId, a.id) }))

/** Anyone can share a template, so one from the feed is looked over before it opens: no files, no links to people's projects, and nothing so big it could freeze a phone. */
export function safeDoc(p: Project): Project {
  const bad = (): never => {
      throw new Error('That template can’t be opened.')
    },
    num = (v: unknown, a: number, z: number) => typeof v === 'number' && v >= a && v <= z,
    comps = Object.values(p.comps ?? {}),
    assets = Object.entries(p.assets ?? {})
  if (!comps.length || comps.length > 60 || assets.length > 200 || !p.order?.every(id => p.comps[id])) bad()
  let layers = 0
  for (const c of comps) {
    layers += Array.isArray(c.layers) ? c.layers.length : bad()
    if (!num(c.w, 16, 4320) || !num(c.h, 16, 4320) || !num(c.fps, 1, 120) || !num(c.dur, 0.04, 3600)) bad()
    delete c.talk
    delete c.parts
    delete c.cover
  }
  if (layers > 1500) bad()
  let solids = 0
  for (const c of comps)
    for (const l of c.layers) {
      const m = l.mesh
      if (!m) continue
      if (
        ++solids > 400 ||
        m.file ||
        !(m.kind in SIDES) ||
        !Array.isArray(m.dims) ||
        m.dims.length !== 3 ||
        !m.dims.every(x => num(x, 0, 20000))
      )
        bad()
      const at = Array.isArray(m.paths ?? []) ? (m.paths ?? []).flat() : bad()
      if (at.length > 4000 || at.some(q => !Array.isArray(q) || !num(q[0], -2, 2) || !num(q[1], -2, 2))) bad()
    }
  // a comp inside itself would never finish drawing
  const seen = new Map<string, 1 | 2>(),
    walk = (id: string) => {
      if (seen.get(id) === 1) bad()
      if (seen.has(id)) return
      seen.set(id, 1)
      for (const l of p.comps[id].layers) if (l.comp) p.comps[l.comp] ? walk(l.comp) : bad()
      seen.set(id, 2)
    }
  for (const c of Object.keys(p.comps)) walk(c)
  for (const [id, a] of assets) {
    if (a.id !== id || !['video', 'image', 'audio'].includes(a.kind)) bad()
    p.assets[id] = {
      id,
      name: String(a.name ?? '').slice(0, 60),
      kind: a.kind,
      w: +a.w || 0,
      h: +a.h || 0,
      dur: +a.dur || 0,
      fps: +a.fps || 0,
      hasAudio: !!a.hasAudio,
      bytes: 0,
      ...(a.kind === 'audio' && soundId(a.sound) ? { sound: a.sound } : {}),
    }
  }
  return { format: 1, id: p.id, name: String(p.name ?? '').slice(0, 80), assets: p.assets, comps: p.comps, order: p.order }
}
const first = (p: Project, c: string, a: string) => Math.min(9e9, ...p.comps[c].layers.filter(l => assetsOf(l).includes(a)).map(l => l.in))

/** Swap a layer's media, keeping the box it covered: scale up to fill it, centred. */
export function refit(l: Layer, from: Asset, to: Asset) {
  if (l.mesh) {
    for (const [k, id] of Object.entries(l.mesh.pics ?? {})) if (id === from.id) l.mesh.pics![k] = to.id
    return
  }
  l.asset = to.id
  l.type = to.kind as 'video' | 'image' | 'audio'
  l.audio = to.hasAudio && l.audio !== false
  if (to.kind !== 'audio' && from.w && to.w) {
    const k = Math.max(from.w / to.w, from.h / to.h),
      mul = (v: any) => (Array.isArray(v) ? [v[0] * k, v[1] * k, v[2] ?? 100] : v)
    const sc = l.p.scale
    if (sc) {
      sc.v = mul(sc.v)
      for (const key of sc.k ?? []) key.v = mul(key.v)
    }
    const an = l.p.anchor
    if (an) {
      const m = (v: any) => (Array.isArray(v) ? [(v[0] / from.w) * to.w, (v[1] / from.h) * to.h, v[2] ?? 0] : v)
      an.v = m(an.v)
      for (const key of an.k ?? []) key.v = m(key.v)
    }
  }
  if (to.kind === 'image') return
  // a silent clip that's too short plays slower, so it still fills its spot; past a quarter of its speed it just holds or ends
  const used = !l.remapOn && l.type === 'video' && to.dur > 0 ? sourceTime(l, l.out, to.dur) : 0
  if (!l.audio && used > to.dur + 0.02 && l.p.speed) {
    const k = Math.max(0.25, (to.dur * 0.995) / used),
      q = l.p.speed
    l.p.speed = { v: (q.v as number) * k, ...(q.k ? { k: q.k.map(x => ({ ...x, v: (x.v as number) * k })) } : {}) }
    if (l.interp === 'none') l.interp = 'blend'
    if (k > 0.25) return
  }
  // a shorter clip than the slot: the layer ends where the clip does
  const sv = l.p.speed,
    sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
  if (!l.remapOn && to.dur > 0) {
    const end = l.start + to.dur / sp
    if (l.out > end) l.out = Math.max(l.in + 0.1, end)
  }
}
