import { mkKey } from '../core/anim'
import { mkEffect, mkLayer } from '../core/factory'
import type { Comp, Ease, Key, Layer, Val } from '../core/types'

/** Quick hits that land on the beat. All of them live in one layer over the whole edit, so they're light to play and easy to take off. */
const OUT: Ease = [0.1, 0.8, 0.3, 1],
  L: Ease = [0, 0, 1, 1]
interface Hit {
  name: string
  fx: string
  prop: string
  base: Val
  peak: (amt: number) => Val
  /** how long it takes to settle */ tail: number
  set?: Record<string, Val>
}
export const HITS: Record<string, Hit> = {
  zoom: { name: 'Zoom', fx: 'transform', prop: 'scale', base: 100, peak: a => 100 + 5.5 * a, tail: 0.32 },
  shake: { name: 'Shake', fx: 'shake', prop: 'amp', base: 0, peak: a => 26 * a, tail: 0.3, set: { freq: 15, zoom: 5, rot: 1.6 } },
  flash: { name: 'Flash', fx: 'flash', prop: 'amt', base: 0, peak: a => 17 * a, tail: 0.22, set: { decay: 0 } },
  glow: { name: 'Glow', fx: 'dglow', prop: 'exp', base: 0, peak: a => 0.75 * a, tail: 0.42, set: { thr: 28, r: 130 } },
  split: { name: 'Color split', fx: 'rgb', prop: 'amt', base: 0, peak: a => 15 * a, tail: 0.25 },
  light: { name: 'Light leaks', fx: 'leak', prop: 'int', base: 0, peak: a => 0.6 * a, tail: 0.5, set: { speed: 1.4 } },
  blur: { name: 'Focus snap', fx: 'bokeh', prop: 'r', base: 0, peak: a => 9 * a, tail: 0.26 },
}
/** Up at each moment, and back down before the next one. */
export function pulseKeys(times: number[], base: Val, peak: Val, tail: number): Key[] {
  const k: Key[] = []
  times.forEach((t, i) => {
    const next = times[i + 1] ?? Infinity,
      end = Math.min(t + tail, next - 0.045)
    if (end - t < 0.02) return
    const b = t - 0.035
    if (b > (k.at(-1)?.t ?? -1) + 0.002) k.push(mkKey(Math.max(0, b), base, L))
    k.push(mkKey(t, peak, OUT), mkKey(end, base, L))
  })
  return k
}
export function hitsLayer(c: Comp, kinds: string[], times: number[], amt: number): Layer {
  const ts = [...new Set(times.map(t => Math.round(t * 1000) / 1000))].filter(t => t >= 0 && t < c.dur).sort((a, b) => a - b),
    l = mkLayer('adjust', c, {
      name: kinds.length === 1 ? `${HITS[kinds[0]].name} on the beat` : 'Beat effects',
      in: 0,
      start: 0,
      out: c.dur,
    })
  l.effects = kinds
    .filter(k => HITS[k])
    .map(k => {
      const h = HITS[k],
        e = mkEffect(h.fx, h.set)
      e.open = false
      e.p[h.prop] = { v: h.base, k: pulseKeys(ts, h.base, h.peak(amt), h.tail) }
      return e
    })
  return l
}
/** Where a song drops: the beat with the biggest step up in loudness, weighing the bass double. */
export function findDrop(x: Float32Array, rate: number, beats: number[]): number | null {
  const w = Math.round(rate * 0.05),
    n = Math.floor(x.length / w),
    e = new Float32Array(n + 1)
  let lp = 0
  const k = 1 - Math.exp((-2 * Math.PI * 140) / rate)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = i * w; j < (i + 1) * w; j += 2) {
      lp += (x[j] - lp) * k * 2
      s += x[j] * x[j] + lp * lp * 2
    }
    e[i + 1] = e[i] + s / w
  }
  const avg = (a: number, b: number) => {
    const p = Math.max(0, Math.min(n, Math.round(a / 0.05))),
      q = Math.max(0, Math.min(n, Math.round(b / 0.05)))
    return q > p ? (e[q] - e[p]) / (q - p) : 0
  }
  let best = 0,
    at: number | null = null
  for (const b of beats) {
    if (b < 2 || b > n * 0.05 - 2) continue
    const up = Math.sqrt(avg(b, b + 4)) - Math.sqrt(avg(b - 4, b)),
      quiet = Math.sqrt(avg(b - 0.9, b))
    const s = up - quiet * 0.25
    if (s > best) {
      best = s
      at = b
    }
  }
  return best > 0.015 ? at : null
}
