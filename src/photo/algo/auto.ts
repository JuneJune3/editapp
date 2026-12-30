import { blur, type Bytes, clamp, gray, shrinkPx } from './num'
/** Measuring and combining whole pictures: automatic levels, straightening, lining up, stacking. */

export interface Levels {
  black: [number, number, number]
  white: [number, number, number]
  /** gamma per channel, 1 changes nothing */ mid: [number, number, number]
}
/** Where black and white should sit so the picture uses the whole range. `clip` is the share that may get lost at each end. The middles make grays neutral again. */
export function levels(px: Bytes, o: { clip?: number; perChannel?: boolean } = {}): Levels {
  const H = [new Float64Array(256), new Float64Array(256), new Float64Array(256)]
  let n = 0
  const step = Math.max(1, Math.floor(px.length / 4 / 2e6))
  for (let i = 0; i < px.length; i += 4 * step) {
    const a = px[i + 3]
    if (a < 8) continue
    H[0][px[i]] += a
    H[1][px[i + 1]] += a
    H[2][px[i + 2]] += a
    n += a
  }
  const black: [number, number, number] = [0, 0, 0],
    white: [number, number, number] = [255, 255, 255],
    mid: [number, number, number] = [1, 1, 1]
  if (!n) return { black, white, mid }
  const clip = clamp(o.clip ?? 0.001, 0, 0.2) * n,
    end = (h: Float64Array, up: boolean) => {
      let s = 0
      for (let k = 0; k < 256; k++) {
        const v = up ? k : 255 - k
        s += h[v]
        if (s > clip) return v
      }
      return up ? 0 : 255
    }
  for (let c = 0; c < 3; c++) {
    black[c] = end(H[c], true)
    white[c] = end(H[c], false)
  }
  if (!o.perChannel) {
    black.fill(Math.min(...black))
    white.fill(Math.max(...white))
  }
  for (let c = 0; c < 3; c++)
    if (white[c] - black[c] < 4) {
      black[c] = Math.max(0, Math.min(black[c], 251))
      white[c] = Math.min(255, black[c] + 4)
    }
  // the middles: colors that are nearly gray after the stretch are averaged, and each channel is bent to meet their brightness
  const m = [0, 0, 0]
  let k = 0
  const at = (v: number, c: number) => clamp((v - black[c]) / (white[c] - black[c]))
  for (let i = 0; i < px.length; i += 4 * step) {
    if (px[i + 3] < 128) continue
    const r = at(px[i], 0),
      g = at(px[i + 1], 1),
      b = at(px[i + 2], 2),
      hi = Math.max(r, g, b),
      lo = Math.min(r, g, b)
    if (hi < 0.15 || lo > 0.92) continue
    const t = 1 - (hi - lo) / 0.35
    if (t > 0) {
      m[0] += r * t
      m[1] += g * t
      m[2] += b * t
      k += t
    }
  }
  if (k > (n / 255 / step) * 0.002) {
    const g = (m[0] + m[1] + m[2]) / 3 / k
    if (g > 0.03 && g < 0.97) for (let c = 0; c < 3; c++) mid[c] = clamp(Math.log(clamp(m[c] / k, 0.01, 0.99)) / Math.log(g), 0.6, 1.7)
  }
  return { black, white, mid }
}
/** Gray, small enough to work on quickly. Gives the size it ended up with. */
function little(px: Bytes, w: number, h: number, max: number) {
  const s = Math.min(1, max / Math.max(w, h)),
    W = Math.max(1, Math.round(w * s)),
    H = Math.max(1, Math.round(h * s))
  return { g: gray(shrinkPx(px, w, h, W, H)), w: W, h: H, s }
}

/** How far the picture is tilted, in degrees: above zero when the horizon drops toward the right. Turn the picture back by that much. 0 when there's no clear line. */
export function straighten(px: Bytes, w: number, h: number): number {
  const { g, w: W, h: H } = little(px, w, h, 720)
  if (W < 16 || H < 16) return 0
  blur(g, W, H, 1)
  // edges that run almost level or almost upright, with their exact direction
  const X: number[] = [],
    Y: number[] = [],
    T: number[] = [],
    K: number[] = [],
    V: number[] = [],
    lim = 20,
    mags: number[] = []
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x,
        gx = (g[i + 1] - g[i - 1]) * 2 + g[i + 1 - W] - g[i - 1 - W] + g[i + 1 + W] - g[i - 1 + W],
        gy = (g[i + W] - g[i - W]) * 2 + g[i + W - 1] - g[i - W - 1] + g[i + W + 1] - g[i - W + 1],
        m = Math.hypot(gx, gy)
      if (m < 10) continue
      const up = Math.abs(gx) > Math.abs(gy),
        t = Math.atan(up ? gy / gx : -gx / gy) * 57.2958
      if (Math.abs(t) > lim) continue
      X.push(x - W / 2)
      Y.push(y - H / 2)
      T.push(t)
      K.push(Math.min(m, 160) * (up ? (gx > 0 ? 1 : -1) : gy > 0 ? 1 : -1))
      V.push(up ? 1 : 0)
      mags.push(Math.min(m, 160))
    }
  const n = X.length
  if (n < 60) return 0
  const D = Math.ceil(Math.hypot(W, H)) + 4,
    a = new Float32Array(D * 2),
    b = new Float32Array(D * 2)
  // pixels on one straight line fall together when looked at along it: the angle where they pile up most is the tilt
  const score = (deg: number, wide: number) => {
    a.fill(0)
    b.fill(0)
    const r = deg / 57.2958,
      c = Math.cos(r),
      s = Math.sin(r)
    for (let i = 0; i < n; i++) {
      const e = T[i] - deg
      if (e > wide * 2.5 || e < -wide * 2.5) continue
      const k = K[i] * Math.exp((-e * e) / (2 * wide * wide)),
        p = (V[i] ? X[i] * c + Y[i] * s : Y[i] * c - X[i] * s) + D,
        j = Math.floor(p),
        f = p - j,
        t = V[i] ? b : a
      t[j] += k * (1 - f)
      t[j + 1] += k * f
    }
    let A = 0,
      B = 0
    for (let i = 0; i < D * 2; i++) {
      A += a[i] * a[i]
      B += b[i] * b[i]
    }
    return [A, B]
  }
  const all: number[][] = [],
    S: number[] = []
  for (let t = -lim + 1; t <= lim - 1; t += 0.5) all.push([t, ...score(t, 1.5)])
  // level lines say more than upright ones, which often only lean because of perspective
  const lean = (t: number) => Math.exp((-t * t) / 700)
  for (const q of all) S.push((q[1] + q[2] * 0.35) * lean(q[0]))
  let at = 0
  S.forEach((v, i) => {
    if (v > S[at]) at = i
  })
  const sorted = [...S].sort((p, q) => p - q),
    usual = sorted[sorted.length >> 1]
  // sure enough? A long line must stand out against all other directions
  let best = all[at][0],
    bv = 0
  const val = (t: number) => {
    const q = score(t, 0.8)
    return q[0] + q[1] * 0.35
  }
  bv = val(best)
  for (const st of [0.2, 0.05]) {
    const c = best
    for (let k = -4; k <= 4; k++) {
      const v = val(c + k * st)
      if (v > bv) {
        bv = v
        best = c + k * st
      }
    }
  }
  val(best)
  let line = 0
  for (let i = 0; i < D * 2; i++)
    line = Math.max(
      line,
      Math.abs(a[i]) + Math.abs(a[Math.min(D * 2 - 1, i + 1)]),
      (Math.abs(b[i]) + Math.abs(b[Math.min(D * 2 - 1, i + 1)])) * 0.8,
    )
  mags.sort((p, q) => p - q)
  const typical = Math.max(24, mags[Math.floor(n * 0.6)]),
    long = line / typical / Math.min(W, H)
  const peak = S[at] / (usual || 1)
  if (peak < 4 || long < (peak > 10 ? 0.06 : 0.25) || Math.abs(best) > 12) return 0
  return Math.abs(best) < 0.04 ? 0 : Math.round(best * 100) / 100
}

export interface Align {
  /** move the picture by this much, after turning (degrees, clockwise) and scaling it around the middle */ dx: number
  dy: number
  angle: number
  scale: number
  /** 0 to 1: how well they match then */ score: number
  /** the same as a, b, c, d, e, f for canvas setTransform */ m: [number, number, number, number, number, number]
}
/** How `b` has to be placed to sit exactly on `a`. Both are the same size; clear parts are left out. Finds shifts, small turns and small zooms. */
export function alignLayers(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number): Align {
  // details only: slow changes in light are taken out, so different exposures match too
  interface Lv {
    w: number
    h: number
    a: Float32Array
    b: Float32Array
    ka: Uint8Array
    kb: Uint8Array
  }
  const make = (max: number): Lv => {
    const s = Math.min(1, max / Math.max(w, h)),
      W = Math.max(4, Math.round(w * s)),
      H = Math.max(4, Math.round(h * s)),
      one = (p: Uint8ClampedArray) => {
        const q = shrinkPx(p, w, h, W, H),
          g = gray(q),
          k = new Uint8Array(W * H)
        let any = 0,
          sum = 0
        for (let i = 0; i < k.length; i++)
          if (q[i * 4 + 3] > 200) {
            k[i] = 1
            any++
            sum += g[i]
          }
        const mean = any ? sum / any : 0
        for (let i = 0; i < k.length; i++) if (!k[i]) g[i] = mean
        blur(g, W, H, 0.7)
        const l = blur(g.slice(), W, H, Math.max(3, Math.max(W, H) / 14))
        let v = 0
        for (let i = 0; i < g.length; i++) {
          g[i] -= l[i]
          v += g[i] * g[i]
        }
        const f = 1 / (Math.sqrt(v / g.length) + 0.5)
        for (let i = 0; i < g.length; i++) g[i] = clamp(g[i] * f, -4, 4)
        return { g, k }
      },
      A = one(a),
      B = one(b)
    return { w: W, h: H, a: A.g, b: B.g, ka: A.k, kb: B.k }
  }
  const sizes = [64, 160, 400, 1000].filter((s, i, l) => !i || Math.max(w, h) > l[i - 1]),
    first = make(sizes[0])
  /** how well a's pixels match b at the place [p, q, x, y] sends them to: q' = c + [p -q; q p](v - c) + [x, y] */
  const match = (L: Lv, P: number[], step: number) => {
    const { w: W, h: H } = L,
      cx = W / 2,
      cy = H / 2
    let ab = 0,
      aa = 0,
      bb = 0,
      n = 0,
      all = 0
    for (let y = step >> 1; y < H; y += step)
      for (let x = step >> 1; x < W; x += step) {
        const i = y * W + x
        if (!L.ka[i]) continue
        all++
        const u = x + 0.5 - cx,
          v = y + 0.5 - cy,
          X = Math.round(cx + P[0] * u - P[1] * v + P[2] - 0.5),
          Y = Math.round(cy + P[1] * u + P[0] * v + P[3] - 0.5)
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue
        const j = Y * W + X
        if (!L.kb[j]) continue
        const s = L.a[i],
          t = L.b[j]
        ab += s * t
        aa += s * s
        bb += t * t
        n++
      }
    return n < all * 0.25 || n < 20 ? -1 : (ab / Math.sqrt(aa * bb + 1e-9)) * Math.min(1, 0.75 + (n / all) * 0.3)
  }
  const tops: { v: number; P: number[] }[] = [],
    W0 = first.w,
    H0 = first.h,
    rx = Math.round(W0 * 0.45),
    ry = Math.round(H0 * 0.45)
  for (const deg of [0, -4, 4, -8, 8])
    for (const sc of [1, 0.94, 1.065]) {
      if (sc !== 1 && Math.abs(deg) > 4) continue
      const p = Math.cos(deg / 57.2958) * sc,
        q = Math.sin(deg / 57.2958) * sc
      let best = { v: -1, P: [1, 0, 0, 0] }
      for (let y = -ry; y <= ry; y += 2)
        for (let x = -rx; x <= rx; x += 2) {
          const v = match(first, [p, q, x, y], 3)
          if (v > best.v) best = { v, P: [p, q, x, y] }
        }
      const c = best.P
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) {
          const P = [p, q, c[2] + x, c[3] + y],
            v = match(first, P, 1)
          if (v > best.v || (!x && !y)) best = { v, P }
        }
      tops.push(best)
    }
  tops.sort((p, q) => q.v - p.v)
  /** small steps downhill until both lie on each other */
  const tune = (L: Lv, P: number[], rounds: number) => {
    const { w: W, h: H } = L,
      cx = W / 2,
      cy = H / 2,
      R = Math.max(W, H) / 2,
      step = Math.max(1, Math.round(Math.sqrt((W * H) / 9e4)))
    for (let r = 0; r < rounds; r++) {
      const N = new Float64Array(16),
        z = new Float64Array(4)
      let n = 0
      for (let y = 1; y < H - 1; y += step)
        for (let x = 1; x < W - 1; x += step) {
          const i = y * W + x
          if (!L.ka[i]) continue
          const u = x + 0.5 - cx,
            v = y + 0.5 - cy,
            X = cx + P[0] * u - P[1] * v + P[2] - 0.5,
            Y = cy + P[1] * u + P[0] * v + P[3] - 0.5,
            x0 = Math.floor(X),
            y0 = Math.floor(Y)
          if (x0 < 1 || y0 < 1 || x0 >= W - 2 || y0 >= H - 2) continue
          const j = y0 * W + x0
          if (!L.kb[j]) continue
          const fx = X - x0,
            fy = Y - y0,
            B = L.b,
            b00 = B[j],
            b10 = B[j + 1],
            b01 = B[j + W],
            b11 = B[j + W + 1],
            val = (b00 * (1 - fx) + b10 * fx) * (1 - fy) + (b01 * (1 - fx) + b11 * fx) * fy,
            gx = (b10 - b00) * (1 - fy) + (b11 - b01) * fy,
            gy = (b01 - b00) * (1 - fx) + (b11 - b10) * fx,
            e = L.a[i] - val,
            k = 1 / (1 + e * e * 2)
          const J = [(gx * u + gy * v) / R, (gy * u - gx * v) / R, gx, gy]
          for (let s = 0; s < 4; s++) {
            z[s] += J[s] * e * k
            for (let t = s; t < 4; t++) N[s * 4 + t] += J[s] * J[t] * k
          }
          n++
        }
      if (n < 30) return P
      for (let s = 0; s < 4; s++) {
        for (let t = 0; t < s; t++) N[s * 4 + t] = N[t * 4 + s]
        N[s * 5] *= 1.001
        N[s * 5] += 1e-3
      }
      const d = solve4(N, z)
      if (!d) return P
      P = [P[0] + d[0] / R, P[1] + d[1] / R, P[2] + d[2], P[3] + d[3]]
      if (Math.hypot(...d) < 0.003) break
    }
    return P
  }
  let L = first,
    list = tops
      .slice(0, 4)
      .map(t => {
        const P = tune(first, t.P, 25)
        return { v: match(first, P, 1), P }
      })
      .sort((p, q) => q.v - p.v)
  for (let k = 1; k < sizes.length; k++) {
    const N = make(sizes[k]),
      f = N.w / L.w
    L = N
    list = list
      .slice(0, k === 1 ? 3 : 1)
      .map(t => {
        const P = tune(N, [t.P[0], t.P[1], t.P[2] * f, t.P[3] * f], k === 1 ? 20 : 12)
        return { v: match(N, P, 1), P }
      })
      .sort((p, q) => q.v - p.v)
  }
  const { v, P } = list[0],
    sc = P[0] * P[0] + P[1] * P[1],
    scale = 1 / Math.sqrt(sc),
    angle = -Math.atan2(P[1], P[0]) * 57.2958,
    f = w / L.w,
    X = P[2] * f,
    Y = (P[3] * h) / L.h
  if (!(v > 0.12) || scale < 0.7 || scale > 1.4 || Math.abs(angle) > 20)
    return { dx: 0, dy: 0, angle: 0, scale: 1, score: Math.max(0, v || 0), m: [1, 0, 0, 1, 0, 0] }
  // that was where a's pixels are found in b; placing b is the way back
  const p = P[0] / sc,
    q = -P[1] / sc,
    dx = -(p * X - q * Y),
    dy = -(q * X + p * Y)
  return {
    dx,
    dy,
    angle,
    scale,
    score: Math.min(1, v),
    m: [p, q, -q, p, w / 2 + dx - (p * w) / 2 + (q * h) / 2, h / 2 + dy - (q * w) / 2 - (p * h) / 2],
  }
}
/** Four equations with four unknowns. */
function solve4(N: Float64Array, z: Float64Array): number[] | null {
  const a = Array.from({ length: 4 }, (_, i) => [N[i * 4], N[i * 4 + 1], N[i * 4 + 2], N[i * 4 + 3], z[i]])
  for (let c = 0; c < 4; c++) {
    let p = c
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    if (Math.abs(a[p][c]) < 1e-9) return null
    const t = a[c]
    a[c] = a[p]
    a[p] = t
    for (let r = 0; r < 4; r++)
      if (r !== c) {
        const f = a[r][c] / a[c][c]
        for (let k = c; k < 5; k++) a[r][k] -= a[c][k] * f
      }
  }
  return a.map((r, i) => r[4] / r[i])
}

export type StackMode = 'mean' | 'median' | 'max' | 'min'
/** Combine pictures of the same size. The median takes out what's only in a few of them, the mean takes out noise. Fully clear pixels don't count. */
export function stack(list: Uint8ClampedArray[], w: number, h: number, mode: StackMode): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4),
    n = list.length,
    v = new Uint8Array(n)
  for (let p = 0; p < out.length; p += 4) {
    let al = 0,
      k = 0
    for (let j = 0; j < n; j++) {
      const a = list[j][p + 3]
      if (a) {
        al = mode === 'mean' ? al + a : Math.max(al, a)
        k++
      }
    }
    if (!k) continue
    if (mode === 'mean') {
      for (let c = 0; c < 3; c++) {
        let s = 0
        for (let j = 0; j < n; j++) s += list[j][p + c] * list[j][p + 3]
        out[p + c] = s / al
      }
      out[p + 3] = al / n
      continue
    }
    for (let c = 0; c < 3; c++) {
      let m = 0
      if (mode === 'median') {
        for (let j = 0; j < n; j++) {
          if (!list[j][p + 3]) continue
          const x = list[j][p + c]
          let i = m++
          while (i > 0 && v[i - 1] > x) {
            v[i] = v[i - 1]
            i--
          }
          v[i] = x
        }
        out[p + c] = m & 1 ? v[m >> 1] : (v[(m >> 1) - 1] + v[m >> 1]) / 2
      } else {
        let b = mode === 'max' ? 0 : 255
        for (let j = 0; j < n; j++)
          if (list[j][p + 3]) {
            const x = list[j][p + c]
            if (mode === 'max' ? x > b : x < b) b = x
          }
        out[p + c] = b
      }
    }
    out[p + 3] = al
  }
  return out
}
/** For pictures focused at different depths: one mask each, solid where that picture is the sharpest, with soft changes in between. The masks add up to 255. */
export function focusStack(list: Uint8ClampedArray[], w: number, h: number): Uint8Array[] {
  const n = list.length,
    s = Math.min(1, Math.sqrt(2.5e6 / (w * h))),
    W = Math.max(1, Math.round(w * s)),
    H = Math.max(1, Math.round(h * s)),
    N = W * H,
    best = new Float32Array(N),
    who = new Uint8Array(N),
    e = new Float32Array(N),
    r = Math.max(2, Math.max(W, H) / 220)
  if (n < 2) return list.map(() => new Uint8Array(w * h).fill(255))
  list.forEach((px, k) => {
    const q = shrinkPx(px, w, h, W, H),
      g = gray(q)
    // how much fine detail there is, over a small area, with a glance at a wider one for the flat parts
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        const l = x ? i - 1 : i,
          t = x < W - 1 ? i + 1 : i,
          u = y ? -W : 0,
          d = y < H - 1 ? W : 0,
          v =
            Math.abs(2 * g[i] - g[l] - g[t]) +
            Math.abs(2 * g[i] - g[i + u] - g[i + d]) +
            0.5 * (Math.abs(2 * g[i] - g[l + u] - g[t + d]) + Math.abs(2 * g[i] - g[t + u] - g[l + d]))
        e[i] = q[i * 4 + 3] ? Math.min(v, 80) : 0
      }
    const wide = blur(e.slice(), W, H, r * 4)
    blur(e, W, H, r)
    for (let i = 0; i < N; i++) {
      const v = e[i] + wide[i] * 0.35
      if (!k || v > best[i]) {
        best[i] = v
        who[i] = k
      }
    }
  })
  // small islands give way to what's around them
  const win = new Float32Array(N),
    next = who.slice()
  list.forEach((_, k) => {
    for (let i = 0; i < N; i++) e[i] = who[i] === k ? 1 : 0
    blur(e, W, H, r * 1.6)
    for (let i = 0; i < N; i++)
      if (!k || e[i] > win[i]) {
        win[i] = e[i]
        next[i] = k
      }
  })
  const out = list.map(() => new Uint8Array(w * h)),
    left = new Int16Array(w * h).fill(255),
    last = n - 1
  list.forEach((_, k) => {
    if (k === last) {
      const m = out[k]
      for (let i = 0; i < m.length; i++) m[i] = left[i]
      return
    }
    for (let i = 0; i < N; i++) e[i] = next[i] === k ? 255 : 0
    blur(e, W, H, Math.max(1.2, r * 0.7))
    const m = out[k]
    for (let y = 0, i = 0; y < h; y++) {
      const v = clamp(((y + 0.5) * H) / h - 0.5, 0, H - 1),
        v0 = Math.floor(v),
        f = v - v0,
        a = v0 * W,
        b = Math.min(H - 1, v0 + 1) * W
      for (let x = 0; x < w; x++, i++) {
        const u = clamp(((x + 0.5) * W) / w - 0.5, 0, W - 1),
          u0 = Math.floor(u),
          u1 = Math.min(W - 1, u0 + 1),
          c = u - u0,
          z = Math.min(left[i], Math.round((e[a + u0] * (1 - c) + e[a + u1] * c) * (1 - f) + (e[b + u0] * (1 - c) + e[b + u1] * c) * f))
        m[i] = z
        left[i] -= z
      }
    }
  })
  return out
}
