import { change, setting, useSettings } from './settings'
import { useProfile } from './profile'

/** App colors, a thank-you for people who support EditApp. All light enough for dark text on buttons. */
export const ACCENTS: [string, string][] = [
  ['', 'Orange'],
  ['#ff7ab8', 'Pink'],
  ['#b094ff', 'Purple'],
  ['#62adff', 'Blue'],
  ['#2fd0b5', 'Teal'],
  ['#79d36c', 'Green'],
  ['#f5c043', 'Gold'],
]
export const accentHex = (k: string) => k || '#ff6b45'
/** Mix a color with white, `by` 0 to 1. */
const lighter = (hex: string, by: number) =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - by) + 255 * by)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
function paint(k: string) {
  const s = document.documentElement.style,
    all: Record<string, string> = {
      '--ac': k,
      '--ac2': k && lighter(k, 0.35),
      '--val': k && lighter(k, 0.45),
      '--ach': k && lighter(k, 0.16),
      '--sel': k && k + '26',
      '--ac3': k && k + '33',
      '--ac5': k && k + '66',
    }
  for (const [n, v] of Object.entries(all))
    if (v) s.setProperty(n, v)
    else s.removeProperty(n)
}
export function startAccent() {
  let last = ''
  const look = (k: string) => {
    const ok = ACCENTS.some(a => a[0] === k) ? k : ''
    if (ok !== last) paint((last = ok))
  }
  look(setting('accent'))
  useSettings.subscribe(s => look(s.accent))
  // it comes with supporting, so it goes if the tip went back
  useProfile.subscribe(({ p }) => {
    if (p && !p.supporter && setting('accent')) change({ accent: '' })
  })
}
