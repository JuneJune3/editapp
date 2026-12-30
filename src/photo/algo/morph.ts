import type { Knot } from '../types'
import { blur, type Box, boxOf, type Bytes, cut, nearest, paste, widen } from './num'
/** Tools that reshape a selection. One byte per pixel; 128 and up counts as inside. */

/** How far each pixel is from the nearest one that's inside. Infinity when nothing is. */
export function distance(a: Bytes, w: number, h: number): Float32Array {
  const d = nearest(i => a[i] >= 128, w, h, false).d2
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i])
  return d
}

/** Selections with a wide soft edge are worked through level by level, crisp ones in one go. */
function isSoft(a: Bytes, w: number, h: number) {
  let part = 0,
    edge = 1
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const v = a[i]
      if (v > 12 && v < 243) part++
      if (x + 1 < w && v >= 128 !== a[i + 1] >= 128) edge++
      if (y + 1 < h && v >= 128 !== a[i + w] >= 128) edge++
    }
  return part > edge * 2.2
}
/** The parts of `a` within `r` of the shape, with a one pixel ramp at the new border. */
function dilate(a: Uint8Array, w: number, h: number, r: number, soft = isSoft(a, w, h)): Uint8Array {
  const out = new Uint8Array(w * h),
    m = Math.ceil(r) + 3,
    H = Math.max(m * 2, Math.ceil(1.5e6 / w))
  // big ones go strip by strip to save memory: nothing further away than the radius matters
  if (h > H * 1.5 + m) {
    for (let y = 0; y < h; y += H) {
      const b: Box = [0, Math.max(0, y - m), w, Math.min(h, y + H + m)],
        d = dilate(a.slice(b[1] * w, b[3] * w), w, b[3] - b[1], r, soft)
      out.set(d.subarray((y - b[1]) * w, (Math.min(h, y + H) - b[1]) * w), y * w)
    }
    return out
  }
  if (soft) {
    const N = 16,
      acc = new Float32Array(w * h),
      R = r + 0.5
    for (let k = 0; k < N; k++) {
      const t = ((k + 0.5) / N) * 255,
        d = nearest(i => a[i] > t, w, h, false).d2
      for (let i = 0; i < acc.length; i++) {
        const e = R - Math.sqrt(d[i]) + 0.5
        if (e > 0) acc[i] += e < 1 ? e : 1
      }
    }
    for (let i = 0; i < acc.length; i++) out[i] = (acc[i] / N) * 255 + 0.5
    return out
  }
  // the border runs through the edge pixels as far as they are filled, so the exact spot is known to a fraction of a pixel
  const { d2, at } = nearest(i => a[i] >= 128, w, h),
    sure = r > 1 ? (r - 1) * (r - 1) : 0,
    never = (r + 2) * (r + 2)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const D = d2[i]
      if (D > never) continue
      if (D < sure) {
        out[i] = 255
        continue
      }
      const q = at[i],
        qx = q % w,
        qy = (q - qx) / w
      let best = r + 0.5
      for (let v = qy > 0 ? qy - 1 : 0; v <= qy + 1 && v < h; v++)
        for (let u = qx > 0 ? qx - 1 : 0; u <= qx + 1 && u < w; u++) {
          const c = a[v * w + u]
          if (c) {
            const e = Math.sqrt((x - u) * (x - u) + (y - v) * (y - v)) + 0.5 - c / 255
            if (e < best) best = e
          }
        }
      const e = r + 0.5 - best
      if (e > 0) out[i] = e >= 1 ? 255 : e * 255 + 0.5
    }
  return out
}
/** Make a selection bigger by `r` pixels on every side. */
export function grow(a: Bytes, w: number, h: number, r: number): Uint8Array {
  const all = new Uint8Array(a)
  if (r < 0) return shrink(a, w, h, -r)
  const b = boxOf(a, w, h)
  if (!b || !r) return all
  const c = widen(b, Math.ceil(r) + 2, w, h)
  paste(all, w, c, dilate(cut(all, w, c, 1), c[2] - c[0], c[3] - c[1], r), 1)
  return all
}
/** Make a selection smaller. With `edge`, it also moves away from the edges of the picture. */
export function shrink(a: Bytes, w: number, h: number, r: number, edge = false): Uint8Array {
  if (r < 0) return grow(a, w, h, -r)
  const out = new Uint8Array(a),
    b = boxOf(a, w, h)
  if (!b || !r) return out
  const c = widen(b, 2, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    inv = cut(out, w, c, 1)
  for (let i = 0; i < inv.length; i++) inv[i] = 255 - inv[i]
  const g = boxOf(inv, cw, ch) ? dilate(inv, cw, ch, r) : inv
  for (let i = 0; i < g.length; i++) g[i] = 255 - g[i]
  paste(out, w, c, g, 1)
  if (edge)
    for (let y = c[1]; y < c[3]; y++)
      for (let x = c[0]; x < c[2]; x++) {
        const d = Math.min(x, y, w - 1 - x, h - 1 - y) + 1 - r
        if (d < 1) {
          const i = y * w + x
          out[i] = d <= 0 ? 0 : Math.min(out[i], d * 255)
        }
      }
  return out
}
/** Fade the border of a selection. `r` is the size of the fade in pixels. */
export function feather(a: Bytes, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(a),
    b = boxOf(a, w, h)
  if (!b || !(r > 0)) return out
  const c = widen(b, Math.ceil(r * 3) + 2, w, h),
    f = blur(Float32Array.from(cut(out, w, c, 1)), c[2] - c[0], c[3] - c[1], r),
    g = new Uint8Array(f.length)
  for (let i = 0; i < f.length; i++) g[i] = f[i] + 0.5
  paste(out, w, c, g, 1)
  return out
}
/** Only a band of `r` pixels along the border. */
export function border(a: Bytes, w: number, h: number, r: number): Uint8Array {
  const o = grow(a, w, h, r / 2),
    i = shrink(a, w, h, r / 2)
  for (let k = 0; k < o.length; k++) o[k] = Math.max(0, o[k] - i[k])
  return o
}
/** Round off corners and drop specks and small gaps up to about `r` pixels. */
export function smooth(a: Bytes, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(a),
    b = boxOf(a, w, h)
  if (!b || !(r > 0)) return out
  const s = Math.max(0.4, r / 2),
    c = widen(b, Math.ceil(s * 3) + 2, w, h),
    f = blur(Float32Array.from(cut(out, w, c, 1)), c[2] - c[0], c[3] - c[1], s),
    g = new Uint8Array(f.length),
    k = Math.max(1, s * 2.5)
  for (let i = 0; i < f.length; i++) {
    const v = (f[i] - 127.5) * k + 128
    g[i] = v < 0 ? 0 : v > 255 ? 255 : v
  }
  paste(out, w, c, g, 1)
  return out
}

/**
 * Closed lines around everything selected, where it passes 50%. Coordinates are in picture pixels: 0,0 is the corner of the first one.
 * Outer lines run clockwise on screen, holes the other way.
 */
export function outline(a: Bytes, w: number, h: number): [number, number][][] {
  const bx = boxOf(a, w, h, 128)
  if (!bx) return []
  const X0 = bx[0] - 1,
    Y0 = bx[1] - 1,
    W = bx[2] - X0,
    H = bx[3] - Y0,
    val = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x])
  // every crossing between two neighbors gets a number: even ones on the way right, odd ones on the way down. A cell links the crossings on its sides.
  const next = new Int32Array((W + 1) * (H + 1) * 2).fill(-1),
    S = W + 1,
    right = (x: number, y: number) => (y * S + x) * 2,
    down = (x: number, y: number) => (y * S + x) * 2 + 1
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = val(X0 + x, Y0 + y),
        q = val(X0 + x + 1, Y0 + y),
        s = val(X0 + x + 1, Y0 + y + 1),
        t = val(X0 + x, Y0 + y + 1),
        k = +(p >= 128) | (+(q >= 128) << 1) | (+(s >= 128) << 2) | (+(t >= 128) << 3)
      if (!k || k === 15) continue
      const T = right(x, y),
        B = right(x, y + 1),
        L = down(x, y),
        R = down(x + 1, y)
      switch (k) {
        case 1:
          next[T] = L
          break
        case 2:
          next[R] = T
          break
        case 3:
          next[R] = L
          break
        case 4:
          next[B] = R
          break
        case 6:
          next[B] = T
          break
        case 7:
          next[B] = L
          break
        case 8:
          next[L] = B
          break
        case 9:
          next[T] = B
          break
        case 11:
          next[R] = B
          break
        case 12:
          next[L] = R
          break
        case 13:
          next[T] = R
          break
        case 14:
          next[L] = T
          break
        case 5:
          if (p + q + s + t >= 510) {
            next[T] = R
            next[B] = L
          } else {
            next[T] = L
            next[B] = R
          }
          break
        case 10:
          if (p + q + s + t >= 510) {
            next[R] = B
            next[L] = T
          } else {
            next[R] = T
            next[L] = B
          }
          break
      }
    }
  const out: [number, number][][] = []
  for (let i = 0; i < next.length; i++) {
    if (next[i] < 0) continue
    const line: [number, number][] = []
    for (let j = i; next[j] >= 0;) {
      const c = j >> 1,
        x = X0 + (c % S),
        y = Y0 + Math.floor(c / S),
        u = val(x, y),
        v = j & 1 ? val(x, y + 1) : val(x + 1, y),
        f = (127.5 - u) / (v - u),
        px = x + 0.5 + (j & 1 ? 0 : f),
        py = y + 0.5 + (j & 1 ? f : 0),
        l = line[line.length - 1]
      if (!l || Math.abs(l[0] - px) + Math.abs(l[1] - py) > 1e-3) line.push([px, py])
      const n = next[j]
      next[j] = -1
      j = n
    }
    if (line.length > 2) out.push(line)
  }
  return out
}

type P = [number, number]
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (x: number, y: number): P => {
  const n = Math.hypot(x, y) || 1
  return [x / n, y / n]
}
/** The best single curve through points i..j that leaves along `ta` and arrives along `tb`. Gives back its two handles and the worst miss. */
function fit(p: P[], u: Float64Array, i: number, j: number, ta: P, tb: P): { a: P; b: P; err: number; at: number } {
  const A = p[i],
    D = p[j],
    L = u[j] - u[i],
    len = dist(A, D),
    t = new Float64Array(j - i + 1)
  for (let k = i; k <= j; k++) t[k - i] = L ? (u[k] - u[i]) / L : 0
  let a: P = A,
    b: P = D,
    err = Infinity,
    at = (i + j) >> 1,
    best: { a: P; b: P; err: number; at: number } | null = null
  for (let round = 0; round < 5; round++) {
    let c00 = 0,
      c01 = 0,
      c11 = 0,
      x0 = 0,
      x1 = 0
    for (let k = i; k <= j; k++) {
      const s = t[k - i],
        m = 1 - s,
        b1 = 3 * s * m * m,
        b2 = 3 * s * s * m,
        b0 = m * m * m + b1,
        b3 = s * s * s + b2,
        rx = p[k][0] - A[0] * b0 - D[0] * b3,
        ry = p[k][1] - A[1] * b0 - D[1] * b3
      c00 += b1 * b1
      c01 += b1 * b2 * (ta[0] * tb[0] + ta[1] * tb[1])
      c11 += b2 * b2
      x0 += b1 * (rx * ta[0] + ry * ta[1])
      x1 += b2 * (rx * tb[0] + ry * tb[1])
    }
    const det = c00 * c11 - c01 * c01
    let al = det > 1e-9 ? (x0 * c11 - x1 * c01) / det : 0,
      be = det > 1e-9 ? (c00 * x1 - c01 * x0) / det : 0
    if (al < len * 0.02 || be < len * 0.02 || al > L * 1.5 || be > L * 1.5) al = be = Math.max(len, L * 0.9) / 3
    a = [A[0] + ta[0] * al, A[1] + ta[1] * al]
    b = [D[0] + tb[0] * be, D[1] + tb[1] * be]
    err = 0
    for (let k = i + 1; k < j; k++) {
      let s = t[k - i],
        m = 1 - s
      const X = m * m * m * A[0] + 3 * s * m * m * a[0] + 3 * s * s * m * b[0] + s * s * s * D[0],
        Y = m * m * m * A[1] + 3 * s * m * m * a[1] + 3 * s * s * m * b[1] + s * s * s * D[1],
        ex = X - p[k][0],
        ey = Y - p[k][1],
        e = ex * ex + ey * ey
      if (e > err) {
        err = e
        at = k
      }
      // slide each point to where the curve passes it closest
      const dx = 3 * (m * m * (a[0] - A[0]) + 2 * s * m * (b[0] - a[0]) + s * s * (D[0] - b[0])),
        dy = 3 * (m * m * (a[1] - A[1]) + 2 * s * m * (b[1] - a[1]) + s * s * (D[1] - b[1])),
        hx = 6 * (m * (b[0] - 2 * a[0] + A[0]) + s * (D[0] - 2 * b[0] + a[0])),
        hy = 6 * (m * (b[1] - 2 * a[1] + A[1]) + s * (D[1] - 2 * b[1] + a[1])),
        den = dx * dx + dy * dy + ex * hx + ey * hy
      if (Math.abs(den) > 1e-9) {
        s -= (ex * dx + ey * dy) / den
        t[k - i] = s < 0 ? 0 : s > 1 ? 1 : s
      }
    }
    err = Math.sqrt(err)
    if (!best || err < best.err) best = { a, b, err, at }
  }
  return best!
}
/** Turn a closed line of many points into a few curve points: corners stay sharp, the rest runs smooth, never further than `tol` pixels off. */
export function toKnots(poly: [number, number][], tol = 1): Knot[] {
  let p: P[] = poly.filter((q, i) => dist(q, poly[(i + poly.length - 1) % poly.length]) > 1e-6)
  const n = p.length
  if (n < 3) return p.map(([x, y]) => ({ x, y, ix: x, iy: y, ox: x, oy: y }))
  // evenly spaced points make angles and fits steady
  let L = 0
  for (let i = 0; i < n; i++) L += dist(p[i], p[(i + 1) % n])
  const step = Math.min(1, L / 16),
    N = Math.max(12, Math.round(L / step)),
    q: P[] = []
  {
    let i = 0,
      run = 0,
      d = dist(p[0], p[1])
    for (let k = 0; k < N; k++) {
      const s = (k * L) / N
      while (s > run + d && i < n - 1) {
        run += d
        i++
        d = dist(p[i], p[(i + 1) % n])
      }
      const f = d ? (s - run) / d : 0,
        A = p[i],
        B = p[(i + 1) % n]
      q.push([A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f])
    }
  }
  p = q
  const at = (i: number) => p[((i % N) + N) % N],
    g = L / N,
    K = Math.max(2, Math.min(Math.floor(N / 8), Math.round(Math.max(4, tol * 4) / g)))
  // a corner turns sharply within a few pixels, and is straight enough on both sides
  const turn = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const a = at(i - K),
      b = at(i),
      c = at(i + K),
      u = unit(b[0] - a[0], b[1] - a[1]),
      v = unit(c[0] - b[0], c[1] - b[1])
    turn[i] = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])))
  }
  const corners: number[] = []
  for (let i = 0; i < N; i++) {
    if (turn[i] < 0.7) continue
    let top = true
    for (let k = 1; k <= K && top; k++) if (turn[(i + k) % N] > turn[i] || turn[(i - k + N) % N] >= turn[i]) top = false
    if (!top) continue
    // on a smooth bend the turn goes on just outside; at a corner it's over
    const a = at(i - 2 * K),
      b = at(i - K),
      c = at(i + K),
      d = at(i + 2 * K),
      u = unit(b[0] - a[0], b[1] - a[1]),
      v = unit(d[0] - c[0], d[1] - c[1])
    const all = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])))
    if (turn[i] > all * 0.72) corners.push(i)
  }
  // where two straight sides meet, the true corner is where the lines cross
  const sharp = new Map<number, P>()
  for (const c of corners) {
    const line = (s: number) => {
      const a = at(c + s * 2),
        b = at(c + s * (2 * K))
      for (let k = 3; k < 2 * K; k++) {
        const m = at(c + s * k),
          dx = b[0] - a[0],
          dy = b[1] - a[1]
        if (Math.abs((m[0] - a[0]) * dy - (m[1] - a[1]) * dx) / (Math.hypot(dx, dy) || 1) > 0.35) return null
      }
      return [a, b] as const
    }
    const u = line(-1),
      v = line(1)
    if (!u || !v) continue
    const ax = u[1][0] - u[0][0],
      ay = u[1][1] - u[0][1],
      bx = v[1][0] - v[0][0],
      by = v[1][1] - v[0][1],
      det = ax * by - ay * bx
    if (Math.abs(det) < 1e-6) continue
    const s = ((v[0][0] - u[0][0]) * by - (v[0][1] - u[0][1]) * bx) / det,
      X: P = [u[0][0] + ax * s, u[0][1] + ay * s]
    if (dist(X, at(c)) < 1.6) sharp.set(c, X)
  }
  const cs = corners.length ? corners : [0],
    loop = !corners.length,
    start = cs[0],
    pts: P[] = [],
    cum = new Float64Array(N + 1)
  for (let i = 0; i <= N; i++) {
    const k = (start + i) % N
    pts.push(sharp.get(k) ?? p[k])
    if (i) cum[i] = cum[i - 1] + dist(pts[i - 1], pts[i])
  }
  const R = Math.max(2, K),
    way = (i: number, lo: number, hi: number, s: number): P => {
      let x = 0,
        y = 0
      const m = Math.min(R, s > 0 ? hi - i : i - lo)
      for (let k = 1; k <= m; k++) {
        const a = pts[i],
          b = pts[i + s * k],
          d = dist(a, b) || 1
        x += (b[0] - a[0]) / d
        y += (b[1] - a[1]) / d
      }
      return unit(x, y)
    }
  const mid = (i: number): P => {
    const m = Math.min(R, i, N - i),
      a = loop && (i < R || N - i < R) ? pts[(i - R + N) % N] : pts[i - m],
      b = loop && (i < R || N - i < R) ? pts[(i + R) % N] : pts[i + m]
    return unit(b[0] - a[0], b[1] - a[1])
  }
  interface Seg {
    i: number
    j: number
    ta: P
    tb: P
    a: P
    b: P
  }
  const segs: Seg[] = [],
    neg = (t: P): P => [-t[0], -t[1]],
    ends = [...cs.map(c => c - start), N]
  const go = (i: number, j: number, ta: P, tb: P, lo: number, hi: number) => {
    if (j - i < 2) {
      const d = dist(pts[i], pts[j]) / 3
      segs.push({ i, j, ta, tb, a: [pts[i][0] + ta[0] * d, pts[i][1] + ta[1] * d], b: [pts[j][0] + tb[0] * d, pts[j][1] + tb[1] * d] })
      return
    }
    const f = fit(pts, cum, i, j, ta, tb)
    if (f.err <= tol) {
      segs.push({ i, j, ta, tb, a: f.a, b: f.b })
      return
    }
    const s = Math.max(i + 1, Math.min(j - 1, f.err > tol * 6 ? (f.at + ((i + j) >> 1)) >> 1 : f.at)),
      t = mid(s)
    go(i, s, ta, neg(t), lo, hi)
    go(s, j, t, tb, lo, hi)
  }
  for (let k = 0; k + 1 < ends.length; k++) {
    const i = ends[k],
      j = ends[k + 1],
      first = segs.length,
      t0 = loop ? mid(0) : null
    go(i, j, t0 ?? way(i, i, j, 1), t0 ? neg(t0) : way(j, i, j, -1), i, j)
    // drop points that one longer curve can do without
    for (let s = first; s + 1 < segs.length;) {
      const A = segs[s],
        B = segs[s + 1],
        f = fit(pts, cum, A.i, B.j, A.ta, B.tb)
      if (f.err <= tol) segs.splice(s, 2, { i: A.i, j: B.j, ta: A.ta, tb: B.tb, a: f.a, b: f.b })
      else s++
    }
  }
  const flat = (s: Seg) => {
    const A = pts[s.i],
      D = pts[s.j],
      dx = D[0] - A[0],
      dy = D[1] - A[1],
      d = Math.hypot(dx, dy) || 1
    for (let k = s.i + 1; k < s.j; k++)
      if (Math.abs((pts[k][0] - A[0]) * dy - (pts[k][1] - A[1]) * dx) / d > Math.min(0.4, tol * 0.4)) return false
    return true
  }
  const hard = new Set(loop ? [] : ends.map(e => e % N))
  return segs.map((s, k) => {
    const before = segs[(k + segs.length - 1) % segs.length],
      at = pts[s.i],
      corner = hard.has(s.i % N),
      st = corner && flat(s) && hard.has(s.j % N),
      pre = corner && flat(before) && hard.has(before.i % N)
    return {
      x: at[0],
      y: at[1],
      ix: pre ? at[0] : before.b[0],
      iy: pre ? at[1] : before.b[1],
      ox: st ? at[0] : s.a[0],
      oy: st ? at[1] : s.a[1],
      smooth: !corner,
    }
  })
}
