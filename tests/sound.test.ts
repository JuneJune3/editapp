import { expect, test } from 'vitest'
import { stretch } from '../src/studio/stretch'
import { turn } from '../src/studio/slow'
const SR = 48000,
  tone = (f: number, n: number) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / SR))
/** How strong one pitch is in a piece of sound. */
const at = (x: Float32Array, f: number, a: number, b: number) => {
  let c = 0,
    s = 0
  for (let i = a; i < b; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a))
    c += x[i] * w * Math.cos((2 * Math.PI * f * i) / SR)
    s += x[i] * w * Math.sin((2 * Math.PI * f * i) / SR)
  }
  return (Math.hypot(c, s) * 4) / (b - a)
}
test('longer sound keeps its pitch, its level and its sides', () => {
  for (const k of [1.25, 1.6, 0.7]) {
    const n = SR * 2,
      L = tone(440, n),
      R = tone(1230, n),
      [l, r] = stretch(L, R, k),
      m = l.length
    expect(m).toBe(Math.round(n * k))
    expect(at(l, 440, m >> 2, (m * 3) >> 2)).toBeGreaterThan(0.44)
    expect(at(l, 440, m >> 2, (m * 3) >> 2)).toBeLessThan(0.55)
    expect(at(r, 1230, m >> 2, (m * 3) >> 2)).toBeGreaterThan(0.44)
    expect(at(l, 1230, m >> 2, (m * 3) >> 2)).toBeLessThan(0.03)
  }
})
test('a length of one gives the sound back', () => {
  const n = SR,
    L = tone(300, n),
    [l] = stretch(L, L, 1)
  let e = 0
  for (let i = 5000; i < n - 5000; i++) e = Math.max(e, Math.abs(l[i] - L[i]))
  expect(e).toBeLessThan(0.01)
})
test('hits stay where they belong and stay sharp', () => {
  const n = SR * 2,
    L = new Float32Array(n),
    q = [0.5, 1, 1.5]
  for (const t of q) for (let i = 0; i < 2000; i++) L[t * SR + i] = Math.sin(i * 1.9) * Math.exp(-i / 300)
  const [l] = stretch(L, L, 1.25)
  for (const t of q) {
    let m = 0,
      w = 0
    for (let i = Math.round((t * 1.25 - 0.15) * SR); i < (t * 1.25 + 0.15) * SR; i++)
      if (Math.abs(l[i]) > m) {
        m = Math.abs(l[i])
        w = i
      }
    expect(Math.abs(w / SR - t * 1.25)).toBeLessThan(0.03)
    expect(m).toBeGreaterThan(0.4)
  }
})
test('slower holds the pitch back, and only the old way drags it all the way', () => {
  expect(turn(0.8, 'tape').semis).toBeCloseTo(-3.86, 1)
  expect(turn(0.8, 'keep').semis).toBeCloseTo(0)
  const a = turn(0.8, 'auto')
  expect(a.semis).toBeLessThan(-1)
  expect(a.semis).toBeGreaterThan(-2.2)
  expect(a.air).toBeGreaterThan(0)
  expect(a.mud).toBeLessThan(0)
  for (const t of ['auto', 'tape', 'keep'] as const)
    for (const s of [0.5, 0.8, 1, 1.3]) {
      const q = turn(s, t)
      expect(q.stretch / q.rate).toBeCloseTo(1 / s, 5)
    }
  expect(turn(1, 'auto').stretch).toBeCloseTo(1)
})
