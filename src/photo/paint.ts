import type { Contour, Curve, Gradient, RGB } from './types'
const c1 = (x: number) => Math.max(0, Math.min(1, x))
/** Where t falls between two stops, bent by the middle marker. */
const bend = (t: number, mid = 0.5) => (mid === 0.5 ? t : t < mid ? (t / mid) * 0.5 : 0.5 + ((t - mid) / (1 - mid)) * 0.5)
export function gradAt(g: Gradient, t: number): [number, number, number, number] {
  const cs = g.stops,
    as = g.alpha
  let r: RGB, a: number
  if (t <= cs[0].at) r = cs[0].c
  else if (t >= cs[cs.length - 1].at) r = cs[cs.length - 1].c
  else {
    let i = 0
    while (cs[i + 1].at < t) i++
    const p = cs[i],
      q = cs[i + 1],
      k = bend((t - p.at) / (q.at - p.at || 1), p.mid)
    r = [p.c[0] + (q.c[0] - p.c[0]) * k, p.c[1] + (q.c[1] - p.c[1]) * k, p.c[2] + (q.c[2] - p.c[2]) * k]
  }
  if (!as.length) a = 1
  else if (t <= as[0].at) a = as[0].a
  else if (t >= as[as.length - 1].at) a = as[as.length - 1].a
  else {
    let i = 0
    while (as[i + 1].at < t) i++
    const p = as[i],
      q = as[i + 1]
    a = p.a + (q.a - p.a) * bend((t - p.at) / (q.at - p.at || 1), p.mid)
  }
  if (g.noise) {
    const n = (s: number) => {
      let v = 0,
        w = 0.5,
        f = 4
      for (let o = 0; o < 6; o++) {
        const x = t * f,
          i = Math.floor(x),
          u = x - i,
          h = (k: number) => {
            const y = Math.sin(k * 127.1 + s * 311.7 + g.noise!.seed * 74.7) * 43758.5453
            return y - Math.floor(y)
          }
        v += w * (h(i) + (h(i + 1) - h(i)) * u * u * (3 - 2 * u))
        w *= g.noise!.rough
        f *= 2
      }
      return v
    }
    r = [c1(n(1)), c1(n(2)), c1(n(3))]
  }
  return [r[0], r[1], r[2], a]
}
/** 1024 colors along a gradient, not multiplied by alpha. */
export function gradLut(g: Gradient, reverse = false, n = 1024) {
  const o = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const c = gradAt(g, reverse ? 1 - i / (n - 1) : i / (n - 1))
    for (let k = 0; k < 4; k++) o[i * 4 + k] = Math.round(c[k] * 255)
  }
  return o
}
/** The smooth line through the points of a curve, as 256 values. Points are 0 to 255. */
export function curveLut(pts: Curve): Uint8Array {
  const p = [...pts].sort((a, b) => a[0] - b[0]),
    n = p.length,
    o = new Uint8Array(256)
  if (!n) return o.map((_, i) => i)
  if (n === 1) return o.fill(p[0][1])
  // a natural cubic spline
  const m = new Array(n).fill(0),
    u = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    const sg = (p[i][0] - p[i - 1][0]) / (p[i + 1][0] - p[i - 1][0]),
      q = sg * m[i - 1] + 2
    m[i] = (sg - 1) / q
    const d = (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0] || 1) - (p[i][1] - p[i - 1][1]) / (p[i][0] - p[i - 1][0] || 1)
    u[i] = ((6 * d) / (p[i + 1][0] - p[i - 1][0]) - sg * u[i - 1]) / q
  }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i]
  for (let x = 0, i = 0; x < 256; x++) {
    if (x <= p[0][0]) {
      o[x] = Math.round(p[0][1])
      continue
    }
    if (x >= p[n - 1][0]) {
      o[x] = Math.round(p[n - 1][1])
      continue
    }
    while (p[i + 1][0] < x) i++
    const h = p[i + 1][0] - p[i][0],
      a = (p[i + 1][0] - x) / h,
      b = (x - p[i][0]) / h
    o[x] = Math.round(
      Math.max(0, Math.min(255, a * p[i][1] + b * p[i + 1][1] + (((a * a * a - a) * m[i] + (b * b * b - b) * m[i + 1]) * h * h) / 6)),
    )
  }
  return o
}
export const CONTOURS: [string, Contour][] = [
  [
    'Linear',
    [
      [0, 0],
      [1, 1],
    ],
  ],
  [
    'Cone',
    [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
  ],
  [
    'Cone, upside down',
    [
      [0, 1],
      [0.5, 0],
      [1, 1],
    ],
  ],
  [
    'Gaussian',
    [
      [0, 0],
      [0.2, 0.06],
      [0.5, 0.5],
      [0.8, 0.94],
      [1, 1],
    ],
  ],
  [
    'Half Round',
    [
      [0, 0],
      [0.1, 0.43],
      [0.3, 0.71],
      [0.6, 0.92],
      [1, 1],
    ],
  ],
  [
    'Cove, Deep',
    [
      [0, 0],
      [0.4, 0.08],
      [0.7, 0.29],
      [0.9, 0.57],
      [1, 1],
    ],
  ],
  [
    'Ring',
    [
      [0, 0],
      [0.4, 0.1],
      [0.5, 1],
      [0.6, 0.1],
      [1, 0],
    ],
  ],
  [
    'Ring, Double',
    [
      [0, 0],
      [0.2, 0.9],
      [0.4, 0.1],
      [0.6, 0.9],
      [0.8, 0.1],
      [1, 0.9],
    ],
  ],
  [
    'Rounded Steps',
    [
      [0, 0],
      [0.1, 0.3],
      [0.35, 0.35],
      [0.45, 0.65],
      [0.7, 0.7],
      [0.8, 1],
      [1, 1],
    ],
  ],
  [
    'Rolling Slope',
    [
      [0, 0.3],
      [0.2, 0.7],
      [0.5, 0.35],
      [0.8, 0.9],
      [1, 0.75],
    ],
  ],
  [
    'Sawtooth',
    [
      [0, 0],
      [0.32, 1],
      [0.34, 0],
      [0.65, 1],
      [0.67, 0],
      [1, 1],
    ],
  ],
]
export function contourLut(c?: Contour) {
  const o = new Uint8Array(1024)
  const l = curveLut(
    (
      c ?? [
        [0, 0],
        [1, 1],
      ]
    ).map(p => [p[0] * 255, p[1] * 255] as [number, number]),
  )
  for (let i = 0; i < 256; i++) o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = o[i * 4 + 3] = l[i]
  return o
}
export const hexOf = (c: RGB) =>
  c
    .map(x =>
      Math.round(c1(x) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export const fromHex = (h: string): RGB | null => {
  h = h.replace(/[^0-9a-f]/gi, '')
  if (h.length === 3) h = [...h].map(x => x + x).join('')
  if (h.length !== 6) return null
  const n = parseInt(h, 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
export const cssOf = (c: RGB, a = 1) =>
  `rgba(${Math.round(c1(c[0]) * 255)},${Math.round(c1(c[1]) * 255)},${Math.round(c1(c[2]) * 255)},${a})`
export function toHsb([r, g, b]: RGB): RGB {
  const x = Math.max(r, g, b),
    d = x - Math.min(r, g, b)
  let h = 0
  if (d) h = x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, x ? (d / x) * 100 : 0, x * 100]
}
export function fromHsb([h, s, v]: RGB): RGB {
  s /= 100
  v /= 100
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5), f(3), f(1)]
}
export const toCmyk = ([r, g, b]: RGB) => {
  const k = 1 - Math.max(r, g, b)
  return k >= 1 ? [0, 0, 0, 100] : [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k].map(x => Math.round(x * 100))
}
/** L, a, b (D50-ish) for the color picker. */
export function toLab(c: RGB): RGB {
  const l = c.map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)),
    f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116),
    x = f((l[0] * 0.4124 + l[1] * 0.3576 + l[2] * 0.1805) / 0.9505),
    y = f(l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722),
    z = f((l[0] * 0.0193 + l[1] * 0.1192 + l[2] * 0.9505) / 1.089)
  return [Math.round(116 * y - 16), Math.round(500 * (x - y)), Math.round(200 * (y - z))]
}
