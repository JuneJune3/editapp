import { lookAt } from './frames'
import { mkEffect } from '../core/factory'
import { uid } from '../core/anim'
import type { Asset, Layer } from '../core/types'

/** How a clip's colors are spread: for red, green and blue, how bright the darkest, middle and brightest parts are. */
export interface Tones {
  q: number[][]
  sat: number
}
const AT = [0.04, 0.2, 0.5, 0.8, 0.96]
const luma = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722
const step = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Read the tones of a few small pictures at once. Near-black bars don't count. */
export function tones(pics: Uint8ClampedArray[]): Tones {
  const h = [0, 1, 2].map(() => new Float64Array(256))
  let n = 0,
    sat = 0
  for (const px of pics)
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i],
        g = px[i + 1],
        b = px[i + 2],
        hi = Math.max(r, g, b)
      if (hi < 6) continue
      h[0][r]++
      h[1][g]++
      h[2][b]++
      n++
      sat += (hi - Math.min(r, g, b)) / 255
    }
  if (!n) return { q: [0, 1, 2].map(() => AT.map(() => 0)), sat: 0 }
  return {
    q: h.map(c =>
      AT.map(p => {
        let s = 0,
          i = 0
        while (i < 255 && (s += c[i]) < p * n) i++
        return i / 255
      }),
    ),
    sat: sat / n,
  }
}
/** Exactly what the Color Wheels effect does to one channel, so the fit and the picture agree. */
export const wheel = (z: number, l: number, L: number, M: number, H: number) => {
  z += (L - 0.5) * (1 - step(0, 0.7, l))
  z *= 1 + (H - 0.5) * 1.4 * step(0.2, 1, l)
  return Math.min(1, Math.pow(Math.max(z, 0), 1 / Math.max(0.2, 1 + (M - 0.5) * 1.4)))
}
/** The wheel positions that turn one clip's tones into the other's. Pulled gently toward "no change", so a dark clip isn't torn apart. */
export function fit(from: Tones, to: Tones): { lift: number[]; gamma: number[]; gain: number[]; sat: number } {
  const L = AT.map((_, i) => luma(from.q[0][i], from.q[1][i], from.q[2][i])),
    out = { lift: [0.5, 0.5, 0.5], gamma: [0.5, 0.5, 0.5], gain: [0.5, 0.5, 0.5], sat: 0 }
  for (let c = 0; c < 3; c++) {
    const cost = (v: number[]) =>
      AT.reduce((s, _, i) => s + (wheel(from.q[c][i], L[i], v[0], v[1], v[2]) - to.q[c][i]) ** 2, 0) +
      v.reduce((s, x) => s + (x - 0.5) ** 2, 0) * 0.012
    let v = [0.5, 0.5, 0.5],
      best = cost(v)
    for (let d = 0.16; d > 0.002; d *= 0.55)
      for (let go = true, n = 0; go && n < 24; n++) {
        go = false
        for (let k = 0; k < 3; k++)
          for (const s of [d, -d]) {
            const t = v.map((x, i) => (i === k ? Math.max(0.08, Math.min(0.92, x + s)) : x)),
              q = cost(t)
            if (q < best - 1e-9) {
              best = q
              v = t
              go = true
            }
          }
      }
    ;[out.lift[c], out.gamma[c], out.gain[c]] = v.map(x => Math.round(x * 1000) / 1000)
  }
  const r = from.sat > 0.01 ? to.sat / from.sat : 1
  out.sat = Math.abs(r - 1) < 0.12 ? 0 : Math.round(Math.max(-100, Math.min(60, (r - 1) * 100)))
  return out
}
/** A handful of moments is enough, and light on a phone. */
export async function tonesOf(a: Asset, from = 0, to = a.dur): Promise<Tones> {
  const n = a.kind === 'image' ? 1 : 6,
    d = Math.max(0.01, to - from),
    pics: Uint8ClampedArray[] = []
  await lookAt(
    a,
    Array.from({ length: n }, (_, i) => from + (d * (i + 0.5)) / n),
    96,
    (x, w, h) => {
      pics.push(x.getImageData(0, 0, w, h).data)
    },
  )
  return tones(pics)
}
const MINE = 'cm'
/** Put the match on a layer, in place of an earlier one. */
export function wear(l: Layer, f: ReturnType<typeof fit>, amt: number) {
  l.effects = l.effects.filter(e => !e.id.startsWith(MINE))
  const w = mkEffect('wheels', { lift: f.lift, gamma: f.gamma, gain: f.gain, amt })
  w.id = uid(MINE)
  w.open = false
  const list = [w]
  if (f.sat) {
    const s = mkEffect('hsl', { h: 0, s: Math.round((f.sat * amt) / 100), l: 0 })
    s.id = uid(MINE)
    s.open = false
    list.push(s)
  }
  l.effects.unshift(...list)
}
export const worn = (l: Layer) => l.effects.some(e => e.id.startsWith(MINE))
export const takeOff = (l: Layer) => {
  l.effects = l.effects.filter(e => !e.id.startsWith(MINE))
}
