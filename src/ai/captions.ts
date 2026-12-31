import type { Comp, Layer, Lit } from '../core/types'
import { uid } from '../core/anim'
import { mkLayer, pr } from '../core/factory'
import { moveMarks, paintLetters, wordSpans } from '../core/textmarks'
import { stylize, type TextPreset } from '../core/textPresets'
import type { Seg, Word } from './words'

/** One caption on screen. Times are seconds into the source clip. */
export interface Cap {
  t0: number
  t1: number
  text: string
  /** when each word is said */ words?: [number, number][]
}

const spread = (s: Seg): Word[] => {
  const ws = s.text.split(/\s+/).filter(Boolean),
    d = (s.end - s.start) / Math.max(1, ws.length)
  return ws.map((w, i) => ({ start: s.start + i * d, end: s.start + (i + 1) * d, word: w }))
}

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
    const flush = () => {
      if (cur.length) {
        const text = cur
            .map(w => w.word)
            .join(' ')
            .replace(/\s+([,.!?;:])/g, '$1'),
          n = text.split(/\s+/).filter(Boolean).length
        out.push({
          t0: cur[0].start,
          t1: cur[cur.length - 1].end,
          text,
          ...(n === cur.length ? { words: cur.map(w => [w.start, w.end] as [number, number]) } : {}),
        })
      }
      cur = []
    }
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
    const n = out[i + 1],
      c = out[i]
    c.t1 = Math.max(c.t1, c.t0 + 0.3)
    // close gaps under 0.8 s so words don't blink off between captions, and never overlap the next one
    if (n) c.t1 = n.t0 - c.t1 < 0.8 ? n.t0 : Math.min(c.t1, n.t0)
  }
  return out.filter(c => c.text.trim() && c.t1 - c.t0 > 0.05)
}

/** How captions look, on top of a ready-made look. What's left out stays as the look has it. */
export interface CapStyle {
  look: string
  font?: string
  fill?: number[]
  caps?: boolean
  outline?: number
  edge?: number[]
  plate?: { c: number[]; o: number } | null
  fx?: 'none' | 'dglow' | 'shadow'
  /** how they appear: 'look' is the look's own way */
  anim: string
  /** what happens to each word as it's said */
  lit: Lit['mode'] | 'off'
  color: number[]
  /** the word that matters most in each caption gets the color too */
  key: boolean
  /** 100 is the usual size */
  size: number
  /** 'own' is where the text it's taken from stands */
  pos: 'bottom' | 'middle' | 'top' | 'own'
  words: number
}

/** What a text on the edit has besides its look, so captions can be exactly like it. */
export type Own = Pick<Layer, 'p' | 'effects' | 'threeD'>
export const CAP_STYLE: CapStyle = {
  look: 'caption',
  anim: 'look',
  lit: 'pop',
  color: [1, 0.85, 0.15],
  key: false,
  size: 100,
  pos: 'bottom',
  words: 3,
}

/** The look with the person's own changes in it. */
export function styled(p: TextPreset, s: CapStyle): TextPreset {
  const o: TextPreset = { ...p }
  if (s.font) {
    o.font = s.font
    if (s.font !== p.font) o.weight = 800
  }
  if (s.fill) {
    o.fill = s.fill
    delete o.fillB
    o.gloss = false
  }
  if (s.caps !== undefined) o.caps = s.caps
  if (s.outline !== undefined) {
    o.strokeW = s.outline
    o.stroke = s.edge ?? p.stroke ?? [0, 0, 0]
  } else if (s.edge) o.stroke = s.edge
  if (s.plate !== undefined) {
    if (s.plate) o.plate = s.plate
    else delete o.plate
  }
  if (s.fx) {
    if (s.fx === 'none') delete o.fx
    else o.fx = s.fx
    if (s.fx === 'dglow') o.glow = p.fx === 'dglow' && p.glow && !s.fill ? p.glow : o.plate ? o.plate.c : o.fill
  }
  if (s.anim !== 'look') {
    o.animIn = s.anim
    o.animInDur = 0.25
    if (o.animBy === 'line') o.animBy = 'word'
  }
  o.animOut = 'None'
  return o
}

const SMALL = new Set(
  'the a an and or but if so to of in on at by for from with as is are was were be been am i you he she it we they me my your his her its our their this that these those there here what when who how why not no yes do does did have has had can will just like than then them him us about into out up down all some'.split(
    ' ',
  ),
)
/** The word that carries a caption: the longest one that isn't a little joining word. */
export function keyWord(text: string): { a: number; b: number } | null {
  let best: { a: number; b: number } | null = null,
    most = 3
  for (const w of wordSpans(text)) {
    const t = w.s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''),
      n = /\d/.test(t) ? t.length + 4 : t.length
    if (n > most && !SMALL.has(t)) {
      most = n
      best = { a: w.a, b: w.b }
    }
  }
  return best
}
export const isCaption = (l: Layer) => l.type === 'text' && !!l.text && (!!l.cap || l.name.startsWith('Caption: '))

/** Dress one caption. Its words and when they're said stay. */
export function dressCaption(l: Layer, c: { w: number; h: number }, look: TextPreset, s: CapStyle, own?: Own) {
  const t = l.text!,
    long = l.out - l.in,
    p = styled(look, s),
    flat = l.threeD && !p.tilt && (l.p.rotX?.v as number) < 0
  if (flat) {
    l.threeD = false
    l.p.rotX = { v: 0 }
  } // it had a look that lies on the floor before
  stylize(l, p)
  l.cap = true
  t.animInDur = Math.min(p.animInDur, 0.3, Math.max(0.08, long * 0.45))
  t.animOut = 'None'
  const n = t.text.split(/\s+/).filter(Boolean).length
  if (t.words?.length !== n) {
    const a = l.in - l.start
    t.words = Array.from({ length: n }, (_, i) => [a + (long * i) / n, a + (long * (i + 1)) / n] as [number, number])
  }
  t.lit = s.lit === 'off' ? null : { mode: s.lit, color: [...s.color] }
  const k = s.key ? keyWord(t.text) : null
  if (k) t.marks = paintLetters([], k.a, k.b, s.color, t.text.length)
  else delete t.marks
  l.p.pos = pr([c.w / 2, Math.round({ bottom: 0.78, middle: 0.5, top: 0.2, own: 0.5 }[s.pos] * c.h), 0])
  l.p.scale = pr([100, 100, 100])
  l.p.size = pr(Math.round(((Math.min(c.w, c.h) / 11) * s.size) / 100))
  if (!own) return
  // where it ended up, if it moves
  const end = (k: string) => {
    const q = own.p[k]
    return q && (q.k?.length ? q.k[q.k.length - 1].v : q.v)
  }
  for (const k of ['track', 'lead', 'scale', 'rot', 'rotX', 'rotY', 'opacity', ...(s.pos === 'own' ? ['pos'] : [])]) {
    const v = end(k)
    if (v !== undefined) l.p[k] = { v: Array.isArray(v) ? [...v] : v }
  }
  l.p.size = pr(Math.round(((end('size') as number) * s.size) / 100))
  l.threeD = own.threeD
  const has = new Set(l.effects.map(e => e.type))
  for (const e of own.effects)
    if (!has.has(e.type) && !['dglow', 'shadow'].includes(e.type)) l.effects.push({ ...JSON.parse(JSON.stringify(e)), id: uid('e') })
}
/** Break a wide caption over two lines, and only then make it smaller. `wide` measures it. */
export function fitCaption(l: Layer, c: { w: number }, wide: (l: Layer) => number) {
  const t = l.text!,
    room = c.w * 0.9
  if (wide(l) <= room) return
  const w = wordSpans(t.text)
  if (w.length > 1 && !t.text.includes('\n')) {
    // where the two lines come out most alike
    const cut = w
      .slice(1)
      .map((x, i) => ({ i: x.a, d: Math.abs(w[i].b - (t.text.length - x.a)) }))
      .sort((a, b) => a.d - b.d)[0].i
    const now = t.text.slice(0, cut).trimEnd() + '\n' + t.text.slice(cut),
      was = t.text
    t.text = now
    if (t.marks) t.marks = moveMarks(t.marks, was, now)
  }
  const m = wide(l)
  if (m > room) l.p.size = pr(Math.max(8, Math.floor(((l.p.size.v as number) * room) / m)))
}
/** Make every other caption look like this one. What they say, and when, stays. */
export function likeThis(c: Comp, id: string): number {
  const from = c.layers.find(l => l.id === id)
  if (!from?.text) return 0
  const { text: _t, words: _w, marks: _m, ...look } = from.text
  let n = 0
  for (const l of c.layers)
    if (l.id !== id && isCaption(l) && !l.locked) {
      const long = l.out - l.in
      Object.assign(l.text!, JSON.parse(JSON.stringify(look)))
      for (const k of ['plate', 'lit', 'fillB'] as const) if (!(k in look)) delete l.text![k]
      l.text!.animInDur = Math.min(look.animInDur, Math.max(0.08, long * 0.45))
      l.text!.animOutDur = Math.min(look.animOutDur, Math.max(0.08, long * 0.3))
      for (const k of ['fill', 'stroke', 'strokeW', 'size', 'track', 'lead', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) {
        const q = from.p[k]
        if (q && !q.k?.length) l.p[k] = JSON.parse(JSON.stringify(q))
      }
      l.effects = JSON.parse(JSON.stringify(from.effects)).map((e: Layer['effects'][0]) => ({ ...e, id: uid('e') }))
      l.blend = from.blend
      l.motionBlur = from.motionBlur
      l.threeD = from.threeD
      n++
    }
  return n
}

/** Light the words of a caption up as they're said. `at` turns a time in the sound into a time on the timeline. */
export function lightUp(l: Layer, cap: Cap, lit: Lit | null | undefined, at: (t: number) => number) {
  if (!lit) return
  const n = l.text!.text.split(/\s+/).filter(Boolean).length,
    w =
      cap.words?.length === n
        ? cap.words
        : Array.from(
            { length: n },
            (_, i) => [cap.t0 + ((cap.t1 - cap.t0) * i) / n, cap.t0 + ((cap.t1 - cap.t0) * (i + 1)) / n] as [number, number],
          )
  l.text!.words = w.map(([a, b]) => [Math.round((at(a) - l.start) * 1000) / 1000, Math.round((at(b) - l.start) * 1000) / 1000])
  l.text!.lit = lit
  l.text!.animIn = 'None'
}

/** Caption layers over a clip. Source times become comp times through the clip's start and speed. */
export function buildCaptions(c: Comp, src: Layer, caps: Cap[], look: TextPreset, s: CapStyle, own?: Own): Layer[] {
  const sv = src.p.speed,
    sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
  const out: Layer[] = []
  for (const cap of caps) {
    let t0 = src.start + cap.t0 / sp,
      t1 = src.start + cap.t1 / sp
    if (t1 <= src.in || t0 >= src.out) continue
    t0 = Math.max(t0, src.in)
    t1 = Math.min(t1, src.out)
    if (t1 - t0 < 0.05) continue
    const l = mkLayer('text', c, { name: `Caption: ${cap.text.slice(0, 24)}`, in: t0, start: t0, out: t1 })
    l.text!.text = cap.text
    lightUp(l, cap, { mode: 'color', color: s.color }, t => src.start + t / sp) // when each word is said, kept even if nothing lights up, so it can be turned on later
    dressCaption(l, c, look, s, own)
    out.push(l)
  }
  return out
}
