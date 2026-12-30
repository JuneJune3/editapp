import { alignLayers, focusStack, levels, stack, straighten } from './auto'
import { contentFill, moveContent, patchFrom } from './fill'
import { heal, healFrom, healSpot, redEye, spotSource } from './heal'
import { border, distance, feather, grow, outline, shrink, smooth, toKnots } from './morph'
import { colorRange, type Magnetic, magnetic, QuickPick, wand } from './pick'
import { decontaminate, refineEdge } from './refine'
import { contentScale } from './seam'

/** Tools that remember something between calls live here, by number. */
const kept = new Map<number, QuickPick | Magnetic>()
let last = 0
const keep = (v: QuickPick | Magnetic) => {
  kept.set(++last, v)
  return last
}
const quick = (id: number) => {
  const q = kept.get(id)
  if (!(q instanceof QuickPick)) throw new Error('This selection stroke has ended.')
  return q
}
const wire = (id: number) => {
  const q = kept.get(id)
  if (!q || q instanceof QuickPick) throw new Error('This lasso has ended.')
  return q
}

export const API = {
  grow,
  shrink,
  feather,
  border,
  smooth,
  outline,
  toKnots,
  distance,
  wand,
  colorRange,
  contentFill,
  patchFrom,
  moveContent,
  heal,
  healFrom,
  healSpot,
  spotSource,
  redEye,
  refineEdge,
  decontaminate,
  contentScale,
  levels,
  straighten,
  alignLayers,
  stack,
  focusStack,
  /** Get a picture ready for Quick Selection. `from` is what's selected already, or null. */
  quickStart(px: Uint8ClampedArray, w: number, h: number, from: Uint8Array | null = null) {
    const q = new QuickPick(px, w, h)
    if (from) q.from(from)
    return keep(q)
  },
  /** Brush on: gives everything this stroke has selected so far. */
  quickAdd(id: number, points: [number, number][], radius: number) {
    return quick(id).add(points, radius).stroked(true)
  },
  /** Brush off: gives everything this stroke takes away so far. */
  quickSub(id: number, points: [number, number][], radius: number) {
    return quick(id).subtract(points, radius).stroked(false)
  },
  quickEnd(id: number) {
    return kept.delete(id)
  },
  magneticStart(px: Uint8ClampedArray, w: number, h: number) {
    return keep(magnetic(px, w, h))
  },
  magneticPath(id: number, x0: number, y0: number, x1: number, y1: number) {
    return wire(id).path(x0, y0, x1, y1)
  },
  magneticSnap(id: number, x: number, y: number, r: number) {
    return wire(id).snap(x, y, r)
  },
  magneticEnd(id: number) {
    return kept.delete(id)
  },
}
export async function call(name: string, args: any[]): Promise<any> {
  const f = Object.hasOwn(API, name) ? (API as Record<string, any>)[name] : null
  if (!f) throw new Error(`There's no picture tool called ${name}.`)
  return f(...args)
}
