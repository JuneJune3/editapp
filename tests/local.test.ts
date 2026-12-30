// The offline AI's rules, and the parts around the speech model.
import { expect, it } from 'vitest'
import { moments, openers, pickClips, sentences, understand } from '../src/ai/local/think'
import { path, picture, silent, stuck, tight, whole } from '../src/ai/local/hear'
import type { Seg } from '../src/ai/words'
const say = (t: string, n = 0) => understand(t, n).steps.map(s => [s.do, s.at, s.amount || s.seconds, s.words].filter(Boolean).join(' '))
const talk = (t: string, at = 0, each = 0.33): Seg => {
  const w = t.split(' ').map((word, i) => ({ word, start: at + i * each, end: at + (i + 1) * each - 0.04 }))
  return { start: at, end: w.at(-1)!.end, text: t, words: w }
}
it('understands simple requests', () => {
  expect(say('zoom on every beat')).toEqual(['zoom beats 2'])
  expect(say('shake it hard when the beat drops')).toEqual(['shake drop 3'])
  expect(say('make it black and white')).toEqual(['look 100 black and white'])
  expect(say('Zoom and shake on the beat')).toEqual(['zoom beats 2', 'shake beats 2'])
  expect(say('put "Wait for it" at the start for 2 seconds')).toEqual(['text start 2 Wait for it'])
  expect(say('add text that says hello world at 3 seconds')).toEqual(['text 3 3 hello world'])
  expect(say('fade in and out, and turn the music down')).toEqual(['fade_in 1', 'fade_out 1', 'volume music 50'])
  expect(say('slow it down to 40%')).toEqual(['speed selected 40'])
  expect(say('2x speed everything')).toEqual(['speed all 200'])
  expect(say('make all clips 2x slower')).toEqual(['speed all 50'])
  expect(say('mute the music and add captions')).toEqual(['mute music', 'captions'])
  expect(say('spin transitions between my clips')).toEqual(['transition spin'])
  expect(say('remove the silence')).toEqual(['pauses'])
  expect(say('flash at 0:12')).toEqual(['flash 12 2'])
  expect(say('split here')).toEqual(['cut now'])
  expect(say('give it a warm look, then glow softly at the end')).toEqual(['look 100 warm', 'glow end 1'])
  expect(say('play it backwards')).toEqual(['reverse selected'])
  expect(understand('order me a taxi', 0).steps[0].do).toBe('cannot')
})
it('picks clips that start strong, end clean and don’t overlap', () => {
  const l = [
    'So yeah that was the thing we did.',
    'And then he went over there again.',
    'Did you know most people never finish their first video?',
    'I was terrified the first time, it was the worst day of my life.',
    'But then I won and it was amazing!',
    'Anyway we should probably order some lunch.',
    'The food here is fine I guess.',
    'How do you stay awake on a flight?',
    'You never close your eyes, that is the secret.',
    'It works every single time I travel.',
  ]
  let t = 0
  const segs = l.map(x => {
    const s = talk(x, t)
    t = s.end + 0.5
    return s
  })
  const c = pickClips(segs, { count: 2, minSec: 6, maxSec: 15, want: '' }, t)
  expect(c.length).toBe(2)
  expect(c.map(x => x.title).join()).toMatch(/Did you know|How do you stay/)
  expect(Math.min(c[0].end, c[1].end) - Math.max(c[0].start, c[1].start)).toBeLessThan(1)
  for (const x of c) {
    expect(x.end - x.start).toBeGreaterThan(5)
    expect(x.score).toBeGreaterThan(20)
    expect(x.caption).toMatch(/#/)
  }
  expect(pickClips(segs, { count: 1, minSec: 6, maxSec: 15, want: 'flight travel' }, t)[0].title).toMatch(/stay awake/)
  expect(
    sentences([
      { start: 0, end: 2, text: 'this is' },
      { start: 2, end: 3, text: 'one line.' },
    ]),
  ).toHaveLength(1)
})
it('writes opening lines and puts emojis where they fit', () => {
  const h = openers('My cat meets a cucumber')
  expect(h).toHaveLength(6)
  expect(h[0]).toBe('My cat meets a cucumber')
  expect(openers('Today is a good day. Why do cats hate water? I never knew this.')[0]).toBe('Why do cats hate water?')
  const m = moments('', 5, [talk('I love my dog so much', 0), talk('and we won a trophy', 6)])
  expect(m.map(x => x.emoji)).toEqual(['❤️', '🏆'])
  expect(m.filter(x => x.zoom)).toHaveLength(1)
  expect(moments('[2.0] the money is on fire', 4).length).toBe(1)
})
it('finds where each word is', () => {
  const rows = 3,
    cols = 9,
    c = new Float32Array(27).fill(1)
  for (let i = 0; i < 3; i++) for (let j = i * 3; j < i * 3 + 3; j++) c[i * cols + j] = -1
  expect(path(c, rows, cols)).toEqual([0, 3, 6])
  const T = ['He', 'llo', ',', ' wor', 'ld', '!'].map(s => new TextEncoder().encode(s))
  expect(whole([0, 1, 2, 3, 4, 5], T, true)).toEqual([
    { text: 'Hello,', n: 3 },
    { text: ' world!', n: 3 },
  ])
  const j = new TextEncoder().encode('日')
  expect(whole([0, 1], [j.slice(0, 1), j.slice(1)], false)).toEqual([{ text: '日', n: 2 }])
  expect(stuck([1, 2, 3, 4, 5, 4, 5, 4, 5])).toBe(-1)
  expect(stuck([9, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4])).toBe(5)
  const x = new Float32Array(32000)
  for (let i = 8000; i < 16000; i++) x[i] = Math.sin(i * 0.2) * 0.3
  const t = tight(x)(0, 2)
  expect(t.start).toBeCloseTo(0.47, 1)
  expect(t.end).toBeCloseTo(1.04, 1)
  expect(silent(x)).toBe(false)
  expect(silent(new Float32Array(16000))).toBe(true)
  const bank = new Float32Array(80 * 201)
  for (let b = 0; b < 80; b++) bank[b * 201 + b * 2 + 1] = 1
  const p = picture(
    Float32Array.from({ length: 16000 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 16000)),
    bank,
  )
  let top = 0
  for (let b = 1; b < 80; b++) if (p[b * 3000 + 50] > p[top * 3000 + 50]) top = b
  expect(top).toBe(12)
})
