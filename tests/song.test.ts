import { describe, expect, it } from 'vitest'
import { alignWords, musicSpan, sungOnly } from '../src/ai/song'
import type { Word } from '../src/ai/words'

const RATE = 16000
/** Bursts with silence between them, never evenly spaced, like someone talking. */
const talk = (s: number) => {
  const x = new Float32Array(s * RATE)
  let t = 0,
    seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  while (t < s) {
    const d = 0.08 + rnd() * 0.3
    for (let i = Math.floor(t * RATE); i < Math.min(x.length, (t + d) * RATE); i++) x[i] = Math.sin(i * 0.07) * (0.2 + rnd() * 0.1)
    t += d + 0.05 + rnd() * 0.5
  }
  return x
}
/** A drum every half second and nothing else. */
const drums = (s: number) => new Float32Array(s * RATE).map((_, i) => Math.sin(i * 0.03) * 0.5 * Math.exp(-((i / RATE) % 0.5) * 30))
const pad = (s: number) => new Float32Array(s * RATE).map((_, i) => (Math.sin(i * 0.05) + Math.sin(i * 0.063)) * 0.15)
const join = (...l: Float32Array[]) => {
  const o = new Float32Array(l.reduce((n, x) => n + x.length, 0))
  let at = 0
  for (const x of l) {
    o.set(x, at)
    at += x.length
  }
  return o
}
describe('where the song is', () => {
  it('finds music between talking', () => {
    const [a, b] = musicSpan(join(talk(10), pad(12), talk(8)), RATE)!
    expect(Math.abs(a - 10)).toBeLessThan(1.6)
    expect(Math.abs(b - 22)).toBeLessThan(1.6)
  })
  it('knows a beat with silence in it', () => {
    const [a, b] = musicSpan(join(talk(12), drums(16)), RATE)!
    expect(Math.abs(a - 12)).toBeLessThan(2.5)
    expect(b).toBeGreaterThan(26.5)
  })
  it('doesn’t take talking or silence for a song', () => {
    expect(musicSpan(talk(20), RATE)).toBeNull()
    expect(musicSpan(new Float32Array(RATE * 10), RATE)).toBeNull()
    expect(musicSpan(new Float32Array(100), RATE)).toBeNull()
  })
})
const heard = (s: string, from = 10): Word[] => s.split(' ').map((word, i) => ({ word, start: from + i * 0.5, end: from + i * 0.5 + 0.4 }))
describe('pasted words', () => {
  const song =
    'Red boats are sailing\nout on the quiet bay\n[Chorus]\nCarry me over the water\ncarry me home today\nBlue lamps are burning\nall through the winter town'
  it('get the times they’re sung at, line by line', () => {
    const l = alignWords(song, heard('Carry me over the water carry me home today'))!
    expect(l.map(s => s.text)).toEqual(['Carry me over the water', 'carry me home today'])
    expect(l[0].start).toBe(10)
    expect(l[1].words![0].start).toBeCloseTo(12.5)
  })
  it('win over words that were heard wrong or not at all', () => {
    const l = alignWords(song, heard('Carey me over waiter carry me hone today'))!
    expect(l.map(s => s.text).join(' ')).toBe('Carry me over the water carry me home today')
    const t = l.flatMap(s => s.words!).map(w => w.start)
    expect(t.every((x, i) => !i || x >= t[i - 1])).toBe(true)
  })
  it('say so when it’s another song', () => {
    expect(alignWords(song, heard('completely different things happening somewhere else tonight'))).toBeNull()
    expect(alignWords('', heard('a b'))).toBeNull()
  })
  it('finish a line that was only half heard', () => {
    expect(alignWords(song, heard('over the water carry me'))!.map(s => s.text)).toEqual(['Carry me over the water', 'carry me home today'])
  })
})
it('notes and labels aren’t words', () => {
  const l = sungOnly(
    [
      { start: 0, end: 3, text: '♪ ♪' },
      { start: 3, end: 5, text: '[Music]' },
      { start: 5, end: 7, text: '♪ hello there ♪' },
    ],
    'Night Drive',
  )
  expect(l.map(s => s.text)).toEqual(['hello there'])
})
