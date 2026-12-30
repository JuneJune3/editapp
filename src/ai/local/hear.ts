import type { Seg, Word } from '../words'

/**
 * Turns sound into words on this device, with the Whisper speech model (see scripts/speech).
 * Everything around the model is here: the picture of the sound it looks at, choosing words, and when each one was said.
 */
export const SR = 16000,
  WIN = 30
const HOP = 160,
  N = 400,
  FRAMES = 3000,
  SOT = 50258,
  EOT = 50257,
  SAY = 50359,
  NOTIME = 50363,
  T0 = 50364,
  QUIET = 50362,
  MAX = 200
export interface Info {
  layers: number
  state: number
  langs: Record<string, number>
  quiet: number[]
}
export interface Brain {
  info: Info
  mel: Float32Array
  words: Uint8Array[]
  /** the sound's picture in, what the model made of it out */
  listen(mel: Float32Array): Promise<unknown>
  /** the next word pieces in; how likely each one after them is, and where in the sound it looked */
  next(h: unknown, tokens: number[], at: number): Promise<{ odds: Float32Array; heard: Float32Array }>
  done(h: unknown): void
}

let win: Float32Array, cos: Float32Array, sin: Float32Array
function tables() {
  if (win) return
  win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  cos = new Float32Array(201 * 201)
  sin = new Float32Array(201 * 201)
  for (let k = 0; k < 201; k++)
    for (let n = 0; n <= 200; n++) {
      const a = (2 * Math.PI * ((k * n) % N)) / N
      cos[k * 201 + n] = Math.cos(a)
      sin[k * 201 + n] = Math.sin(a)
    }
}
/** 30 seconds of sound as the picture the model was taught with: 80 bands, 100 columns a second. */
export function picture(x: Float32Array, bank: Float32Array): Float32Array {
  tables()
  const out = new Float32Array(80 * FRAMES).fill(-10),
    e = new Float32Array(201),
    o = new Float32Array(201),
    p = new Float32Array(201),
    len = x.length,
    at = (i: number) => (i < 0 ? (x[-i] ?? 0) : i < len ? x[i] : 0)
  const from = new Int16Array(80),
    to = new Int16Array(80)
  for (let b = 0; b < 80; b++) {
    let i = 0
    while (i < 201 && !bank[b * 201 + i]) i++
    from[b] = i
    while (i < 201 && bank[b * 201 + i]) i++
    to[b] = i
  }
  let top = -10
  const cols = Math.min(FRAMES, Math.ceil(len / HOP) + 1)
  for (let f = 0; f < cols; f++) {
    const s = f * HOP - N / 2
    e[0] = 0
    o[0] = 0
    e[200] = at(s + 200) * win[200]
    o[200] = 0
    for (let n = 1; n < 200; n++) {
      const a = at(s + n) * win[n],
        b = at(s + N - n) * win[N - n]
      e[n] = a + b
      o[n] = a - b
    }
    for (let k = 0; k < 201; k++) {
      let r = 0,
        m = 0
      const q = k * 201
      for (let n = 0; n <= 200; n++) {
        r += e[n] * cos[q + n]
        m += o[n] * sin[q + n]
      }
      p[k] = r * r + m * m
    }
    for (let b = 0; b < 80; b++) {
      let v = 0
      for (let i = from[b]; i < to[b]; i++) v += p[i] * bank[b * 201 + i]
      v = Math.log10(Math.max(v, 1e-10))
      out[b * FRAMES + f] = v
      if (v > top) top = v
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], top - 8) + 4) / 4
  return out
}
const softmax = (l: Float32Array, from: number, to: number) => {
  let m = -Infinity
  for (let i = from; i < to; i++) if (l[i] > m) m = l[i]
  let s = 0
  for (let i = from; i < to; i++) s += Math.exp(l[i] - m)
  return { m, s: Math.log(s) + m }
}
/** Loud enough for someone to be talking. */
export function silent(x: Float32Array): boolean {
  const w = SR / 10
  let n = 0
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let k = i; k < i + w; k += 2) s += x[k] * x[k]
    if (s / (w / 2) > 1e-5) n++
  }
  return n < 3
}

/** Pieces that add up to whole words. Languages without spaces go by the letter. */
export function whole(tokens: number[], words: Uint8Array[], spaced: boolean): { text: string; n: number }[] {
  const out: { text: string; n: number }[] = [],
    dec = new TextDecoder()
  let buf: number[] = [],
    n = 0
  for (const t of tokens) {
    buf.push(...words[t])
    n++
    const s = dec.decode(Uint8Array.from(buf))
    if (s.endsWith('\ufffd')) continue
    const last = out.at(-1)
    if (last && ((/^[^\s\p{L}\p{N}]+$/u.test(s) && !/^[¿¡"“‘([{]/.test(s)) || (spaced && !/^\s/.test(s)))) {
      last.text += s
      last.n += n
    } else out.push({ text: s, n })
    buf = []
    n = 0
  }
  if (n && out.length) out.at(-1)!.n += n
  return out
}
/** The steadiest path through the sound that passes every piece in order. Gives the column where each piece begins. */
export function path(cost: Float32Array, rows: number, cols: number): number[] {
  const d = new Float32Array((rows + 1) * (cols + 1)).fill(Infinity),
    way = new Uint8Array((rows + 1) * (cols + 1)),
    W = cols + 1
  d[0] = 0
  for (let j = 1; j <= cols; j++)
    for (let i = 1; i <= rows; i++) {
      const a = d[(i - 1) * W + j - 1],
        b = d[(i - 1) * W + j],
        c = d[i * W + j - 1],
        q = i * W + j
      if (a < b && a < c) {
        d[q] = a
        way[q] = 0
      } else if (b < a && b < c) {
        d[q] = b
        way[q] = 1
      } else {
        d[q] = c
        way[q] = 2
      }
      d[q] += cost[(i - 1) * cols + j - 1]
    }
  const start = new Array<number>(rows).fill(0)
  let i = rows,
    j = cols
  while (i > 0 && j > 0) {
    start[i - 1] = j - 1
    const w = way[i * W + j]
    if (w === 0) {
      i--
      j--
    } else if (w === 1) i--
    else j--
  }
  return start
}
/** The same few words over and over: the model got stuck. Where the repeating begins, or -1. */
export function stuck(t: number[]): number {
  for (let k = 1; k <= 40; k++) {
    const need = k < 4 ? 5 : 3
    if (t.length < k * need) continue
    let r = 1
    while (t.length >= k * (r + 1) && t.slice(-k).every((v, i) => v === t[t.length - k * (r + 1) + i])) r++
    if (r >= need) return t.length - k * (r - 1)
  }
  return -1
}

const NOSPACE = new Set(['zh', 'ja', 'th', 'lo', 'my', 'yue'])
/** What it says when there's really only music or noise; it learned these from video captions. */
const MADE_UP =
  /^\W*(thanks? (you )?(so much )?for watching.*|please subscribe.*|subscribe.*channel.*|thank you\.?|you|bye\.?|\.+|subtitles by.*|.*amara\.org.*|music|♪+)\W*$/i

/** Listens to one stretch of up to 30 seconds. `next` is where the following one should begin. */
export async function hear(
  b: Brain,
  x: Float32Array,
  lang: string | null,
  last: boolean,
): Promise<{ segs: Seg[]; next: number; lang: string | null }> {
  const secs = x.length / SR
  if (silent(x)) return { segs: [], next: secs, lang }
  const h = await b.listen(picture(x, b.mel)),
    out: number[] = [],
    heard: Float32Array[] = []
  try {
    let odds: Float32Array,
      sum = 0,
      none = 0,
      got = lang
    if (!got) {
      odds = (await b.next(h, [SOT], 0)).odds
      let best = -Infinity
      for (const [k, t] of Object.entries(b.info.langs))
        if (odds[t] > best) {
          best = odds[t]
          got = k
        }
      const all = softmax(odds, 0, odds.length)
      none = Math.exp(odds[QUIET] - all.s)
    }
    let r = await b.next(h, [SOT, b.info.langs[got!] ?? b.info.langs.en, SAY], 0),
      at = 3
    const block = new Set([...b.info.quiet, SOT, SAY, 50358, 50360, 50361, QUIET, NOTIME, ...Object.values(b.info.langs)])
    while (out.length < MAX) {
      odds = r.odds
      for (const t of block) odds[t] = -Infinity
      const a = out.at(-1) ?? -1,
        c = out.at(-2) ?? -1,
        isT = (t: number) => t >= T0
      if (!out.length) {
        odds.fill(-Infinity, 0, T0)
        odds.fill(-Infinity, T0 + 51)
      } else {
        if (isT(a)) {
          if (isT(c) || out.length === 1) odds.fill(-Infinity, T0)
          else odds.fill(-Infinity, 0, EOT)
        }
        let max = -1
        for (const t of out) if (isT(t)) max = t
        if (max >= 0) odds.fill(-Infinity, T0, isT(a) && !isT(c) && out.length > 1 ? max : max + 1)
        odds.fill(-Infinity, T0 + Math.min(1500, Math.ceil(secs * 50)) + 1)
        // a time it's surer of than any single word
        const w = softmax(odds, 0, T0),
          t = softmax(odds, T0, odds.length)
        if (t.s > w.m) odds.fill(-Infinity, 0, T0)
      }
      let best = 0
      for (let i = 1; i < odds.length; i++) if (odds[i] > odds[best]) best = i
      sum += odds[best] - softmax(odds, 0, odds.length).s
      if (best === EOT) break
      out.push(best)
      heard.push(r.heard)
      const words = out.filter(t => t < EOT),
        loop = stuck(words)
      if (loop >= 0) {
        let n = 0,
          cut = out.length
        for (let i = 0; i < out.length; i++)
          if (out[i] < EOT && n++ === loop) {
            cut = i
            break
          }
        out.length = cut
        heard.length = cut
        break
      }
      r = await b.next(h, [best], at++)
    }
    const sure = sum / (out.length + 1)
    if (sure < -1.35 || (none > 0.6 && sure < -0.8)) return { segs: [], next: secs, lang }
    return { ...lines(b, out, heard, x, got!, last), lang: got }
  } finally {
    b.done(h)
  }
}
/** Moves the ends of a word in to where its sound is, so quiet around it doesn't count. */
export function tight(x: Float32Array) {
  const w = SR / 100,
    n = Math.floor(x.length / w),
    db = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let k = i * w; k < (i + 1) * w; k += 2) s += x[k] * x[k]
    db[i] = 10 * Math.log10(s / (w / 2) + 1e-9)
  }
  const o = Float32Array.from(db).sort(),
    lo = o[Math.floor(n * 0.1)] ?? -90,
    hi = o[Math.floor(n * 0.92)] ?? -20,
    line = hi - lo < 9 ? -200 : Math.min(hi - 20, Math.max(lo + 5, hi - 34))
  return (a: number, b: number) => {
    let i = Math.round(a * 100),
      j = Math.min(n, Math.round(b * 100))
    const i0 = i,
      j0 = j
    while (i < j && db[i] <= line) i++
    if (i >= j) return { start: a, end: Math.min(b, a + 0.3) }
    while (j > i + 4 && db[j - 1] <= line) j--
    return { start: i === i0 ? a : Math.max(a, i / 100 - 0.03), end: j === j0 ? b : Math.min(b, j / 100 + 0.04) }
  }
}
function lines(
  b: Brain,
  out: number[],
  heard: Float32Array[],
  x: Float32Array,
  lang: string,
  last: boolean,
): { segs: Seg[]; next: number } {
  const secs = x.length / SR,
    snug = tight(x)
  // text between two times is one line
  const parts: { from: number; to: number; ids: number[] }[] = []
  let from = 0,
    ids: number[] = [],
    closed = 0
  out.forEach((t, i) => {
    if (t < EOT) return void ids.push(i)
    const at = (t - T0) * 0.02
    if (ids.length) {
      parts.push({ from, to: at, ids })
      ids = []
      closed = at
    }
    from = at
  })
  const open = ids.length > 0
  if (open) parts.push({ from, to: secs, ids })
  // the end was cut off in the middle of a sentence: the next stretch starts at the last finished one
  if (open && !last && closed > 6) parts.pop()
  const next = open
    ? !last && closed > 6
      ? closed
      : secs
    : !last && closed > 6 && secs - closed > 0.2 && secs - closed < 12
      ? closed
      : secs
  const all = parts.flatMap(p => p.ids),
    cols = Math.min(1500, Math.max(all.length + 1, Math.ceil(secs * 50))),
    rows = all.length
  if (!rows) return { segs: [], next }
  const cost = new Float32Array(rows * cols)
  for (let i = 0; i < rows; i++) {
    const a = heard[all[i]],
      q = i * cols
    for (let j = 0; j < cols; j++) {
      const v = [a[Math.max(0, j - 2)], a[Math.max(0, j - 1)], a[j], a[Math.min(cols - 1, j + 1)], a[Math.min(cols - 1, j + 2)]].sort(
        (m, n) => m - n,
      )
      cost[q + j] = v[2]
    }
  }
  for (let j = 0; j < cols; j++) {
    let m = 0,
      s = 0
    for (let i = 0; i < rows; i++) m += cost[i * cols + j]
    m /= rows
    for (let i = 0; i < rows; i++) s += (cost[i * cols + j] - m) ** 2
    s = Math.sqrt(s / rows) || 1
    for (let i = 0; i < rows; i++) cost[i * cols + j] = -(cost[i * cols + j] - m) / s
  }
  const start = path(cost, rows, cols),
    segs: Seg[] = []
  let r = 0
  for (const p of parts) {
    const ws = whole(
        p.ids.map(i => out[i]),
        b.words,
        !NOSPACE.has(lang),
      ),
      words: Word[] = []
    let k = r
    r += p.ids.length
    for (const w of ws) {
      const s = start[k] * 0.02,
        e = k + w.n < rows ? start[k + w.n] * 0.02 : Math.min(secs, Math.max(p.to, s + 0.1))
      k += w.n
      const t = w.text.trim()
      if (t) words.push({ ...snug(Math.max(0, s), Math.max(s + 0.04, e)), word: t })
    }
    const text = ws
      .map(w => w.text)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (
      !words.length ||
      (MADE_UP.test(text) && words.length < 8 && (words.at(-1)!.end - words[0].start < 0.6 || !/thank you|you|bye/i.test(text)))
    )
      continue
    for (let i = 1; i < words.length; i++) if (words[i].start < words[i - 1].start) words[i].start = words[i - 1].start
    segs.push({ start: Math.max(0, words[0].start), end: Math.max(words[0].start + 0.1, words.at(-1)!.end), text, words })
  }
  return { segs, next }
}
