import type { Comp, Layer } from '../core/types'
import { buildFx, TRANSITIONS } from '../core/presets'
import { canDraw } from './run'

/** A clip shown early: before `hold` it stays on its first frame. */
export type Early = Layer & { hold: number }
const made = new WeakMap<Layer, { a: Layer; l: Early }>()
/** While a clip breaks, burns or folds away, the one after it is already there behind it. Null when there's nothing to show yet. */
export function behind(c: Comp, a: Layer, t: number): Layer | null {
  const e = a.effects.find(e => e.on && e.tr === 'out' && e.trId),
    tr = e && TRANSITIONS.find(x => x.id === e.trId)
  if (!e || !tr?.under || !canDraw(e.type)) return null
  const from =
    a.start + Math.min(...a.effects.filter(x => x.tr === 'out').flatMap(x => Object.values(x.p).flatMap(p => p.k?.map(k => k.t) ?? [])))
  if (!(t >= from - 1e-6)) return null
  const b = c.layers.find(
    l => l !== a && l.visible && Math.abs(l.in - a.out) < 0.06 && !['text', 'shape', 'adjust', 'audio', 'null', 'camera'].includes(l.type),
  )
  if (!b) return null
  const old = made.get(b)
  if (old?.a === a && old.l.in === from) return old.l
  // its own start-of-clip effects wait their turn, and frames from before the clip begins are the first one, held
  const l: Early = {
    ...b,
    in: from,
    matte: undefined,
    effects: [...b.effects.filter(x => x.tr !== 'in'), ...buildFx(tr.next ?? [], { ...b, in: from, out: a.out }, 'out', a.out - from)],
    hold: b.in,
  }
  made.set(b, { a, l })
  return l
}
