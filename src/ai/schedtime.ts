/** When posts go out. No browser or platform imports, so it can be tested on its own. Times are local, as YYYY-MM-DDTHH:mm. */
const p2 = (n: number) => String(n).padStart(2, '0')
/** Local time for a datetime-local input, without the shift toISOString adds. */
export function local(d: Date): string { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}` }

export type Unit = 'h' | 'd'
/** Tomorrow at six in the evening: when most people are looking. */
export function firstGuess(now = new Date()): string { const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(18, 0, 0, 0); return local(d) }

/** The first one at `start`, then one every so many hours or days. Days keep the same time on the clock, also when the clocks change. */
export function apart(count: number, start: string, every: number, unit: Unit): string[] {
  const first = new Date(start), step = Math.max(1, Math.round(every) || 1)
  return Array.from({ length: count }, (_, i) => { const d = new Date(first); if (unit === 'h') d.setTime(first.getTime() + i * step * 36e5); else d.setDate(d.getDate() + i * step); return local(d) })
}

/** The next free moments at the chosen times on the chosen weekdays (0 is Sunday). Moments that are `taken` or already gone are skipped. */
export function slots(count: number, days: number[], times: string[], taken: string[] = [], from = new Date()): string[] {
  const at = [...new Set(times)].filter(t => /^\d\d:\d\d$/.test(t)).sort(), used = new Set(taken), out: string[] = []
  if (!at.length || !days.length) return out
  const d = new Date(from); d.setHours(12, 0, 0, 0)
  for (let i = 0; i < 3660 && out.length < count; i++, d.setDate(d.getDate() + 1)) {
    if (!days.includes(d.getDay())) continue
    for (const t of at) { const s = `${local(d).slice(0, 10)}T${t}`; if (out.length < count && !used.has(s) && new Date(s) > from) out.push(s) }
  }
  return out
}

export function whenLabel(at: string): string {
  const d = new Date(at)
  return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}
export const dayLabel = (at: string, now = new Date()) => {
  const d = new Date(at), t = new Date(now); if (d.toDateString() === t.toDateString()) return 'Today'
  t.setDate(t.getDate() + 1); return d.toDateString() === t.toDateString() ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}
