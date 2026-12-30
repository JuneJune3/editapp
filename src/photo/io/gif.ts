import type { Doc } from '../types'
import { applyFrame } from '../doc'
import { picture } from '../engine'
import { lzw, palette } from '../../engine/gif'

/** The picture's frames as one moving GIF. */
export async function makeGif(d: Doc, w: number, colors: number, dither: boolean, loop: boolean): Promise<Blob> {
  const h = Math.max(1, Math.round((d.h * w) / d.w)),
    fr = d.frames!,
    frames: Uint8ClampedArray[] = [],
    cur = fr.cur
  for (let i = 0; i < fr.list.length; i++) {
    const src = picture({ ...(i === cur ? d : applyFrame(d, fr.list[i])), frames: undefined }),
      c = new OffscreenCanvas(w, h),
      x = c.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingQuality = 'high'
    x.drawImage(src, 0, 0, w, h)
    frames.push(x.getImageData(0, 0, w, h).data)
    await new Promise(r => setTimeout(r))
  }
  const clear = frames.some(f => {
      for (let i = 3; i < f.length; i += 4) if (f[i] < 128) return true
      return false
    }),
    n = Math.max(2, Math.min(256, colors) - (clear ? 1 : 0)),
    st = Math.max(1, Math.floor((frames.length * w * h) / 40000)),
    smp: number[] = []
  let k = 0
  for (const f of frames)
    for (let i = 0; i < f.length; i += 4) if (k++ % st === 0 && f[i + 3] > 127) smp.push((f[i] << 16) | (f[i + 1] << 8) | f[i + 2])
  const pal = palette(new Uint32Array(smp.length ? smp : [0]), n),
    T = pal.length
  if (clear) pal.push([0, 0, 0])
  while (pal.length < 2) pal.push([0, 0, 0])
  const bits = Math.max(2, Math.ceil(Math.log2(pal.length))),
    size = 1 << bits,
    near = new Int16Array(32768).fill(-1),
    pick = (r: number, g: number, b: number) => {
      const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
      if (near[q] >= 0) return near[q]
      let m = 1e9,
        o = 0
      for (let i = 0; i < T; i++) {
        const p = pal[i],
          e = (p[0] - r) ** 2 * 0.9 + (p[1] - g) ** 2 * 1.4 + (p[2] - b) ** 2 * 0.7
        if (e < m) {
          m = e
          o = i
        }
      }
      return (near[q] = o)
    }
  const out: number[] = [],
    w16 = (v: number) => out.push(v & 255, (v >> 8) & 255),
    str = (s: string) => {
      for (const c of s) out.push(c.charCodeAt(0))
    }
  str('GIF89a')
  w16(w)
  w16(h)
  out.push(0x80 | 0x70 | (bits - 1), 0, 0)
  for (let i = 0; i < size; i++) out.push(...(pal[i] ?? [0, 0, 0]))
  if (loop) {
    out.push(0x21, 0xff, 11)
    str('NETSCAPE2.0')
    out.push(3, 1, 0, 0, 0)
  }
  const parts: BlobPart[] = [new Uint8Array(out)]
  for (let q = 0; q < frames.length; q++) {
    const f = frames[q],
      ix = new Uint8Array(w * h),
      er = new Float32Array((w + 2) * 3 * 2)
    let a = 0,
      b = (w + 2) * 3
    for (let y = 0; y < h; y++) {
      er.fill(0, b, b + (w + 2) * 3)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        if (f[i + 3] < 128) {
          ix[y * w + x] = T
          continue
        }
        const e = a + (x + 1) * 3,
          c = [0, 1, 2].map(z => Math.max(0, Math.min(255, f[i + z] + (dither ? er[e + z] : 0)))),
          p = pick(c[0] | 0, c[1] | 0, c[2] | 0)
        ix[y * w + x] = p
        if (dither)
          for (let z = 0; z < 3; z++) {
            const v = (c[z] - pal[p][z]) * 0.85
            er[e + 3 + z] += (v * 7) / 16
            const g = b + (x + 1) * 3 + z
            er[g - 3] += (v * 3) / 16
            er[g] += (v * 5) / 16
            er[g + 3] += v / 16
          }
      }
      const t = a
      a = b
      b = t
    }
    const o: number[] = [],
      z16 = (v: number) => o.push(v & 255, (v >> 8) & 255)
    o.push(0x21, 0xf9, 4, ((clear ? 2 : 1) << 2) | (clear ? 1 : 0))
    z16(Math.max(2, Math.round(fr.list[q].delay / 10)))
    o.push(clear ? T : 0, 0, 0x2c)
    z16(0)
    z16(0)
    z16(w)
    z16(h)
    o.push(0, bits)
    parts.push(new Uint8Array(o), lzw(ix, bits))
    await new Promise(r => setTimeout(r))
  }
  parts.push(new Uint8Array([0x3b]))
  return new Blob(parts, { type: 'image/gif' })
}
