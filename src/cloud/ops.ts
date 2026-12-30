import type { Project } from '../core/types'

/**
 * Changes to a project, written so that several people can make them at once.
 *
 * Things in lists (layers, effects, masks, keyframes) are named by their id instead of their place in
 * the list, so "make this layer red" still lands on the right layer after someone else adds one above
 * it. Everything here is pure: no screen, no network.
 */
export type Step = string | number
export type Op =
  | { o: 'set'; p: Step[]; v: unknown } // put a value at a path
  | { o: 'del'; p: Step[] } // take away a key, or an item by id
  | { o: 'add'; p: Step[]; v: { id: string }; a: string | null } // put an item in a list, after item `a` (null: first)
  | { o: 'sort'; p: Step[]; ids: string[] } // the order of a list

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const listed = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.length > 0 && x.every(i => obj(i) && typeof i.id === 'string')
/** Lists made of things with ids. An empty one counts when the other side has ids. */
const idList = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) && (listed(a) || listed(b)) && (a.length === 0 || listed(a)) && (b.length === 0 || listed(b))
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (obj(a) && obj(b)) {
    const k = Object.keys(a),
      q = Object.keys(b)
    return k.length === q.length && k.every(x => x in b && same(a[x], b[x]))
  }
  return false
}

/** What changed between two versions of a project. Untouched parts are the same object, so this is quick. */
export function diff(a: unknown, b: unknown, p: Step[] = [], out: Op[] = []): Op[] {
  if (a === b) return out
  if (idList(a, b)) {
    const A = a as { id: string }[],
      B = b as { id: string }[],
      was = new Map(A.map(x => [x.id, x])),
      now = new Set(B.map(x => x.id))
    for (const x of A) if (!now.has(x.id)) out.push({ o: 'del', p: [...p, '#' + x.id] })
    B.forEach((x, i) => {
      const old = was.get(x.id)
      if (!old) out.push({ o: 'add', p, v: x, a: i ? B[i - 1].id : null })
      else diff(old, x, [...p, '#' + x.id], out)
    })
    const kept = A.filter(x => now.has(x.id)).map(x => x.id),
      order = B.filter(x => was.has(x.id)).map(x => x.id)
    if (kept.join() !== order.join()) out.push({ o: 'sort', p, ids: B.map(x => x.id) })
    return out
  }
  if (obj(a) && obj(b)) {
    for (const k of Object.keys(a))
      if (!(k in b) || b[k] === undefined) {
        if (a[k] !== undefined) out.push({ o: 'del', p: [...p, k] })
      }
    for (const k of Object.keys(b))
      if (b[k] !== undefined) {
        if (!(k in a) || a[k] === undefined) out.push({ o: 'set', p: [...p, k], v: b[k] })
        else diff(a[k], b[k], [...p, k], out)
      }
    return out
  }
  if (!same(a, b)) out.push({ o: 'set', p, v: b })
  return out
}

/** Follow a path. `make` is left alone: a path that isn't there any more gives undefined. */
function at(root: any, p: Step[]): any {
  let x = root
  for (const s of p) {
    if (x == null) return undefined
    x = typeof s === 'string' && s[0] === '#' && Array.isArray(x) ? x.find(i => i?.id === s.slice(1)) : x[s]
  }
  return x
}

/** Apply changes to a draft. Ones aimed at something that's gone are skipped. Returns how many landed. */
export function applyOps(d: Project, ops: Op[]): number {
  let n = 0
  for (const q of ops) {
    if (q.o === 'add') {
      const list = at(d, q.p)
      if (!Array.isArray(list) || !q.v?.id) continue
      const old = list.findIndex(x => x?.id === q.v.id),
        v = JSON.parse(JSON.stringify(q.v))
      if (old >= 0) {
        list[old] = v
        n++
        continue
      } // here already (it came with the saved copy): leave it where it is
      const i = q.a == null ? 0 : list.findIndex(x => x?.id === q.a) + 1
      list.splice(q.a != null && i === 0 ? list.length : i, 0, v)
      n++
      continue
    }
    if (q.o === 'sort') {
      const list = at(d, q.p)
      if (!Array.isArray(list)) continue
      const rank = new Map(q.ids.map((x, i) => [x, i])),
        had = list.map((x, i) => [x, rank.get(x?.id) ?? null, i] as const)
      // items the sender didn't know about stay just behind whatever they were behind
      let last = -1
      const keyed = had
        .map(([x, r, i]) => {
          if (r != null) last = r
          return { x, k: r ?? last + 0.5, i }
        })
        .sort((a, b) => a.k - b.k || a.i - b.i)
      list.splice(0, list.length, ...keyed.map(k => k.x))
      n++
      continue
    }
    const up = at(d, q.p.slice(0, -1)),
      last = q.p[q.p.length - 1]
    if (up == null || typeof up !== 'object') continue
    const byId = typeof last === 'string' && last[0] === '#' && Array.isArray(up)
    if (q.o === 'del') {
      if (byId) {
        const i = up.findIndex((x: any) => x?.id === (last as string).slice(1))
        if (i < 0) continue
        up.splice(i, 1)
      } else {
        if (!(last in up)) continue
        delete up[last]
      }
      n++
      continue
    }
    const v = q.v && typeof q.v === 'object' ? JSON.parse(JSON.stringify(q.v)) : q.v
    if (byId) {
      const i = up.findIndex((x: any) => x?.id === (last as string).slice(1))
      if (i < 0) continue
      up[i] = v
    } else up[last] = v
    n++
  }
  return n
}

export const pathKey = (q: Op) => q.p.join('/') + (q.o === 'sort' ? '~' : q.o === 'add' ? '/#' + q.v.id : '')

/** Dragging a slider makes many changes to one value: only the last one matters. */
export function squash(ops: Op[]): Op[] {
  const out: (Op | null)[] = [],
    last = new Map<string, number>()
  for (const q of ops) {
    if (q.o === 'set') {
      const k = pathKey(q),
        i = last.get(k)
      if (i !== undefined) {
        out[i] = null
      }
      last.set(k, out.length)
      out.push(q)
      continue
    }
    // anything that moves the ground under earlier values keeps them where they are
    last.clear()
    out.push(q)
  }
  return out.filter((x): x is Op => !!x)
}

/**
 * When two people change the same thing at the same moment, everyone must end up with the same answer.
 * Each batch carries a count that only goes up, plus who sent it; for any one place, the highest wins.
 */
export class Clock {
  n = 0
  private seen = new Map<string, [number, string]>()
  constructor(public me: string) {}
  /** Stamp changes made here. */
  mine(ops: Op[]): number {
    this.n++
    for (const q of ops) this.seen.set(pathKey(q), [this.n, this.me])
    this.trim()
    return this.n
  }
  /** The changes made here that nobody has changed again since. */
  still(ops: Op[]): Op[] {
    return ops.filter(q => {
      const h = this.newest(pathKey(q))
      return !h || h[1] === this.me
    })
  }
  /** Which of someone else's changes still count, given what we already have. */
  theirs(ops: Op[], n: number, who: string): Op[] {
    this.n = Math.max(this.n, n)
    const ok = ops.filter(q => {
      const k = pathKey(q),
        had = this.newest(k)
      return !had || n > had[0] || (n === had[0] && who >= had[1])
    })
    for (const q of ok) this.seen.set(pathKey(q), [n, who])
    this.trim()
    return ok
  }
  /** The latest change at this place or at anything it's inside of. */
  private newest(k: string): [number, string] | undefined {
    let best = this.seen.get(k)
    for (let i = k.lastIndexOf('/'); i > 0; i = k.lastIndexOf('/', i - 1)) {
      const h = this.seen.get(k.slice(0, i))
      if (h && (!best || h[0] > best[0] || (h[0] === best[0] && h[1] > best[1]))) best = h
    }
    return best
  }
  private trim() {
    if (this.seen.size > 6000) {
      const keep = [...this.seen].sort((a, b) => b[1][0] - a[1][0]).slice(0, 3000)
      this.seen = new Map(keep)
    }
  }
  reset() {
    this.seen.clear()
  }
}

/** A short fingerprint, to notice when two copies have drifted apart. Key order doesn't matter. */
export function print(x: unknown): string {
  let h = 5381
  const eat = (s: string) => {
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  }
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      eat('[')
      v.forEach(walk)
      eat(']')
    } else if (obj(v)) {
      eat('{')
      for (const k of Object.keys(v).sort())
        if (v[k] !== undefined) {
          eat(k)
          walk(v[k])
        }
      eat('}')
    } else if (typeof v === 'number') eat(String(Math.round(v * 1e6) / 1e6))
    else eat(String(v))
  }
  walk(x)
  return (h >>> 0).toString(36)
}

/** Split a batch so no single message is too big to send. */
export function pieces(ops: Op[], max = 90_000): Op[][] {
  const out: Op[][] = []
  let cur: Op[] = [],
    n = 0
  for (const q of ops) {
    const s = JSON.stringify(q).length
    if (cur.length && n + s > max) {
      out.push(cur)
      cur = []
      n = 0
    }
    cur.push(q)
    n += s
  }
  if (cur.length) out.push(cur)
  return out
}
