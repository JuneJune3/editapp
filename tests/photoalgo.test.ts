import { describe, expect, it } from 'vitest'
import { alignLayers, focusStack, levels, stack, straighten } from '../src/photo/algo/auto'
import { API, call } from '../src/photo/algo/api'
import { run } from '../src/photo/algo/client'
import { contentFill, moveContent, patchFrom } from '../src/photo/algo/fill'
import { heal, healSpot, redEye, spotSource } from '../src/photo/algo/heal'
import { border, distance, feather, grow, outline, shrink, smooth, toKnots } from '../src/photo/algo/morph'
import { colorRange, magnetic, QuickPick, wand } from '../src/photo/algo/pick'
import { decontaminate, refineEdge } from '../src/photo/algo/refine'
import { contentScale } from '../src/photo/algo/seam'

const rand = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
const make = (w: number, h: number, f: (x: number, y: number) => number[]) => {
  const p = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = f(x, y)
      p.set([c[0], c[1], c[2], c[3] ?? 255], (y * w + x) * 4)
    }
  return p
}
const disc = (w: number, h: number, cx: number, cy: number, r: number, k = 255) => {
  const a = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) a[y * w + x] = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy))) * k + 0.5
  return a
}
const area = (a: Uint8Array) => a.reduce((s, v) => s + v / 255, 0)
const rms = (a: ArrayLike<number>, b: ArrayLike<number>, m: Uint8Array) => {
  let e = 0,
    n = 0
  for (let i = 0; i < m.length; i++)
    if (m[i] > 127) {
      for (let c = 0; c < 3; c++) e += (a[i * 4 + c] - b[i * 4 + c]) ** 2
      n += 3
    }
  return Math.sqrt(e / n)
}
const iou = (a: Uint8Array, b: Uint8Array) => {
  let i = 0,
    u = 0
  for (let k = 0; k < a.length; k++) {
    i += Math.min(a[k], b[k])
    u += Math.max(a[k], b[k])
  }
  return i / u
}
/** Smooth random blotches, for textures. */
const cloud = (w: number, h: number, cell: number, seed: number) => {
  const r = rand(seed),
    W = Math.ceil(w / cell) + 2,
    g = Array.from({ length: W * (Math.ceil(h / cell) + 2) }, r)
  return (x: number, y: number) => {
    const u = x / cell,
      v = y / cell,
      i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j,
      q = j * W + i
    return (g[q] * (1 - a) + g[q + 1] * a) * (1 - b) + (g[q + W] * (1 - a) + g[q + W + 1] * a) * b
  }
}

describe('filling holes', () => {
  const W = 320,
    H = 240,
    hole = disc(W, H, 160, 120, 42),
    n = rand(3),
    N = Float32Array.from({ length: W * H }, () => n() * 10 - 5)
  const wipe = (p: Uint8ClampedArray) => {
    const q = p.slice()
    for (let i = 0; i < hole.length; i++) if (hole[i]) q.set([255, 0, 255, 255], i * 4)
    return q
  }
  const pics: [string, number, Uint8ClampedArray][] = [
    [
      'stripes',
      6,
      make(W, H, (x, y) => {
        const v = 128 + 90 * Math.sin((x * 0.8 + y * 0.6) / 6)
        return [v, v * 0.8, 255 - v]
      }),
    ],
    ['a color run', 3, make(W, H, (x, y) => [60 + x / 3, 90 + y / 4, 200 - x / 4 + y / 8])],
    [
      'bricks',
      16,
      make(W, H, (x, y) => {
        const r = Math.floor(y / 20),
          u = (x + (r & 1) * 25) % 50,
          m = y % 20 < 4 || u < 4,
          e = N[y * W + x]
        return m ? [200 + e, 195 + e, 185 + e] : [150 + e, 72 + e, 58 + e]
      }),
    ],
    ['a horizon', 6, make(W, H, (_x, y) => (y < 126 ? [120, 160, 220] : [60, 90, 50]))],
  ]
  for (const [name, max, p] of pics)
    it(`carries on ${name}`, () => {
      const q = wipe(p),
        before = q.slice(),
        f = contentFill(q, W, H, hole)
      expect(rms(f, p, hole)).toBeLessThan(max)
      expect(q).toEqual(before)
      for (let i = 0; i < 40; i++) expect(f[i]).toBe(q[i])
    })
  it('only copies from where it may', () => {
    const p = make(W, H, x => (x < 160 ? [200, 40, 40] : [40, 40, 200])),
      allow = new Uint8Array(W * H)
    for (let i = 0; i < allow.length; i++) allow[i] = i % W < 100 ? 255 : 0
    const m = disc(W, H, 200, 120, 25),
      f = contentFill(p, W, H, m, { allow, adapt: 0 })
    const o = (120 * W + 200) * 4
    expect(f[o]).toBeGreaterThan(150)
    expect(f[o + 2]).toBeLessThan(90)
  })
  it('moves a thing, and closes the gap it left', () => {
    const p = make(W, H, (x, y) => (Math.hypot(x - 90, y - 120) < 20 ? [230, 60, 30] : [90 + x / 8, 150, 200 - y / 8])),
      f = moveContent(p, W, H, disc(W, H, 90, 120, 30), 130, 10),
      at = (x: number, y: number) => [...f.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)]
    expect(at(220, 130)[0]).toBeGreaterThan(200)
    expect(Math.abs(at(90, 120)[1] - 150)).toBeLessThan(12)
    expect(Math.abs(at(220, 105)[1] - 150)).toBeLessThan(12)
  })
  it('patches from an offset, both ways', () => {
    const p = make(W, H, (x, y) => (Math.hypot(x - 90, y - 120) < 12 ? [20, 20, 20] : [120 + N[y * W + x], 140, 90])),
      a = patchFrom(p, W, H, disc(W, H, 90, 120, 20), 80, 0),
      b = patchFrom(p, W, H, disc(W, H, 90, 120, 20), 80, 0, 'destination')
    expect(a[(120 * W + 90) * 4 + 1]).toBeGreaterThan(130)
    expect(b[(120 * W + 170) * 4 + 1]).toBeLessThan(60)
  })
})
describe('healing', () => {
  const W = 200,
    H = 160,
    n = rand(9),
    clean = make(W, H, (x, y) => {
      const e = n() * 16 - 8
      return [90 + x * 0.5 + e, 110 + y * 0.4 + e, 130 + e]
    }),
    spot = disc(W, H, 100, 80, 9),
    dirty = clean.slice()
  for (let i = 0; i < spot.length; i++) for (let c = 0; c < 3; c++) dirty[i * 4 + c] *= 1 - (spot[i] / 255) * 0.7
  const mask = disc(W, H, 100, 80, 14)
  it('takes out a spot without a trace', () => {
    const f = healSpot(dirty, W, H, mask)
    let mean = 0,
      was = 0,
      dev = 0,
      dev0 = 0,
      k = 0
    for (let y = 72; y < 88; y++)
      for (let x = 92; x < 108; x++) {
        const o = (y * W + x) * 4,
          t = 90 + x * 0.5
        mean += f[o] - t
        was += clean[o] - t
        dev += (f[o] - t) ** 2
        dev0 += (clean[o] - t) ** 2
        k++
      }
    expect(Math.abs(mean / k)).toBeLessThan(4)
    expect(Math.sqrt(dev / k) / Math.sqrt(dev0 / k)).toBeGreaterThan(0.7)
    expect(Math.sqrt(dev / k) / Math.sqrt(dev0 / k)).toBeLessThan(1.5)
    // across the rim it changes no more than anywhere else
    let rim = 0,
      r = 0,
      any = 0,
      a = 0
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x,
          d = Math.abs(f[i * 4] - f[i * 4 + 4])
        if (!mask[i] !== !mask[i + 1]) {
          rim += d
          r++
        } else {
          any += d
          a++
        }
      }
    expect(rim / r).toBeLessThan((any / a) * 1.5)
  })
  it('finds a clean source next to a line', () => {
    const p = make(W, H, x => (Math.abs(x - 60) < 3 ? [0, 0, 0] : [180, 170, 160])),
      m = disc(W, H, 85, 80, 8),
      [dx, dy] = spotSource(p, W, H, m)
    for (let i = 0; i < m.length; i++) if (m[i]) expect(p[((Math.floor(i / W) + dy) * W + (i % W) + dx) * 4]).toBe(180)
  })
  it('keeps the texture of the source and the light of the target', () => {
    const src = make(W, H, (x, y) => {
        const v = (x + y) % 8 < 4 ? 20 : 60
        return [v, v, v]
      }),
      dst = make(W, H, () => [180, 180, 180]),
      f = heal(dst, src, mask, W, H, { diffuse: 7 })
    let lo = 255,
      hi = 0,
      m = 0,
      k = 0
    for (let y = 75; y < 85; y++)
      for (let x = 95; x < 105; x++) {
        const v = f[(y * W + x) * 4]
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
        m += v
        k++
      }
    expect(hi - lo).toBeGreaterThan(25)
    expect(Math.abs(m / k - 180)).toBeLessThan(14)
  })
  it('takes the red out of an eye and leaves the skin', () => {
    const p = make(120, 120, (x, y) => {
        const d = Math.hypot(x - 60, y - 60)
        return Math.hypot(x - 57, y - 56) < 2 ? [250, 240, 240] : d < 9 ? [200, 40, 50] : d < 20 ? [90, 110, 130] : [215, 165, 140]
      }),
      f = redEye(p, 120, 120, 64, 63),
      o = (62 * 120 + 62) * 4
    expect(f[o]).toBeLessThan(60)
    expect(Math.abs(f[o] - f[o + 1])).toBeLessThan(15)
    expect(f[(56 * 120 + 57) * 4]).toBeGreaterThan(220)
    expect([...f.subarray(0, 4)]).toEqual([...p.subarray(0, 4)])
    expect(f[(60 * 120 + 75) * 4]).toBe(90)
  })
})
describe('picking', () => {
  const W = 200,
    H = 100,
    p = make(W, H, x => {
      const v = x < 60 ? 100 : x < 120 ? 120 : x < 140 ? 220 : 105
      return [v, v, v]
    })
  it('wand: tolerance and touching', () => {
    const o = { contiguous: true, antialias: false },
      n = (a: Uint8Array) => area(a) / H
    expect(n(wand(p, W, H, 10, 10, { ...o, tolerance: 10 }))).toBe(60)
    expect(n(wand(p, W, H, 10, 10, { ...o, tolerance: 25 }))).toBe(120)
    expect(n(wand(p, W, H, 10, 10, { ...o, tolerance: 10, contiguous: false }))).toBe(120)
    expect(n(wand(p, W, H, 130, 10, { ...o, tolerance: 0 }))).toBe(20)
  })
  it('color range: colors, take-aways, groups', () => {
    const q = make(90, 30, x => (x < 30 ? [220, 30, 30] : x < 60 ? [30, 200, 40] : [40, 50, 210])),
      s = (o: any) => {
        const a = colorRange(q, 90, 30, { fuzziness: 60, ...o })
        return [a[5], a[45], a[80]].map(v => (v > 200 ? 1 : v < 20 ? 0 : 0.5))
      }
    expect(s({ colors: [[220, 30, 30]] })).toEqual([1, 0, 0])
    expect(
      s({
        colors: [
          [220, 30, 30],
          [30, 200, 40],
        ],
        minus: [[220, 30, 30]],
      }),
    ).toEqual([0, 1, 0])
    expect(s({ preset: 'blues' })).toEqual([0, 0, 1])
    expect(s({ preset: 'greens', invert: true })).toEqual([1, 0, 1])
    expect(colorRange(q, 90, 30, { fuzziness: 60, colors: [[220, 30, 30]], localized: [{ x: 5, y: 15, range: 10 }] })[15 * 90 + 25]).toBe(0)
  })
  const w = 480,
    h = 360,
    c1 = cloud(w, h, 7, 4),
    c2 = cloud(w, h, 11, 8),
    n = rand(5),
    shape = (x: number, y: number) => {
      const a = Math.atan2(y - 180, x - 240)
      return 95 + 18 * Math.sin(a * 3) + 10 * Math.cos(a * 5) - Math.hypot(x - 240, y - 180)
    },
    truth = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) truth[y * w + x] = Math.max(0, Math.min(1, shape(x + 0.5, y + 0.5) + 0.5)) * 255
  const scene = make(w, h, (x, y) => {
    const a = truth[y * w + x] / 255,
      t = c1(x, y) * 80 + n() * 14,
      u = c2(x, y) * 70 + n() * 14
    return [a * (150 + t) + (1 - a) * (60 + u), a * (90 + t * 0.6) + (1 - a) * (90 + u), a * (50 + t * 0.4) + (1 - a) * (80 + u * 0.8)]
  })
  it('quick selection: one stroke gets the whole thing', () => {
    const q = new QuickPick(scene, w, h).add(
      [
        [190, 170],
        [290, 190],
      ],
      14,
    )
    expect(iou(q.mask(), truth)).toBeGreaterThan(0.93)
    q.subtract([[240, 180]], 10)
    expect(q.mask()[180 * w + 240]).toBe(0)
    expect(area(q.mask())).toBeLessThan(area(truth) - 200)
  })
  it('quick selection by number: gives what the stroke added or took', async () => {
    const id = await call('quickStart', [scene, w, h, null]),
      a: Uint8Array = await call('quickAdd', [
        id,
        [
          [190, 170],
          [290, 190],
        ],
        14,
      ])
    expect(iou(a, truth)).toBeGreaterThan(0.93)
    await call('quickEnd', [id])
    await expect(call('quickAdd', [id, [[1, 1]], 4])).rejects.toThrow(/ended/)
    const j = await call('quickStart', [scene, w, h, new Uint8Array(w * h).fill(255)]),
      s: Uint8Array = await call('quickSub', [
        j,
        [
          [190, 170],
          [290, 190],
        ],
        14,
      ])
    expect(iou(s, truth)).toBeGreaterThan(0.9)
  })
  it('the magnetic lasso follows the edge', () => {
    const m = magnetic(scene, w, h),
      edge = (a: number): [number, number] => {
        let r = 0
        while (shape(240 + Math.cos(a) * r, 180 + Math.sin(a) * r) > 0) r += 0.25
        return [240 + Math.cos(a) * r, 180 + Math.sin(a) * r]
      },
      line = m.path(...edge(0.2), ...edge(1.5))
    expect(line.length).toBeGreaterThan(60)
    expect(Math.max(...line.map(([x, y]) => Math.abs(shape(x, y))))).toBeLessThan(7)
    expect(line.reduce((s, [x, y]) => s + Math.abs(shape(x, y)), 0) / line.length).toBeLessThan(2)
  })
})
describe('hair', () => {
  const W = 260,
    H = 240,
    r = rand(5),
    al = new Float32Array(W * H),
    bg = cloud(W, H, 40, 2),
    cx = 130,
    cy = 130,
    R0 = 60
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) al[y * W + x] = Math.max(0, Math.min(1, R0 + 0.5 - Math.hypot(x - cx, y - cy)))
  for (let k = 0; k < 300; k++) {
    const a = r() * Math.PI * 2,
      L = 8 + r() * 18
    let t = a + (r() - 0.5) * 0.8,
      x = cx + Math.cos(a) * (R0 - 3),
      y = cy + Math.sin(a) * (R0 - 3)
    const b = (r() - 0.5) * 0.06
    for (let q = 0; q < L * 4; q++) {
      x += Math.cos(t) * 0.25
      y += Math.sin(t) * 0.25
      t += b * 0.25
      const d = 0.55 * (1 - q / (L * 4)) + 0.15
      for (let v = -1; v <= 2; v++)
        for (let u = -1; u <= 2; u++) {
          const X = Math.floor(x) + u,
            Y = Math.floor(y) + v,
            c = Math.max(0, Math.min(1, d + 0.5 - Math.hypot(X + 0.5 - x, Y + 0.5 - y))),
            i = Y * W + X
          if (c > al[i]) al[i] = c
        }
    }
  }
  const fur = [80, 50, 35],
    p = make(W, H, (x, y) => {
      const a = al[y * W + x],
        b = bg(x, y) * 60,
        e = r() * 20 - 10
      return [a * (fur[0] + e) + (1 - a) * (150 + b), a * (fur[1] + e) + (1 - a) * (170 + b), a * (fur[2] + e) + (1 - a) * (190 + b * 0.5)]
    }),
    sel = disc(W, H, cx, cy, R0 + 5),
    miss = (m: Uint8Array) => m.reduce((s, v, i) => s + Math.abs(v / 255 - al[i]), 0)
  it('finds the strands, and gives them their own color', () => {
    const m = refineEdge(p, W, H, sel, { radius: 24 })
    expect(miss(m)).toBeLessThan(miss(sel) * 0.35)
    const d = decontaminate(p, W, H, m, 1)
    let e = 0,
      e0 = 0
    for (let i = 0; i < al.length; i++)
      if (al[i] > 0.2 && al[i] < 0.85)
        for (let c = 0; c < 3; c++) {
          e += Math.abs(d[i * 4 + c] - fur[c])
          e0 += Math.abs(p[i * 4 + c] - fur[c])
        }
    expect(e).toBeLessThan(e0 * 0.45)
  })
  it('moves, softens and hardens the border', () => {
    const o = { radius: 0 },
      a = area(sel)
    expect(area(refineEdge(p, W, H, sel, { ...o, shift: 100 }))).toBeGreaterThan(a)
    expect(area(refineEdge(p, W, H, sel, { ...o, shift: -100 }))).toBeLessThan(a)
    const soft = (m: Uint8Array) => m.reduce((s, v) => s + (v > 5 && v < 250 ? 1 : 0), 0)
    expect(soft(refineEdge(p, W, H, sel, { ...o, feather: 4 }))).toBeGreaterThan(soft(sel) * 3)
    expect(soft(refineEdge(p, W, H, sel, { ...o, feather: 4, contrast: 90 }))).toBeLessThan(soft(sel) * 2)
  })
})
describe('selections', () => {
  const W = 400,
    H = 400,
    a = disc(W, H, 200.3, 199.6, 80),
    rad = (m: Uint8Array) => Math.sqrt(area(m) / Math.PI)
  it('grow and shrink are round and exact', () => {
    for (const r of [1, 3.5, 20]) {
      expect(Math.abs(rad(grow(a, W, H, r)) - 80 - r)).toBeLessThan(0.1)
      expect(Math.abs(rad(shrink(a, W, H, r)) - 80 + r)).toBeLessThan(0.1)
    }
    expect(area(shrink(new Uint8Array(100 * 100).fill(255), 100, 100, 10, true))).toBeCloseTo(6400, -1)
    expect(area(shrink(new Uint8Array(100 * 100).fill(255), 100, 100, 10))).toBe(1e4)
  })
  it('keeps soft selections soft', () => {
    const f = feather(a, W, H, 8),
      g = grow(f, W, H, 10)
    expect(Math.abs(rad(f) - 80)).toBeLessThan(0.5)
    expect(Math.abs(rad(g) - 90)).toBeLessThan(0.8)
    expect(g.filter(v => v > 5 && v < 250).length).toBeGreaterThan(4000)
  })
  it('borders, rounds and measures', () => {
    expect(area(border(a, W, H, 6)) / (2 * Math.PI * 80)).toBeCloseTo(6, 0)
    const q = a.slice()
    q[200 * W + 200] = 0
    q[10 * W + 10] = 255
    const s = smooth(q, W, H, 6)
    expect(s[200 * W + 200]).toBe(255)
    expect(s[10 * W + 10]).toBe(0)
    expect(distance(a, W, H)[200 * W + 300]).toBe(21)
  })
  it('turns a circle into a few smooth points', () => {
    const l = outline(a, W, H)
    expect(l).toHaveLength(1)
    const k = toKnots(l[0], 1)
    expect(k.length).toBeLessThanOrEqual(12)
    let worst = 0
    k.forEach((A, i) => {
      const B = k[(i + 1) % k.length]
      for (let t = 0; t <= 1; t += 0.02) {
        const m = 1 - t,
          f = (p: number, q: number, r: number, s: number) => m ** 3 * p + 3 * t * m * m * q + 3 * t * t * m * r + t ** 3 * s
        worst = Math.max(worst, Math.abs(Math.hypot(f(A.x, A.ox, B.ix, B.x) - 200.3, f(A.y, A.oy, B.iy, B.y) - 199.6) - 80))
      }
    })
    expect(worst).toBeLessThan(1)
  })
  it('keeps corners, and finds holes', () => {
    const r = new Uint8Array(W * H)
    for (let y = 50; y < 200; y++) for (let x = 60; x < 300; x++) r[y * W + x] = x > 100 && x < 200 && y > 80 && y < 120 ? 0 : 255
    const l = outline(r, W, H)
    expect(l).toHaveLength(2)
    const k = toKnots(l[0], 1)
    expect(k).toHaveLength(4)
    for (const q of k) {
      expect(q.smooth).toBeFalsy()
      expect([60, 300]).toContain(Math.round(q.x))
      expect([50, 200]).toContain(Math.round(q.y))
    }
  })
})
describe('whole pictures', () => {
  it('content-aware scaling keeps what is protected', () => {
    const W = 300,
      H = 200,
      n = rand(6),
      p = make(W, H, (x, y) => (Math.hypot(x - 150, y - 100) < 40 ? [220, 40, 40] : [100 + n() * 20, 140 + n() * 20, 180])),
      protect = disc(W, H, 150, 100, 44),
      red = (q: Uint8ClampedArray, w: number, h: number) => {
        let x0 = 1e9,
          x1 = 0,
          y0 = 1e9,
          y1 = 0
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++)
            if (q[(y * w + x) * 4] > 180) {
              x0 = Math.min(x0, x)
              x1 = Math.max(x1, x)
              y0 = Math.min(y0, y)
              y1 = Math.max(y1, y)
            }
        return [x1 - x0, y1 - y0]
      }
    const was = red(p, W, H)
    for (const [w, h] of [
      [200, 200],
      [400, 200],
      [300, 130],
      [220, 150],
    ]) {
      const q = contentScale(p, W, H, w, h, { protect })
      expect(q.length).toBe(w * h * 4)
      const s = red(q, w, h)
      expect(Math.abs(s[0] - was[0]), `${w}x${h}`).toBeLessThanOrEqual(2)
      expect(Math.abs(s[1] - was[1]), `${w}x${h}`).toBeLessThanOrEqual(2)
    }
  })
  it('straightens a tilted horizon, and leaves noise alone', () => {
    const n = rand(2)
    for (const t of [-7, -2.3, 0, 1.4, 5]) {
      const s = Math.tan(t / 57.2958),
        p = make(400, 300, (x, y) => {
          const v = Math.max(0, Math.min(1, y - 150 - (x - 200) * s + 0.5)),
            e = n() * 12
          return [150 - v * 80 + e, 180 - v * 90 + e, 220 - v * 160 + e]
        })
      expect(Math.abs(straighten(p, 400, 300) - t)).toBeLessThan(0.5)
    }
    expect(
      straighten(
        make(300, 200, () => {
          const v = n() * 255
          return [v, v, v]
        }),
        300,
        200,
      ),
    ).toBe(0)
  })
  it('lines up two pictures', () => {
    const W = 300,
      H = 240,
      c = cloud(900, 900, 14, 3),
      f = (x: number, y: number) => {
        const v = c(x + 300, y + 300) * 220
        return [v, v * 0.9, 255 - v]
      },
      a = make(W, H, f),
      t = 3 / 57.2958,
      b = make(W, H, (x, y) => {
        const u = x - 150,
          v = y - 120
        return f(150 + (Math.cos(t) * u - Math.sin(t) * v) * 1.03 + 14, 120 + (Math.sin(t) * u + Math.cos(t) * v) * 1.03 - 9)
      }),
      r = alignLayers(a, b, W, H)
    expect(Math.abs(r.dx - 14)).toBeLessThan(0.6)
    expect(Math.abs(r.dy + 9)).toBeLessThan(0.6)
    expect(Math.abs(r.angle - 3)).toBeLessThan(0.2)
    expect(Math.abs(r.scale - 1.03)).toBeLessThan(0.01)
  })
  it('stacks', () => {
    const px = (v: number) => make(4, 4, () => [v, v, v]),
      l = [10, 200, 30].map(px),
      at = (m: any) => stack(l, 4, 4, m)[0]
    expect([at('mean'), at('median'), at('max'), at('min')]).toEqual([80, 30, 200, 10])
  })
  it('takes the sharp part of each picture', () => {
    const W = 200,
      H = 120,
      n = rand(8),
      N = Float32Array.from({ length: W * H }, () => n() * 120),
      a = make(W, H, (x, y) => {
        const v = x < 100 ? 60 + N[y * W + x] : 120
        return [v, v, v]
      }),
      b = make(W, H, (x, y) => {
        const v = x >= 100 ? 60 + N[y * W + x] : 120
        return [v, v, v]
      }),
      m = focusStack([a, b], W, H)
    expect(m[0][60 * W + 40]).toBe(255)
    expect(m[1][60 * W + 160]).toBe(255)
    expect(m[0].every((v, i) => v + m[1][i] === 255)).toBe(true)
  })
  it('auto levels: ends and neutral grays', () => {
    const p = make(200, 100, x => {
        const v = 40 + x * 0.7
        return [v, v * 0.9, v * 0.75]
      }),
      l = levels(p, { clip: 0.001, perChannel: true })
    expect(l.black[0]).toBeCloseTo(40, -1)
    expect(l.white[0]).toBeCloseTo(179, -1)
    expect(l.white[2]).toBeCloseTo(134, -1)
    const o = levels(p, { clip: 0.001 })
    expect(new Set(o.black).size).toBe(1)
    expect(o.white[0]).toBe(l.white[0])
  })
})
describe('running by name', () => {
  it('works without a worker, passes errors on and changes nothing it was given', async () => {
    const W = 80,
      H = 60,
      p = make(W, H, (x, y) => [x * 3, y * 4, 90]),
      m = disc(W, H, 40, 30, 8),
      keep = [p.slice(), m.slice()]
    const calls: [string, ...any[]][] = [
      ['grow', m, W, H, 3],
      ['shrink', m, W, H, 3],
      ['feather', m, W, H, 3],
      ['border', m, W, H, 3],
      ['smooth', m, W, H, 3],
      ['contentFill', p, W, H, m, {}],
      ['patchFrom', p, W, H, m, 20, 0, 'source'],
      ['patchFrom', p, W, H, m, 20, 0, 'content'],
      ['moveContent', p, W, H, m, 20, 0, {}],
      ['healSpot', p, W, H, m, 1],
      ['heal', p, p, m, W, H, {}],
      ['redEye', p, W, H, 40, 30, undefined, {}],
      ['refineEdge', p, W, H, m, { radius: 4, smart: true, smooth: 10, feather: 1, contrast: 10, shift: 10 }],
      ['decontaminate', p, W, H, m, 1],
      ['contentScale', p, W, H, 60, 50, { protect: m }],
      ['wand', p, W, H, 40, 30, { tolerance: 20, contiguous: true, antialias: true }],
      ['colorRange', p, W, H, { colors: [[100, 100, 90]], fuzziness: 40 }],
      ['stack', [p, p], W, H, 'median'],
      ['levels', p, {}],
      ['straighten', p, W, H],
      ['alignLayers', p, p, W, H],
      ['focusStack', [p, p], W, H],
      ['outline', m, W, H],
    ]
    for (const [n, ...a] of calls) {
      const r = await run<any>(n, ...a)
      expect(r, n).toBeDefined()
      if (['contentFill', 'patchFrom', 'moveContent', 'healSpot', 'heal', 'redEye', 'decontaminate', 'contentScale', 'stack'].includes(n))
        expect(r, n).toBeInstanceOf(Uint8ClampedArray)
      expect([p, m], n).toEqual(keep)
    }
    await expect(run('nothing')).rejects.toThrow(/nothing/)
    const id = await run<number>('magneticStart', p, W, H)
    expect((await run<any[]>('magneticPath', id, 5, 5, 60, 40)).length).toBeGreaterThan(20)
    await run('magneticEnd', id)
  })
  it('has every name the tools ask for', () => {
    for (const n of ['toKnots', 'quickStart', 'quickAdd', 'quickSub', 'quickEnd', 'magneticStart', 'magneticPath', 'magneticEnd'])
      expect(API).toHaveProperty(n)
  })
  it('copes with empty and full selections', async () => {
    const W = 40,
      H = 30,
      p = make(W, H, x => [x * 6, 90, 90])
    for (const m of [new Uint8Array(W * H), new Uint8Array(W * H).fill(255)])
      for (const [n, ...a] of [
        ['grow', m, W, H, 4],
        ['shrink', m, W, H, 4],
        ['feather', m, W, H, 4],
        ['smooth', m, W, H, 4],
        ['border', m, W, H, 4],
        ['contentFill', p, W, H, m, {}],
        ['patchFrom', p, W, H, m, 3, 3, 'source'],
        ['moveContent', p, W, H, m, 3, 3],
        ['healSpot', p, W, H, m, 1],
        ['refineEdge', p, W, H, m, { radius: 5, smart: true }],
        ['decontaminate', p, W, H, m, 1],
        ['outline', m, W, H],
      ] as [string, ...any[]][])
        expect(await run(n, ...a), n).toBeDefined()
  })
})
