import { mkKey, vec } from '../core/anim'
import { fitScale, mkComp, mkEffect, mkLayer, mkMask, pr } from '../core/factory'
import type { Comp, Ease, Layer, Mask, MaskPoint, Project } from '../core/types'
import { layerSize } from '../engine/renderer'

/** Two videos in one frame, before and after, and the same edit in every shape. Everything ends up as ordinary layers and masks. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
  round?: number
}
export const SPLITS: Record<string, { name: string; boxes: (c: Pick<Comp, 'w' | 'h'>) => [Box, Box] }> = {
  side: {
    name: 'Side by side',
    boxes: () => [
      { x: 0, y: 0, w: 0.5, h: 1 },
      { x: 0.5, y: 0, w: 0.5, h: 1 },
    ],
  },
  stack: {
    name: 'Top and bottom',
    boxes: () => [
      { x: 0, y: 0, w: 1, h: 0.5 },
      { x: 0, y: 0.5, w: 1, h: 0.5 },
    ],
  },
  react: {
    name: 'Reaction',
    boxes: c =>
      c.h > c.w
        ? [
            { x: 0, y: 0, w: 1, h: 0.62 },
            { x: 0, y: 0.62, w: 1, h: 0.38 },
          ]
        : [
            { x: 0, y: 0, w: 0.68, h: 1 },
            { x: 0.68, y: 0, w: 0.32, h: 1 },
          ],
  },
  corner: {
    name: 'In the corner',
    boxes: c => {
      const s = Math.min(c.w, c.h) * 0.36,
        m = Math.min(c.w, c.h) * 0.05
      return [
        { x: 0, y: 0, w: 1, h: 1 },
        { x: (c.w - s - m) / c.w, y: (c.h > c.w ? m * 2.4 : m) / c.h, w: s / c.w, h: s / c.h, round: 0.5 },
      ]
    },
  },
}
const q = 0.5523,
  pt = (x: number, y: number, ix = 0, iy = 0, ox = 0, oy = 0): MaskPoint => ({ x, y, ix, iy, ox, oy })
/** A box or a circle, around a point. */
function boxMask(cx: number, cy: number, w: number, h: number, round = 0): Mask {
  const a = w / 2,
    b = h / 2
  if (round >= 0.5)
    return mkMask([
      pt(cx, cy - b, -a * q, 0, a * q, 0),
      pt(cx + a, cy, 0, -b * q, 0, b * q),
      pt(cx, cy + b, a * q, 0, -a * q, 0),
      pt(cx - a, cy, 0, b * q, 0, -b * q),
    ])
  return mkMask([pt(cx - a, cy - b), pt(cx + a, cy - b), pt(cx + a, cy + b), pt(cx - a, cy + b)])
}
const MASK = 'sp',
  ringed = (l: Layer) => {
    l.effects = l.effects.filter(e => !e.id.startsWith(MASK))
    l.masks = l.masks.filter(m => !m.id.startsWith(MASK))
  }
/** Fill a box with a layer: cropped, never squeezed. `at` moves the crop up or down. */
export function put(p: Project, c: Comp, l: Layer, b: Box, gap = 0) {
  const [w, h] = layerSize(p, c, l),
    W = b.w * c.w - gap,
    H = b.h * c.h - gap,
    k = Math.max(W / w, H / h)
  ringed(l)
  l.p.anchor = pr([w / 2, h / 2, 0])
  l.p.scale = pr([k * 100, k * 100, 100])
  l.p.rot = pr(0)
  l.p.pos = pr([(b.x + b.w / 2) * c.w, (b.y + b.h / 2) * c.h, 0])
  l.threeD = false
  if (b.w < 1 || b.h < 1) {
    const m = boxMask(w / 2, h / 2, W / k, H / k, b.round)
    m.id = MASK + m.id
    m.name = 'Crop'
    l.masks.unshift(m)
  }
  if (b.round) {
    const e = mkEffect('stroke', { color: [1, 1, 1], w: Math.max(3, Math.round(Math.min(c.w, c.h) * 0.006)), op: 100 })
    e.id = MASK + e.id
    e.open = false
    l.effects.push(e)
  }
}

/** The clips as they were filmed: no effects, words, stickers or looks, but cut and timed the same. */
export function bare(p: Project, src: Comp): Comp {
  const covers = (l: Layer) => {
    if (l.type !== 'video' && l.type !== 'image' && l.type !== 'comp') return false
    const [w, h] = layerSize(p, src, l),
      s = vec(l.p.scale, 0, [100, 100, 100])
    return (!l.masks.length && Math.min((w * Math.abs(s[0])) / 100 / src.w, (h * Math.abs(s[1])) / 100 / src.h) > 0.55) || l.main
  }
  const hid = new Set(src.layers.filter(l => l.matte).map(l => l.matte!.layer)),
    c = mkComp({ name: 'Before', w: src.w, h: src.h, fps: src.fps, dur: src.dur, bg: [0, 0, 0], shutter: src.shutter })
  c.layers = src.layers
    .filter(l => l.visible && !hid.has(l.id) && covers(l))
    .map(l => {
      const k: Layer = JSON.parse(JSON.stringify(l)),
        [w, h] = layerSize(p, src, l),
        s = fitScale(src, w, h, true)
      k.effects = []
      k.masks = []
      k.matte = undefined
      k.parent = undefined
      k.blend = 'normal'
      k.threeD = false
      k.motionBlur = false
      k.audio = false
      k.solo = false
      k.p.anchor = pr([w / 2, h / 2, 0])
      k.p.pos = pr([src.w / 2, src.h / 2, 0])
      k.p.scale = pr([s, s, 100])
      k.p.rot = pr(0)
      k.p.opacity = pr(100)
      delete k.p.rotX
      delete k.p.rotY
      return k
    })
  return c
}
export type BA = 'sweep' | 'stack' | 'first'
const EASE: Ease = [0.65, 0, 0.35, 1]
const tag = (c: Comp, text: string, x: number, y: number, o: Partial<Layer> = {}) => {
  const l = mkLayer('text', c, { name: text, in: 0, start: 0, out: c.dur, ...o })
  Object.assign(l.text!, { text, font: 'Montserrat', weight: 800 })
  l.p.size = pr(Math.round(Math.min(c.w, c.h) * 0.05))
  l.p.strokeW = pr(Math.round(Math.min(c.w, c.h) * 0.004))
  l.p.pos = pr([x, y, 0])
  return l
}
/** Show what an edit did to the clips: a line that wipes over them, one above the other, or one after the other. */
export function beforeAfter(p: Project, src: Comp, how: BA, names = true): Comp[] {
  const raw = bare(p, src)
  if (!raw.layers.length) throw new Error('There’s no full-frame clip in this edit to compare with.')
  const lead = how === 'first' ? Math.min(3, src.dur / 2) : 0,
    c = mkComp({ name: 'Before and after', w: src.w, h: src.h, fps: src.fps, dur: src.dur + lead, bg: [0, 0, 0], shutter: src.shutter }),
    nest = (k: Comp, o: Partial<Layer>) => mkLayer('comp', c, { comp: k.id, name: k.name, in: 0, start: 0, out: k.dur, ...o }, [k.w, k.h]),
    P = { ...p, comps: { ...p.comps, [raw.id]: raw } }
  const before = nest(raw, { name: 'Before', audio: false }),
    after = nest(src, { name: 'After', audio: true }),
    W = c.w,
    H = c.h
  if (how === 'stack') {
    put(P, c, before, { x: 0, y: 0, w: 1, h: 0.5 }, 4)
    put(P, c, after, { x: 0, y: 0.5, w: 1, h: 0.5 }, 4)
    c.layers = [...(names ? [tag(c, 'BEFORE', W / 2, H * 0.055), tag(c, 'AFTER', W / 2, H * 0.555)] : []), after, before]
    return [raw, c]
  }
  if (how === 'first') {
    after.start = after.in = lead
    after.out = c.dur
    before.out = lead
    const fl = mkLayer('adjust', c, { name: 'Flash', in: lead - 0.04, start: lead - 0.04, out: Math.min(c.dur, lead + 0.4) }),
      e = mkEffect('flash', { decay: 0 })
    e.p.amt = { v: 0, k: [mkKey(0, 0), mkKey(0.04, 100, [0.1, 0.8, 0.3, 1]), mkKey(0.42, 0)] }
    fl.effects = [e]
    c.layers = [
      ...(names
        ? [
            tag(c, 'BEFORE', W / 2, H * 0.1, { out: lead }),
            tag(c, 'AFTER', W / 2, H * 0.1, { in: lead, start: lead, out: Math.min(c.dur, lead + 2) }),
          ]
        : []),
      fl,
      after,
      before,
    ]
    return [raw, c]
  }
  // the line comes in from the right, rests in the middle, looks both ways and goes all the way over
  const T = src.dur,
    at = [
      [0, 1],
      [T * 0.1, 1],
      [T * 0.3, 0.5],
      [T * 0.48, 0.5],
      [T * 0.6, 0.22],
      [T * 0.74, 0.72],
      [T * 0.9, 0],
      [T, 0],
    ],
    m = boxMask(W, H / 2, W * 2, H + 8)
  m.id = MASK + m.id
  m.name = 'Wipe'
  m.p.offset = { v: [W, 0], k: at.map(([t, x]) => mkKey(t, [x * W, 0], EASE)) }
  after.masks = [m]
  const bar = mkLayer('shape', c, { name: 'Line', in: 0, start: 0, out: T, shape: { kind: 'Rectangle' } })
  bar.p.w = pr(Math.max(3, Math.round(Math.min(W, H) * 0.006)))
  bar.p.h = pr(H + 8)
  bar.p.pos = {
    v: [W, H / 2, 0],
    k: at.map(([t, x]) => mkKey(t, [Math.max(-20, Math.min(W + 20, x * W + (x <= 0 ? -20 : x >= 1 ? 20 : 0))), H / 2, 0], EASE)),
  }
  const fade = (l: Layer, on: number, off: number) => {
    l.p.opacity = { v: 100, k: [mkKey(on, 100), mkKey(off, 0)] }
    return l
  }
  c.layers = [
    ...(names
      ? [
          fade(tag(c, 'BEFORE', W * 0.2, H * 0.09), T * 0.84, T * 0.88),
          tag(c, 'AFTER', W * 0.8, H * 0.09, { in: T * 0.28, start: T * 0.28 }),
        ]
      : []),
    bar,
    after,
    before,
  ]
  return [raw, c]
}

/** Shapes people post in. */
export const SIZES: [string, string, number, number][] = [
  ['9:16', 'TikTok, Shorts, Reels', 1080, 1920],
  ['4:5', 'Instagram feed', 1080, 1350],
  ['1:1', 'Square', 1080, 1080],
  ['16:9', 'YouTube', 1920, 1080],
]
export const sameShape = (c: Pick<Comp, 'w' | 'h'>, w: number, h: number) => Math.abs(c.w / c.h - w / h) < 0.01
/** The same edit in another shape. Clips that fill the frame still fill it; everything on top keeps its place and never hangs over the edge. `wide` measures words. */
export function reshape(p: Project, src: Comp, w: number, h: number, wide: (l: Layer, c: Comp) => [number, number]): Comp {
  const c: Comp = { ...JSON.parse(JSON.stringify(src)), id: mkComp().id, w, h },
    fx = w / src.w,
    fy = h / src.h
  delete c.talk
  delete c.parts
  for (const l of c.layers) {
    if (!l.p.pos || l.type === 'camera') continue
    const times = (k: number) => {
      const f = (v: any) => [v[0] * k, v[1] * k, v[2] ?? 100]
      l.p.scale = { v: f(l.p.scale.v), ...(l.p.scale.k ? { k: l.p.scale.k.map(x => ({ ...x, v: f(x.v) })) } : {}) }
    }
    if (['text', 'shape', 'adjust'].includes(l.type)) {
      const a = vec(l.p.anchor, 0)
      l.p.anchor = pr([a[0] + (w - src.w) / 2, a[1] + (h - src.h) / 2, a[2] ?? 0])
    }
    if (l.type === 'adjust') {
      l.p.pos = pr([w / 2, h / 2, 0])
      for (const m of l.masks)
        for (const q of m.pts) {
          q.x += (w - src.w) / 2
          q.y += (h - src.h) / 2
        }
      continue
    }
    if (l.parent) continue
    const box: [number, number] = l.type === 'text' || l.type === 'shape' ? wide(l, src) : layerSize(p, src, l),
      s = vec(l.p.scale, 0, [100, 100, 100]),
      W = (box[0] * Math.abs(s[0])) / 100,
      H = (box[1] * Math.abs(s[1])) / 100,
      full = l.type !== 'text' && l.type !== 'shape' && !l.masks.length && W >= src.w * 0.98 && H >= src.h * 0.98
    if (full) {
      times(fitScale({ w, h } as Comp, box[0], box[1], true) / fitScale(src, box[0], box[1], true))
      const mv = (v: any) => [w / 2 + (v[0] - src.w / 2) * fx, h / 2 + (v[1] - src.h / 2) * fy, v[2] ?? 0]
      l.p.pos = l.p.pos.k ? { v: mv(l.p.pos.v), k: l.p.pos.k.map(x => ({ ...x, v: mv(x.v) })) } : pr([w / 2, h / 2, 0])
      continue
    }
    const k = Math.min(1, (w * 0.92) / Math.max(1, W), (h * 0.8) / Math.max(1, H))
    if (k < 1) times(k)
    const hw = Math.min(w / 2, (W * k) / 2),
      hh = Math.min(h / 2, (H * k) / 2),
      inside = Math.abs((l.p.pos.v as number[])[0] - src.w / 2) + W / 2 <= src.w / 2 + 2,
      mv = (v: any) => {
        let x = v[0] * fx,
          y = v[1] * fy
        if (inside) {
          x = Math.max(hw, Math.min(w - hw, x))
          y = Math.max(hh, Math.min(h - hh, y))
        }
        return [x, y, v[2] ?? 0]
      }
    l.p.pos = l.p.pos.k ? { v: mv(l.p.pos.v), k: l.p.pos.k.map(x => ({ ...x, v: mv(x.v) })) } : { v: mv(l.p.pos.v) }
  }
  return c
}
