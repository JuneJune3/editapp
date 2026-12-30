/** Vector shapes. Drawn here in any units, then fitted to a box from 0 to 1. */
import type { Knot, SubPath } from '../types'

type P = [number, number]
const K = 0.5523
const knot = (x: number, y: number): Knot => ({ x, y, ix: x, iy: y, ox: x, oy: y })
/** A closed outline written like "x y  x y  C x1 y1 x2 y2 x y": a pair is a straight edge, C a curve. Starts with a point. */
function d(s: string): SubPath {
  const t = s.trim().split(/[\s,]+/),
    pts: Knot[] = []
  for (let i = 0; i < t.length;) {
    if (t[i] === 'C') {
      const [a, b, c, e, x, y] = t.slice(i + 1, i + 7).map(Number),
        last = pts[pts.length - 1]
      last.ox = a
      last.oy = b
      pts.push({ ...knot(x, y), ix: c, iy: e })
      i += 7
    } else {
      pts.push(knot(+t[i], +t[i + 1]))
      i += 2
    }
  }
  const a = pts[0],
    z = pts[pts.length - 1]
  if (pts.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 0.01) {
    a.ix = z.ix
    a.iy = z.iy
    pts.pop()
  }
  return { pts, closed: true }
}
const poly = (...p: P[]): SubPath => ({ pts: p.map(q => knot(...q)), closed: true })
/** A smooth line through points. A point with a third number 1 stays a sharp corner. */
function soft(...p: [number, number, number?][]): SubPath {
  const n = p.length
  return {
    closed: true,
    pts: p.map(([x, y, sharp], i) => {
      if (sharp) return knot(x, y)
      const a = p[(i + n - 1) % n],
        b = p[(i + 1) % n],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy) || 1
      const h1 = Math.hypot(x - a[0], y - a[1]) / 3 / l,
        h2 = Math.hypot(b[0] - x, b[1] - y) / 3 / l
      return { x, y, ix: x - dx * h1, iy: y - dy * h1, ox: x + dx * h2, oy: y + dy * h2, smooth: true }
    }),
  }
}
function oval(x: number, y: number, rx: number, ry = rx, turn = 0): SubPath {
  const c = Math.cos(turn),
    s = Math.sin(turn),
    q = (u: number, v: number): P => [x + u * rx * c - v * ry * s, y + u * rx * s + v * ry * c]
  return {
    closed: true,
    pts: [
      [1, 0, 0, 1],
      [0, 1, -1, 0],
      [-1, 0, 0, -1],
      [0, -1, 1, 0],
    ].map(([u, v, du, dv]) => {
      const [px, py] = q(u, v),
        [ix, iy] = q(u - du * K, v - dv * K),
        [ox, oy] = q(u + du * K, v + dv * K)
      return { x: px, y: py, ix, iy, ox, oy, smooth: true }
    }),
  }
}
const rect = (x: number, y: number, w: number, h: number) => poly([x, y], [x + w, y], [x + w, y + h], [x, y + h])
function box(x: number, y: number, w: number, h: number, r: number): SubPath {
  const k = r * (1 - K),
    X = x + w,
    Y = y + h
  return d(
    `${x + r} ${y} ${X - r} ${y} C ${X - k} ${y} ${X} ${y + k} ${X} ${y + r} ${X} ${Y - r} C ${X} ${Y - k} ${X - k} ${Y} ${X - r} ${Y} ${x + r} ${Y} C ${x + k} ${Y} ${x} ${Y - k} ${x} ${Y - r} ${x} ${y + r} C ${x} ${y + k} ${x + k} ${y} ${x + r} ${y}`,
  )
}
/** points around the middle 0,0; angle 0 is straight up */
const at = (a: number, r: number, x = 0, y = 0): P => [x + Math.sin(a) * r, y - Math.cos(a) * r]
const star = (n: number, a: number, b: number, x = 0, y = 0) =>
  poly(...Array.from({ length: n * 2 }, (_, i) => at((i * Math.PI) / n, i & 1 ? b : a, x, y)))
const ngon = (n: number, r: number, turn = 0) => poly(...Array.from({ length: n }, (_, i) => at(turn + (i * 2 * Math.PI) / n, r)))
/** a ring of rounded bumps: n of them between radius b and a */
const bumps = (n: number, a: number, b: number) => soft(...Array.from({ length: n * 2 }, (_, i): P => at((i * Math.PI) / n, i & 1 ? b : a)))
/** a line made thick */
function thick(w: number, ...p: P[]): SubPath {
  const side = (q: P[]) =>
    q.map((c, i): P => {
      const dir = (a: P, b: P): P => {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
      }
      const u = i ? dir(q[i - 1], c) : dir(c, q[1]),
        v = i < q.length - 1 ? dir(c, q[i + 1]) : u,
        m = 1 + u[0] * v[0] + u[1] * v[1],
        k = w / 2 / Math.max(m, 0.25)
      return [c[0] - (u[1] + v[1]) * k, c[1] + (u[0] + v[0]) * k]
    })
  return poly(...side(p), ...side([...p].reverse()))
}
const move = (s: SubPath, f: (x: number, y: number) => P): SubPath => ({
  ...s,
  pts: s.pts.map(k => {
    const [x, y] = f(k.x, k.y),
      [ix, iy] = f(k.ix, k.iy),
      [ox, oy] = f(k.ox, k.oy)
    return { ...k, x, y, ix, iy, ox, oy }
  }),
})
const turn = (s: SubPath, a: number, x = 0, y = 0) =>
  move(s, (px, py) => [x + (px - x) * Math.cos(a) - (py - y) * Math.sin(a), y + (px - x) * Math.sin(a) + (py - y) * Math.cos(a)])
const flip = (s: SubPath, x = 50) => move(s, (px, py) => [2 * x - px, py])
const at2 = (s: SubPath, x: number, y: number, k = 1) => move(s, (px, py) => [x + px * k, y + py * k])
const cut = (s: SubPath): SubPath => ({ ...s, op: 'sub' })
const add = (s: SubPath): SubPath => ({ ...s, op: 'add' })
const many = (n: number, f: (i: number) => SubPath) => Array.from({ length: n }, (_, i) => f(i))

export const CUSTOM_SHAPES: { id: string; name: string; group: string; subs: SubPath[]; ar: number }[] = []
/** Fit the outlines into 0 to 1, keeping their width to height. */
function put(group: string, name: string, ...subs: SubPath[]) {
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9
  for (const s of subs)
    s.pts.forEach((a, i) => {
      const b = s.pts[(i + 1) % s.pts.length]
      for (let t = 0; t <= 1; t += 1 / 40) {
        const u = 1 - t,
          x = u * u * u * a.x + 3 * u * u * t * a.ox + 3 * u * t * t * b.ix + t * t * t * b.x,
          y = u * u * u * a.y + 3 * u * u * t * a.oy + 3 * u * t * t * b.iy + t * t * t * b.y
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
      }
    })
  const w = x1 - x0,
    h = y1 - y0,
    fit = (v: number, lo: number, size: number) => Math.round(((v - lo) / size) * 1e5) / 1e5
  CUSTOM_SHAPES.push({
    id: name.toLowerCase().replace(/ /g, '-'),
    name,
    group,
    ar: w / h,
    subs: subs.map(s => ({
      ...s,
      pts: s.pts.map(k => ({
        ...k,
        x: fit(k.x, x0, w),
        y: fit(k.y, y0, h),
        ix: fit(k.ix, x0, w),
        iy: fit(k.iy, y0, h),
        ox: fit(k.ox, x0, w),
        oy: fit(k.oy, y0, h),
      })),
    })),
  })
}

// ---- arrows
let G = 'Arrows'
put(G, 'Arrow', d('0 36 56 36 56 14 100 50 56 86 56 64 0 64'))
put(G, 'Thin Arrow', d('0 46 82 46 62 26 68 20 100 50 68 80 62 74 82 54 0 54'))
put(G, 'Double Arrow', d('0 50 30 18 30 36 70 36 70 18 100 50 70 82 70 64 30 64 30 82'))
put(G, 'Chevron Arrow', d('10 10 45 10 85 50 45 90 10 90 50 50'))
put(G, 'Arrowhead', d('0 5 100 50 0 95 24 50'))
put(
  G,
  'Bent Arrow',
  d('12 95 12 55 C 12 35 27 22 46 22 L'.replace(' L', '') + ' 62 22 62 2 98 35 62 68 62 48 48 48 C 40 48 36 52 36 60 36 95'),
)
put(G, 'Curved Arrow', d('5 90 C 5 45 30 22 64 22 64 4 98 36 64 68 64 50 C 40 49 20 62 5 90'))
put(
  G,
  'Return Arrow',
  d(
    '36 5 36 22 66 22 C 87 22 100 37 100 57 C 100 79 84 92 62 92 L'.replace(' L', '') +
      ' 24 92 24 72 62 72 C 72 72 79 66 79 57 C 79 48 72 42 64 42 L'.replace(' L', '') +
      ' 36 42 36 59 4 32',
  ),
)
put(
  G,
  'Circle Arrow',
  d(
    '50 10 C 72 10 90 28 90 50 C 90 72 72 90 50 90 C 28 90 10 72 10 50 28 50 C 28 62 38 72 50 72 C 62 72 72 62 72 50 C 72 38 62 28 50 28 50 40 22 19 50 0',
  ),
)
put(
  G,
  'Four Way Arrow',
  d(
    '50 0 68 20 57 20 57 43 80 43 80 32 100 50 80 68 80 57 57 57 57 80 68 80 50 100 32 80 43 80 43 57 20 57 20 68 0 50 20 32 20 43 43 43 43 20 32 20',
  ),
)

// ---- stars and bursts
G = 'Stars and bursts'
put(G, 'Five Point Star', star(5, 50, 21))
put(G, 'Soft Star', soft(...Array.from({ length: 10 }, (_, i): [number, number] => at((i * Math.PI) / 5, i & 1 ? 26 : 50))))
put(G, 'Sparkle', d('50 0 C 55 32 68 45 100 50 C 68 55 55 68 50 100 C 45 68 32 55 0 50 C 32 45 45 32 50 0'))
put(G, 'Six Point Star', star(6, 50, 28))
put(G, 'Eight Point Star', star(8, 50, 26))
put(G, 'Burst', star(16, 50, 36))
put(G, 'Sharp Burst', poly(...Array.from({ length: 32 }, (_, i): P => at((i * Math.PI) / 16, i & 1 ? 24 : [50, 38, 46, 34][(i >> 1) % 4]))))
put(G, 'Sticker Seal', bumps(14, 51, 43))

// ---- hearts
G = 'Hearts'
const heart = d('50 92 C 22 72 2 55 2 31 C 2 15 14 5 28 5 C 38 5 46 11 50 20 C 54 11 62 5 72 5 C 86 5 98 15 98 31 C 98 55 78 72 50 92')
put(G, 'Heart', heart)
put(G, 'Heart Outline', heart, cut(move(heart, (x, y) => [50 + (x - 50) * 0.72, 44 + (y - 44) * 0.72])))
put(
  G,
  'Twin Hearts',
  turn(
    move(heart, (x, y) => [x * 0.7, y * 0.7 + 8]),
    -0.25,
    35,
    40,
  ),
  add(
    turn(
      move(heart, (x, y) => [x * 0.52 + 58, y * 0.52 + 34]),
      0.3,
      84,
      58,
    ),
  ),
)

// ---- bubbles
G = 'Bubbles'
put(
  G,
  'Speech Bubble',
  d(
    '50 6 C 78 6 98 22 98 43 C 98 64 78 80 50 80 C 45 80 40 79.5 36 78.5 C 30 87 20 93 8 95 C 16 88 19 80 19 72 C 8 65 2 55 2 43 C 2 22 22 6 50 6',
  ),
)
put(
  G,
  'Round Speech Box',
  d('16 5 84 5 C 93 5 98 10 98 19 98 58 C 98 67 93 72 84 72 46 72 20 94 26 72 16 72 C 7 72 2 67 2 58 2 19 C 2 10 7 5 16 5'),
)
put(G, 'Square Speech Box', d('2 5 98 5 98 72 80 72 84 96 56 72 2 72'))
const cloud = d(
  '24 80 C 10 80 2 71 2 60 C 2 50 9 43 18 42 C 17 27 28 17 41 20 C 47 9 66 7 75 22 C 87 21 95 31 92 44 C 100 49 100 62 93 68 C 90 76 82 80 74 79 C 66 89 52 89 45 82 C 39 85 29 85 24 80',
)
put(G, 'Thought Bubble', cloud, add(oval(20, 92, 8, 6)), add(oval(7, 102, 4.5)))
put(
  G,
  'Shout Bubble',
  poly(
    [50, 2],
    [59, 18],
    [77, 8],
    [76, 27],
    [98, 27],
    [84, 42],
    [100, 55],
    [80, 59],
    [88, 80],
    [66, 72],
    [62, 92],
    [50, 76],
    [34, 96],
    [33, 75],
    [10, 84],
    [21, 63],
    [0, 53],
    [18, 43],
    [4, 24],
    [26, 27],
    [24, 6],
    [42, 19],
  ),
)
put(G, 'Heart Bubble', heart, add(poly([20, 66], [8, 96], [44, 87])))

// ---- banners
G = 'Banners'
put(
  G,
  'Ribbon Banner',
  rect(18, 10, 64, 26),
  add(d('15 20 0 20 8 33 0 46 27 46 27 38 15 38')),
  add(flip(d('15 20 0 20 8 33 0 46 27 46 27 38 15 38'))),
)
put(G, 'Wave Banner', d('0 20 C 30 4 45 40 100 18 100 52 C 55 74 35 40 0 56'))
put(G, 'Swallowtail Flag', d('8 0 92 0 92 100 50 74 8 100'))
put(
  G,
  'Scroll Banner',
  d('12 20 C 40 6 60 34 88 20 88 72 C 60 86 40 58 12 72'),
  cut(thick(3, [15, 14], [15, 78])),
  cut(thick(3, [85, 14], [85, 78])),
  add(box(0, 14, 14, 66, 7)),
  add(box(86, 12, 14, 66, 7)),
)

// ---- badges and frames
G = 'Badges and frames'
put(G, 'Ring', oval(0, 0, 50), cut(oval(0, 0, 37)))
put(G, 'Square Frame', rect(0, 0, 100, 100), cut(rect(11, 11, 78, 78)))
put(G, 'Rounded Frame', box(0, 0, 130, 100, 20), cut(box(10, 10, 110, 80, 12)))
put(G, 'Photo Frame', rect(0, 0, 100, 118), cut(rect(8, 8, 84, 84)))
put(G, 'Seal Badge', bumps(24, 51, 46), cut(oval(0, 0, 37)), add(oval(0, 0, 32)))
const shield = d('50 0 C 65 10 80 13 95 13 C 97 55 82 84 50 100 C 18 84 3 55 5 13 C 20 13 35 10 50 0')
put(G, 'Shield Badge', shield, cut(move(shield, (x, y) => [50 + (x - 50) * 0.8, 48 + (y - 48) * 0.8])), add(star(5, 22, 9.5, 50, 47)))
put(G, 'Hexagon Badge', ngon(6, 50), cut(ngon(6, 40)), add(ngon(6, 32)))
put(
  G,
  'Award Rosette',
  poly([-22, 18], [-38, 74], [-22, 66], [-12, 80], [2, 28]),
  add(poly([22, 18], [38, 74], [22, 66], [12, 80], [-2, 28])),
  add(bumps(18, 45, 39)),
  cut(oval(0, 0, 28)),
  add(star(5, 20, 9)),
)

// ---- nature
G = 'Nature'
put(G, 'Leaf', d('12 88 C 4 40 36 6 96 4 C 96 62 62 96 20 90 14 98 6 100 4 96'), cut(d('16 86 C 30 60 50 40 72 27 C 54 46 36 64 19 89')))
put(
  G,
  'Flower',
  ...many(6, i => add(oval(...at((i * Math.PI) / 3, 28), 17, 26, (i * Math.PI) / 3))),
  cut(oval(0, 0, 17)),
  add(oval(0, 0, 11)),
)
put(
  G,
  'Tree',
  soft(
    [50, 2],
    [68, 8],
    [76, 20],
    [92, 30],
    [90, 46],
    [96, 58],
    [82, 70],
    [66, 68],
    [50, 74],
    [34, 68],
    [18, 70],
    [4, 58],
    [10, 46],
    [8, 30],
    [24, 20],
    [32, 8],
  ),
  add(d('44 60 56 60 57 90 C 60 96 66 98 72 100 28 100 C 34 98 40 96 43 90')),
)
put(G, 'Pine Tree', d('50 0 74 30 62 30 84 58 69 58 94 84 56 84 56 100 44 100 44 84 6 84 31 58 16 58 38 30 26 30'))
put(G, 'Cloud', d('22 70 C 9 70 2 62 2 52 C 2 42 10 35 20 36 C 20 20 33 9 48 12 C 58 1 80 6 82 27 C 92 27 99 36 99 48 C 99 61 90 70 78 70'))
put(
  G,
  'Flame',
  d('52 0 C 58 24 86 36 86 66 C 86 88 70 100 50 100 C 28 100 13 85 14 63 C 15 47 25 40 28 27 C 37 33 40 41 40 48 C 52 37 57 18 52 0'),
  cut(d('50 56 C 56 68 68 72 67 83 C 66 92 59 96 50 96 C 40 96 33 90 33 81 C 33 72 44 68 50 56')),
)
put(G, 'Drop', d('50 0 C 58 20 84 46 84 66 C 84 86 69 100 50 100 C 31 100 16 86 16 66 C 16 46 42 20 50 0'))
put(G, 'Sun', oval(0, 0, 24), ...many(12, i => add(turn(poly([-6, -31], [0, -50], [6, -31]), (i * Math.PI) / 6))))
put(G, 'Moon', d('62 2 C 34 4 12 25 12 52 C 12 79 34 100 61 100 C 76 100 88 94 96 84 C 66 86 44 68 44 44 C 44 26 50 12 62 2'))
put(
  G,
  'Snowflake',
  ...many(6, i =>
    add(
      turn(
        poly(
          [-3, 0],
          [-3, -22],
          [-15, -33],
          [-11, -37],
          [-3, -29],
          [-3, -36],
          [-12, -45],
          [-8, -49],
          [0, -41],
          [8, -49],
          [12, -45],
          [3, -36],
          [3, -29],
          [11, -37],
          [15, -33],
          [3, -22],
          [3, 0],
        ),
        (i * Math.PI) / 3,
      ),
    ),
  ),
)
put(
  G,
  'Mountain',
  d('0 90 34 26 47 48 66 10 100 90'),
  cut(d('66 22 75 43 69 39 64 46 59 40 55 43')),
  cut(d('34 38 41 50 36 48 32 53 28 49')),
)
put(
  G,
  'Paw Print',
  soft([50, 50], [66, 58], [78, 76], [72, 90], [60, 90], [50, 86], [40, 90], [28, 90], [22, 76], [34, 58]),
  add(oval(16, 46, 10, 14, -0.45)),
  add(oval(37, 25, 11, 15, -0.12)),
  add(oval(63, 25, 11, 15, 0.12)),
  add(oval(84, 46, 10, 14, 0.45)),
)
put(
  G,
  'Cat',
  d(
    '14 6 C 24 10 34 18 39 23 C 46 21 54 21 61 23 C 66 18 76 10 86 6 C 90 18 90 34 87 44 C 92 52 93 62 90 70 C 84 86 68 94 50 94 C 32 94 16 86 10 70 C 7 62 8 52 13 44 C 10 34 10 18 14 6',
  ),
  cut(oval(33, 55, 6.5, 8.5)),
  cut(oval(67, 55, 6.5, 8.5)),
  cut(d('44 68 56 68 C 55 72 52 74 50 75 C 48 74 45 72 44 68')),
  cut(thick(2.6, [50, 74], [49, 79], [43, 82], [39, 80])),
  cut(thick(2.6, [51, 77], [57, 82], [61, 80])),
)
put(
  G,
  'Bird',
  d(
    '98 26 86 31 C 86 40 85 46 82 52 C 76 68 62 76 46 76 C 36 76 30 74 24 72 2 82 12 62 4 58 18 56 C 22 52 28 48 36 46 C 46 44 56 40 60 32 C 62 22 68 16 76 16 C 82 16 86 20 88 24',
  ),
  cut(oval(76, 27, 3)),
  cut(d('34 54 C 46 52 60 52 68 46 C 66 60 52 68 34 54')),
  add(thick(3, [46, 74], [44, 86], [37, 88])),
  add(thick(3, [58, 72], [59, 86], [53, 89])),
)
put(
  G,
  'Fish',
  d('98 50 C 84 26 62 20 46 26 C 38 30 30 38 24 44 2 24 C 8 40 8 60 2 76 24 56 C 30 62 38 70 46 74 C 62 80 84 74 98 50'),
  cut(oval(79, 43, 4.5)),
  cut(d('65 30 C 58 42 58 58 65 70 C 54 62 52 40 65 30')),
  add(d('46 27 C 52 14 62 12 70 13 66 18 64 22 64 24')),
)
const wing = d('49 42 C 44 16 24 0 6 4 C -2 6 2 24 8 34 C 12 46 22 52 34 52 C 18 54 10 66 14 78 C 18 92 36 94 44 80 C 48 72 49 62 49 54')
put(
  G,
  'Butterfly',
  wing,
  add(flip(wing)),
  add(oval(50, 52, 3.4, 30)),
  add(thick(1.8, [50, 26], [43, 10], [38, 6])),
  add(thick(1.8, [50, 26], [57, 10], [62, 6])),
  cut(oval(20, 22, 7, 9, -0.6)),
  cut(oval(80, 22, 7, 9, 0.6)),
  cut(oval(28, 72, 6)),
  cut(oval(72, 72, 6)),
)

// ---- symbols
G = 'Symbols'
put(G, 'Check Mark', d('0 54 14 40 36 60 86 8 100 22 36 90'))
put(G, 'Cross Mark', turn(d('40 0 60 0 60 40 100 40 100 60 60 60 60 100 40 100 40 60 0 60 0 40 40 40'), Math.PI / 4, 50, 50))
put(G, 'Plus', d('35 0 65 0 65 35 100 35 100 65 65 65 65 100 35 100 35 65 0 65 0 35 35 35'))
put(G, 'Music Note', d('46 4 C 50 22 82 24 82 50 C 82 58 80 64 76 70 C 80 48 66 40 54 37 54 80 46 80'), add(oval(37, 81, 18, 13, -0.35)))
put(
  G,
  'Double Note',
  d('30 16 92 2 92 74 84 74 84 25 38 36 38 84 30 84'),
  add(oval(21, 85, 17, 12, -0.35)),
  add(oval(75, 75, 17, 12, -0.35)),
)
put(G, 'Lightning Bolt', d('56 0 16 56 44 56 30 100 84 38 54 38 78 0'))
put(
  G,
  'Crown',
  d('10 78 2 20 28 46 50 8 72 46 98 20 90 78'),
  add(rect(10, 82, 80, 10)),
  add(oval(3, 16, 5)),
  add(oval(50, 6, 5.5)),
  add(oval(97, 16, 5)),
)
put(
  G,
  'Gem',
  d('22 8 78 8 98 34 50 94 2 34'),
  cut(thick(2.4, [0, 34], [100, 34])),
  cut(thick(2.4, [36, 8], [28, 34], [50, 93])),
  cut(thick(2.4, [64, 8], [72, 34], [50, 93])),
  cut(thick(2.4, [28, 34], [50, 9], [72, 34])),
)
put(G, 'Key', oval(22, 50, 22), cut(oval(17, 50, 8)), add(d('40 43 100 43 100 68 90 68 90 57 82 57 82 72 70 72 70 57 40 57')))
put(
  G,
  'Padlock',
  d('20 48 20 30 C 20 12 33 0 50 0 C 67 0 80 12 80 30 80 48 68 48 68 30 C 68 19 61 12 50 12 C 39 12 32 19 32 30 32 48'),
  add(box(10, 44, 80, 58, 9)),
  cut(d('50 60 C 56 60 60 64 60 69 C 60 73 58 75 55 77 58 89 42 89 45 77 C 42 75 40 73 40 69 C 40 64 44 60 50 60')),
)
put(G, 'Map Pin', d('50 100 C 40 78 16 62 16 34 C 16 15 31 0 50 0 C 69 0 84 15 84 34 C 84 62 60 78 50 100'), cut(oval(50, 34, 13)))
put(
  G,
  'Eye',
  d('0 50 C 14 27 31 17 50 17 C 69 17 86 27 100 50 C 86 73 69 83 50 83 C 31 83 14 73 0 50'),
  cut(oval(50, 50, 27)),
  add(oval(50, 50, 18)),
  cut(oval(57, 43, 5.5)),
)
put(
  G,
  'Hand Print',
  soft([30, 62], [33, 52], [48, 49], [68, 52], [75, 62], [72, 84], [62, 96], [42, 96], [32, 82]),
  add(turn(box(25, 17, 12, 45, 6), -0.2, 31, 60)),
  add(turn(box(40.5, 4, 12.5, 52, 6.2), -0.04, 47, 55)),
  add(turn(box(56, 8, 12.5, 50, 6.2), 0.1, 62, 56)),
  add(turn(box(69, 24, 11.5, 42, 5.7), 0.28, 74, 64)),
  add(turn(box(12, 47, 13.5, 38, 6.7), -0.85, 20, 72)),
)
put(
  G,
  'Footprint',
  soft([40, 28], [58, 30], [66, 42], [60, 58], [58, 72], [62, 86], [52, 98], [38, 94], [34, 80], [36, 66], [28, 50], [28, 36]),
  add(oval(30, 14, 8.5, 11)),
  add(oval(46, 12, 5.8, 7.5)),
  add(oval(57, 16, 5, 6.5)),
  add(oval(66, 22, 4.4, 5.6)),
  add(oval(73, 30, 3.8, 4.8)),
)
put(
  G,
  'Puzzle Piece',
  d(
    '8 26 36 26 C 40 26 40 22 38 18 C 32 8 39 0 50 0 C 61 0 68 8 62 18 C 60 22 60 26 64 26 82 26 82 50 C 82 54 86 54 90 52 C 100 47 108 53 108 63 C 108 73 100 79 90 74 C 86 72 82 72 82 76 82 100 8 100 8 74 C 8 70 12 70 16 72 C 26 77 34 71 34 62 C 34 53 26 47 16 52 C 12 54 8 54 8 50',
  ),
)
put(
  G,
  'Gear',
  poly(...Array.from({ length: 40 }, (_, i): P => at(((i + [0, 0.2, 0, -0.2][i % 4] - 0.5) * Math.PI) / 20, i % 4 < 2 ? 50 : 39))),
  cut(oval(0, 0, 17)),
)
const loop = d(
  '50 22 C 62 8 70 2 80 2 C 93 2 102 13 102 26 C 102 39 93 50 80 50 C 70 50 62 44 50 30 C 38 44 30 50 20 50 C 7 50 -2 39 -2 26 C -2 13 7 2 20 2 C 30 2 38 8 50 22',
)
put(
  G,
  'Infinity',
  loop,
  cut(d('57 26 C 68 39 73 39 80 39 C 87 39 91 33 91 26 C 91 19 87 13 80 13 C 73 13 68 13 57 26')),
  cut(d('43 26 C 32 13 27 13 20 13 C 13 13 9 19 9 26 C 9 33 13 39 20 39 C 27 39 32 39 43 26')),
)
put(
  G,
  'Camera',
  box(0, 18, 100, 66, 10),
  add(d('28 20 36 6 64 6 72 20')),
  cut(oval(50, 51, 24)),
  add(oval(50, 51, 16)),
  cut(oval(84, 33, 5)),
)
put(G, 'Phone', box(20, 0, 56, 100, 11), cut(box(26, 11, 44, 73, 2)), cut(box(39, 4, 18, 3.6, 1.8)), cut(oval(48, 92, 4)))
put(
  G,
  'Plane',
  d(
    '50 0 C 55 0 57 8 57 16 57 36 100 62 100 72 57 58 56 80 70 90 70 97 50 92 30 97 30 90 44 80 43 58 0 72 0 62 43 36 43 16 C 43 8 45 0 50 0',
  ),
)
put(
  G,
  'Car',
  d(
    '4 62 C 4 50 8 46 18 44 30 24 C 32 20 36 18 42 18 66 18 C 72 18 76 20 80 24 92 44 C 100 46 104 50 104 58 104 70 96 70 C 96 50 68 50 68 70 40 70 C 40 50 12 50 12 70 4 70',
  ),
  cut(d('35 27 50 27 50 43 26 43')),
  cut(d('57 27 72 27 83 43 57 43')),
  add(oval(26, 71, 11)),
  add(oval(82, 71, 11)),
  cut(oval(26, 71, 4.5)),
  cut(oval(82, 71, 4.5)),
)
const wheel = (x: number) => [add(oval(x, 68, 22)), cut(oval(x, 68, 16.5))]
put(
  G,
  'Bicycle',
  ...wheel(24),
  ...wheel(96),
  add(thick(4.5, [24, 68], [44, 38], [80, 38], [60, 68], [24, 68])),
  add(thick(4.5, [40, 28], [60, 68])),
  add(thick(4.5, [96, 68], [76, 24], [88, 22])),
  add(box(31, 24, 18, 6, 3)),
  add(oval(60, 68, 7)),
)

// ---- splats
G = 'Splats'
const splat = (seed: number, n: number, spikes: number, drops: number) => {
  let s = seed
  const r = (a: number, b: number) => a + (b - a) * ((s = (s * 16807) % 2147483647) / 2147483647)
  const main = soft(
    ...Array.from({ length: n * 2 }, (_, i): P => at((i * Math.PI) / n + r(-0.06, 0.06), i % 2 ? r(20, 27) : r(30, spikes))),
  )
  return [
    main,
    ...many(drops, i => {
      const a = r(0, 6.3),
        far = r(spikes * 0.9, spikes + 22)
      return add(oval(...at(a, far), r(1.5, 5.5), r(2, 8), a))
    }),
  ]
}
put(G, 'Ink Blot', ...splat(7, 11, 40, 7))
put(G, 'Paint Splash', ...splat(31, 15, 56, 12))
put(G, 'Spatter', ...splat(101, 9, 36, 24))

// ---- dividers
G = 'Dividers'
const curl = d(
  '108 14 C 90 14 80 3 62 3 C 50 3 44 10 46 16 C 48 22 58 21 58 15 C 54 17 51 16 51 13 C 51 9 57 7 64 8 C 76 10 84 17 98 17 C 70 20 45 15 4 15 C 45 13 70 14 108 12',
)
put(G, 'Flourish', curl, add(flip(curl, 108)), add(oval(108, 14, 4.5)))
put(
  G,
  'Diamond Divider',
  poly([0, 10], [82, 8.4], [82, 11.6]),
  add(poly([200, 10], [118, 8.4], [118, 11.6])),
  add(poly([100, 0], [109, 10], [100, 20], [91, 10])),
  add(poly([86, 6], [90, 10], [86, 14], [82, 10])),
  add(poly([114, 6], [118, 10], [114, 14], [110, 10])),
)
put(G, 'Dotted Divider', ...many(11, i => add(oval(i * 18, 0, 6 - Math.abs(i - 5) * 0.8))))
put(G, 'Wave Divider', thick(4, ...Array.from({ length: 81 }, (_, i): P => [i * 2.5, Math.sin((i * Math.PI) / 10) * 8])))

// ---- balls
G = 'Sport balls'
const panel = (x: number, y: number, a: number, r: number) => turn(at2(ngon(5, r), x, y), a, x, y)
put(
  G,
  'Soccer Ball',
  oval(0, 0, 50),
  cut(oval(0, 0, 45)),
  add(panel(0, 0, 0, 15)),
  ...many(5, i => {
    const a = i * Math.PI * 0.4
    return add(thick(3, at(a, 14), at(a, 32)))
  }),
  ...many(5, i => {
    const a = i * Math.PI * 0.4
    return add(turn(poly([-13, -45], [-9, -33], [0, -29], [9, -33], [13, -45], [0, -47.5]), a))
  }),
)
const seam = (s: number) => thick(3.6, [s * 33, -37], [s * 23, -24], [s * 18, -9], [s * 18, 9], [s * 23, 24], [s * 33, 37])
put(G, 'Basketball', oval(0, 0, 50), cut(thick(3.6, [-52, 0], [52, 0])), cut(thick(3.6, [0, -52], [0, 52])), cut(seam(1)), cut(seam(-1)))
const stitch = (s: number) => [
  cut(seam(s)),
  ...many(5, i => {
    const y = -26 + i * 13,
      x = s * (18 + (y / 37) ** 2 * 13)
    return cut(turn(rect(x - 6, y - 1.3, 12, 2.6), (s * y) / 70, x, y))
  }),
]
put(G, 'Baseball', oval(0, 0, 50), ...stitch(1), ...stitch(-1))
