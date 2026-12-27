import type { GL, RT, Tex, Uni } from '../../engine/gl'
import { blur as gauss } from '../../engine/fxrun'
import type { Param, RGB } from '../types'

/**
 * What a filter gets and gives back.
 * Pictures are premultiplied (color already times alpha), rows from the top, one buffer pixel per document pixel.
 * The buffer covers the layer plus `grow` pixels on every side, so blurs can spread past the edge.
 */
export interface FCtx {
  g: GL
  /** buffer size, and where its top left corner sits in the document */ w: number; h: number; x: number; y: number
  /** document size */ dw: number; dh: number
  fg: RGB; bg: RGB
  /** a picture the filter asks for by layer or pattern id (displacement maps) */ map?: Tex
  /** a path from the paths list as flat points in document pixels (flames along a path) */ path?: number[][]
}
export type Group = 'Blur' | 'Blur Gallery' | 'Distort' | 'Noise' | 'Pixelate' | 'Render' | 'Sharpen' | 'Stylize' | 'Artistic' | 'Brush Strokes' | 'Sketch' | 'Texture' | 'Other' | 'Light'
export interface FilterDef {
  id: string; name: string; group: Group; params: Param[]
  /** how far the result can reach outside the layer, in pixels */ grow?: (p: Record<string, any>) => number
  /** borrow the result from c.g.rt(); never free or write to `src` */ run: (c: FCtx, src: RT, p: Record<string, any>) => RT
  /** shows in the gallery where several can be stacked */ gallery?: boolean
  /** covers what's there instead of changing it, so it also works on an empty layer */ makes?: boolean
  /** words for the search */ also?: string
}
/** One full-screen pass from `i` into a new buffer. `uv` is 0 to 1, `res` the size in pixels, `tex` the picture; see HEAD in engine/gl.ts for the helpers a shader can use. */
export function pass(c: FCtx, i: Tex, frag: string, u: Record<string, Uni> = {}, o: { w?: number; h?: number; hdr?: boolean } = {}): RT {
  const r = c.g.rt(o.w ?? i.w, o.h ?? i.h, o.hdr ?? (i as RT).hdr ?? false)
  c.g.pass(frag, { tex: i, s: 1, time: 0, org: [c.x, c.y], ...u }, r)
  return r
}
/** Gaussian blur, radius in pixels. */
export const blur = (c: FCtx, i: Tex, r: number, edge = 0) => gauss({ g: c.g, w: i.w, h: i.h, s: 1, t: 0, tin: 0, ct: 0, ext: [1, 1], edge }, i, r * 2, r * 2, edge, (i as RT).hdr ?? false)
/** Let go of buffers that aren't needed any more. */
export const done = (c: FCtx, ...t: (Tex | null | undefined)[]) => c.g.free(...t)
export const num = (k: string, name: string, min: number, max: number, d: number, o: { step?: number; unit?: string; curve?: boolean } = {}): Param => ({ k, name, t: 'num', min, max, d, ...o })
export const pick = (k: string, name: string, d: string, ...opts: [string, string][]): Param => ({ k, name, t: 'pick', d, opts })
export const yes = (k: string, name: string, d = false): Param => ({ k, name, t: 'bool', d })
export const angle = (k: string, name: string, d: number): Param => ({ k, name, t: 'angle', d })
export const point = (k: string, name: string, d: [number, number] = [.5, .5]): Param => ({ k, name, t: 'point', d })
export const color = (k: string, name: string, d: RGB): Param => ({ k, name, t: 'color', d })
export const seed = (d = 1): Param => ({ k: 'seed', name: 'Randomize', t: 'seed', d })
export const defaults = (ps: Param[]): Record<string, any> => Object.fromEntries(ps.filter(p => p.t !== 'head').map(p => [p.k, structuredClone((p as any).d)]))
