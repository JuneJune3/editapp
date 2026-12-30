/** Small tools for making pictures from code: seeded random numbers, noise that repeats, cells. */
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const TAU = Math.PI * 2

/** The same seed always gives the same numbers, 0 to 1. */
export function rng(seed: number) {
  let s = seed >>> 0
  return (a = 0, b = 1) => {
    let t = (s = (s + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return a + (b - a) * (((t ^ (t >>> 14)) >>> 0) / 4294967296)
  }
}
export type Rand = ReturnType<typeof rng>
export function hash(x: number, y: number, s = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const wrap = (i: number, p: number) => ((i % p) + p) % p
const grad = (ix: number, iy: number, s: number, dx: number, dy: number) => {
  const a = hash(ix, iy, s) * TAU
  return Math.cos(a) * dx + Math.sin(a) * dy
}
/** Gradient noise, about -0.7 to 0.7, repeating every px by py (whole numbers). */
export function noise(x: number, y: number, s = 0, px = 4096, py = 4096) {
  const i = Math.floor(x),
    j = Math.floor(y),
    fx = x - i,
    fy = y - j,
    a = wrap(i, px),
    b = wrap(j, py),
    c = wrap(i + 1, px),
    d = wrap(j + 1, py)
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
    v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  return lerp(
    lerp(grad(a, b, s, fx, fy), grad(c, b, s, fx - 1, fy), u),
    lerp(grad(a, d, s, fx, fy - 1), grad(c, d, s, fx - 1, fy - 1), u),
    v,
  )
}
/** Layered noise, about 0 to 1 around 0.5. */
export function fbm(x: number, y: number, s = 0, oct = 4, px = 4096, py = 4096) {
  let v = 0,
    a = 1,
    n = 0,
    f = 1
  for (let o = 0; o < oct; o++) {
    v += a * noise(x * f, y * f, s + o * 17, px * f, py * f)
    n += a
    a *= 0.5
    f *= 2
  }
  return clamp(0.5 + (v / n) * 1.1)
}
/** Cells around scattered points, repeating every px by py: distance to the nearest (f1) and second (f2), and which cell. */
export function cells(x: number, y: number, s = 0, px = 4096, py = 4096, jit = 1) {
  const i = Math.floor(x),
    j = Math.floor(y)
  let f1 = 9,
    f2 = 9,
    id = 0,
    cx = 0,
    cy = 0
  for (let b = j - 1; b <= j + 1; b++)
    for (let a = i - 1; a <= i + 1; a++) {
      const u = wrap(a, px),
        v = wrap(b, py)
      const qx = a + 0.5 + (hash(u, v, s) - 0.5) * jit,
        qy = b + 0.5 + (hash(u, v, s + 1) - 0.5) * jit,
        d = Math.hypot(x - qx, y - qy)
      if (d < f1) {
        f2 = f1
        f1 = d
        id = hash(u, v, s + 2)
        cx = qx
        cy = qy
      } else if (d < f2) f2 = d
    }
  return { f1, f2, id, cx, cy }
}
