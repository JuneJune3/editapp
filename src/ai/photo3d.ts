import { mkKey } from '../core/anim'
import { layerFromAsset, mkComp, mkLayer, pr } from '../core/factory'
import type { Asset, Comp, Ease } from '../core/types'
import { assetBlob } from '../engine/media'
import { maskOf } from './cutout'

/** A still photo that moves like it was filmed: the subject is lifted off, the hole behind it is filled in, and a camera drifts past the two. */
export const MOVES = { push: 'Push in', slide: 'Slide', orbit: 'Swing around', rise: 'Rise up', float: 'Float' } as const
export type Move = keyof typeof MOVES

/** Fill the unknown pixels from what's around them: shrink until every hole is closed, then grow back. rgb plus "how known" 0–1 in a, all floats. */
export function fillHoles(px: Float32Array, w: number, h: number): Float32Array {
  if (w <= 1 && h <= 1) return px
  const W = Math.max(1, w >> 1),
    H = Math.max(1, h >> 1),
    s = new Float32Array(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let a = 0,
        r = 0,
        g = 0,
        b = 0,
        n = 0
      for (let j = 0; j < (h > 1 ? 2 : 1); j++)
        for (let i = 0; i < (w > 1 ? 2 : 1); i++) {
          const o = (Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i)) * 4,
            k = px[o + 3]
          r += px[o] * k
          g += px[o + 1] * k
          b += px[o + 2] * k
          a += k
          n++
        }
      const o = (y * W + x) * 4
      if (a > 0) {
        s[o] = r / a
        s[o + 1] = g / a
        s[o + 2] = b / a
      }
      s[o + 3] = Math.min(1, (a / n) * 2)
    }
  const lo = fillHoles(s, W, H),
    out = new Float32Array(px.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4,
        k = px[o + 3],
        u = Math.max(0, Math.min(W - 1, ((x + 0.5) / w) * W - 0.5)),
        v = Math.max(0, Math.min(H - 1, ((y + 0.5) / h) * H - 0.5)),
        x0 = Math.floor(u),
        y0 = Math.floor(v),
        x1 = Math.min(W - 1, x0 + 1),
        y1 = Math.min(H - 1, y0 + 1),
        fu = u - x0,
        fv = v - y0
      for (let c = 0; c < 3; c++) {
        const q =
          (lo[(y0 * W + x0) * 4 + c] * (1 - fu) + lo[(y0 * W + x1) * 4 + c] * fu) * (1 - fv) +
          (lo[(y1 * W + x0) * 4 + c] * (1 - fu) + lo[(y1 * W + x1) * 4 + c] * fu) * fv
        out[o + c] = px[o + c] * k + q * (1 - k)
      }
      out[o + 3] = 1
    }
  return out
}
/** Cut the photo into the subject and what's behind it. `share` is how much of the picture the subject fills. */
export async function splitPhoto(a: Asset, max = 1600): Promise<{ front: File; back: File; share: number }> {
  const pic = await createImageBitmap(await assetBlob(a)),
    k = Math.min(1, max / Math.max(pic.width, pic.height)),
    w = Math.max(2, Math.round(pic.width * k)),
    h = Math.max(2, Math.round(pic.height * k)),
    name = a.name.replace(/\.[^.]+$/, ''),
    cv = (W = w, H = h) => new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!
  try {
    const m = cv()
    m.imageSmoothingQuality = 'high'
    m.drawImage(await maskOf(pic), 0, 0, w, h)
    const M = m.getImageData(0, 0, w, h),
      f = cv()
    f.drawImage(pic, 0, 0, w, h)
    const F = f.getImageData(0, 0, w, h)
    let sum = 0
    // a touch tighter than the mask, so no rim of background comes along
    for (let i = 0; i < M.data.length; i += 4) {
      const v = Math.max(0, Math.min(1, (M.data[i] / 255 - 0.42) / 0.4))
      F.data[i + 3] = v * 255
      sum += v
    }
    f.putImageData(F, 0, 0)
    // behind it: a small picture without the subject and a rim around it, filled in from the edges
    const S = 256 / Math.max(w, h),
      sw = Math.max(2, Math.round(w * S)),
      sh = Math.max(2, Math.round(h * S)),
      sm = cv(sw, sh),
      mm = cv(sw, sh)
    sm.drawImage(pic, 0, 0, sw, sh)
    const grow = Math.max(3, Math.round(256 * 0.018))
    for (let i = 0; i < 16; i++) {
      const q = (i / 16) * Math.PI * 2
      mm.globalCompositeOperation = 'lighten'
      mm.drawImage(m.canvas, Math.cos(q) * grow, Math.sin(q) * grow, sw, sh)
    }
    const P = sm.getImageData(0, 0, sw, sh).data,
      G = mm.getImageData(0, 0, sw, sh).data,
      px = new Float32Array(sw * sh * 4)
    for (let i = 0; i < px.length; i += 4) {
      px[i] = P[i]
      px[i + 1] = P[i + 1]
      px[i + 2] = P[i + 2]
      px[i + 3] = G[i] > 24 ? 0 : 1
    }
    const filled = fillHoles(px, sw, sh),
      Q = new ImageData(sw, sh)
    for (let i = 0; i < px.length; i += 4) {
      Q.data[i] = filled[i]
      Q.data[i + 1] = filled[i + 1]
      Q.data[i + 2] = filled[i + 2]
      Q.data[i + 3] = Math.min(255, G[i] * 3)
    }
    sm.putImageData(Q, 0, 0)
    const b = cv()
    b.imageSmoothingQuality = 'high'
    b.drawImage(pic, 0, 0, w, h)
    b.drawImage(sm.canvas, 0, 0, w, h)
    return {
      front: new File([await f.canvas.convertToBlob({ type: 'image/png' })], name + ' front.png', { type: 'image/png' }),
      back: new File([await b.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], name + ' behind.jpg', { type: 'image/jpeg' }),
      share: sum / (w * h),
    }
  } finally {
    pic.close()
  }
}
const E: Ease = [0.33, 0, 0.67, 1],
  S: Ease = [0.25, 0.1, 0.6, 1]
/** The two pictures and a camera, in a comp of their own. At the start it looks just like the photo. There's room at the end, so the clip can be made longer. */
export function scene(to: Pick<Comp, 'w' | 'h' | 'fps'>, front: Asset, back: Asset, move: Move, dur: number, amt = 1): Comp {
  const c = mkComp({ name: '3D photo', w: to.w, h: to.h, fps: to.fps, dur: dur + 20, bg: [0, 0, 0] }),
    Z = c.w * 1.3889,
    D = Z * 0.34 * amt,
    fill = (a: Asset, depth: number, extra: number) => {
      const l = layerFromAsset(a, c, 0),
        s = (Math.max(c.w / a.w, c.h / a.h) * 100 * extra * (Z + depth)) / Z
      l.in = l.start = 0
      l.out = c.dur
      l.threeD = true
      l.p.scale = pr([s, s, 100])
      l.p.pos = pr([c.w / 2, c.h / 2, depth])
      return l
    }
  const f = fill(front, 0, 1.08 + 0.06 * amt),
    b = fill(back, D, 1.1 + 0.09 * amt),
    cam = mkLayer('camera', c, { name: 'Camera', in: 0, start: 0, out: c.dur }),
    X = c.w / 2,
    Y = c.h / 2,
    u = Math.min(c.w, c.h) * 0.085 * amt
  f.name = 'Subject'
  b.name = 'Behind'
  const go = (a: number[], z: number[], e = S) => ({ v: a, k: [mkKey(0, a, e), mkKey(dur, z)] })
  if (move === 'push') cam.p.pos = go([X, Y, -Z], [X, Y, -Z * (1 - 0.13 * amt)])
  else if (move === 'slide') {
    cam.p.pos = go([X - u, Y, -Z * 0.985], [X + u, Y, -Z * 0.985], E)
    cam.p.poi = go([X - u * 0.55, Y, 0], [X + u * 0.55, Y, 0], E)
  } else if (move === 'orbit') cam.p.pos = go([X - u * 1.8, Y, -Z * 0.97], [X + u * 1.8, Y, -Z * 0.97], E)
  else if (move === 'rise') {
    cam.p.pos = go([X, Y + u, -Z * 0.97], [X, Y - u, -Z * 0.97], E)
    cam.p.poi = go([X, Y + u * 0.5, 0], [X, Y - u * 0.5, 0], E)
  } else {
    const n = Math.max(1, Math.round(dur / 4)),
      k = Array.from({ length: n * 4 + 1 }, (_, i) => {
        const q = (i / 4) * Math.PI * 2
        return mkKey((dur * i) / (n * 4), [X + Math.cos(q) * u, Y + Math.sin(q) * u * 0.7, -Z * 0.975], [0.37, 0, 0.63, 1])
      })
    cam.p.pos = { v: k[0].v, k }
  }
  c.layers = [cam, f, b]
  return c
}
