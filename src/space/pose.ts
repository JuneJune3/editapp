import { lookAt } from '../core/mat'

/** Where the camera is and what it looks at. */
export interface Pose {
  pos: number[]
  poi: number[]
  zoom: number
  roll: number
}
export type Hand = 'around' | 'slide' | 'look'

export const len = (v: number[]) => Math.hypot(...v) || 1
const limit = (x: number, m: number) => Math.max(-m, Math.min(m, x))
/** Yaw, pitch and distance of one point seen from another. */
const polar = (from: number[], to: number[]) => {
  const d = to.map((v, i) => v - from[i]),
    r = len(d)
  return [Math.atan2(d[0], -d[2]), Math.asin(limit(d[1] / r, 1)), r]
}
const spot = (o: number[], yaw: number, tip: number, r: number) => [
  o[0] + r * Math.sin(yaw) * Math.cos(tip),
  o[1] + r * Math.sin(tip),
  o[2] - r * Math.cos(yaw) * Math.cos(tip),
]
/** Turns by an angle: around what it looks at, or on the spot. */
export function turn(p: Pose, yaw: number, tip: number, hand: Hand): Pose {
  if (hand === 'look') {
    const [a, b, r] = polar(p.pos, p.poi)
    return { ...p, poi: spot(p.pos, a + yaw, limit(b - tip, 1.5), r) }
  }
  const [a, b, r] = polar(p.poi, p.pos)
  return { ...p, pos: spot(p.poi, a - yaw, limit(b - tip, 1.5), r) }
}
/** Slides sideways, up and down. In pixels of the picture, so things follow the finger. */
export function slide(p: Pose, dx: number, dy: number): Pose {
  const m = lookAt(p.pos, p.poi, p.roll),
    s = len(p.pos.map((v, i) => v - p.poi[i])) / p.zoom,
    d = [0, 1, 2].map(i => -(m[i * 4] * dx + m[i * 4 + 1] * dy) * s)
  return { ...p, pos: p.pos.map((v, i) => v + d[i]), poi: p.poi.map((v, i) => v + d[i]) }
}
/** Goes nearer or farther. Looking around, it walks forward instead. */
export function nearer(p: Pose, k: number, hand: Hand): Pose {
  const d = p.poi.map((v, i) => v - p.pos[i])
  if (hand === 'look') {
    const go = d.map(v => v * (k - 1) * 0.8)
    return { ...p, pos: p.pos.map((v, i) => v + go[i]), poi: p.poi.map((v, i) => v + go[i]) }
  }
  const r = Math.max(40, Math.min(60000, len(d) / k)) / len(d)
  return { ...p, pos: p.poi.map((v, i) => v - d[i] * r) }
}

export interface Shot {
  t: number
  v: number[]
}
/** Only the samples that matter: what's left out is less than `tol` away from the line between its neighbours. */
export function thin(s: Shot[], tol: number): Shot[] {
  if (s.length < 3) return s
  const out = [s[0]],
    walk = (a: number, b: number) => {
      let far = 0,
        at = -1
      for (let i = a + 1; i < b; i++) {
        const u = (s[i].t - s[a].t) / (s[b].t - s[a].t || 1),
          d = Math.hypot(...s[i].v.map((x, k) => x - (s[a].v[k] + (s[b].v[k] - s[a].v[k]) * u)))
        if (d > far) {
          far = d
          at = i
        }
      }
      if (far > tol) {
        walk(a, at)
        walk(at, b)
      } else out.push(s[b])
    }
  walk(0, s.length - 1)
  return out
}
/** Which way the back of the phone points: how far round, and how far up. */
export function aim(alpha: number, beta: number, gamma: number): [number, number] {
  const D = Math.PI / 180,
    [a, b, g] = [alpha * D, beta * D, gamma * D],
    // the phone's own "into the screen", turned the way the browser describes: Z, then X, then Y
    x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g)),
    y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g)),
    z = -(Math.cos(b) * Math.cos(g))
  return [Math.atan2(x, y), Math.asin(limit(z, 1))]
}
