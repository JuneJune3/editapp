import type { RT, Tex } from '../engine/gl'
import type { Layer } from './types'
import type { Rect } from './gpu'
import { cut, uni2 } from './gpu'
import { act, doc, edit, opt, pset, ps } from './store'
import { gpu, invalidate, redraw } from './engine'
import { docRect, layerBox, paintable } from './ops'
import { patch } from './doc'
import { download, surfUp } from './transform'
import { Surface } from './surface'
import type { Drag, Ptr } from './tools'

/** Pushing pixels around with a brush. A coarse grid remembers where every spot takes its color from. */
export type LqTool = 'push' | 'reconstruct' | 'smooth' | 'cw' | 'ccw' | 'pucker' | 'bloat' | 'left' | 'freeze' | 'thaw'
interface Lq {
  id: string
  r: Rect
  src: RT
  g: number
  w: number
  h: number
  f: Float32Array
  z: Float32Array
  tex: Tex | null
  undo: Float32Array[]
}
export const lq = { id: '' } as Lq
export function start() {
  const l = act()
  if (!paintable(l, 'pix') || ps().mode) return
  const d = doc(),
    b = layerBox(l)
  if (!b) return
  const r = cut(uni2(b, docRect(d))!, [-d.w, -d.h, d.w * 2, d.h * 2])!,
    w = r[2] - r[0],
    h = r[3] - r[1],
    g = Math.max(1, Math.ceil(Math.max(w, h) / 640)),
    W = Math.ceil(w / g) + 1,
    H = Math.ceil(h / g) + 1
  Object.assign(lq, {
    id: l.id,
    r,
    src: surfUp(gpu(), l.pix!, [r[0] - l.x, r[1] - l.y, r[2] - l.x, r[3] - l.y]),
    g,
    w: W,
    h: H,
    f: new Float32Array(W * H * 2),
    z: new Float32Array(W * H),
    tex: null,
    undo: [],
  })
  pset({ mode: 'liquify' })
}
const on = (): Lq | null => (lq.id ? lq : null)
/** Draw the pushed picture. */
function result(): RT {
  const q = on()!,
    gp = gpu(),
    gl = gp.gl
  if (!q.tex) q.tex = gp.tex1(q.w, q.h, gl.RGBA16F)
  const px = new Float32Array(q.w * q.h * 4)
  for (let i = 0; i < q.w * q.h; i++) {
    px[i * 4] = q.f[i * 2]
    px[i * 4 + 1] = q.f[i * 2 + 1]
  }
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, q.tex.t)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, q.w, q.h, gl.RGBA, gl.FLOAT, px)
  return gp.full(() => {
    const r = gp.g.rt(q.src.w, q.src.h)
    gp.g.pass(
      `uniform sampler2D ds; uniform float g; void main(){ vec2 p=gl_FragCoord.xy; vec2 d=textureLod(ds,(p/g+.5)/vec2(textureSize(ds,0)),0.).xy; vec2 z=vec2(textureSize(tex,0)); vec2 q=(p+d)/z; o=dot(d,d)<1e-6?texelFetch(tex,ivec2(p),0):textureLod(tex,clamp(q,0.,1.),0.); }`,
      { tex: q.src, ds: q.tex!, g: q.g },
      r,
    )
    return r
  })
}
export function refresh() {
  const q = on()
  if (!q) return
  const gp = gpu(),
    was = gp.live.get(q.id)
  if (was) gp.g.free(was.t)
  gp.live.set(q.id, { t: result(), x: q.r[0], y: q.r[1], pm: true })
  invalidate(null)
  redraw()
}
export function liquifyDown(e: Ptr): Drag | void {
  const q = on()
  if (!q) return
  q.undo.push(q.f.slice())
  if (q.undo.length > 25) q.undo.shift()
  let last = e,
    held = e
  const t = opt('liquify', 'tool', 'push') as LqTool,
    still = ['cw', 'ccw', 'pucker', 'bloat', 'reconstruct', 'smooth'].includes(t)
  const go = (a: Ptr, b: Ptr) => {
    const R = opt('liquify', 'size', 120) / 2,
      L = Math.hypot(b.x - a.x, b.y - a.y),
      n = Math.max(1, Math.ceil(L / Math.max(1, R * 0.2)))
    for (let i = 1; i <= n; i++)
      dab(
        a.x + ((b.x - a.x) * i) / n,
        a.y + ((b.y - a.y) * i) / n,
        (b.x - a.x) / n,
        (b.y - a.y) / n,
        (e.alt ? (({ cw: 'ccw', pucker: 'bloat', bloat: 'pucker', freeze: 'thaw' } as any)[t] ?? t) : t) as LqTool,
        b.p,
      )
    refresh()
  }
  go(e, e)
  const iv = still ? setInterval(() => go(held, held), 40) : 0
  return {
    move(p) {
      go(last, p)
      last = held = p
    },
    up() {
      clearInterval(iv)
    },
    cancel() {
      clearInterval(iv)
      undoLast()
    },
  }
}
export function undoLast() {
  const q = on()
  const f = q?.undo.pop()
  if (q && f) {
    q.f = f
    refresh()
  }
}
function dab(x: number, y: number, dx: number, dy: number, t: LqTool, p: number) {
  const q = on()!,
    R = opt('liquify', 'size', 120) / 2,
    k = (opt('liquify', 'pressure', 100) / 100) * p,
    dn = opt('liquify', 'density', 50) / 100,
    rate = opt('liquify', 'rate', 80) / 100,
    X = (x - q.r[0]) / q.g,
    Y = (y - q.r[1]) / q.g,
    r = R / q.g,
    x0 = Math.max(0, Math.floor(X - r)),
    x1 = Math.min(q.w - 1, Math.ceil(X + r)),
    y0 = Math.max(0, Math.floor(Y - r)),
    y1 = Math.min(q.h - 1, Math.ceil(Y + r)),
    old = q.f.slice(),
    f = q.f,
    W = q.w
  const at = (px: number, py: number, c: number) => {
    px = Math.max(0, Math.min(q.w - 1.001, px))
    py = Math.max(0, Math.min(q.h - 1.001, py))
    const i = Math.floor(px),
      j = Math.floor(py),
      a = px - i,
      b = py - j,
      o = (j * W + i) * 2 + c
    return (old[o] * (1 - a) + old[o + 2] * a) * (1 - b) + (old[o + W * 2] * (1 - a) + old[o + W * 2 + 2] * a) * b
  }
  for (let j = y0; j <= y1; j++)
    for (let i = x0; i <= x1; i++) {
      const ux = i - X,
        uy = j - Y,
        d = Math.hypot(ux, uy) / r
      if (d >= 1) continue
      const s = Math.pow(1 - d * d, 0.6 + (1 - dn) * 2.4),
        n = j * W + i
      if (t === 'freeze') {
        q.z[n] = Math.min(1, q.z[n] + s * k)
        continue
      }
      if (t === 'thaw') {
        q.z[n] = Math.max(0, q.z[n] - s * k)
        continue
      }
      const a = s * k * (1 - q.z[n])
      if (a <= 0) continue
      const o = n * 2
      if (t === 'reconstruct') {
        const m = 1 - a * rate * 0.12
        f[o] *= m
        f[o + 1] *= m
        continue
      }
      if (t === 'smooth') {
        let sx = 0,
          sy = 0
        for (const [e, g] of [
          [2, 0],
          [-2, 0],
          [0, 2],
          [0, -2],
        ]) {
          sx += at(i + e, j + g, 0)
          sy += at(i + e, j + g, 1)
        }
        const m = a * rate * 0.3
        f[o] += (sx / 4 - f[o]) * m
        f[o + 1] += (sy / 4 - f[o + 1]) * m
        continue
      }
      // where this spot takes its color from, in grid steps
      let mx = 0,
        my = 0
      if (t === 'push') {
        mx = (-dx / q.g) * a
        my = (-dy / q.g) * a
      } else if (t === 'left') {
        mx = (-dy / q.g) * a
        my = (dx / q.g) * a
      } else if (t === 'cw' || t === 'ccw') {
        const g = (t === 'cw' ? -1 : 1) * a * rate * 0.09,
          c = Math.cos(g),
          v = Math.sin(g)
        mx = ux * c - uy * v - ux
        my = ux * v + uy * c - uy
      } else {
        const g = (t === 'pucker' ? 1 : -1) * a * rate * 0.06
        mx = ux * g
        my = uy * g
      }
      f[o] = at(i + mx, j + my, 0) + mx * q.g
      f[o + 1] = at(i + mx, j + my, 1) + my * q.g
    }
}
/** The frozen area, for drawing it in red. */
export const frozen = () => {
  const q = on()
  return q && q.z.some(v => v > 0.02) ? q : null
}
export const restore = () => {
  const q = on()
  if (q) {
    q.undo.push(q.f.slice())
    q.f.fill(0)
    refresh()
  }
}
function end() {
  const q = on()
  if (!q) return
  const gp = gpu()
  gp.g.free(q.src)
  gp.g.del(q.tex)
  gp.dropLive()
  Object.assign(lq, { id: '' })
  pset({ mode: null })
  invalidate(null)
}
export const cancel = () => end()
export function commit() {
  const q = on()
  if (!q) return
  const gp = gpu(),
    t = result(),
    px = download(gp, t),
    r = q.r,
    id = q.id
  gp.g.free(t)
  end()
  edit('Push & Reshape', d => patch(d, id, (l: Layer) => ({ ...l, x: r[0], y: r[1], pix: Surface.from(px, r[2] - r[0], r[3] - r[1]) })))
}
