import type { Sel } from './types'
import { Surface } from './surface'
import { canvas2d } from './path'
export type Combine = 'new' | 'add' | 'sub' | 'int'
/** Work out the box around everything selected. Null when nothing is. */
export function mkSel(w: number, h: number, a: Uint8Array): Sel | null {
  let x0 = w,
    y0 = -1,
    x1 = 0,
    y1 = 0
  for (let y = 0; y < h; y++) {
    const s = y * w,
      e = s + w
    let i = s
    while (i < e && !a[i]) i++
    if (i === e) continue
    if (y0 < 0) y0 = y
    y1 = y + 1
    if (i - s < x0) x0 = i - s
    let j = e - 1
    while (!a[j]) j--
    if (j - s + 1 > x1) x1 = j - s + 1
  }
  return y0 < 0 ? null : { w, h, a, box: [x0, y0, x1, y1] }
}
export const allSel = (w: number, h: number): Sel => ({ w, h, a: new Uint8Array(w * h).fill(255), box: [0, 0, w, h] })
export function combine(old: Sel | null, nw: Uint8Array | null, w: number, h: number, how: Combine): Sel | null {
  if (how === 'new' || (!old && how === 'add')) return nw && mkSel(w, h, nw)
  if (!old) return how === 'sub' || !nw ? null : null
  if (!nw) return how === 'int' ? null : old
  const a = new Uint8Array(w * h),
    o = old.a
  for (let i = 0; i < a.length; i++)
    a[i] = how === 'add' ? Math.max(o[i], nw[i]) : how === 'sub' ? Math.min(o[i], 255 - nw[i]) : Math.min(o[i], nw[i])
  return mkSel(w, h, a)
}
export const invert = (s: Sel | null, w: number, h: number) => {
  if (!s) return allSel(w, h)
  const a = new Uint8Array(w * h)
  for (let i = 0; i < a.length; i++) a[i] = 255 - s.a[i]
  return mkSel(w, h, a)
}
/** Draw a shape into an empty selection. */
export function drawn(w: number, h: number, f: (x: OffscreenCanvasRenderingContext2D) => void, aa = true): Uint8Array {
  const { x } = canvas2d(w, h)
  x.fillStyle = '#fff'
  f(x)
  const d = x.getImageData(0, 0, w, h).data,
    a = new Uint8Array(w * h)
  for (let i = 0; i < a.length; i++) {
    const v = d[i * 4 + 3]
    a[i] = aa ? v : v > 127 ? 255 : 0
  }
  return a
}
export const selSurface = (s: Sel | null, w: number, h: number): Surface => (s ? Surface.from(s.a, w, h, 1) : new Surface(1))
export const surfaceSel = (s: Surface, w: number, h: number): Sel | null => mkSel(w, h, new Uint8Array(s.read(0, 0, w, h).buffer))
export function moveSel(s: Sel, dx: number, dy: number): Sel | null {
  const a = new Uint8Array(s.w * s.h),
    [x0, y0, x1, y1] = s.box
  for (let y = y0; y < y1; y++) {
    const ty = y + dy
    if (ty < 0 || ty >= s.h) continue
    const a0 = Math.max(x0, -dx),
      a1 = Math.min(x1, s.w - dx)
    if (a1 > a0) a.set(s.a.subarray(y * s.w + a0, y * s.w + a1), ty * s.w + a0 + dx)
  }
  return mkSel(s.w, s.h, a)
}
