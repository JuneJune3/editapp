/** Days you edited, kept on this device. Ten changes in a day, or finishing a video, make it count. */
export interface Days {
  days: string[]
  best: number
  off?: boolean
}
const p2 = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const back = (d: Date, n: number) => {
  const x = new Date(d)
  x.setHours(12, 0, 0, 0)
  x.setDate(x.getDate() - n)
  return x
}
/** Days in a row up to today. Not having edited yet today doesn't break it. */
export function run(days: string[], now = new Date()): number {
  const has = new Set(days)
  let n = 0
  for (let i = has.has(dayKey(now)) ? 0 : 1; has.has(dayKey(back(now, i))); i++) n++
  return n
}
export function add(s: Days, now = new Date()): Days {
  const k = dayKey(now)
  if (s.days.includes(k)) return s
  const days = [...s.days, k].sort().slice(-400)
  return { ...s, days, best: Math.max(s.best, run(days, now)) }
}
/** This week from Monday: which days have an edit, and which one is today. */
export function week(days: string[], now = new Date()): { key: string; on: boolean; today: boolean; later: boolean }[] {
  const has = new Set(days),
    m = back(now, (now.getDay() + 6) % 7),
    t = dayKey(now)
  return Array.from({ length: 7 }, (_, i) => {
    const k = dayKey(back(m, -i))
    return { key: k, on: has.has(k), today: k === t, later: k > t }
  })
}
