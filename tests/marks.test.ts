// Letters with a color of their own keep it while the words around them change.
import { describe, expect, it } from 'vitest'
import { capsSame, colorAt, moveMarks, paintLetters, pieces, wordSpans, type Mark } from '../src/core/textmarks'

const R = [1, 0, 0],
  G = [0, 1, 0],
  B = [0, 0, 1]
/** The text with each letter's color, to compare by eye: r, g, b or a dot. */
const show = (m: Mark[], n: number) =>
  pieces(m, 0, n)
    .map(p => (!p.c ? '.' : p.c === R || p.c[0] ? 'r' : p.c[1] ? 'g' : 'b').repeat(p.b - p.a))
    .join('')
const word = (s: string, w: string, c = R) => {
  const a = s.indexOf(w)
  return paintLetters([], a, a + w.length, c, s.length)
}
describe('coloring some of the words', () => {
  it('paints over, joins up and rubs out', () => {
    let m = paintLetters([], 2, 6, R, 10)
    expect(show(m, 10)).toBe('..rrrr....')
    m = paintLetters(m, 4, 8, G, 10)
    expect(show(m, 10)).toBe('..rrgggg..')
    m = paintLetters(m, 0, 2, R, 10)
    expect(m).toHaveLength(2)
    expect(show(m, 10)).toBe('rrrrgggg..')
    m = paintLetters(m, 3, 5, null, 10)
    expect(show(m, 10)).toBe('rrr..ggg..')
    expect(paintLetters(m, 0, 99, null, 10)).toEqual([])
    expect(show(paintLetters(m, 8, 99, B, 10), 10)).toBe('rrr..gggbb')
  })
  it('follows the words as they are edited', () => {
    const s = 'make it pop now',
      m = word(s, 'pop'),
      go = (now: string) =>
        show(moveMarks(m, s, now), now.length)
          .replace(/\./g, ' ')
          .split('')
          .map((c, i) => (c === 'r' ? now[i] : ' '))
          .join('')
          .trim()
    expect(go('please make it pop now')).toBe('pop')
    expect(go('make it pop right now')).toBe('pop')
    expect(go('make it pop')).toBe('pop')
    expect(go('make it poop now')).toBe('poop')
    expect(go('make it pops now')).toBe('pops')
    expect(go('make it po now')).toBe('po')
    expect(go('now make it all pop please')).toBe('pop')
    expect(go('totally new words with pop in them')).toBe('pop')
    expect(go('a popular one')).toBe('')
    expect(go('make it now')).toBe('')
    expect(go('')).toBe('')
    expect(go('make pop now')).toBe('pop')
    expect(go('make it\npop now')).toBe('pop')
  })
  it('never loses the color of letters nobody touched, or leaves the text', () => {
    let k = 5
    const rnd = (n: number) => (k = (k * 16807) % 2147483647) % n
    for (let r = 0; r < 3000; r++) {
      const s = 'abcd efghi\njklmnopqrs'.slice(0, 4 + rnd(16)),
        n = s.length,
        a = rnd(n),
        m = paintLetters(paintLetters([], a, a + 1 + rnd(6), R, n), rnd(n), rnd(n) + 1, G, n)
      const x = rnd(n + 1),
        y = Math.min(n, x + rnd(4)),
        add = 'xyz'.slice(0, rnd(4)),
        now = s.slice(0, x) + add + s.slice(y),
        q = moveMarks(m, s, now),
        was = show(m, n),
        is = show(q, now.length)
      expect(is).toHaveLength(now.length)
      expect(q.every((p, i) => p.a < p.b && p.a >= 0 && p.b <= now.length && (!i || p.a >= q[i - 1].b))).toBe(true)
      expect(is.slice(0, x)).toBe(was.slice(0, x))
      expect(is.slice(x + add.length)).toBe(was.slice(y))
    }
  })
  it('knows what color a stretch is', () => {
    const m = paintLetters([], 2, 6, R, 10)
    expect(colorAt(m, 2, 6)).toEqual(R)
    expect(colorAt(m, 6, 9)).toBeNull()
    expect(colorAt(m, 0, 4)).toBeUndefined()
    expect(colorAt(undefined, 0, 4)).toBeNull()
  })
  it('finds words and keeps capitals the same length', () => {
    expect(wordSpans(' hi  there\nyou')).toEqual([
      { a: 1, b: 3, s: 'hi' },
      { a: 5, b: 10, s: 'there' },
      { a: 11, b: 14, s: 'you' },
    ])
    expect(capsSame('straße é')).toBe('STRAßE É')
    expect(capsSame('😀 ok')).toHaveLength(5)
  })
})
