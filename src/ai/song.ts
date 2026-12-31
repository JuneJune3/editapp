import type { Seg, Word } from './words'

/** How much a stretch repeats itself in time, from 0 to 1. Drums do, even with silence in between. Talking doesn't. `o` is how much louder it gets each 20 ms. */
function pulse(o: Float32Array): number {
  let mean = 0,
    all = 0,
    best = 0
  for (const v of o) mean += v / o.length
  const z = o.map(v => v - mean)
  for (const v of z) all += v * v
  if (all < 1e-3) return 0
  for (let lag = 15; lag <= 100; lag++) {
    let s = 0
    for (let k = lag; k < z.length; k++) s += z[k] * Math.max(z[k - lag], z[k - lag - 1] ?? -9, z[k - lag + 1])
    best = Math.max(best, ((s / all) * z.length) / (z.length - lag))
  }
  return best
}

/**
 * Finds where music plays in a clip. Talking keeps dropping to almost nothing between words, music hardly does, or it has a beat.
 * Returns the longest stretch in seconds, or null when there's none. Pure.
 */
export function musicSpan(x: Float32Array, rate: number): [number, number] | null {
  const hop = Math.round(rate * 0.02),
    n = Math.floor(x.length / hop),
    rms = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let k = i * hop; k < (i + 1) * hop; k++) s += x[k] * x[k]
    rms[i] = Math.sqrt(s / hop)
  }
  const rise = rms.map((v, i) => (i ? Math.max(0, Math.log(1e-4 + v) - Math.log(1e-4 + rms[i - 1])) : 0))
  const half = 100, // two seconds on each side
    every = 25,
    marks: boolean[] = [],
    full: boolean[] = []
  for (let i = 0; i < n; i += every) {
    const w = Array.from(rms.subarray(Math.max(0, i - half), Math.min(n, i + half))).sort((a, b) => a - b),
      loud = w[Math.floor(w.length * 0.9)],
      soft = w[Math.floor(w.length * 0.12)]
    const from = Math.max(0, Math.min(n - 400, i - 200)) // eight seconds around it
    const any = w.length > 50 && loud > 0.006
    full.push(any && soft / loud > 0.1)
    marks.push(any && (full.at(-1)! || (n >= 200 && pulse(rise.subarray(from, from + 400)) > 0.65)))
  }
  // a quiet bar in the middle doesn't end a song
  const gap = 6
  for (let i = 0; i < marks.length; i++)
    if (!marks[i] && marks[i - 1]) {
      let e = i
      while (e < marks.length && !marks[e]) e++
      if (e < marks.length && e - i <= gap) for (let k = i; k < e; k++) marks[k] = true
      i = e
    }
  let best: [number, number] | null = null
  for (let i = 0; i < marks.length; i++)
    if (marks[i]) {
      let e = i
      while (marks[e + 1]) e++
      if (!best || e - i > best[1] - best[0]) best = [i, e]
      i = e
    }
  if (!best || (best[1] - best[0]) * every * 0.02 < 3) return null
  // the edges, to the moment it gets loud and goes quiet
  // (a beat alone is only sure once half of what's around it is music, so it started a little earlier and ends a little later)
  let a = Math.max(0, best[0] * every - (full[best[0]] ? 0 : half)),
    b = Math.min(n - 1, best[1] * every + (full[best[1]] ? 0 : half))
  const mid = Array.from(rms.subarray(a, b + 1)).sort((p, q) => p - q)[Math.floor((b - a) / 2)] * 0.3
  while (a > 0 && rms[a - 1] > mid) a--
  while (a < b && rms[a] <= mid) a++
  while (b < n - 1 && rms[b + 1] > mid) b++
  while (b > a && rms[b] <= mid) b--
  return [a * 0.02, Math.min(x.length / rate, (b + 1) * 0.02)]
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '')
/** How alike two words are: 2 for the same, less for one that was heard a little wrong, -1 for another word. */
function like(a: string, b: string): number {
  if (a === b) return 2
  const m = a.length,
    n = b.length
  if (Math.min(m, n) < 3) return -1
  let row = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const next = [i]
    for (let j = 1; j <= n; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  const off = row[n] / Math.max(m, n)
  return off <= 0.4 ? 1.4 - off : -1
}

/**
 * Puts the words someone typed or pasted at the times they were heard. Parts of the song that aren't in the clip are left out.
 * Every line becomes a stretch of its own. Null when the words and the sound don't belong together.
 */
export function alignWords(typed: string, heard: Word[]): Seg[] | null {
  const lines = typed
      .split(/\r?\n/)
      .map(l =>
        l
          .replace(/\[[^\]]*\]/g, ' ')
          .split(/\s+/)
          .filter(w => plain(w)),
      )
      .filter(l => l.length),
    all = lines.flatMap((l, line) => l.map(word => ({ word, p: plain(word), line }))).slice(0, 3000),
    h = heard.map(w => ({ ...w, p: plain(w.word) })).filter(w => w.p),
    N = all.length,
    M = h.length
  if (!N || !M) return null
  // the best way to lay both next to each other; typed words before and after the heard part cost nothing
  const W = M + 1,
    score = new Float32Array((N + 1) * W),
    from = new Uint8Array((N + 1) * W)
  for (let j = 1; j <= M; j++) {
    score[j] = -0.6 * j
    from[j] = 2
  }
  for (let i = 1; i <= N; i++)
    for (let j = 1; j <= M; j++) {
      const at = i * W + j,
        both = score[at - W - 1] + like(all[i - 1].p, h[j - 1].p),
        up = score[at - W] - (j === M ? 0 : 0.6),
        left = score[at - 1] - 0.6
      if (both >= up && both >= left) score[at] = both
      else if (up >= left) {
        score[at] = up
        from[at] = 1
      } else {
        score[at] = left
        from[at] = 2
      }
    }
  const time: ([number, number] | null)[] = Array(N).fill(null)
  let hits = 0
  for (let i = N, j = M; i > 0 && j > 0;) {
    const f = from[i * W + j]
    if (f === 0) {
      if (like(all[i - 1].p, h[j - 1].p) > 0) {
        time[i - 1] = [h[j - 1].start, h[j - 1].end]
        hits++
      }
      i--
      j--
    } else if (f === 1) i--
    else j--
  }
  if (hits < Math.max(2, Math.min(N, M) * 0.25)) return null
  const first = time.findIndex(Boolean),
    last = time.findLastIndex(Boolean)
  // the rest of a line that starts before the first word that was heard, or ends after the last one
  let a = first,
    b = last
  while (a > 0 && all[a - 1].line === all[first].line) a--
  while (b < N - 1 && all[b + 1].line === all[last].line) b++
  for (let i = first - 1; i >= a; i--) time[i] = [Math.max(0, time[i + 1]![0] - 0.28), time[i + 1]![0]]
  for (let i = last + 1; i <= b; i++) time[i] = [time[i - 1]![1], time[i - 1]![1] + 0.28]
  // words in between that weren't made out share the time there is
  for (let i = a; i <= b; i++)
    if (!time[i]) {
      let e = i
      while (!time[e]) e++
      const p = time[i - 1]!,
        q = time[e]!,
        k = e - i,
        room = q[0] - p[1] >= 0.12 * k,
        s = room ? p[1] : p[0],
        step = (q[0] - s) / (room ? k : k + 1)
      if (!room) time[i - 1] = [p[0], p[0] + step]
      for (let x = 0; x < k; x++) {
        const t = s + step * (x + (room ? 0 : 1))
        time[i + x] = [t, t + step]
      }
      i = e
    }
  const out: Seg[] = []
  for (let i = a; i <= b; i++) {
    const [start, end] = time[i]!,
      w: Word = { start, end: Math.max(end, start + 0.05), word: all[i].word },
      s = out.at(-1)
    if (s && all[i - 1].line === all[i].line && i > a) {
      s.words!.push(w)
      s.end = w.end
      s.text += ' ' + w.word
    } else out.push({ start, end: w.end, text: w.word, words: [w] })
  }
  return out
}

/** What a listener writes down when there's only music, and the hint said back, aren't words of the song. */
export function sungOnly(segs: Seg[], hint = ''): Seg[] {
  const h = plain(hint)
  return segs.flatMap(s => {
    const text = s.text
      .replace(/\[[^\]]*\]|[♪♫🎵🎶]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!plain(text) || (h && plain(text) === h && s.end - s.start > 6)) return []
    const words = s.words?.filter(w => plain(w.word))
    return [{ ...s, text, words: words?.length ? words : undefined }]
  })
}
