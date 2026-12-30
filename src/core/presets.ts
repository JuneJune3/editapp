import type { Comp, Ease, Effect, Key, Layer, Prop, Val } from './types'
import { mkKey, uid } from './anim'
import { mkEffect } from './factory'
import { PLUS_PRESETS, PLUS_TRANSITIONS } from '../plus/ready'

/** at: seconds after the layer starts ('in'), before it ends ('out'), or a 0-1 fraction of its length ('frac'). */
type K = [at: number, v: Val, e?: Ease]
interface FxP {
  type: string
  p?: Record<string, Val>
  k?: Record<string, K[]>
  from?: 'in' | 'out' | 'frac'
}
export interface Preset {
  id: string
  name: string
  cat: string
  fx: FxP[]
  mb?: boolean
  user?: boolean
}
export interface Transition {
  id: string
  name: string
  dur: number
  out: FxP[]
  in: FxP[]
  plus?: boolean
  /** the next clip shows behind this one while it goes, doing this */ under?: boolean
  next?: FxP[]
}

const OUT: Ease = [0.05, 0.9, 0.1, 1],
  IN: Ease = [0.9, 0, 0.95, 0.1],
  IO: Ease = [0.65, 0, 0.35, 1]
export const PRESETS: Preset[] = [
  {
    id: 'impact',
    name: 'Impact shake',
    cat: 'Shakes',
    mb: true,
    fx: [{ type: 'shake', p: { amp: 90, freq: 14, zoom: 14, rot: 4, decay: 6 } }],
  },
  { id: 'handheld', name: 'Handheld', cat: 'Shakes', fx: [{ type: 'shake', p: { amp: 14, freq: 1.4, zoom: 3, rot: 0.8 } }] },
  {
    id: 'quake',
    name: 'Earthquake',
    cat: 'Shakes',
    mb: true,
    fx: [{ type: 'shake', p: { amp: 60, freq: 22, zoom: 8, rot: 2, style: 1 } }],
  },
  {
    id: 'twitch',
    name: 'Twitch',
    cat: 'Shakes',
    mb: true,
    fx: [
      { type: 'shake', p: { amp: 110, freq: 9, zoom: 12, rot: 5, style: 2 } },
      { type: 'rgb', p: { amt: 8 } },
    ],
  },
  {
    id: 'heavy',
    name: 'Bass hit',
    cat: 'Shakes',
    mb: true,
    fx: [
      { type: 'shake', p: { amp: 140, freq: 10, x: 30, zoom: 26, rot: 3, decay: 7 } },
      {
        type: 'zblur',
        k: {
          amt: [
            [0, 60, OUT],
            [0.35, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'zoomin',
    name: 'Punch in',
    cat: 'Moves',
    mb: true,
    fx: [
      {
        type: 'transform',
        k: {
          scale: [
            [0, 150, OUT],
            [0.45, 100],
          ],
        },
      },
    ],
  },
  {
    id: 'zoomout',
    name: 'Slow push',
    cat: 'Moves',
    fx: [
      {
        type: 'transform',
        from: 'frac',
        k: {
          scale: [
            [0, 100],
            [1, 118],
          ],
        },
      },
    ],
  },
  {
    id: 'spinin',
    name: 'Spin in',
    cat: 'Moves',
    mb: true,
    fx: [
      {
        type: 'transform',
        k: {
          rot: [
            [0, -140, OUT],
            [0.55, 0],
          ],
          scale: [
            [0, 190, OUT],
            [0.55, 100],
          ],
        },
      },
    ],
  },
  {
    id: 'slidein',
    name: 'Whip in',
    cat: 'Moves',
    mb: true,
    fx: [
      {
        type: 'transform',
        k: {
          x: [
            [0, 1400, OUT],
            [0.4, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'dropin',
    name: 'Drop in',
    cat: 'Moves',
    mb: true,
    fx: [
      {
        type: 'transform',
        k: {
          y: [
            [0, -1700, [0.3, 0.2, 0.3, 1.25]],
            [0.5, 0],
          ],
        },
      },
    ],
  },
  { id: 'bounce', name: 'Beat bounce', cat: 'Moves', mb: true, fx: [{ type: 'pulse', p: { amt: 14 } }] },
  {
    id: 'softglow',
    name: 'Dreamy glow',
    cat: 'Looks',
    fx: [
      { type: 'dglow', p: { thr: 25, exp: 0.7, r: 140 } },
      { type: 'grade', p: { con: 6, vib: 20, bl: 8 } },
    ],
  },
  {
    id: 'ccdark',
    name: 'Dark cinematic',
    cat: 'Looks',
    fx: [
      { type: 'look', p: { look: 0, amt: 90 } },
      { type: 'grade', p: { con: 18, bl: -14, vib: 12 } },
      { type: 'sharp', p: { amt: 60 } },
      { type: 'vig', p: { amt: 45 } },
    ],
  },
  {
    id: 'cchdr',
    name: 'Crisp quality',
    cat: 'Looks',
    fx: [
      { type: 'look', p: { look: 7, amt: 70 } },
      { type: 'sharp', p: { amt: 140, r: 1.6 } },
      { type: 'glow', p: { thr: 70, r: 30, int: 0.35 } },
    ],
  },
  {
    id: 'ccmanga',
    name: 'Manga',
    cat: 'Looks',
    fx: [
      { type: 'ink', p: { line: 90, lv: 3 } },
      { type: 'bw', p: { c: 45 } },
    ],
  },
  { id: 'retro', name: 'Old tape', cat: 'Looks', fx: [{ type: 'look', p: { look: 1 } }, { type: 'vhs' }, { type: 'vig', p: { amt: 40 } }] },
  {
    id: 'neoncity',
    name: 'Neon city',
    cat: 'Looks',
    fx: [
      { type: 'look', p: { look: 6 } },
      { type: 'dglow', p: { thr: 35, exp: 0.9 } },
      { type: 'rgb', p: { amt: 5, radial: true } },
    ],
  },
  { id: 'oldmovie', name: 'Silent movie', cat: 'Looks', fx: [{ type: 'oldfilm' }, { type: 'bars', p: { size: 14 } }] },
  {
    id: 'rainynight',
    name: 'Rainy night',
    cat: 'Looks',
    fx: [
      { type: 'look', p: { look: 43 } },
      { type: 'rain', p: { amt: 40 } },
      { type: 'fog', p: { amt: 35, h: 50 } },
    ],
  },
  {
    id: 'dreamlights',
    name: 'Soft lights',
    cat: 'Looks',
    fx: [{ type: 'grade', p: { con: 0, vib: 20, brl: 20, fade: 15 } }, { type: 'bokehl' }, { type: 'dglow', p: { thr: 45, exp: 0.4 } }],
  },
  {
    id: 'eyeopen',
    name: 'Eyes open',
    cat: 'Hits',
    fx: [
      {
        type: 'blink',
        k: {
          p: [
            [0, 100, OUT],
            [0.3, 45],
            [0.45, 80],
            [1.1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'ghosthit',
    name: 'Ghost hit',
    cat: 'Hits',
    fx: [
      {
        type: 'soul',
        p: { bpm: 60, size: 60 },
        k: {
          op: [
            [0, 70],
            [0.6, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'prismhit',
    name: 'Prism hit',
    cat: 'Hits',
    fx: [
      {
        type: 'prism',
        k: {
          amt: [
            [0, 160, OUT],
            [0.5, 0],
          ],
          ghost: [
            [0, 90],
            [0.5, 0],
          ],
        },
      },
    ],
  },
  { id: 'flashhit', name: 'White flash', cat: 'Hits', fx: [{ type: 'flash' }] },
  {
    id: 'rgbhit',
    name: 'RGB hit',
    cat: 'Hits',
    fx: [
      {
        type: 'rgb',
        k: {
          amt: [
            [0, 70, OUT],
            [0.4, 0],
          ],
        },
      },
      { type: 'flash', p: { amt: 60 } },
    ],
  },
  {
    id: 'glitchhit',
    name: 'Glitch hit',
    cat: 'Hits',
    fx: [
      {
        type: 'glitch',
        k: {
          amt: [
            [0, 160],
            [0.35, 0],
          ],
          split: [
            [0, 40],
            [0.35, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'inverthit',
    name: 'Invert blink',
    cat: 'Hits',
    fx: [
      {
        type: 'invert',
        k: {
          amt: [
            [0, 100, [0, 0, 1, 1]],
            [0.08, 100],
            [0.081, 0],
          ],
        },
      },
    ],
  },
  {
    id: 'blurhit',
    name: 'Focus snap',
    cat: 'Hits',
    fx: [
      {
        type: 'bokeh',
        k: {
          r: [
            [0, 60, OUT],
            [0.5, 0],
          ],
        },
      },
    ],
  },
]
export const TRANSITIONS: Transition[] = [
  {
    id: 't-zoom',
    name: 'Zoom through',
    dur: 0.3,
    out: [
      {
        type: 'transform',
        k: {
          scale: [
            [1, 100, IN],
            [0, 260],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          scale: [
            [0, 45, OUT],
            [1, 100],
          ],
        },
      },
    ],
  },
  {
    id: 't-left',
    name: 'Whip left',
    dur: 0.25,
    out: [
      {
        type: 'transform',
        k: {
          x: [
            [1, 0, IN],
            [0, -1400],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          x: [
            [0, 1400, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-up',
    name: 'Whip up',
    dur: 0.25,
    out: [
      {
        type: 'transform',
        k: {
          y: [
            [1, 0, IN],
            [0, -1600],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          y: [
            [0, 1600, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-spin',
    name: 'Spin',
    dur: 0.35,
    out: [
      {
        type: 'transform',
        k: {
          rot: [
            [1, 0, IN],
            [0, 120],
          ],
          scale: [
            [1, 100, IN],
            [0, 170],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          rot: [
            [0, -120, OUT],
            [1, 0],
          ],
          scale: [
            [0, 170, OUT],
            [1, 100],
          ],
        },
      },
    ],
  },
  {
    id: 't-flash',
    name: 'Flash',
    dur: 0.25,
    out: [
      {
        type: 'exposure',
        k: {
          e: [
            [1, 0, IN],
            [0, 5],
          ],
        },
      },
    ],
    in: [
      {
        type: 'exposure',
        k: {
          e: [
            [0, 5, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-blur',
    name: 'Blur',
    dur: 0.35,
    out: [
      {
        type: 'bokeh',
        k: {
          r: [
            [1, 0, IN],
            [0, 80],
          ],
        },
      },
    ],
    in: [
      {
        type: 'bokeh',
        k: {
          r: [
            [0, 80, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-glitch',
    name: 'Glitch',
    dur: 0.25,
    out: [
      {
        type: 'glitch',
        k: {
          amt: [
            [1, 0],
            [0, 180],
          ],
          split: [
            [1, 0],
            [0, 50],
          ],
        },
      },
    ],
    in: [
      {
        type: 'glitch',
        k: {
          amt: [
            [0, 180],
            [1, 0],
          ],
          split: [
            [0, 50],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-twirl',
    name: 'Twirl',
    dur: 0.4,
    out: [
      {
        type: 'twirl',
        p: { radius: 110 },
        k: {
          angle: [
            [1, 0, IN],
            [0, 360],
          ],
        },
      },
    ],
    in: [
      {
        type: 'twirl',
        p: { radius: 110 },
        k: {
          angle: [
            [0, -360, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-zoomin',
    name: 'Zoom in',
    dur: 0.3,
    out: [
      {
        type: 'transform',
        k: {
          scale: [
            [1, 100, IN],
            [0, 38],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          scale: [
            [0, 190, OUT],
            [1, 100],
          ],
        },
      },
    ],
  },
  {
    id: 't-right',
    name: 'Whip right',
    dur: 0.25,
    out: [
      {
        type: 'transform',
        k: {
          x: [
            [1, 0, IN],
            [0, 1400],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          x: [
            [0, -1400, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-down',
    name: 'Whip down',
    dur: 0.25,
    out: [
      {
        type: 'transform',
        k: {
          y: [
            [1, 0, IN],
            [0, 1600],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          y: [
            [0, -1600, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-rgb',
    name: 'RGB split',
    dur: 0.28,
    out: [
      {
        type: 'rgb',
        k: {
          amt: [
            [1, 0, IN],
            [0, 80],
          ],
        },
      },
    ],
    in: [
      {
        type: 'rgb',
        k: {
          amt: [
            [0, 80, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-shake',
    name: 'Shake',
    dur: 0.3,
    out: [
      {
        type: 'transform',
        k: {
          x: [
            [1, 0],
            [0.8, 70],
            [0.6, -60],
            [0.4, 45],
            [0.2, -30],
            [0, 0],
          ],
          y: [
            [0.9, 30],
            [0.7, -40],
            [0.5, 35],
            [0.3, -25],
            [0, 0],
          ],
        },
      },
    ],
    in: [
      {
        type: 'transform',
        k: {
          x: [
            [1, 0],
            [0.8, -70],
            [0.6, 60],
            [0.4, -45],
            [0.2, 30],
            [0, 0],
          ],
          y: [
            [0.9, -30],
            [0.7, 40],
            [0.5, -35],
            [0.3, 25],
            [0, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-burn',
    name: 'Burn away',
    dur: 0.4,
    out: [
      {
        type: 'burn',
        k: {
          p: [
            [1, 0, IO],
            [0, 100],
          ],
        },
      },
    ],
    in: [],
  },
  {
    id: 't-lens',
    name: 'Lens pop',
    dur: 0.35,
    out: [
      {
        type: 'lens',
        k: {
          amt: [
            [1, 0, IN],
            [0, 1.6],
          ],
        },
      },
    ],
    in: [
      {
        type: 'lens',
        k: {
          amt: [
            [0, 1.6, OUT],
            [1, 0],
          ],
        },
      },
    ],
  },
  {
    id: 't-fade',
    name: 'Fade to black',
    dur: 0.4,
    out: [
      {
        type: 'exposure',
        k: {
          e: [
            [1, 0],
            [0, -10],
          ],
        },
      },
    ],
    in: [
      {
        type: 'exposure',
        k: {
          e: [
            [0, -10],
            [1, 0],
          ],
        },
      },
    ],
  },
]

PRESETS.push(...PLUS_PRESETS)
TRANSITIONS.push(...PLUS_TRANSITIONS)

/** Turn preset data into effects with keyframes placed on this layer. scale stretches 'in'/'out' times. */
export function buildFx(list: FxP[], l: Layer, from?: 'in' | 'out', scale = 1): Effect[] {
  const a = l.in - l.start,
    b = l.out - l.start
  return list.map(f => {
    const e = mkEffect(f.type, f.p),
      mode = from ?? f.from ?? 'in'
    e.open = false
    for (const [n, ks] of Object.entries(f.k ?? {})) {
      const k = ks
        .map(([at, v, ease]) => mkKey(mode === 'frac' ? a + (b - a) * at : mode === 'in' ? a + at * scale : b - at * scale, v, ease))
        .sort((x, y) => x.t - y.t)
      e.p[n] = { v: k[0].v, k }
    }
    return e
  })
}
/** Save a layer's effects with key times relative to its in point. */
export function presetFrom(l: Layer, name: string): Preset {
  const a = l.in - l.start
  return {
    id: uid('u'),
    name,
    cat: 'My presets',
    user: true,
    mb: l.motionBlur,
    fx: l.effects.map(e => ({
      type: e.type,
      p: Object.fromEntries(
        Object.entries(e.p)
          .filter(([, p]) => !p.k?.length)
          .map(([n, p]) => [n, p.v]),
      ),
      k: Object.fromEntries(
        Object.entries(e.p)
          .filter(([, p]) => p.k?.length)
          .map(([n, p]) => [n, p.k!.map(k => [k.t - a, k.v, k.e] as K)]),
      ),
    })),
  }
}

// ---- velocity -----------------------------------------------------------
export const VELOCITY: { id: string; name: string; pts: [number, number][] }[] = [
  { id: 'v-normal', name: 'Normal', pts: [] },
  {
    id: 'v-hero',
    name: 'Hero',
    pts: [
      [0, 320],
      [0.28, 320],
      [0.42, 35],
      [0.62, 35],
      [0.78, 320],
      [1, 320],
    ],
  },
  {
    id: 'v-bullet',
    name: 'Bullet time',
    pts: [
      [0, 500],
      [0.35, 500],
      [0.42, 18],
      [0.64, 18],
      [0.71, 500],
      [1, 500],
    ],
  },
  {
    id: 'v-montage',
    name: 'Montage',
    pts: [
      [0, 260],
      [0.2, 45],
      [0.4, 260],
      [0.6, 45],
      [0.8, 260],
      [1, 45],
    ],
  },
  {
    id: 'v-in',
    name: 'Fast in',
    pts: [
      [0, 480],
      [0.3, 60],
      [1, 60],
    ],
  },
  {
    id: 'v-out',
    name: 'Fast out',
    pts: [
      [0, 60],
      [0.7, 60],
      [1, 480],
    ],
  },
  {
    id: 'v-jump',
    name: 'Jump',
    pts: [
      [0, 70],
      [0.45, 70],
      [0.5, 700],
      [0.55, 70],
      [1, 70],
    ],
  },
  {
    id: 'v-ramp',
    name: 'Ramp up',
    pts: [
      [0, 40],
      [1, 300],
    ],
  },
]
const SM: Ease = [0.45, 0, 0.55, 1]
export function velocityKeys(l: Layer, pts: [number, number][]): Prop {
  if (!pts.length) return { v: 100 }
  const a = l.in - l.start,
    d = l.out - l.in
  return { v: 100, k: pts.map(([u, v]) => mkKey(a + u * d, v, SM)) }
}
/** Speed spike on every beat, easing into slow motion before the next one. */
export function beatVelocity(l: Layer, c: Comp, fast = 420, slow = 40): Prop | null {
  const beats = c.markers
    .map(m => m.t)
    .filter(t => t > l.in - 1e-3 && t < l.out - 0.05)
    .sort((x, y) => x - y)
  if (!beats.length) return null
  const k: Key[] = [],
    add = (t: number, v: number) => {
      const q = t - l.start
      if (!k.length || q > k[k.length - 1].t + 1e-3) k.push(mkKey(q, v, SM))
    }
  if (beats[0] > l.in + 0.05) add(l.in, slow)
  beats.forEach((b, i) => {
    const next = beats[i + 1] ?? l.out,
      d = next - b
    if (b - 0.07 > l.in && i) add(b - Math.min(0.07, d * 0.15), slow)
    add(b, fast)
    add(b + d * 0.42, slow)
  })
  return { v: 100, k }
}
