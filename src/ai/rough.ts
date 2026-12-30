import { layerFromAsset, mkComp } from '../core/factory'
import type { Asset, Comp } from '../core/types'
import { lookAt } from './frames'

/** Finds the lively, sharp, well-lit parts of your clips and puts them in a row. Looks at tiny pictures only, so it's quick on a phone. */
export interface Rated {
  every: number
  s: number[]
}
/** Judge small black-and-white pictures: moving is good, a shaky blur or a dark one isn't. */
function judge(g: Float32Array, was: Float32Array | null, w: number, h: number): { move: number; sharp: number; light: number } {
  let move = 0,
    sharp = 0,
    sum = 0
  const n = w * h
  for (let i = 0; i < n; i++) {
    sum += g[i]
    if (was) move += Math.abs(g[i] - was[i])
  }
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      sharp += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w])
    }
  return { move: move / n, sharp: sharp / n, light: sum / n }
}
export function score(j: { move: number; sharp: number; light: number }): number {
  const m = j.move < 0.1 ? j.move / 0.1 : Math.max(0.15, 1 - (j.move - 0.1) / 0.16),
    l = j.light < 0.12 ? (j.light / 0.12) * 0.5 : j.light > 0.9 ? 0.6 : 1
  return (0.25 + m * 0.45 + Math.min(1, j.sharp / 0.22) * 0.3) * l
}
export async function rate(a: Asset, most = 160, on?: (f: number) => void): Promise<Rated> {
  if (a.kind === 'image') return { every: 1, s: [1] }
  const n = Math.max(2, Math.min(most, Math.ceil(a.dur * 2.5))),
    every = a.dur / n,
    s: number[] = []
  let was: Float32Array | null = null
  await lookAt(
    a,
    Array.from({ length: n }, (_, i) => (i + 0.5) * every),
    64,
    (x, w, h, i) => {
      const d = x.getImageData(0, 0, w, h).data,
        g = new Float32Array(w * h)
      for (let k = 0; k < g.length; k++) g[k] = (d[k * 4] * 0.3 + d[k * 4 + 1] * 0.59 + d[k * 4 + 2] * 0.11) / 255
      const j = judge(g, was, w, h)
      if (!was) j.move = 0.05
      s.push(score(j))
      was = g
      on?.((i + 1) / n)
    },
  )
  return { every, s }
}
/** The best pieces of a clip that don't overlap, in the order they happened. */
export function best(r: Rated, len: number, count: number, dur: number): number[] {
  if (dur <= len) return [0]
  const w = Math.max(1, Math.round(len / r.every)),
    sums: [number, number][] = []
  for (let i = 0; i + w <= r.s.length; i++) {
    let t = 0
    for (let k = 0; k < w; k++) t += r.s[i + k]
    sums.push([t / w, i * r.every])
  }
  sums.sort((a, b) => b[0] - a[0])
  const got: number[] = []
  for (const [, t] of sums) {
    if (got.length >= count) break
    if (got.every(g => Math.abs(g - t) >= len * 0.98)) got.push(Math.min(t, dur - len))
  }
  return got.sort((a, b) => a - b)
}
export interface RoughOpts {
  w: number
  h: number
  fps: number
  total: number
  piece: number
}
/** Cut it together. With a song, every cut lands on a beat and the song is the sound; without one, the clips keep theirs. */
export function buildRough(clips: { a: Asset; r: Rated }[], o: RoughOpts, song?: { a: Asset; beats: number[]; every: number }): Comp {
  if (!clips.length) throw new Error('Add some clips first.')
  const cuts = [0],
    end = song ? Math.min(o.total, song.a.dur) : o.total
  if (song) {
    const b = song.beats.filter(t => t > 0.05 && t < end - 0.1)
    for (let i = 0; i < b.length; i += Math.max(1, song.every)) if (b[i] - cuts.at(-1)! > 0.3) cuts.push(b[i])
    cuts.push(end)
  } else {
    const room = clips.reduce((n, c) => n + (c.a.kind === 'image' ? o.piece : c.a.dur), 0),
      n = Math.max(1, Math.round(Math.min(end, room) / o.piece))
    for (let i = 1; i <= n; i++) cuts.push(Math.min(end, i * o.piece))
  }
  const n = cuts.length - 1,
    len = (cuts.at(-1)! - cuts[0]) / n,
    each = clips.map((c, i) => best(c.r, len, Math.floor(n / clips.length) + (i < n % clips.length ? 1 : 0) || 1, c.a.dur)),
    used = clips.map(() => 0),
    c = mkComp({ name: 'Rough cut', w: o.w, h: o.h, fps: o.fps, dur: cuts.at(-1)! })
  if (song) c.markers = song.beats.filter(t => t < c.dur).map(t => ({ t, kind: 'beat' as const }))
  for (let i = 0; i < n; i++) {
    // clips take turns, and one that has nothing left is skipped
    let k = i % clips.length
    for (let j = 0; j < clips.length && used[k] >= each[k].length; j++) k = (k + 1) % clips.length
    const src = clips[k].a,
      at = each[k][used[k] % each[k].length] ?? 0,
      a = cuts[i],
      b = cuts[i + 1],
      l = layerFromAsset(src, c, a)
    used[k]++
    if (src.kind === 'video') l.start = a - Math.max(0, Math.min(at, src.dur - (b - a)))
    l.in = a
    l.out = b
    l.main = true
    if (song) l.audio = false
    c.layers.push(l)
  }
  if (song) {
    const m = layerFromAsset(song.a, c, 0)
    m.out = c.dur
    c.layers.push(m)
  }
  return c
}
