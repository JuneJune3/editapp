import { expect, it } from 'vitest'
import { mkProject } from '../src/core/factory'
import { TEXT_PRESETS } from '../src/core/textPresets'
import { CAP_STYLE, chunkCaptions } from '../src/ai/captions'
import { lineCaptions, readTime, scrollScript, spreadScript, wordCount } from '../src/ai/script'

const T = 'Hey, welcome back.\n\n[wave]\nToday I am showing you three things you did not know'
it('counts what is said, not the notes', () => {
  expect(wordCount(T)).toBe(14)
  expect(readTime(T)).toBeCloseTo(5.6)
  expect(readTime('')).toBe(1)
})
it('shares the time out, with nothing left over', () => {
  const s = spreadScript(T, 10)
  expect(s.length).toBe(2)
  const w = s.flatMap(x => x.words!)
  expect(w[0].start).toBe(0)
  expect(w.at(-1)!.end).toBeCloseTo(10)
  w.slice(1).forEach((x, i) => expect(x.start).toBeCloseTo(w[i].end))
  expect(w[2].end - w[2].start).toBeGreaterThan(w[3].end - w[3].start) // a breath after "back."
})
it('one word at a time keeps every word', () => {
  const c = chunkCaptions(spreadScript(T, 6), 1)
  expect(c.map(x => x.text).join(' ')).toBe('Hey, welcome back. Today I am showing you three things you did not know')
})
it('lines stay as they were written, long ones are cut', () => {
  expect(lineCaptions(spreadScript('Hey, welcome back.\nLet’s go', 4)).map(x => x.text)).toEqual(['Hey, welcome back.', 'Let’s go'])
  const c = lineCaptions(spreadScript('one two three four five. six seven eight nine ten eleven twelve', 9))
  expect(c.map(x => x.text)).toEqual(['one two three four five.', 'six seven eight nine ten eleven twelve'])
  expect(lineCaptions(spreadScript('a b c d e f g h i j k', 9)).map(x => x.words!.length)).toEqual([9, 2])
})
it('a script rolls from under the picture to above it at one speed', () => {
  const p = mkProject('x', { w: 1080, h: 1920, dur: 30 }),
    c = Object.values(p.comps)[0],
    long = Array.from({ length: 40 }, (_, i) => `this is line number ${i} of it`).join('\n'),
    wide = (l: any) => l.text.text.length * 0.55 * l.p.size.v,
    ls = scrollScript(
      c,
      long,
      2,
      20,
      TEXT_PRESETS.find(x => x.id === 'caption')!,
      CAP_STYLE,
      wide,
    )
  expect(ls.length).toBeGreaterThan(5)
  expect(ls[0].in).toBe(2)
  expect(ls.at(-1)!.out).toBeCloseTo(22, 1)
  const v = ls.map(l => (l.p.pos.k![0].v as number[])[1] - (l.p.pos.k![1].v as number[])[1]).map((d, i) => d / ls[i].p.pos.k![1].t)
  v.forEach(x => expect(x).toBeCloseTo(v[0], 3))
  expect(ls.every(l => !l.cap && !l.text!.lit)).toBe(true)
  expect(
    ls
      .flatMap(l => l.text!.text.split(/\s+/))
      .filter(Boolean)
      .join(' '),
  ).toBe(long.split(/\s+/).join(' '))
})
