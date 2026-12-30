/** The built-in brushes. */
import type { Brush, Control, Dyn } from '../types'
import { TIPS } from './tips'

const dyn = (jit = 0, ctl: Control = 'off', min = 0): Dyn => ({ jit, ctl, fade: 25, min })

/** A whole brush from the settings that matter; everything left out is neutral. */
export function mkBrush(v: Partial<Brush> & { name: string }): Brush {
  return {
    id: v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    group: 'General',
    size: 40,
    hard: 100,
    space: 25,
    spaceOn: true,
    angle: 0,
    round: 100,
    flipX: false,
    flipY: false,
    shape: { on: false, size: dyn(), angle: dyn(), round: dyn(), flipX: false, flipY: false },
    scatter: { on: false, both: false, amt: dyn(), count: 1, cjit: dyn() },
    tex: { on: false, pat: 'fine-paper', scale: 100, depth: 50, mode: 'multiply', invert: false, each: false },
    dual: { on: false, size: 20, space: 25, scatter: 0, count: 1, mode: 'multiply' },
    color: { on: false, each: true, fb: dyn(), hue: 0, sat: 0, bri: 0, pure: 0 },
    xfer: { on: false, op: dyn(), flow: dyn() },
    noise: false,
    wet: false,
    build: false,
    smooth: true,
    op: 100,
    flow: 100,
    blend: 'normal',
    smoothing: 10,
    ...v,
  }
}

/** Short ways to say the common settings. */
interface Q {
  size?: number
  space?: number
  hard?: number
  angle?: number
  round?: number
  op?: number
  flow?: number
  /** size jitter, smallest size */ sj?: number
  min?: number
  /** size follows */ sc?: Control
  /** angle jitter, angle follows */ aj?: number
  ac?: Control
  /** roundness jitter */ rj?: number
  flip?: boolean
  /** scatter, count, both ways */ sca?: number
  n?: number
  both?: boolean
  /** hue, saturation, brightness jitter */ hsb?: [number, number, number]
  /** opacity and flow jitter and what drives them */ oj?: number
  fj?: number
  oc?: Control
  fc?: Control
  wet?: boolean
  noise?: boolean
  build?: boolean
  tex?: [string, number, number]
  dual?: [string, number, number, number]
  blend?: Brush['blend']
}
function b(group: string, name: string, tip: string | undefined, q: Q = {}): Brush {
  const {
    size = 40,
    space = 25,
    hard = 100,
    angle = 0,
    round = 100,
    op = 100,
    flow = 100,
    sj = 0,
    min = 0,
    sc = 'off',
    aj = 0,
    ac = 'off',
    rj = 0,
    flip = false,
    sca = 0,
    n = 1,
    both = true,
    hsb,
    oj = 0,
    fj = 0,
    oc = 'off',
    fc = 'off',
    tex,
    dual,
  } = q
  const v = mkBrush({
    name,
    group,
    tip,
    size,
    space,
    hard,
    angle,
    round,
    op,
    flow,
    wet: !!q.wet,
    noise: !!q.noise,
    build: !!q.build,
    blend: q.blend ?? 'normal',
  })
  if (sj || sc !== 'off' || aj || ac !== 'off' || rj || flip)
    v.shape = { on: true, size: dyn(sj, sc, min), angle: dyn(aj, ac), round: dyn(rj, 'off', 25), flipX: flip, flipY: false }
  if (sca || n > 1) v.scatter = { on: true, both, amt: dyn(sca), count: n, cjit: dyn(n > 1 ? 40 : 0) }
  if (hsb) v.color = { on: true, each: true, fb: dyn(), hue: hsb[0], sat: hsb[1], bri: hsb[2], pure: 0 }
  if (oj || fj || oc !== 'off' || fc !== 'off') v.xfer = { on: true, op: dyn(oj, oc), flow: dyn(fj, fc) }
  if (tex) v.tex = { ...v.tex, on: true, pat: tex[0], scale: tex[1], depth: tex[2] }
  if (dual) v.dual = { on: true, tip: dual[0], size: dual[1], space: dual[2], scatter: dual[3], count: 2, mode: 'multiply' }
  return v
}

/** Good settings for each picture tip, in the order of TIPS. */
const glass = (size: number, sca = 130): Q => ({ size, space: 60, sca, n: 1, sj: 70, min: 20, aj: 100, rj: 20, flip: true, oj: 30 })
const crack: Q = { size: 260, space: 90, aj: 100, sj: 30, min: 60, flip: true }
const splat = (size: number): Q => ({ size, space: 85, sca: 40, sj: 60, min: 40, aj: 100, flip: true })
const smoke = (size: number): Q => ({ size, space: 18, flow: 30, sca: 20, sj: 40, min: 60, aj: 100, flip: true, oc: 'pressure', fj: 30 })
const wash = (size: number): Q => ({
  size,
  space: 22,
  op: 70,
  flow: 28,
  aj: 100,
  sj: 25,
  min: 70,
  wet: true,
  flip: true,
  fj: 25,
  sc: 'pressure',
  tex: ['watercolor-paper', 100, 25],
})
const spark = (size: number): Q => ({ size, space: 130, sca: 180, sj: 85, min: 8, oj: 50, blend: 'lineardodge' })
const flame: Q = {
  size: 150,
  space: 34,
  flow: 55,
  sj: 45,
  min: 45,
  flip: true,
  sca: 12,
  both: false,
  aj: 4,
  hsb: [1, 8, 10],
  blend: 'screen',
}
const hair = (size: number): Q => ({ size, space: 6, ac: 'dir', angle: 90, sc: 'pressure', min: 40, flow: 70 })
const grunge: Q = { size: 250, space: 45, aj: 100, sj: 30, min: 60, sca: 30, flip: true, oj: 40 }
const SET: Record<string, Q[]> = {
  Glass: [
    glass(110),
    glass(120),
    glass(100),
    glass(90),
    glass(100),
    { ...glass(70, 250), n: 2 },
    { size: 220, space: 100, aj: 100, sj: 40, min: 50, sca: 20, flip: true },
    { size: 180, space: 80, aj: 100, sj: 50, min: 40, sca: 50, flip: true },
  ],
  Particles: [
    { size: 140, space: 45, sca: 50, sj: 60, min: 30, aj: 100 },
    { size: 160, space: 50, sca: 60, sj: 50, min: 40, aj: 100, flip: true },
    { size: 180, space: 60, aj: 12, sj: 60, min: 30, sca: 25, hsb: [6, 10, 15], blend: 'lineardodge' },
    { size: 130, space: 60, sca: 60, aj: 100, sj: 60, min: 30 },
    { size: 130, space: 55, sca: 70, aj: 100, sj: 50, min: 40, hsb: [100, 15, 15] },
    { size: 220, space: 70, sca: 50, sj: 50, min: 40, aj: 100, op: 65, hsb: [10, 10, 25], blend: 'screen' },
  ],
  Cracks: [
    { ...crack, ac: 'dir', angle: 90, aj: 6, space: 70 },
    { ...crack, aj: 8 },
    crack,
    { ...crack, aj: 8 },
    { size: 340, space: 120, aj: 100, sj: 40, min: 50 },
    { ...crack, space: 75 },
  ],
  Splatter: [
    splat(150),
    splat(160),
    splat(130),
    { size: 180, space: 40, aj: 100, sj: 30, min: 70 },
    { size: 180, space: 90, sj: 40, min: 50, aj: 8 },
    splat(110),
  ],
  Smoke: [
    smoke(160),
    { ...smoke(180), flow: 42 },
    smoke(150),
    { ...smoke(150), space: 45, flow: 48 },
    { ...smoke(200), flow: 36 },
    { ...smoke(260), flow: 30 },
  ],
  Watercolor: [wash(120), wash(140), wash(120), wash(160), wash(130)],
  Pixels: [
    { size: 16, space: 100 },
    { size: 80, space: 40, aj: 0, sca: 15 },
    { size: 110, space: 55, sca: 35, sj: 40, min: 40 },
  ],
  'Dry media': [
    { size: 45, space: 10, aj: 100, flow: 85, oc: 'pressure', tex: ['rough-paper', 80, 55] },
    { size: 70, space: 7, angle: 30, sc: 'pressure', min: 50, oc: 'pressure', flow: 75, tex: ['rough-paper', 90, 45], noise: true },
    { size: 55, space: 9, aj: 8, flow: 90, tex: ['canvas', 70, 40] },
    { size: 36, space: 11, aj: 100, flow: 80, tex: ['fine-paper', 70, 50] },
    { size: 9, space: 9, sc: 'pressure', min: 35, aj: 100, oc: 'pressure', tex: ['fine-paper', 50, 45] },
    { size: 60, space: 5, ac: 'dir', sc: 'pressure', min: 60, fj: 20 },
    { size: 55, space: 4, ac: 'dir', angle: 90, flow: 85 },
    { size: 110, space: 45, aj: 100, sj: 20, min: 80, flip: true },
  ],
  Nature: [
    { size: 60, space: 75, sca: 150, n: 1, sj: 60, min: 40, aj: 100, rj: 40, flip: true, hsb: [8, 20, 20] },
    { size: 90, space: 14, sj: 45, min: 40, aj: 6, sca: 30, both: false, flip: true, hsb: [6, 15, 25] },
    { size: 110, space: 30, sj: 45, min: 50, aj: 4, sca: 18, both: false, n: 2, flip: true, hsb: [7, 15, 22] },
    { size: 36, space: 110, sca: 220, sj: 70, min: 20, aj: 100, oj: 40 },
    { size: 40, space: 100, sca: 160, sj: 70, min: 20, aj: 20, hsb: [4, 10, 10] },
    { size: 90, space: 35, sca: 400, n: 3, sj: 50, min: 40, aj: 2, oj: 60 },
    { size: 42, space: 70, sca: 170, sj: 50, min: 40, aj: 100, rj: 50, flip: true, hsb: [3, 20, 8] },
  ],
  Light: [
    spark(120),
    spark(90),
    spark(100),
    { ...spark(80), oj: 60 },
    { size: 200, space: 140, sca: 120, sj: 60, min: 30, blend: 'lineardodge' },
  ],
  Hair: [hair(90), hair(90), hair(100)],
  Fire: [flame, { ...flame, sj: 50 }, flame],
  'Fabric and grunge': [grunge, { ...grunge, aj: 4, sca: 20 }, grunge, { ...grunge, aj: 3, sj: 10, space: 60 }],
}

const G = 'General',
  W = 'Wet media'
export const BRUSHES: Brush[] = [
  b(G, 'Soft Round', undefined, { hard: 0, space: 10 }),
  b(G, 'Hard Round', undefined, { space: 10 }),
  b(G, 'Soft Round Pressure Size', undefined, { hard: 0, space: 10, sc: 'pressure' }),
  b(G, 'Hard Round Pressure Size', undefined, { space: 8, sc: 'pressure' }),
  b(G, 'Soft Round Pressure Opacity', undefined, { hard: 0, space: 10, oc: 'pressure' }),
  b(G, 'Hard Round Pressure Opacity', undefined, { space: 8, oc: 'pressure' }),
  b(G, 'Airbrush', undefined, { size: 120, hard: 0, space: 6, flow: 8, build: true, fc: 'pressure' }),
  b(W, 'Wet Edge Round', undefined, { size: 55, hard: 60, space: 8, op: 75, wet: true, sc: 'pressure', min: 60 }),
  b(W, 'Rough Wet Edge', 'round-wash', { size: 80, space: 10, op: 80, flow: 50, aj: 100, wet: true, noise: true }),
  b(W, 'Ink Liner', undefined, { size: 8, space: 5, sc: 'pressure', min: 8 }),
  b(W, 'Calligraphy Nib', undefined, { size: 26, space: 4, angle: 40, round: 22 }),
  b(W, 'Loaded Oil', 'flat-bristle', { size: 60, space: 3, ac: 'dir', angle: 90, fj: 20, fc: 'pressure', tex: ['canvas', 100, 30] }),
  b(W, 'Gouache', 'pastel', { size: 50, space: 8, flow: 70, oc: 'pressure', aj: 6, hsb: [1, 3, 4], noise: true }),
  b(W, 'Damp Sponge', 'sponge', { size: 100, space: 30, aj: 100, flow: 55, wet: true, oj: 30, flip: true }),
  b(W, 'Marker', undefined, { size: 30, hard: 90, space: 6, round: 45, angle: 55, op: 70, blend: 'multiply' }),
  b(W, 'Speckled Ink', undefined, { size: 45, hard: 80, space: 8, sc: 'pressure', min: 30, dual: ['dust-cluster', 70, 30, 40] }),
  ...Object.entries(SET).flatMap(([group, list]) => TIPS.filter(t => t.group === group).map((t, i) => b(group, t.name, t.id, list[i]))),
]
