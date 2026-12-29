/** Color looks: each takes a color (0 to 1) and gives the new one. They're sampled into color tables. */
import { clamp, lerp, smooth } from './noise'

type C = [number, number, number]
export type Look = (r: number, g: number, b: number) => C
const luma = (c: C) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
/** ease into the ends so nothing clips hard */
const end = (v: number) => v < .03 ? .03 * Math.exp((v - .03) / .03) : v > .97 ? 1 - .03 * Math.exp((.97 - v) / .03) : v
const each = (c: C, f: (v: number, i: number) => number): C => [f(c[0], 0), f(c[1], 1), f(c[2], 2)]
export interface Recipe {
  /** how much each color goes into gray, for black and white */ mono?: C
  sat?: number; /** more for dull colors, less for strong ones */ vib?: number
  /** turn colors toward two hues, warm and cool */ split?: number
  con?: number; gamma?: number; exp?: number
  /** color added to shadows, middle tones, highlights (small numbers) */ lo?: C; mid?: C; hi?: C
  /** lifted blacks and softened whites */ lift?: number; roll?: number
  /** each channel's own contrast */ cross?: C
  /** shadows, (middle), highlights: replace colors by these, by brightness */ tones?: C[]; keep?: number
}
export function look(o: Recipe): Look {
  const { sat = 1, vib = 0, split = 0, con = 0, gamma = 1, exp = 1, lo = [0, 0, 0], mid = [0, 0, 0], hi = [0, 0, 0], lift = 0, roll = 0, cross, tones, keep = 0 } = o
  return (r, g, b) => {
    let c: C = [r, g, b]
    if (o.mono) { const y = c[0] * o.mono[0] + c[1] * o.mono[1] + c[2] * o.mono[2]; c = [y, y, y] }
    let y = luma(c)
    if (split) { const t = smooth(-.25, .25, (c[0] - c[2]) * .8 + (c[0] - c[1]) * .2), to = [lerp(-.5, .5, t), lerp(.12, -.05, t), lerp(.45, -.5, t)], k = split * Math.min(1, (Math.max(...c) - Math.min(...c)) * 1.5 + .25) * y * (1 - y) * 2; c = each(c, (v, i) => v + to[i] * k) }
    y = luma(c)
    const s = sat * (1 + vib * (1 - (Math.max(...c) - Math.min(...c))))
    c = each(c, v => clamp((y + (v - y) * s) * exp) ** gamma)
    // an S curve that keeps black, middle gray and white
    c = each(c, (v, i) => lerp(v, v * v * (3 - 2 * v), con + (cross?.[i] ?? 0)))
    if (tones) {
      const t = clamp(luma(c)), n = tones.length - 1, j = Math.min(n - 1, t * n | 0), k = t * n - j
      c = each(c, (v, i) => lerp(lerp(tones[j][i], tones[j + 1][i], k), v, keep))
    }
    y = luma(c)
    const wl = (1 - y) ** 2, wh = y * y, wm = 4 * y * (1 - y)
    return each(c, (v, i) => end(lift + (v + lo[i] * wl + mid[i] * wm + hi[i] * wh) * (1 - lift - roll)))
  }
}

export const LOOKS: { id: string; name: string; group: string; f: Look }[] = []
const add = (group: string, list: [string, Recipe][]) => { for (const [name, o] of list) LOOKS.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, group, f: look(o) }) }
add('Film', [
  ['Warm Film', { con: .25, sat: 1.05, lo: [.025, .005, -.02], mid: [.03, .008, -.025], hi: [.02, .01, -.04], lift: .025 }],
  ['Cool Film', { con: .22, sat: .92, lo: [-.02, .01, .04], mid: [-.02, .005, .025], hi: [-.02, 0, .02], lift: .02 }],
  ['Faded Film', { con: -.05, sat: .76, lo: [.01, .02, .04], hi: [.02, .01, -.03], lift: .11, roll: .07 }],
  ['Slide Film', { con: .42, sat: 1.22, vib: .15, lo: [0, -.01, .02], mid: [.01, 0, 0], exp: 1.02 }],
  ['Cross Processed', { sat: 1.1, con: .15, cross: [.35, .2, -.45], lo: [-.03, .02, .08], hi: [.05, .04, -.1] }],
])
add('Cinema', [
  ['Teal and Orange', { split: .3, con: .25, sat: 1.05, lo: [-.04, .01, .04], hi: [.03, .005, -.03] }],
  ['Bleach Bypass', { sat: .45, con: .6, gamma: .95, lo: [-.01, 0, .01], roll: .02 }],
  ['Night', { exp: .72, gamma: 1.12, sat: .6, con: .15, lo: [-.01, .005, .05], mid: [-.07, -.02, .07], hi: [-.12, -.04, .03] }],
  ['Noir', { mono: [.35, .5, .15], con: .7, gamma: 1.12 }],
  ['Sunset', { sat: 1.12, con: .15, lo: [.03, -.015, .03], mid: [.1, 0, -.08], hi: [.06, -.01, -.14] }],
  ['Green Code', { sat: .5, con: .35, gamma: 1.08, lo: [-.015, .02, -.01], mid: [-.08, .06, -.07], hi: [-.1, .03, -.1] }],
  ['Moonlight', { exp: .82, sat: .4, con: .2, lo: [0, .01, .06], mid: [-.05, 0, .08], hi: [-.08, -.02, .02], lift: .02 }],
])
add('Black and white', [
  ['Soft Mono', { mono: [.3, .55, .15], con: -.05, lift: .05, roll: .03 }],
  ['Punchy Mono', { mono: [.25, .65, .1], con: .55 }],
  ['Red Filter', { mono: [.75, .25, 0], con: .3 }],
  ['Silver Mono', { mono: [.22, .68, .1], con: .25, gamma: .92, lo: [-.005, 0, .015], hi: [.008, .006, 0] }],
])
add('Vintage', [
  ['Old Photo', { mono: [.3, .55, .15], con: -.1, lo: [.06, .025, -.015], mid: [.09, .045, -.04], hi: [.03, .02, -.07], lift: .07, roll: .04 }],
  ['Seventies', { sat: .85, con: .1, lo: [.04, .01, -.01], mid: [.06, .025, -.06], hi: [.02, 0, -.11], lift: .07 }],
  ['Washed Summer', { sat: .8, gamma: .9, lo: [-.01, .03, .06], hi: [.05, .02, -.05], lift: .08 }],
  ['Retro Print', { sat: .9, con: .3, cross: [.1, 0, -.35], lo: [.01, 0, .03], hi: [.03, .01, -.06], lift: .05, roll: .05 }],
])
add('Fashion and portrait', [
  ['Creamy Skin', { gamma: .9, con: .12, sat: .92, mid: [.025, .008, -.012], lift: .035, roll: .02 }],
  ['Rose Tint', { sat: .95, con: .1, lo: [.02, -.01, .02], mid: [.04, -.012, .012], hi: [.01, -.005, 0], lift: .04 }],
  ['Editorial Matte', { sat: .7, con: .4, lo: [-.01, .005, .02], lift: .08, roll: .04 }],
  ['Golden Glow', { gamma: .93, vib: .25, con: .1, mid: [.045, .022, -.045], hi: [.02, .015, -.05] }],
])
add('Landscape', [
  ['Vivid Land', { vib: .55, sat: 1.08, con: .28 }],
  ['Deep Sky', { vib: .3, con: .25, split: .1, lo: [-.01, 0, .025], mid: [-.025, 0, .035] }],
  ['Autumn Leaves', { sat: 1.12, con: .2, split: .12, mid: [.06, -.005, -.06] }],
])
add('Duotone', [
  ['Navy and Cream', { tones: [[.06, .11, .25], [.96, .93, .82]], keep: .05 }],
  ['Purple and Peach', { tones: [[.17, .05, .32], [.75, .32, .5], [1, .84, .68]] }],
  ['Forest and Sand', { tones: [[.04, .19, .14], [.94, .85, .65]], keep: .08 }],
  ['Teal and Coral', { tones: [[0, .2, .27], [.93, .45, .4], [1, .9, .78]], keep: .05 }],
])
