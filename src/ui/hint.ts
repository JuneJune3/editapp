import { create } from 'zustand'
import type { Use } from '../ideas/analyze'
import { mains, open } from '../mobile/ops'
import { comp, get, selected, set, toast } from './store'

/** Points at a tool in the panels, so someone can find it. It never applies anything. */
export const useHint = create<{ use: Use | null; at: number }>(() => ({ use: null, at: 0 }))
let timer: ReturnType<typeof setTimeout> | undefined
export function showMe(use: Use) {
  useHint.setState({ use, at: Date.now() })
  clearTimeout(timer)
  timer = setTimeout(() => useHint.setState({ use: null }), 6000)
  if (get().mode === 'pro') return
  if (use.group === 'transition') {
    const m = mains(),
      t = get().time,
      i = m.slice(1).reduce((b, l, k) => (Math.abs(l.in - t) < Math.abs(m[b + 1].in - t) ? k : b), 0)
    if (m.length < 2)
      return toast(`“${use.name}” is a transition. Put two clips next to each other, then tap the white square between them.`)
    set({ sel: [] })
    return open('transition', { a: m[i].id, b: m[i + 1].id })
  }
  if (use.group === 'velocity') {
    const l = selected()[0] ?? comp().layers.find(x => x.type === 'video')
    if (!l?.p.speed) return toast(`“${use.name}” is a speed curve. Add a video, tap it, then Speed and Curve.`)
    set({ sel: [l.id] })
    return open('speed', { a: 'curve' })
  }
  open('effects')
}
/** For a panel item: is it the one being pointed at? */
export const isHint = (h: Use | null, group: Use['group'], id: string) => !!h && h.group === group && h.id === id
export const showIt = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
