import { mkKey, uid } from '../core/anim'
import { mkLayer, pr } from '../core/factory'
import type { TextPreset } from '../core/textPresets'
import type { Comp, Layer } from '../core/types'
import { dressCaption, type Cap, type CapStyle, type Own } from './captions'
import type { Seg, Word } from './words'

/** The words of a script, line by line. Notes in square brackets aren't said. */
const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map(l =>
      l
        .replace(/\[[^\]]*\]/g, ' ')
        .split(/\s+/)
        .filter(Boolean),
    )
    .filter(l => l.length)
export const wordCount = (text: string) => lines(text).reduce((n, l) => n + l.length, 0)
/** How long someone takes to say a script, in seconds: about two and a half words each second. */
export const readTime = (text: string) => Math.max(1, Math.round(wordCount(text) * 4) / 10)

/** A script shared out over `dur` seconds: long words get more time, and there's a breath after a sentence. */
export function spreadScript(text: string, dur: number): Seg[] {
  const all = lines(text),
    heft = (w: string) => 2 + Math.min(12, w.length) * 0.6 + (/[.!?…]["'”’)]*$/.test(w) ? 3 : /[,;:]$/.test(w) ? 1.5 : 0),
    sum = all.flat().reduce((n, w) => n + heft(w), 0)
  let t = 0
  return all.map(l => {
    const words: Word[] = l.map(word => {
      const start = t
      t += (heft(word) / sum) * dur
      return { start, end: t, word }
    })
    return { start: words[0].start, end: t, text: l.join(' '), words }
  })
}

/** One caption for each line as it was written. A line that's too long to read at once is cut after a sentence, or after `most` words. */
export function lineCaptions(segs: Seg[], most = 10): Cap[] {
  const out: Cap[] = []
  for (const s of segs) {
    const ws = s.words ?? []
    for (let i = 0; i < ws.length;) {
      let e = Math.min(ws.length, i + most)
      if (ws.length - i > most) {
        for (let k = e; k > i + 2; k--)
          if (/[.!?…]["'”’)]*$/.test(ws[k - 1].word)) {
            e = k
            break
          }
        // no single word left over at the end
        if (ws.length - e === 1 && e === i + most) e--
      }
      const w = ws.slice(i, e)
      out.push({ t0: w[0].start, t1: w.at(-1)!.end, text: w.map(x => x.word).join(' '), words: w.map(x => [x.start, x.end]) })
      i = e
    }
  }
  out.forEach((c, i) => {
    const n = out[i + 1]
    if (n) c.t1 = n.t0 - c.t1 < 0.8 ? n.t0 : Math.min(c.t1, n.t0)
  })
  return out
}

/** The whole script moving up the picture from `at`, gone after `dur` seconds. It's a few layers, so long ones stay sharp and light. */
export function scrollScript(
  c: Comp,
  text: string,
  at: number,
  dur: number,
  look: TextPreset,
  s: CapStyle,
  wide: (l: Layer) => number,
  own?: Own,
): Layer[] {
  const plain: CapStyle = { ...s, anim: 'None', lit: 'off', key: false, pos: 'middle' },
    make = (t: string) => {
      const l = mkLayer('text', c, { name: `Script: ${t.replace(/\s+/g, ' ').slice(0, 24)}`, in: at, start: at, out: at + dur })
      l.text!.text = t
      dressCaption(l, c, look, plain, own)
      delete l.cap
      delete l.text!.words
      delete l.text!.lit
      l.text!.align = 'center'
      return l
    }
  const test = make('x'),
    room = c.w * 0.86,
    rows: string[] = []
  lines(text).forEach((l, i) => {
    if (i) rows.push('')
    let row = ''
    for (const w of l) {
      test.text!.text = row ? row + ' ' + w : w
      if (row && wide(test) > room) {
        rows.push(row)
        row = w
      } else row = test.text!.text
    }
    rows.push(row)
  })
  // the longest word decides whether it all has to be smaller
  const most = Math.max(...rows.map(r => ((test.text!.text = r || 'x'), wide(test)))),
    size = Math.max(8, Math.floor((test.p.size.v as number) * Math.min(1, room / most))),
    lead = (size * ((test.p.lead?.v as number) || 110)) / 100,
    speed = (c.h + rows.length * lead) / dur,
    out: Layer[] = []
  for (let i = 0; i < rows.length; i += 6) {
    const part = rows.slice(i, i + 6)
    if (!part.some(Boolean)) continue
    const high = part.length * lead,
      l = make(part.map(r => r || ' ').join('\n')),
      t0 = (i * lead) / speed,
      long = (c.h + high) / speed
    l.id = uid('l')
    l.p.size = pr(size)
    l.in = l.start = at + t0
    l.out = Math.min(at + dur, l.in + long)
    l.p.pos = { v: [c.w / 2, c.h + high / 2, 0], k: [mkKey(0, [c.w / 2, c.h + high / 2, 0]), mkKey(long, [c.w / 2, -high / 2, 0])] }
    out.push(l)
  }
  return out
}
