import { evalProp, keyBefore, mkKey, num, vec } from '../core/anim'
import { fitScale, mkEffect, mkLayer, mkMask, pr } from '../core/factory'
import type { Comp, Ease, Key, Layer, Prop } from '../core/types'
import { smooth, thin, type Spot } from './track'

/** What to do with something that's being followed. Everything becomes ordinary layers and keyframes, so it can all be changed by hand. */
const L: Ease = [0, 0, 1, 1],
  OUT: Ease = [0, 0.55, 0.45, 1]
const med = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0
const r1 = (x: number) => Math.round(x * 10) / 10

/** From the clip's own pixels to where that is on the canvas, through the clip's place, size and tilt at that moment. */
export function onCanvas(l: Layer, spots: Spot[]): Spot[] {
  return spots.map(s => {
    const t = s.t - l.start,
      an = vec(l.p.anchor, t),
      p = vec(l.p.pos, t),
      k = vec(l.p.scale, t, [100, 100, 100]),
      rot = num(l.p.rot, t),
      c = Math.cos((rot * Math.PI) / 180),
      n = Math.sin((rot * Math.PI) / 180)
    const at = (x: number, y: number): [number, number] => {
      const X = ((x - an[0]) * k[0]) / 100,
        Y = ((y - an[1]) * k[1]) / 100
      return [p[0] + X * c - Y * n, p[1] + X * n + Y * c]
    }
    const [x, y] = at(s.x, s.y)
    return {
      t: s.t,
      x,
      y,
      w: (s.w * Math.abs(k[0])) / 100,
      h: (s.h * Math.abs(k[1])) / 100,
      a: s.a + rot,
      pts: s.pts?.map(q => at(q[0], q[1])),
    }
  })
}
const keys = (s: Spot[], start: number, at: (x: Spot) => number[], miss: number): Key[] =>
  thin(s, at, miss).map(x => {
    const v = at(x).map(r1)
    return mkKey(x.t - start, v.length === 1 ? v[0] : v, L)
  })
const path = (k: Key[], z?: (v: any) => any): Prop => ({
  v: z ? z(k[0].v) : k[0].v,
  k: k.length > 1 ? k.map(x => (z ? { ...x, v: z(x.v) } : x)) : undefined,
})
const span = (l: Layer, s: Spot[], pad = 0.1) => ({ in: Math.max(l.in, s[0].t - pad), out: Math.min(l.out, s.at(-1)!.t + pad) })

export interface Hold {
  /** where on it: 0,0 is the middle, 1 is one width or height away */ dx: number
  dy: number
  /** lean with the head */ tilt: boolean
  /** get bigger as it comes closer */ grow: boolean
}
/** Make a layer follow. Its size now is its size at the moment the thing has its usual size. */
export function stick(top: Layer, l: Layer, spots: Spot[], o: Hold) {
  const s = smooth(spots, 0.07),
    w = med(s.map(x => x.w)),
    k0 = vec(top.p.scale, 0, [100, 100, 100])
  top.p.pos = path(
    keys(
      s,
      top.start,
      x => {
        const r = o.tilt ? (x.a * Math.PI) / 180 : 0,
          X = o.dx * x.w,
          Y = o.dy * x.h
        return [x.x + X * Math.cos(r) - Y * Math.sin(r), x.y + X * Math.sin(r) + Y * Math.cos(r)]
      },
      2,
    ),
    v => [...v, 0],
  )
  if (o.grow) {
    const g = smooth(spots, 0.25)
    top.p.scale = path(
      keys(g, top.start, x => [(x.w / w) * 100], 1.5),
      v => [r1((v * k0[0]) / 100), r1((v * k0[1]) / 100), 100],
    )
  }
  if (o.tilt) top.p.rot = path(keys(smooth(spots, 0.15), top.start, x => [x.a], 0.8))
  top.parent = undefined
  void l
}
/** Hide it: blocks or a blur that stays on it. */
export function cover(c: Comp, l: Layer, spots: Spot[], how: 'blocks' | 'blur', name = 'Hidden face'): Layer {
  const s = smooth(spots, 0.05),
    w = med(s.map(x => x.w)),
    h = med(s.map(x => x.h)),
    a = mkLayer('adjust', c, { name, start: l.start, ...span(l, s) }),
    X = c.w / 2,
    Y = c.h / 2,
    rx = w * 0.68,
    ry = h * 0.66,
    q = 0.5523
  const m = mkMask([
    { x: X, y: Y - ry, ix: -rx * q, iy: 0, ox: rx * q, oy: 0 },
    { x: X + rx, y: Y, ix: 0, iy: -ry * q, ox: 0, oy: ry * q },
    { x: X, y: Y + ry, ix: rx * q, iy: 0, ox: -rx * q, oy: 0 },
    { x: X - rx, y: Y, ix: 0, iy: ry * q, ox: 0, oy: -ry * q },
  ])
  m.p.offset = path(keys(s, a.start, x => [x.x - X, x.y - Y], Math.max(1.5, w * 0.02)))
  m.p.scale = path(keys(smooth(spots, 0.2), a.start, x => [(x.w / w) * 100], 2))
  m.p.feather = pr(how === 'blur' ? Math.round(w * 0.12) : 0)
  a.masks = [m]
  a.effects = [
    how === 'blur'
      ? mkEffect('gblur', { r: Math.max(12, Math.round(w * 0.22)) })
      : mkEffect('pixel', { size: Math.max(6, Math.round(w / 6.5)) }),
  ]
  return a
}
export function bigHead(c: Comp, l: Layer, spots: Spot[], amt: number): Layer {
  const s = smooth(spots, 0.08),
    h = med(s.map(x => x.h)),
    a = mkLayer('adjust', c, { name: amt > 0 ? 'Big head' : 'Tiny head', start: l.start, ...span(l, s) }),
    e = mkEffect('bulge', { amt, radius: Math.min(200, Math.round(((h * 1.15) / c.h) * 100)), edge: 2 })
  e.p.center = path(keys(s, a.start, x => [(x.x / c.w) * 100, (x.y / c.h) * 100], 0.4))
  a.effects = [e]
  return a
}
/** Two glowing dots that stay on the eyes. */
export function glowEyes(c: Comp, l: Layer, spots: Spot[], color: number[]): Layer[] {
  const s = smooth(
    spots.filter(x => x.pts),
    0.06,
  )
  if (!s.length) return []
  const w = med(s.map(x => x.w)),
    d = Math.max(6, w * 0.13)
  return [0, 1].map(i => {
    const o = mkLayer('shape', c, { name: i ? 'Right eye glow' : 'Left eye glow', start: l.start, ...span(l, s), blend: 'add' })
    o.shape = { kind: 'Ellipse' }
    o.p.w = pr(Math.round(d))
    o.p.h = pr(Math.round(d * 0.62))
    o.p.fill = pr([1, 1, 1])
    o.p.pos = path(
      keys(s, o.start, x => x.pts![i], 1.5),
      v => [...v, 0],
    )
    o.p.rot = path(keys(s, o.start, x => [x.a], 1))
    o.p.scale = path(
      keys(smooth(spots, 0.2), o.start, x => [(x.w / w) * 100], 3),
      v => [v, v, 100],
    )
    o.effects = [mkEffect('dglow', { thr: 0, r: Math.round(d * 2.4), exp: 2.2, tint: color })]
    return o
  })
}
/**
 * Keep it in the frame: the clip slides so the person stays near the middle, a little above it.
 * Calm on purpose: it ignores small moves, and never shows an empty edge.
 */
export function keepIn(c: Comp, l: Layer, spots: Spot[], size: { w: number; h: number }, zoom = 1) {
  const s = smooth(spots, 0.6),
    k = fitScale(c, size.w, size.h, true) * zoom,
    K = k / 100,
    lim = (want: number, full: number, view: number) => Math.min(0, Math.max(view - full, want))
  const at = (x: Spot) => [
    lim(c.w * 0.5 - x.x * K, size.w * K, c.w) + (size.w * K) / 2,
    lim(c.h * (zoom > 1 || size.h * K > c.h * 1.02 ? 0.42 : 0.5) - x.y * K, size.h * K, c.h) + (size.h * K) / 2,
  ]
  l.p.anchor = pr([size.w / 2, size.h / 2, 0])
  l.p.scale = pr([k, k, 100])
  l.p.pos = path(
    keys(s, l.start, at, c.w * 0.03).map(x => ({ ...x, e: [0.33, 0, 0.67, 1] as Ease })),
    v => [...v, 0],
  )
}
/** A quick zoom at the face on every beat. */
export function punch(l: Layer, spots: Spot[], beats: number[], amt: number) {
  const s = smooth(onCanvas(l, spots), 0.3),
    near = (t: number) => s.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)),
    pos: Key[] = [],
    sc: Key[] = [],
    P = l.p.pos,
    S = l.p.scale,
    last = beats.at(-1) ?? 0
  const put = (list: Key[], t: number, v: number[], e: Ease) => {
    const i = keyBefore(list, t)
    if (i >= 0 && Math.abs(list[i].t - t) < 0.01) return
    list.splice(i + 1, 0, mkKey(t, v.map(r1), e))
  }
  beats.forEach((b, i) => {
    if (b < l.in || b >= l.out - 0.05) return
    const f = near(b),
      t = b - l.start,
      p = evalProp(P, t) as number[],
      k = evalProp(S, t) as number[],
      end = Math.min((beats[i + 1] ?? last + 1) - 0.02, b + 0.38, l.out) - l.start
    put(sc, t - 0.04, k, L)
    put(pos, t - 0.04, p, L)
    put(
      sc,
      t,
      k.map((v, j) => (j < 2 ? v * amt : v)),
      OUT,
    )
    put(pos, t, [f.x + (p[0] - f.x) * amt, f.y + (p[1] - f.y) * amt, p[2] ?? 0], OUT)
    put(sc, end, evalProp(S, end) as number[], L)
    put(pos, end, evalProp(P, end) as number[], L)
  })
  if (sc.length) {
    l.p.scale = { v: evalProp(S, 0), k: sc }
    l.p.pos = { v: evalProp(P, 0), k: pos }
  }
  return sc.length
}
