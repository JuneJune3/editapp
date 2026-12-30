import type { Doc } from './types'
import { PATTERNS } from './presets/patterns'
/** Every pattern there is: built in, made by the person, or brought along by the document. */
export interface Pat {
  w: number
  h: number
  px: Uint8Array | Uint8ClampedArray
}
const made = new Map<string, Pat>()
export const own: { list: { id: string; name: string; w: number; h: number; px: Uint8ClampedArray }[] } = { list: [] }
export function patternPixels(id: string, d?: Doc): Pat | null {
  const p = d?.pats[id]
  if (p) return { w: p.w, h: p.h, px: p.s.read(0, 0, p.w, p.h) }
  let m = made.get(id)
  if (m) return m
  const o = own.list.find(x => x.id === id)
  if (o) return o
  const b = PATTERNS.find(x => x.id === id)
  if (!b) return null
  made.set(id, (m = { w: b.w, h: b.h, px: b.make() }))
  return m
}
