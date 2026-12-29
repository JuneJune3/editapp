/**
 * Filters. The number of each one is saved in projects, so new ones only ever go at the end (tests/filters.test.ts holds on to that).
 * The first eight are formulas on the graphics chip. The rest are color tables, made from the same recipes the photo editor uses.
 */
import { look, LOOKS as PHOTO, type Look } from '../photo/presets/looks'

export interface Filter { name: string; cat: string; f?: Look }
const photo = (id: string, cat: string): Filter => { const l = PHOTO.find(l => l.id === id)!; return { name: l.name, cat, f: l.f } }
const mk = (name: string, cat: string, o: Parameters<typeof look>[0]): Filter => ({ name, cat, f: look(o) })
export const FILTERS: Filter[] = [
  { name: 'Teal & orange', cat: 'Movie' }, { name: 'Faded film', cat: 'Film' }, { name: 'Cold steel', cat: 'Movie' }, { name: 'Golden hour', cat: 'Nature' }, { name: 'Bleach bypass', cat: 'Movie' }, { name: 'Noir', cat: 'Mono' }, { name: 'Neon night', cat: 'Night' }, { name: 'Crisp HDR', cat: 'Nature' },
  photo('warm-film', 'Film'), photo('cool-film', 'Film'), photo('slide-film', 'Film'), photo('cross-processed', 'Film'),
  photo('night', 'Night'), photo('sunset', 'Nature'), photo('green-code', 'Movie'), photo('moonlight', 'Night'),
  photo('soft-mono', 'Mono'), photo('punchy-mono', 'Mono'), photo('red-filter', 'Mono'), photo('silver-mono', 'Mono'),
  photo('old-photo', 'Retro'), photo('seventies', 'Retro'), photo('washed-summer', 'Retro'), photo('retro-print', 'Retro'),
  photo('creamy-skin', 'Portrait'), photo('rose-tint', 'Portrait'), photo('editorial-matte', 'Portrait'), photo('golden-glow', 'Portrait'),
  photo('vivid-land', 'Nature'), photo('deep-sky', 'Nature'), photo('autumn-leaves', 'Nature'),
  photo('navy-and-cream', 'Two tones'), photo('purple-and-peach', 'Two tones'), photo('forest-and-sand', 'Two tones'), photo('teal-and-coral', 'Two tones'),
  mk('Porcelain', 'Portrait', { gamma: .84, con: .1, sat: .86, mid: [.01, .008, .016], lift: .03, roll: .01 }),
  mk('Peach', 'Portrait', { gamma: .9, sat: 1.02, con: .08, mid: [.05, .014, -.004], hi: [.02, .006, -.02], lift: .03 }),
  mk('Sun-kissed', 'Portrait', { vib: .2, con: .18, lo: [.02, 0, -.01], mid: [.055, .018, -.05] }),
  mk('Tasty', 'Food', { vib: .4, sat: 1.08, con: .2, gamma: .92, mid: [.035, .01, -.03] }),
  mk('Fresh Greens', 'Food', { vib: .35, con: .15, gamma: .9, mid: [-.012, .022, -.008], hi: [.005, .01, .005] }),
  mk('Bakery', 'Food', { sat: .98, con: .1, gamma: .93, lo: [.03, .012, 0], mid: [.055, .025, -.035], lift: .035 }),
  mk('Berry', 'Food', { vib: .3, con: .22, mid: [.03, -.012, .02], hi: [.012, 0, .008] }),
  mk('Blue Hour', 'Night', { exp: .92, sat: .95, con: .22, lo: [-.01, .005, .06], mid: [-.045, .005, .075], hi: [.03, .012, -.02] }),
  mk('City Rain', 'Night', { sat: .85, con: .32, lo: [-.02, .02, .05], mid: [-.03, .02, .03], hi: [.03, .015, -.06] }),
  mk('Pink Neon', 'Night', { sat: 1.1, con: .25, lo: [.02, -.01, .09], mid: [.06, -.045, .06], hi: [.03, -.03, .02] }),
  mk('Arcade', 'Night', { split: .35, sat: 1.15, con: .3, lo: [.02, -.01, .08], mid: [.02, -.03, .05] }),
  mk('Desert', 'Movie', { sat: .82, con: .28, lo: [.02, .004, -.02], mid: [.07, .025, -.07], hi: [.03, .01, -.09] }),
  mk('Emerald', 'Movie', { sat: .8, con: .3, lo: [-.02, .022, .012], mid: [-.035, .03, -.004], hi: [.02, .014, -.045] }),
  mk('Winter Story', 'Movie', { sat: .62, con: .25, gamma: .96, lo: [-.01, .004, .04], mid: [-.03, -.002, .04], lift: .025 }),
  mk('Thriller', 'Movie', { exp: .88, sat: .55, con: .45, lo: [-.015, .01, .02], mid: [-.02, .012, .008] }),
  mk('Disposable', 'Retro', { sat: 1.08, con: .3, cross: [.12, .05, -.2], lo: [0, .012, .03], mid: [.03, .01, -.02], lift: .045, roll: .015 }),
  mk('Camcorder 99', 'Retro', { sat: .88, con: -.06, mid: [.012, .018, -.012], hi: [.02, .025, -.02], lift: .075, roll: .05 }),
  mk('Sepia', 'Retro', { mono: [.35, .5, .15], con: .08, lo: [.03, .01, -.02], mid: [.11, .05, -.06], hi: [.03, .02, -.08], lift: .025 }),
  mk('Morning', 'Nature', { gamma: .86, sat: .94, con: .06, mid: [.02, .012, -.012], hi: [.02, .014, -.03], lift: .035 }),
  mk('Lagoon', 'Nature', { vib: .35, con: .18, lo: [-.02, .012, .03], mid: [-.045, .02, .03] }),
  mk('Pine', 'Nature', { sat: .86, con: .26, lo: [-.012, .012, .008], mid: [-.02, .018, -.012] }),
  mk('Charcoal', 'Mono', { mono: [.3, .55, .15], con: .75, exp: .86, lift: .012 }),
  mk('Mist', 'Mono', { mono: [.3, .5, .2], con: -.18, gamma: .86, lift: .11, roll: .02, lo: [0, .002, .008] }),
  mk('Pink and Blue', 'Two tones', { tones: [[.05, .07, .35], [.95, .35, .62], [1, .93, .9]], keep: .06 }),
  mk('Lime Pop', 'Two tones', { tones: [[.05, .05, .12], [.35, .62, .15], [.93, 1, .55]], keep: .05 }),
]
export const FILTER_CATS = ['Portrait', 'Movie', 'Film', 'Retro', 'Nature', 'Food', 'Night', 'Mono', 'Two tones']
const N = 17
export const TABLE = { n: N, w: N * N, h: N }
/** A filter as a cube of colors laid out flat: red across, blue in blocks, green down. */
export function table(i: number): Uint8ClampedArray<ArrayBuffer> {
  const f = FILTERS[i]?.f ?? ((r: number, g: number, b: number) => [r, g, b] as [number, number, number]), px = new Uint8ClampedArray(N * N * N * 4)
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { const c = f(r / (N - 1), g / (N - 1), b / (N - 1)), k = (g * N * N + b * N + r) * 4; for (let q = 0; q < 3; q++) px[k + q] = Math.round(c[q] * 255); px[k + 3] = 255 }
  return px
}

/** The eight colors of "HSL", where each sits on the color wheel. */
export const HUES: [id: string, name: string, deg: number][] = [['r', 'Red', 0], ['o', 'Orange', 30], ['y', 'Yellow', 60], ['g', 'Green', 120], ['a', 'Aqua', 180], ['b', 'Blue', 225], ['p', 'Purple', 275], ['m', 'Pink', 320]]
export const LINES: [id: string, name: string, css: string][] = [['m', 'All', '#f4f1ee'], ['r', 'Red', '#ff6259'], ['g', 'Green', '#4fd07a'], ['b', 'Blue', '#5b9dff']]
/** A smooth line through five heights, evenly spread, that never swings past them. Gives 256 steps. */
export function curve(y: number[]): number[] {
  const d = [0, 1, 2, 3].map(i => y[i + 1] - y[i]), m = y.map((_, i) => i === 0 ? d[0] : i === 4 ? d[3] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))
  return Array.from({ length: 256 }, (_, k) => { const x = k / 255 * 4, i = Math.min(3, Math.floor(x)), t = x - i, a = t * t * t, b = t * t; return Math.max(0, Math.min(1, (2 * a - 3 * b + 1) * y[i] + (a - 2 * b + t) * m[i] + (3 * b - 2 * a) * y[i + 1] + (a - b) * m[i + 1])) })
}
