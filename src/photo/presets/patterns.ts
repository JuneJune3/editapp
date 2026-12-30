/** Tiles that repeat without seams, drawn from code. u and v run 0 to 1 across the tile. */
import { TAU, cells, clamp, fbm, hash, lerp, rng, smooth } from './noise'

type C = number[]
type Px = (u: number, v: number, x: number, y: number) => C
const hex = (s: string): C => [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16))
const mix = (a: C, b: C, t: number) => {
  const k = clamp(t)
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
}
/** colors spread evenly along 0 to 1 */
const ramp = (list: string) => {
  const c = list.split(' ').map(hex)
  return (t: number) => {
    const k = clamp(t) * (c.length - 1),
      i = Math.min(c.length - 2, k | 0)
    return mix(c[i], c[i + 1], k - i)
  }
}
const gray = (v: number) => [v, v, v]
const lit = (c: C, d: number) => [c[0] + d, c[1] + d, c[2] + d]
/** noise that repeats with the tile: f by g lumps across it */
const n = (u: number, v: number, f: number, g = f, s = 0, oct = 4) => fbm(u * f, v * g, s, oct, f, g)
const frac = (v: number) => v - Math.floor(v)
const tri = (v: number) => Math.abs(frac(v) - 0.5) * 2
/** how much light a bumpy surface gets from the top left */
const relief = (h: (u: number, v: number) => number, u: number, v: number, d = 1 / 256) => h(u - d, v - d) - h(u + d, v + d)

export const PATTERNS: { id: string; name: string; group: string; w: number; h: number; make: () => Uint8ClampedArray }[] = []
function add(group: string, name: string, w: number, h: number, f: () => Px) {
  PATTERNS.push({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    group,
    w,
    h,
    make: () => {
      const out = new Uint8ClampedArray(w * h * 4),
        px = f()
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const c = px(x / w, y / h, x, y),
            k = (y * w + x) * 4
          out[k] = c[0]
          out[k + 1] = c[1]
          out[k + 2] = c[2]
          out[k + 3] = 255
        }
      return out
    },
  })
}

// paper
const paper =
  (tone: string, f: number, amp: number, speck = 0, fibre = 0): Px =>
  (u, v, x, y) => {
    const h = (a: number, b: number) => n(a, b, f, f, 3, 3)
    let c = lit(hex(tone), relief(h, u, v) * amp + (hash(x, y, 4) - 0.5) * 8 + (n(u, v, 5, 5, 8) - 0.5) * 8)
    if (fibre)
      c = lit(
        c,
        smooth(0.66, 0.8, n(u + n(u, v, 9, 9, 2) * 0.12, v, 40, 9, 11, 2)) * -fibre +
          smooth(0.66, 0.8, n(u, v + n(u, v, 9, 9, 5) * 0.12, 9, 40, 12, 2)) * fibre * 0.7,
      )
    if (speck) {
      const s = cells(u * 36, v * 36, 6, 36, 36)
      if (s.id < 0.16 && s.f1 < 0.06 + s.id) c = mix(c, hex(s.id < 0.05 ? '8a5a48' : s.id < 0.1 ? '4a5a6a' : '6a6048'), speck)
    }
    return c
  }
add('Paper', 'Fine Paper', 256, 256, () => paper('f2efe8', 90, 34))
add('Paper', 'Rough Paper', 256, 256, () => paper('ece8df', 30, 130))
add('Paper', 'Recycled Paper', 256, 256, () => paper('d9d0bc', 60, 45, 0.7, 16))
add('Paper', 'Watercolor Paper', 256, 256, () => (u, v, x, y) => {
  const h = (a: number, b: number) => {
    const c = cells(a * 34, b * 34, 9, 34, 34)
    return smooth(0, 0.8, c.f1) * 0.7 + n(a, b, 20, 20, 2, 3) * 0.6
  }
  return lit(hex('eeebe2'), relief(h, u, v) * 55 + (hash(x, y, 1) - 0.5) * 7)
})

// cloth
function weave(tone: string, cols: number, rows: number, amp: number, slub: number, fuzz = 14): Px {
  return (u, v, x, y) => {
    const U = u * cols + (n(u, v, 6, 6, 1) - 0.5) * 0.5,
      V = v * rows + (n(u, v, 6, 6, 2) - 0.5) * 0.5,
      i = Math.floor(U),
      j = Math.floor(V),
      over = (i + j) & 1
    const a = frac(U),
      b = frac(V),
      thread = over ? Math.sin(a * Math.PI) : Math.sin(b * Math.PI),
      bow = over ? Math.sin(b * Math.PI) : Math.sin(a * Math.PI)
    const yarn = over ? n(u, v, cols, 4, 3, 2) : n(u, v, 4, rows, 4, 2)
    return lit(hex(tone), (thread * 0.75 + bow * 0.25 - 0.65) * amp + (yarn - 0.5) * slub + (hash(x, y, 2) - 0.5) * fuzz)
  }
}
add('Fabric', 'Canvas', 256, 256, () => weave('d8d2c2', 48, 48, 60, 40))
add('Fabric', 'Linen', 256, 256, () => weave('c9bda6', 64, 64, 36, 100, 18))
add('Fabric', 'Burlap', 256, 256, () => weave('a5835a', 24, 24, 110, 85, 34))
add('Fabric', 'Denim', 256, 256, () => (u, v, x, y) => {
  const d = frac((u * 64 + v * 64) / 4 + n(u, v, 24, 24, 4) * 0.25),
    rib = Math.sin(d * Math.PI)
  const slub = n(u, v, 64, 8, 2, 3) - 0.5,
    pick = ((x >> 2) + (y >> 1)) & 1
  return lit(
    mix(hex('22395c'), hex('8ea3c2'), smooth(0.45, 1, rib) * (0.35 + pick * 0.5) + slub * 0.7),
    (hash(x, y, 3) - 0.5) * 34 + (n(u, v, 3, 3, 9) - 0.5) * 24,
  )
})
add('Fabric', 'Knit', 256, 256, () => (u, v, x, y) => {
  const cols = 12,
    rows = 16,
    U = u * cols,
    i = Math.floor(U),
    a = frac(U)
  let best = 0,
    side = 0
  for (let k = -1; k <= 1; k++)
    for (const s of [0, 1]) {
      const dy = frac(v * rows) - k - 0.5,
        dx = a - (s ? 0.72 : 0.28),
        t = s ? -0.5 : 0.5
      const p = (dx * Math.cos(t) - dy * 0.72 * Math.sin(t)) / 0.23,
        q = (dx * Math.sin(t) + dy * 0.72 * Math.cos(t)) / 0.6,
        h = 1 - p * p - q * q
      if (h > best) {
        best = h
        side = p
      }
    }
  const ply = Math.sin((v * rows * 3 + side * 1.2 + i * 0.3) * TAU) * 0.5 + 0.5
  return lit(mix(hex('5c1420'), hex('c8404c'), Math.sqrt(best)), (ply - 0.5) * 26 * best + (hash(x, y, 7) - 0.5) * 24)
})
add('Fabric', 'Leather', 256, 256, () => {
  const h = (u: number, v: number) => {
    const a = u + (n(u, v, 8, 8, 1) - 0.5) * 0.06,
      b = v + (n(u, v, 8, 8, 2) - 0.5) * 0.06,
      c = cells(a * 18, b * 18, 5, 18, 18)
    return Math.sqrt(smooth(0, 0.5, c.f2 - c.f1)) + n(u, v, 60, 60, 3, 2) * 0.35
  }
  return (u, v, x, y) =>
    lit(mix(hex('3a1c0e'), hex('8a4a26'), h(u, v) * 0.55 + n(u, v, 4, 4, 6) * 0.5 - 0.1), relief(h, u, v) * 46 + (hash(x, y, 1) - 0.5) * 8)
})

// stone and building
add('Stone', 'Stone', 256, 256, () => {
  const h = (u: number, v: number) => n(u, v, 6, 6, 1, 6) + n(u, v, 24, 24, 2, 3) * 0.3
  return (u, v, x, y) =>
    lit(mix(hex('6d6a64'), hex('a8a49a'), n(u, v, 3, 3, 9, 5)), relief(h, u, v, 1 / 200) * 260 + (hash(x, y, 2) - 0.5) * 26)
})
add('Stone', 'Marble', 384, 384, () => (u, v) => {
  const warp = n(u, v, 3, 3, 4, 6),
    w2 = n(u, v, 5, 5, 8, 6)
  const vein = Math.pow(1 - Math.abs(Math.sin((u * 2 + v + warp * 2.4) * Math.PI)), 9),
    thin = Math.pow(1 - Math.abs(Math.sin((u * 3 - v * 2 + w2 * 3) * Math.PI)), 26)
  return mix(
    mix(hex('eceae6'), hex('c6c5c6'), smooth(0.35, 0.75, n(u, v, 4, 4, 2, 5))),
    hex('575b66'),
    vein * smooth(0.25, 0.6, w2) * 0.85 + thin * 0.45,
  )
})
add('Stone', 'Concrete', 256, 256, () => (u, v, x, y) => {
  const c = cells(u * 40, v * 40, 3, 40, 40),
    pit = c.id < 0.12 ? smooth(0.2, 0.05, c.f1) : 0
  return lit(hex('9d9b95'), (n(u, v, 4, 4, 1, 6) - 0.5) * 55 + (n(u, v, 48, 48, 2, 2) - 0.5) * 26 + (hash(x, y, 4) - 0.5) * 22 - pit * 55)
})
add('Stone', 'Brick', 256, 256, () => (u, v, x, y) => {
  const rows = 8,
    V = v * rows,
    j = Math.floor(V),
    U = u * 4 + (j & 1) * 0.5,
    i = Math.floor(U) % 4
  const wob = (n(u, v, 32, 32, 1) - 0.5) * 5,
    edge = Math.min(Math.min(frac(U), 1 - frac(U)) * 64, Math.min(frac(V), 1 - frac(V)) * 32) + wob
  const mortar = lit(hex('b9b2a6'), (n(u, v, 64, 64, 2, 2) - 0.5) * 50 + (hash(x, y, 3) - 0.5) * 30)
  const face = lit(
    mix(hex('8c3624'), hex('b96545'), hash(i, j, 4)),
    (n(u, v, 16, 16, 5, 5) - 0.5) * 70 + (hash(x, y, 6) - 0.5) * 26 + (frac(V) < 0.2 ? 14 : frac(V) > 0.8 ? -18 : 0),
  )
  return mix(mortar, face, smooth(1.6, 3, edge))
})
add('Stone', 'Tiles', 256, 256, () => (u, v) => {
  const U = u * 4,
    V = v * 4,
    a = frac(U),
    b = frac(V),
    edge = Math.min(a, 1 - a, b, 1 - b) * 64,
    id = hash(U | 0, V | 0, 2)
  const face = lit(
    mix(hex('cfe0e0'), hex('a9c6ca'), id),
    (n(u, v, 8, 8, 1, 5) - 0.5) * 30 + (1 - a - b) * 16 + smooth(6, 2, edge) * (a + b < 1 ? 30 : -34),
  )
  return mix(hex('6c7072'), face, smooth(1, 2.4, edge))
})

// wood and metal
add('Wood and metal', 'Wood', 384, 384, () => (u, v, x, y) => {
  const P = 4,
    j = Math.floor(v * P),
    o = hash(j, 0, 3),
    U = u + o,
    V = v + (n(U, v, 2, 8, 1 + j, 3) - 0.5) * 0.09
  const knot = Math.hypot((frac(U) - 0.5) * 2.4, ((frac(v * P) - 0.5 - (o - 0.5) * 0.4) / P) * 7),
    k = j & 1 ? Math.exp(-knot * knot * 14) : 0
  const ring = frac(V * 44 + n(U, v, 3, 12, 9, 3) * 3 + k * 5),
    grain = smooth(0, 0.7, ring) * smooth(1, 0.85, ring)
  const c = lit(
    ramp('6b3c1c 9a6030 c08a4e')(n(U, v, 2, 16, 4 + j, 3) * 0.9 + o * 0.2 - 0.05 - grain * 0.38 - k * 0.5),
    (n(U, v, 6, 192, 7, 2) - 0.5) * 34 + (hash(x, y, 5) - 0.5) * 10,
  )
  return lit(c, frac(v * P) < 0.016 ? -55 : frac(v * P) > 0.982 ? 18 : 0)
})
add(
  'Wood and metal',
  'Brushed Metal',
  256,
  256,
  () => (u, v, x, y) =>
    gray(
      166 +
        (n(u, v, 2, 128, 1, 2) - 0.5) * 70 +
        (n(u, v, 8, 256, 2, 1) - 0.5) * 60 +
        (n(u, v, 3, 3, 3) - 0.5) * 30 +
        (hash(x, y, 4) - 0.5) * 14,
    ),
)
add('Wood and metal', 'Gold Foil', 256, 256, () => {
  const h = (u: number, v: number) => {
    const a = u + (n(u, v, 4, 4, 1) - 0.5) * 0.2,
      b = v + (n(u, v, 4, 4, 2) - 0.5) * 0.2,
      c = cells(a * 7, b * 7, 3, 7, 7)
    return (c.f2 - c.f1) * 0.5 + (c.id - 0.5) * 0.7 + n(u, v, 14, 14, 4, 4) * 0.8
  }
  const col = ramp('5a3b08 9a6c14 d2a32c f4d568 fff6c4')
  return (u, v, x, y) => col(0.52 + relief(h, u, v, 1 / 180) * 2.2 + (n(u, v, 3, 3, 8) - 0.5) * 0.5 + (hash(x, y, 1) - 0.5) * 0.09)
})
add('Wood and metal', 'Rust', 256, 256, () => (u, v, x, y) => {
  const a = n(u, v, 5, 5, 1, 7),
    b = n(u, v, 11, 11, 2, 6),
    pit = n(u, v, 50, 50, 3, 2)
  const rust = ramp('2e130a 6e2c10 a8501a cf8434')(b * 1.7 - 0.4 + (pit - 0.5) * 0.8),
    steel = lit(hex('59585a'), (b - 0.5) * 50)
  return lit(mix(steel, rust, smooth(0.38, 0.52, a)), (hash(x, y, 4) - 0.5) * 32)
})

// nature
add('Nature', 'Grass', 256, 256, () => {
  const W = 256,
    buf = new Float32Array(W * W).fill(0.08),
    r = rng(11)
  for (let i = 0; i < 2600; i++) {
    const x = r(0, W),
      y = r(0, W),
      len = r(9, 24),
      bend = r(-0.5, 0.5),
      v = 0.2 + 0.8 * (i / 2600) * r(0.6, 1)
    for (let t = 0; t < 1; t += 0.7 / len) {
      const px = x + bend * t * t * len,
        py = y - t * len
      for (let k = 0; k < (t < 0.5 ? 2 : 1); k++)
        buf[(((Math.round(py) % W) + W) % W) * W + ((((Math.round(px) + k) % W) + W) % W)] = v * (0.65 + 0.5 * t)
    }
  }
  const col = ramp('132a0a 2f5a14 5c8c22 9cc244')
  return (u, v, x, y) => col(buf[y * W + x] + (n(u, v, 5, 5, 2) - 0.5) * 0.4)
})
add('Nature', 'Water', 256, 256, () => (u, v) => {
  const wu = u + (n(u, v, 4, 4, 1) - 0.5) * 0.18,
    wv = v + (n(u, v, 4, 4, 2) - 0.5) * 0.18,
    a = cells(wu * 6, wv * 6, 3, 6, 6),
    b = cells(wu * 11, wv * 11, 7, 11, 11)
  const caustic = Math.pow(1 - clamp(a.f2 - a.f1), 6) * 0.8 + Math.pow(1 - clamp(b.f2 - b.f1), 9) * 0.35
  return mix(mix(hex('075a8c'), hex('1e9cc0'), n(u, v, 3, 3, 5)), hex('d4fbff'), caustic)
})
add('Nature', 'Clouds', 384, 384, () => (u, v) => {
  const h = (a: number, b: number) => n(a + (n(a, b, 6, 6, 3) - 0.5) * 0.12, b, 4, 4, 1, 7),
    d = smooth(0.45, 0.72, h(u, v))
  return mix(
    hex('4f8fd6'),
    mix(hex('c3d0e2'), hex('ffffff'), 0.7 + (h(u - 0.02, v - 0.03) < h(u, v) ? 0.3 : -0.3) + (n(u, v, 12, 12, 9) - 0.5) * 0.5),
    d,
  )
})
add('Nature', 'Bubbles', 256, 256, () => {
  const r = rng(21),
    list: number[][] = []
  for (let i = 0; i < 900 && list.length < 60; i++) {
    const x = r(0, 256),
      y = r(0, 256),
      s = list.length < 6 ? r(24, 36) : r(5, 20)
    if (list.every(([a, b, c]) => Math.hypot(((a - x + 384) % 256) - 128, ((b - y + 384) % 256) - 128) > (c + s) * 0.92))
      list.push([x, y, s])
  }
  return (u, v, px, py) => {
    let c = mix(hex('0d3b66'), hex('1b6ca8'), n(u, v, 3, 3, 1))
    for (const [x, y, s] of list) {
      const dx = ((px - x + 384) % 256) - 128,
        dy = ((py - y + 384) % 256) - 128,
        d = Math.hypot(dx, dy) / s
      if (d < 1.05) {
        const a = (0.1 + 0.75 * d ** 4) * smooth(1.05, 0.94, d)
        c = mix(c, mix(hex('8fe3ff'), hex('f3d2ff'), 0.5 + Math.sin(Math.atan2(dy, dx) * 2 + s) * 0.5), a)
        c = mix(c, [255, 255, 255], smooth(0.22, 0.1, Math.hypot(dx / s + 0.42, dy / s + 0.42)) * 0.9)
      }
    }
    return c
  }
})

// graphic
const two = (bg: string, fg: string, f: (u: number, v: number, x: number, y: number) => number): Px => {
  const a = hex(bg),
    b = hex(fg)
  return (u, v, x, y) => mix(a, b, f(u, v, x, y))
}
/** 1 where a distance in pixels is inside, soft over one pixel */
const aa = (d: number) => clamp(0.5 - d)
add('Graphic', 'Halftone Dots', 192, 192, () =>
  two('ffffff', '1c1c1c', (_u, _v, x, y) => {
    const P = 16,
      a = ((x + 0.5 + y + 0.5) % P) - P / 2,
      b = ((x - y + 192) % P) - P / 2
    return aa((Math.hypot(a, b) - 4.4) / 1.41)
  }),
)
add('Graphic', 'Lines', 128, 128, () => two('ffffff', '2a2a2a', (_u, _v, _x, y) => aa(Math.abs((y % 16) + 0.5 - 8) - 2)))
add('Graphic', 'Diagonal Stripes', 128, 128, () =>
  two('f4f1ea', 'd2493c', (_u, _v, x, y) => aa((Math.abs(((x + y + 1) % 32) - 16) - 8) / 1.41)),
)
add('Graphic', 'Checks', 128, 128, () => (u, v, x, y) => {
  const a = Math.floor(u * 4) & 1,
    b = Math.floor(v * 4) & 1
  return lit(mix(hex('f3ece2'), hex('b8332f'), (a + b) / 2), (hash(x, y, 1) - 0.5) * 10 + (((x + y) & 3) < 2 && (a || b) ? 8 : 0))
})
add(
  'Graphic',
  'Grid',
  128,
  128,
  () => (_u, _v, x, y) => hex(x % 64 < 2 || y % 64 < 2 ? '6d8fb8' : x % 16 === 0 || y % 16 === 0 ? 'b7cbe4' : 'fbfcfe'),
)
/** the nearest cell of a honeycomb: 4 across and 6 rows down on a 197 by 256 tile, which keeps the cells regular */
function comb(x: number, y: number) {
  const s = 197 / 4,
    row = 256 / 6
  const near = [0, 1].map(k => {
    const i = Math.round(x / s - k / 2),
      j = Math.round((y / row - k) / 2) * 2 + k
    return [x - (i + k / 2) * s, y - j * row, i, j]
  })
  const [dx, dy, i, j] = near.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1])[0]
  return {
    d: s / 2 - Math.max(Math.abs(dx), Math.abs(dx) / 2 + (Math.abs(dy) * Math.sqrt(3)) / 2),
    i: ((i % 4) + 4) % 4,
    j: ((j % 6) + 6) % 6,
    dx: dx / s,
    dy: dy / s,
  }
}
add('Graphic', 'Hexagons', 197, 256, () => (_u, _v, x, y) => {
  const h = comb(x + 0.5, y + 0.5)
  return mix(hex('f7f7f4'), mix(hex('3b7f8f'), hex('7fc1c4'), hash(h.i, h.j, 5)), clamp(h.d - 1.5))
})
add('Graphic', 'Honeycomb', 197, 256, () => (u, v, x, y) => {
  const h = comb(x + 0.5, y + 0.5),
    fill = ramp('b86a04 e9a012 ffd257')(0.55 - h.dx * 0.5 - h.dy * 0.8 + (hash(h.i, h.j, 2) - 0.5) * 0.5 + (n(u, v, 12, 12, 1) - 0.5) * 0.4)
  return mix(
    lit(hex('f2c24c'), (hash(x, y, 1) - 0.5) * 14),
    lit(fill, smooth(0.12, 0.02, Math.hypot(h.dx + 0.18, h.dy + 0.2)) * 90),
    clamp(h.d - 4),
  )
})
add('Graphic', 'Zigzag', 128, 128, () =>
  two('1f3a5f', 'f2e8cf', (u, v) => aa((Math.abs(frac(v * 4 + tri(u * 4) * 0.5) - 0.5) - 0.25) * 26)),
)
add('Graphic', 'Polka Dots', 128, 128, () =>
  two('f7c9d0', 'ffffff', (_u, _v, x, y) =>
    Math.max(...[0, 32].map(o => aa(Math.hypot(((x + 0.5 + o) % 64) - 32, ((y + 0.5 + o) % 64) - 32) - 11))),
  ),
)
add('Graphic', 'Stars', 192, 192, () =>
  two('1d2560', 'ffe27a', (_u, _v, x, y) =>
    Math.max(
      ...[0, 48].map(o => {
        const dx = ((x + 0.5 + o) % 96) - 48,
          dy = ((y + 0.5 + o) % 96) - 48,
          r = Math.hypot(dx, dy),
          a = (((((Math.atan2(dx, -dy) / TAU) * 5 + 5.5) % 1) - 0.5) * TAU) / 5
        // distance to the side of a five pointed star
        const px = r * Math.cos(a),
          py = Math.abs(r * Math.sin(a)),
          ax = 19,
          bx = 8 * Math.cos(Math.PI / 5),
          by = 8 * Math.sin(Math.PI / 5)
        return aa(((px - ax) * by + py * (ax - bx)) / Math.hypot(by, ax - bx))
      }),
    ),
  ),
)
add('Graphic', 'Camouflage', 256, 256, () => (u, v) => {
  const b = (s: number) => n(u + (n(u, v, 8, 8, s + 1) - 0.5) * 0.12, v + (n(u, v, 8, 8, s + 2) - 0.5) * 0.12, 4, 5, s, 3)
  return hex(b(30) > 0.6 ? '23241b' : b(10) > 0.57 ? '5a4730' : b(20) > 0.54 ? '4d5b32' : 'a39a70')
})

// texture over pictures
add('Grain', 'Fine Noise', 256, 256, () => (_u, _v, x, y) => gray(128 + (hash(x, y, 1) + hash(x, y, 2) - 1) * 90))
add('Grain', 'Coarse Noise', 256, 256, () => (u, v) => gray(128 + (n(u, v, 64, 64, 1, 3) - 0.5) * 260))
add(
  'Grain',
  'Film Grain',
  256,
  256,
  () => (u, v, x, y) => gray(128 + (n(u, v, 112, 112, 2, 2) - 0.5) * 100 + (hash(x, y, 3) - 0.5) * 48 + (n(u, v, 6, 6, 4) - 0.5) * 14),
)
add('Grain', 'Scratches', 256, 256, () => {
  const W = 256,
    buf = new Float32Array(W * W).fill(128),
    r = rng(5)
  for (let i = 0; i < 90; i++) {
    let x = r(0, W),
      y = r(0, W),
      a = i < 25 ? r(1.45, 1.7) : r(0, TAU)
    const len = i < 25 ? r(60, 200) : r(10, 70),
      v = r() < 0.7 ? r(40, 110) : -r(30, 70),
      bend = r(-0.003, 0.003)
    for (let t = 0; t < len; t += 0.7) {
      x += Math.cos(a) * 0.7
      y += Math.sin(a) * 0.7
      a += bend
      buf[(((Math.floor(y) % W) + W) % W) * W + (((Math.floor(x) % W) + W) % W)] = 128 + v * Math.sin((t / len) * Math.PI)
    }
  }
  return (_u, _v, x, y) => {
    const s = hash(x >> 1, y >> 1, 9)
    return gray(buf[y * W + x] + (s > 0.998 ? 100 : s < 0.002 ? -90 : 0) + (hash(x, y, 2) - 0.5) * 9)
  }
})
