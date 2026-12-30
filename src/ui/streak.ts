import { create } from 'zustand'
import { add, dayKey, type Days } from './days'
import { getData, setData } from './platform'

/** The streak itself; the counting is in days.ts. */
export const useStreak = create<Days & { ready: boolean }>(() => ({ days: [], best: 0, ready: false }))
export function countToday() {
  const s = useStreak.getState()
  if (!s.ready) return
  const n = add(s)
  if (n !== s) {
    useStreak.setState(n)
    void setData('streak', { days: n.days, best: n.best, off: n.off })
  }
}
export const hideStreak = (off: boolean) => {
  const s = useStreak.getState()
  useStreak.setState({ off })
  void setData('streak', { days: s.days, best: s.best, off })
}
let n = 0,
  day = ''
/** One more change was made. */
export function oneMore() {
  const k = dayKey(new Date())
  if (k !== day) {
    day = k
    n = 0
  }
  if (++n === 10) countToday()
}
export async function loadStreak() {
  const s = await getData<Days>('streak', { days: [], best: 0 })
  useStreak.setState({
    days: Array.isArray(s.days) ? s.days.filter(d => /^\d{4}-\d\d-\d\d$/.test(d)) : [],
    best: +s.best || 0,
    off: !!s.off,
    ready: true,
  })
}
