import type { Face } from './face'

/** Following things from frame to frame. Only maths here, so it can be tested on its own. */
export interface Spot {
  t: number
  x: number
  y: number
  w: number
  h: number
  /** tilt in degrees */ a: number
  pts?: [number, number][]
}
export interface Path {
  spots: Spot[]
  /** how much of the time it was really seen, 0 to 1 */ seen: number
}

const tilt = (f: Face) => (Math.atan2(f.pts[1][1] - f.pts[0][1], f.pts[1][0] - f.pts[0][0]) * 180) / Math.PI
const spotOf = (t: number, f: Face): Spot => ({ t, x: f.x + f.w / 2, y: f.y + f.h / 2, w: f.w, h: f.h, a: tilt(f), pts: f.pts })
/** Join the faces seen in each frame into one path per person: each face goes to the nearest path that's a believable step away. */
export function linkFaces(frames: { t: number; faces: Face[] }[]): Path[] {
  const open: { spots: Spot[]; last: number }[] = []
  frames.forEach(({ t, faces }, i) => {
    const pairs: [number, number, number][] = [],
      spots = faces.map(f => spotOf(t, f))
    open.forEach((p, pi) =>
      spots.forEach((s, si) => {
        const l = p.spots.at(-1)!,
          gap = i - p.last,
          d = Math.hypot(s.x - l.x, s.y - l.y) / ((s.w + l.w) / 2),
          k = Math.abs(Math.log(s.w / l.w))
        if (gap < 12 && d < 0.55 + gap * 0.22 && k < 0.6 + gap * 0.05) pairs.push([d + k, pi, si])
      }),
    )
    const a = new Set<number>(),
      b = new Set<number>()
    for (const [, pi, si] of pairs.sort((x, y) => x[0] - y[0])) {
      if (a.has(pi) || b.has(si)) continue
      a.add(pi)
      b.add(si)
      open[pi].spots.push(spots[si])
      open[pi].last = i
    }
    spots.forEach((s, si) => {
      if (!b.has(si)) open.push({ spots: [s], last: i })
    })
  })
  const n = Math.max(1, frames.length)
  return open
    .map(p => ({ spots: p.spots, seen: p.spots.length / n }))
    .filter(p => p.spots.length >= Math.min(3, n))
    .sort((x, y) => size(y) - size(x))
}
/** The one to follow when nobody picked: big, and there most of the time. */
const size = (p: Path) => p.seen * Math.sqrt(p.spots.reduce((s, q) => s + q.w * q.h, 0) / p.spots.length)

/** Take the jitter out without falling behind: a straight line is fitted around each moment, near neighbours counting most. */
export function smooth(s: Spot[], sec: number): Spot[] {
  if (s.length < 3 || sec <= 0) return s
  const read = (q: Spot) => [q.x, q.y, q.w, q.h, q.a, ...(q.pts?.flat() ?? [])]
  return s.map(m => {
    const n = read(m).length,
      A = new Float64Array(n),
      B = new Float64Array(n)
    let w0 = 0,
      w1 = 0,
      w2 = 0
    for (const q of s) {
      const d = (q.t - m.t) / sec
      if (Math.abs(d) > 3) continue
      const v = read(q)
      if (v.length !== n) continue
      const g = Math.exp((-d * d) / 2)
      w0 += g
      w1 += g * d
      w2 += g * d * d
      for (let i = 0; i < n; i++) {
        A[i] += g * v[i]
        B[i] += g * d * v[i]
      }
    }
    const det = w0 * w2 - w1 * w1,
      o = Array.from({ length: n }, (_, i) => (det > 1e-6 * w0 * w0 ? (A[i] * w2 - B[i] * w1) / det : A[i] / w0))
    return {
      t: m.t,
      x: o[0],
      y: o[1],
      w: Math.max(1, o[2]),
      h: Math.max(1, o[3]),
      a: o[4],
      pts: m.pts?.map((_, i) => [o[5 + i * 2], o[6 + i * 2]] as [number, number]),
    }
  })
}
/** Keep only the moments a straight line between the others would miss. Fewer keyframes keep a project small and easy to edit. */
export function thin<T extends { t: number }>(s: T[], at: (x: T) => number[], miss: number): T[] {
  if (s.length < 3) return s
  const keep = new Set([0, s.length - 1]),
    go = (a: number, b: number) => {
      const A = at(s[a]),
        B = at(s[b])
      let far = 0,
        k = -1
      for (let i = a + 1; i < b; i++) {
        const u = (s[i].t - s[a].t) / (s[b].t - s[a].t),
          P = at(s[i]),
          d = Math.hypot(...P.map((v, j) => v - (A[j] + (B[j] - A[j]) * u)))
        if (d > far) {
          far = d
          k = i
        }
      }
      if (far > miss) {
        keep.add(k)
        go(a, k)
        go(k, b)
      }
    }
  go(0, s.length - 1)
  return s.filter((_, i) => keep.has(i))
}

// ---- following anything: a patch of the picture is looked for near where it last was -------------------
export interface Grey {
  w: number
  h: number
  d: Float32Array
}
export function greyOf(px: Uint8ClampedArray, w: number, h: number): Grey {
  const d = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) d[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114
  return { w, h, d }
}
const N = 20
/** A patch as N×N numbers with its brightness taken out, so a change of light doesn't matter. */
function patch(g: Grey, cx: number, cy: number, w: number, h: number): Float32Array | null {
  const o = new Float32Array(N * N)
  let m = 0
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = cx + ((i + 0.5) / N - 0.5) * w,
        y = cy + ((j + 0.5) / N - 0.5) * h,
        xi = Math.max(0, Math.min(g.w - 2, Math.floor(x))),
        yi = Math.max(0, Math.min(g.h - 2, Math.floor(y))),
        u = Math.max(0, Math.min(1, x - xi)),
        v = Math.max(0, Math.min(1, y - yi)),
        q = yi * g.w + xi,
        z = (g.d[q] * (1 - u) + g.d[q + 1] * u) * (1 - v) + (g.d[q + g.w] * (1 - u) + g.d[q + g.w + 1] * u) * v
      o[j * N + i] = z
      m += z
    }
  m /= N * N
  let s = 0
  for (let i = 0; i < o.length; i++) {
    o[i] -= m
    s += o[i] * o[i]
  }
  s = Math.sqrt(s)
  if (s < 12) return null
  for (let i = 0; i < o.length; i++) o[i] /= s
  return o
}
const like = (a: Float32Array, b: Float32Array) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}
export class Follower {
  private first: Float32Array
  private now: Float32Array
  private vx = 0
  private vy = 0
  lost = 0
  constructor(
    g: Grey,
    public box: { x: number; y: number; w: number; h: number },
  ) {
    const p = patch(g, box.x, box.y, box.w, box.h)
    if (!p) throw new Error('That spot is one flat color, so there’s nothing to hold on to. Pick something with more detail.')
    this.first = this.now = p
  }
  /** Where it is in the next frame, and how sure we are (0 to 1). */
  step(g: Grey): { x: number; y: number; w: number; h: number; sure: number } {
    const b = this.box,
      px = b.x + this.vx,
      py = b.y + this.vy,
      reach = Math.max(6, Math.max(b.w, b.h) * (0.45 + this.lost * 0.25))
    let best = { s: -2, x: b.x, y: b.y, k: 1 }
    const test = (x: number, y: number, k: number) => {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) return
      const p = patch(g, x, y, b.w * k, b.h * k)
      if (!p) return
      const s = like(p, this.first) * 0.45 + like(p, this.now) * 0.55 - (Math.hypot(x - px, y - py) / reach) * 0.04 - Math.abs(k - 1) * 0.15
      if (s > best.s) best = { s, x, y, k }
    }
    const st = Math.max(1, Math.min(b.w, b.h) / 9)
    for (let y = -reach; y <= reach; y += st) for (let x = -reach; x <= reach; x += st) test(px + x, py + y, 1)
    for (let r = st / 2; r > 0.2; r /= 2) {
      const c = { ...best }
      for (const dy of [-r, 0, r]) for (const dx of [-r, 0, r]) test(c.x + dx, c.y + dy, c.k)
    }
    for (const k of [0.94, 0.97, 1.03, 1.06]) test(best.x, best.y, k)
    const sure = Math.max(0, best.s)
    if (sure < 0.5) {
      this.lost++
      this.vx *= 0.6
      this.vy *= 0.6
      return { ...b, sure }
    }
    this.lost = 0
    this.vx = (best.x - b.x) * 0.7 + this.vx * 0.3
    this.vy = (best.y - b.y) * 0.7 + this.vy * 0.3
    this.box = { x: best.x, y: best.y, w: b.w * best.k, h: b.h * best.k }
    if (sure > 0.8) {
      const p = patch(g, best.x, best.y, this.box.w, this.box.h)
      if (p) {
        for (let i = 0; i < p.length; i++) p[i] = p[i] * 0.15 + this.now[i] * 0.85
        const s = Math.sqrt(like(p, p))
        for (let i = 0; i < p.length; i++) p[i] /= s
        this.now = p
      }
    }
    return { ...this.box, sure }
  }
}
