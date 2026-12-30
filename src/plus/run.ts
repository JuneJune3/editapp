import type { FxCtx, P } from '../engine/fxrun'
import type { RT, Tex, Uni } from '../engine/gl'
import { FX } from '../core/effects'
import { blur } from '../engine/fxrun'

/**
 * Draws effects from a recipe: a list of steps, each a picture made from the ones before it. The recipes come from the
 * server and are plain data, so nothing here runs code that was sent to the app beyond what the graphics card draws.
 */
interface Step {
  /** the drawing, or a blur: [how wide, how high] in layer px, where a number is as is and 'id*2' uses a setting */
  f?: string
  blur?: [number | string, number | string]
  edge?: number
  /** which picture it starts from; the one before by default, 'src' is the clip itself */
  of?: string
  /** other pictures it reads, by the name the drawing uses */ t?: Record<string, string>
  /** keep the result under this name; size as a share of the clip; more than 8 bits */
  as?: string
  k?: number
  hdr?: boolean
  /** leave it out unless this setting is above zero */
  if?: string
}
interface Recipe {
  s: Step[]
}
/** One value a letter starts from: how much (in letter heights, degrees or times), how random, and how it settles. */
export type Move = [amount: number, random?: number, ease?: 'out' | 'back' | 'bounce' | 'in']
export interface Letters {
  dx?: Move
  dy?: Move
  sc?: Move
  sx?: Move
  sy?: Move
  rot?: Move
  blur?: Move
  a?: number
  order?: 'random' | 'middle' | 'ends'
  scramble?: string
}
export interface Pack {
  v: number
  lib: string
  fx: Record<string, Recipe>
  text: Record<string, Letters>
}

let pack: Pack | null = null
export const thePack = () => pack
let rev = 0
export const usePack = (p: Pack | null) => {
  pack = p
  rev++
}
/** Goes up when the effects arrive or leave, so words drawn before are drawn again. */
export const plusRev = () => rev
export const canDraw = (type: string) => !!pack?.fx[type]
export const lettersFor = (name: string): Letters | undefined => pack?.text[name]

const size = (x: number | string, p: P) => {
  if (typeof x === 'number') return x
  const [id, m] = x.split('*')
  return (p[id] as number) * (m ? +m : 1)
}
/** Settings reach the drawing as p_name: angles in radians, points from 0 to 1, everything else as it is. */
function settings(type: string, p: P): Record<string, Uni> {
  const o: Record<string, Uni> = {}
  for (const d of FX[type].params) {
    const v = p[d.id]
    o['p_' + d.id] =
      d.kind === 'angle'
        ? ((v as number) * Math.PI) / 180
        : d.kind === 'point'
          ? (v as number[]).slice(0, 2).map(x => x / 100)
          : d.kind === 'color'
            ? (v as number[]).slice(0, 3)
            : (v as Uni)
  }
  return o
}
export function draw(type: string, c: FxCtx, i: Tex, p: P): Tex {
  const r = pack!.fx[type],
    kept: Record<string, Tex> = { src: i },
    mine = new Set<RT>(),
    u = { ...settings(type, p), s: c.s, time: c.t, tin: c.tin, ct: c.ct, asp: c.w / c.h, ls: [c.w, c.h] }
  let cur: Tex = i
  for (const s of r.s) {
    if (s.if && !((p[s.if] as number) > 0)) {
      if (s.as) kept[s.as] = s.of ? kept[s.of] : cur
      continue
    }
    const from = s.of ? kept[s.of] : cur
    let n: RT
    if (s.blur) {
      const k = from.w / (c.w * c.s)
      n = blur(c, from, size(s.blur[0], p) * c.s * k, size(s.blur[1], p) * c.s * k, s.edge ?? 1, s.hdr)
    } else {
      const k = s.k ?? 1
      n = c.g.rt(Math.max(8, i.w * k), Math.max(8, i.h * k), !!s.hdr)
      c.g.pass(pack!.lib + s.f, { tex: from, ...u, ...Object.fromEntries(Object.entries(s.t ?? {}).map(([a, b]) => [a, kept[b]])) }, n)
    }
    mine.add(n)
    cur = n
    if (s.as) kept[s.as] = n
  }
  for (const x of mine) if (x !== cur) c.g.free(x)
  return cur
}
