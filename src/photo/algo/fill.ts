import { heal, healFrom, membrane, shifted } from './heal'
import { grow, smooth } from './morph'
import { blur, boxOf, type Bytes, clamp, cut, nearest, paste, rng, shrinkPx, widen } from './num'

/** Half the size of the little squares that are compared: 7 by 7 pixels. */
const R = 3,
  SIZE = 7
/** One size of the picture. `I` holds red, green, blue and how rough the surroundings are. `nn` is, for each square that touches the hole, the middle of the square it looks like. */
interface Level {
  w: number
  h: number
  I: Uint8Array
  hole: Uint8Array
  bad: Uint8Array
  ok: Uint8Array
  T: Int32Array
  nn: Int32Array
  co: Float32Array
  conf: Float32Array
  /** what it costs to copy from one pixel further away, sideways and up or down */ px: number
  py: number
}

/** Counts how many flagged pixels each 7 by 7 square has. Squares that hang over the edge get 255. */
function count(a: Uint8Array, w: number, h: number): Uint8Array {
  const t = new Uint8Array(w * h),
    out = new Uint8Array(w * h).fill(255)
  for (let y = 0; y < h; y++) {
    const p = y * w
    let s = 0
    for (let x = 0; x < w; x++) {
      s += a[p + x]
      if (x >= SIZE) s -= a[p + x - SIZE]
      if (x >= SIZE - 1) t[p + x - R] = s
    }
  }
  for (let y = R; y < h - R; y++)
    for (let x = R, i = y * w + R; x < w - R; x++, i++) {
      let s = 0
      for (let v = -R; v <= R; v++) s += t[i + v * w]
      out[i] = s
    }
  return out
}
function level({ I, hole, bad, w, h }: { I: Uint8Array; hole: Uint8Array; bad: Uint8Array; w: number; h: number }): Level {
  const cb = count(bad, w, h),
    chole = count(hole, w, h),
    ok = new Uint8Array(w * h),
    T: number[] = []
  for (let i = 0; i < ok.length; i++) {
    ok[i] = cb[i] === 0 ? 1 : 0
    if (chole[i] && chole[i] !== 255) T.push(i)
  }
  const d = nearest(i => !hole[i], w, h, false).d2,
    conf = new Float32Array(w * h)
  for (const i of T) conf[i] = Math.pow(1.3, -Math.min(40, Math.sqrt(d[i])))
  return {
    w,
    h,
    I,
    hole,
    bad,
    ok,
    T: Int32Array.from(T),
    nn: new Int32Array(w * h).fill(-1),
    co: new Float32Array(w * h),
    conf,
    px: 3e3 / Math.max(w, h),
    py: 2e4 / Math.max(w, h),
  }
}
/** The same at half the size. Only known pixels are averaged. */
function halve(I: Uint8Array, hole: Uint8Array, bad: Uint8Array, w: number, h: number) {
  const W = w >> 1,
    H = h >> 1,
    J = new Uint8Array(W * H * 4),
    k = new Uint8Array(W * H),
    b = new Uint8Array(W * H)
  for (let y = 0, o = 0; y < H; y++)
    for (let x = 0; x < W; x++, o++) {
      const p = y * 2 * w + x * 2,
        q = [p, p + 1, p + w, p + w + 1]
      let n = 0,
        r = 0,
        g = 0,
        bl = 0,
        t = 0
      for (const i of q) {
        if (hole[i]) k[o] = 1
        if (bad[i]) b[o] = 1
        if (!hole[i]) {
          n++
          r += I[i * 4]
          g += I[i * 4 + 1]
          bl += I[i * 4 + 2]
          t += I[i * 4 + 3]
        }
      }
      if (n) {
        J[o * 4] = r / n + 0.5
        J[o * 4 + 1] = g / n + 0.5
        J[o * 4 + 2] = bl / n + 0.5
        J[o * 4 + 3] = t / n + 0.5
      }
    }
  return { I: J, hole: k, bad: b, w: W, h: H }
}
const LIFT = 14,
  PART = [0, 1, 2, 3, 4, 5, 6, 7].map(r => (r ? 1 / (r * SIZE) : 0))
/** How different two squares are, given up once it's worse than `stop`. A small even difference in light hardly counts, because it's corrected later. */
function differ(I: Uint8Array, w: number, a: number, b: number, stop: number): number {
  let s = 0,
    sr = 0,
    sg = 0,
    sb = 0
  const row = (w - SIZE) * 4
  for (let y = 1, p = (a - R * w - R) * 4, q = (b - R * w - R) * 4; y <= SIZE; y++, p += row, q += row) {
    for (const e = p + SIZE * 4; p < e; p += 4, q += 4) {
      const r = I[p] - I[q],
        g = I[p + 1] - I[q + 1],
        c = I[p + 2] - I[q + 2],
        t = I[p + 3] - I[q + 3]
      s += r * r + g * g + c * c + t * t
      sr += r
      sg += g
      sb += c
    }
    if (s - (sr * sr + sg * sg + sb * sb) * PART[y] >= stop) return s
  }
  return s - 0.85 * (even(sr) + even(sg) + even(sb))
}
/** How much of a sum of squares goes away when the average difference is taken out, up to LIFT. */
const even = (sum: number) => {
  const m = sum / 49,
    a = m < 0 ? -m : m
  return a <= LIFT ? sum * m : 49 * LIFT * (2 * a - LIFT)
}
/**
 * One pass over the hole: every square tries what its neighbors found, then a few random places closer and closer to its own.
 * Places at the same height are a little cheaper: in most pictures what's beside something suits better than what's above or below.
 */
function sweep(L: Level, rand: () => number, back: boolean, reach: number) {
  const { w, h, I, ok, T, nn, co, px, py } = L,
    n = T.length,
    st = back ? 1 : -1
  for (let k = 0; k < n; k++) {
    const t = T[back ? n - 1 - k : k],
      tx = t % w,
      ty = (t - tx) / w
    let s = nn[t],
      sx = s % w,
      sy = (s - sx) / w,
      best = differ(I, w, t, s, 1e9) + Math.abs(sx - tx) * px + Math.abs(sy - ty) * py
    for (let z = 0; z < 2; z++) {
      const d = z ? st * w : st,
        o = nn[t + d]
      if (o < 0) continue
      const c = o - d
      if (c === s || !ok[c]) continue
      const x = c % w,
        y = (c - x) / w,
        f = Math.abs(x - tx) * px + Math.abs(y - ty) * py
      if (f >= best) continue
      const e = differ(I, w, t, c, best - f) + f
      if (e < best) {
        best = e
        s = c
        sx = x
        sy = y
      }
    }
    for (let r = reach; r >= 1; r >>= 1) {
      const x = sx + (rand() % (2 * r + 1)) - r,
        y = sy + (rand() % (2 * r + 1)) - r
      if (x < R || y < R || x >= w - R || y >= h - R) continue
      const c = y * w + x
      if (!ok[c] || c === s) continue
      const f = Math.abs(x - tx) * px + Math.abs(y - ty) * py
      if (f >= best) continue
      const e = differ(I, w, t, c, best - f) + f
      if (e < best) {
        best = e
        s = c
        sx = x
        sy = y
      }
    }
    nn[t] = s
    co[t] = best
  }
}
/** Paint the hole as the average of everything the squares over each pixel suggest. Good matches and ones near the border count more. */
function vote(L: Level, acc: Float32Array, wt: Float32Array, power: number) {
  const { w, h, I, hole, T, nn, co, conf } = L,
    n = w * h,
    thin = T.length > 2e4
  acc.fill(0, 0, n * 4)
  wt.fill(0, 0, n)
  for (let k = 0; k < T.length; k++) {
    const t = T[k],
      s = nn[t]
    if (s < 0) continue
    if (thin) {
      const x = t % w,
        y = (t - x) / w
      if ((x + y) & 1 && x > 6 && y > 6 && x < w - 7 && y < h - 7) continue
    }
    let v = (conf[t] * 1e4) / (co[t] + 400),
      dr = 0,
      dg = 0,
      db = 0
    if (power > 1) v *= 1e3 / (co[t] + 400)
    for (let y = -R; y <= R; y++)
      for (let p = (t + y * w - R) * 4, q = (s + y * w - R) * 4, e = p + SIZE * 4; p < e; p += 4, q += 4) {
        dr += I[p] - I[q]
        dg += I[p + 1] - I[q + 1]
        db += I[p + 2] - I[q + 2]
      }
    dr = Math.max(-LIFT, Math.min(LIFT, dr / 49)) * v
    dg = Math.max(-LIFT, Math.min(LIFT, dg / 49)) * v
    db = Math.max(-LIFT, Math.min(LIFT, db / 49)) * v
    for (let y = -R; y <= R; y++)
      for (let p = t + y * w - R, q = (s + y * w - R) * 4, e = p + SIZE; p < e; p++, q += 4)
        if (hole[p]) {
          const o = p * 4
          acc[o] += I[q] * v + dr
          acc[o + 1] += I[q + 1] * v + dg
          acc[o + 2] += I[q + 2] * v + db
          acc[o + 3] += I[q + 3] * v
          wt[p] += v
        }
  }
  let change = 0,
    m = 0
  for (let i = 0; i < n; i++)
    if (hole[i] && wt[i]) {
      const f = 1 / wt[i],
        o = i * 4
      for (let c = 0; c < 4; c++) {
        const g = acc[o + c] * f + 0.5,
          v = g < 0 ? 0 : g > 255 ? 255 : g | 0
        if (c < 3) change += Math.abs(v - I[o + c])
        I[o + c] = v
      }
      m++
    }
  return m ? change / m / 3 : 0
}
/**
 * The first guess, at a small size. Piece by piece the hole gets the known square that fits best, and lines that run into the hole go first.
 * `vary` mixes in some chance, for a different result. With `thin`, only the middle pixel is taken each time, ring by ring: better for even texture.
 */
function guess(L: Level, thin: boolean, rand: () => number, vary = 0) {
  const { w, h, I, hole, ok, px, py } = L,
    n = w * h,
    sure = new Float32Array(n),
    src: number[] = []
  let left = 0
  for (let i = 0; i < n; i++) {
    if (hole[i]) left++
    else sure[i] = 1
    if (ok[i]) src.push(i)
  }
  const step = Math.max(1, Math.floor(src.length / (thin ? Math.min(2500, 1.2e6 / left) : 4000))),
    Y = (i: number) => I[i * 4] + I[i * 4 + 1] * 2 + I[i * 4 + 2],
    lay = new Int32Array(n),
    sx = src.map(s => s % w),
    sy = src.map(s => Math.floor(s / w))
  const find = (i: number, x: number, y: number) => {
    const cells: number[] = []
    for (let v = -R; v <= R; v++)
      for (let u = -R; u <= R; u++)
        if (x + u >= 0 && x + u < w && y + v >= 0 && y + v < h && sure[i + v * w + u])
          cells.push(v * w + u, 4 - Math.max(Math.abs(u), Math.abs(v)))
    let best = Infinity,
      at = src[0]
    for (let k = step > 1 ? rand() % step : 0; k < src.length; k += step) {
      const s = src[k]
      let e = Math.abs(sx[k] - x) * px + Math.abs(sy[k] - y) * py + (vary ? rand() % vary : 0)
      for (let c = 0; c < cells.length && e < best; c += 2) {
        const p = (i + cells[c]) * 4,
          q = (s + cells[c]) * 4,
          r = I[p] - I[q],
          g = I[p + 1] - I[q + 1],
          b = I[p + 2] - I[q + 2],
          t = I[p + 3] - I[q + 3]
        e += (r * r + g * g + b * b + t * t) * cells[c + 1]
      }
      if (e < best) {
        best = e
        at = s
      }
    }
    return at
  }
  for (let round = 1; left; round++) {
    let at = -1,
      top = -1
    const rim: number[] = []
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        if (sure[i]) continue
        let c = 0
        if (x && sure[i - 1]) c++
        if (x < w - 1 && sure[i + 1]) c++
        if (y && sure[i - w]) c++
        if (y < h - 1 && sure[i + w]) c++
        if (!c) continue
        if (thin) {
          rim.push(i)
          continue
        }
        // how much is known around it, and how strong a line arrives here
        let s = 0,
          m = 0,
          gx = 0,
          gy = 0,
          nx = 0,
          ny = 0
        for (let v = -R; v <= R; v++)
          for (let u = -R; u <= R; u++) {
            const X = x + u,
              Y0 = y + v
            if (X < 0 || Y0 < 0 || X >= w || Y0 >= h) continue
            const j = Y0 * w + X
            m++
            s += sure[j]
            if (sure[j]) {
              nx += u
              ny += v
              if (X < w - 1 && sure[j + 1] && Y0 < h - 1 && sure[j + w] && Math.abs(u) < 3 && Math.abs(v) < 3) {
                const a = Y(j + 1) - Y(j),
                  b = Y(j + w) - Y(j)
                if (a * a + b * b > gx * gx + gy * gy) {
                  gx = a
                  gy = b
                }
              }
            }
          }
        const l = Math.hypot(nx, ny) || 1,
          e = (s / m) * (Math.abs(-gy * nx + gx * ny) / l / 255 + 0.08)
        if (e > top) {
          top = e
          at = i
        }
      }
    if (thin) {
      if (!rim.length) break
      const got = rim.map(i => find(i, i % w, Math.floor(i / w)))
      rim.forEach((i, k) => {
        for (let c = 0; c < 4; c++) I[i * 4 + c] = I[got[k] * 4 + c]
        sure[i] = 1
        lay[i] = got[k] + 1
      })
      left -= rim.length
      continue
    }
    if (at < 0) break
    const x = at % w,
      y = (at - x) / w,
      s = find(at, x, y),
      c = Math.max(0.02, sure[at] || 0.5)
    for (let v = -2; v <= 2; v++)
      for (let u = -2; u <= 2; u++) {
        if (x + u < 0 || x + u >= w || y + v < 0 || y + v >= h) continue
        const i = at + v * w + u
        if (sure[i]) continue
        const q = s + v * w + u
        for (let z = 0; z < 4; z++) I[i * 4 + z] = I[q * 4 + z]
        sure[i] = c * 0.8
        lay[i] = q + 1
        left--
      }
  }
  // squares that only touch the hole go along with a neighbor
  for (const t of L.T) {
    let s = lay[t] - 1
    if (s < 0 || !ok[s]) {
      s = -1
      near: for (let r = 1; r <= R; r++)
        for (let v = -r; v <= r; v++)
          for (let u = -r; u <= r; u++) {
            const j = t + v * w + u,
              q = lay[j] - 1 - v * w - u
            if (lay[j] && ok[q]) {
              s = q
              break near
            }
          }
    }
    L.nn[t] = s < 0 ? src[(t * 7919) % src.length] : s
  }
}
/** Take what was found at half the size to this size. */
function rise(from: Level, to: Level) {
  const { w, h, nn, ok, T } = to,
    W = from.w,
    any = to.ok.indexOf(1)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      if (to.hole[i]) {
        const q = (Math.min(from.h - 1, y >> 1) * W + Math.min(W - 1, x >> 1)) * 4
        for (let c = 0; c < 4; c++) to.I[i * 4 + c] = from.I[q + c]
      }
  for (const t of T) {
    const x = t % w,
      y = (t - x) / w,
      X = Math.min(W - 1 - R, Math.max(R, x >> 1)),
      Y = Math.min(from.h - 1 - R, Math.max(R, y >> 1))
    let s = from.nn[Y * W + X]
    if (s < 0)
      out: for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          const j = (Y + v) * W + X + u
          if (from.nn[j] >= 0) {
            s = from.nn[j] - v * W - u
            break out
          }
        }
    if (s < 0) {
      nn[t] = any
      continue
    }
    const sx = clamp((s % W) * 2 + x - X * 2, R, w - 1 - R),
      sy = clamp(Math.floor(s / W) * 2 + y - Y * 2, R, h - 1 - R)
    let c = sy * w + sx
    if (!ok[c]) {
      find: for (let r = 1; r < 6; r++)
        for (let v = -r; v <= r; v++)
          for (let u = -r; u <= r; u++) {
            const a = sx + u,
              b = sy + v
            if (a >= 0 && b >= 0 && a < w && b < h && ok[b * w + a]) {
              c = b * w + a
              break find
            }
          }
      if (!ok[c]) c = any
    }
    nn[t] = c
  }
}

/** Solve for a smooth correction `u` whose bumps match `rhs`, zero outside. `pull` keeps it from spreading far. Works on several sizes at once. */
function settle(u: Float32Array, rhs: Float32Array, open: Uint8Array, w: number, h: number, pull: number, cycles: number) {
  let n = 0,
    red = 0
  for (let i = 0; i < open.length; i++)
    if (open[i]) {
      n++
      if (!(((i % w) + Math.floor(i / w)) & 1)) red++
    }
  if (!n) return
  const list = new Int32Array(n)
  {
    let a = 0,
      b = red
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (open[i]) list[(x + y) & 1 ? b++ : a++] = i
  }
  // the edge of the picture lets values through unchanged: a missing neighbor counts as the pixel itself
  const nb = new Int32Array(n * 4)
  for (let j = 0; j < n; j++) {
    const i = list[j],
      x = i % w
    nb[j * 4] = x ? i - 1 : i
    nb[j * 4 + 1] = x < w - 1 ? i + 1 : i
    nb[j * 4 + 2] = i >= w ? i - w : i
    nb[j * 4 + 3] = i + w < open.length ? i + w : i
  }
  const k = 1 / (4 + pull),
    relax = (rounds: number) => {
      for (let r = 0; r < rounds * 2; r++)
        for (let j = r & 1 ? red : 0, e = r & 1 ? n : red; j < e; j++) {
          const o = list[j] * 3,
            a = nb[j * 4] * 3,
            b = nb[j * 4 + 1] * 3,
            c = nb[j * 4 + 2] * 3,
            d = nb[j * 4 + 3] * 3
          u[o] = (u[a] + u[b] + u[c] + u[d] - rhs[o]) * k
          u[o + 1] = (u[a + 1] + u[b + 1] + u[c + 1] + u[d + 1] - rhs[o + 1]) * k
          u[o + 2] = (u[a + 2] + u[b + 2] + u[c + 2] + u[d + 2] - rhs[o + 2]) * k
        }
    }
  const W = (w + 1) >> 1,
    H = (h + 1) >> 1,
    small = n < 12 || w < 5 || h < 5
  if (small) {
    relax(20)
    return
  }
  const O = new Uint8Array(W * H).fill(1)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (!open[i]) O[(y >> 1) * W + (x >> 1)] = 0
  for (let c = 0; c < cycles; c++) {
    relax(2)
    const F = new Float32Array(W * H * 3),
      U = new Float32Array(W * H * 3)
    for (let j = 0; j < n; j++) {
      const i = list[j],
        x = i % w,
        C = (Math.floor(i / w) >> 1) * W + (x >> 1)
      if (O[C])
        for (let s = 0; s < 3; s++)
          F[C * 3 + s] +=
            rhs[i * 3 + s] -
            (u[nb[j * 4] * 3 + s] +
              u[nb[j * 4 + 1] * 3 + s] +
              u[nb[j * 4 + 2] * 3 + s] +
              u[nb[j * 4 + 3] * 3 + s] -
              (4 + pull) * u[i * 3 + s])
    }
    settle(U, F, O, W, H, pull * 4, 1)
    for (let j = 0; j < n; j++) {
      const i = list[j],
        x = i % w,
        y = (i - x) / w,
        X = x >> 1,
        Y = y >> 1,
        X1 = clamp(x & 1 ? X + 1 : X - 1, 0, W - 1),
        Y1 = clamp(y & 1 ? Y + 1 : Y - 1, 0, H - 1),
        a = (Y * W + X) * 3,
        b = (Y * W + X1) * 3,
        c = (Y1 * W + X) * 3,
        d = (Y1 * W + X1) * 3
      for (let s = 0; s < 3; s++) u[i * 3 + s] += (U[a + s] * 9 + U[b + s] * 3 + U[c + s] * 3 + U[d + s]) / 16
    }
    relax(2)
  }
}

export interface FillOpts {
  seed?: number
  /** where it may copy from (128 and up). Everywhere outside the hole when left out. */ allow?: Uint8Array
  /** 0 to 1: how much copied parts change their light and color to fit in. */ adapt?: number
  /** a first guess: copy from this far away */ from?: [number, number]
}
/** Fill a hole with content made from the rest of the picture, so lines and textures carry on. Give it a crop with enough around the hole. */
export function contentFill(px: Uint8ClampedArray, w: number, h: number, hole: Uint8Array, o: FillOpts = {}): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px),
    hb = boxOf(hole, w, h, 12)
  if (!hb) return out
  const big = Math.max(hb[2] - hb[0], hb[3] - hb[1]),
    m = Math.max(72, Math.round(big * 1.3)) + (o.from ? Math.max(Math.abs(o.from[0]), Math.abs(o.from[1])) : 0),
    bx = widen(hb, m, w, h)
  if (o.allow) {
    const a = boxOf(o.allow, w, h, 128)
    if (a)
      for (let i = 0; i < 2; i++) {
        bx[i] = Math.min(bx[i], Math.max(0, a[i] - 4))
        bx[i + 2] = Math.max(bx[i + 2], Math.min(i ? h : w, a[i + 2] + 4))
      }
  }
  const cw = bx[2] - bx[0],
    ch = bx[3] - bx[1],
    n = cw * ch,
    P = cut(px, w, bx, 4),
    M = cut(hole, w, bx, 1),
    A = o.allow ? cut(o.allow, w, bx, 1) : null
  // the hole reaches a little over its border, so the soft edge of what's being removed goes too
  const far = nearest(i => M[i] >= 128, cw, ch, false).d2,
    H = new Uint8Array(n),
    bad = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (M[i] >= 12 || far[i] <= 4 || (!P[i * 4 + 3] && far[i] < 100)) H[i] = 1
    if (H[i] || P[i * 4 + 3] < 250 || (A && A[i] < 128)) bad[i] = 1
  }
  const filled = n > 2.4e6 ? large(P, H, bad, cw, ch, o) : synth(P, H, bad, cw, ch, o)
  for (let i = 0; i < n; i++)
    if (H[i]) {
      const k = Math.max(M[i] >= 128 ? 1 : M[i] / 128, far[i] <= 1 ? 0.75 : far[i] <= 2 ? 0.5 : far[i] <= 4 ? 0.25 : 0),
        q = i * 4
      if (!k) continue
      const a = P[q + 3] / 255,
        t = k + a * (1 - k)
      for (let s = 0; s < 3; s++) P[q + s] += ((filled[i * 3 + s] - P[q + s]) * k) / t
      P[q + 3] = t * 255
    }
  paste(out, w, bx, P, 4)
  return out
}
/** Where each pixel was copied from, and how much light and color were added. */
interface Found {
  at?: Int32Array
  u?: Float32Array
}
/** Very big areas are worked out on a smaller copy. The places found there are then copied from at full size, so the detail stays. */
function large(P: Uint8ClampedArray, H: Uint8Array, bad: Uint8Array, w: number, h: number, o: FillOpts): Uint8ClampedArray {
  const s = Math.sqrt(1.3e6 / (w * h)),
    W = Math.round(w * s),
    G = Math.round(h * s),
    some = (a: Uint8Array) => {
      const b = new Uint8Array(W * G)
      for (let y = 0, i = 0; y < h; y++) {
        const r = Math.min(G - 1, Math.floor((y * G) / h)) * W
        for (let x = 0; x < w; x++, i++) if (a[i]) b[r + Math.min(W - 1, Math.floor((x * W) / w))] = 1
      }
      return b
    }
  const h2 = some(H),
    f: Found = {},
    small = synth(shrinkPx(P, w, h, W, G), h2, some(bad), W, G, { ...o, from: o.from && [o.from[0] * s, o.from[1] * s] }, f),
    out = new Uint8ClampedArray(w * h * 3),
    fx = w / W,
    fy = h / G
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      if (!H[i]) continue
      const X = Math.min(W - 1, Math.floor(x / fx)),
        Y = Math.min(G - 1, Math.floor(y / fy)),
        j = Y * W + X,
        t = f.at ? f.at[j] : -1
      let from = -1
      if (t >= 0) {
        const dx = (t % W) - X,
          dy = Math.floor(t / W) - Y,
          a = x + Math.round(dx * fx),
          b = y + Math.round(dy * fy)
        if (a >= 0 && b >= 0 && a < w && b < h && !bad[b * w + a]) from = (b * w + a) * 4
        // light runs smoothly inside a piece, but not from one piece to the next
        const px = (x + 0.5) / fx - 0.5 - X,
          py = (y + 0.5) / fy - 0.5 - Y,
          nx = px < 0 ? -1 : 1,
          ny = py < 0 ? -1 : 1,
          ax = Math.abs(px),
          ay = Math.abs(py)
        let k = 0,
          r = 0,
          g = 0,
          c = 0
        for (let q = 0; q < 4; q++) {
          const u = X + (q & 1 ? nx : 0),
            v = Y + (q & 2 ? ny : 0)
          if (u < 0 || v < 0 || u >= W || v >= G) continue
          const e = v * W + u
          if (!h2[e] || f.at![e] - e !== t - j) continue
          const m = (q & 1 ? ax : 1 - ax) * (q & 2 ? ay : 1 - ay)
          k += m
          r += f.u![e * 3] * m
          g += f.u![e * 3 + 1] * m
          c += f.u![e * 3 + 2] * m
        }
        if (from >= 0) {
          out[i * 3] = P[from] + r / k
          out[i * 3 + 1] = P[from + 1] + g / k
          out[i * 3 + 2] = P[from + 2] + c / k
        }
      }
      if (from < 0) {
        out[i * 3] = small[j * 3]
        out[i * 3 + 1] = small[j * 3 + 1]
        out[i * 3 + 2] = small[j * 3 + 2]
      }
    }
  return out
}
/** Works out colors for the flagged pixels: three bytes a pixel. */
function synth(P: Uint8ClampedArray, H: Uint8Array, bad: Uint8Array, w: number, h: number, o: FillOpts, found?: Found): Uint8ClampedArray {
  const n = w * h,
    rand = rng(o.seed ?? 1),
    I = new Uint8Array(n * 4),
    out = new Uint8ClampedArray(n * 3)
  for (let i = 0; i < n; i++)
    if (!H[i]) {
      I[i * 4] = P[i * 4]
      I[i * 4 + 1] = P[i * 4 + 1]
      I[i * 4 + 2] = P[i * 4 + 2]
    }
  // how rough each spot is, so smooth areas don't creep into textured ones
  {
    const g = new Float32Array(n),
      c = new Float32Array(n),
      Y = (i: number) => I[i * 4] * 0.3 + I[i * 4 + 1] * 0.59 + I[i * 4 + 2] * 0.11
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++)
        if (!H[i]) {
          let e = 0,
            k = 0
          const v = Y(i)
          if (x + 1 < w && !H[i + 1]) {
            e += Math.abs(v - Y(i + 1))
            k++
          }
          if (y + 1 < h && !H[i + w]) {
            e += Math.abs(v - Y(i + w))
            k++
          }
          if (k) {
            g[i] = e / k
            c[i] = 1
          }
        }
    soften(g, w, h, 4)
    soften(c, w, h, 4)
    for (let i = 0; i < n; i++) if (!H[i] && c[i]) I[i * 4 + 3] = Math.min(255, (g[i] / c[i]) * 5)
  }
  // go down in size until the hole is only a few pixels deep
  const depth = nearest(i => !H[i], w, h, false).d2
  let deep = 0
  for (let i = 0; i < n; i++) if (depth[i] > deep && depth[i] < 1e12) deep = depth[i]
  deep = Math.sqrt(deep)
  const raw = [{ I, hole: H, bad, w, h }]
  for (;;) {
    const t = raw[raw.length - 1]
    if (deep / 2 ** (raw.length - 1) <= 4.5 || Math.min(t.w, t.h) < 64) break
    const s = halve(t.I, t.hole, t.bad, t.w, t.h),
      c = count(s.bad, s.w, s.h)
    let k = 0
    for (let i = 0; i < c.length; i++) if (!c[i]) k++
    if (k < 60) break
    raw.push(s)
  }
  const base = raw.map(level),
    acc = new Float32Array(n * 4),
    wt = new Float32Array(n)
  while (base.length && !base[base.length - 1].ok.includes(1)) base.pop()
  if (!base.length || !base[0].ok.includes(1)) return plain(P, H, w, h)
  const top = base.length - 1,
    fresh = (l: number): Level => ({
      ...base[l],
      I: raw[l].I.slice(),
      nn: new Int32Array(raw[l].w * raw[l].h).fill(-1),
      co: new Float32Array(raw[l].w * raw[l].h),
    })
  const work = (L: Level, l: number, first: boolean) => {
    const load = L.T.length,
      wide = Math.max(L.w, L.h),
      rounds = first ? 12 : load < 6e3 ? 8 : load < 2e4 ? 6 : load < 6e4 ? 4 : load < 12e4 && L.w * L.h < 7e5 ? 2 : 1
    for (let k = 0; k < rounds; k++) {
      sweep(L, rand, (k & 1) === 1, first ? wide : load > 5e4 ? 4 : k < 2 ? Math.min(48, wide >> 3) : 8)
      const c = vote(L, acc, wt, k < rounds - 2 ? 1 : 2)
      if (k > 2 && c < 0.25) break
    }
    return L
  }
  const down = (L: Level, l: number, to: number) => {
    while (l > to) {
      l--
      const N = fresh(l)
      rise(L, N)
      vote(N, acc, wt, 2)
      L = work(N, l, false)
    }
    return L
  }
  let L: Level,
    l = top
  if (o.from) {
    L = fresh(top)
    const dx = Math.round(o.from[0] / 2 ** top),
      dy = Math.round(o.from[1] / 2 ** top),
      any = L.ok.indexOf(1)
    for (const t of L.T) {
      const x = (t % L.w) + dx,
        y = Math.floor(t / L.w) + dy,
        s = y * L.w + x
      L.nn[t] = x >= R && y >= R && x < L.w - R && y < L.h - R && L.ok[s] ? s : any
      if (L.hole[t]) for (let c = 0; c < 4; c++) L.I[t * 4 + c] = L.I[L.nn[t] * 4 + c]
    }
    vote(L, acc, wt, 1)
    work(L, top, false)
  } else {
    // several first guesses at several sizes are worked out a bit, and the one that ends up fitting best goes on
    let judge = top
    while (judge > 0 && base[judge - 1].T.length < 4000) judge--
    let best = Infinity
    L = base[top]
    for (let k = 0; k < 6; k++) {
      const at = top - (k >> 1)
      if (at < judge || (base[at].T.length > 4000 && at < top)) break
      const N = fresh(at)
      guess(N, !(k & 1), rand, (o.seed ?? 1) === 1 ? 0 : 9000)
      vote(N, acc, wt, 1)
      const M = down(work(N, at, true), at, judge)
      let e = 0,
        m = 0
      for (const t of M.T) {
        e += Math.sqrt(M.co[t]) * M.conf[t]
        m += M.conf[t]
      }
      e *= (1 + ((o.seed ?? 1) === 1 ? 0 : (rand() % 100) / 1200)) / m
      if (e < best) {
        best = e
        L = M
      }
    }
    l = judge
  }
  L = down(L, l, 0)
  return stitch(L, o.adapt ?? 0.7, out, found)
}
const soften = (f: Float32Array, w: number, h: number, r: number) => {
  const t = new Float32Array(f.length)
  for (let y = 0; y < h; y++) {
    let s = 0
    const p = y * w
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += f[p + x + r]
      if (x - r - 1 >= 0) s -= f[p + x - r - 1]
      if (x >= 0) t[p + x] = s
    }
  }
  const c = new Float64Array(w)
  for (let y = -r; y < h; y++) {
    if (y + r < h) for (let x = 0; x < w; x++) c[x] += t[(y + r) * w + x]
    if (y - r - 1 >= 0) for (let x = 0; x < w; x++) c[x] -= t[(y - r - 1) * w + x]
    if (y >= 0) for (let x = 0; x < w; x++) f[y * w + x] = c[x]
  }
}
/** Nothing to copy from: just carry the colors around the hole across it. */
function plain(P: Uint8ClampedArray, H: Uint8Array, w: number, h: number) {
  const u = new Float32Array(w * h * 3),
    k = new Uint8Array(w * h),
    out = new Uint8ClampedArray(u.length)
  for (let i = 0; i < k.length; i++) {
    k[i] = H[i] ? 0 : P[i * 4 + 3] ? 1 : 2
    if (k[i] === 1) for (let s = 0; s < 3; s++) u[i * 3 + s] = P[i * 4 + s]
  }
  membrane(u, k, w, h)
  out.set(u)
  return out
}

/** The last step: each pixel is copied from one place, so nothing gets blurry. Borders between pieces are moved to where they show least, then light and color are evened out across them. */
function stitch(L: Level, adapt: number, out: Uint8ClampedArray, found?: Found): Uint8ClampedArray {
  const { w, h, I, hole, bad, T, nn } = L,
    n = w * h,
    at = new Int32Array(n).fill(-1),
    list: number[] = [],
    V = I.slice()
  for (const t of T) if (hole[t]) at[t] = nn[t]
  for (let i = 0; i < n; i++) {
    if (!hole[i]) continue
    list.push(i)
    if (at[i] < 0) {
      const x = i % w,
        y = (i - x) / w,
        t = clamp(y, R, h - 1 - R) * w + clamp(x, R, w - 1 - R)
      at[i] = nn[t] >= 0 ? nn[t] + i - t : -1
    }
  }
  const D = [-1, 1, -w, w]
  /** what it costs when neighbors i and i+d take from s and from t */
  const cost = (i: number, s: number, x: number): number => {
    let e = 0
    const p = i * 4,
      q = s * 4,
      r = V[p] - I[q],
      g = V[p + 1] - I[q + 1],
      b = V[p + 2] - I[q + 2]
    e = (r * r + g * g + b * b) * 0.35
    for (let k = 0; k < 4; k++) {
      const d = D[k],
        j = i + d
      if (k < 2 ? (k ? x === w - 1 : !x) : j < 0 || j >= n) continue
      const u = s + d,
        a = hole[j] ? at[j] : j
      if (a === u) continue
      if (u < 0 || u >= n || bad[u]) {
        e += 3000
        continue
      }
      const A = a * 4,
        U = u * 4
      let m = (I[A] - I[U]) ** 2 + (I[A + 1] - I[U + 1]) ** 2 + (I[A + 2] - I[U + 2]) ** 2
      const B = a - d
      if (hole[j] && B >= 0 && B < n && !bad[B]) {
        const C = B * 4
        m += (I[C] - I[q]) ** 2 + (I[C + 1] - I[q + 1]) ** 2 + (I[C + 2] - I[q + 2]) ** 2
      } else m *= 2
      e += m + 30
    }
    return e
  }
  for (let round = 0; round < 6; round++) {
    let moved = 0
    for (let k = 0; k < list.length; k++) {
      const i = list[round & 1 ? list.length - 1 - k : k],
        x = i % w
      if (at[i] < 0) continue
      let best = -1,
        s = at[i]
      for (let z = 0; z < 4; z++) {
        const d = D[z],
          j = i + d
        if (z < 2 ? (z ? x === w - 1 : !x) : j < 0 || j >= n) continue
        if (!hole[j] || at[j] < 0) continue
        const c = at[j] - d
        if (c === at[i] || c < 0 || c >= n || bad[c]) continue
        if (best < 0) best = cost(i, at[i], x)
        const e = cost(i, c, x)
        if (e < best) {
          best = e
          s = c
        }
      }
      if (s !== at[i]) {
        at[i] = s
        moved++
      }
    }
    if (moved < list.length * 0.002) break
  }
  // even out: the steps between neighbors should be the ones seen where each was copied from. A very big step is a real edge and stays.
  const STEP = [0, 0, 0]
  const u = new Float32Array(n * 3),
    rhs = new Float32Array(n * 3),
    J = (i: number) => (hole[i] ? at[i] : i)
  for (const i of list) {
    const s = at[i],
      x = i % w
    if (s < 0) continue
    for (let k = 0; k < 4; k++) {
      const d = D[k],
        j = i + d
      if (k < 2 ? (k ? x === w - 1 : !x) : j < 0 || j >= n) continue
      const a = J(j),
        b = s + d
      if (a === b || a < 0) continue
      const c = a - d,
        okb = b >= 0 && b < n && !bad[b],
        okc = hole[j] && c >= 0 && c < n && !bad[c]
      let m = 0
      for (let z = 0; z < 3; z++) {
        const now = I[a * 4 + z] - I[s * 4 + z],
          g1 = I[b * 4 + z] - I[s * 4 + z],
          g2 = I[a * 4 + z] - I[c * 4 + z],
          g = (STEP[z] = (okb && okc ? (g1 + g2) / 2 : okb ? g1 : okc ? g2 : 0) - now)
        m += g * g
      }
      const f = m < 1200 ? 1 : (1200 / m) ** 1.4
      for (let z = 0; z < 3; z++) rhs[i * 3 + z] += STEP[z] * f
    }
  }
  settle(u, rhs, hole, w, h, 0.4 * (1 - clamp(adapt)) ** 6, 3)
  if (found) {
    found.at = at
    found.u = u
  }
  for (const i of list) for (let z = 0; z < 3; z++) out[i * 3 + z] = at[i] < 0 ? V[i * 4 + z] : I[at[i] * 4 + z] + u[i * 3 + z]
  return out
}

const fade = (sel: Uint8Array, w: number, h: number) => {
  const c = new Uint8Array(sel),
    b = boxOf(sel, w, h)
  if (b)
    for (let y = b[1]; y < b[3]; y++)
      for (let x = b[0]; x < b[2]; x++) {
        const i = y * w + x
        if (!sel[i]) continue
        const l = x ? sel[i - 1] : 255,
          r = x < w - 1 ? sel[i + 1] : 255,
          t = y ? sel[i - w] : 255,
          d = y < h - 1 ? sel[i + w] : 255,
          m = (l + r + t + d) / 4
        if (m < sel[i]) c[i] = (m + sel[i]) / 2
      }
  return c
}
const moved = (a: Bytes, w: number, h: number, dx: number, dy: number) => {
  const o = new Uint8Array(w * h)
  for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) {
    const x0 = Math.max(0, dx),
      x1 = Math.min(w, w + dx)
    if (x1 > x0) o.set(a.subarray((y - dy) * w + x0 - dx, (y - dy) * w + x1 - dx), y * w + x0)
  }
  return o
}
/**
 * The Patch tool. `source`: the selected area is repaired with what lies dx, dy away. `destination`: the selected area is copied to dx, dy away.
 * `content`: like source, but the edges are rebuilt so lines meet.
 */
export function patchFrom(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  sel: Uint8Array,
  dx: number,
  dy: number,
  mode: 'source' | 'destination' | 'content' = 'source',
  o: { diffuse?: number; adapt?: number; seed?: number } = {},
): Uint8ClampedArray {
  dx = Math.round(dx)
  dy = Math.round(dy)
  if (mode === 'source') return healFrom(px, w, h, fade(sel, w, h), dx, dy, o)
  if (mode === 'destination') return healFrom(px, w, h, fade(moved(sel, w, h, dx, dy), w, h), -dx, -dy, o)
  const size = boxOf(sel, w, h)
  if (!size) return new Uint8ClampedArray(px)
  const near = grow(moved(sel, w, h, dx, dy), w, h, 12)
  return contentFill(px, w, h, sel, { from: [dx, dy], allow: near, adapt: o.adapt, seed: o.seed })
}
/**
 * Where a loose selection shows the thing itself and not what's around it. `back` is the same place without the thing.
 * Whatever looks like `back` and can be reached from the border doesn't belong. Null when that can't be told apart. Colors at the soft edge are cleaned.
 */
function matte(px: Uint8ClampedArray, back: Uint8ClampedArray, sel: Uint8Array, w: number, h: number): Uint8Array | null {
  const n = w * h,
    d = new Float32Array(n),
    all: number[] = [],
    rim: number[] = []
  let area = 0
  for (let i = 0; i < n; i++)
    if (sel[i]) {
      const p = i * 4
      d[i] = Math.sqrt((px[p] - back[p]) ** 2 + (px[p + 1] - back[p + 1]) ** 2 + (px[p + 2] - back[p + 2]) ** 2)
      area++
    }
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      if (sel[i] && (!x || !y || x === w - 1 || y === h - 1 || !sel[i - 1] || !sel[i + 1] || !sel[i - w] || !sel[i + w])) {
        rim.push(i)
        all.push(d[i])
      }
  if (rim.length < 8) return null
  all.sort((a, b) => a - b)
  const calm = all[all.length >> 1],
    lo = Math.max(9, calm * 1.6)
  if (calm > 16) return null
  const out = new Uint8Array(n),
    stack = rim.filter(i => d[i] < lo)
  if (stack.length < rim.length * 0.55) return null
  for (const i of stack) out[i] = 1
  let cleared = stack.length
  while (stack.length) {
    const i = stack.pop()!,
      x = i % w
    for (let k = 0; k < 4; k++) {
      if (k < 2 ? (k ? x === w - 1 : !x) : false) continue
      const j = i + [-1, 1, -w, w][k]
      if (j < 0 || j >= n || !sel[j] || out[j] || d[j] >= lo) continue
      out[j] = 1
      cleared++
      stack.push(j)
    }
  }
  if (cleared > area * 0.97) return null
  // a second look: spots and gaps that have the color of the cleared pixels close by go too
  const near = new Float32Array(n * 4)
  for (let i = 0; i < n; i++)
    if (out[i] || !sel[i]) {
      near[i * 4 + 3] = 1
      for (let s = 0; s < 3; s++) near[i * 4 + s] = px[i * 4 + s]
    }
  blur(near, w, h, 5, 4)
  for (let i = 0; i < n; i++) {
    const p = i * 4,
      k = near[p + 3]
    if (
      sel[i] &&
      !out[i] &&
      k > 0.06 &&
      Math.hypot(px[p] - near[p] / k, px[p + 1] - near[p + 1] / k, px[p + 2] - near[p + 2] / k) < lo * 1.7
    )
      out[i] = 1
  }
  const hard = new Uint8Array(n)
  for (let i = 0; i < n; i++) hard[i] = sel[i] && !out[i] ? 255 : 0
  const keep = big(smooth(hard, w, h, 2.5), w, h),
    deep = nearest(i => keep[i] < 128, w, h, false).d2,
    inn = nearest(i => deep[i] > 6, w, h).at
  for (let i = 0; i < n; i++) {
    if (!keep[i]) {
      out[i] = 0
      continue
    }
    if (deep[i] > 6 || inn[i] < 0) {
      out[i] = 255
      continue
    }
    // at the edge: how far the color has gone from what's behind to the thing's own
    const p = i * 4,
      q = inn[i] * 4
    let a = 0,
      b = 0
    for (let s = 0; s < 3; s++) {
      const f = px[q + s] - back[p + s]
      a += (px[p + s] - back[p + s]) * f
      b += f * f
    }
    const k = b < 300 ? keep[i] / 255 : Math.min(keep[i] / 128, clamp(a / b))
    out[i] = k * 255
    if (k > 0.05)
      for (let s = 0; s < 3; s++) px[p + s] = clamp(back[p + s] + (px[p + s] - back[p + s]) / k, 0, 255) * k + px[q + s] * (1 - k)
  }
  return out
}
/** Drop the specks: only parts at least a twentieth as big as the biggest stay. */
function big(a: Uint8Array, w: number, h: number): Uint8Array {
  const id = new Int32Array(a.length),
    size = [0]
  for (let i = 0; i < a.length; i++) {
    if (a[i] < 64 || id[i]) continue
    const k = size.length,
      st = [i]
    id[i] = k
    let n = 0
    while (st.length) {
      const j = st.pop()!,
        x = j % w
      n++
      for (const q of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w])
        if (q >= 0 && q < w * h && !id[q] && a[q] >= 64) {
          id[q] = k
          st.push(q)
        }
    }
    size.push(n)
  }
  const lim = Math.max(...size) / 20
  for (let i = 0; i < a.length; i++)
    if (
      a[i] &&
      size[id[i]] < lim &&
      (id[i] ||
        (a[i] < 64 &&
          !(
            (i > 0 && size[id[i - 1]] >= lim) ||
            (i + 1 < a.length && size[id[i + 1]] >= lim) ||
            (i >= w && size[id[i - w]] >= lim) ||
            (i + w < a.length && size[id[i + w]] >= lim)
          )))
    )
      a[i] = 0
  return a
}
/** Move the selected part. What it leaves behind is filled in, and its edges blend into the new place. A loose selection is fine. With `keep`, the original stays too. */
export function moveContent(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  sel: Uint8Array,
  dx: number,
  dy: number,
  o: { keep?: boolean; adapt?: number; seed?: number } = {},
): Uint8ClampedArray {
  dx = Math.round(dx)
  dy = Math.round(dy)
  const filled = contentFill(px, w, h, sel, o),
    out = o.keep ? new Uint8ClampedArray(px) : filled.slice(),
    b = boxOf(sel, w, h)
  if (!b) return out
  const c = widen(b, 9, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    own = cut(px, w, c, 4),
    part = cut(sel, w, c, 1),
    m = matte(own, cut(filled, w, c, 4), part, cw, ch),
    size = Math.sqrt((b[2] - b[0]) * (b[3] - b[1]))
  // the place it goes to, as a window of the same size that may hang over the edge
  const under = shifted(out, w, h, c, dx, dy),
    done = m ? under : heal(under, own, fade(part, cw, ch), cw, ch, { diffuse: 5, reach: Math.max(3, size * 0.12 * (o.adapt ?? 0.7)) })
  if (m)
    for (let i = 0; i < m.length; i++)
      if (m[i]) {
        const k = m[i] / 255,
          p = i * 4
        for (let s = 0; s < 3; s++) done[p + s] += (own[p + s] - done[p + s]) * k
        done[p + 3] += (255 - done[p + 3]) * k
      }
  for (let y = 0; y < ch; y++) {
    const Y = y + c[1] + dy
    if (Y < 0 || Y >= h) continue
    const x0 = Math.max(0, c[0] + dx),
      x1 = Math.min(w, c[2] + dx)
    if (x1 > x0) {
      const s = (y * cw + x0 - c[0] - dx) * 4
      out.set(done.subarray(s, s + (x1 - x0) * 4), (Y * w + x0) * 4)
    }
  }
  return out
}
