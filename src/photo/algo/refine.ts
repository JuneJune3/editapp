import { smooth as round } from './morph'
import { blur, boxOf, type Box, type Bytes, clamp, cut, nearest, paste, rng, shrinkMask, shrinkPx, widen } from './num'

export interface RefineOpts {
  /** how many pixels on both sides of the border are looked at again */ radius: number
  /** keep crisp borders crisp and only treat hair and fur as soft */ smart?: boolean
  /** 0 to 100: rounds off a jagged border */ smooth?: number
  /** pixels of blur */ feather?: number
  /** 0 to 100: makes soft borders harder */ contrast?: number
  /** -100 to 100: moves the border in or out */ shift?: number
  /** areas brushed with the refine brush, looked at again as a whole */ band?: Uint8Array
}
/** Work out the exact see-through border of a selection. Good with hair, fur and leaves. Gives a new selection. */
export function refineEdge(px: Bytes, w: number, h: number, sel: Uint8Array, o: RefineOpts): Uint8Array {
  const out = new Uint8Array(sel),
    R = Math.max(0, o.radius),
    b0 = boxOf(sel, w, h),
    b1 = o.band ? boxOf(o.band, w, h, 128) : null,
    b: Box | null = b0 && b1 ? [Math.min(b0[0], b1[0]), Math.min(b0[1], b1[1]), Math.max(b0[2], b1[2]), Math.max(b0[3], b1[3])] : (b0 ?? b1)
  if (!b) return out
  // the sliders that come after the hard part are moved a lot, so the last result is kept
  const key = [w, h, R, !!o.smart, print(px), print(sel), o.band ? print(o.band) : 0].join(),
    c = widen(b, Math.ceil(R) + 24 + Math.ceil((o.feather ?? 0) * 3), w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    n = cw * ch,
    S = cut(sel, w, c, 1)
  let m: Uint8Array = S
  if (last?.key === key && last.m.length === n) m = last.m.slice()
  else if (R >= 0.5 || b1) {
    m = redo(cut(px, w, c, 4), S, o.band ? cut(o.band, w, c, 1) : null, cw, ch, R, !!o.smart)
  }
  if ((R >= 0.5 || b1) && last?.key !== key) last = { key, m: m.slice() }
  if (o.smooth) m = round(m, cw, ch, o.smooth * 0.14)
  if (o.shift) m = move(m, cw, ch, (o.shift / 100) * Math.max(1, R * 0.35, (o.feather ?? 0) * 0.8))
  if (o.feather) {
    const f = blur(Float32Array.from(m), cw, ch, o.feather)
    for (let i = 0; i < n; i++) m[i] = f[i] + 0.5
  }
  if (o.contrast) {
    const k = 1 / Math.max(0.02, 1 - o.contrast / 100)
    for (let i = 0; i < n; i++) m[i] = clamp((m[i] - 127.5) * k + 127.5, 0, 255) + 0.5
  }
  paste(out, w, c, m, 1)
  return out
}
let last: { key: string; m: Uint8Array } | null = null
/** A number that stands for an array's content. */
function print(a: Bytes): number {
  const n = a.length >> 2,
    v = a.byteOffset & 3 ? null : new Uint32Array(a.buffer, a.byteOffset, n)
  let h = a.length | 0
  if (v) for (let i = 0; i < n; i++) h = Math.imul(h ^ v[i], 0x5bd1e995) ^ (h >>> 13)
  else for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 0x5bd1e995) ^ (h >>> 13)
  for (let i = n * 4; i < a.length; i++) h = Math.imul(h ^ a[i], 0x5bd1e995)
  return h >>> 0
}
/** Look at the border again. How that's done depends on the size. */
function redo(px: Bytes, S: Uint8Array, Z: Uint8Array | null, w: number, h: number, R: number, smart: boolean): Uint8Array {
  if (w * h <= 2.2e6) return settle(px, S, Z, w, h, R, smart)
  if (w * h > 4.5e6 && R >= 4) {
    const W = w >> 1,
      H = h >> 1,
      half = shrinkPx(px, w, h, W, H)
    return raise(px, half, redo(half, shrinkMask(S, w, h, W, H), Z && shrinkMask(Z, w, h, W, H), W, H, R / 2, smart), w, h, W, H)
  }
  // big ones go square by square. Neighbors overlap a bit and fade into each other.
  const Q = 1100,
    V = 14,
    pad = Math.ceil(R) + 40,
    m = S.slice()
  for (let y = 0; y < h; y += Q)
    for (let x = 0; x < w; x += Q) {
      const t = widen([x, y, Math.min(w, x + Q), Math.min(h, y + Q)], pad, w, h),
        tw = t[2] - t[0],
        s = cut(S, w, t, 1),
        z = Z && cut(Z, w, t, 1),
        first = s[0] >= 128
      if (!s.some(v => v >= 128 !== first) && !z?.some(v => v >= 128)) continue
      const r = settle(cut(px, w, t, 4), s, z, tw, t[3] - t[1], R, smart)
      for (let v = Math.max(0, y - V); v < Math.min(h, y + Q + V); v++)
        for (let u = Math.max(0, x - V); u < Math.min(w, x + Q + V); u++) {
          const k = Math.min(x ? (u - x + V + 0.5) / (V * 2) : 1, y ? (v - y + V + 0.5) / (V * 2) : 1),
            i = v * w + u,
            q = r[(v - t[1]) * tw + u - t[0]]
          m[i] = k >= 1 ? q : m[i] + (q - m[i]) * k + 0.5
        }
    }
  return m
}
/** Bring a border from half the size to full size. Around each spot, how solid it is follows its color in a simple way: that rule is found on the small copy and used on the big one, which brings back the fine hair. */
function raise(px: Bytes, small: Bytes, t: Uint8Array, w: number, h: number, W: number, H: number): Uint8Array {
  const id = new Int32Array(W * H).fill(-1),
    rule: number[] = [],
    r = 2
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const y0 = Math.max(0, y - r),
        y1 = Math.min(H - 1, y + r),
        x0 = Math.max(0, x - r),
        x1 = Math.min(W - 1, x + r)
      let lo = 255,
        hi = 0
      for (let v = y0; v <= y1; v++)
        for (let j = v * W + x0, e = v * W + x1; j <= e; j++) {
          const c = t[j]
          if (c < lo) lo = c
          if (c > hi) hi = c
        }
      if (hi - lo < 4) continue
      let n = 0,
        a = 0,
        R = 0,
        G = 0,
        B = 0,
        rr = 0,
        rg = 0,
        rb = 0,
        gg = 0,
        gb = 0,
        bb = 0,
        ra = 0,
        ga = 0,
        ba = 0
      for (let v = y0; v <= y1; v++)
        for (let j = v * W + x0, e = v * W + x1; j <= e; j++) {
          const p = j * 4,
            X = small[p],
            Y = small[p + 1],
            Q = small[p + 2],
            c = t[j]
          n++
          a += c
          R += X
          G += Y
          B += Q
          rr += X * X
          rg += X * Y
          rb += X * Q
          gg += Y * Y
          gb += Y * Q
          bb += Q * Q
          ra += X * c
          ga += Y * c
          ba += Q * c
        }
      a /= n
      R /= n
      G /= n
      B /= n
      const e = 9,
        A = rr / n - R * R + e,
        B1 = rg / n - R * G,
        C = rb / n - R * B,
        D = gg / n - G * G + e,
        E = gb / n - G * B,
        F = bb / n - B * B + e,
        i0 = D * F - E * E,
        i1 = C * E - B1 * F,
        i2 = B1 * E - C * D,
        det = 1 / (A * i0 + B1 * i1 + C * i2),
        cr = ra / n - R * a,
        cg = ga / n - G * a,
        cb = ba / n - B * a
      const kr = (i0 * cr + i1 * cg + i2 * cb) * det,
        kg = (i1 * cr + (A * F - C * C) * cg + (B1 * C - A * E) * cb) * det,
        kb = (i2 * cr + (B1 * C - A * E) * cg + (A * D - B1 * B1) * cb) * det
      id[i] = rule.length
      rule.push(kr, kg, kb, a - kr * R - kg * G - kb * B)
    }
  const out = new Uint8Array(w * h)
  for (let y = 0, i = 0; y < h; y++) {
    const v = clamp(((y + 0.5) * H) / h - 0.5, 0, H - 1),
      v0 = Math.floor(v),
      v1 = Math.min(H - 1, v0 + 1),
      fy = v - v0
    for (let x = 0; x < w; x++, i++) {
      const u = clamp(((x + 0.5) * W) / w - 0.5, 0, W - 1),
        u0 = Math.floor(u),
        u1 = Math.min(W - 1, u0 + 1),
        fx = u - u0,
        q0 = v0 * W + u0,
        q1 = v0 * W + u1,
        q2 = v1 * W + u0,
        q3 = v1 * W + u1
      if (id[q0] < 0 && id[q1] < 0 && id[q2] < 0 && id[q3] < 0) {
        out[i] = t[q0]
        continue
      }
      const p = i * 4,
        at = (q: number) => {
          const k = id[q]
          return k < 0 ? t[q] : rule[k] * px[p] + rule[k + 1] * px[p + 1] + rule[k + 2] * px[p + 2] + rule[k + 3]
        }
      out[i] = clamp((at(q0) * (1 - fx) + at(q1) * fx) * (1 - fy) + (at(q2) * (1 - fx) + at(q3) * fx) * fy, 0, 255) + 0.5
    }
  }
  return out
}
/** The new border for one piece: pixels near the old one, and brushed ones, are looked at again. Gives 0 to 255. */
function settle(px: Bytes, S: Uint8Array, Z: Uint8Array | null, w: number, h: number, R: number, smart: boolean): Uint8Array {
  const n = w * h,
    din = nearest(i => S[i] >= 128, w, h, false).d2,
    dout = nearest(i => S[i] < 128, w, h, false).d2,
    open = new Uint8Array(n),
    a = new Float32Array(n),
    r2 = R * R
  let any = 0
  for (let i = 0; i < n; i++) {
    const on = S[i] >= 128
    if ((R >= 0.5 && (on ? dout[i] : din[i]) <= r2) || (Z && Z[i] >= 128)) {
      open[i] = 1
      a[i] = S[i] / 255
      any++
    } else a[i] = on ? 1 : 0
  }
  if (!any) return S.slice()
  // many pixels: a copy at half the size sorts out which ones are plainly in or out, so only the doubtful ones are left
  const warm = any > 2e4 && w > 60 && h > 60
  if (warm) {
    const W = w >> 1,
      H = h >> 1,
      t = settle(shrinkPx(px, w, h, W, H), shrinkMask(S, w, h, W, H), Z && shrinkMask(Z, w, h, W, H), W, H, R / 2, false)
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        if (!open[i]) continue
        const X = Math.min(W - 1, x >> 1),
          Y = Math.min(H - 1, y >> 1)
        let lo = 255,
          hi = 0
        for (let v = Math.max(0, Y - 1); v <= Math.min(H - 1, Y + 1); v++)
          for (let u = Math.max(0, X - 1); u <= Math.min(W - 1, X + 1); u++) {
            const c = t[v * W + u]
            if (c < lo) lo = c
            if (c > hi) hi = c
          }
        if (lo >= 250) {
          a[i] = 1
          open[i] = 0
          any--
        } else if (hi <= 5) {
          a[i] = 0
          open[i] = 0
          any--
        } else a[i] = t[Y * W + X] / 255
      }
    if (!any) return Uint8Array.from(a, v => v * 255)
  }
  solve(px, a, open, w, h, din, dout, Math.max(3, R), warm)
  if (smart) crisp(a, open, Z, w, h, R)
  const m = new Uint8Array(n)
  for (let i = 0; i < n; i++) m[i] = clamp(a[i]) * 255 + 0.5
  return m
}
/** Move a soft border by a part of a pixel or many, keeping its softness. */
function move(a: Uint8Array, w: number, h: number, r: number): Uint8Array {
  let m: Uint8Array = Uint8Array.from(a)
  const up = r > 0
  r = Math.abs(r)
  for (let k = 0; r > 0; k++, r--) {
    const t = new Uint8Array(m),
      f = Math.min(1, r),
      all = k % 5 === 1 || k % 5 === 3
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        const l = x ? i - 1 : i,
          q = x < w - 1 ? i + 1 : i,
          u = y ? -w : 0,
          d = y < h - 1 ? w : 0,
          v = m[i]
        let b = up ? Math.max(v, m[l], m[q], m[i + u], m[i + d]) : Math.min(v, m[l], m[q], m[i + u], m[i + d])
        if (all) b = up ? Math.max(b, m[l + u], m[q + u], m[l + d], m[q + d]) : Math.min(b, m[l + u], m[q + u], m[l + d], m[q + d])
        if (b !== v) t[i] = v + (b - v) * f + 0.5
      }
    m = t
  }
  return m
}
/** Where the border turned out to be hard, clear the haze around it and leave a clean one pixel edge. */
function crisp(a: Float32Array, open: Uint8Array, Z: Uint8Array | null, w: number, h: number, R: number) {
  const n = w * h,
    soft = new Float32Array(n),
    all = new Float32Array(n)
  for (let i = 0; i < n; i++)
    if (open[i]) {
      all[i] = 1
      const v = a[i]
      soft[i] = v > 0.06 && v < 0.94 ? 1 : 0
    }
  const s = Math.max(1.5, R * 0.6)
  blur(soft, w, h, s)
  blur(all, w, h, s)
  const usual = Math.min(0.9, 2.6 / Math.max(3, 2 * R))
  const din = nearest(i => a[i] >= 0.5, w, h, false).d2,
    dout = nearest(i => a[i] < 0.5, w, h, false).d2
  for (let i = 0; i < n; i++) {
    if (!open[i] || (Z && Z[i] >= 128)) continue
    const k = clamp((soft[i] / (all[i] || 1) - usual) / (usual * 0.9 + 0.08))
    if (k === 1) continue
    const d = a[i] >= 0.5 ? dout[i] : din[i],
      hard = d > 4.1 ? (a[i] >= 0.5 ? 1 : 0) : clamp((a[i] - 0.5) * 1.35 + 0.5)
    a[i] = hard + (a[i] - hard) * k
  }
}

/**
 * Finds how solid each open pixel is. First every pixel looks for the pair of sure colors, one from inside and one from outside, that mixes best to its own.
 * Then a smoothing step that follows the lines in the picture takes out the noise.
 */
function solve(
  px: Bytes,
  a: Float32Array,
  open: Uint8Array,
  w: number,
  h: number,
  din: Float32Array,
  dout: Float32Array,
  R: number,
  warm = false,
) {
  const n = w * h,
    U: number[] = []
  for (let i = 0; i < n; i++) if (open[i]) U.push(i)
  warm &&= U.length > 5e4 // small ones can afford a fresh start
  const sureF = nearest(i => !open[i] && a[i] > 0.5, w, h),
    sureB = nearest(i => !open[i] && a[i] <= 0.5, w, h)
  if (sureF.at[U[0]] < 0 || sureB.at[U[0]] < 0) return
  // samples: sure pixels close to the open ones, sorted by brightness so that neighbors in the list look alike
  const rand = rng(7),
    side = (d: { d2: Float32Array; at: Int32Array }, inside: boolean) => {
      const list: number[] = [],
        seen = new Uint8Array(n)
      for (const i of U) {
        const j = d.at[i]
        if (!seen[j]) {
          seen[j] = 1
          list.push(j)
        }
      }
      for (const i of U) {
        const r = rand(),
          x = (i % w) + (r % 19) - 9,
          y = Math.floor(i / w) + ((r >>> 8) % 19) - 9,
          j = y * w + x
        if (x >= 0 && y >= 0 && x < w && y < h && !open[j] && !seen[j] && a[j] > 0.5 === inside) {
          seen[j] = 1
          list.push(j)
        }
      }
      let l = list
      if (l.length > 6000) {
        const k = l.length / 6000
        l = Array.from({ length: 6000 }, (_, j) => list[Math.floor(j * k)])
      }
      // each sample is the average of itself and its sure neighbors, which takes the grain out
      const N = l.length,
        col = new Float32Array(N * 3),
        lum = new Float32Array(N)
      l.forEach((i, j) => {
        const x = i % w
        let r = 0,
          g = 0,
          b = 0,
          m = 0
        for (const q of [i, i, x ? i - 1 : i, x < w - 1 ? i + 1 : i, i >= w ? i - w : i, i + w < n ? i + w : i])
          if (!open[q] && a[q] > 0.5 === inside) {
            r += px[q * 4]
            g += px[q * 4 + 1]
            b += px[q * 4 + 2]
            m++
          }
        col[j * 3] = r / m
        col[j * 3 + 1] = g / m
        col[j * 3 + 2] = b / m
        lum[j] = (r / m) * 0.3 + (g / m) * 0.59 + (b / m) * 0.11
      })
      const ord = Array.from(l.keys()).sort((p, q) => lum[p] - lum[q]),
        C = new Float32Array(N * 3),
        X = new Float32Array(N),
        Y = new Float32Array(N),
        idx = new Int32Array(n).fill(-1)
      ord.forEach((j, k) => {
        C[k * 3] = col[j * 3]
        C[k * 3 + 1] = col[j * 3 + 1]
        C[k * 3 + 2] = col[j * 3 + 2]
        X[k] = l[j] % w
        Y[k] = Math.floor(l[j] / w)
        idx[l[j]] = k
      })
      return { N, C, X, Y, idx }
    }
  const F = side(sureF, true),
    B = side(sureB, false),
    fi = new Int32Array(n).fill(-1),
    bi = new Int32Array(n).fill(-1),
    co = new Float32Array(n),
    near = (i: number, d: { at: Int32Array }, s: { idx: Int32Array; N: number }) => {
      const k = s.idx[d.at[i]]
      return k < 0 ? rand() % s.N : k
    }
  let mix = 0
  const cost = (i: number, x: number, y: number, f: number, b: number, kf: number, kb: number) => {
    const p = i * 4,
      f3 = f * 3,
      b3 = b * 3,
      r = px[p],
      g = px[p + 1],
      u = px[p + 2],
      br = B.C[b3],
      bg = B.C[b3 + 1],
      bb = B.C[b3 + 2],
      dr = F.C[f3] - br,
      dg = F.C[f3 + 1] - bg,
      db = F.C[f3 + 2] - bb,
      l = dr * dr + dg * dg + db * db
    let t = l < 1 ? 0.5 : ((r - br) * dr + (g - bg) * dg + (u - bb) * db) / l
    t = t < 0 ? 0 : t > 1 ? 1 : t
    mix = t
    const er = r - br - dr * t,
      eg = g - bg - dg * t,
      eb = u - bb - db * t,
      fx = F.X[f] - x,
      fy = F.Y[f] - y,
      bx = B.X[b] - x,
      by = B.Y[b] - y
    return (
      Math.sqrt(er * er + eg * eg + eb * eb) +
      1.6 * (Math.sqrt(fx * fx + fy * fy) * kf + Math.sqrt(bx * bx + by * by) * kb) +
      90 / Math.sqrt(l + 9) +
      20 * t * (1 - t)
    ) // a color that's there as it is beats a mix that happens to look the same
  }
  for (const i of U) {
    fi[i] = near(i, sureF, F)
    bi[i] = near(i, sureB, B)
    const x = i % w,
      y = (i - x) / w
    co[i] = cost(i, x, y, fi[i], bi[i], 1 / (Math.sqrt(sureF.d2[i]) + 2), 1 / (Math.sqrt(sureB.d2[i]) + 2))
  }
  const rounds = warm ? 3 : U.length > 15e4 ? 4 : 7
  for (let r = 0; r < rounds; r++)
    for (let k = 0; k < U.length; k++) {
      const i = U[r & 1 ? U.length - 1 - k : k],
        x = i % w,
        y = (i - x) / w,
        st = r & 1 ? 1 : -1,
        kf = 1 / (Math.sqrt(sureF.d2[i]) + 2),
        kb = 1 / (Math.sqrt(sureB.d2[i]) + 2)
      let f = fi[i],
        b = bi[i],
        e = co[i]
      for (const j of [x + st >= 0 && x + st < w ? i + st : -1, i + st * w])
        if (j >= 0 && j < n && fi[j] >= 0) {
          const c = cost(i, x, y, fi[j], bi[j], kf, kb)
          if (c < e) {
            e = c
            f = fi[j]
            b = bi[j]
          }
        }
      for (let q = Math.max(F.N, B.N); q >= 1; q = (q / 3) | 0) {
        const s = f + Math.round(((rand() % 2001) / 1000 - 1) * Math.min(q, F.N)),
          t = b + Math.round(((rand() % 2001) / 1000 - 1) * Math.min(q, B.N))
        if (s < 0 || t < 0 || s >= F.N || t >= B.N) continue
        const c = cost(i, x, y, s, t, kf, kb)
        if (c < e) {
          e = c
          f = s
          b = t
        }
      }
      fi[i] = f
      bi[i] = b
      co[i] = e
    }
  // take the average of what the neighbors found, better finds count more; how well it fits says how far it can be trusted
  const sure = new Float32Array(n),
    est = new Float32Array(n)
  for (const i of U) {
    const x = i % w,
      y = (i - x) / w
    let s = 0,
      t = 0,
      best = 1e9
    for (let v = -1; v <= 1; v++)
      for (let u = -1; u <= 1; u++) {
        const X = x + u,
          Y = y + v,
          j = Y * w + X
        if (X < 0 || Y < 0 || X >= w || Y >= h || fi[j] < 0) continue
        const c = cost(i, x, y, fi[j], bi[j], 0, 0),
          k = Math.exp(-c * 0.35)
        s += mix * k
        t += k
        if (c < best) best = c
      }
    est[i] = t ? s / t : a[i]
    const f = fi[i] * 3,
      b = bi[i] * 3,
      l = Math.sqrt((F.C[f] - B.C[b]) ** 2 + (F.C[f + 1] - B.C[b + 1]) ** 2 + (F.C[f + 2] - B.C[b + 2]) ** 2)
    sure[i] = Math.exp(-best * 0.12) * clamp((l - 8) / 40)
  }
  // where the colors can't tell, lean a little on the selection that came in
  const want = new Float32Array(n),
    pull = new Float32Array(n)
  for (const i of U) {
    const s = dout[i] ? Math.sqrt(dout[i]) - 0.5 : 0.5 - Math.sqrt(din[i]),
      old = clamp(0.5 + s / 3),
      far = Math.abs(s) / R,
      k = 0.03 * (1 - sure[i]) ** 2 + 0.012 * far * far,
      c = 0.12 * sure[i] + 1e-4
    pull[i] = k + c
    want[i] = (old * k + est[i] * c) / pull[i]
    if (!warm) a[i] = want[i]
  }
  follow(px, a, open, U, want, pull, w, h, warm ? 14 : 40)
}
/** Make `a` run smoothly along colors: inside each 3 by 3 square it should be a straight mix of the colors there. Solved step by step, only for the open pixels. */
function follow(
  px: Bytes,
  a: Float32Array,
  open: Uint8Array,
  U: number[],
  want: Float32Array,
  pull: Float32Array,
  w: number,
  h: number,
  most: number,
) {
  const n = w * h,
    mark = new Uint8Array(n),
    win: number[] = []
  for (const i of U) {
    const x = i % w,
      y = (i - x) / w
    for (let v = Math.max(1, y - 1); v <= Math.min(h - 2, y + 1); v++)
      for (let u = Math.max(1, x - 1); u <= Math.min(w - 2, x + 1); u++) {
        const j = v * w + u
        if (!mark[j]) {
          mark[j] = 1
          win.push(j)
        }
      }
  }
  const M = win.length,
    Q = new Float32Array(M * 9),
    I = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    I[i * 3] = px[i * 4] / 255
    I[i * 3 + 1] = px[i * 4 + 1] / 255
    I[i * 3 + 2] = px[i * 4 + 2] / 255
  }
  const O = [-w - 1, -w, -w + 1, -1, 0, 1, w - 1, w, w + 1]
  for (let k = 0; k < M; k++) {
    const c = win[k]
    let r = 0,
      g = 0,
      b = 0,
      rr = 0,
      rg = 0,
      rb = 0,
      gg = 0,
      gb = 0,
      bb = 0
    for (let q = 0; q < 9; q++) {
      const p = (c + O[q]) * 3,
        R = I[p],
        G = I[p + 1],
        B = I[p + 2]
      r += R
      g += G
      b += B
      rr += R * R
      rg += R * G
      rb += R * B
      gg += G * G
      gb += G * B
      bb += B * B
    }
    r /= 9
    g /= 9
    b /= 9
    const e = 1.5e-5,
      A = rr / 9 - r * r + e,
      B1 = rg / 9 - r * g,
      C = rb / 9 - r * b,
      D = gg / 9 - g * g + e,
      E = gb / 9 - g * b,
      F = bb / 9 - b * b + e,
      i0 = D * F - E * E,
      i1 = C * E - B1 * F,
      i2 = B1 * E - C * D,
      det = 1 / (A * i0 + B1 * i1 + C * i2),
      o = k * 9
    Q[o] = r
    Q[o + 1] = g
    Q[o + 2] = b
    Q[o + 3] = i0 * det
    Q[o + 4] = i1 * det
    Q[o + 5] = i2 * det
    Q[o + 6] = (A * F - C * C) * det
    Q[o + 7] = (B1 * C - A * E) * det
    Q[o + 8] = (A * D - B1 * B1) * det
  }
  /** out = what each pixel differs from the straight mix in all squares it's in */
  const apply = (v: Float32Array, out: Float32Array) => {
    out.fill(0)
    for (let k = 0; k < M; k++) {
      const c = win[k],
        o = k * 9,
        r = Q[o],
        g = Q[o + 1],
        b = Q[o + 2]
      let m = 0,
        x = 0,
        y = 0,
        z = 0
      for (let q = 0; q < 9; q++) {
        const p = c + O[q],
          t = v[p],
          s = p * 3
        m += t
        x += (I[s] - r) * t
        y += (I[s + 1] - g) * t
        z += (I[s + 2] - b) * t
      }
      m /= 9
      x /= 9
      y /= 9
      z /= 9
      const A = Q[o + 3] * x + Q[o + 4] * y + Q[o + 5] * z,
        B = Q[o + 4] * x + Q[o + 6] * y + Q[o + 7] * z,
        C = Q[o + 5] * x + Q[o + 7] * y + Q[o + 8] * z,
        d = m - A * r - B * g - C * b
      for (let q = 0; q < 9; q++) {
        const p = c + O[q],
          s = p * 3
        out[p] += v[p] - (A * I[s] + B * I[s + 1] + C * I[s + 2] + d)
      }
    }
  }
  // conjugate gradients with a simple scaling
  const N = U.length,
    r = new Float32Array(N),
    d = new Float32Array(n),
    t = new Float32Array(n),
    diag = new Float32Array(N)
  apply(a, t)
  let rz = 0,
    r0 = 0
  for (let k = 0; k < N; k++) {
    const i = U[k]
    diag[k] = 1 / (6 + pull[i])
    r[k] = pull[i] * (want[i] - a[i]) - t[i]
    d[i] = r[k] * diag[k]
    rz += r[k] * d[i]
  }
  r0 = rz
  for (let it = 0, max = Math.min(most, N > 15e4 ? 14 : N > 6e4 ? 25 : 40); it < max && rz > r0 * 1e-5; it++) {
    apply(d, t)
    let dq = 0
    for (let k = 0; k < N; k++) {
      const i = U[k]
      t[i] += pull[i] * d[i]
      dq += d[i] * t[i]
    }
    if (dq <= 0) break
    const al = rz / dq
    let z = 0
    for (let k = 0; k < N; k++) {
      const i = U[k]
      a[i] += al * d[i]
      r[k] -= al * t[i]
      z += r[k] * r[k] * diag[k]
    }
    const be = z / rz
    rz = z
    for (let k = 0; k < N; k++) {
      const i = U[k]
      d[i] = r[k] * diag[k] + be * d[i]
    }
  }
  // almost clear and almost solid become clear and solid
  for (const i of U) if (open[i]) a[i] = clamp((a[i] - 0.02) / 0.96)
}

/** Give half see-through border pixels the color of the thing itself, without what was behind it. `amount` goes from 0 to 1. */
export function decontaminate(px: Uint8ClampedArray, w: number, h: number, alpha: Uint8Array, amount: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px),
    part = new Uint8Array(w * h)
  let any = 0
  for (let i = 0; i < part.length; i++)
    if (alpha[i] && alpha[i] < 255) {
      part[i] = 1
      any++
    }
  if (!any || !(amount > 0)) return out
  const c = widen(boxOf(part, w, h)!, 32, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    P = cut(px, w, c, 4),
    A = cut(alpha, w, c, 1),
    { F } = split(P, A, cw, ch),
    k = Math.min(1, amount)
  for (let i = 0; i < A.length; i++) if (A[i] && A[i] < 255) for (let s = 0; s < 3; s++) P[i * 4 + s] += (F[i * 3 + s] - P[i * 4 + s]) * k
  paste(out, w, c, P, 4)
  return out
}
/** Split a picture into the thing and what's behind it, given how solid each pixel is. Starts tiny and refines size by size. */
function split(px: Uint8ClampedArray, alpha: Uint8Array, w: number, h: number): { F: Float32Array; B: Float32Array } {
  let F = new Float32Array(3),
    B = new Float32Array(3),
    pw = 1,
    ph = 1
  const steps = Math.max(1, Math.ceil(Math.log2(Math.max(w, h))))
  {
    const n = w * h
    let f = 0,
      b = 0
    for (let i = 0; i < n; i += 7) {
      const a = alpha[i] / 255
      f += a
      b += 1 - a
      for (let s = 0; s < 3; s++) {
        F[s] += px[i * 4 + s] * a
        B[s] += px[i * 4 + s] * (1 - a)
      }
    }
    for (let s = 0; s < 3; s++) {
      F[s] /= f || 1
      B[s] /= b || 1
    }
  }
  for (let l = 1; l <= steps; l++) {
    const W = Math.max(1, Math.round(w ** (l / steps))),
      H = Math.max(1, Math.round(h ** (l / steps))),
      last = l === steps,
      N = W * H,
      f = new Float32Array(N * 3),
      b = new Float32Array(N * 3),
      I = last ? px : solid(px, w, h, W, H),
      a = new Float32Array(N)
    for (let y = 0, i = 0; y < H; y++)
      for (let x = 0; x < W; x++, i++) {
        const o = Math.min(ph - 1, Math.floor((y * ph) / H)) * pw + Math.min(pw - 1, Math.floor((x * pw) / W))
        for (let s = 0; s < 3; s++) {
          f[i * 3 + s] = F[o * 3 + s]
          b[i * 3 + s] = B[o * 3 + s]
        }
        const v = last
          ? alpha[i]
          : alpha[Math.min(h - 1, Math.floor(((y + 0.5) * h) / H)) * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / W))]
        a[i] = v / 255
      }
    const rounds = Math.max(W, H) <= 32 ? 10 : last ? 3 : 2
    for (let r = 0; r < rounds; r++)
      for (let y = 0, i = 0; y < H; y++)
        for (let x = 0; x < W; x++, i++) {
          const v = a[i],
            u = 1 - v
          if (r && (v === 0 || v === 1) && last) continue
          let a0 = v * v,
            a1 = u * u,
            f0 = 0,
            f1 = 0,
            f2 = 0,
            b0 = 0,
            b1 = 0,
            b2 = 0
          for (let q = 0; q < 4; q++) {
            const j = q === 0 ? (x ? i - 1 : i) : q === 1 ? (x < W - 1 ? i + 1 : i) : q === 2 ? (y ? i - W : i) : y < H - 1 ? i + W : i,
              d = Math.abs(v - a[j]) + 5e-3
            a0 += d
            a1 += d
            const p = j * 3
            f0 += f[p] * d
            f1 += f[p + 1] * d
            f2 += f[p + 2] * d
            b0 += b[p] * d
            b1 += b[p + 1] * d
            b2 += b[p + 2] * d
          }
          const c = v * u,
            det = 1 / (a0 * a1 - c * c),
            p = i * 3,
            q = i * 4,
            R = I[q],
            G = I[q + 1],
            E = I[q + 2]
          f0 += v * R
          f1 += v * G
          f2 += v * E
          b0 += u * R
          b1 += u * G
          b2 += u * E
          f[p] = clamp((a1 * f0 - c * b0) * det, 0, 255)
          f[p + 1] = clamp((a1 * f1 - c * b1) * det, 0, 255)
          f[p + 2] = clamp((a1 * f2 - c * b2) * det, 0, 255)
          b[p] = clamp((a0 * b0 - c * f0) * det, 0, 255)
          b[p + 1] = clamp((a0 * b1 - c * f1) * det, 0, 255)
          b[p + 2] = clamp((a0 * b2 - c * f2) * det, 0, 255)
        }
    F = f
    B = b
    pw = W
    ph = H
  }
  return { F, B }
}
/** A smaller copy that takes one pixel for each, so its colors go with the see-through values taken the same way. */
function solid(px: Uint8ClampedArray, w: number, h: number, W: number, H: number) {
  const o = new Uint8ClampedArray(W * H * 4)
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i += 4) {
      const p = (Math.min(h - 1, Math.floor(((y + 0.5) * h) / H)) * w + Math.min(w - 1, Math.floor(((x + 0.5) * w) / W))) * 4
      o[i] = px[p]
      o[i + 1] = px[p + 1]
      o[i + 2] = px[p + 2]
      o[i + 3] = 255
    }
  return o
}
