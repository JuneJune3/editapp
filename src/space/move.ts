import { LINEAR, mkKey } from '../core/anim'
import { mkLayer } from '../core/factory'
import type { Comp, Ease } from '../core/types'

export const camOf = (c: Comp) => c.layers.find(l => l.type === 'camera')
export const round = (v: number[]) => v.map(x => Math.round(x * 10) / 10)
/** Writes a whole camera move for a stretch of the edit, in place of what was there. */
export function putMove(c: Comp, keys: [number, number[], number[], Ease?][], t: number, dur: number) {
  let l = camOf(c)
  if (!l) {
    l = mkLayer('camera', c, { name: 'Camera', in: 0, start: 0, out: c.dur, arc: true })
    c.layers.unshift(l)
    l = camOf(c)!
  }
  l.out = Math.max(l.out, t + dur)
  l.visible = true
  for (const [n, i] of [
    ['pos', 1],
    ['poi', 2],
  ] as const) {
    const q = l.p[n],
      a = t - l.start,
      old = (q.k ?? []).filter(k => k.t < a - 1e-3 || k.t > a + dur + 1e-3)
    l.p[n] = {
      v: keys[0][i],
      k: [...old, ...keys.map(k => mkKey(k[0] + a, round(k[i] as number[]), k[3] ?? LINEAR))].sort((x, y) => x.t - y.t),
    }
  }
}
