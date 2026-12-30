import { num, uid } from '../core/anim'
import type { Comp, Layer } from '../core/types'

/**
 * Finds the pauses in someone talking. Works out for itself how loud the voice and the room are, so it
 * needs no settings. Returns [from, to] in seconds of the sound it was given. Pure.
 */
export function pauses(x: Float32Array, rate: number, gap = 0.45, pad = 0.09): [number, number][] {
  const w = Math.round(rate * 0.02),
    n = Math.floor(x.length / w),
    db = new Float32Array(n)
  if (n < 10) return []
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let k = i * w; k < (i + 1) * w; k += 2) s += x[k] * x[k]
    db[i] = 10 * Math.log10(s / (w / 2) + 1e-10)
  }
  const sorted = Float32Array.from(db).sort(),
    lo = sorted[Math.floor(n * 0.1)],
    hi = sorted[Math.floor(n * 0.92)]
  if (hi < -52 || hi - lo < 9) return [] // nobody talking, or steady sound like music
  const line = Math.min(hi - 17, Math.max(lo + 6, hi - 32)),
    loud = Array.from(db, d => d > line)
  // a click or a breath in the middle of a pause doesn't end it
  for (let i = 0; i < n; i++)
    if (loud[i]) {
      let e = i
      while (e + 1 < n && loud[e + 1]) e++
      if (e - i < 3 && i > 3 && e < n - 4) for (let k = i; k <= e; k++) loud[k] = false
      i = e
    }
  const out: [number, number][] = []
  for (let i = 0; i < n; i++)
    if (!loud[i]) {
      let e = i
      while (e + 1 < n && !loud[e + 1]) e++
      const a = i ? i * 0.02 + pad : 0,
        b = e + 1 < n ? (e + 1) * 0.02 - pad : x.length / rate
      if ((e + 1 - i) * 0.02 >= gap && b - a > 0.06) out.push([a, b])
      i = e
    }
  return out
}

/** Speed of a clip when it's steady, or null when it changes along the way. */
export const steady = (l: Layer): number | null => {
  const s = l.p.speed
  if (!s || l.remapOn || s.k?.length) return null
  const v = num(s, 0, 100) / 100
  return v > 0.05 ? v : null
}

/** Take the pauses out of a clip and close the gaps. Text and other layers on top move along with it. */
export function cutPauses(c: Comp, id: string, parts: [number, number][], fresh: (l: Layer) => Layer): number {
  const at = c.layers.findIndex(l => l.id === id),
    l = c.layers[at]
  if (!l) return 0
  const gone = parts
    .map(([a, b]) => [Math.max(l.in, a), Math.min(l.out, b)] as [number, number])
    .filter(([a, b]) => b - a > 1.5 / c.fps)
    .sort((a, b) => a[0] - b[0])
  if (!gone.length) return 0
  const keep: [number, number][] = []
  let t = l.in
  for (const [a, b] of gone) {
    if (a - t > 0.05) keep.push([t, a])
    t = b
  }
  if (l.out - t > 0.05) keep.push([t, l.out])
  if (!keep.length) return 0
  const total = gone.reduce((n, [a, b]) => n + b - a, 0),
    before = (x: number) => gone.reduce((n, [a, b]) => n + Math.max(0, Math.min(x, b) - a), 0),
    out0 = l.out
  let to = l.in
  const made = keep.map(([a, b], i) => {
      const k = i ? fresh(l) : l,
        d = to - a
      to += b - a
      return {
        k,
        set: () => {
          k.start = l0.start + d
          k.in = a + d
          k.out = b + d
          if (i) {
            k.effects = k.effects.filter(e => e.tr !== 'in')
            if (k.p.fadeIn) k.p.fadeIn = { v: 0 }
          }
          if (i < keep.length - 1) {
            k.effects = k.effects.filter(e => e.tr !== 'out')
            if (k.p.fadeOut) k.p.fadeOut = { v: 0 }
          }
        },
      }
    }),
    l0 = { start: l.start }
  made.forEach(m => m.set())
  c.layers.splice(at, 1, ...made.map(m => m.k).reverse())
  const mine = new Set(made.map(m => m.k.id))
  for (const o of c.layers) {
    if (mine.has(o.id) || o.type === 'camera' || (o.type === 'adjust' && o.in <= l.in && o.out >= out0)) continue
    if (o.type === 'audio') continue // a song keeps playing underneath
    if (o.main || o.in >= out0 - 1e-3) {
      o.start -= total
      o.in -= total
      o.out -= total
      continue
    }
    if (o.out <= l0.start && o.out <= keep[0][0]) continue
    const a = o.in - before(o.in),
      b = o.out - before(o.out)
    o.start += a - o.in
    o.in = a
    o.out = Math.max(a + 1 / c.fps, b)
  }
  return gone.length
}
void uid
