import type { Ease, Key, Layer, Prop, Val } from './types'

export const LINEAR: Ease = [0, 0, 1, 1]
export const EASES: Record<string, Ease> = {
  Linear: [0, 0, 1, 1],
  'Easy ease': [0.33, 0, 0.67, 1],
  'Ease in': [0.55, 0, 1, 0.45],
  'Ease out': [0, 0.55, 0.45, 1],
  Smooth: [0.65, 0, 0.35, 1],
  Snap: [0.85, 0, 0.15, 1],
  'Fast start': [0.05, 0.9, 0.1, 1],
  'Slow start': [0.9, 0, 0.95, 0.1],
  Overshoot: [0.34, 1.56, 0.64, 1],
  Anticipate: [0.36, 0, 0.66, -0.56],
}

export function bezier(e: Ease, x: number): number {
  const [x1, y1, x2, y2] = e
  if (x <= 0) return 0
  if (x >= 1) return 1
  if (x1 === y1 && x2 === y2) return x
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by
  let lo = 0,
    hi = 1,
    u = x
  for (let i = 0; i < 8; i++) {
    const err = ((ax * u + bx) * u + cx) * u - x
    if (Math.abs(err) < 1e-6) return ((ay * u + by) * u + cy) * u
    if (err > 0) hi = u
    else lo = u
    const d = (3 * ax * u + 2 * bx) * u + cx
    const n = d > 1e-6 ? u - err / d : NaN
    u = n > lo && n < hi ? n : (lo + hi) / 2
  }
  for (let i = 0; i < 24 && hi - lo > 1e-7; i++) {
    if (((ax * u + bx) * u + cx) * u > x) hi = u
    else lo = u
    u = (lo + hi) / 2
  }
  return ((ay * u + by) * u + cy) * u
}

export function lerpVal(a: Val, b: Val, u: number): Val {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * u
  if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => x + ((b[i] ?? x) - x) * u)
  return u >= 1 ? b : a
}

export const animated = (p?: Prop): p is Prop & { k: Key[] } => !!p?.k?.length

/** Index of the last key at or before t, or -1. */
export function keyBefore(k: Key[], t: number) {
  let lo = 0,
    hi = k.length - 1,
    r = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (k[m].t <= t + 1e-9) {
      r = m
      lo = m + 1
    } else hi = m - 1
  }
  return r
}

export function evalProp(p: Prop | undefined, t: number): Val {
  if (!p) return 0
  if (!animated(p)) return p.v
  const k = p.k,
    i = keyBefore(k, t)
  if (i < 0) return k[0].v
  if (i === k.length - 1) return k[i].v
  const a = k[i],
    b = k[i + 1]
  if (a.hold) return a.v
  return lerpVal(a.v, b.v, bezier(a.e, (t - a.t) / (b.t - a.t)))
}
export const num = (p: Prop | undefined, t: number, d = 0) => {
  if (!p) return d
  const v = evalProp(p, t)
  return typeof v === 'number' ? v : d
}
export const vec = (p: Prop | undefined, t: number, d: number[] = [0, 0, 0]) => {
  if (!p) return d
  const v = evalProp(p, t)
  return Array.isArray(v) ? v : d
}

// ---- time mapping -------------------------------------------------------
const STEP = 1 / 240
const integrals = new WeakMap<Key[], Float64Array>()
function speedIntegral(p: Prop & { k: Key[] }, t: number): number {
  const k = p.k,
    first = k[0],
    last = k[k.length - 1]
  let tab = integrals.get(k)
  if (!tab) {
    const n = Math.max(1, Math.ceil((last.t - first.t) / STEP))
    tab = new Float64Array(n + 1)
    let prev = (first.v as number) / 100
    for (let i = 1; i <= n; i++) {
      const s = num(p, first.t + i * STEP) / 100
      tab[i] = tab[i - 1] + (prev + s) * 0.5 * STEP
      prev = s
    }
    integrals.set(k, tab)
  }
  const at = (x: number) => {
    // integral from first key to x
    if (x <= first.t) return ((x - first.t) * (first.v as number)) / 100
    const f = (x - first.t) / STEP,
      i = Math.floor(f)
    if (i >= tab!.length - 1) return tab![tab!.length - 1] + ((x - first.t - (tab!.length - 1) * STEP) * (last.v as number)) / 100
    return tab![i] + (tab![i + 1] - tab![i]) * (f - i)
  }
  return at(t) - at(0)
}

/** Media time shown by a layer at comp time t. */
export function sourceTime(l: Layer, t: number, dur: number): number {
  const lt = t - l.start
  if (l.remapOn && l.p.remap) return num(l.p.remap, lt)
  const s = l.p.speed
  if (!s) return lt
  if (animated(s)) return speedIntegral(s, lt)
  const v = (s.v as number) / 100
  return v < 0 ? dur + lt * v : lt * v
}

/** Playback rate at comp time t (1 = normal). */
export function rateAt(l: Layer, t: number, dur: number) {
  const h = 1 / 120
  return (sourceTime(l, t + h, dur) - sourceTime(l, t - h, dur)) / (2 * h)
}

// ---- keyframe editing (pure) -------------------------------------------
let idn = 0
export const uid = (p = '') => p + Date.now().toString(36) + (idn++).toString(36) + Math.random().toString(36).slice(2, 6)
export const mkKey = (t: number, v: Val, e: Ease = LINEAR, hold = false): Key => ({
  id: uid('k'),
  t,
  v,
  e: [...e] as Ease,
  ...(hold ? { hold } : {}),
})

export function setKey(p: Prop, t: number, v: Val, eps = 1e-3): Prop {
  const k = p.k ? [...p.k] : []
  const at = k.findIndex(x => Math.abs(x.t - t) < eps)
  if (at >= 0) k[at] = { ...k[at], v }
  else {
    const i = keyBefore(k, t)
    k.splice(i + 1, 0, mkKey(t, v, i >= 0 ? k[i].e : LINEAR))
  }
  return { ...p, k }
}
