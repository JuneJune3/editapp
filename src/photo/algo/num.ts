/** Number helpers the picture tools share. Everything works on plain arrays, so it runs in a worker as well as in tests. */
export type Bytes = Uint8Array | Uint8ClampedArray
export type Box = [number, number, number, number]
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)

/** Random whole numbers that repeat for the same seed. */
export function rng(seed: number) {
  let s = (seed | 0) ^ 0x9e3779b9
  if (!s) s = 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return s >>> 0
  }
}

/** The box around everything at or above `min`: x0, y0, x1, y1, or null when there's nothing. */
export function boxOf(a: Bytes, w: number, h: number, min = 1): Box | null {
  let x0 = w,
    x1 = -1,
    y0 = -1,
    y1 = -1
  for (let y = 0; y < h; y++) {
    const p = y * w
    let l = 0
    while (l < w && a[p + l] < min) l++
    if (l === w) continue
    let r = w - 1
    while (a[p + r] < min) r--
    if (y0 < 0) y0 = y
    y1 = y
    if (l < x0) x0 = l
    if (r > x1) x1 = r
  }
  return y0 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]
}
export const widen = (b: Box, m: number, w: number, h: number): Box => [
  Math.max(0, b[0] - m),
  Math.max(0, b[1] - m),
  Math.min(w, b[2] + m),
  Math.min(h, b[3] + m),
]
/** Copy a rectangle out, `ch` bytes a pixel. */
export function cut<A extends Bytes | Float32Array>(a: A, w: number, b: Box, ch: number): A {
  const cw = b[2] - b[0],
    c = b[3] - b[1],
    out = new (a.constructor as any)(cw * c * ch) as A
  for (let y = 0; y < c; y++) {
    const s = ((y + b[1]) * w + b[0]) * ch
    out.set(a.subarray(s, s + cw * ch) as any, y * cw * ch)
  }
  return out
}
export function paste<A extends Bytes | Float32Array>(to: A, w: number, b: Box, from: A, ch: number) {
  const cw = b[2] - b[0]
  for (let y = b[1]; y < b[3]; y++) {
    const s = (y - b[1]) * cw * ch
    to.set(from.subarray(s, s + cw * ch) as any, (y * w + b[0]) * ch)
  }
}

/** A gaussian blur in place, made of three running averages with soft ends. It costs the same at every size. Edges carry on outward. */
export function blur(f: Float32Array, w: number, h: number, sigma: number, ch = 1): Float32Array {
  if (!(sigma > 0.05) || !w || !h) return f
  const v = (sigma * sigma) / 3,
    l = Math.floor((Math.sqrt(12 * v + 1) - 1) / 2),
    al = ((2 * l + 1) * (l * (l + 1) - 3 * v)) / (6 * (v - (l + 1) * (l + 1))),
    n = 2 * l + 1 + 2 * al,
    wi = 1 / n,
    wo = al / n
  let a: Float32Array = f,
    b: Float32Array = new Float32Array(f.length)
  const row = w * ch
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < h; y++)
      for (let c = 0; c < ch; c++) {
        const p = y * row + c,
          last = p + (w - 1) * ch,
          first = a[p],
          end = a[last]
        let s = first * (l + 1)
        for (let x = 1; x <= l; x++) s += a[Math.min(p + x * ch, last)]
        for (let x = 0, q = p; x < w; x++, q += ch) {
          const L = x - l - 1 >= 0 ? a[q - (l + 1) * ch] : first,
            R = x + l + 1 < w ? a[q + (l + 1) * ch] : end
          b[q] = s * wi + (L + R) * wo
          s += R - (x - l >= 0 ? a[q - l * ch] : first)
        }
      }
    const t = a
    a = b
    b = t
  }
  const sum = new Float64Array(row),
    at = (y: number) => (y < 0 ? 0 : y >= h ? h - 1 : y) * row
  for (let k = 0; k < 3; k++) {
    sum.fill(0)
    for (let y = -l; y <= l; y++) {
      const p = at(y)
      for (let i = 0; i < row; i++) sum[i] += a[p + i]
    }
    for (let y = 0; y < h; y++) {
      const o = y * row,
        L = at(y - l - 1),
        R = at(y + l + 1),
        D = at(y - l)
      for (let i = 0; i < row; i++) {
        const r = a[R + i],
          s = sum[i]
        b[o + i] = s * wi + (a[L + i] + r) * wo
        sum[i] = s + r - a[D + i]
      }
    }
    const t = a
    a = b
    b = t
  }
  return a === f ? f : (f.set(a), f)
}

/** For every pixel the nearest one that's on: its place and the exact distance squared (Infinity when nothing is on). */
export function nearest(on: (i: number) => boolean, w: number, h: number, places = true): { d2: Float32Array; at: Int32Array } {
  const g = new Int32Array(w * h),
    d2 = new Float32Array(w * h),
    at = places ? new Int32Array(w * h) : g,
    FAR = -1e6
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) g[i] = on(i) ? y : y ? g[i - w] : FAR
  for (let y = h - 2, i = w * (h - 1) - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--, i--) {
      const b = g[i + w]
      if (b > y && b - y < y - g[i]) g[i] = b
    }
  const v = new Int32Array(w),
    z = new Float64Array(w + 1),
    F = new Float64Array(w),
    G = new Int32Array(w)
  for (let y = 0; y < h; y++) {
    const p = y * w
    let k = -1
    for (let x = 0; x < w; x++) {
      const gy = g[p + x]
      if (gy === FAR) continue
      const f = (y - gy) * (y - gy) + x * x
      F[x] = f
      G[x] = gy
      let s = -Infinity
      while (k >= 0) {
        const q = v[k]
        s = (f - F[q]) / (2 * (x - q))
        if (s <= z[k]) {
          k--
          s = -Infinity
        } else break
      }
      v[++k] = x
      z[k] = s
    }
    if (k < 0) {
      d2.fill(Infinity, p, p + w)
      at.fill(-1, p, p + w)
      continue
    }
    z[k + 1] = Infinity
    for (let x = 0, j = 0; x < w; x++) {
      while (z[j + 1] < x) j++
      const q = v[j]
      d2[p + x] = (x - q) * (x - q) + F[q] - q * q
      if (places) at[p + x] = G[q] * w + q
    }
  }
  return { d2, at }
}

/** Shrink a picture by averaging, colors weighted by how solid they are. */
export function shrinkPx(px: Bytes, w: number, h: number, W: number, H: number): Uint8ClampedArray {
  if (W === w && H === h) return new Uint8ClampedArray(px)
  const out = new Uint8ClampedArray(W * H * 4),
    sx = w / W,
    sy = h / H,
    X = new Int32Array(W + 1)
  for (let x = 0; x <= W; x++) X[x] = Math.min(w, Math.round(x * sx))
  for (let y = 0, o = 0; y < H; y++) {
    const y0 = Math.min(h - 1, Math.round(y * sy)),
      y1 = Math.max(y0 + 1, Math.min(h, Math.round((y + 1) * sy)))
    for (let x = 0; x < W; x++, o += 4) {
      const x0 = Math.min(w - 1, X[x]),
        x1 = Math.max(x0 + 1, X[x + 1])
      let r = 0,
        g = 0,
        b = 0,
        a = 0
      for (let v = y0; v < y1; v++)
        for (let p = (v * w + x0) * 4, e = (v * w + x1) * 4; p < e; p += 4) {
          const k = px[p + 3]
          r += px[p] * k
          g += px[p + 1] * k
          b += px[p + 2] * k
          a += k
        }
      if (a) {
        out[o] = r / a
        out[o + 1] = g / a
        out[o + 2] = b / a
        out[o + 3] = a / ((x1 - x0) * (y1 - y0))
      }
    }
  }
  return out
}
export function shrinkMask(a: Bytes, w: number, h: number, W: number, H: number): Uint8Array {
  if (W === w && H === h) return new Uint8Array(a)
  const out = new Uint8Array(W * H),
    sx = w / W,
    sy = h / H
  for (let y = 0, o = 0; y < H; y++) {
    const y0 = Math.min(h - 1, Math.round(y * sy)),
      y1 = Math.max(y0 + 1, Math.min(h, Math.round((y + 1) * sy)))
    for (let x = 0; x < W; x++, o++) {
      const x0 = Math.min(w - 1, Math.round(x * sx)),
        x1 = Math.max(x0 + 1, Math.min(w, Math.round((x + 1) * sx)))
      let s = 0
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) s += a[v * w + u]
      out[o] = s / ((x1 - x0) * (y1 - y0)) + 0.5
    }
  }
  return out
}

const LIN = /* @__PURE__ */ (() => {
  const t = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const c = i / 255
    t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return t
})()
const ROOT = /* @__PURE__ */ (() => {
  const t = new Float32Array(4098)
  for (let i = 0; i < 4098; i++) {
    const c = i / 4096
    t[i] = c > 0.008856 ? Math.cbrt(c) : 7.787 * c + 16 / 116
  }
  return t
})()
/** Colors as the eye tells them apart: lightness, green to red, blue to yellow. Three numbers a pixel. */
export function lab(px: Bytes): Float32Array {
  const n = px.length >> 2,
    out = new Float32Array(n * 3)
  for (let i = 0, p = 0, o = 0; i < n; i++, p += 4, o += 3) {
    const r = LIN[px[p]],
      g = LIN[px[p + 1]],
      b = LIN[px[p + 2]],
      X = ((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047) * 4096,
      Y = (0.2126 * r + 0.7152 * g + 0.0722 * b) * 4096,
      Z = ((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883) * 4096
    const xi = X | 0,
      yi = Y | 0,
      zi = Z | 0,
      x = ROOT[xi] + (ROOT[xi + 1] - ROOT[xi]) * (X - xi),
      y = ROOT[yi] + (ROOT[yi + 1] - ROOT[yi]) * (Y - yi),
      z = ROOT[zi] + (ROOT[zi + 1] - ROOT[zi]) * (Z - zi)
    out[o] = 116 * y - 16
    out[o + 1] = 500 * (x - y)
    out[o + 2] = 200 * (y - z)
  }
  return out
}
/** Brightness, 0 to 255. */
export function gray(px: Bytes): Float32Array {
  const n = px.length >> 2,
    g = new Float32Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) g[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]
  return g
}
