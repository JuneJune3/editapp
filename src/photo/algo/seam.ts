import { blur, type Bytes, clamp, lab, shrinkMask, shrinkPx } from './num'

export interface ScaleOpts {
  /** areas that keep their shape, 255 fully */ protect?: Uint8Array
  /** go easy on skin colors */ skin?: boolean
  /** 0 to 1: how much of the change follows the content. The rest is plain scaling. */ amount?: number
}

/** Content-aware scaling: paths through the calmest parts of the picture are taken out or added, so what matters keeps its shape. */
export function contentScale(px: Uint8ClampedArray, w: number, h: number, nw: number, nh: number, o: ScaleOpts = {}): Uint8ClampedArray {
  nw = Math.max(1, Math.round(nw))
  nh = Math.max(1, Math.round(nh))
  const part = clamp((o.amount ?? 1) > 1 ? o.amount! / 100 : (o.amount ?? 1))
  let cur = px,
    mask = o.protect ?? null,
    W = w
  // wide changes go in several rounds, so no part of the picture is used up at once
  for (let k = 0; W !== nw && k < 8; k++) {
    const to = nw < W ? Math.max(nw, Math.ceil(W * 0.6)) : Math.min(nw, Math.floor(W * 1.4) + 1),
      r = across(cur, mask, W, h, to, part, !!o.skin)
    cur = r.px
    mask = r.mask
    W = to
  }
  if (W !== nw) {
    cur = across(cur, mask, W, h, nw, 0, false).px
    mask = null
    W = nw
  }
  if (nh !== h) {
    let H = h,
      t = turn(cur, W, H, 4) as Uint8ClampedArray,
      m = mask ? (turn(mask, W, H, 1) as Uint8Array) : null
    for (let k = 0; H !== nh && k < 8; k++) {
      const to = nh < H ? Math.max(nh, Math.ceil(H * 0.6)) : Math.min(nh, Math.floor(H * 1.4) + 1),
        r = across(t, m, H, W, to, part, !!o.skin)
      t = r.px
      m = r.mask
      H = to
    }
    if (H !== nh) t = across(t, m, H, W, nh, 0, false).px
    cur = turn(t, nh, W, 4) as Uint8ClampedArray
  }
  return cur === px ? new Uint8ClampedArray(px) : cur
}
/** Swap rows and columns. */
function turn(a: Bytes, w: number, h: number, ch: number): Bytes {
  const out = new (a.constructor as any)(a.length) as Bytes,
    B = 64
  if (ch === 1) {
    for (let y0 = 0; y0 < h; y0 += B)
      for (let x0 = 0; x0 < w; x0 += B)
        for (let y = y0; y < Math.min(h, y0 + B); y++) for (let x = x0; x < Math.min(w, x0 + B); x++) out[x * h + y] = a[y * w + x]
    return out
  }
  const s = new Uint32Array(a.byteOffset % 4 ? a.slice().buffer : a.buffer, a.byteOffset % 4 ? 0 : a.byteOffset, w * h),
    d = new Uint32Array(out.buffer)
  for (let y0 = 0; y0 < h; y0 += B)
    for (let x0 = 0; x0 < w; x0 += B)
      for (let y = y0; y < Math.min(h, y0 + B); y++) for (let x = x0; x < Math.min(w, x0 + B); x++) d[x * h + y] = s[y * w + x]
  return out
}

/** Change the width. Big pictures look for their paths on a smaller copy; the paths are then followed smoothly at full size. */
function across(
  px: Uint8ClampedArray,
  mask: Uint8Array | null,
  w: number,
  h: number,
  nw: number,
  part: number,
  skin: boolean,
): { px: Uint8ClampedArray; mask: Uint8Array | null } {
  const s = Math.min(1, Math.sqrt(1.1e6 / (w * h))),
    W = s < 1 ? Math.max(8, Math.round(w * s)) : w,
    H = s < 1 ? Math.max(1, Math.round(h * s)) : h,
    small = s < 1 ? shrinkPx(px, w, h, W, H) : px,
    m = mask && s < 1 ? shrinkMask(mask, w, h, W, H) : mask
  const more = nw > w
  let d = Math.round(((Math.abs(nw - w) * W) / w) * part)
  // what's protected can't give way: when it fills nearly the whole width, the rest is scaled plainly
  if (m && d) {
    let most = 0
    for (let y = 0; y < H; y++) {
      let k = 0
      for (let x = 0; x < W; x++) if (m[y * W + x] >= 128) k++
      if (k > most) most = k
    }
    d = Math.min(d, Math.max(0, Math.floor((W - most) * (more ? 0.8 : 0.94))))
  }
  d = Math.min(d, W - 4)
  const gone = d > 0 ? paths(small, m, W, H, d, skin) : null
  // for each row: where every source pixel ends up
  const at = new Float32Array((W + 1) * H)
  for (let y = 0; y < H; y++) {
    let p = 0
    const o = y * (W + 1)
    for (let x = 0; x < W; x++) {
      at[o + x] = p
      p += gone && gone[y * W + x] ? (more ? 2 : 0) : 1
    }
    at[o + W] = p
  }
  const out = new Uint8ClampedArray(nw * h * 4),
    om = mask ? new Uint8Array(nw * h) : null,
    k = nw / (more ? W + Math.max(0, d) : W - Math.max(0, d)),
    row = new Float64Array(W + 1),
    taps = Math.max(1, Math.ceil((W / w / k) * 0.75 - 0.01)),
    wide = ((1 / k) * w) / W
  for (let y = 0; y < h; y++) {
    const v = clamp(((y + 0.5) * H) / h - 0.5, 0, H - 1),
      v0 = Math.floor(v),
      v1 = Math.min(H - 1, v0 + 1),
      f = v - v0,
      a = v0 * (W + 1),
      b = v1 * (W + 1)
    for (let x = 0; x <= W; x++) row[x] = (at[a + x] + (at[b + x] - at[a + x]) * f) * k
    let i = 0
    const base = y * w
    for (let x = 0, q = y * nw * 4; x < nw; x++, q += 4) {
      const c = x + 0.5
      while (i < W - 1 && row[i + 1] <= c) i++
      const len = row[i + 1] - row[i],
        u = ((i + (len > 1e-6 ? clamp((c - row[i]) / len) : 0.5)) * w) / W
      let r = 0,
        g = 0,
        bl = 0,
        al = 0
      for (let t = 0; t < taps; t++) {
        const X = clamp(u - 0.5 + (taps > 1 ? ((t + 0.5) / taps - 0.5) * wide : 0), 0, w - 1),
          x0 = Math.floor(X),
          e = X - x0,
          p = (base + x0) * 4,
          n = x0 + 1 < w ? p + 4 : p
        if (e < 1e-3 && taps === 1) {
          r = px[p]
          g = px[p + 1]
          bl = px[p + 2]
          al = px[p + 3]
          break
        }
        const A = px[p + 3] * (1 - e),
          B = px[n + 3] * e
        r += px[p] * A + px[n] * B
        g += px[p + 1] * A + px[n + 1] * B
        bl += px[p + 2] * A + px[n + 2] * B
        al += A + B
        if (t === taps - 1 && al) {
          r /= al
          g /= al
          bl /= al
          al /= taps
        }
      }
      out[q] = r
      out[q + 1] = g
      out[q + 2] = bl
      out[q + 3] = al
      if (om) om[q >> 2] = mask![base + Math.min(w - 1, Math.floor(u))]
    }
  }
  return { px: out, mask: om }
}

/** Things whose color stands out from the rest of the picture are kept in shape, even when they're smooth inside. */
function apart(px: Bytes, w: number, h: number): Float32Array {
  const s = Math.min(1, 200 / Math.max(w, h)),
    W = Math.max(1, Math.round(w * s)),
    H = Math.max(1, Math.round(h * s)),
    C = lab(shrinkPx(px, w, h, W, H)),
    n = W * H,
    m = [0, 1, 2].map(c => {
      const v: number[] = []
      for (let i = 0; i < n; i++) v.push(C[i * 3 + c])
      v.sort((a, b) => a - b)
      return v[n >> 1]
    }),
    d = new Float32Array(n)
  blur(C, W, H, 1.2, 3)
  for (let i = 0; i < n; i++) d[i] = Math.sqrt((C[i * 3] - m[0]) ** 2 * 0.3 + (C[i * 3 + 1] - m[1]) ** 2 + (C[i * 3 + 2] - m[2]) ** 2)
  const q = Array.from(d).sort((a, b) => a - b),
    lo = q[Math.floor(n * 0.6)],
    hi = Math.max(lo + 12, q[Math.floor(n * 0.97)]),
    out = new Float32Array(w * h)
  for (let y = 0, i = 0; y < h; y++) {
    const o = Math.min(H - 1, Math.floor(y * s)) * W
    for (let x = 0; x < w; x++, i++) out[i] = clamp((d[o + Math.min(W - 1, Math.floor(x * s))] - lo) / (hi - lo)) * 34
  }
  return out
}
/** Find `d` paths from top to bottom that can go with the least harm. Gives 1 for every pixel on one of them. */
function paths(px: Bytes, mask: Uint8Array | null, w: number, h: number, d: number, skin: boolean): Uint8Array {
  const n = w * h,
    gone = new Uint8Array(n),
    I = new Int16Array(n),
    G = new Float32Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) I[i] = (((px[p] * 0.33 + px[p + 1] * 0.5 + px[p + 2] * 0.17) * px[p + 3]) / 255) * 2
  // how busy each place is, a bit spread out, so paths keep some distance from things
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) G[i] = Math.abs(I[i] - I[x < w - 1 ? i + 1 : i]) + Math.abs(I[i] - I[y < h - 1 ? i + w : i])
  blur(G, w, h, Math.max(1.5, w / 250))
  const E = new Int32Array(n),
    Z = apart(px, w, h)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    let e = Math.min(60, G[i] * 0.7) + Z[i]
    if (!px[p + 3]) e = 0
    if (mask) e += mask[i] * mask[i] * 0.3
    if (skin) {
      const r = px[p],
        g = px[p + 1],
        b = px[p + 2],
        cb = -0.169 * r - 0.331 * g + 0.5 * b,
        cr = 0.5 * r - 0.419 * g - 0.081 * b
      if (r > 60 && cb > -45 && cb < 0 && cr > 8 && cr < 45 && r > g) e += 220
    }
    E[i] = e
  }
  // everything is kept packed to the left: `src` tells which column a pixel came from
  const src = new Uint16Array(n),
    M = new Int32Array(n),
    used = new Uint8Array(n),
    way = new Int32Array(h)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) src[i] = x
  let cw = w,
    left = d
  while (left > 0) {
    for (let x = 0; x < cw; x++) M[x] = E[x] + Math.abs(I[x < cw - 1 ? x + 1 : x] - I[x ? x - 1 : x])
    for (let y = 1; y < h; y++) {
      const o = y * w,
        u = o - w
      for (let x = 0; x < cw; x++) {
        const i = o + x,
          l = x ? I[i - 1] : I[i],
          r = x < cw - 1 ? I[i + 1] : I[i],
          t = I[u + x],
          c = Math.abs(r - l)
        let b = M[u + x] + c
        if (x) {
          const v = M[u + x - 1] + c + Math.abs(t - l)
          if (v < b) b = v
        }
        if (x < cw - 1) {
          const v = M[u + x + 1] + c + Math.abs(t - r)
          if (v < b) b = v
        }
        M[i] = b + E[i]
      }
    }
    // several paths at a time, as long as they're about as good as the best and don't cross
    const end = (h - 1) * w,
      ends = Array.from({ length: cw }, (_, x) => x).sort((a, b) => M[end + a] - M[end + b]),
      want = Math.min(left, Math.max(1, Math.round(cw / 220))),
      lim = M[end + ends[0]] * 1.3 + h * 3
    used.fill(0)
    let got = 0
    for (let q = 0; q < ends.length && got < want; q++) {
      let x = ends[q]
      if (got && M[end + x] > lim) break
      if (used[end + x]) continue
      way[h - 1] = x
      let ok = true
      for (let y = h - 1; y > 0; y--) {
        const i = y * w + x,
          u = i - w,
          l = x ? I[i - 1] : I[i],
          r = x < cw - 1 ? I[i + 1] : I[i],
          t = I[u]
        let b = 2e9,
          at = -1
        if (!used[u]) {
          b = M[u]
          at = x
        }
        if (x && !used[u - 1] && !(used[u] && used[i - 1])) {
          const v = M[u - 1] + Math.abs(t - l)
          if (v < b) {
            b = v
            at = x - 1
          }
        }
        if (x < cw - 1 && !used[u + 1] && !(used[u] && used[i + 1])) {
          const v = M[u + 1] + Math.abs(t - r)
          if (v < b) {
            b = v
            at = x + 1
          }
        }
        if (at < 0) {
          ok = false
          break
        }
        way[y - 1] = x = at
      }
      if (!ok) continue
      for (let y = 0; y < h; y++) used[y * w + way[y]] = 1
      got++
    }
    for (let y = 0; y < h; y++) {
      const o = y * w
      let t = o
      for (let i = o, e = o + cw; i < e; i++) {
        if (used[i]) {
          gone[o + src[i]] = 1
          if (i > o) E[t - 1] += 14
          if (i + 1 < e) E[i + 1] += 14
          continue
        }
        if (t !== i) {
          I[t] = I[i]
          E[t] = E[i]
          src[t] = src[i]
        }
        t++
      }
    }
    cw -= got
    left -= got
  }
  return gone
}
