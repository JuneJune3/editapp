/** Pure scheduling helpers — no browser or platform imports, so they're unit-testable. */
export type Cadence = 'day' | 'day2' | 'days2' | 'days3'
export const CADENCE: [Cadence, string][] = [['day', 'One a day'], ['day2', 'Two a day'], ['days2', 'Every 2 days'], ['days3', 'Every 3 days']]

/** Local time as YYYY-MM-DDTHH:mm for a datetime-local input, without the shift toISOString adds. */
export function local(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** Spread N posts starting from a day and hour, at the chosen cadence. Returns local ISO strings. */
export function spread(count: number, startDay: 'today' | 'tomorrow', hour: number, cadence: Cadence): string[] {
  const base = new Date()
  base.setHours(hour, 0, 0, 0)
  if (startDay === 'tomorrow') base.setDate(base.getDate() + 1)
  if (base.getTime() < Date.now()) base.setDate(base.getDate() + 1)
  const out: string[] = []
  const perDay = cadence === 'day2' ? 2 : 1
  const dayStep = cadence === 'days2' ? 2 : cadence === 'days3' ? 3 : 1
  const d = new Date(base)
  let slot = 0
  for (let i = 0; i < count; i++) {
    const t = new Date(d)
    if (perDay === 2 && slot === 1) t.setHours(hour + 6)
    out.push(local(t))
    slot++
    if (slot >= perDay) { slot = 0; d.setDate(d.getDate() + dayStep) }
  }
  return out
}

export function whenLabel(iso: string): string {
  const d = new Date(iso), now = Date.now()
  const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${day}, ${time}${d.getTime() < now ? ' · past' : ''}`
}
