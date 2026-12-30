import { blur, boxOf, type Bytes, clamp, cut, lab, nearest, paste, shrinkPx, widen } from './num'

/** Take the stairs off a hard selection. Straight borders stay crisp, slanted ones get a soft pixel. */
function unjag(a: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(a)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const c = a[i],
        l = x ? i - 1 : i,
        r = x < w - 1 ? i + 1 : i,
        u = y ? -w : 0,
        d = y < h - 1 ? w : 0
      if (a[l] === c && a[r] === c && a[i + u] === c && a[i + d] === c) continue
      const v = ((c * 4 + (a[l] + a[r] + a[i + u] + a[i + d]) * 2 + a[l + u] + a[r + u] + a[l + d] + a[r + d]) / 16 - 127.5) * 2 + 127.5
      out[i] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5
    }
  return out
}
export interface WandOpts {
  tolerance: number
  contiguous: boolean
  antialias: boolean
  /** side of the square that's averaged under the click */ sample?: number
}
/** The Magic Wand: everything about as bright and colored as the clicked spot, connected to it or anywhere. */
export function wand(px: Bytes, w: number, h: number, x: number, y: number, o: WandOpts): Uint8Array {
  const out = new Uint8Array(w * h)
  x = Math.floor(x)
  y = Math.floor(y)
  if (x < 0 || y < 0 || x >= w || y >= h) return out
  const s = (o.sample ?? 1) >> 1
  let R = 0,
    G = 0,
    B = 0,
    A = 0,
    n = 0
  for (let v = Math.max(0, y - s); v <= Math.min(h - 1, y + s); v++)
    for (let u = Math.max(0, x - s); u <= Math.min(w - 1, x + s); u++) {
      const p = (v * w + u) * 4,
        a = px[p + 3]
      R += px[p] * a
      G += px[p + 1] * a
      B += px[p + 2] * a
      A += a
      n++
    }
  if (A) {
    R /= A
    G /= A
    B /= A
  }
  A /= n
  const t = o.tolerance + 0.5,
    like = (i: number) => {
      const p = i * 4,
        a = px[p + 3],
        d = a - A
      if (d > t || d < -t) return false
      if (a < 1 && A < 1) return true
      const r = px[p] - R,
        g = px[p + 1] - G,
        b = px[p + 2] - B
      return r <= t && r >= -t && g <= t && g >= -t && b <= t && b >= -t
    }
  if (!o.contiguous) {
    for (let i = 0; i < out.length; i++) if (like(i)) out[i] = 255
  } else {
    // whole lines at a time: go left and right as far as it matches, then look for new starts above and below
    const at = y * w + x,
      st = [at]
    out[at] = 255
    while (st.length) {
      const i = st.pop()!,
        r0 = i - (i % w),
        r1 = r0 + w
      let a = i,
        b = i
      while (a > r0 && !out[a - 1] && like(a - 1)) out[--a] = 255
      while (b + 1 < r1 && !out[b + 1] && like(b + 1)) out[++b] = 255
      for (const d of [-w, w]) {
        if (d < 0 ? r0 === 0 : r1 >= out.length) continue
        let open = false
        for (let j = a + d; j <= b + d; j++) {
          if (!out[j] && like(j)) {
            if (!open) {
              out[j] = 255
              st.push(j)
              open = true
            }
          } else open = false
        }
      }
    }
  }
  return o.antialias ? unjag(out, w, h) : out
}

type Preset = 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas' | 'highlights' | 'midtones' | 'shadows' | 'skin'
export interface RangeOpts {
  colors?: number[][]
  /** 0 to 200: how far a color may be off */ fuzziness: number
  minus?: number[][]
  preset?: Preset
  /** only around these places; range is a radius in pixels */ localized?: { x: number; y: number; range: number }[]
  invert?: boolean
}
/** Color Range: how much each pixel looks like the picked colors (0 to 255 each), or belongs to a preset group. */
export function colorRange(px: Bytes, w: number, h: number, o: RangeOpts): Uint8Array {
  const n = w * h,
    out = new Uint8Array(n),
    f = Math.max(1, o.fuzziness),
    hue = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'].indexOf(o.preset ?? ''),
    gain = 1 + f / 40,
    soft = Math.max(4, f),
    Q = 6
  // a color is judged once and remembered: photos repeat theirs a lot
  const memo = new Int16Array(1 << (3 * Q)).fill(-1),
    k = 1 / (f * f * 1.9),
    plus = o.colors ?? [],
    minus = o.minus ?? []
  const near = (list: number[][], r: number, g: number, b: number) => {
    let best = 0
    for (const c of list) {
      const dr = r - c[0],
        dg = g - c[1],
        db = b - c[2],
        m = (dr + dg + db) / 3,
        d = (dr * dr + dg * dg + db * db + 2 * ((dr - m) ** 2 + (dg - m) ** 2 + (db - m) ** 2)) * k,
        v = d >= 1 ? 0 : (1 - d) * (1 - d) * (1 + 2 * d)
      if (v > best) best = v
    }
    return best
  }
  const judge = (r: number, g: number, b: number): number => {
    if (!o.preset) {
      const v = near(plus, r, g, b)
      return v && minus.length ? v * (1 - near(minus, r, g, b)) : v
    }
    if (hue >= 0) {
      const hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        mid = r + g + b - hi - lo
      if (hi < 8) return 0
      const main = hi === r ? 0 : hi === g ? 2 : 4,
        off = lo === b ? 1 : lo === r ? 3 : 5
      return clamp(((hue & 1 ? (hue === off ? mid - lo : 0) : hue === main ? hi - mid : 0) / hi) * gain)
    }
    const L = 0.299 * r + 0.587 * g + 0.114 * b
    if (o.preset === 'highlights') return clamp((L - 190 + soft / 2) / soft)
    if (o.preset === 'shadows') return clamp((65 + soft / 2 - L) / soft)
    if (o.preset === 'midtones') return Math.min(clamp((L - 80 + soft / 2) / soft), clamp((175 + soft / 2 - L) / soft))
    const cb = -0.169 * r - 0.331 * g + 0.5 * b,
      cr = 0.5 * r - 0.419 * g - 0.081 * b,
      u = (cb + 22) / 20,
      v = (cr - 23) / 15,
      t = 0.35 * u + 0.94 * v,
      s = 0.94 * u - 0.35 * v
    return clamp(((1 - Math.sqrt(t * t + s * s)) * 40) / Math.max(10, 60 - f / 4) + 0.6) * clamp((L - 25) / 30)
  }
  const crisp = f < 24 // small ranges need the exact color
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = px[p + 3]
    if (!a) continue
    const r = px[p],
      g = px[p + 1],
      b = px[p + 2]
    let v: number
    if (crisp) v = judge(r, g, b) * 255 + 0.5
    else {
      const q = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
      v = memo[q]
      if (v < 0) v = memo[q] = judge((r & 252) + 1.5, (g & 252) + 1.5, (b & 252) + 1.5) * 255 + 0.5
    }
    out[i] = a === 255 ? v : (v * a) / 255
  }
  if (o.localized?.length)
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        if (!out[i]) continue
        let m = 0
        for (const c of o.localized) {
          const d = ((x - c.x) ** 2 + (y - c.y) ** 2) / (c.range * c.range || 1)
          if (d < 1) m = Math.max(m, (1 - d) * (1 - d) * (1 + 2 * d))
        }
        out[i] *= m
      }
  if (o.invert) for (let i = 0; i < n; i++) out[i] = 255 - out[i]
  return out
}

const BL = 26,
  BA = 34,
  BINS = BL * BA * BA
/**
 * Quick Selection. The picture is split once into a few thousand small patches that follow edges. Each stroke compares the colors under
 * the brush with those of the rest, and cuts the patches apart where that costs least: along real edges.
 */
export class QuickPick {
  readonly W: number
  readonly H: number
  private mw: number
  private mh: number
  private mid: Uint8ClampedArray
  private id: Int32Array
  private bin: Uint16Array
  private n = 0
  private size: Float32Array
  private cx: Float32Array
  private cy: Float32Array
  /** neighbors of patch p are at start[p] to start[p+1]: which one, how hard it is to cut there, how different, and the same link seen from the other side */
  private start: Int32Array
  private to: Int32Array
  private cap: Float32Array
  private step: Float32Array
  private rev: Int32Array
  /** the usual difference between neighbors */ private calm = 0
  private on: Uint8Array
  private fg: Uint8Array
  private bg: Uint8Array
  /** what strokes added and took away since the start */ private more: Uint8Array
  private less: Uint8Array
  private fresh = true
  constructor(
    px: Bytes,
    readonly w: number,
    readonly h: number,
  ) {
    const m = Math.min(1, Math.sqrt(1e6 / (w * h))),
      s = Math.min(1, Math.sqrt(2e5 / (w * h)))
    this.mw = Math.max(1, Math.round(w * m))
    this.mh = Math.max(1, Math.round(h * m))
    this.mid = shrinkPx(px, w, h, this.mw, this.mh)
    const W = (this.W = Math.max(1, Math.round(w * s))),
      H = (this.H = Math.max(1, Math.round(h * s))),
      N = W * H
    const small = W === this.mw ? this.mid : shrinkPx(this.mid, this.mw, this.mh, W, H),
      C = lab(small)
    this.bin = new Uint16Array(N)
    blur(C, W, H, 0.6, 3)
    for (let i = 0; i < N; i++) {
      const l = clamp(Math.round(C[i * 3] / 4), 0, BL - 1),
        a = clamp(Math.round(C[i * 3 + 1] / 6 + BA / 2), 0, BA - 1),
        b = clamp(Math.round(C[i * 3 + 2] / 6 + BA / 2), 0, BA - 1)
      this.bin[i] = small[i * 4 + 3] < 128 ? BINS : (l * BA + a) * BA + b
    }
    // grow the patches from a grid of starts, always taking the pixel that fits its patch best
    const S = Math.max(3, Math.sqrt(N / 5200)),
      id = (this.id = new Int32Array(N).fill(-1)),
      gx = Math.max(1, Math.round(W / S)),
      gy = Math.max(1, Math.round(H / S)),
      K = gx * gy,
      sum = new Float64Array(K * 6),
      Z = 2048,
      head = new Int32Array(Z).fill(-1)
    let next = new Int32Array(N * 3 + K),
      pp = new Int32Array(N * 3 + K),
      pk = new Int32Array(N * 3 + K),
      used = 0
    const push = (p: number, k: number, z: number) => {
      if (used === next.length) {
        const g = (a: Int32Array) => {
          const b = new Int32Array((a.length * 1.5) | 0)
          b.set(a)
          return b
        }
        next = g(next)
        pp = g(pp)
        pk = g(pk)
      }
      next[used] = head[z]
      pp[used] = p
      pk[used] = k
      head[z] = used++
    }
    const G = (i: number) => {
      const x = i % W,
        r = x < W - 1 ? i + 1 : i - 1,
        d = i + W < N ? i + W : i - W
      return Math.abs(C[i * 3] - C[r * 3]) + Math.abs(C[i * 3] - C[d * 3])
    }
    for (let v = 0; v < gy; v++)
      for (let u = 0; u < gx; u++) {
        const x = Math.min(W - 1, Math.floor(((u + 0.5) * W) / gx)),
          y = Math.min(H - 1, Math.floor(((v + 0.5) * H) / gy))
        let at = y * W + x,
          best = Infinity
        if (W > 8 && H > 8)
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++)
              if (x + a >= 1 && y + b >= 1 && x + a < W - 1 && y + b < H - 1) {
                const i = (y + b) * W + x + a,
                  g = G(i)
                if (g < best) {
                  best = g
                  at = i
                }
              }
        push(at, v * gx + u, 0)
      }
    const cs = 9,
      ss = 0.55 / S
    for (let z = 0; z < Z; z++)
      while (head[z] >= 0) {
        const e = head[z]
        head[z] = next[e]
        const i = pp[e]
        if (id[i] >= 0) continue
        const k = pk[e],
          o = k * 6,
          x = i % W,
          y = (i - x) / W
        id[i] = k
        sum[o] += C[i * 3]
        sum[o + 1] += C[i * 3 + 1]
        sum[o + 2] += C[i * 3 + 2]
        sum[o + 3] += x
        sum[o + 4] += y
        sum[o + 5]++
        const f = 1 / sum[o + 5],
          L = sum[o] * f,
          A = sum[o + 1] * f,
          B = sum[o + 2] * f,
          X = sum[o + 3] * f,
          Y = sum[o + 4] * f
        for (let q = 0; q < 4; q++) {
          const j = q === 0 ? (x ? i - 1 : -1) : q === 1 ? (x < W - 1 ? i + 1 : -1) : q === 2 ? i - W : i + W
          if (j < 0 || j >= N || id[j] >= 0) continue
          const u = q === 0 ? x - 1 : q === 1 ? x + 1 : x,
            v = q === 2 ? y - 1 : q === 3 ? y + 1 : y,
            l = C[j * 3] - L,
            a = C[j * 3 + 1] - A,
            b = C[j * 3 + 2] - B,
            d = (Math.sqrt(l * l + a * a + b * b + ((u - X) * (u - X) + (v - Y) * (v - Y)) * ss * ss * 150) * cs) | 0
          push(j, k, d < z ? z : d >= Z ? Z - 1 : d)
        }
      }
    const n = (this.n = K)
    this.size = new Float32Array(n)
    this.cx = new Float32Array(n)
    this.cy = new Float32Array(n)
    for (let k = 0; k < n; k++) {
      const c = sum[k * 6 + 5] || 1
      this.size[k] = sum[k * 6 + 5]
      this.cx[k] = sum[k * 6 + 3] / c
      this.cy[k] = sum[k * 6 + 4] / c
    }
    // links between patches that touch: the longer the shared side and the more alike the colors across it, the stronger
    let tot = 0,
      cnt = 0
    const diff = (i: number, j: number) =>
      (C[i * 3] - C[j * 3]) ** 2 + (C[i * 3 + 1] - C[j * 3 + 1]) ** 2 + (C[i * 3 + 2] - C[j * 3 + 2]) ** 2
    for (let i = 0; i < N - W; i += 3) {
      if (i % W === W - 1) continue
      tot += diff(i, i + 1) + diff(i, i + W)
      cnt += 2
    }
    const mean = tot / Math.max(1, cnt),
      beta = 1 / (2 * Math.max(1.5, mean))
    this.calm = Math.sqrt(mean)
    const link = new Map<number, number>(),
      la: number[] = [],
      lb: number[] = [],
      lc: number[] = [],
      ld: number[] = [],
      ln: number[] = []
    const add = (i: number, j: number) => {
      const a = id[i],
        b = id[j]
      if (a === b) return
      const key = a < b ? a * n + b : b * n + a,
        d = diff(i, j)
      let e = link.get(key)
      if (e === undefined) {
        link.set(key, (e = la.length))
        la.push(Math.min(a, b))
        lb.push(Math.max(a, b))
        lc.push(0)
        ld.push(0)
        ln.push(0)
      }
      lc[e] += Math.exp(-d * beta) * 22 + 1.2
      ld[e] += Math.sqrt(d)
      ln[e]++
    }
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        if (x < W - 1) add(i, i + 1)
        if (y < H - 1) add(i, i + W)
      }
    const M = la.length,
      st = (this.start = new Int32Array(n + 1))
    for (let e = 0; e < M; e++) {
      st[la[e] + 1]++
      st[lb[e] + 1]++
    }
    for (let k = 0; k < n; k++) st[k + 1] += st[k]
    const fill = st.slice()
    this.to = new Int32Array(M * 2)
    this.cap = new Float32Array(M * 2)
    this.step = new Float32Array(M * 2)
    this.rev = new Int32Array(M * 2)
    for (let e = 0; e < M; e++) {
      const a = la[e],
        b = lb[e],
        i = fill[a]++,
        j = fill[b]++
      this.to[i] = b
      this.to[j] = a
      this.cap[i] = this.cap[j] = lc[e]
      this.step[i] = this.step[j] = ld[e] / ln[e]
      this.rev[i] = j
      this.rev[j] = i
    }
    this.on = new Uint8Array(n)
    this.fg = new Uint8Array(n)
    this.bg = new Uint8Array(n)
    this.more = new Uint8Array(n)
    this.less = new Uint8Array(n)
  }
  /** Start from a selection that's already there. */
  from(a: Bytes) {
    const c = new Float32Array(this.n),
      { W, H, w, h } = this
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) if (a[Math.floor(((y + 0.5) * h) / H) * w + Math.floor(((x + 0.5) * w) / W)] >= 128) c[this.id[i]]++
    for (let k = 0; k < this.n; k++) this.on[k] = c[k] > this.size[k] / 2 ? 1 : 0
    this.fresh = false
    return this
  }
  add(points: number[][], radius: number) {
    this.stroke(points, radius, true)
    return this
  }
  /** Taking away without a selection to begin with means: from everything. */
  subtract(points: number[][], radius: number) {
    if (this.fresh) this.on.fill(1)
    this.stroke(points, radius, false)
    return this
  }

  /** Which patches the brush covered. Those only touched by its rim don't count. */
  private brushed(points: number[][], radius: number, plus: boolean): number[] {
    const { W, H, id, n } = this,
      s = W / this.w,
      r = Math.max(0.6, radius * s * (plus ? 0.8 : 1)),
      hit = new Float32Array(n),
      seen = new Uint8Array(W * H),
      out = new Set<number>()
    const dab = (x: number, y: number) => {
      for (let v = Math.max(0, Math.floor(y - r)); v <= Math.min(H - 1, y + r); v++)
        for (let u = Math.max(0, Math.floor(x - r)); u <= Math.min(W - 1, x + r); u++) {
          const i = v * W + u
          if (!seen[i] && (u + 0.5 - x) ** 2 + (v + 0.5 - y) ** 2 <= r * r) {
            seen[i] = 1
            hit[id[i]]++
          }
        }
    }
    let px = NaN,
      py = NaN
    for (const p of points) {
      const x = p[0] * s,
        y = p[1] * s,
        d = Number.isNaN(px) ? 0 : Math.hypot(x - px, y - py),
        m = Math.max(1, Math.ceil(d / Math.max(1, r / 2)))
      for (let k = 1; k <= m; k++) dab(d ? px + ((x - px) * k) / m : x, d ? py + ((y - py) * k) / m : y)
      const i = clamp(Math.floor(y), 0, H - 1) * W + clamp(Math.floor(x), 0, W - 1)
      out.add(id[i])
      px = x
      py = y
    }
    for (let k = 0; k < n; k++) if (hit[k] > this.size[k] * 0.55) out.add(k)
    return [...out]
  }
  private stroke(points: number[][], radius: number, plus: boolean) {
    if (!points.length) return
    this.fresh = false
    const was = this.on.slice()
    const { n, id, bin, size, start, to, step, on, W } = this,
      N = id.length,
      seeds = this.brushed(points, radius, plus),
      mine = plus ? this.fg : this.bg,
      other = plus ? this.bg : this.fg
    for (const k of seeds) {
      mine[k] = 1
      other[k] = 0
    }
    // how far every patch is from the stroke, where crossing an edge counts as a long way
    const far = new Float32Array(n).fill(Infinity),
      reach = Math.max(W * 0.16, ((radius * W) / this.w) * 6),
      queue: number[][] = [],
      bucket = 2
    for (const k of seeds) {
      far[k] = 0
      ;(queue[0] ??= []).push(k)
    }
    for (let z = 0; z < queue.length; z++) {
      const q = queue[z]
      if (q)
        for (let a = 0; a < q.length; a++) {
          const k = q[a]
          if (far[k] < z * bucket - 1e-3) continue
          for (let e = start[k]; e < start[k + 1]; e++) {
            const j = to[e],
              d = far[k] + Math.hypot(this.cx[j] - this.cx[k], this.cy[j] - this.cy[k]) * 0.35 + Math.max(0, step[e] - this.calm) * 1.6
            if (d < far[j]) {
              far[j] = d
              const y = Math.floor(d / bucket)
              if (y < 4000) (queue[y] ??= []).push(j)
            }
          }
        }
    }
    let cur = new Uint8Array(n)
    for (const k of seeds) cur[k] = 1
    const F = new Float32Array(BINS + 1),
      B = new Float32Array(BINS + 1),
      ratio = new Float32Array(BINS + 1),
      un = new Float32Array(n)
    for (let round = 0; round < 3; round++) {
      F.fill(0)
      B.fill(0)
      let nf = 0,
        nb = 0
      for (let i = 0; i < N; i++) {
        const k = id[i],
          b = bin[i]
        if (cur[k]) {
          const v = mine[k] ? 1 : 0.4
          F[b] += v
          nf += v
        } else if (plus ? !on[k] : on[k] && !this.fg[k]) {
          const v = other[k] ? 4 : 1
          B[b] += v
          nb += v
        } else if (!plus && this.fg[k]) {
          B[b] += 2
          nb += 2
        }
      }
      spread(F)
      spread(B)
      const kf = 1 / (nf || 1),
        kb = 1 / (nb || 1)
      for (let b = 0; b <= BINS; b++) ratio[b] = Math.max(-4, Math.min(4, Math.log((F[b] * kf + 3e-6) / (B[b] * kb + 3e-6))))
      un.fill(0)
      for (let i = 0; i < N; i++) un[id[i]] += ratio[bin[i]]
      for (let k = 0; k < n; k++) {
        if (cur[k] && mine[k]) un[k] = 1e6
        else if (other[k]) un[k] = -1e6
        else if (plus ? on[k] : !on[k]) un[k] = plus ? 1e6 : -1e6
        else un[k] = Math.min(un[k], size[k] * 3) - size[k] * (0.15 + Math.min(1, (Math.max(0, far[k] - reach) / reach) * 1.2))
      }
      const side = this.cut(un),
        next = new Uint8Array(n),
        st = [...seeds]
      for (const k of seeds) next[k] = 1
      while (st.length) {
        const k = st.pop()!
        for (let e = start[k]; e < start[k + 1]; e++) {
          const j = to[e]
          if (side[j] && !next[j] && (plus || on[j])) {
            next[j] = 1
            st.push(j)
          }
        }
      }
      let moved = 0
      for (let k = 0; k < n; k++) if (next[k] !== cur[k]) moved += size[k]
      cur = next
      if (moved < N * 0.006) break
    }
    for (let k = 0; k < n; k++) if (cur[k]) on[k] = plus ? 1 : 0
    // fill small islands the stroke went around, and drop crumbs
    this.tidy(plus ? 1 : 0)
    for (let k = 0; k < n; k++)
      if (cur[k] || on[k] !== was[k]) {
        this.more[k] = plus ? 1 : 0
        this.less[k] = plus ? 0 : 1
      }
  }
  /** Patches of the other kind that are small and closed in on all sides change over. */
  private tidy(v: number) {
    const { n, on, start, to, size } = this,
      seen = new Uint8Array(n)
    let mine = 0
    for (let k = 0; k < n; k++) if (on[k] === v) mine += size[k]
    for (let s = 0; s < n; s++) {
      if (seen[s] || on[s] === v) continue
      const part = [s]
      seen[s] = 1
      let a = 0
      for (let q = 0; q < part.length; q++) {
        const k = part[q]
        a += size[k]
        for (let e = start[k]; e < start[k + 1]; e++)
          if (!seen[to[e]] && on[to[e]] !== v) {
            seen[to[e]] = 1
            part.push(to[e])
          }
      }
      if (a < mine * 0.01 && !part.some(k => (v ? this.bg[k] : this.fg[k]))) for (const k of part) on[k] = v
    }
  }
  /** Split the patches in two so that the sum of what each says and of the links cut is smallest. 1 is the side of positive numbers. */
  private cut(un: Float32Array): Uint8Array {
    const { n, start, to, rev } = this,
      cap = this.cap.slice(),
      ex = un.slice(),
      level = new Int32Array(n),
      it = new Int32Array(n),
      queue = new Int32Array(n),
      path = new Int32Array(n + 1),
      sure = new Uint8Array(n)
    // a patch that's more certain than all its links together is settled right away, and pulls on its neighbors. That leaves only the doubtful ones.
    {
      const open = new Float32Array(n),
        st: number[] = []
      for (let k = 0; k < n; k++) {
        let s = 0
        for (let e = start[k]; e < start[k + 1]; e++) s += cap[e]
        open[k] = s
        if (Math.abs(ex[k]) > s) st.push(k)
      }
      while (st.length) {
        const k = st.pop()!
        if (sure[k]) continue
        const v = (sure[k] = ex[k] > 0 ? 1 : 2)
        for (let e = start[k]; e < start[k + 1]; e++) {
          const j = to[e]
          if (sure[j]) continue
          const c = cap[e]
          cap[e] = cap[rev[e]] = 0
          ex[j] += v === 1 ? c : -c
          open[j] -= c
          if (Math.abs(ex[j]) > open[j]) st.push(j)
        }
        ex[k] = 0
      }
    }
    for (let phase = 0; phase < 400; phase++) {
      // distance to a patch that can still take something
      level.fill(-1)
      let a = 0,
        b = 0
      for (let k = 0; k < n; k++)
        if (ex[k] < 0) {
          level[k] = 0
          queue[b++] = k
        }
      let open = false
      while (a < b) {
        const k = queue[a++]
        if (ex[k] > 0) open = true
        for (let e = start[k]; e < start[k + 1]; e++) {
          const j = to[e]
          if (level[j] < 0 && cap[rev[e]] > 1e-4) {
            level[j] = level[k] + 1
            queue[b++] = j
          }
        }
      }
      if (!open) break
      it.set(start.subarray(0, n))
      for (let s = 0; s < n; s++) {
        if (level[s] < 0) continue
        while (ex[s] > 1e-4) {
          let d = 0,
            k = s,
            ok = false
          for (;;) {
            if (ex[k] < 0) {
              ok = true
              break
            }
            let e = it[k]
            const end = start[k + 1]
            while (e < end && !(cap[e] > 1e-4 && level[to[e]] === level[k] - 1)) e++
            it[k] = e
            if (e < end) {
              path[d++] = e
              k = to[e]
            } else {
              if (!d) break
              level[k] = -2
              k = to[rev[path[--d]]]
              it[k]++
            }
          }
          if (!ok) break
          let f = Math.min(ex[s], -ex[k])
          for (let i = 0; i < d; i++) if (cap[path[i]] < f) f = cap[path[i]]
          for (let i = 0; i < d; i++) {
            cap[path[i]] -= f
            cap[rev[path[i]]] += f
          }
          ex[s] -= f
          ex[k] += f
          if (ex[k] > -1e-4 && ex[k] < 1e-4) ex[k] = 0
        }
      }
    }
    const out = new Uint8Array(n)
    for (let k = 0; k < n; k++) out[k] = sure[k] ? 2 - sure[k] : level[k] < 0 ? 1 : 0
    return out
  }
  /** What's selected so far, as big as the picture. Borders are moved onto the exact edge and smoothed. */
  mask(): Uint8Array {
    return this.draw(this.on)
  }
  /** Only what the strokes added, or with false what they took away. It runs on a little under what was there before, so no gap shows where both meet. */
  stroked(plus: boolean): Uint8Array {
    const { n, on, start, to } = this,
      own = plus ? this.more : this.less,
      part = own.slice()
    let any = 0
    for (let k = 0; k < n; k++) any += own[k]
    if (!any) return new Uint8Array(this.w * this.h)
    const rest = (k: number) => (plus ? on[k] === 1 : on[k] === 0)
    for (let k = 0; k < n; k++) {
      if (part[k] || !rest(k)) continue
      let deep = true,
        by = false
      for (let e = start[k]; e < start[k + 1]; e++) {
        if (own[to[e]]) by = true
        else if (!rest(to[e])) deep = false
      }
      if (deep || by) part[k] = 1
    }
    return this.draw(part)
  }
  private draw(on: Uint8Array): Uint8Array {
    const { W, H, mw, mh, w, h, id } = this,
      N = W * H
    let any = 0
    for (let k = 0; k < this.n; k++) any += on[k]
    if (!any) return new Uint8Array(w * h)
    // distance to the border, plus inside and minus outside, smoothed so patch corners don't show
    const din = nearest(i => on[id[i]] === 1, W, H, false).d2,
      dout = nearest(i => !on[id[i]], W, H, false).d2,
      sd = new Float32Array(N),
      z = mw / W
    for (let i = 0; i < N; i++) {
      const v = din[i] ? 0.5 - Math.sqrt(din[i]) : Math.sqrt(dout[i]) - 0.5
      sd[i] = (v > 40 ? 40 : v < -40 ? -40 : v) * z
    }
    blur(sd, W, H, 1)
    const a = snap(this.mid, mw === W ? sd : scaleUp(sd, W, H, mw, mh), mw, mh, Math.max(3, Math.ceil(z * 2)))
    if (mw === w) {
      const out = new Uint8Array(w * h)
      for (let i = 0; i < out.length; i++) out[i] = a[i] * 255 + 0.5
      return out
    }
    // enlarged softly, then the ramp is made one pixel wide again. Only the rows and columns with something in them are touched.
    const out = new Uint8Array(w * h),
      q = new Uint8Array(a.length)
    for (let i = 0; i < q.length; i++) q[i] = a[i] > 0.02 ? 1 : 0
    const bx = boxOf(q, mw, mh)
    if (!bx) return out
    const k = Math.max(1, (w / mw) * 0.8),
      X0 = Math.max(0, Math.floor(((bx[0] - 1) * w) / mw)),
      X1 = Math.min(w, Math.ceil(((bx[2] + 1) * w) / mw)),
      Y0 = Math.max(0, Math.floor(((bx[1] - 1) * h) / mh)),
      Y1 = Math.min(h, Math.ceil(((bx[3] + 1) * h) / mh)),
      xi = new Int32Array(w),
      xf = new Float32Array(w),
      row = new Float32Array(mw + 1)
    for (let x = X0; x < X1; x++) {
      const s = clamp(((x + 0.5) * mw) / w - 0.5, 0, mw - 1.001)
      xi[x] = s
      xf[x] = s - xi[x]
    }
    for (let y = Y0; y < Y1; y++) {
      const s = clamp(((y + 0.5) * mh) / h - 0.5, 0, Math.max(0, mh - 1.001)),
        v = Math.floor(s),
        f = s - v,
        A = v * mw,
        B = Math.min(mh - 1, v + 1) * mw
      for (let x = bx[0] > 1 ? bx[0] - 2 : 0, e = Math.min(mw, bx[2] + 2); x < e; x++) row[x] = a[A + x] + (a[B + x] - a[A + x]) * f
      for (let x = X0, o = y * w + X0; x < X1; x++, o++) {
        const i = xi[x],
          t = (row[i] + (row[i + 1] - row[i]) * xf[x] - 0.5) * k + 0.5
        out[o] = t <= 0 ? 0 : t >= 1 ? 255 : t * 255 + 0.5
      }
    }
    return out
  }
}
/** Blur a color table, so near colors help each other. */
function spread(t: Float32Array) {
  const clear = t[BINS],
    s = [1, BA, BA * BA],
    len = [BA, BA, BL]
  for (let d = 0; d < 3; d++) {
    const st = s[d],
      n = len[d]
    for (let i = 0; i < BINS; i++) {
      if (Math.floor(i / st) % n) continue
      let a = t[i],
        b = a
      for (let k = 0, p = i; k < n; k++, p += st) {
        const c = k < n - 1 ? t[p + st] : t[p]
        t[p] = (a + b * 2 + c) * 0.25
        a = b
        b = c
      }
    }
  }
  t[BINS] = clear
}
function scaleUp(f: Float32Array, w: number, h: number, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H),
    xi = new Int32Array(W),
    xf = new Float32Array(W),
    row = new Float32Array(w)
  for (let x = 0; x < W; x++) {
    const s = clamp(((x + 0.5) * w) / W - 0.5, 0, w - 1.001)
    xi[x] = s
    xf[x] = s - xi[x]
  }
  if (w === 1) {
    out.fill(f[0])
    return out
  }
  for (let y = 0; y < H; y++) {
    const s = clamp(((y + 0.5) * h) / H - 0.5, 0, Math.max(0, h - 1.001)),
      v = Math.floor(s),
      k = s - v,
      a = v * w,
      b = Math.min(h - 1, v + 1) * w
    for (let x = 0; x < w; x++) row[x] = f[a + x] + (f[b + x] - f[a + x]) * k
    const o = y * W
    for (let x = 0; x < W; x++) {
      const i = xi[x]
      out[o + x] = row[i] + (row[i + 1] - row[i]) * xf[x]
    }
  }
  return out
}
/** Within `r` pixels of the border, decide by color: more like what's inside close by, or more like what's outside? */
function snap(px: Uint8ClampedArray, m: Float32Array, w: number, h: number, r: number): Float32Array {
  const q = new Uint8Array(w * h)
  for (let i = 0; i < q.length; i++) q[i] = m[i] > 0 ? 1 : 0
  const bx = boxOf(q, w, h)
  if (!bx) return new Float32Array(m.length)
  const c = widen(bx, r * 4 + 4, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    n = cw * ch,
    a = cut(m, w, c, 1),
    I = cut(px, w, c, 4),
    lim = r
  // average colors of the safe parts on both sides, worked out on a coarse grid
  const G = 4,
    gw = Math.ceil(cw / G),
    gh = Math.ceil(ch / G),
    side = [new Float32Array(gw * gh * 4), new Float32Array(gw * gh * 4)]
  for (let y = 0, i = 0; y < ch; y++)
    for (let x = 0; x < cw; x++, i++) {
      const d = Math.abs(a[i])
      if (d <= lim || d > lim * 6) continue
      const t = side[a[i] > 0 ? 0 : 1],
        o = ((y >> 2) * gw + (x >> 2)) * 4,
        p = i * 4
      t[o] += I[p]
      t[o + 1] += I[p + 1]
      t[o + 2] += I[p + 2]
      t[o + 3]++
    }
  for (const t of side) blur(t, gw, gh, Math.max(1.1, r * 0.55), 4)
  const e = new Float32Array(n)
  for (let y = 0, i = 0; y < ch; y++)
    for (let x = 0; x < cw; x++, i++) {
      const inside = a[i] > 0,
        d = Math.abs(a[i])
      if (d > lim * 1.3) {
        e[i] = inside ? 1 : 0
        continue
      }
      const X = clamp((x + 0.5) / G - 0.5, 0, gw - 1),
        Y = clamp((y + 0.5) / G - 0.5, 0, gh - 1),
        x0 = X | 0,
        y0 = Y | 0,
        x1 = Math.min(gw - 1, x0 + 1),
        y1 = Math.min(gh - 1, y0 + 1),
        fx = X - x0,
        fy = Y - y0,
        v = [0, 0, 0, 0, 0, 0, 0, 0]
      for (let s = 0; s < 2; s++)
        for (let k = 0; k < 4; k++) {
          const t = side[s]
          v[s * 4 + k] =
            (t[(y0 * gw + x0) * 4 + k] * (1 - fx) + t[(y0 * gw + x1) * 4 + k] * fx) * (1 - fy) +
            (t[(y1 * gw + x0) * 4 + k] * (1 - fx) + t[(y1 * gw + x1) * 4 + k] * fx) * fy
        }
      const prior = clamp(0.5 + a[i] / (r * 1.6))
      if (v[3] < 1e-3 || v[7] < 1e-3) {
        e[i] = prior
        continue
      }
      let f2 = 0,
        t = 0
      for (let k = 0; k < 3; k++) {
        const F = v[k] / v[3],
          B = v[4 + k] / v[7],
          g = F - B
        f2 += g * g
        t += (I[i * 4 + k] - B) * g
      }
      t /= f2 || 1
      // the closer both sides are in color, the more the first border is trusted
      const trust = (f2 / (f2 + 500)) * 0.8
      e[i] = clamp((t - 0.5) * 1.3 + 0.5) * trust + prior * (1 - trust)
    }
  blur(e, cw, ch, 0.9)
  for (let i = 0; i < n; i++) e[i] = clamp((e[i] - 0.5) * 2.6 + 0.5)
  const out = new Float32Array(m.length)
  paste(out, w, c, e, 1)
  return out
}

export interface Magnetic {
  path(x0: number, y0: number, x1: number, y1: number): [number, number][]
  /** the strongest edge within `r` pixels */ snap(x: number, y: number, r: number): [number, number]
}
/** The magnetic lasso: finds lines that run along edges. Prepare once, then ask for the best way between two points. */
export function magnetic(px: Bytes, w: number, h: number): Magnetic {
  const s = Math.min(1, Math.sqrt(3e6 / (w * h))),
    W = Math.max(3, Math.round(w * s)),
    H = Math.max(3, Math.round(h * s)),
    P = s < 1 ? shrinkPx(px, w, h, W, H) : px,
    N = W * H,
    f = new Float32Array(N * 3)
  for (let i = 0; i < N; i++) {
    const a = P[i * 4 + 3] / 255
    f[i * 3] = P[i * 4] * a
    f[i * 3 + 1] = P[i * 4 + 1] * a
    f[i * 3 + 2] = P[i * 4 + 2] * a
  }
  blur(f, W, H, 1, 3)
  const g = new Float32Array(N),
    dir = new Uint8Array(N)
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x
      let best = 0,
        bx = 0,
        by = 0
      for (let c = 0; c < 3; c++) {
        const o = i * 3 + c,
          a = f[o + 3] - f[o - 3],
          b = f[o + W * 3] - f[o - W * 3],
          e = a * a + b * b
        if (e > best) {
          best = e
          bx = a
          by = b
        }
      }
      g[i] = Math.sqrt(best)
      const t = Math.abs(by) > Math.abs(bx) * 2.4 ? 2 : Math.abs(bx) > Math.abs(by) * 2.4 ? 0 : bx * by > 0 ? 1 : 3
      dir[i] = t
    }
  // weak edges count as well where nothing stronger is around
  const B = 24,
    bw = Math.ceil(W / B),
    bh = Math.ceil(H / B),
    top = new Float32Array(bw * bh)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = Math.floor(y / B) * bw + Math.floor(x / B)
      if (g[y * W + x] > top[o]) top[o] = g[y * W + x]
    }
  blur(top, bw, bh, 1.2)
  const cost = new Uint8Array(N),
    NB = [1, W + 1, W, W - 1]
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!x || !y || x === W - 1 || y === H - 1) {
        cost[i] = 60
        continue
      }
      const v = clamp(g[i] / Math.max(10, top[Math.floor(y / B) * bw + Math.floor(x / B)] * 0.85)),
        n = NB[dir[i]],
        ridge = g[i] >= g[i - n] && g[i] >= g[i + n]
      cost[i] = 1 + (1 - v) * (1 - v) * 44 + (ridge && v > 0.08 ? 0 : 10)
    }
  const strongest = (x: number, y: number, r: number): [number, number] => {
    let best = -1,
      bx = x,
      by = y
    const X = x * s,
      Y = y * s,
      R = Math.max(1, r * s)
    for (let v = Math.max(1, Math.floor(Y - R)); v <= Math.min(H - 2, Y + R); v++)
      for (let u = Math.max(1, Math.floor(X - R)); u <= Math.min(W - 2, X + R); u++) {
        const d = Math.hypot(u + 0.5 - X, v + 0.5 - Y)
        if (d > R) continue
        const e = g[v * W + u] * (1 - (0.5 * d) / R)
        if (e > best) {
          best = e
          bx = (u + 0.5) / s
          by = (v + 0.5) / s
        }
      }
    return best > 6 ? [bx, by] : [x, y]
  }
  const path = (x0: number, y0: number, x1: number, y1: number): [number, number][] => {
    const ax = clamp(Math.floor(x0 * s), 0, W - 1),
      ay = clamp(Math.floor(y0 * s), 0, H - 1),
      bx = clamp(Math.floor(x1 * s), 0, W - 1),
      by = clamp(Math.floor(y1 * s), 0, H - 1),
      d = Math.hypot(bx - ax, by - ay)
    if (d < 2)
      return [
        [x0, y0],
        [x1, y1],
      ]
    // very long ways are cut in half at the strongest edge near the middle
    if (d > 900) {
      const [mx, my] = strongest((x0 + x1) / 2, (y0 + y1) / 2, (d * 0.12) / s)
      return [...path(x0, y0, mx, my), ...path(mx, my, x1, y1).slice(1)]
    }
    const m = Math.round(Math.max(14, d * 0.35)),
      X0 = Math.max(0, Math.min(ax, bx) - m),
      Y0 = Math.max(0, Math.min(ay, by) - m),
      X1 = Math.min(W, Math.max(ax, bx) + m + 1),
      Y1 = Math.min(H, Math.max(ay, by) + m + 1),
      cw = X1 - X0,
      ch = Y1 - Y0,
      n = cw * ch,
      best = new Int32Array(n).fill(0x7fffffff),
      from = new Int8Array(n).fill(-1),
      Z = 512,
      head = new Int32Array(Z).fill(-1)
    let next = new Int32Array(n * 2),
      pp = new Int32Array(n * 2),
      pd = new Int32Array(n * 2),
      used = 0
    const push = (p: number, c: number) => {
      if (used === next.length) {
        const G = (a: Int32Array) => {
          const b = new Int32Array(a.length * 2)
          b.set(a)
          return b
        }
        next = G(next)
        pp = G(pp)
        pd = G(pd)
      }
      const z = c & (Z - 1)
      next[used] = head[z]
      pp[used] = p
      pd[used] = c
      head[z] = used++
    }
    const goal = (by - Y0) * cw + bx - X0,
      first = (ay - Y0) * cw + ax - X0,
      DX = [1, 1, 0, -1, -1, -1, 0, 1],
      DY = [0, 1, 1, 1, 0, -1, -1, -1]
    best[first] = 0
    push(first, 0)
    let live = 1
    for (let c = 0; live > 0; c++)
      for (let e = head[c & (Z - 1)]; e >= 0; e = head[c & (Z - 1)]) {
        head[c & (Z - 1)] = next[e]
        live--
        const p = pp[e]
        if (pd[e] !== best[p]) continue
        if (p === goal) {
          live = 0
          break
        }
        const x = p % cw,
          y = (p - x) / cw
        for (let k = 0; k < 8; k++) {
          const u = x + DX[k],
            v = y + DY[k]
          if (u < 0 || v < 0 || u >= cw || v >= ch) continue
          const q = v * cw + u,
            t = c + cost[(v + Y0) * W + u + X0] * (k & 1 ? 7 : 5)
          if (t < best[q]) {
            best[q] = t
            from[q] = k
            push(q, t)
            live++
          }
        }
      }
    const line: [number, number][] = []
    for (let p = goal; p !== first && from[p] >= 0;) {
      const x = p % cw,
        y = (p - x) / cw
      line.push([(x + X0 + 0.5) / s, (y + Y0 + 0.5) / s])
      p -= DY[from[p]] * cw + DX[from[p]]
    }
    line.push([x0, y0])
    line.reverse()
    line[line.length - 1] = [x1, y1]
    // take the pixel stairs out
    for (let r = 0; r < 2; r++) {
      let a = line[0]
      for (let i = 1; i + 1 < line.length; i++) {
        const b = line[i],
          c = line[i + 1]
        line[i] = [(a[0] + b[0] * 2 + c[0]) / 4, (a[1] + b[1] * 2 + c[1]) / 4]
        a = b
      }
    }
    return line
  }
  return { path, snap: strongest }
}
