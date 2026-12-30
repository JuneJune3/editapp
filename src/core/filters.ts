/**
 * Filters. The number of each one is saved in projects, so new ones only ever go at the end (tests/filters.test.ts holds on to that).
 * The first eight are formulas on the graphics chip. The rest are color tables, made from the same recipes the photo editor uses.
 */
import { look, LOOKS as PHOTO, type Look } from '../photo/presets/looks'

export interface Filter {
  name: string
  cat: string
  f?: Look
}
const photo = (id: string, cat: string): Filter => {
  const l = PHOTO.find(l => l.id === id)!
  return { name: l.name, cat, f: l.f }
}
const mk = (name: string, cat: string, o: Parameters<typeof look>[0]): Filter => ({ name, cat, f: look(o) })
export const FILTERS: Filter[] = [
  { name: 'Teal & orange', cat: 'Movie' },
  { name: 'Faded film', cat: 'Film' },
  { name: 'Cold steel', cat: 'Movie' },
  { name: 'Golden hour', cat: 'Nature' },
  { name: 'Bleach bypass', cat: 'Movie' },
  { name: 'Noir', cat: 'Mono' },
  { name: 'Neon night', cat: 'Night' },
  { name: 'Crisp HDR', cat: 'Nature' },
  photo('warm-film', 'Film'),
  photo('cool-film', 'Film'),
  photo('slide-film', 'Film'),
  photo('cross-processed', 'Film'),
  photo('night', 'Night'),
  photo('sunset', 'Nature'),
  photo('green-code', 'Movie'),
  photo('moonlight', 'Night'),
  photo('soft-mono', 'Mono'),
  photo('punchy-mono', 'Mono'),
  photo('red-filter', 'Mono'),
  photo('silver-mono', 'Mono'),
  photo('old-photo', 'Retro'),
  photo('seventies', 'Retro'),
  photo('washed-summer', 'Retro'),
  photo('retro-print', 'Retro'),
  photo('creamy-skin', 'Portrait'),
  photo('rose-tint', 'Portrait'),
  photo('editorial-matte', 'Portrait'),
  photo('golden-glow', 'Portrait'),
  photo('vivid-land', 'Nature'),
  photo('deep-sky', 'Nature'),
  photo('autumn-leaves', 'Nature'),
  photo('navy-and-cream', 'Two tones'),
  photo('purple-and-peach', 'Two tones'),
  photo('forest-and-sand', 'Two tones'),
  photo('teal-and-coral', 'Two tones'),
  mk('Porcelain', 'Portrait', { gamma: 0.84, con: 0.1, sat: 0.86, mid: [0.01, 0.008, 0.016], lift: 0.03, roll: 0.01 }),
  mk('Peach', 'Portrait', { gamma: 0.9, sat: 1.02, con: 0.08, mid: [0.05, 0.014, -0.004], hi: [0.02, 0.006, -0.02], lift: 0.03 }),
  mk('Sun-kissed', 'Portrait', { vib: 0.2, con: 0.18, lo: [0.02, 0, -0.01], mid: [0.055, 0.018, -0.05] }),
  mk('Tasty', 'Food', { vib: 0.4, sat: 1.08, con: 0.2, gamma: 0.92, mid: [0.035, 0.01, -0.03] }),
  mk('Fresh Greens', 'Food', { vib: 0.35, con: 0.15, gamma: 0.9, mid: [-0.012, 0.022, -0.008], hi: [0.005, 0.01, 0.005] }),
  mk('Bakery', 'Food', { sat: 0.98, con: 0.1, gamma: 0.93, lo: [0.03, 0.012, 0], mid: [0.055, 0.025, -0.035], lift: 0.035 }),
  mk('Berry', 'Food', { vib: 0.3, con: 0.22, mid: [0.03, -0.012, 0.02], hi: [0.012, 0, 0.008] }),
  mk('Blue Hour', 'Night', {
    exp: 0.92,
    sat: 0.95,
    con: 0.22,
    lo: [-0.01, 0.005, 0.06],
    mid: [-0.045, 0.005, 0.075],
    hi: [0.03, 0.012, -0.02],
  }),
  mk('City Rain', 'Night', { sat: 0.85, con: 0.32, lo: [-0.02, 0.02, 0.05], mid: [-0.03, 0.02, 0.03], hi: [0.03, 0.015, -0.06] }),
  mk('Pink Neon', 'Night', { sat: 1.1, con: 0.25, lo: [0.02, -0.01, 0.09], mid: [0.06, -0.045, 0.06], hi: [0.03, -0.03, 0.02] }),
  mk('Arcade', 'Night', { split: 0.35, sat: 1.15, con: 0.3, lo: [0.02, -0.01, 0.08], mid: [0.02, -0.03, 0.05] }),
  mk('Desert', 'Movie', { sat: 0.82, con: 0.28, lo: [0.02, 0.004, -0.02], mid: [0.07, 0.025, -0.07], hi: [0.03, 0.01, -0.09] }),
  mk('Emerald', 'Movie', { sat: 0.8, con: 0.3, lo: [-0.02, 0.022, 0.012], mid: [-0.035, 0.03, -0.004], hi: [0.02, 0.014, -0.045] }),
  mk('Winter Story', 'Movie', { sat: 0.62, con: 0.25, gamma: 0.96, lo: [-0.01, 0.004, 0.04], mid: [-0.03, -0.002, 0.04], lift: 0.025 }),
  mk('Thriller', 'Movie', { exp: 0.88, sat: 0.55, con: 0.45, lo: [-0.015, 0.01, 0.02], mid: [-0.02, 0.012, 0.008] }),
  mk('Disposable', 'Retro', {
    sat: 1.08,
    con: 0.3,
    cross: [0.12, 0.05, -0.2],
    lo: [0, 0.012, 0.03],
    mid: [0.03, 0.01, -0.02],
    lift: 0.045,
    roll: 0.015,
  }),
  mk('Camcorder 99', 'Retro', { sat: 0.88, con: -0.06, mid: [0.012, 0.018, -0.012], hi: [0.02, 0.025, -0.02], lift: 0.075, roll: 0.05 }),
  mk('Sepia', 'Retro', {
    mono: [0.35, 0.5, 0.15],
    con: 0.08,
    lo: [0.03, 0.01, -0.02],
    mid: [0.11, 0.05, -0.06],
    hi: [0.03, 0.02, -0.08],
    lift: 0.025,
  }),
  mk('Morning', 'Nature', { gamma: 0.86, sat: 0.94, con: 0.06, mid: [0.02, 0.012, -0.012], hi: [0.02, 0.014, -0.03], lift: 0.035 }),
  mk('Lagoon', 'Nature', { vib: 0.35, con: 0.18, lo: [-0.02, 0.012, 0.03], mid: [-0.045, 0.02, 0.03] }),
  mk('Pine', 'Nature', { sat: 0.86, con: 0.26, lo: [-0.012, 0.012, 0.008], mid: [-0.02, 0.018, -0.012] }),
  mk('Charcoal', 'Mono', { mono: [0.3, 0.55, 0.15], con: 0.75, exp: 0.86, lift: 0.012 }),
  mk('Mist', 'Mono', { mono: [0.3, 0.5, 0.2], con: -0.18, gamma: 0.86, lift: 0.11, roll: 0.02, lo: [0, 0.002, 0.008] }),
  mk('Pink and Blue', 'Two tones', {
    tones: [
      [0.05, 0.07, 0.35],
      [0.95, 0.35, 0.62],
      [1, 0.93, 0.9],
    ],
    keep: 0.06,
  }),
  mk('Lime Pop', 'Two tones', {
    tones: [
      [0.05, 0.05, 0.12],
      [0.35, 0.62, 0.15],
      [0.93, 1, 0.55],
    ],
    keep: 0.05,
  }),
]
export const FILTER_CATS = ['Portrait', 'Movie', 'Film', 'Retro', 'Nature', 'Food', 'Night', 'Mono', 'Two tones']
const N = 17
export const TABLE = { n: N, w: N * N, h: N }
/** A filter as a cube of colors laid out flat: red across, blue in blocks, green down. */
export function table(i: number): Uint8ClampedArray<ArrayBuffer> {
  const f = FILTERS[i]?.f ?? ((r: number, g: number, b: number) => [r, g, b] as [number, number, number]),
    px = new Uint8ClampedArray(N * N * N * 4)
  for (let b = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++) {
        const c = f(r / (N - 1), g / (N - 1), b / (N - 1)),
          k = (g * N * N + b * N + r) * 4
        for (let q = 0; q < 3; q++) px[k + q] = Math.round(c[q] * 255)
        px[k + 3] = 255
      }
  return px
}

/** The eight colors of "HSL", where each sits on the color wheel. */
export const HUES: [id: string, name: string, deg: number][] = [
  ['r', 'Red', 0],
  ['o', 'Orange', 30],
  ['y', 'Yellow', 60],
  ['g', 'Green', 120],
  ['a', 'Aqua', 180],
  ['b', 'Blue', 225],
  ['p', 'Purple', 275],
  ['m', 'Pink', 320],
]
export const LINES: [id: string, name: string, css: string][] = [
  ['m', 'All', '#f4f1ee'],
  ['r', 'Red', '#ff6259'],
  ['g', 'Green', '#4fd07a'],
  ['b', 'Blue', '#5b9dff'],
]
/** A smooth line through five heights, evenly spread, that never swings past them. Gives 256 steps. */
export function curve(y: number[]): number[] {
  const d = [0, 1, 2, 3].map(i => y[i + 1] - y[i]),
    m = y.map((_, i) => (i === 0 ? d[0] : i === 4 ? d[3] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])))
  return Array.from({ length: 256 }, (_, k) => {
    const x = (k / 255) * 4,
      i = Math.min(3, Math.floor(x)),
      t = x - i,
      a = t * t * t,
      b = t * t
    return Math.max(0, Math.min(1, (2 * a - 3 * b + 1) * y[i] + (a - 2 * b + t) * m[i] + (3 * b - 2 * a) * y[i + 1] + (a - b) * m[i + 1]))
  })
}
