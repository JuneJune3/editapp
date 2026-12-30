import { uid } from '../core/anim'
import type { Doc, Frame, Layer, Mask, RGB } from './types'
import { Surface } from './surface'

export const mkLayer = (v: Partial<Layer> & { name: string }): Layer => ({
  id: uid('y'),
  kind: 'pixel',
  vis: true,
  op: 100,
  fill: 100,
  blend: 'normal',
  x: 0,
  y: 0,
  ...v,
})
export const mkDoc = (name: string, w: number, h: number, layers: Layer[] = [], dpi = 72): Doc => ({
  id: uid('f'),
  name,
  w: Math.round(w),
  h: Math.round(h),
  dpi,
  layers,
  act: layers.length ? [layers[0].id] : [],
  on: 'pix',
  sel: null,
  chans: [],
  paths: [],
  path: null,
  guides: { v: [], h: [] },
  light: { angle: 120, alt: 30 },
  inner: {},
  pats: {},
})
export const solidPix = (w: number, h: number, c: RGB) => {
  const px = new Uint8Array(w * h * 4),
    [r, g, b] = c.map(x => Math.round(x * 255))
  for (let i = 0; i < px.length; i += 4) {
    px[i] = r
    px[i + 1] = g
    px[i + 2] = b
    px[i + 3] = 255
  }
  return Surface.from(px, w, h)
}
/** Every layer, top first, with its parents. */
export function* walk(ls: Layer[], up: Layer[] = []): Generator<{ l: Layer; up: Layer[]; list: Layer[]; i: number }> {
  for (let i = 0; i < ls.length; i++) {
    yield { l: ls[i], up, list: ls, i }
    if (ls[i].kids) yield* walk(ls[i].kids!, [...up, ls[i]])
  }
}
export const find = (ls: Layer[], id: string | null | undefined): Layer | undefined => {
  if (!id) return
  for (const l of ls) {
    if (l.id === id) return l
    const k = l.kids && find(l.kids, id)
    if (k) return k
  }
}
export const where = (ls: Layer[], id: string) => {
  for (const w of walk(ls)) if (w.l.id === id) return w
}
/** Change one layer (or several); everything else is shared with the old list. */
export function mapL(ls: Layer[], ids: string | string[] | null, f: (l: Layer) => Layer | null | Layer[]): Layer[] {
  const has = (l: Layer) => ids === null || (Array.isArray(ids) ? ids.includes(l.id) : ids === l.id)
  let ch = false
  const o = ls.flatMap(l => {
    let n: Layer | null | Layer[] = l
    if (l.kids) {
      const k = mapL(l.kids, ids, f)
      if (k !== l.kids) n = { ...l, kids: k }
    }
    if (has(l)) n = f(n as Layer)
    if (n !== l) ch = true
    return n === null ? [] : Array.isArray(n) ? n : [n]
  })
  return ch ? o : ls
}
/** Put layers above another one, inside a group, or at the top. */
export function insert(ls: Layer[], add: Layer[], at: string | null, how: 'above' | 'below' | 'in' = 'above'): Layer[] {
  if (!at || !find(ls, at)) return [...add, ...ls]
  return mapL(ls, at, l =>
    how === 'in' && l.kids ? { ...l, open: true, kids: [...add, ...l.kids] } : how === 'below' ? [l, ...add] : [...add, l],
  )
}
/** Selected layers in the order of the list, leaving out ones whose group is selected too. */
export const chosen = (d: Doc): Layer[] => {
  const o: Layer[] = []
  for (const { l, up } of walk(d.layers)) if (d.act.includes(l.id) && !up.some(u => d.act.includes(u.id))) o.push(l)
  return o
}
export const active = (d: Doc) => find(d.layers, d.act[0])
export const patch = (d: Doc, ids: string | string[], f: (l: Layer) => Layer | null | Layer[]): Doc => {
  const layers = mapL(d.layers, ids, f)
  return layers === d.layers ? d : { ...d, layers }
}
export const put = (d: Doc, add: Layer[], at: string | null = d.act[0] ?? null, how: 'above' | 'below' | 'in' = 'above'): Doc => {
  const a = at ? find(d.layers, at) : undefined
  const clip = a?.clip && how === 'above'
  return {
    ...d,
    layers: insert(d.layers, clip ? add.map(l => (l.clip === undefined ? { ...l } : l)) : add, at, how),
    act: add.map(l => l.id),
    on: 'pix',
  }
}
/** New ids all the way down, for copies. */
export const fresh = (l: Layer): Layer => ({ ...l, id: uid('y'), kids: l.kids?.map(fresh) })
export const each = (l: Layer, f: (l: Layer) => Layer): Layer => f(l.kids ? { ...l, kids: l.kids.map(k => each(k, f)) } : l)
export const shiftMask = (m: Mask, dx: number, dy: number): Mask => ({ ...m, x: m.x + dx, y: m.y + dy })
export const nextName = (d: Doc, base: string) => {
  let n = 1
  for (const { l } of walk(d.layers)) {
    const m = l.name.match(new RegExp('^' + base.replace(/[^\w ]/g, '\\$&') + ' (\\d+)'))
    if (m) n = Math.max(n, +m[1] + 1)
  }
  return `${base} ${n}`
}
export const lockedPix = (l: Layer) => l.lock?.all || l.lock?.paint,
  lockedPos = (l: Layer) => l.lock?.all || l.lock?.pos
/** What the layers look like right now, for a frame of an animation. */
export const snap = (d: Doc): Frame['st'] =>
  Object.fromEntries([...walk(d.layers)].map(({ l }) => [l.id, { vis: l.vis, op: l.op, x: l.x, y: l.y }]))
export const applyFrame = (d: Doc, f: Frame): Doc => ({
  ...d,
  layers: mapL(d.layers, null, l => {
    const s = f.st[l.id]
    return s && (s.vis !== l.vis || s.op !== l.op || s.x !== l.x || s.y !== l.y) ? { ...l, ...s } : l
  }),
})
/** Memory used by a document's pictures, counting shared tiles once. */
export function weigh(ds: Doc[]) {
  const seen = new Set<Uint8Array>()
  let n = 0
  const add = (s?: Surface) => {
    if (s)
      for (const t of s.tiles.values())
        if (!seen.has(t)) {
          seen.add(t)
          n += t.length
        }
  }
  const doc = (d: Doc) => {
    for (const { l } of walk(d.layers)) {
      add(l.pix)
      add(l.mask?.s)
      add(l.smart?.fmask?.s)
    }
    Object.values(d.inner).forEach(doc)
  }
  ds.forEach(doc)
  return n
}
