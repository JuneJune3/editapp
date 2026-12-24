import { sourceTime } from '../core/anim'
import type { Asset, Layer, Project } from '../core/types'

/** Only the comps the shared comp uses, with every media file turned into an empty slot. */
export function toTemplateDoc(p: Project, compId: string): { doc: Project; slots: number } {
  const need = new Set<string>(), walk = (id: string) => { if (need.has(id)) return; need.add(id); for (const l of p.comps[id].layers) if (l.comp && p.comps[l.comp]) walk(l.comp) }
  walk(compId)
  const comps: Project['comps'] = Object.fromEntries([...need].map(id => [id, JSON.parse(JSON.stringify(p.comps[id]))]))
  // notes and parts are between the people who made it
  for (const c of Object.values(comps)) { delete c.talk; delete c.parts }
  const used = new Set<string>(); for (const c of Object.values(comps)) for (const l of c.layers as Layer[]) if (l.asset) used.add(l.asset)
  // media goes in the order it first appears on the main comp's timeline, so slots read like the edit
  const order = [...used].sort((a, b) => first(p, compId, a) - first(p, compId, b))
  const assets: Record<string, Asset> = {}
  order.forEach((id, i) => { const a = p.assets[id]; assets[id] = { id, name: `${a.kind === 'audio' ? 'Song' : a.kind === 'image' ? 'Photo' : 'Clip'} ${i + 1}`, kind: a.kind, w: a.w, h: a.h, dur: a.dur, fps: a.fps, hasAudio: a.hasAudio, bytes: 0 } })
  return { doc: { format: 1, id: 'tpl', name: p.comps[compId].name, assets, comps, order: [compId, ...[...need].filter(x => x !== compId)] }, slots: order.length }
}
const first = (p: Project, c: string, a: string) => Math.min(9e9, ...p.comps[c].layers.filter(l => l.asset === a).map(l => l.in))

/** Swap a layer's media, keeping the box it covered: scale up to fill it, centred. */
export function refit(l: Layer, from: Asset, to: Asset) {
  l.asset = to.id; l.type = to.kind; l.audio = to.hasAudio && l.audio !== false
  if (to.kind !== 'audio' && from.w && to.w) {
    const k = Math.max(from.w / to.w, from.h / to.h), mul = (v: any) => Array.isArray(v) ? [v[0] * k, v[1] * k, v[2] ?? 100] : v
    const sc = l.p.scale; if (sc) { sc.v = mul(sc.v); for (const key of sc.k ?? []) key.v = mul(key.v) }
    const an = l.p.anchor; if (an) { const m = (v: any) => Array.isArray(v) ? [v[0] / from.w * to.w, v[1] / from.h * to.h, v[2] ?? 0] : v; an.v = m(an.v); for (const key of an.k ?? []) key.v = m(key.v) }
  }
  if (to.kind === 'image') return
  // a silent clip that's too short plays slower, so it still fills its spot; past a quarter of its speed it just holds or ends
  const used = !l.remapOn && l.type === 'video' && to.dur > 0 ? sourceTime(l, l.out, to.dur) : 0
  if (!l.audio && used > to.dur + .02 && l.p.speed) { const k = Math.max(.25, to.dur * .995 / used), q = l.p.speed; l.p.speed = { v: (q.v as number) * k, ...(q.k ? { k: q.k.map(x => ({ ...x, v: (x.v as number) * k })) } : {}) }; if (l.interp === 'none') l.interp = 'blend'; if (k > .25) return }
  // a shorter clip than the slot: the layer ends where the clip does
  const sv = l.p.speed, sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
  if (!l.remapOn && to.dur > 0) { const end = l.start + to.dur / sp; if (l.out > end) l.out = Math.max(l.in + 0.1, end) }
}
