/** What time of year it is, for things that only make sense then. */
export type Season = 'newyear' | 'winter' | 'valentine' | null
export function season(d = new Date()): Season {
  const m = d.getMonth() + 1,
    k = d.getDate()
  return (m === 12 && k >= 18) || (m === 1 && k <= 7) ? 'newyear' : m === 12 ? 'winter' : m === 2 && k <= 15 ? 'valentine' : null
}
/** The year people are counting down to. */
export const nextYear = (d = new Date()) => (d.getMonth() === 0 && d.getDate() <= 7 ? d.getFullYear() : d.getFullYear() + 1)
