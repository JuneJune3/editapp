/** Some letters of a text in their own color: from `a` up to, not including, `b`. */
export interface Mark {
  a: number
  b: number
  c: number[]
}

const same = (p: number[], q: number[]) => p.length === q.length && p.every((x, i) => Math.abs(x - q[i]) < 1e-4)
/** In order, never overlapping, and neighbors in the same color joined up. */
function tidy(m: Mark[], n = Infinity): Mark[] {
  const out: Mark[] = []
  for (const x of m
    .map(x => ({ ...x, a: Math.max(0, x.a), b: Math.min(n, x.b) }))
    .filter(x => x.b > x.a)
    .sort((p, q) => p.a - q.a)) {
    const last = out[out.length - 1]
    if (last && x.a <= last.b && same(last.c, x.c)) last.b = Math.max(last.b, x.b)
    else out.push(x)
  }
  return out
}
/** Give letters a color, or take theirs away with null. */
export function paintLetters(m: Mark[] | undefined, a: number, b: number, c: number[] | null, n?: number): Mark[] {
  const rest = (m ?? []).flatMap(x =>
    x.b <= a || x.a >= b
      ? [x]
      : [
          { ...x, b: a },
          { ...x, a: b },
        ].filter(y => y.b > y.a),
  )
  return tidy(c ? [...rest, { a, b, c: c.slice(0, 3) }] : rest, n)
}
/** The words were changed: colors stay on the letters that are still there. Typing inside a colored word keeps its color. */
export function moveMarks(m: Mark[] | undefined, was: string, now: string): Mark[] {
  if (!m?.length || was === now) return m ?? []
  const most = Math.min(was.length, now.length)
  let p = 0,
    q = 0
  while (p < most && was[p] === now[p]) p++
  while (q < most - p && was[was.length - 1 - q] === now[now.length - 1 - q]) q++
  // everything from p to `end` was replaced
  const end = was.length - q,
    by = now.length - was.length
  // a colored word that was in the replaced part, and is in what replaced it, keeps its color there
  let seek = p
  const again = (x: Mark): Mark | null => {
    const w = was.slice(x.a, x.b),
      i = x.a >= p && x.b <= end && w.trim() ? now.indexOf(w, seek) : -1
    if (i < 0 || i + w.length > now.length - q || /[\p{L}\p{N}]/u.test((now[i - 1] ?? ' ') + (now[i + w.length] ?? ' '))) return null
    seek = i + w.length
    return { ...x, a: i, b: i + w.length }
  }
  return tidy(
    m.map(
      x =>
        again(x) ?? {
          ...x,
          a: x.a < p ? x.a : x.a >= end ? x.a + by : now.length - q,
          // at its own end a colored word grows with what's typed right after it, but not past a space or a new line
          b:
            x.b < p
              ? x.b
              : x.b === p && end === p
                ? /^\S+$/.test(now.slice(p, p + by)) && by > 0
                  ? x.b + by
                  : x.b
                : x.b >= end
                  ? x.b + by
                  : p,
        },
    ),
    now.length,
  )
}
/** Cut letters `a` to `b` into pieces of one color each. null is the text's own color. */
export function pieces(m: Mark[] | undefined, a: number, b: number): { a: number; b: number; c: number[] | null }[] {
  const out: { a: number; b: number; c: number[] | null }[] = []
  let at = a
  for (const x of m ?? []) {
    if (x.b <= at || x.a >= b) continue
    if (x.a > at) out.push({ a: at, b: x.a, c: null })
    const f = Math.max(at, x.a),
      t = Math.min(b, x.b)
    out.push({ a: f, b: t, c: x.c })
    at = t
  }
  if (at < b) out.push({ a: at, b, c: null })
  return out
}
/** Where each word starts and ends. */
export function wordSpans(s: string): { a: number; b: number; s: string }[] {
  return [...s.matchAll(/\S+/g)].map(m => ({ a: m.index, b: m.index + m[0].length, s: m[0] }))
}
/** The one color a stretch of letters has, null for the text's own, undefined when it's mixed. */
export function colorAt(m: Mark[] | undefined, a: number, b: number): number[] | null | undefined {
  const p = pieces(m, a, b)
  return p.length && p.every(x => x.c === p[0].c || (x.c && p[0].c && same(x.c, p[0].c))) ? p[0].c : undefined
}
/** Capitals that take up exactly as many letters, so colors stay in place (ß would turn into SS). */
export const capsSame = (s: string) =>
  [...s]
    .map(ch => {
      const u = ch.toUpperCase()
      return u.length === ch.length ? u : ch
    })
    .join('')
