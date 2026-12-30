/** Picks the best colors for all frames together. */
export function palette(samples: Uint32Array, n: number): number[][] {
  // split the box of colors with the widest spread until there are enough
  let boxes = [[...samples]]
  const rng = (b: number[]) => {
    let r = [255, 0],
      g = [255, 0],
      c = [255, 0]
    for (const v of b) {
      const R = v >> 16,
        G = (v >> 8) & 255,
        B = v & 255
      r = [Math.min(r[0], R), Math.max(r[1], R)]
      g = [Math.min(g[0], G), Math.max(g[1], G)]
      c = [Math.min(c[0], B), Math.max(c[1], B)]
    }
    return [r[1] - r[0], (g[1] - g[0]) * 1.2, (c[1] - c[0]) * 0.9]
  }
  const info = boxes.map(b => ({ b, r: rng(b) }))
  while (info.length < n) {
    let k = -1,
      m = 0
    info.forEach((x, i) => {
      const s = Math.max(...x.r) * Math.sqrt(x.b.length)
      if (x.b.length > 1 && s > m) {
        m = s
        k = i
      }
    })
    if (k < 0) break
    const { b, r } = info[k],
      sh = r[0] === Math.max(...r) ? 16 : r[1] === Math.max(...r) ? 8 : 0
    b.sort((p, q) => ((p >> sh) & 255) - ((q >> sh) & 255))
    const h = b.length >> 1
    info.splice(k, 1, { b: b.slice(0, h), r: rng(b.slice(0, h)) }, { b: b.slice(h), r: rng(b.slice(h)) })
  }
  boxes = info.map(x => x.b)
  return boxes.map(b => {
    let r = 0,
      g = 0,
      c = 0
    for (const v of b) {
      r += v >> 16
      g += (v >> 8) & 255
      c += v & 255
    }
    return [r, g, c].map(v => Math.round(v / b.length))
  })
}
export function lzw(px: Uint8Array, bits: number): Uint8Array<ArrayBuffer> {
  const CC = 1 << bits,
    out: number[] = []
  let buf: number[] = [],
    acc = 0,
    nb = 0,
    cs = bits + 1,
    next = CC + 2,
    dict = new Map<number, number>()
  const emit = (c: number) => {
    acc |= c << nb
    nb += cs
    while (nb >= 8) {
      buf.push(acc & 255)
      acc >>= 8
      nb -= 8
      if (buf.length === 255) {
        out.push(255, ...buf)
        buf = []
      }
    }
  }
  emit(CC)
  let p = px[0]
  for (let i = 1; i < px.length; i++) {
    const k = px[i],
      key = (p << 8) | k,
      d = dict.get(key)
    if (d !== undefined) p = d
    else {
      emit(p)
      if (next < 4096) {
        dict.set(key, next++)
        if (next > 1 << cs && cs < 12) cs++
      } else {
        emit(CC)
        dict = new Map()
        next = CC + 2
        cs = bits + 1
      }
      p = k
    }
  }
  emit(p)
  emit(CC + 1)
  if (nb > 0) buf.push(acc & 255)
  if (buf.length) out.push(buf.length, ...buf)
  out.push(0)
  return new Uint8Array(out)
}

const le = (...v: number[]) => v.flatMap(x => [x & 255, (x >> 8) & 255]),
  chars = (s: string) => [...s].map(c => c.charCodeAt(0))
/** Writes a GIF frame by frame, so a long one never has to sit in memory. Parts that don't change between frames are left out. */
export class GifOut {
  private T: number
  private bits: number
  private near = new Int16Array(32768).fill(-1)
  private flat: Int16Array
  private shown: Uint8Array | null = null
  private er: Float32Array
  constructor(
    private w: number,
    private h: number,
    private pal: number[][],
    private clear: boolean,
  ) {
    // the last color stands for "nothing here" or "same as before"
    this.T = pal.length
    this.bits = Math.max(2, Math.ceil(Math.log2(pal.length + 1)))
    this.flat = new Int16Array(pal.flat())
    this.er = new Float32Array((w + 2) * 6)
  }
  head(): Uint8Array<ArrayBuffer> {
    const n = 1 << this.bits,
      t: number[] = []
    for (let i = 0; i < n; i++) t.push(...(this.pal[i] ?? [0, 0, 0]))
    return new Uint8Array([
      ...chars('GIF89a'),
      ...le(this.w, this.h),
      0xf0 | (this.bits - 1),
      0,
      0,
      ...t,
      0x21,
      0xff,
      11,
      ...chars('NETSCAPE2.0'),
      3,
      1,
      0,
      0,
      0,
    ])
  }
  private pick(r: number, g: number, b: number) {
    const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3),
      was = this.near[q]
    if (was >= 0) return was
    const f = this.flat
    let m = 1e9,
      o = 0
    for (let i = 0; i < this.T; i++) {
      const e = (f[i * 3] - r) ** 2 * 0.9 + (f[i * 3 + 1] - g) ** 2 * 1.4 + (f[i * 3 + 2] - b) ** 2 * 0.7
      if (e < m) {
        m = e
        o = i
      }
    }
    return (this.near[q] = o)
  }
  /** `wait` is in hundredths of a second. */
  frame(px: Uint8ClampedArray, wait: number): Uint8Array<ArrayBuffer>[] {
    const { w, h, T, flat, er } = this,
      ix = new Uint8Array(w * h),
      R = (w + 2) * 3
    er.fill(0)
    let a = 0,
      b = R
    for (let y = 0; y < h; y++) {
      er.fill(0, b, b + R)
      for (let x = 0; x < w; x++) {
        const o = y * w + x,
          i = o * 4
        if (this.clear && px[i + 3] < 128) {
          ix[o] = T
          continue
        }
        const e = a + (x + 1) * 3,
          g = b + (x + 1) * 3,
          c0 = Math.max(0, Math.min(255, px[i] + er[e])),
          c1 = Math.max(0, Math.min(255, px[i + 1] + er[e + 1])),
          c2 = Math.max(0, Math.min(255, px[i + 2] + er[e + 2])),
          p = this.pick(c0 | 0, c1 | 0, c2 | 0)
        ix[o] = p
        for (let z = 0; z < 3; z++) {
          const v = ((z ? (z > 1 ? c2 : c1) : c0) - flat[p * 3 + z]) * 0.8
          er[e + 3 + z] += v * 0.4375
          er[g - 3 + z] += v * 0.1875
          er[g + z] += v * 0.3125
          er[g + 3 + z] += v * 0.0625
        }
      }
      const t = a
      a = b
      b = t
    }
    // only the box that changed is written, with unchanged dots inside it left out
    let x0 = 0,
      y0 = 0,
      x1 = w,
      y1 = h,
      out = ix
    const was = this.shown
    if (was && !this.clear) {
      x0 = w
      y0 = h
      x1 = y1 = 0
      for (let i = 0; i < ix.length; i++)
        if (ix[i] !== was[i]) {
          const x = i % w,
            y = (i / w) | 0
          if (x < x0) x0 = x
          if (x >= x1) x1 = x + 1
          if (y < y0) y0 = y
          if (y >= y1) y1 = y + 1
        }
      if (x1 <= x0) {
        x0 = y0 = 0
        x1 = y1 = 1
      }
      const W = x1 - x0
      out = new Uint8Array(W * (y1 - y0))
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * w + x
          out[(y - y0) * W + x - x0] = ix[i] === was[i] ? T : ix[i]
        }
    }
    this.shown = ix
    return [
      new Uint8Array([
        0x21,
        0xf9,
        4,
        ((this.clear ? 2 : 1) << 2) | 1,
        ...le(wait),
        T,
        0,
        0x2c,
        ...le(x0, y0, x1 - x0, y1 - y0),
        0,
        this.bits,
      ]),
      lzw(out, this.bits),
    ]
  }
}
