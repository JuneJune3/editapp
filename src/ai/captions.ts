import type { Comp, Layer, Lit } from '../core/types'
import { mkLayer, pr } from '../core/factory'
import { stylize, type TextPreset } from '../core/textPresets'
import type { Seg, Word } from './words'

/** One caption on screen. Times are seconds into the source clip. */
export interface Cap { t0: number; t1: number; text: string; /** when each word is said */ words?: [number, number][] }

const spread = (s: Seg): Word[] => { const ws = s.text.split(/\s+/).filter(Boolean), d = (s.end - s.start) / Math.max(1, ws.length); return ws.map((w, i) => ({ start: s.start + i * d, end: s.start + (i + 1) * d, word: w })) }

/**
 * Split speech into short captions the way phone editors do: a few words at a time, breaking
 * at punctuation and pauses. Uses each word's own timing when the AI gave it, or spreads the
 * words evenly over the phrase when it didn't.
 */
export function chunkCaptions(segs: Seg[], maxWords = 3): Cap[] {
  const out: Cap[] = []
  for (const s of segs) {
    const words = (s.words?.length ? s.words : spread(s)).filter(w => w.word)
    let cur: Word[] = []
    const flush = () => { if (cur.length) { const text = cur.map(w => w.word).join(' ').replace(/\s+([,.!?;:])/g, '$1'), n = text.split(/\s+/).filter(Boolean).length; out.push({ t0: cur[0].start, t1: cur[cur.length - 1].end, text, ...(n === cur.length ? { words: cur.map(w => [w.start, w.end] as [number, number]) } : {}) }) } cur = [] }
    for (const w of words) {
      if (cur.length && (cur.length >= maxWords || w.start - cur[cur.length - 1].end > 0.6)) flush()
      cur.push(w)
      if (/[.!?,;:]$/.test(w.word)) flush()
    }
    flush()
  }
  out.sort((a, b) => a.t0 - b.t0)
  // never two at once: each stays until the next one starts, and lasts at least a moment
  for (let i = 0; i < out.length; i++) {
    const n = out[i + 1], c = out[i]
    c.t1 = Math.max(c.t1, c.t0 + 0.3)
    // close gaps under 0.8 s so words don't blink off between captions, and never overlap the next one
    if (n) c.t1 = n.t0 - c.t1 < 0.8 ? n.t0 : Math.min(c.t1, n.t0)
  }
  return out.filter(c => c.text.trim() && c.t1 - c.t0 > 0.05)
}

export interface CapOpts { pos: 'bottom' | 'middle' | 'top'; size: number; lit?: Lit | null }
/** Light the words of a caption up as they're said. `at` turns a time in the sound into a time on the timeline. */
export function lightUp(l: Layer, cap: Cap, lit: Lit | null | undefined, at: (t: number) => number) {
  if (!lit) return
  const n = l.text!.text.split(/\s+/).filter(Boolean).length, w = cap.words?.length === n ? cap.words : Array.from({ length: n }, (_, i) => [cap.t0 + (cap.t1 - cap.t0) * i / n, cap.t0 + (cap.t1 - cap.t0) * (i + 1) / n] as [number, number])
  l.text!.words = w.map(([a, b]) => [Math.round((at(a) - l.start) * 1000) / 1000, Math.round((at(b) - l.start) * 1000) / 1000]); l.text!.lit = lit; l.text!.animIn = 'None'
}

/** Caption layers over a clip. Source times become comp times through the clip's start and speed. */
export function buildCaptions(c: Comp, src: Layer, caps: Cap[], look: TextPreset, o: CapOpts): Layer[] {
  const sv = src.p.speed, sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
  const y = { bottom: 0.78, middle: 0.5, top: 0.2 }[o.pos] * c.h
  const out: Layer[] = []
  for (const cap of caps) {
    let t0 = src.start + cap.t0 / sp, t1 = src.start + cap.t1 / sp
    if (t1 <= src.in || t0 >= src.out) continue
    t0 = Math.max(t0, src.in); t1 = Math.min(t1, src.out)
    if (t1 - t0 < 0.05) continue
    const l = mkLayer('text', c, { name: `Caption: ${cap.text.slice(0, 24)}`, in: t0, start: t0, out: t1 })
    l.text!.text = cap.text
    stylize(l, look)
    l.text!.animInDur = Math.min(look.animInDur, Math.max(0.08, (t1 - t0) * 0.45))
    l.text!.animOut = 'None'
    l.p.pos = pr([c.w / 2, Math.round(y), 0])
    l.p.size = pr(o.size)
    lightUp(l, cap, o.lit, t => src.start + t / sp)
    out.push(l)
  }
  return out
}
