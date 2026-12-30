/** Color looks: each takes a color (0 to 1) and gives the new one. They're sampled into color tables. */
import { clamp, lerp, smooth } from './noise'

type C = [number, number, number]
export type Look = (r: number, g: number, b: number) => C
const luma = (c: C) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
/** ease into the ends so nothing clips hard */
const end = (v: number) => (v < 0.03 ? 0.03 * Math.exp((v - 0.03) / 0.03) : v > 0.97 ? 1 - 0.03 * Math.exp((0.97 - v) / 0.03) : v)
const each = (c: C, f: (v: number, i: number) => number): C => [f(c[0], 0), f(c[1], 1), f(c[2], 2)]
export interface Recipe {
  /** how much each color goes into gray, for black and white */ mono?: C
  sat?: number
  /** more for dull colors, less for strong ones */ vib?: number
  /** turn colors toward two hues, warm and cool */ split?: number
  con?: number
  gamma?: number
  exp?: number
  /** color added to shadows, middle tones, highlights (small numbers) */ lo?: C
  mid?: C
  hi?: C
  /** lifted blacks and softened whites */ lift?: number
  roll?: number
  /** each channel's own contrast */ cross?: C
  /** shadows, (middle), highlights: replace colors by these, by brightness */ tones?: C[]
  keep?: number
}
export function look(o: Recipe): Look {
  const {
    sat = 1,
    vib = 0,
    split = 0,
    con = 0,
    gamma = 1,
    exp = 1,
    lo = [0, 0, 0],
    mid = [0, 0, 0],
    hi = [0, 0, 0],
    lift = 0,
    roll = 0,
    cross,
    tones,
    keep = 0,
  } = o
  return (r, g, b) => {
    let c: C = [r, g, b]
    if (o.mono) {
      const y = c[0] * o.mono[0] + c[1] * o.mono[1] + c[2] * o.mono[2]
      c = [y, y, y]
    }
    let y = luma(c)
    if (split) {
      const t = smooth(-0.25, 0.25, (c[0] - c[2]) * 0.8 + (c[0] - c[1]) * 0.2),
        to = [lerp(-0.5, 0.5, t), lerp(0.12, -0.05, t), lerp(0.45, -0.5, t)],
        k = split * Math.min(1, (Math.max(...c) - Math.min(...c)) * 1.5 + 0.25) * y * (1 - y) * 2
      c = each(c, (v, i) => v + to[i] * k)
    }
    y = luma(c)
    const s = sat * (1 + vib * (1 - (Math.max(...c) - Math.min(...c))))
    c = each(c, v => clamp((y + (v - y) * s) * exp) ** gamma)
    // an S curve that keeps black, middle gray and white
    c = each(c, (v, i) => lerp(v, v * v * (3 - 2 * v), con + (cross?.[i] ?? 0)))
    if (tones) {
      const t = clamp(luma(c)),
        n = tones.length - 1,
        j = Math.min(n - 1, (t * n) | 0),
        k = t * n - j
      c = each(c, (v, i) => lerp(lerp(tones[j][i], tones[j + 1][i], k), v, keep))
    }
    y = luma(c)
    const wl = (1 - y) ** 2,
      wh = y * y,
      wm = 4 * y * (1 - y)
    return each(c, (v, i) => end(lift + (v + lo[i] * wl + mid[i] * wm + hi[i] * wh) * (1 - lift - roll)))
  }
}

export const LOOKS: { id: string; name: string; group: string; f: Look }[] = []
const add = (group: string, list: [string, Recipe][]) => {
  for (const [name, o] of list) LOOKS.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, group, f: look(o) })
}
add('Film', [
  ['Warm Film', { con: 0.25, sat: 1.05, lo: [0.025, 0.005, -0.02], mid: [0.03, 0.008, -0.025], hi: [0.02, 0.01, -0.04], lift: 0.025 }],
  ['Cool Film', { con: 0.22, sat: 0.92, lo: [-0.02, 0.01, 0.04], mid: [-0.02, 0.005, 0.025], hi: [-0.02, 0, 0.02], lift: 0.02 }],
  ['Faded Film', { con: -0.05, sat: 0.76, lo: [0.01, 0.02, 0.04], hi: [0.02, 0.01, -0.03], lift: 0.11, roll: 0.07 }],
  ['Slide Film', { con: 0.42, sat: 1.22, vib: 0.15, lo: [0, -0.01, 0.02], mid: [0.01, 0, 0], exp: 1.02 }],
  ['Cross Processed', { sat: 1.1, con: 0.15, cross: [0.35, 0.2, -0.45], lo: [-0.03, 0.02, 0.08], hi: [0.05, 0.04, -0.1] }],
])
add('Cinema', [
  ['Teal and Orange', { split: 0.3, con: 0.25, sat: 1.05, lo: [-0.04, 0.01, 0.04], hi: [0.03, 0.005, -0.03] }],
  ['Bleach Bypass', { sat: 0.45, con: 0.6, gamma: 0.95, lo: [-0.01, 0, 0.01], roll: 0.02 }],
  ['Night', { exp: 0.72, gamma: 1.12, sat: 0.6, con: 0.15, lo: [-0.01, 0.005, 0.05], mid: [-0.07, -0.02, 0.07], hi: [-0.12, -0.04, 0.03] }],
  ['Noir', { mono: [0.35, 0.5, 0.15], con: 0.7, gamma: 1.12 }],
  ['Sunset', { sat: 1.12, con: 0.15, lo: [0.03, -0.015, 0.03], mid: [0.1, 0, -0.08], hi: [0.06, -0.01, -0.14] }],
  ['Green Code', { sat: 0.5, con: 0.35, gamma: 1.08, lo: [-0.015, 0.02, -0.01], mid: [-0.08, 0.06, -0.07], hi: [-0.1, 0.03, -0.1] }],
  ['Moonlight', { exp: 0.82, sat: 0.4, con: 0.2, lo: [0, 0.01, 0.06], mid: [-0.05, 0, 0.08], hi: [-0.08, -0.02, 0.02], lift: 0.02 }],
])
add('Black and white', [
  ['Soft Mono', { mono: [0.3, 0.55, 0.15], con: -0.05, lift: 0.05, roll: 0.03 }],
  ['Punchy Mono', { mono: [0.25, 0.65, 0.1], con: 0.55 }],
  ['Red Filter', { mono: [0.75, 0.25, 0], con: 0.3 }],
  ['Silver Mono', { mono: [0.22, 0.68, 0.1], con: 0.25, gamma: 0.92, lo: [-0.005, 0, 0.015], hi: [0.008, 0.006, 0] }],
])
add('Vintage', [
  [
    'Old Photo',
    {
      mono: [0.3, 0.55, 0.15],
      con: -0.1,
      lo: [0.06, 0.025, -0.015],
      mid: [0.09, 0.045, -0.04],
      hi: [0.03, 0.02, -0.07],
      lift: 0.07,
      roll: 0.04,
    },
  ],
  ['Seventies', { sat: 0.85, con: 0.1, lo: [0.04, 0.01, -0.01], mid: [0.06, 0.025, -0.06], hi: [0.02, 0, -0.11], lift: 0.07 }],
  ['Washed Summer', { sat: 0.8, gamma: 0.9, lo: [-0.01, 0.03, 0.06], hi: [0.05, 0.02, -0.05], lift: 0.08 }],
  ['Retro Print', { sat: 0.9, con: 0.3, cross: [0.1, 0, -0.35], lo: [0.01, 0, 0.03], hi: [0.03, 0.01, -0.06], lift: 0.05, roll: 0.05 }],
])
add('Fashion and portrait', [
  ['Creamy Skin', { gamma: 0.9, con: 0.12, sat: 0.92, mid: [0.025, 0.008, -0.012], lift: 0.035, roll: 0.02 }],
  ['Rose Tint', { sat: 0.95, con: 0.1, lo: [0.02, -0.01, 0.02], mid: [0.04, -0.012, 0.012], hi: [0.01, -0.005, 0], lift: 0.04 }],
  ['Editorial Matte', { sat: 0.7, con: 0.4, lo: [-0.01, 0.005, 0.02], lift: 0.08, roll: 0.04 }],
  ['Golden Glow', { gamma: 0.93, vib: 0.25, con: 0.1, mid: [0.045, 0.022, -0.045], hi: [0.02, 0.015, -0.05] }],
])
add('Landscape', [
  ['Vivid Land', { vib: 0.55, sat: 1.08, con: 0.28 }],
  ['Deep Sky', { vib: 0.3, con: 0.25, split: 0.1, lo: [-0.01, 0, 0.025], mid: [-0.025, 0, 0.035] }],
  ['Autumn Leaves', { sat: 1.12, con: 0.2, split: 0.12, mid: [0.06, -0.005, -0.06] }],
])
add('Duotone', [
  [
    'Navy and Cream',
    {
      tones: [
        [0.06, 0.11, 0.25],
        [0.96, 0.93, 0.82],
      ],
      keep: 0.05,
    },
  ],
  [
    'Purple and Peach',
    {
      tones: [
        [0.17, 0.05, 0.32],
        [0.75, 0.32, 0.5],
        [1, 0.84, 0.68],
      ],
    },
  ],
  [
    'Forest and Sand',
    {
      tones: [
        [0.04, 0.19, 0.14],
        [0.94, 0.85, 0.65],
      ],
      keep: 0.08,
    },
  ],
  [
    'Teal and Coral',
    {
      tones: [
        [0, 0.2, 0.27],
        [0.93, 0.45, 0.4],
        [1, 0.9, 0.78],
      ],
      keep: 0.05,
    },
  ],
])
