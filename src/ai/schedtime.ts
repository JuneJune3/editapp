/** When posts go out. No browser or platform imports, so it can be tested on its own. Times are local, as YYYY-MM-DDTHH:mm. */
const p2 = (n: number) => String(n).padStart(2, '0')
/** Local time for a datetime-local input, without the shift toISOString adds. */
export function local(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`
}

export type Unit = 'h' | 'd'
/** Tomorrow at six in the evening: when most people are looking. */
export function firstGuess(now = new Date()): string {
  const d = new Date(now)
  d.setDate(d.getDate() + 1)
  d.setHours(18, 0, 0, 0)
  return local(d)
}

/** The first one at `start`, then one every so many hours or days. Days keep the same time on the clock, also when the clocks change. */
export function apart(count: number, start: string, every: number, unit: Unit): string[] {
  const first = new Date(start),
    step = Math.max(1, Math.round(every) || 1)
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first)
    if (unit === 'h') d.setTime(first.getTime() + i * step * 36e5)
    else d.setDate(d.getDate() + i * step)
    return local(d)
  })
}

/** The next free moments at the chosen times on the chosen weekdays (0 is Sunday). Moments that are `taken` or already gone are skipped. */
export function slots(count: number, days: number[], times: string[], taken: string[] = [], from = new Date()): string[] {
  const at = [...new Set(times)].filter(t => /^\d\d:\d\d$/.test(t)).sort(),
    used = new Set(taken),
    out: string[] = []
  if (!at.length || !days.length) return out
  const d = new Date(from)
  d.setHours(12, 0, 0, 0)
  for (let i = 0; i < 3660 && out.length < count; i++, d.setDate(d.getDate() + 1)) {
    if (!days.includes(d.getDay())) continue
    for (const t of at) {
      const s = `${local(d).slice(0, 10)}T${t}`
      if (out.length < count && !used.has(s) && new Date(s) > from) out.push(s)
    }
  }
  return out
}

export function whenLabel(at: string): string {
  const d = new Date(at)
  return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}
export const dayLabel = (at: string, now = new Date()) => {
  const d = new Date(at),
    t = new Date(now)
  if (d.toDateString() === t.toDateString()) return 'Today'
  t.setDate(t.getDate() + 1)
  return d.toDateString() === t.toDateString()
    ? 'Tomorrow'
    : d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}

/** When posts did best, for each weekday from Sunday, best first. From Buffer's 2026 studies of 1.8 million YouTube videos, 7.1 million TikToks and nearly 10 million Instagram posts. */
export type Where = 'youtube' | 'tiktok' | 'instagram'
export const BEST: Record<Where, string[][]> = {
  youtube: [
    ['19:00', '20:00', '17:00'],
    ['20:00', '17:00', '18:00'],
    ['20:00', '21:00', '19:00'],
    ['19:00', '20:00', '21:00'],
    ['19:00', '20:00', '21:00'],
    ['16:00', '18:00', '19:00'],
    ['19:00', '11:00', '18:00'],
  ],
  tiktok: [
    ['09:00', '13:00', '12:00'],
    ['13:00', '11:00', '08:00'],
    ['06:00', '22:00', '07:00'],
    ['22:00', '06:00', '21:00'],
    ['13:00', '22:00', '06:00'],
    ['18:00', '22:00', '20:00'],
    ['17:00', '16:00', '15:00'],
  ],
  // the study names Thursday at nine, Wednesday and Thursday mornings, and six in the evening on most days
  instagram: [['18:00'], ['18:00'], ['18:00'], ['09:00', '18:00'], ['09:00', '18:00'], ['18:00'], ['18:00']],
}
export const STUDY: Record<Where, string> = {
  youtube: 'https://buffer.com/resources/best-time-to-post-on-youtube/',
  tiktok: 'https://buffer.com/resources/best-time-to-post-on-tiktok',
  instagram: 'https://buffer.com/library/best-time-to-post-social-media/',
}
/** The next strong moments for a place, so many a day. */
export function bestSlots(count: number, place: Where, perDay = 1, taken: string[] = [], from = new Date()): string[] {
  const used = new Set(taken),
    out: string[] = [],
    d = new Date(from)
  d.setHours(12, 0, 0, 0)
  for (let i = 0; i < 3660 && out.length < count; i++, d.setDate(d.getDate() + 1)) {
    const day = BEST[place][d.getDay()]
      .map(t => `${local(d).slice(0, 10)}T${t}`)
      .filter(s => !used.has(s) && new Date(s) > from)
      .slice(0, perDay)
      .sort()
    out.push(...day.slice(0, count - out.length))
  }
  return out
}

/** The weeks of a month, Monday first, as local dates. Always whole weeks. */
export function weeks(year: number, month: number): string[][] {
  const first = new Date(year, month, 1, 12),
    d = new Date(first)
  d.setDate(1 - ((first.getDay() + 6) % 7))
  const out: string[][] = []
  do {
    out.push(
      Array.from({ length: 7 }, () => {
        const s = local(d).slice(0, 10)
        d.setDate(d.getDate() + 1)
        return s
      }),
    )
  } while (d.getMonth() === first.getMonth())
  return out
}
/** The same time on another day. */
export const onDay = (at: string | undefined, day: string, time = '18:00') => `${day}T${at?.slice(11, 16) || time}`

/** A calendar file with a reminder for each post, for the calendar on any phone or computer. */
export function calendarFile(posts: { id: string; title: string; caption: string; at: string }[], now = new Date()): string {
  const z = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''),
    esc = (s: string) =>
      s
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/[,;]/g, m => '\\' + m)
        .replace(/[\u0000-\u001f]/g, '')
  // long lines are folded after 75 bytes, never in the middle of a character
  const fold = (l: string) => {
    const enc = new TextEncoder()
    let out = '',
      n = 0
    for (const c of l) {
      const b = enc.encode(c).length
      if (n + b > 74) {
        out += '\r\n '
        n = 1
      }
      out += c
      n += b
    }
    return out
  }
  const ev = posts.flatMap(p => {
    const a = new Date(p.at),
      b = new Date(a.getTime() + 15 * 60e3)
    return [
      'BEGIN:VEVENT',
      `UID:${p.id}@editapp`,
      `DTSTAMP:${z(now)}`,
      `DTSTART:${z(a)}`,
      `DTEND:${z(b)}`,
      `SUMMARY:${esc('Post: ' + p.title)}`,
      `DESCRIPTION:${esc(p.caption)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:PT0M',
      `DESCRIPTION:${esc('Time to post ' + p.title)}`,
      'END:VALARM',
      'END:VEVENT',
    ]
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EditApp//Posting//EN', ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}
