// "Learn from an edit": a video with known cuts and effects goes in, and what it says is checked against the truth.
import { readFileSync } from 'fs'
import { open } from './browser'
const file = process.argv[2] ?? 'tests/media/look.mp4',
  free = !!process.argv[2]
const { page, close } = await open('index.html', { width: 1400, height: 860 })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : i)
}
await page.waitForSelector('.m-choose')
const r: any = await page.evaluate(
  `(async () => { const b = await (await fetch('data:video/mp4;base64,${readFileSync(file).toString('base64')}')).blob(), m = await import('/src/engine/media.ts'), a = await m.probe('ref', 'x.mp4', { blob: b }), s = await import('/src/ideas/analyze.ts'), t0 = performance.now(); const r = await s.study(a, b, () => {}, () => false); return { ...r, ms: performance.now() - t0 } })()`,
)
console.log(`${r.dur.toFixed(1)} s of video in ${(r.ms / 1000).toFixed(1)} s`)
console.log(
  'cuts',
  r.cuts.map((c: number) => c.toFixed(2)).join(' '),
  '| bpm',
  r.bpm,
  '| on beat',
  Math.round(r.onBeat * 100) + '%',
  '| bars',
  r.bars,
)
console.log(r.look.say.join(', '), r.look.colors.join(' '), r.look.use.map((u: any) => u.name).join(', '))
for (const m of r.moments)
  if (m.kind !== 'cut') console.log(`  ${m.t.toFixed(2)}-${m.end.toFixed(2)}  ${m.say} (${m.how}) → ${m.use?.name ?? '-'}`)
if (!free) {
  const near = (t: number, kind: string, w = 0.3) => r.moments.some((m: any) => m.kind === kind && m.t < t + w && m.end > t - w)
  const want = [2, 4, 6, 10, 12, 14, 16, 18],
    hits = want.filter(t => r.cuts.some((c: number) => Math.abs(c - t) < 0.2))
  ok('finds every cut', hits.length === want.length, hits)
  ok('and invents at most one', r.cuts.length <= want.length + 1, r.cuts)
  ok('beat and tempo', Math.abs(r.bpm - 120) < 3 && r.onBeat > 0.7, [r.bpm, r.onBeat])
  for (const [n, t, k, w] of [
    ['slow push', 3, 'push', 0.6],
    ['whip across the cut', 4, 'whip'],
    ['white flash', 6, 'flash'],
    ['shake', 8.8, 'shake'],
    ['punch in', 10.6, 'zoom'],
    ['spin', 12, 'spin'],
    ['RGB split', 16.6, 'split'],
    ['negative blink', 17.04, 'negative'],
    ['black and white', 19, 'bw'],
  ] as [string, number, string, number?][])
    ok('sees the ' + n, near(t, k, w))
  ok('sees the speed ramp', near(15, 'slow', 0.5) || near(15, 'fast', 0.5))
  const calm = r.moments.filter((m: any) => ['shake', 'flash', 'negative', 'spin', 'split', 'freeze'].includes(m.kind))
  ok(
    'no imaginary effects',
    calm.length <= 6,
    calm.map((m: any) => m.kind + '@' + m.t.toFixed(1)),
  )
}
await close()
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
