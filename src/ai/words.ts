/** What was said, word by word. Only plain data in and out, so it can be tested on its own. */
export interface Word {
  start: number
  end: number
  word: string
}
/** A stretch of speech. Times are seconds into the file. Words carry their own times when the AI gives them. */
export interface Seg {
  start: number
  end: number
  text: string
  words?: Word[]
}

/** The parts of `range` nobody has listened to yet. Gaps under a second aren't worth asking about. */
export function holes(heard: [number, number][], [a, b]: [number, number]): [number, number][] {
  const out: [number, number][] = []
  let t = a
  for (const [p, q] of [...heard].sort((x, y) => x[0] - y[0])) {
    if (q <= t) continue
    if (p >= b) break
    if (p - t > 1) out.push([t, p])
    t = Math.max(t, q)
  }
  if (b - t > 1 || (!out.length && t === a && b > a)) out.push([t, b])
  return out
}
const spreadOut = (s: Seg): Word[] => {
  if (s.words?.length) return s.words
  const w = s.text.split(/\s+/).filter(Boolean),
    d = (s.end - s.start) / Math.max(1, w.length)
  return w.map((x, i) => ({ start: s.start + i * d, end: s.start + (i + 1) * d, word: x }))
}
/** Only what's said inside a stretch of time, also when a sentence starts before it or runs past it. */
export function cutOut(segs: Seg[], [a, b]: [number, number]): Seg[] {
  return segs.flatMap(s => {
    if (s.end <= a || s.start >= b) return []
    if (s.start >= a - 0.05 && s.end <= b + 0.05) return [s]
    const w = spreadOut(s).filter(x => (x.start + x.end) / 2 >= a && (x.start + x.end) / 2 < b)
    return w.length ? [{ start: w[0].start, end: w.at(-1)!.end, text: w.map(x => x.word).join(' '), words: w }] : []
  })
}
export const allWords = (segs: Seg[]): Word[] => segs.flatMap(spreadOut).filter(w => w.word.trim())

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}']+/gu, '')
const UM = new Set(['um', 'uh', 'umm', 'uhh', 'erm', 'er', 'hmm', 'mm', 'ah', 'eh', 'mhm'])
/** Words that are only there while someone thinks, and words said twice in a row by accident. */
export function fillers(w: Word[]): number[] {
  return w.flatMap((x, i) => {
    const a = plain(x.word),
      b = i + 1 < w.length ? plain(w[i + 1].word) : ''
    return UM.has(a) || (a.length > 1 && a === b && w[i + 1].start - x.end < 0.35 && !/[.!?,]$/.test(x.word)) ? [i] : []
  })
}
/** The time to take out so the marked words are gone. Neighbours go together, and the cut lands between words. */
export function cutsFor(w: Word[], gone: Set<number>): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < w.length; i++) {
    if (!gone.has(i)) continue
    let e = i
    while (gone.has(e + 1)) e++
    const p = w[i - 1],
      n = w[e + 1],
      a = p ? Math.max(p.end, w[i].start - 0.06) : w[i].start - 0.06,
      b = n ? (n.start - w[e].end < 0.3 ? n.start - 0.02 : w[e].end + 0.08) : w[e].end + 0.08
    if (b - a > 0.03) out.push([Math.max(0, a), b])
    i = e
  }
  return out
}
/** Where a word or a phrase is said. Returns the index of its first word each time. */
export function findWords(w: Word[], q: string): number[] {
  const f = q.split(/\s+/).map(plain).filter(Boolean)
  if (!f.length) return []
  const t = w.map(x => plain(x.word))
  return t.flatMap((_, i) => (f.every((x, j) => (j === f.length - 1 ? t[i + j]?.startsWith(x) : t[i + j] === x)) ? [i] : []))
}
