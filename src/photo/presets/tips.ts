/** Brush tip pictures, drawn from code the first time they're asked for. Positions and sizes here are fractions of the tip's side. */
import type { Tip } from '../types'
import { TAU, cells, clamp, fbm, hash, lerp, noise, rng, smooth, type Rand } from './noise'

type P = [number, number]
type Val = number | ((x: number, y: number) => number)
class Pad {
  d: Float32Array
  constructor(public n: number) {
    this.d = new Float32Array(n * n)
  }
  private each(x0: number, y0: number, x1: number, y1: number, f: (x: number, y: number) => number, over = false) {
    const n = this.n,
      d = this.d
    for (let j = Math.max(0, Math.floor(y0 * n)), je = Math.min(n - 1, Math.ceil(y1 * n)); j <= je; j++)
      for (let i = Math.max(0, Math.floor(x0 * n)), ie = Math.min(n - 1, Math.ceil(x1 * n)); i <= ie; i++) {
        const v = f((i + 0.5) / n, (j + 0.5) / n),
          k = j * n + i
        if (v > 0) d[k] = over ? d[k] + Math.min(1, v) * (1 - d[k]) : Math.max(d[k], Math.min(1, v))
      }
  }
  /** every pixel gets f, keeping what's brighter */
  all(f: (x: number, y: number) => number) {
    this.each(0, 0, 1, 1, f)
  }
  /** every pixel is replaced by f of itself */
  map(f: (v: number, x: number, y: number) => number) {
    const n = this.n
    for (let k = 0; k < n * n; k++) this.d[k] = clamp(f(this.d[k], ((k % n) + 0.5) / n, (((k / n) | 0) + 0.5) / n))
  }
  dot(cx: number, cy: number, r: number, v: Val = 1, soft = 0, over = false) {
    const n = this.n,
      s = Math.max(soft, 1 / n),
      R = r + s
    this.each(
      cx - R,
      cy - R,
      cx + R,
      cy + R,
      (x, y) => clamp((r - Math.hypot(x - cx, y - cy)) / s + 0.5) * (typeof v === 'number' ? v : v(x, y)),
      over,
    )
  }
  /** a line whose half width goes from r0 to r1 and strength from v0 to v1 */
  line(a: P, b: P, r0: number, r1 = r0, v0 = 1, v1 = v0) {
    const n = this.n,
      R = Math.max(r0, r1) + 2 / n,
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = dx * dx + dy * dy || 1e-9
    this.each(Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, (x, y) => {
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l),
        r = lerp(r0, r1, t) * n,
        c = r - Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) * n
      return clamp(Math.min(c + 0.5, r * 2)) * lerp(v0, v1, t)
    })
  }
  path(p: P[], r0: number, r1 = r0, v0 = 1, v1 = v0) {
    for (let i = 1, m = p.length - 1; i <= m; i++)
      this.line(p[i - 1], p[i], lerp(r0, r1, (i - 1) / m), lerp(r0, r1, i / m), lerp(v0, v1, (i - 1) / m), lerp(v0, v1, i / m))
  }
  /** a filled outline; v gets the position and the distance inside the edge */
  poly(p: P[], v: number | ((x: number, y: number, d: number) => number) = 1, soft = 0, over = false) {
    const n = this.n,
      s = Math.max(soft, 1 / n),
      xs = p.map(q => q[0]),
      ys = p.map(q => q[1])
    this.each(
      Math.min(...xs) - s,
      Math.min(...ys) - s,
      Math.max(...xs) + s,
      Math.max(...ys) + s,
      (x, y) => {
        const d = sdf(p, x, y)
        return clamp(d / s + 0.5) * (typeof v === 'number' ? v : v(x, y, d))
      },
      over,
    )
  }
  blur(r: number) {
    const n = this.n,
      k = Math.max(1, Math.round(r * n)),
      t = new Float32Array(n * n)
    for (let pass = 0; pass < 4; pass++) {
      const src = pass & 1 ? t : this.d,
        out = pass & 1 ? this.d : t,
        step = pass & 1 ? n : 1,
        row = pass & 1 ? 1 : n
      for (let j = 0; j < n; j++) {
        let sum = 0
        for (let i = -k; i < n; i++) {
          if (i + k < n) sum += src[j * row + (i + k) * step]
          if (i - k > 0) sum -= src[j * row + (i - k - 1) * step]
          if (i >= 0) out[j * row + i * step] = sum / (2 * k + 1)
        }
      }
    }
  }
}
/** Distance to the edge of an outline, positive inside. */
function sdf(p: P[], x: number, y: number) {
  let d = 1e9,
    inside = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j],
      [bx, by] = p[i],
      dx = bx - ax,
      dy = by - ay,
      t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1e-9))
    d = Math.min(d, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2)
    if (ay > y !== by > y && x < ax + ((y - ay) / dy) * dx) inside = !inside
  }
  return inside ? Math.sqrt(d) : -Math.sqrt(d)
}
const at = (c: P, a: number, r: number): P => [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]
const bez = (a: P, b: P, c: P, d: P, n = 24): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      u = 1 - t,
      f = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]
    return [f(0), f(1)]
  })
const times = (n: number, f: (i: number) => void) => {
  for (let i = 0; i < n; i++) f(i)
}
const gauss = (r: Rand) => Math.sqrt(-2 * Math.log(r() + 1e-6)) * Math.cos(r() * TAU)

// ---- glass: a see-through pane cut into facets, with bright edges and thin reflections
function shard(p: Pad, r: Rand, c: P, a: number, len: number, wid: number, k = 1) {
  const ux = Math.cos(a),
    uy = Math.sin(a),
    q = (u: number, v: number): P => [c[0] + ux * u * len - uy * v * wid, c[1] + uy * u * len + ux * v * wid]
  const pts: P[] = [q(0.5, r(-0.15, 0.15)), q(r(0, 0.25), r(0.3, 0.5)), q(r(-0.5, -0.3), r(0.15, 0.45)), q(r(-0.5, -0.35), r(-0.45, -0.1))]
  if (r() < 0.6) pts.push(q(r(-0.1, 0.2), r(-0.5, -0.25)))
  const hub = q(r(-0.2, 0.2), r(-0.15, 0.15))
  p.poly(pts, 0.1 * k, 0, true)
  pts.forEach((v, i) => {
    const w = pts[(i + 1) % pts.length],
      lo = r(0.04, 0.3),
      hi = r(0.2, 0.75),
      ang = r(0, TAU),
      dx = Math.cos(ang),
      dy = Math.sin(ang)
    p.poly([hub, v, w], (x, y) => k * lerp(lo, hi, clamp(0.5 + ((x - hub[0]) * dx + (y - hub[1]) * dy) / (len * 0.5)) ** 2))
    p.line(v, w, r(0.0025, 0.006) * k, 0.0015, k * r(0.7, 1), k * r(0.45, 1))
    if (r() < 0.55) p.line(hub, v, 0.0022, 0.001, k * 0.75, k * 0.25)
  })
  times(3, () => {
    const v = r(-0.3, 0.3),
      u = r(-0.4, 0.1),
      l = r(0.2, 0.45),
      s = r(0.004, 0.012),
      x0 = q(u, v),
      x1 = q(u + l, v + r(-0.08, 0.08))
    for (let t = 0; t < 1; t += 0.1) {
      const m: P = [lerp(x0[0], x1[0], t), lerp(x0[1], x1[1], t)]
      if (sdf(pts, m[0], m[1]) > s)
        p.line(
          m,
          [lerp(x0[0], x1[0], t + 0.1), lerp(x0[1], x1[1], t + 0.1)],
          s * Math.sin((t + 0.05) * Math.PI),
          s * Math.sin((t + 0.1) * Math.PI),
          0.7 * k,
        )
    }
  })
}
const glassOne = (len: number, wid: number) => (p: Pad, r: Rand) => shard(p, r, [0.5, 0.5], r(-1.9, -1.2), len, wid)
const glassMany = (n: number, burst: boolean) => (p: Pad, r: Rand) =>
  times(n, i => {
    const a = (i / n) * TAU + r(-0.3, 0.3),
      d = burst ? r(0.2, 0.3) : r(0.05, 0.3),
      l = r(0.14, burst ? 0.3 : 0.36)
    shard(p, r, at([0.5, 0.5], a, d), burst ? a + r(-0.3, 0.3) : r(0, TAU), l, l * r(0.3, 0.6))
  })

// ---- particles
const specks = (n: number, spread: number, r0: number, r1: number) => (p: Pad, r: Rand) =>
  times(n, () => {
    const x = 0.5 + clamp(gauss(r) * spread, -0.44, 0.44),
      y = 0.5 + clamp(gauss(r) * spread, -0.44, 0.44),
      s = r0 + r() ** 3 * (r1 - r0)
    p.dot(x, y, s, r(0.4, 1), s * 0.5)
  })
const sparks = (p: Pad, r: Rand) =>
  times(70, () => {
    const a = r(0, TAU),
      d = r(0.04, 0.34),
      l = r(0.03, 0.14),
      w = r(0.002, 0.007)
    p.line(at([0.5, 0.5], a, d), at([0.5, 0.5], a, Math.min(0.47, d + l)), 0.0008, w, 0.15, 1)
    p.dot(...at([0.5, 0.5], a, Math.min(0.47, d + l)), w * 1.2, 1, w)
  })
const bits = (n: number, sides: number) => (p: Pad, r: Rand) =>
  times(n, () => {
    const c: P = at([0.5, 0.5], r(0, TAU), Math.sqrt(r()) * 0.4),
      s = r(0.018, 0.065),
      a = r(0, TAU),
      flat = sides === 4 ? r(0.35, 1) : 1,
      v = r(0.55, 1),
      tilt = r(0, TAU)
    const pts = Array.from({ length: sides }, (_, i): P => {
      const t = (i / sides) * TAU + (sides === 3 ? r(-0.5, 0.5) : 0.785),
        q = s * (sides === 3 ? r(0.6, 1.4) : 1),
        x = Math.cos(t) * q,
        y = Math.sin(t) * q * flat
      return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]
    })
    p.poly(pts, (x, y) => v * (0.8 + 0.2 * clamp(((x - c[0]) * Math.cos(tilt) + (y - c[1]) * Math.sin(tilt)) / s + 0.5)), 0, true)
  })
const bokeh = (p: Pad, r: Rand) =>
  times(22, () => {
    const [x, y] = at([0.5, 0.5], r(0, TAU), Math.sqrt(r()) * 0.34),
      s = r(0.025, 0.11),
      v = r(0.25, 0.75)
    p.dot(x, y, s, (i, j) => v * (0.55 + 0.45 * smooth(0.7, 0.97, Math.hypot(i - x, j - y) / s)), 0.008, true)
  })

// ---- cracks
function crack(p: Pad, r: Rand, from: P, a: number, len: number, w: number, depth: number) {
  let q = from,
    dir = a
  const step = 0.022,
    n = Math.round(len / step)
  for (let i = 0; i < n; i++) {
    dir += r(-0.55, 0.55)
    dir = lerp(dir, a, 0.3)
    const nx = at(q, dir, step * r(0.6, 1.4)),
      k = 1 - i / n
    if (Math.hypot(nx[0] - 0.5, nx[1] - 0.5) > 0.47) return
    p.line(q, nx, w * (k * 0.85 + 0.15), w * ((k - 1 / n) * 0.85 + 0.15), 1, 0.75 + 0.25 * k)
    q = nx
    if (depth > 0 && r() < 0.13) crack(p, r, q, dir + (r() < 0.5 ? -1 : 1) * r(0.5, 1.2), len * k * r(0.35, 0.7), w * k * 0.65, depth - 1)
  }
}
const crackLine = (p: Pad, r: Rand) => {
  crack(p, r, [0.5, 0.5], -1.2, 0.46, 0.011, 2)
  crack(p, r, [0.5, 0.5], 1.9, 0.46, 0.011, 2)
}
const crackTree = (p: Pad, r: Rand) => {
  crack(p, r, [0.5, 0.93], -1.57, 0.8, 0.018, 3)
  crack(p, r, [0.5, 0.75], -2.2, 0.4, 0.01, 2)
  crack(p, r, [0.52, 0.66], -0.8, 0.4, 0.01, 2)
}
const crackFork = (p: Pad, r: Rand) => times(3, i => crack(p, r, [0.5, 0.5], (i * TAU) / 3 + r(-0.3, 0.3), 0.48, 0.014, 2))
const crackHair = (p: Pad, r: Rand) =>
  times(9, () => {
    const a = -0.7 + r(-0.2, 0.2)
    crack(p, r, [r(0.18, 0.55), r(0.45, 0.85)], a, r(0.2, 0.5), r(0.003, 0.006), 1)
  })
const crackImpact = (p: Pad, r: Rand) => {
  const n = 15,
    rays = Array.from({ length: n }, (_, i) => (i / n) * TAU + r(-0.17, 0.17))
  const pts = rays.map(a => {
    const len = r(0.3, 0.47),
      out: P[] = [[0.5, 0.5]]
    for (let d = 0.05; d < len; d += 0.05) out.push(at([0.5, 0.5], a + r(-0.06, 0.06), d))
    p.path(out, 0.008, 0.0008)
    if (r() < 0.6) crack(p, r, out[out.length >> 1], a + (r() < 0.5 ? -0.7 : 0.7), 0.14, 0.004, 1)
    return out
  })
  for (const k of [1, 2, 4, 6])
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % n]
      if (r() < 1.05 - k * 0.1 && a[k] && b[k]) p.line(a[k], b[k], 0.0035 - k * 0.0003)
    })
  times(40, () => {
    const a = r(0, TAU),
      c = at([0.5, 0.5], a, r(0, 0.09))
    p.poly([at(c, a, r(0.01, 0.03)), at(c, a + 2.3, r(0.006, 0.018)), at(c, a - 2.3, r(0.006, 0.018))], r(0.4, 1))
  })
}
const crackMud = (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all((x, y) => {
    const wx = x + (fbm(x * 14, y * 14, s) - 0.5) * 0.06,
      wy = y + (fbm(x * 14, y * 14, s + 5) - 0.5) * 0.06,
      c = cells(wx * 6, wy * 6, s)
    const fade = smooth(0.47, 0.2, Math.hypot(x - 0.5, y - 0.5))
    return clamp(((0.11 * fade - (c.f2 - c.f1)) * p.n) / 12 + 0.5) * smooth(0, 0.25, fade)
  })
}

// ---- splatter: an uneven pool, thrown drops and thin threads ending in a bead
const splat = (o: { core: number; rough: number; spikes: number; drops: number; threads: number; dir?: number }) => (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0,
    aim = () => (o.dir === undefined ? r(0, TAU) : o.dir + gauss(r) * 0.45),
    c: P = o.dir === undefined ? [0.5, 0.5] : at([0.5, 0.5], o.dir + Math.PI, 0.2)
  const k = o.dir === undefined ? 1 : 1.6
  if (o.core) {
    p.poly(
      Array.from({ length: 180 }, (_, i) => {
        const a = (i / 180) * TAU
        return at(c, a, o.core * (1 + (fbm(Math.cos(a) * 2.5 + 9, Math.sin(a) * 2.5 + 9, s, 4) - 0.5) * o.rough))
      }),
    )
    times(o.spikes, () => {
      const a = aim(),
        d = o.core + r(0.02, 0.13) * k,
        w = r(0.008, 0.022),
        e = at(c, a, d)
      p.line(at(c, a, o.core * 0.6), e, w * 1.7, w * 0.35)
      p.dot(...e, w * r(0.6, 1))
    })
  }
  times(o.threads, () => {
    const a = aim(),
      d = o.core + r(0.1, 0.25) * k,
      bend = r(-0.06, 0.06),
      e = at(c, a, d)
    p.path(bez(at(c, a, o.core * 0.7), at(c, a + bend * 4, d * 0.5), at(c, a - bend * 2, d * 0.8), e, 16), r(0.006, 0.011), 0.0015)
    p.dot(...e, r(0.006, 0.016))
  })
  times(o.drops, () => {
    const a = aim(),
      far = r() ** 1.6,
      d = o.core * 1.1 + far * (0.42 - o.core) * k,
      s = (1 - far * 0.6) * (0.003 + r() ** 3 * 0.028),
      e = at(c, a, d)
    if (Math.hypot(e[0] - 0.5, e[1] - 0.5) < 0.45) {
      p.line(at(c, a, d - s * r(0, 3)), e, s * 0.35, s)
      p.dot(...e, s)
    }
  })
}

// ---- smoke: noise pushed around by more noise, held inside a soft shape
const smoke =
  (o: { sx?: number; sy?: number; f?: number; warp?: number; swirl?: number; thin?: number; lump?: number; soft?: number }) =>
  (p: Pad, r: Rand) => {
    const s = r(1, 999) | 0,
      { sx = 1, sy = 1, f = 3.5, warp = 0.5, swirl = 0, thin = 0, lump = 0, soft = 0.006 } = o
    p.all((x, y) => {
      let u = (x - 0.5) / sx,
        v = (y - 0.5) / sy
      const a = swirl * (0.5 - Math.hypot(u, v)),
        cs = Math.cos(a),
        sn = Math.sin(a)
      ;[u, v] = [u * cs - v * sn, u * sn + v * cs]
      const qx = fbm(u * f, v * f, s, 3) - 0.5,
        qy = fbm(u * f, v * f, s + 40, 3) - 0.5
      const d = Math.hypot((x - 0.5) / sx + qx * 0.25, (y - 0.5) / sy + qy * 0.25),
        wu = u * f + qx * warp * 3,
        wv = v * f + qy * warp * 3
      const n = fbm(wu, wv, s + 80, 5),
        wisp = clamp(1 - Math.abs(noise(wu * 0.8, wv * 0.8, s + 90)) * 2.6) ** 3
      const body = smooth(0.45, 0.04, d),
        tone = lerp(lerp(smooth(0.22, 0.85, n), 1, lump), wisp * 1.2 + n * 0.25, thin)
      return clamp(body ** 1.2 * tone * 1.2) * smooth(0.49, 0.34, Math.hypot(x - 0.5, y - 0.5))
    })
    p.blur(soft)
  }

// ---- watercolor: a thin wash, grain, and pigment gathered at an uneven edge
function wash(p: Pad, r: Rand, c: P, rx: number, ry: number, k = 1, rough = 1) {
  const s = r(1, 999) | 0,
    ph = r(0, 9)
  p.all((x, y) => {
    const wx = x + (fbm(x * 9, y * 9, s) - 0.5) * 0.1 * rough + (fbm(x * 40, y * 40, s + 3, 3) - 0.5) * 0.022,
      wy = y + (fbm(x * 9, y * 9, s + 7) - 0.5) * 0.1 * rough + (fbm(x * 40, y * 40, s + 9, 3) - 0.5) * 0.022
    const d = (1 - Math.hypot((wx - c[0]) / rx, (wy - c[1]) / ry)) * Math.min(rx, ry)
    if (d < -0.01) return 0
    const tone = 0.3 + (fbm(x * 4 + ph, y * 4, s + 11) - 0.5) * 0.7,
      edge = 0.5 * Math.exp(-Math.max(0, d) / 0.014) * (0.5 + fbm(x * 7, y * 7, s + 13))
    const grain = (fbm(x * 70, y * 70, s + 17, 2) - 0.5) * 0.55
    return clamp((d * p.n) / 1.5 + 0.5) * clamp(tone + edge + grain * (tone + 0.2)) * k
  })
}
const washes =
  (list: [number, number, number, number, number][], rough = 1) =>
  (p: Pad, r: Rand) =>
    list.forEach(([x, y, a, b, k], i) => {
      const q = new Pad(p.n)
      wash(q, r, [x, y], a, b, k, rough)
      if (i)
        p.map((v, x, y) => {
          const w = q.d[((y * p.n) | 0) * p.n + ((x * p.n) | 0)]
          return v + w * (1 - v) * 0.8
        })
      else p.d.set(q.d)
    })

// ---- dry media: a shape broken up by the tooth of the paper
const grain = (p: Pad, s: number, f: number, lo: number, hi: number, depth = 1) =>
  p.map((v, x, y) => v * (1 - depth + depth * smooth(lo, hi, fbm(x * f, y * f, s, 3))))
const stick =
  (o: {
    rx: number
    ry: number
    box?: number
    rough: number
    f: number
    lo: number
    hi: number
    depth?: number
    streak?: number
    tooth?: number
  }) =>
  (p: Pad, r: Rand) => {
    const s = r(1, 999) | 0,
      e = o.box ?? 2,
      streak = o.streak ?? 0
    p.all((x, y) => {
      const d = (Math.abs((x - 0.5) / o.rx) ** e + Math.abs((y - 0.5) / o.ry) ** e) ** (1 / e) + (fbm(x * 16, y * 16, s) - 0.5) * o.rough
      return smooth(1.08, 0.82, d)
    })
    grain(p, s + 1, o.f, o.lo, o.hi, o.depth)
    if (streak) p.map((v, x, y) => v * (0.45 + 0.55 * smooth(0.28, 0.62, fbm(x * 5 + y * 2, y * streak, s + 2, 3))))
    if (o.tooth)
      p.map(
        (v, x, y) =>
          v * (0.3 + 0.7 * smooth(0.02, 0.22, cells(x * o.tooth!, y * o.tooth!, s + 4).f1 + (fbm(x * 14, y * 14, s + 5, 3) - 0.5) * 0.9)),
      )
  }
const bristles = (n: number, rx: number, ry: number, r0: number, r1: number) => (p: Pad, r: Rand) => {
  times(n, () => {
    const a = r(0, TAU),
      d = Math.sqrt(r()),
      x = 0.5 + Math.cos(a) * d * rx,
      y = 0.5 + Math.sin(a) * d * ry,
      s = r(r0, r1),
      v = r(0.3, 1)
    p.dot(x, y, s, v, s * 0.6)
    if (r() < 0.5) p.dot(x + r(-2, 2) * s, y + r(-2, 2) * s, s * 0.5, v * 0.7)
  })
}
const pencil = (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all(
    (x, y) =>
      smooth(0.44, 0.12, Math.hypot(x - 0.5, y - 0.5) + (fbm(x * 20, y * 20, s) - 0.5) * 0.12) *
      smooth(0.2, 0.72, fbm(x * 38, y * 38, s + 1, 2)),
  )
}
const sponge = (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all((x, y) => {
    const wx = x + (fbm(x * 18, y * 18, s + 8) - 0.5) * 0.06,
      wy = y + (fbm(x * 18, y * 18, s + 9) - 0.5) * 0.06
    const a = cells(wx * 11, wy * 11, s),
      b = cells(wx * 25, wy * 25, s + 3),
      body = smooth(0.46, 0.3, Math.hypot(x - 0.5, y - 0.5) + (fbm(x * 9, y * 9, s) - 0.5) * 0.22)
    return body * smooth(0.04, 0.4, a.f2 - a.f1 + (a.id - 0.65) * 0.5) * (0.35 + 0.65 * smooth(0.0, 0.3, b.f2 - b.f1)) + body ** 2 * 0.06
  })
}

// ---- nature
const mirrored = (side: P[]): P[] => [...side, ...side.map(([x, y]): P => [1 - x, y]).reverse()]
const leaf = (p: Pad) => {
  p.poly(
    mirrored(bez([0.5, 0.06], [0.62, 0.22], [0.92, 0.42], [0.74, 0.66]).concat(bez([0.74, 0.66], [0.66, 0.77], [0.57, 0.76], [0.5, 0.8]))),
    (x, y, d) => 0.78 + 0.22 * smooth(0.05, 0, d) + (fbm(x * 9, y * 9, 4) - 0.5) * 0.25,
  )
  const cut = new Pad(p.n)
  cut.line([0.5, 0.14], [0.5, 0.8], 0.002, 0.009)
  for (let i = 0; i < 5; i++)
    for (const s of [-1, 1]) {
      const y = 0.68 - i * 0.11
      cut.path(bez([0.5, y], [0.5 + s * 0.06, y - 0.03], [0.5 + s * 0.12, y - 0.08], [0.5 + s * (0.23 - i * 0.03), y - 0.14]), 0.006, 0.001)
    }
  p.map((v, x, y) => v * (1 - 0.6 * cut.d[((y * p.n) | 0) * p.n + ((x * p.n) | 0)]))
  p.path(bez([0.5, 0.78], [0.5, 0.84], [0.52, 0.9], [0.57, 0.95]), 0.012, 0.007)
}
function blade(p: Pad, x: number, y: number, tx: number, ty: number, w: number, v: number) {
  const c = bez([x, y], [x, lerp(y, ty, 0.5)], [lerp(x, tx, 0.45), ty - 0.02], [tx, ty], 30)
  c.slice(1).forEach((q, i) =>
    p.line(
      c[i],
      q,
      w * (1 - (i / 30) ** 1.6) + 0.0008,
      w * (1 - ((i + 1) / 30) ** 1.6) + 0.0008,
      v * (0.75 + (0.25 * i) / 30),
      v * (0.75 + (0.25 * (i + 1)) / 30),
    ),
  )
}
const tuft = (p: Pad, r: Rand) =>
  times(17, i => {
    const k = i / 16 - 0.5
    blade(
      p,
      0.5 + k * 0.22 + r(-0.03, 0.03),
      0.94,
      0.5 + k * 0.8 + r(-0.08, 0.08),
      0.1 + Math.abs(k) * r(0.5, 0.9) + r(0, 0.22),
      r(0.008, 0.019),
      r(0.55, 1),
    )
  })
const snow = (p: Pad) =>
  times(6, i => {
    const a = (i * TAU) / 6 - TAU / 4,
      c: P = [0.5, 0.5]
    p.line(c, at(c, a, 0.42), 0.019, 0.008)
    for (const [d, l] of [
      [0.16, 0.11],
      [0.27, 0.13],
      [0.36, 0.06],
    ])
      for (const s of [-1, 1]) p.line(at(c, a, d), at(at(c, a, d), a + (s * TAU) / 7, l), 0.012, 0.005)
    p.line(at(c, a, 0.08), at(c, a + TAU / 6, 0.08), 0.008)
  })
const starPts = (n: number, a: number, b: number, c: P = [0.5, 0.5]) =>
  Array.from({ length: n * 2 }, (_, i) => at(c, (i / n) * Math.PI - TAU / 4, i & 1 ? b : a))
const star = (p: Pad) => p.poly(starPts(5, 0.46, 0.19, [0.5, 0.53]))
const rain = (p: Pad) => {
  p.line([0.56, 0.05], [0.45, 0.9], 0.0015, 0.013, 0.05, 0.95)
  p.dot(0.45, 0.9, 0.013, 0.95, 0.012)
}
const petal = (p: Pad, r: Rand) => {
  const s = r(1, 99) | 0
  p.poly(
    mirrored(bez([0.5, 0.1], [0.7, 0.02], [0.8, 0.28], [0.72, 0.5]).concat(bez([0.72, 0.5], [0.66, 0.68], [0.55, 0.8], [0.5, 0.95]))),
    (x, y) => 0.45 + 0.5 * smooth(0.9, 0.1, y) + (fbm(x * 26 + Math.abs(x - 0.5) * 20 * y, y * 3, s) - 0.5) * 0.5,
    0.006,
  )
}

// ---- light
const glow = (p: Pad) =>
  p.all((x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5)
    return (
      Math.exp(-((d / 0.07) ** 2)) +
      0.45 * Math.exp(-d / 0.11) * smooth(0.5, 0.25, d) +
      0.22 * Math.exp(-(((d - 0.34) / 0.018) ** 2)) +
      0.1 * smooth(0.34, 0.28, d) * smooth(0.05, 0.34, d)
    )
  })
const rays = (list: [number, number, number][]) => (p: Pad) => {
  p.all((x, y) => {
    const u = x - 0.5,
      v = y - 0.5,
      d = Math.hypot(u, v)
    let out = Math.exp(-((d / 0.05) ** 2)) + 0.35 * Math.exp(-d / 0.06) * smooth(0.45, 0.2, d)
    for (const [a, len, w] of list) {
      const t = Math.abs(u * Math.cos(a) + v * Math.sin(a)) / len,
        q = Math.abs(v * Math.cos(a) - u * Math.sin(a))
      if (t < 1) out += (1 - t) ** 2 * Math.exp(-((q / (w * (1 - t * 0.9) + 0.0012)) ** 2))
    }
    return out
  })
}
const ring = (p: Pad) =>
  p.all((x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5)
    return Math.exp(-(((d - 0.37) / 0.016) ** 2)) + 0.3 * Math.exp(-(((d - 0.37) / 0.055) ** 2)) * smooth(0.49, 0.42, d)
  })
const streak = (p: Pad) =>
  p.all((x, y) => {
    const u = Math.abs(x - 0.5) / 0.48,
      v = y - 0.5,
      f = Math.max(0, 1 - u * u)
    return (
      f ** 2 * (Math.exp(-((v / (0.004 + 0.012 * f)) ** 2)) + 0.35 * Math.exp(-((v / 0.045) ** 2))) +
      0.8 * Math.exp(-(((x - 0.5) / 0.09) ** 2 + (v / 0.035) ** 2))
    )
  })

// ---- hair: many thin strands along one spine
const hair = (n: number, wave: number, freq: number, spread: number) => (p: Pad, r: Rand) =>
  times(n, () => {
    const o = gauss(r) * spread,
      ph = r(-0.5, 0.5) + o * 3,
      a = r(0.06, 0.2),
      b = r(0.78, 0.94),
      bend = r(-0.04, 0.04),
      pts: P[] = []
    for (let i = 0; i <= 48; i++) {
      const t = i / 48,
        y = lerp(a, b, t)
      pts.push([
        clamp(
          0.5 + o * (0.35 + Math.sin(t * Math.PI) * 0.9) + Math.sin(y * freq + ph) * wave + bend * t * 3 + 0.12 * (y - 0.5) * (y - 0.5),
          0.05,
          0.95,
        ),
        y,
      ])
    }
    const w = r(0.0012, 0.0034),
      v = r(0.45, 1)
    p.path(pts.slice(0, 13), 0.0004, w, v * 0.5, v)
    p.path(pts.slice(12), w, 0.0004, v, v * 0.4)
  })

// ---- fire: a tongue that narrows and tears apart as it rises
const flame = (o: { w: number; sway: number; split: number; tear: number }) => (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all((x, y) => {
    const t = clamp((0.88 - y) / 0.8),
      q = fbm(x * 5, y * 4, s) - 0.5,
      q2 = fbm(x * 11, y * 8, s + 3) - 0.5
    const u = x - 0.5 + q * t * 0.42 * o.tear + q2 * 0.09 + Math.sin(t * 5 + s) * o.sway * t
    const w = o.w * Math.min(1, Math.sqrt(t * 6)) * (1 - t) ** 0.8 + 0.001
    const d = Math.abs(Math.abs(u) - t * t * o.split) / w
    const lick = smooth(0.25, 0.6, fbm(x * 8 + q * 3, y * 5 + q2 * 2, s + 9))
    return (
      smooth(1.15, 0.35, d) * (1 - t * 0.35) * lerp(1, lick * 1.5, smooth(0.05, 0.6, t)) * smooth(0.96, 0.84, y) * smooth(0.04, 0.14, y)
    )
  })
}

// ---- grunge
const grunge = (kind: number) => (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all((x, y) => {
    const fade = smooth(0.47, 0.24, Math.hypot(x - 0.5, y - 0.5) + (fbm(x * 5, y * 5, s) - 0.5) * 0.3)
    if (kind === 0)
      return fade * clamp(smooth(0.45, 0.66, fbm(x * 7, y * 7, s + 1, 6)) + 0.8 * smooth(0.66, 0.76, fbm(x * 45, y * 45, s + 2, 2)))
    if (kind === 1)
      return (
        fade * smooth(0.5, 0.62, fbm(x * 4 + fbm(x * 12, y * 12, s + 4) * 3, y * 28, s + 1, 5)) * (0.4 + 0.6 * fbm(x * 40, y * 40, s + 2))
      )
    const c = cells(x * 34, y * 34, s),
      m = fbm(x * 6, y * 6, s + 2, 5)
    return fade * smooth(0.14, 0.02, c.f1 - smooth(0.3, 0.75, m) * 0.6)
  })
  if (kind === 0)
    times(14, () => {
      const c: P = [r(0.25, 0.75), r(0.25, 0.75)],
        a = r(-0.5, 0.5) + 0.8
      p.line(c, at(c, a, r(0.08, 0.2)), 0.0028, 0.0005, r(0.6, 1), 0.2)
    })
}
const fabric = (p: Pad, r: Rand) => {
  const s = r(1, 999) | 0
  p.all((x, y) => {
    const fade = smooth(0.47, 0.2, Math.hypot(x - 0.5, y - 0.5) + (fbm(x * 6, y * 6, s) - 0.5) * 0.25),
      wx = x + noise(x * 8, y * 8, s) * 0.012,
      wy = y + noise(x * 8, y * 8, s + 1) * 0.012
    const a = Math.abs(Math.sin(wx * Math.PI * 34)),
      b = Math.abs(Math.sin(wy * Math.PI * 34))
    return (
      fade *
      (Math.max(a ** 3 * (0.5 + noise(x * 90, y * 7, s + 2)), b ** 3 * (0.5 + noise(x * 7, y * 90, s + 3))) * 1.3) *
      smooth(0.28, 0.55, fbm(x * 8, y * 8, s + 4))
    )
  })
}

type Draw = (p: Pad, r: Rand) => void
const make = new Map<string, [number, Draw]>()
export const TIPS: { id: string; name: string; group: string }[] = []
function add(group: string, side: number, list: [string, Draw][]) {
  for (const [name, draw] of list) {
    const id = name.toLowerCase().replace(/ /g, '-')
    TIPS.push({ id, name, group })
    make.set(id, [side, draw])
  }
}
add('Glass', 320, [
  ['Glass Splinter', glassOne(0.88, 0.16)],
  ['Glass Blade', glassOne(0.86, 0.3)],
  ['Glass Wedge', glassOne(0.72, 0.52)],
  ['Glass Pane', glassOne(0.66, 0.66)],
  ['Glass Fang', glassOne(0.8, 0.38)],
  ['Glass Chip', glassOne(0.56, 0.42)],
  ['Glass Burst', glassMany(11, true)],
  ['Glass Scatter', glassMany(13, false)],
])
add('Particles', 256, [
  ['Dust Cluster', specks(1100, 0.13, 0.0022, 0.016)],
  ['Sparse Specks', specks(70, 0.2, 0.004, 0.022)],
  ['Sparks', sparks],
  ['Triangle Debris', bits(46, 3)],
  ['Confetti Squares', bits(44, 4)],
  ['Bokeh Dots', bokeh],
])
add('Cracks', 384, [
  ['Crack Line', crackLine],
  ['Crack Branches', crackTree],
  ['Crack Fork', crackFork],
  ['Hairline Cracks', crackHair],
  ['Impact Crack', crackImpact],
  ['Dry Earth Cracks', crackMud],
])
add('Splatter', 320, [
  ['Ink Splat', splat({ core: 0.17, rough: 0.5, spikes: 14, drops: 70, threads: 4 })],
  ['Paint Burst', splat({ core: 0.12, rough: 0.7, spikes: 30, drops: 110, threads: 12 })],
  ['Heavy Blot', splat({ core: 0.23, rough: 0.75, spikes: 9, drops: 40, threads: 3 })],
  ['Fine Spray', splat({ core: 0, rough: 0, spikes: 0, drops: 420, threads: 0 })],
  ['Flung Paint', splat({ core: 0.08, rough: 0.8, spikes: 10, drops: 130, threads: 14, dir: -0.6 })],
  ['Drip Drops', splat({ core: 0.07, rough: 0.3, spikes: 3, drops: 45, threads: 5 })],
])
add('Smoke', 320, [
  ['Smoke Puff', smoke({ warp: 0.35, f: 5 })],
  ['Smoke Wisp', smoke({ sx: 0.65, sy: 1.15, f: 3.5, warp: 0.7, swirl: 2.5, thin: 0.85 })],
  ['Smoke Plume', smoke({ sx: 0.7, sy: 1.15, f: 6, warp: 0.5 })],
  ['Smoke Swirl', smoke({ swirl: 8, f: 4, warp: 0.35, thin: 0.5, soft: 0.008 })],
  ['Soft Cloud', smoke({ sx: 1.15, sy: 0.78, f: 6, warp: 0.25, lump: 0.2 })],
  ['Thin Haze', smoke({ sx: 1.15, sy: 0.7, f: 3.5, warp: 0.8, thin: 0.6, soft: 0.012 })],
])
add('Watercolor', 384, [
  ['Round Wash', washes([[0.5, 0.5, 0.38, 0.37, 1]])],
  ['Wide Wash', washes([[0.5, 0.5, 0.43, 0.24, 1]], 1.3)],
  [
    'Layered Wash',
    washes([
      [0.43, 0.45, 0.29, 0.3, 0.8],
      [0.6, 0.57, 0.27, 0.25, 0.7],
    ]),
  ],
  [
    'Bloom Wash',
    washes(
      [
        [0.5, 0.5, 0.39, 0.39, 0.75],
        [0.54, 0.47, 0.17, 0.19, 0.8],
      ],
      1.6,
    ),
  ],
  [
    'Dabbed Wash',
    washes(
      [
        [0.34, 0.38, 0.19, 0.18, 0.9],
        [0.64, 0.36, 0.2, 0.2, 0.7],
        [0.52, 0.66, 0.25, 0.2, 0.85],
      ],
      1.2,
    ),
  ],
])
add('Pixels', 128, [
  [
    'Square Pixel',
    p =>
      p.poly([
        [0.06, 0.06],
        [0.94, 0.06],
        [0.94, 0.94],
        [0.06, 0.94],
      ]),
  ],
  [
    'Pixel Cluster',
    (p, r) =>
      times(10, i =>
        times(10, j => {
          if (hash(i, j, 5) < 1.15 - Math.hypot(i - 4.5, j - 4.5) / 4.6) {
            const x = 0.0625 + i * 0.0875,
              y = 0.0625 + j * 0.0875,
              s = 0.0875
            p.poly(
              [
                [x, y],
                [x + s, y],
                [x + s, y + s],
                [x, y + s],
              ],
              r(0.6, 1),
            )
          }
        }),
      ),
  ],
  [
    'Scattered Squares',
    (p, r) =>
      times(22, () => {
        const x = r(0.07, 0.8),
          y = r(0.07, 0.8),
          s = r(0.045, 0.13)
        p.poly(
          [
            [x, y],
            [x + s, y],
            [x + s, y + s],
            [x, y + s],
          ],
          r(0.45, 1),
          0,
          true,
        )
      }),
  ],
])
add('Dry media', 192, [
  ['Chalk', stick({ rx: 0.4, ry: 0.4, rough: 0.45, f: 26, lo: 0.36, hi: 0.62 })],
  ['Charcoal', stick({ rx: 0.42, ry: 0.19, box: 3, rough: 0.5, f: 34, lo: 0.3, hi: 0.6, streak: 30 })],
  ['Pastel', stick({ rx: 0.37, ry: 0.37, box: 5, rough: 0.3, f: 17, lo: 0.34, hi: 0.6, depth: 0.9 })],
  ['Crayon', stick({ rx: 0.41, ry: 0.41, rough: 0.2, f: 22, lo: 0.3, hi: 0.55, depth: 0.55, tooth: 36, streak: 12 })],
  ['Pencil Grain', pencil],
  ['Dry Bristle', bristles(260, 0.39, 0.39, 0.006, 0.02)],
  ['Flat Bristle', bristles(220, 0.08, 0.43, 0.005, 0.016)],
  ['Sponge', sponge],
])
add('Nature', 256, [
  ['Leaf', leaf],
  ['Grass Blade', (p: Pad) => blade(p, 0.4, 0.95, 0.68, 0.05, 0.04, 1)],
  ['Grass Tuft', tuft],
  ['Snowflake', snow],
  ['Star', star],
  ['Rain Streak', rain],
  ['Petal', petal],
])
add('Light', 256, [
  ['Lens Glow', glow],
  [
    'Four Point Star',
    rays([
      [0, 0.48, 0.016],
      [TAU / 4, 0.48, 0.016],
    ]),
  ],
  [
    'Eight Point Star',
    rays([
      [0, 0.48, 0.014],
      [TAU / 4, 0.48, 0.014],
      [TAU / 8, 0.3, 0.01],
      [-TAU / 8, 0.3, 0.01],
    ]),
  ],
  ['Light Ring', ring],
  ['Ray Streak', streak],
])
add('Hair', 320, [
  ['Straight Strands', hair(46, 0.012, 6, 0.07)],
  ['Wavy Strands', hair(40, 0.07, 12, 0.06)],
  ['Curly Strands', hair(28, 0.085, 27, 0.055)],
])
add('Fire', 320, [
  ['Flame Tongue', flame({ w: 0.24, sway: 0.05, split: 0, tear: 0.8 })],
  ['Flame Lick', flame({ w: 0.17, sway: 0.13, split: 0, tear: 1.1 })],
  ['Forked Flame', flame({ w: 0.16, sway: 0.05, split: 0.2, tear: 0.9 })],
])
add('Fabric and grunge', 320, [
  ['Grunge Patches', grunge(0)],
  ['Grunge Scrape', grunge(1)],
  ['Grunge Speckle', grunge(2)],
  ['Worn Weave', fabric],
])

const cache = new Map<string, Tip>()
export function tip(id: string): Tip | undefined {
  let t = cache.get(id)
  const m = make.get(id)
  if (t || !m) return t
  const [n, draw] = m,
    p = new Pad(n),
    at = TIPS.findIndex(x => x.id === id)
  draw(p, rng(at * 7919 + 3))
  const a = new Uint8Array(n * n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) a[y * n + x] = Math.round(clamp(p.d[y * n + x] * smooth(0, 6, Math.min(x, y, n - 1 - x, n - 1 - y))) * 255)
  cache.set(id, (t = { id, name: TIPS[at].name, w: n, h: n, a }))
  return t
}
