import earcut from 'earcut'
import type { Layer, MeshDoc, MeshKind } from './types'

/** One side of a solid: a run of corners that share a picture. */
export interface Part {
  from: number
  n: number
  slot: number
  /** width against height, so a picture can fill it without stretching */
  ratio: number
  /** a model's own color and picture */
  color?: number[]
  pic?: number
}
/** Triangles, eight numbers a corner: place, direction it faces, and where on the picture it is. */
export interface Geo {
  v: Float32Array
  parts: Part[]
  /** pictures that came inside a model */
  pics?: ImageBitmap[]
}
/** What the sides of each solid are called, by number. */
export const SIDES: Record<MeshKind, string[]> = {
  cube: ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'],
  ball: ['All over'],
  cylinder: ['Around', 'Top', 'Bottom'],
  cone: ['Around', 'Bottom'],
  pyramid: ['Front', 'Right', 'Back', 'Left', 'Bottom'],
  ring: ['All over'],
  draw: ['Front', 'Back', 'Edge'],
  spin: ['All over'],
  file: ['All over'],
}
export const SOLIDS: { kind: MeshKind; name: string; dims: [number, number, number] }[] = [
  { kind: 'cube', name: 'Cube', dims: [1, 1, 1] },
  { kind: 'ball', name: 'Ball', dims: [1, 1, 1] },
  { kind: 'cylinder', name: 'Cylinder', dims: [0.8, 1.1, 0.8] },
  { kind: 'cone', name: 'Cone', dims: [1, 1.1, 1] },
  { kind: 'pyramid', name: 'Pyramid', dims: [1.1, 1, 1.1] },
  { kind: 'ring', name: 'Ring', dims: [1.2, 1.2, 0.35] },
]
/** Every asset a layer needs, wherever it is on it. */
export const assetsOf = (l: Layer): string[] => [
  ...new Set([...(l.asset ? [l.asset] : []), ...(l.mesh?.file ? [l.mesh.file] : []), ...Object.values(l.mesh?.pics ?? {})]),
]
export const picOf = (m: MeshDoc, slot: number) => m.pics?.[slot] ?? m.pics?.all

type V3 = [number, number, number]
const TAU = Math.PI * 2
class Build {
  o: number[] = []
  parts: Part[] = []
  side(slot: number, ratio: number, fn: () => void) {
    const from = this.o.length / 8
    fn()
    this.parts.push({ from, n: this.o.length / 8 - from, slot, ratio })
  }
  at(p: V3, n: V3, u: number, v: number) {
    this.o.push(...p, ...n, u, v)
  }
  quad(a: [V3, V3, number, number], b: typeof a, c: typeof a, d: typeof a) {
    for (const q of [a, b, c, a, c, d]) this.at(...q)
  }
  done(): Geo {
    return { v: new Float32Array(this.o), parts: this.parts }
  }
}
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Spins an outline around the middle. Each corner of `side` is [how far out, how high], both from 0 to 1 and -0.5 to 0.5. */
function turned(b: Build, side: number[][], [w, h, d]: V3, slot: number, round: boolean, n = 56) {
  // the way each corner faces: along both of its neighbours when it's a smooth curve
  // the way each piece faces. Where two meet at less than about 35° the corner is smooth, otherwise it's an edge
  const face = side.slice(1).map((q, i) => {
      const p = side[i],
        x = (q[1] - p[1]) * h,
        y = -((q[0] - p[0]) * (w + d)) / 4,
        l = Math.hypot(x, y) || 1
      return [x / l, y / l]
    }),
    near = (i: number, k: number) => {
      const a = face[i],
        b = face[k]
      return round && b && a[0] * b[0] + a[1] * b[1] > 0.82 ? [a[0] + b[0], a[1] + b[1]] : a
    },
    len = [0]
  for (let i = 1; i < side.length; i++)
    len.push(len[i - 1] + Math.hypot(((side[i][0] - side[i - 1][0]) * (w + d)) / 4, (side[i][1] - side[i - 1][1]) * h))
  const all = len.at(-1)! || 1
  b.side(slot, (((w + d) / 2) * Math.PI) / all, () => {
    for (let i = 0; i + 1 < side.length; i++)
      for (let k = 0; k < n; k++) {
        const c = (j: number, m: number): [V3, V3, number, number] => {
          const a = (m / n - 0.5) * TAU,
            s = Math.sin(a),
            z = -Math.cos(a),
            f = near(i, j === i ? i - 1 : i + 1)
          return [
            [(side[j][0] * s * w) / 2, side[j][1] * h, (side[j][0] * z * d) / 2],
            unit([(f[0] * s) / w, f[1] / ((w + d) / 2), (f[0] * z) / d]),
            m / n,
            len[j] / all,
          ]
        }
        b.quad(c(i, k), c(i, k + 1), c(i + 1, k + 1), c(i + 1, k))
      }
  })
}
function disc(b: Build, slot: number, [w, h, d]: V3, top: boolean, n = 56) {
  const y = top ? -h / 2 : h / 2,
    N: V3 = [0, top ? -1 : 1, 0]
  b.side(slot, w / d, () => {
    for (let i = 0; i < n; i++) {
      const c = (m: number): [V3, V3, number, number] => {
        const a = (m / n) * TAU,
          x = Math.sin(a) / 2,
          z = Math.cos(a) / 2
        return [[x * w, y, z * d], N, 0.5 + x, top ? 0.5 - z : 0.5 + z]
      }
      b.at([0, y, 0], N, 0.5, 0.5)
      b.at(...c(i))
      b.at(...c(i + 1))
    }
  })
}
/** A flat side facing `n`, its picture upright. */
function plate(b: Build, slot: number, n: V3, down: V3, mid: V3, w: number, h: number) {
  const r = cross(down, [-n[0], -n[1], -n[2]]),
    c = (x: number, y: number): [V3, V3, number, number] => [
      [0, 1, 2].map(i => mid[i] + r[i] * x * w + down[i] * y * h) as V3,
      n,
      x + 0.5,
      y + 0.5,
    ]
  b.side(slot, w / h, () => b.quad(c(-0.5, -0.5), c(0.5, -0.5), c(0.5, 0.5), c(-0.5, 0.5)))
}
const area = (p: number[][]) => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) / 2
const inside = (q: number[], p: number[][]) => {
  let r = false
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > q[1] !== p[j][1] > q[1] && q[0] < ((p[j][0] - p[i][0]) * (q[1] - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) r = !r
  return r
}
/** Gives outlines a thickness. An outline inside another one is a hole in it. */
function pushed(b: Build, paths: number[][][], [w, h, d]: V3) {
  const ps = paths
      .map(p => p.filter((q, i) => Math.hypot(q[0] - p[(i + 1) % p.length][0], q[1] - p[(i + 1) % p.length][1]) > 1e-5))
      .filter(p => p.length > 2 && Math.abs(area(p)) > 1e-6),
    deep = ps.map((p, i) => ps.filter((o, k) => k !== i && Math.abs(area(o)) > Math.abs(area(p)) && inside(p[0], o)).length),
    outer = ps.filter((_, i) => deep[i] % 2 === 0),
    holes = ps.filter((_, i) => deep[i] % 2),
    tris: number[][] = []
  for (const o of outer) {
    const hs = holes.filter(q => inside(q[0], o) && !outer.some(x => x !== o && inside(x[0], o) && inside(q[0], x))),
      at: number[] = [],
      flat = [...o]
    for (const q of hs) {
      at.push(flat.length)
      flat.push(...q)
    }
    for (const i of earcut(flat.flat(), at, 2)) tris.push(flat[i])
  }
  for (const [slot, z] of [
    [0, -d / 2],
    [1, d / 2],
  ])
    b.side(slot, w / h, () => {
      for (const q of tris) b.at([q[0] * w, q[1] * h, z], [0, 0, slot ? 1 : -1], slot ? 0.5 - q[0] : q[0] + 0.5, q[1] + 0.5)
    })
  b.side(2, 4, () => {
    for (const p of ps) {
      const flip = (area(p) > 0 ? 1 : -1) * (holes.includes(p) ? -1 : 1),
        N = p.map((q, i) => {
          const r = p[(i + 1) % p.length]
          return unit([(r[1] - q[1]) * h * flip, -(r[0] - q[0]) * w * flip, 0])
        }),
        len = p.map((q, i) => Math.hypot((p[(i + 1) % p.length][0] - q[0]) * w, (p[(i + 1) % p.length][1] - q[1]) * h)),
        all = len.reduce((a, x) => a + x, 0) || 1
      let run = 0
      p.forEach((q, i) => {
        const r = p[(i + 1) % p.length],
          // corners sharper than about 35° stay sharp, the rest are smooth
          near = (k: number): V3 => {
            const o = N[(k + p.length) % p.length]
            return o[0] * N[i][0] + o[1] * N[i][1] > 0.82 ? unit([o[0] + N[i][0], o[1] + N[i][1], 0]) : N[i]
          },
          a = near(i - 1),
          c = near(i + 1),
          u0 = run / all,
          u1 = (run += len[i]) / all
        b.quad(
          [[q[0] * w, q[1] * h, -d / 2], a, u0, 0],
          [[r[0] * w, r[1] * h, -d / 2], c, u1, 0],
          [[r[0] * w, r[1] * h, d / 2], c, u1, 1],
          [[q[0] * w, q[1] * h, d / 2], a, u0, 1],
        )
      })
    }
  })
}
const ARC = (n: number, f: (q: number) => number[]) => Array.from({ length: n + 1 }, (_, i) => f(i / n))

/** The triangles of a solid, its middle at 0, 0, 0. Models from files are read by core/model.ts. */
export function solid(m: MeshDoc): Geo {
  const b = new Build(),
    D = m.dims.map(x => Math.max(1, x)) as V3,
    [w, h, d] = D
  if (m.kind === 'cube') {
    plate(b, 0, [0, 0, -1], [0, 1, 0], [0, 0, -d / 2], w, h)
    plate(b, 1, [1, 0, 0], [0, 1, 0], [w / 2, 0, 0], d, h)
    plate(b, 2, [0, 0, 1], [0, 1, 0], [0, 0, d / 2], w, h)
    plate(b, 3, [-1, 0, 0], [0, 1, 0], [-w / 2, 0, 0], d, h)
    plate(b, 4, [0, -1, 0], [0, 0, -1], [0, -h / 2, 0], w, d)
    plate(b, 5, [0, 1, 0], [0, 0, 1], [0, h / 2, 0], w, d)
  } else if (m.kind === 'ball')
    turned(
      b,
      ARC(32, q => [Math.sin(q * Math.PI), -Math.cos(q * Math.PI) / 2]),
      D,
      0,
      true,
      64,
    )
  else if (m.kind === 'cylinder') {
    turned(
      b,
      [
        [1, -0.5],
        [1, 0.5],
      ],
      D,
      0,
      true,
    )
    disc(b, 1, D, true)
    disc(b, 2, D, false)
  } else if (m.kind === 'cone') {
    turned(
      b,
      ARC(12, q => [q, q - 0.5]),
      D,
      0,
      true,
    )
    disc(b, 1, D, false)
  } else if (m.kind === 'pyramid') {
    const P: V3[] = [
      [-w / 2, h / 2, -d / 2],
      [w / 2, h / 2, -d / 2],
      [w / 2, h / 2, d / 2],
      [-w / 2, h / 2, d / 2],
    ]
    P.forEach((p, i) => {
      const q = P[(i + 1) % 4],
        out: V3 = i % 2 ? [i === 1 ? h : -h, -w / 2, 0] : [0, -d / 2, i ? h : -h],
        n = unit(out)
      b.side(i, (i % 2 ? d : w) / Math.hypot(h, (i % 2 ? w : d) / 2), () => {
        b.at([0, -h / 2, 0], n, 0.5, 0)
        b.at(q, n, 1, 1)
        b.at(p, n, 0, 1)
      })
    })
    plate(b, 4, [0, 1, 0], [0, 0, 1], [0, h / 2, 0], w, d)
  } else if (m.kind === 'ring') {
    // d is how thick the tube is
    const r = Math.min(d, Math.min(w, h) * 0.48) / 2,
      n = 72,
      k = 28
    b.side(0, 6, () => {
      const c = (i: number, j: number): [V3, V3, number, number] => {
        const a = (i / n) * TAU,
          q = (j / k) * TAU,
          x = Math.sin(a),
          y = -Math.cos(a)
        return [
          [x * (w / 2 - r + r * Math.cos(q)), y * (h / 2 - r + r * Math.cos(q)), -r * Math.sin(q)],
          [x * Math.cos(q), y * Math.cos(q), -Math.sin(q)],
          i / n,
          j / k,
        ]
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) b.quad(c(i, j), c(i, j + 1), c(i + 1, j + 1), c(i + 1, j))
    })
  } else if (m.kind === 'draw') pushed(b, m.paths ?? [], D)
  else if (m.kind === 'spin') turned(b, m.paths?.[0] ?? [], D, 0, true)
  return b.done()
}

/** Fits drawn lines into a box from -0.5 to 0.5 and says how wide it was against how tall. */
export function fitPaths(paths: number[][][]): { paths: number[][][]; w: number; h: number } | null {
  const all = paths.flat()
  if (all.length < 3) return null
  const xs = all.map(p => p[0]),
    ys = all.map(p => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  if (w < 1e-6 || h < 1e-6) return null
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  return { paths: paths.map(p => p.map(q => [r((q[0] - x) / w - 0.5), r((q[1] - y) / h - 0.5)])), w, h }
}
/** A shaky finger line as a clean one: fewer corners, and curves between them unless it's meant to have straight sides. */
export function tidyLine(p: number[][], close: boolean, straight: boolean, tol: number): number[][] {
  const keep = (a: number, b: number, out: Set<number>) => {
    let far = 0,
      at = -1
    const [x0, y0] = p[a],
      [x1, y1] = p[b],
      l = Math.hypot(x1 - x0, y1 - y0)
    for (let i = a + 1; i < b; i++) {
      const d = l < 1e-9 ? Math.hypot(p[i][0] - x0, p[i][1] - y0) : Math.abs((x1 - x0) * (y0 - p[i][1]) - (x0 - p[i][0]) * (y1 - y0)) / l
      if (d > far) {
        far = d
        at = i
      }
    }
    if (far > tol) {
      out.add(at)
      keep(a, at, out)
      keep(at, b, out)
    }
  }
  if (p.length < 3) return p
  const s = new Set([0, p.length - 1])
  keep(0, p.length - 1, s)
  let q = [...s].sort((a, b) => a - b).map(i => p[i])
  // the end drawn back to where it started is one corner, not two
  if (close && q.length > 3 && Math.hypot(q[0][0] - q.at(-1)![0], q[0][1] - q.at(-1)![1]) < tol * 6) q = q.slice(0, -1)
  if (straight || q.length < 3) return q
  const n = q.length,
    get = (i: number) => (close ? q[(i + n) % n] : q[Math.max(0, Math.min(n - 1, i))]),
    out: number[][] = []
  for (let i = 0; i < (close ? n : n - 1); i++) {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)]
    for (let k = 0; k < 5; k++) {
      const t = k / 5,
        f = (x: number) =>
          0.5 *
          (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t * t * t)
      out.push([f(0), f(1)])
    }
  }
  if (!close) out.push(q[n - 1])
  return out
}
/** A drawn side of a vase, ready to be spun: how far out it is at each height, closed at both ends if it comes near the middle. */
export function profile(p: number[][]): number[][] | null {
  const q = p[0][1] <= p.at(-1)![1] ? p : [...p].reverse(),
    R = Math.max(...q.map(x => Math.abs(x[0]))),
    ys = q.map(x => x[1]),
    y0 = Math.min(...ys),
    h = Math.max(...ys) - y0
  if (R < 1e-6 || h < 1e-6) return null
  return q.map(x => [Math.round((Math.abs(x[0]) / R) * 1e4) / 1e4, Math.round(((x[1] - y0) / h - 0.5) * 1e4) / 1e4])
}
