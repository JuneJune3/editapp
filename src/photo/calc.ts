import type { Blend } from './types'
import { mix3 } from './blend'
const one = (p: Uint8ClampedArray, i: number, c: string) =>
  c === 'r'
    ? p[i]
    : c === 'g'
      ? p[i + 1]
      : c === 'b'
        ? p[i + 2]
        : c === 'a'
          ? p[i + 3]
          : ((0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) * p[i + 3]) / 255
/** Mix channels of two pictures into one gray picture. With only one picture it just picks the channel out. */
export function mixChannels(
  a: Uint8ClampedArray,
  ca: string,
  ia: boolean,
  b: Uint8ClampedArray | null,
  cb: string,
  ib: boolean,
  m: Blend,
  op: number,
  n: number,
): Uint8Array | Uint8ClampedArray {
  if (!b) {
    if (ca === 'rgb' && !ia) return a
    const o = new Uint8ClampedArray(n * 4)
    for (let i = 0; i < n * 4; i += 4) {
      if (ca === 'rgb') {
        o[i] = 255 - a[i]
        o[i + 1] = 255 - a[i + 1]
        o[i + 2] = 255 - a[i + 2]
        o[i + 3] = a[i + 3]
      } else {
        const v = one(a, i, ca)
        o[i] = o[i + 1] = o[i + 2] = ia ? 255 - v : v
        o[i + 3] = 255
      }
    }
    return o
  }
  const o = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    let s = one(a, i * 4, ca) / 255,
      t = one(b, i * 4, cb) / 255
    if (ia) s = 1 - s
    if (ib) t = 1 - t
    const r = mix3(m, t, t, t, s, s, s)[0]
    o[i] = Math.round(Math.max(0, Math.min(1, t + (r - t) * op)) * 255)
  }
  return o
}
