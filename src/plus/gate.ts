import { create } from 'zustand'
import { FX } from '../core/effects'
import type { Layer, Project } from '../core/types'
import { isPlusFx, PLUS_ANIMS } from './list'
import { thePack } from './run'

/** What someone reached for that comes with Plus. The sheet that answers them is PlusSheet.tsx. */
export interface Ask {
  what: 'effect' | 'transition' | 'animation' | 'text look' | 'text animation' | 'AI' | 'export' | 'look'
  name: string
  /** its picture in fx/ */ img?: string
  /** carry on without the Plus parts */ go?: () => void
}
export const usePlusAsk = create<{ ask: Ask | null }>(() => ({ ask: null }))
export const askPlus = (ask: Ask) => usePlusAsk.setState({ ask })
/** The effects are here, so this person has Plus: the server only sends them then. */
export const plusHere = () => !!thePack()
/** Says no, with the reason on screen, when something comes with Plus and this person doesn't have it. */
export function locked(what: Ask['what'], name: string, img?: string): boolean {
  if (plusHere()) return false
  askPlus({ what, name, img })
  return true
}
/** The same, for one effect by its type. Free effects are never locked. */
export const lockedFx = (type: string) => isPlusFx(type) && locked('effect', FX[type]?.name ?? 'This', type)

/** The moving picture of a Plus text animation. */
export const animPic = (a: string) => 'ta-' + a.toLowerCase().replace(/ /g, '-')

const parts = (l: Layer): string[] => [
  ...l.effects.filter(e => isPlusFx(e.type)).map(e => e.type),
  ...(l.text ? [l.text.animIn, l.text.animOut].filter(a => PLUS_ANIMS.includes(a)) : []),
]
const named = (x: string) => FX[x]?.name ?? x
/** Every Plus thing a project uses, by name, or only the ones one comp needs. */
export function plusIn(p: Project, comp?: string): string[] {
  const s = new Set<string>(),
    seen = new Set<string>(),
    look = (id: string) => {
      if (seen.has(id) || !p.comps[id]) return
      seen.add(id)
      for (const l of p.comps[id].layers) {
        for (const x of parts(l)) s.add(named(x))
        if (l.comp) look(l.comp)
      }
    }
  if (comp) look(comp)
  else Object.keys(p.comps).forEach(look)
  return [...s]
}
export const listed = (n: string[]) =>
  n.length < 2
    ? n.join('')
    : n.length > 4
      ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more Plus effects`
      : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`
/** Called when a project is opened. Set by pack.ts, which knows when it's sure about Plus. */
export const opened: { tell: ((p: Project) => void) | null } = { tell: null }

/**
 * The last check on every edit, however it was made: typed, pasted, dragged, from a look, a link or a caption style.
 * Plus things that weren't in the project before are taken back out, and the person hears why. Things that were already
 * there (a friend put them in, or Plus ran out) can still be moved, split and copied; they just aren't drawn.
 */
export function withoutNewPlus(was: Project, now: Project, change: (p: Project, f: (p: Project) => void) => Project): Project {
  if (plusHere()) return now
  const touched: [string, string][] = []
  for (const [id, c] of Object.entries(now.comps)) {
    const b = was.comps[id]
    if (c === b) continue
    const old = new Set(b?.layers)
    for (const l of c.layers) if (!old.has(l) && parts(l).length) touched.push([id, l.id])
  }
  if (!touched.length) return now
  const had = new Set(Object.values(was.comps).flatMap(c => c.layers.flatMap(parts))),
    fresh = (x: string) => (isPlusFx(x) || PLUS_ANIMS.includes(x)) && !had.has(x)
  let first = ''
  const out = change(now, p => {
    for (const [c, id] of touched) {
      const l = p.comps[c].layers.find(x => x.id === id)!,
        b = was.comps[c]?.layers.find(x => x.id === id),
        tr = new Set(l.effects.filter(e => e.tr && fresh(e.type)).map(e => e.trId))
      first ||= l.effects.find(e => fresh(e.type))?.type ?? ''
      // half a transition is no transition
      l.effects = l.effects.filter(e => !fresh(e.type) && !(e.tr && tr.has(e.trId)))
      if (l.text)
        for (const k of ['animIn', 'animOut'] as const)
          if (fresh(l.text[k])) {
            first ||= l.text[k]
            l.text[k] = b?.text && !fresh(b.text[k]) ? b.text[k] : 'None'
          }
    }
  })
  if (!first) return now
  askPlus({ what: isPlusFx(first) ? 'effect' : 'text animation', name: named(first), img: isPlusFx(first) ? first : animPic(first) })
  return out
}
