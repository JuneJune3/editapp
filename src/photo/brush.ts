import type { Blend, Brush, Dyn, RGB, Sel, Tip } from './types'
import type { Rect } from './gpu'
import { key, Surface, T } from './surface'
import { mix3 } from './blend'
import { fromHsb, toHsb } from './paint'
import type { Pat } from './patterns'

/** What a stroke does to the pixels it covers. */
export type Mode =
  | { k: 'paint' }
  | { k: 'erase' }
  /** copies color from a picture: clone, history and pattern brushes */
  | {
      k: 'copy'
      px: Uint8Array | Uint8ClampedArray
      w: number
      h: number
      dx: number
      dy: number
      wrap?: boolean
      /** scale and turn around the starting point */ m?: [number, number, number, number]
      cx?: number
      cy?: number
      /** replace instead of paint over, so see-through parts come back too */ swap?: boolean
    }
  /** fades to a changed version of each tile: dodge, burn, blur, sharpen… */
  | { k: 'alt'; f: (tx: number, ty: number) => Uint8Array }
  | { k: 'smudge'; finger: boolean }
  | { k: 'mixer'; wet: number; load: number; mix: number; clean: boolean }
  /** removes colors close to the one under the middle of the brush */
  | { k: 'bgerase'; tol: number; once: boolean; near: boolean }
  | { k: 'recolor'; tol: number; how: Blend }
export interface StrokeOpt {
  w: number
  h: number
  base: Surface
  /** where the layer's 0,0 sits in the document */ x: number
  y: number
  brush: Brush
  fg: RGB
  bg: RGB
  mode: Mode
  sel?: Sel | null
  lockA?: boolean
  pencil?: boolean
  tip: (id: string) => Tip | undefined
  pat: (id: string) => Pat | null
  seed?: number
  sym?: { k: 'v' | 'h' | 'both' | 'radial' | 'mandala'; n: number; x: number; y: number }
}
/** Tiles still being painted: its box is a quick guess, because it changes all the time. */
class LiveSurface extends Surface {
  get box(): Rect | null {
    const s = this.span
    return s && [s[0] * T, s[1] * T, s[2] * T, s[3] * T]
  }
}
const EMPTY = { 1: new Uint8Array(T * T), 4: new Uint8Array(T * T * 4) }
const mips = new WeakMap<Tip, { w: number; h: number; a: Uint8Array }[]>()
function mip(t: Tip, want: number) {
  let m = mips.get(t)
  if (!m) mips.set(t, (m = [t]))
  let i = 0
  while (Math.max(m[i].w, m[i].h) > want * 2 && Math.min(m[i].w, m[i].h) > 4) {
    if (!m[i + 1]) {
      const s = m[i],
        w = s.w >> 1,
        h = s.h >> 1,
        a = new Uint8Array(w * h)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const p = y * 2 * s.w + x * 2
          a[y * w + x] = (s.a[p] + s.a[p + 1] + s.a[p + s.w] + s.a[p + s.w + 1] + 2) >> 2
        }
      m.push({ w, h, a })
    }
    i++
  }
  return m[i]
}
const FN = 4096
/** How a round tip fades from the middle (0) to the rim (1), by the square of the distance. */
const falloff = (R: number, hard: number, pencil: boolean) => {
  const o = new Float32Array(FN + 2),
    H = Math.min(0.999, hard / 100),
    rim = R + 0.5
  for (let i = 0; i <= FN; i++) {
    const d = Math.sqrt(i / FN) * rim
    if (pencil) {
      o[i] = d <= R ? 1 : 0
      continue
    }
    const edge = Math.max(0, Math.min(1, R + 0.5 - d))
    const t = R > 0 ? Math.max(0, (d / Math.max(R, 0.5) - H) / (1 - H)) : 0
    o[i] = H > 0.98 ? edge : Math.min(edge, t >= 1 ? 0 : (Math.exp(-3.2 * t * t) - 0.0408) / 0.9592)
  }
  return o
}
/** One print of the brush: coverage 0 to 1 in a small picture around the point. */
interface Stamp {
  x: number
  y: number
  w: number
  h: number
  a: Float32Array
}
export class Stroke {
  out: Surface
  private m: Map<string, Uint8Array>
  private cov = new Map<string, Float32Array>()
  private cov2 = new Map<string, Float32Array>()
  private col = new Map<string, Uint8Array>()
  private mine = new Set<string>()
  private b: Brush
  private left = 0
  private left2 = 0
  private n = 0
  private dirNow = 0
  private dir0: number | null = null
  private pts: { x: number; y: number; p: number; t: number }[] = []
  private at: { x: number; y: number; p: number } | null = null
  private stamps = new Map<string, Stamp>()
  private falls = new Map<string, Float32Array>()
  private rnd: () => number
  private hue: RGB
  private colored: boolean
  private carry: Float32Array | null = null
  private sample: number[] | null = null
  private tex: { w: number; h: number; a: Uint8Array } | null = null
  private alt = new Map<string, Uint8Array>()
  private d: Rect | null = null
  box: Rect | null = null
  constructor(public o: StrokeOpt) {
    this.b = o.brush
    this.m = new Map(o.base.tiles)
    this.out = new LiveSurface(o.base.ch, this.m, o.base.def)
    let s = (o.seed ?? Math.floor(Math.random() * 1e9)) | 0
    this.rnd = () => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    this.hue = o.fg
    const c = this.b.color
    this.colored = c.on && c.each && !!(c.fb.jit || c.fb.ctl !== 'off' || c.hue || c.sat || c.bri)
    if (c.on) this.hue = this.tint(1)
    const t = this.b.tex
    if (t.on) {
      const p = o.pat(t.pat)
      if (p) {
        const k = Math.max(0.02, t.scale / 100),
          w = Math.max(1, Math.round(p.w * k)),
          h = Math.max(1, Math.round(p.h * k)),
          a = new Uint8Array(w * h)
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const i = (Math.floor((y / h) * p.h) * p.w + Math.floor((x / w) * p.w)) * 4,
              v = (p.px[i] * 77 + p.px[i + 1] * 150 + p.px[i + 2] * 29) >> 8
            a[y * w + x] = t.invert ? 255 - v : v
          }
        this.tex = { w, h, a }
      }
    }
  }
  // ---- where the brush goes ----
  /** Add a point (document pixels). Returns the part of the document that changed. */
  move(x: number, y: number, p = 1, tilt = 0): Rect | null {
    this.d = null
    const s = this.b.smoothing / 100,
      l = this.pts[this.pts.length - 1]
    if (l && s > 0) {
      const k = 1 - s * 0.92
      x = l.x + (x - l.x) * k
      y = l.y + (y - l.y) * k
      p = l.p + (p - l.p) * Math.max(0.4, k)
    }
    if (l && Math.hypot(x - l.x, y - l.y) < 0.05) return null
    this.pts.push({ x, y, p, t: tilt })
    const n = this.pts.length
    if (n === 1) {
      this.at = { x, y, p }
      this.dab(x, y, p)
      return this.flush()
    }
    const a = this.pts[n - 2],
      mx = (a.x + x) / 2,
      my = (a.y + y) / 2,
      mp = (a.p + p) / 2
    if (n === 2) this.line(mx, my, mp)
    else this.curve(a.x, a.y, a.p, mx, my, mp)
    return this.flush()
  }
  /** Finish: catch up with the pointer. */
  end(x?: number, y?: number): Rect | null {
    this.d = null
    const l = this.pts[this.pts.length - 1]
    if (l) {
      if (this.pts.length > 1) this.line(l.x, l.y, l.p)
      if (x !== undefined && this.b.smoothing > 0 && Math.hypot(x - l.x, y! - l.y) > 1) this.line(x, y!, l.p)
    }
    const r = this.flush()
    for (const k of this.mine) {
      const t = this.m.get(k)!
      let e = true
      const c = this.out.ch
      if (c === 1) {
        for (let i = 0; i < t.length; i++)
          if (t[i] !== this.out.def) {
            e = false
            break
          }
      } else
        for (let i = 3; i < t.length; i += 4)
          if (t[i]) {
            e = false
            break
          }
      if (e) this.m.delete(k)
    }
    this.out = new Surface(this.out.ch, new Map(this.m), this.out.def)
    return r
  }
  /** Keep spraying while the pointer rests. */
  hold(): Rect | null {
    if (!this.b.build || !this.at) return null
    this.d = null
    this.dab(this.at.x, this.at.y, this.at.p)
    return this.flush()
  }
  /** A straight line of points at once (Shift+click, stroking a path). */
  run(ps: { x: number; y: number; p?: number }[]): Rect | null {
    this.d = null
    ps.forEach((q, i) => {
      if (!i && !this.at) {
        this.at = { x: q.x, y: q.y, p: q.p ?? 1 }
        this.pts.push({ x: q.x, y: q.y, p: q.p ?? 1, t: 0 })
        this.dab(q.x, q.y, q.p ?? 1)
      } else this.line(q.x, q.y, q.p ?? 1)
    })
    return this.flush()
  }
  private curve(cx: number, cy: number, cp: number, x: number, y: number, p: number) {
    const a = this.at!,
      L = Math.hypot(cx - a.x, cy - a.y) + Math.hypot(x - cx, y - cy),
      n = Math.max(1, Math.min(64, Math.ceil(L / 4))),
      s = { ...a }
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        u = 1 - t
      this.line(
        u * u * s.x + 2 * u * t * cx + t * t * x,
        u * u * s.y + 2 * u * t * cy + t * t * y,
        u * u * s.p + 2 * u * t * cp + t * t * p,
      )
    }
  }
  private line(x: number, y: number, p: number) {
    const a = this.at!,
      L = Math.hypot(x - a.x, y - a.y)
    if (L < 1e-6) return
    this.dirNow = Math.atan2(y - a.y, x - a.x)
    if (this.dir0 === null) this.dir0 = this.dirNow
    const b = this.b
    let pos = 0
    for (;;) {
      const q = a.p + ((p - a.p) * pos) / L,
        step = Math.max(0.5, b.size * this.dyn(b.shape.on ? b.shape.size : null, q, false) * (b.spaceOn ? b.space / 100 : 0.25)),
        need = step - this.left
      if (pos + need > L) {
        this.left += L - pos
        break
      }
      pos += need
      this.left = 0
      const t = pos / L
      this.dab(a.x + (x - a.x) * t, a.y + (y - a.y) * t, a.p + (p - a.p) * t)
    }
    if (b.dual.on) {
      const st = Math.max(1, (b.dual.size * b.dual.space) / 100)
      pos = 0
      for (;;) {
        const need = st - this.left2
        if (pos + need > L) {
          this.left2 += L - pos
          break
        }
        pos += need
        this.left2 = 0
        const t = pos / L
        this.dual(a.x + (x - a.x) * t, a.y + (y - a.y) * t)
      }
    }
    this.at = { x, y, p }
  }
  // ---- dynamics ----
  private dyn(d: Dyn | null, p: number, jit = true) {
    if (!d) return 1
    const lo = d.min / 100
    let v =
      d.ctl === 'pressure'
        ? lo + (1 - lo) * p
        : d.ctl === 'fade'
          ? lo + (1 - lo) * Math.max(0, 1 - this.n / Math.max(1, d.fade))
          : d.ctl === 'tilt'
            ? lo + (1 - lo) * (this.pts[this.pts.length - 1]?.t ?? 0)
            : 1
    if (jit && d.jit) v *= 1 - (d.jit / 100) * this.rnd() * (1 - lo)
    return Math.max(lo, v)
  }
  private tint(p: number): RGB {
    const c = this.b.color,
      f = this.o.fg,
      b = this.o.bg
    let k = c.fb.ctl === 'fade' ? Math.min(1, this.n / Math.max(1, c.fb.fade)) : c.fb.ctl === 'pressure' ? 1 - p : 0
    k += (c.fb.jit / 100) * this.rnd()
    k = Math.min(1, k)
    let r: RGB = [f[0] + (b[0] - f[0]) * k, f[1] + (b[1] - f[1]) * k, f[2] + (b[2] - f[2]) * k]
    if (c.hue || c.sat || c.bri || c.pure) {
      const h = toHsb(r),
        j = (a: number) => (this.rnd() * 2 - 1) * a
      h[0] = (h[0] + j(c.hue) * 1.8 + 360) % 360
      h[1] = Math.max(0, Math.min(100, h[1] + j(c.sat) + c.pure))
      h[2] = Math.max(0, Math.min(100, h[2] + j(c.bri)))
      r = fromHsb(h)
    }
    return r
  }
  // ---- prints ----
  private stamp(
    x: number,
    y: number,
    size: number,
    ang: number,
    round: number,
    fx: boolean,
    fy: boolean,
    tipId: string | undefined,
    hard: number,
  ): Stamp {
    const R = size / 2,
      big = size > 24,
      ph = big ? 1 : size > 8 ? 2 : 4,
      qx = Math.floor(x * ph) / ph,
      qy = Math.floor(y * ph) / ph,
      sx = qx - Math.floor(qx),
      sy = qy - Math.floor(qy),
      k = `${tipId ?? ''},${size.toFixed(2)},${ang.toFixed(3)},${round.toFixed(2)},${sx},${sy},${fx ? 1 : 0}${fy ? 1 : 0},${hard}`
    let s = this.stamps.get(k)
    if (!s) {
      const pic = tipId ? this.o.tip(tipId) : undefined,
        half = Math.ceil((pic ? R * Math.hypot(1, pic.h / pic.w > 1 ? 1 : pic.h / pic.w) : R) + 1.5),
        w = half * 2 + 1,
        a = new Float32Array(w * w),
        co = Math.cos(ang),
        si = Math.sin(ang),
        kr = 1 / Math.max(0.01, round)
      if (pic) {
        const mx = Math.max(pic.w, pic.h),
          t = mip(pic, size),
          kx = t.w / ((size * pic.w) / mx),
          ky = t.h / ((size * pic.h) / mx)
        for (let j = 0; j < w; j++)
          for (let i = 0; i < w; i++) {
            const dx = i - half + 0.5 - sx - 0.5,
              dy = j - half - sy
            const u = (dx * co + dy * si) * kx * (fx ? -1 : 1) + t.w / 2 - 0.5,
              v = (-dx * si + dy * co) * kr * ky * (fy ? -1 : 1) + t.h / 2 - 0.5
            if (u <= -1 || v <= -1 || u >= t.w || v >= t.h) continue
            const iu = Math.floor(u),
              iv = Math.floor(v),
              fu = u - iu,
              fv = v - iv,
              g = (q: number, r: number) => (q < 0 || r < 0 || q >= t.w || r >= t.h ? 0 : t.a[r * t.w + q])
            let c =
              ((g(iu, iv) * (1 - fu) + g(iu + 1, iv) * fu) * (1 - fv) + (g(iu, iv + 1) * (1 - fu) + g(iu + 1, iv + 1) * fu) * fv) / 255
            if (this.o.pencil) c = c > 0.5 ? 1 : 0
            a[j * w + i] = c
          }
      } else {
        const fk = size.toFixed(2) + ',' + hard
        let f = this.falls.get(fk)
        if (!f) this.falls.set(fk, (f = falloff(R, hard, !!this.o.pencil)))
        const lim = (R + 0.5) * (R + 0.5),
          q = FN / lim
        for (let j = 0; j < w; j++)
          for (let i = 0; i < w; i++) {
            const dx = i - half - sx,
              dy = j - half - sy,
              u = dx * co + dy * si,
              v = (-dx * si + dy * co) * kr,
              r = u * u + v * v
            if (r < lim) a[j * w + i] = f[(r * q) | 0]
          }
        if (size < 2) {
          let m = 0
          for (const v of a) m = Math.max(m, v)
          if (m && m < 0.9) for (let i = 0; i < a.length; i++) a[i] = Math.min(1, (a[i] / m) * Math.min(1, size))
        }
      }
      s = { x: half, y: half, w, h: w, a }
      if (this.stamps.size > 60 || w > 900) this.stamps.clear()
      this.stamps.set(k, s)
    }
    return { ...s, x: Math.floor(qx) - s.x, y: Math.floor(qy) - s.y }
  }
  private dab(x: number, y: number, p: number) {
    const b = this.b,
      o = this.o,
      sh = b.shape,
      dir = this.dirNow
    this.n++
    const cnt = b.scatter.on ? Math.max(1, Math.round(b.scatter.count * this.dyn(b.scatter.cjit, p))) : 1
    for (let c = 0; c < cnt; c++) {
      const size = Math.max(0.5, b.size * (sh.on ? this.dyn(sh.size, p) : 1)),
        av = sh.angle
      let ang = (-b.angle * Math.PI) / 180
      if (sh.on) {
        if (av.ctl === 'dir') ang += dir
        else if (av.ctl === 'init') ang += this.dir0 ?? 0
        else if (av.ctl === 'fade') ang += (this.n / Math.max(1, av.fade)) * Math.PI * 2
        else if (av.ctl === 'pressure') ang += p * Math.PI * 2
        ang += (((this.rnd() * 2 - 1) * av.jit) / 100) * Math.PI
      }
      const round = Math.max(0.01, (b.round / 100) * (sh.on ? this.dyn(sh.round, p) : 1)),
        fx = b.flipX !== (sh.on && sh.flipX && this.rnd() < 0.5),
        fy = b.flipY !== (sh.on && sh.flipY && this.rnd() < 0.5)
      let px = x,
        py = y
      if (b.scatter.on) {
        const q =
            (b.scatter.amt.jit / 100) *
            size *
            (b.scatter.amt.ctl === 'pressure' ? p : b.scatter.amt.ctl === 'fade' ? Math.max(0, 1 - this.n / b.scatter.amt.fade) : 1),
          r = (this.rnd() * 2 - 1) * q
        px += -Math.sin(dir) * r
        py += Math.cos(dir) * r
        if (b.scatter.both) {
          const s = (this.rnd() * 2 - 1) * q
          px += Math.cos(dir) * s
          py += Math.sin(dir) * s
        }
      }
      const flow = (b.flow / 100) * (b.xfer.on ? this.dyn(b.xfer.flow, p) * this.dyn(b.xfer.op, p) : 1),
        col = this.colored ? this.tint(p) : null
      for (const [qx, qy, qa, m] of this.mirror(px, py, ang))
        this.print(this.stamp(qx, qy, size, qa, round, fx !== m, fy, b.tip, b.hard), flow, col, qx, qy)
      if (!o) break
    }
  }
  private mirror(x: number, y: number, a: number): [number, number, number, boolean][] {
    const s = this.o.sym
    if (!s) return [[x, y, a, false]]
    const V: [number, number, number, boolean] = [2 * s.x - x, y, -a, true],
      H: [number, number, number, boolean] = [x, 2 * s.y - y, -a + Math.PI, true]
    if (s.k === 'v') return [[x, y, a, false], V]
    if (s.k === 'h') return [[x, y, a, false], H]
    if (s.k === 'both') return [[x, y, a, false], V, H, [2 * s.x - x, 2 * s.y - y, a + Math.PI, false]]
    const r: [number, number, number, boolean][] = []
    for (let i = 0; i < s.n; i++) {
      const t = (i * 2 * Math.PI) / s.n,
        c = Math.cos(t),
        q = Math.sin(t),
        dx = x - s.x,
        dy = y - s.y
      r.push([s.x + dx * c - dy * q, s.y + dx * q + dy * c, a + t, false])
      if (s.k === 'mandala') r.push([s.x - dx * c - dy * q, s.y - dx * q + dy * c, -a + t, true])
    }
    return r
  }
  private dual(x: number, y: number) {
    const d = this.b.dual
    for (let i = 0; i < Math.max(1, d.count); i++) {
      const r = (d.scatter / 100) * d.size,
        s = this.stamp(
          x + (this.rnd() * 2 - 1) * r,
          y + (this.rnd() * 2 - 1) * r,
          d.size,
          d.tip ? this.rnd() * 6.28 : 0,
          1,
          false,
          false,
          d.tip,
          100,
        )
      this.add(this.cov2, s, 1, null)
    }
  }
  private print(s: Stamp, flow: number, col: RGB | null, x: number, y: number) {
    const k = this.o.mode.k
    if (k === 'smudge' || k === 'mixer') return this.drag(s, flow)
    if (k === 'bgerase' || k === 'recolor') s = this.near(s, x, y)
    if (this.tex && this.b.tex.each) s = this.grain(s)
    if (this.b.dual.on && !this.cov2.size) this.dual(x, y)
    this.add(this.cov, s, flow, col)
  }
  /** Let a print build up on what the stroke covered so far. */
  private add(to: Map<string, Float32Array>, s: Stamp, flow: number, col: RGB | null) {
    const o = this.o,
      x0 = s.x - o.x,
      y0 = s.y - o.y,
      r = Math.round,
      cr = col ? [r(col[0] * 255), r(col[1] * 255), r(col[2] * 255)] : null
    // stay close to the document
    const X0 = Math.max(x0, -o.x - 64),
      Y0 = Math.max(y0, -o.y - 64),
      X1 = Math.min(x0 + s.w, o.w - o.x + 64),
      Y1 = Math.min(y0 + s.h, o.h - o.y + 64)
    if (X1 <= X0 || Y1 <= Y0) return
    for (let ty = Math.floor(Y0 / T); ty * T < Y1; ty++)
      for (let tx = Math.floor(X0 / T); tx * T < X1; tx++) {
        const k = key(tx, ty)
        let c = to.get(k)
        if (!c) to.set(k, (c = new Float32Array(T * T)))
        let q: Uint8Array | undefined
        if (cr) {
          q = this.col.get(k)
          if (!q) this.col.set(k, (q = new Uint8Array(T * T * 3)))
        }
        const ax = Math.max(X0, tx * T),
          bx = Math.min(X1, tx * T + T),
          ay = Math.max(Y0, ty * T),
          by = Math.min(Y1, ty * T + T)
        for (let y = ay; y < by; y++) {
          let i = (y - ty * T) * T + ax - tx * T,
            j = (y - y0) * s.w + ax - x0
          for (let x = ax; x < bx; x++, i++, j++) {
            const a = s.a[j] * flow
            if (a <= 0) continue
            const n = c[i] + (1 - c[i]) * a
            if (q) {
              const m = a / n,
                e = i * 3
              q[e] += (cr![0] - q[e]) * m
              q[e + 1] += (cr![1] - q[e + 1]) * m
              q[e + 2] += (cr![2] - q[e + 2]) * m
            }
            c[i] = n
          }
        }
      }
    const d: Rect = [X0 + o.x, Y0 + o.y, X1 + o.x, Y1 + o.y]
    this.d = this.d ? [Math.min(this.d[0], d[0]), Math.min(this.d[1], d[1]), Math.max(this.d[2], d[2]), Math.max(this.d[3], d[3])] : d
  }
  private grain(s: Stamp): Stamp {
    const a = new Float32Array(s.a.length)
    for (let j = 0, i = 0; j < s.h; j++) for (let x = 0; x < s.w; x++, i++) if (s.a[i] > 0) a[i] = this.rough(s.a[i], s.x + x, s.y + j)
    return { ...s, a }
  }
  private rough(c: number, x: number, y: number) {
    const g = this.tex!,
      t = g.a[(((y % g.h) + g.h) % g.h) * g.w + (((x % g.w) + g.w) % g.w)] / 255,
      d = this.b.tex.depth / 100
    switch (this.b.tex.mode) {
      case 'multiply':
        return c * (1 - d * (1 - t))
      case 'subtract':
        return Math.max(0, c - d * (1 - t))
      case 'darken':
        return Math.min(c, 1 - d * (1 - t))
      case 'overlay':
        return c * (1 - d) + d * (c < 0.5 ? 2 * c * t : 1 - 2 * (1 - c) * (1 - t))
      default: {
        const k = 1 + d * 4
        return Math.max(0, Math.min(1, c * k - (1 - t) * (k - 1) * 0.75 - (k - 1) * 0.25 * (1 - c)))
      }
    }
  }
  /** Only the colors close to the one in the middle. */
  private near(s: Stamp, x: number, y: number): Stamp {
    const m = this.o.mode as { tol: number; once?: boolean; near?: boolean },
      px = this.get(s.x - this.o.x, s.y - this.o.y, s.w, s.h),
      i0 = ((Math.floor(y) - s.y) * s.w + Math.floor(x) - s.x) * 4
    if (!this.sample || !m.once) {
      if (px[i0 + 3] > 8) this.sample = [px[i0], px[i0 + 1], px[i0 + 2]]
      else if (!this.sample) return { ...s, a: new Float32Array(s.a.length) }
    }
    const c = this.sample!,
      t = (m.tol / 100) * 255 * 1.2 + 1,
      a = new Float32Array(s.a.length)
    for (let i = 0; i < a.length; i++)
      if (s.a[i] > 0) {
        const j = i * 4,
          d = Math.max(Math.abs(px[j] - c[0]), Math.abs(px[j + 1] - c[1]), Math.abs(px[j + 2] - c[2]))
        a[i] = s.a[i] * Math.max(0, Math.min(1, (t - d) / Math.max(1, t * 0.35)))
      }
    return { ...s, a }
  }
  private tile(k: string): Uint8Array {
    let t = this.m.get(k)
    if (!this.mine.has(k)) {
      const c = this.out.ch
      t = t ? t.slice() : new Uint8Array(T * T * c)
      if (!this.o.base.tiles.has(k) && this.out.def) t.fill(this.out.def)
      this.m.set(k, t)
      this.mine.add(k)
    }
    return t!
  }
  private get(x0: number, y0: number, w: number, h: number) {
    return this.out.read(x0, y0, w, h)
  }
  /** Push paint around: every print mixes what the brush carries with what's under it. */
  private drag(s: Stamp, flow: number) {
    const o = this.o,
      md = o.mode as any,
      w = s.w,
      h = s.h,
      ch = this.out.ch,
      px = this.get(s.x - o.x, s.y - o.y, w, h),
      n = w * h
    if (ch === 1) {
      if (!this.carry || this.carry.length !== n) {
        this.carry = Float32Array.from(px)
        return
      }
      const c = this.carry,
        st = this.b.op / 100
      for (let i = 0; i < n; i++) {
        const k = s.a[i] * st,
          u = px[i],
          v = u + (c[i] - u) * k
        c[i] = c[i] * st + v * (1 - st)
        px[i] = v
      }
      this.set(s, px)
      return
    }
    const first = !this.carry || this.carry.length !== n * 4
    if (first) {
      const c = (this.carry = new Float32Array(n * 4))
      for (let i = 0; i < n; i++) {
        const a = px[i * 4 + 3] / 255
        if (md.k === 'smudge' && md.finger) {
          c[i * 4] = o.fg[0] * 255
          c[i * 4 + 1] = o.fg[1] * 255
          c[i * 4 + 2] = o.fg[2] * 255
          c[i * 4 + 3] = 1
        } else {
          c[i * 4] = px[i * 4] * a
          c[i * 4 + 1] = px[i * 4 + 1] * a
          c[i * 4 + 2] = px[i * 4 + 2] * a
          c[i * 4 + 3] = a
        }
      }
      if (md.k === 'smudge' && !md.finger) return
    }
    const c = this.carry!,
      st = this.b.op / 100,
      wet = md.k === 'mixer' ? md.wet / 100 : 0,
      mx = md.k === 'mixer' ? (md.mix / 100) * wet : 0,
      load = md.k === 'mixer' ? Math.pow(md.load / 100, 0.25 + this.n / 120) : 0
    for (let i = 0; i < n; i++) {
      const m = s.a[i]
      if (m <= 0) continue
      const e = i * 4,
        a = px[e + 3] / 255,
        r = px[e] * a,
        g = px[e + 1] * a,
        b = px[e + 2] * a
      let R: number, G: number, B: number, A: number
      if (md.k === 'smudge') {
        const k = m * st
        R = r + (c[e] - r) * k
        G = g + (c[e + 1] - g) * k
        B = b + (c[e + 2] - b) * k
        A = a + (c[e + 3] - a) * k
        const q = 1 - st
        c[e] += (r - c[e]) * q
        c[e + 1] += (g - c[e + 1]) * q
        c[e + 2] += (b - c[e + 2]) * q
        c[e + 3] += (a - c[e + 3]) * q
      } else {
        const cr = this.hue[0] * 255,
          cg = this.hue[1] * 255,
          cb = this.hue[2] * 255,
          k = m * flow * Math.max(load, wet * 0.8),
          pr = cr + ((c[e + 3] ? c[e] / c[e + 3] : cr) - cr) * mx,
          pg = cg + ((c[e + 3] ? c[e + 1] / c[e + 3] : cg) - cg) * mx,
          pb = cb + ((c[e + 3] ? c[e + 2] / c[e + 3] : cb) - cb) * mx
        R = r + (pr - r) * k
        G = g + (pg - g) * k
        B = b + (pb - b) * k
        A = a + (1 - a) * k
        const q = wet * 0.35
        c[e] += (R - c[e]) * q
        c[e + 1] += (G - c[e + 1]) * q
        c[e + 2] += (B - c[e + 2]) * q
        c[e + 3] += (A - c[e + 3]) * q
      }
      if (o.lockA) {
        px[e] = A ? R / A : 0
        px[e + 1] = A ? G / A : 0
        px[e + 2] = A ? B / A : 0
      } else if (A > 0.002) {
        px[e] = R / A
        px[e + 1] = G / A
        px[e + 2] = B / A
        px[e + 3] = A * 255
      } else px[e + 3] = 0
    }
    this.set(s, px)
  }
  /** Write changed pixels back, minding the selection. */
  private set(s: Stamp, px: Uint8ClampedArray) {
    const o = this.o,
      c = this.out.ch,
      x0 = s.x - o.x,
      y0 = s.y - o.y,
      sel = o.sel
    for (let ty = Math.floor(y0 / T); ty * T < y0 + s.h; ty++)
      for (let tx = Math.floor(x0 / T); tx * T < x0 + s.w; tx++) {
        const t = this.tile(key(tx, ty)),
          ax = Math.max(x0, tx * T),
          bx = Math.min(x0 + s.w, tx * T + T),
          ay = Math.max(y0, ty * T),
          by = Math.min(y0 + s.h, ty * T + T)
        for (let y = ay; y < by; y++)
          for (let x = ax; x < bx; x++) {
            const j = (y - y0) * s.w + x - x0
            if (s.a[j] <= 0) continue
            const dx = x + o.x,
              dy = y + o.y,
              k = sel ? (dx < 0 || dy < 0 || dx >= sel.w || dy >= sel.h ? 0 : sel.a[dy * sel.w + dx] / 255) : 1
            if (k <= 0) continue
            const i = ((y - ty * T) * T + x - tx * T) * c
            for (let q = 0; q < c; q++) t[i + q] = k >= 1 ? px[j * c + q] : t[i + q] + (px[j * c + q] - t[i + q]) * k
          }
      }
    const d: Rect = [s.x, s.y, s.x + s.w, s.y + s.h]
    this.d = this.d ? [Math.min(this.d[0], d[0]), Math.min(this.d[1], d[1]), Math.max(this.d[2], d[2]), Math.max(this.d[3], d[3])] : d
  }
  // ---- from coverage to pixels ----
  private flush(): Rect | null {
    const d = this.d
    if (!d) return null
    this.box = this.box
      ? [Math.min(this.box[0], d[0]), Math.min(this.box[1], d[1]), Math.max(this.box[2], d[2]), Math.max(this.box[3], d[3])]
      : d
    const k = this.o.mode.k
    if (k !== 'smudge' && k !== 'mixer') this.compose(d)
    return d
  }
  /** How much of the stroke lands on a pixel, 0 to 1. */
  private strength(c: number, k: string, i: number, x: number, y: number): number {
    const b = this.b
    if (b.dual.on) {
      const d = this.cov2.get(k)?.[i] ?? 0
      switch (b.dual.mode) {
        case 'darken':
          c = Math.min(c, d)
          break
        case 'overlay':
          c = c < 0.5 ? 2 * c * d : 1 - 2 * (1 - c) * (1 - d)
          break
        case 'colordodge':
          c = d >= 1 ? c : Math.min(1, (c * d) / (1 - d + 1e-3))
          break
        case 'linearburn':
          c = Math.max(0, c + d - 1)
          break
        default:
          c *= d
      }
    }
    if (b.wet) c = c < 0.5 ? c * 1.5 : 0.75 - (c - 0.5) * 0.7
    if (this.tex && !b.tex.each) c = this.rough(c, x, y)
    if (b.noise && c > 0 && c < 1) {
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453,
        n = h - Math.floor(h)
      c = Math.max(0, Math.min(1, c + (n - 0.5) * 1.6 * Math.min(c, 1 - c) * 2))
    }
    return c
  }
  private compose(d: Rect) {
    const o = this.o,
      md = o.mode,
      ch = this.out.ch,
      sel = o.sel,
      op = this.b.op / 100,
      blend = md.k === 'recolor' ? md.how : this.b.blend,
      simple = !this.b.dual.on && !this.b.wet && !this.b.noise && !(this.tex && !this.b.tex.each),
      F = this.hue.map(x => x * 255),
      hr = this.hue
    const x0 = d[0] - o.x,
      y0 = d[1] - o.y,
      x1 = d[2] - o.x,
      y1 = d[3] - o.y,
      lum = (0.3 * hr[0] + 0.59 * hr[1] + 0.11 * hr[2]) * 255,
      blum = (0.3 * o.bg[0] + 0.59 * o.bg[1] + 0.11 * o.bg[2]) * 255
    for (let ty = Math.floor(y0 / T); ty * T < y1; ty++)
      for (let tx = Math.floor(x0 / T); tx * T < x1; tx++) {
        const k = key(tx, ty),
          c = this.cov.get(k)
        if (!c) continue
        const t = this.tile(k),
          base = o.base.tiles.get(k),
          src = base ?? (o.base.def ? (this.blank ??= new Uint8Array(T * T * ch).fill(o.base.def)) : EMPTY[ch]),
          cl = this.colored ? this.col.get(k) : undefined
        let alt: Uint8Array | undefined
        if (md.k === 'alt') {
          alt = this.alt.get(k)
          if (!alt) this.alt.set(k, (alt = md.f(tx, ty)))
        }
        const ax = Math.max(x0, tx * T),
          bx = Math.min(x1, tx * T + T),
          ay = Math.max(y0, ty * T),
          by = Math.min(y1, ty * T + T)
        for (let y = ay; y < by; y++)
          for (let x = ax, i = (y - ty * T) * T + ax - tx * T; x < bx; x++, i++) {
            let a = c[i]
            if (a <= 0) continue
            const X = x + o.x,
              Y = y + o.y
            if (!simple) a = this.strength(a, k, i, X, Y)
            a *= op
            if (sel) {
              if (X < 0 || Y < 0 || X >= sel.w || Y >= sel.h) continue
              a *= sel.a[Y * sel.w + X] / 255
            }
            if (a > 1) a = 1
            const e = i * ch
            if (ch === 1) {
              const u = src[e]
              let v = md.k === 'erase' ? blum : lum
              if (md.k === 'copy') {
                const q = this.pick(md, X, Y)
                v = q ? q[0] * 0.3 + q[1] * 0.59 + q[2] * 0.11 : u
              } else if (alt) v = alt[e]
              t[e] = u + (v - u) * a + 0.5
              continue
            }
            const ba = src[e + 3],
              br = src[e],
              bg = src[e + 1],
              bb = src[e + 2]
            if (md.k === 'erase' || md.k === 'bgerase') {
              if (o.lockA && md.k === 'erase') {
                t[e] = br + (o.bg[0] * 255 - br) * a
                t[e + 1] = bg + (o.bg[1] * 255 - bg) * a
                t[e + 2] = bb + (o.bg[2] * 255 - bb) * a
              } else {
                t[e] = br
                t[e + 1] = bg
                t[e + 2] = bb
              }
              t[e + 3] = o.lockA ? ba : ba * (1 - a) + 0.5
              continue
            }
            let r: number, g: number, b: number
            if (alt) {
              const A = alt[e + 3],
                na = ba + (A - ba) * a,
                wa = na > 0 ? (A * a) / na : 0
              t[e] = br + (alt[e] - br) * wa + 0.5
              t[e + 1] = bg + (alt[e + 1] - bg) * wa + 0.5
              t[e + 2] = bb + (alt[e + 2] - bb) * wa + 0.5
              t[e + 3] = o.lockA ? ba : na + 0.5
              continue
            }
            if (md.k === 'copy') {
              const q = this.pick(md, X, Y)
              if (!q) {
                if (md.swap) t[e + 3] = ba * (1 - a) + 0.5
                continue
              }
              r = q[0]
              g = q[1]
              b = q[2]
              if (md.swap) {
                const na = ba + (q[3] - ba) * a,
                  wa = na > 0 ? (q[3] * a) / na : 0
                t[e] = br + (r - br) * wa + 0.5
                t[e + 1] = bg + (g - bg) * wa + 0.5
                t[e + 2] = bb + (b - bb) * wa + 0.5
                t[e + 3] = na + 0.5
                continue
              }
              a *= q[3] / 255
              if (a <= 0) {
                t[e] = br
                t[e + 1] = bg
                t[e + 2] = bb
                t[e + 3] = ba
                continue
              }
            } else if (cl) {
              r = cl[i * 3]
              g = cl[i * 3 + 1]
              b = cl[i * 3 + 2]
            } else {
              r = F[0]
              g = F[1]
              b = F[2]
            }
            if (blend !== 'normal' && ba > 0) {
              if (blend === 'dissolve') {
                const h = Math.sin(X * 91.7 + Y * 37.3) * 43758.5453
                a = h - Math.floor(h) < a ? 1 : 0
              } else {
                const m = mix3(blend, br / 255, bg / 255, bb / 255, r / 255, g / 255, b / 255),
                  w = ba / 255
                r += (m[0] * 255 - r) * w
                g += (m[1] * 255 - g) * w
                b += (m[2] * 255 - b) * w
              }
            }
            if (o.lockA) {
              t[e] = br + (r - br) * a + 0.5
              t[e + 1] = bg + (g - bg) * a + 0.5
              t[e + 2] = bb + (b - bb) * a + 0.5
              continue
            }
            const B = ba / 255,
              na = a + B * (1 - a),
              w = na > 0 ? a / na : 0
            t[e] = br + (r - br) * w + 0.5
            t[e + 1] = bg + (g - bg) * w + 0.5
            t[e + 2] = bb + (b - bb) * w + 0.5
            t[e + 3] = na * 255 + 0.5
          }
      }
  }
  private blank?: Uint8Array
  private pk = [0, 0, 0, 0]
  private pick(m: Extract<Mode, { k: 'copy' }>, X: number, Y: number): number[] | null {
    let x = X + m.dx,
      y = Y + m.dy
    if (m.m) {
      const a = X - m.cx!,
        b = Y - m.cy!
      x = m.cx! + m.dx + a * m.m[0] + b * m.m[2]
      y = m.cy! + m.dy + a * m.m[1] + b * m.m[3]
    }
    x = Math.round(x)
    y = Math.round(y)
    if (m.wrap) {
      x = ((x % m.w) + m.w) % m.w
      y = ((y % m.h) + m.h) % m.h
    } else if (x < 0 || y < 0 || x >= m.w || y >= m.h) return null
    const i = (y * m.w + x) * 4,
      p = this.pk
    p[0] = m.px[i]
    p[1] = m.px[i + 1]
    p[2] = m.px[i + 2]
    p[3] = m.px[i + 3]
    return p[3] || m.swap ? p : null
  }
  /** The covered area as a selection-like picture, for healing. */
  coverage(r: Rect): Uint8Array {
    const w = r[2] - r[0],
      h = r[3] - r[1],
      o = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const X = x + r[0] - this.o.x,
          Y = y + r[1] - this.o.y,
          tx = Math.floor(X / T),
          ty = Math.floor(Y / T),
          k = key(tx, ty),
          c = this.cov.get(k)
        if (!c) continue
        let v = (this.strength(c[(Y - ty * T) * T + X - tx * T], k, (Y - ty * T) * T + X - tx * T, x + r[0], y + r[1]) * this.b.op) / 100
        const s = this.o.sel
        if (s) {
          const dx = x + r[0],
            dy = y + r[1]
          v *= dx < 0 || dy < 0 || dx >= s.w || dy >= s.h ? 0 : s.a[dy * s.w + dx] / 255
        }
        o[y * w + x] = Math.min(255, v * 255 + 0.5)
      }
    return o
  }
}
