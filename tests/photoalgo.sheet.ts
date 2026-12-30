// Runs the picture tools on real photos and draws before and after, to look at: npx tsx tests/photoalgo.sheet.ts [fill,heal,pick,refine,scale]
// Results from the app's own pictures go to test-out/. Private samples in /tmp/pics are used when they're there, and their results stay in /tmp.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { contentFill, moveContent } from '../src/photo/algo/fill'
import { heal, healSpot } from '../src/photo/algo/heal'
import { magnetic, QuickPick, wand } from '../src/photo/algo/pick'
import { decontaminate, refineEdge } from '../src/photo/algo/refine'
import { contentScale } from '../src/photo/algo/seam'

interface Pic {
  px: Uint8ClampedArray
  w: number
  h: number
}
const EX = 'public/ex/',
  OWN = '/tmp/pics/',
  AWAY = '/tmp/photoalgo-out/'
const load = (f: string): Pic => {
  const b = execFileSync(
    'python3',
    [
      '-I',
      '-c',
      "import sys,struct\nfrom PIL import Image\ni=Image.open(sys.argv[1]).convert('RGBA')\nsys.stdout.buffer.write(struct.pack('<II',*i.size)+i.tobytes())",
      f,
    ],
    { maxBuffer: 1 << 28 },
  )
  return { w: b.readUInt32LE(0), h: b.readUInt32LE(4), px: new Uint8ClampedArray(b.subarray(8)) }
}
const png = ({ px, w, h }: Pic) => {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  const part = (t: string, d: Buffer) => {
      const b = Buffer.concat([Buffer.from(t), d]),
        l = Buffer.alloc(4),
        c = Buffer.alloc(4)
      l.writeUInt32BE(d.length)
      c.writeUInt32BE(crc32(b) >>> 0)
      return Buffer.concat([l, b, c])
    },
    H = Buffer.alloc(13)
  H.writeUInt32BE(w)
  H.writeUInt32BE(h, 4)
  H.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    part('IHDR', H),
    part('IDAT', deflateSync(raw, { level: 4 })),
    part('IEND', Buffer.alloc(0)),
  ])
}
const row = (list: Pic[], gap = 8): Pic => {
  const w = list.reduce((s, p) => s + p.w + gap, -gap),
    h = Math.max(...list.map(p => p.h)),
    px = new Uint8ClampedArray(w * h * 4).fill(255)
  let x = 0
  for (const p of list) {
    for (let y = 0; y < p.h; y++) px.set(p.px.subarray(y * p.w * 4, (y + 1) * p.w * 4), (y * w + x) * 4)
    x += p.w + gap
  }
  return { px, w, h }
}
const col = (list: Pic[], gap = 8): Pic => {
  const h = list.reduce((s, p) => s + p.h + gap, -gap),
    w = Math.max(...list.map(p => p.w)),
    px = new Uint8ClampedArray(w * h * 4).fill(255)
  let y = 0
  for (const p of list) {
    for (let v = 0; v < p.h; v++) px.set(p.px.subarray(v * p.w * 4, (v + 1) * p.w * 4), (y + v) * w * 4)
    y += p.h + gap
  }
  return { px, w, h }
}
const tint = (p: Pic, m: Uint8Array): Pic => {
  const px = p.px.slice()
  for (let i = 0; i < m.length; i++) for (let s = 0; s < 3; s++) px[i * 4 + s] += ((([255, 0, 80][s] - px[i * 4 + s]) * m[i]) / 255) * 0.6
  return { ...p, px }
}
const on = (p: Pic, m: Uint8Array, c = [40, 200, 90]): Pic => {
  const px = p.px.slice()
  for (let i = 0; i < m.length; i++) for (let s = 0; s < 3; s++) px[i * 4 + s] = c[s] + ((px[i * 4 + s] - c[s]) * m[i]) / 255
  return { ...p, px }
}
const zoom = (p: Pic, x: number, y: number, w: number, h: number, z: number): Pic => {
  const px = new Uint8ClampedArray(w * z * h * z * 4)
  for (let v = 0; v < h * z; v++)
    for (let u = 0; u < w * z; u++) {
      const s = ((y + Math.floor(v / z)) * p.w + x + Math.floor(u / z)) * 4
      px.set(p.px.subarray(s, s + 4), (v * w * z + u) * 4)
    }
  return { px, w: w * z, h: h * z }
}
const oval = (p: Pic, cx: number, cy: number, rx: number, ry = rx, m = new Uint8Array(p.w * p.h)) => {
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const a = Math.max(0, Math.min(1, (1 - Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry)) * Math.min(rx, ry) + 0.5))
      m[y * p.w + x] = Math.max(m[y * p.w + x], a * 255)
    }
  return m
}
const poly = (p: Pic, pts: number[][]) => {
  const m = new Uint8Array(p.w * p.h)
  for (let y = 0; y < p.h; y++) {
    const xs: number[] = []
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = pts[i],
        [c, d] = pts[(i + 1) % pts.length]
      if (b <= y + 0.5 !== d <= y + 0.5) xs.push(a + ((y + 0.5 - b) / (d - b)) * (c - a))
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) m.fill(255, y * p.w + Math.round(xs[k]), y * p.w + Math.round(xs[k + 1]))
  }
  return m
}
const time = <T>(n: string, f: () => T): T => {
  const a = performance.now(),
    r = f()
  console.log(n.padEnd(34), (performance.now() - a).toFixed(0).padStart(6) + ' ms')
  return r
}
const save = (n: string, p: Pic, own = false) => {
  const d = own ? AWAY : 'test-out/'
  mkdirSync(d, { recursive: true })
  writeFileSync(`${d}photoalgo-${n}.png`, png(p))
  console.log('  -> ' + d + `photoalgo-${n}.png`)
}
const only = process.argv[2]?.split(','),
  want = (n: string) => !only || only.includes(n),
  have = existsSync(OWN)
/** What was brushed, drawn on the picture. */
const strokes = (p: Pic, s: [string, number[][], number][]): Pic => {
  const q = { ...p, px: p.px.slice() }
  for (const [k, pts, r] of s)
    pts.forEach((a, i) => {
      const b = pts[i + 1] ?? a,
        n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3) + 1
      for (let t = 0; t <= n; t++)
        for (let v = -r; v <= r; v++)
          for (let u = -r; u <= r; u++)
            if (u * u + v * v <= r * r) {
              const x = Math.floor(a[0] + ((b[0] - a[0]) * t) / n + u),
                y = Math.floor(a[1] + ((b[1] - a[1]) * t) / n + v)
              if (x >= 0 && y >= 0 && x < p.w && y < p.h) q.px.set(k === 'add' ? [0, 230, 80, 255] : [230, 30, 30, 255], (y * p.w + x) * 4)
            }
    })
  return q
}

if (want('fill')) {
  const fill = (n: string, p: Pic, m: Uint8Array) =>
      row([tint(p, m), { ...p, px: time(`fill ${n} ${p.w}x${p.h}`, () => contentFill(p.px, p.w, p.h, m)) }]),
    o = load(EX + 'ocean.jpg'),
    k = load(EX + 'skate.jpg'),
    b = load(EX + 'balloons.jpg'),
    m = load(EX + 'peaks.jpg')
  save(
    'fill',
    col([
      fill(
        'sun',
        o,
        poly(o, [
          [340, 320],
          [460, 320],
          [500, 640],
          [310, 640],
        ]),
      ),
      fill(
        'skateboard',
        k,
        poly(k, [
          [0, 370],
          [620, 280],
          [690, 300],
          [690, 380],
          [580, 480],
          [260, 570],
          [130, 510],
          [0, 420],
        ]),
      ),
      fill('mountain', m, oval(m, 450, 330, 90, 110)),
    ]),
  )
  const s = oval(b, 655, 320, 72, 110)
  save(
    'move',
    row([
      tint(b, s),
      { ...b, px: time('move', () => moveContent(b.px, b.w, b.h, s, -20, -190)) },
      { ...b, px: moveContent(b.px, b.w, b.h, s, 40, 230, { keep: true }) },
    ]),
  )
  if (have) {
    const a = load(OWN + 'photo.png'),
      r = load(OWN + 'rocket.png'),
      f = load(OWN + 'flower.png')
    save(
      'fill',
      col([
        fill(
          'tower',
          a,
          poly(a, [
            [260, 20],
            [370, 20],
            [540, 200],
            [540, 560],
            [80, 560],
            [120, 180],
          ]),
        ),
        fill(
          'rocket',
          r,
          poly(r, [
            [445, 180],
            [515, 180],
            [525, 610],
            [440, 610],
          ]),
        ),
        fill('flower', f, oval(f, 460, 330, 230, 225)),
      ]),
      true,
    )
  }
}
if (want('heal')) {
  {
    const p = load(EX + 'coffee.jpg'),
      w = 602,
      h = 602,
      m = new Uint8Array(w * h)
    for (let y = 1; y < 601; y++) m.fill(255, y * w + 1, y * w + 601)
    const c = (d: number) => {
        const q = new Uint8ClampedArray(w * h * 4)
        for (let y = 0; y < h; y++) q.set(p.px.subarray((y * p.w + d) * 4, (y * p.w + d + w) * 4), y * w * 4)
        return q
      },
      a = c(0),
      b = c(200)
    for (let i = 0; i < 4; i++) time('heal 600x600', () => heal(a, b, m, w, h))
  }
  const spots = (p: Pic, pts: number[][]) => {
    const bad = p.px.slice()
    for (const [x, y, r] of pts) {
      const m = oval(p, x, y, r)
      for (let i = 0; i < m.length; i++)
        if (m[i]) for (let s = 0; s < 3; s++) bad[i * 4 + s] += ((([80, 35, 30][s] - bad[i * 4 + s]) * m[i]) / 255) * 0.75
    }
    let out: Uint8ClampedArray = bad
    for (const [x, y, r] of pts) {
      const m = oval(p, x, y, r * 1.6)
      out = time('one-click spot', () => healSpot(out, p.w, p.h, m))
    }
    return [
      { ...p, px: bad },
      { ...p, px: out },
    ]
  }
  const s = load(EX + 'skate.jpg')
  save(
    'heal',
    row(
      spots(s, [
        [120, 650, 12],
        [420, 700, 9],
        [600, 610, 14],
        [300, 245, 10],
        [650, 90, 9],
      ]),
    ),
  )
  if (have) {
    const a = load(OWN + 'astro.png'),
      c = load(OWN + 'cat.png')
    save(
      'heal',
      col([
        row(
          spots(a, [
            [262, 175, 4],
            [285, 95, 5],
            [235, 165, 3],
            [120, 330, 7],
            [200, 380, 6],
          ]).map(p => zoom(p, 60, 60, 280, 340, 3)),
        ),
        row(
          spots(c, [
            [500, 420, 9],
            [380, 200, 8],
            [640, 330, 7],
            [300, 420, 10],
            [600, 480, 6],
          ]),
        ),
      ]),
      true,
    )
  }
}
if (want('pick')) {
  const pick = (n: string, p: Pic, s: [string, number[][], number][]) => {
    const q = time(`quick selection ${n}: prepare`, () => new QuickPick(p.px, p.w, p.h))
    for (const [k, pts, r] of s) time('  stroke', () => (k === 'add' ? q.add(pts, r) : q.subtract(pts, r)))
    return row([
      strokes(p, s),
      on(
        p,
        time('  mask', () => q.mask()),
        [255, 0, 200],
      ),
    ])
  }
  const b = load(EX + 'balloons.jpg'),
    d = load(EX + 'drive.jpg'),
    h = load(EX + 'headphones.jpg')
  save(
    'pick',
    col([
      pick('balloon', b, [
        [
          'add',
          [
            [400, 230],
            [400, 500],
          ],
          14,
        ],
      ]),
      pick('car', d, [
        [
          'add',
          [
            [250, 440],
            [400, 400],
            [600, 460],
          ],
          14,
        ],
        [
          'add',
          [
            [400, 500],
            [640, 500],
          ],
          10,
        ],
        [
          'sub',
          [
            [130, 540],
            [280, 545],
          ],
          6,
        ],
      ]),
      pick('headphones', h, [
        [
          'add',
          [
            [250, 200],
            [400, 120],
            [560, 200],
            [620, 480],
          ],
          12,
        ],
        [
          'add',
          [
            [200, 400],
            [230, 560],
          ],
          14,
        ],
        [
          'add',
          [
            [690, 520],
            [680, 640],
          ],
          12,
        ],
      ]),
    ]),
  )
  const m = time('magnetic lasso: prepare', () => magnetic(b.px, b.w, b.h)),
    l = [
      [400, 178],
      [535, 330],
      [405, 545],
      [270, 330],
      [400, 178],
    ],
    v = { ...b, px: b.px.slice() }
  for (let i = 0; i + 1 < l.length; i++)
    for (const [x, y] of time('  path', () => m.path(l[i][0], l[i][1], l[i + 1][0], l[i + 1][1])))
      for (let k = 0; k < 4; k++) v.px.set([0, 255, 255, 255], ((Math.floor(y) + (k >> 1)) * b.w + Math.floor(x) + (k & 1)) * 4)
  save(
    'edges',
    row([
      v,
      on(
        b,
        time('wand', () => wand(b.px, b.w, b.h, 400, 40, { tolerance: 40, contiguous: true, antialias: true, sample: 5 })),
      ),
    ]),
  )
  if (have) {
    const f = load(OWN + 'flower.png'),
      c = load(OWN + 'cat.png'),
      t = load(OWN + 'photo.png')
    save(
      'pick',
      col([
        pick('flower', f, [
          [
            'add',
            [
              [380, 250],
              [540, 400],
            ],
            18,
          ],
        ]),
        pick('cat', c, [
          [
            'add',
            [
              [300, 80],
              [500, 250],
              [420, 420],
              [250, 400],
            ],
            20,
          ],
        ]),
        pick('tower', t, [
          [
            'add',
            [
              [310, 80],
              [310, 480],
            ],
            14,
          ],
        ]),
      ]),
      true,
    )
  }
}
if (want('refine')) {
  const cutout = (n: string, p: Pic, m: Uint8Array, R: number, z: number[]) => {
    const a = time(`refine ${n}`, () => refineEdge(p.px, p.w, p.h, m, { radius: R, smart: true })),
      q = { ...p, px: time('  clean the fringe', () => decontaminate(p.px, p.w, p.h, a, 1)) }
    return col([
      row([on(p, m), on(q, a)]),
      row([zoom(on(p, m), z[0], z[1], z[2], z[3], z[4]), zoom(on(q, a), z[0], z[1], z[2], z[3], z[4])]),
    ])
  }
  const d = load(EX + 'drive.jpg')
  save(
    'refine',
    cutout(
      'tree',
      d,
      new QuickPick(d.px, d.w, d.h)
        .add(
          [
            [350, 230],
            [420, 300],
            [300, 300],
            [520, 290],
          ],
          16,
        )
        .mask(),
      14,
      [200, 150, 200, 130, 4],
    ),
  )
  if (have) {
    const a = load(OWN + 'astro.png')
    save(
      'refine',
      cutout(
        'hair',
        a,
        new QuickPick(a.px, a.w, a.h)
          .add(
            [
              [280, 60],
              [230, 90],
              [330, 90],
              [360, 130],
              [220, 140],
              [280, 200],
              [280, 270],
              [250, 330],
            ],
            14,
          )
          .add(
            [
              [120, 400],
              [400, 400],
              [300, 560],
              [100, 600],
            ],
            16,
          )
          .add(
            [
              [230, 280],
              [270, 260],
              [340, 290],
              [370, 330],
              [300, 360],
              [190, 330],
            ],
            8,
          )
          .mask(),
        10,
        [180, 10, 160, 110, 4],
      ),
      true,
    )
  }
}
if (want('scale')) {
  const scale = (n: string, p: Pic, w: number, h: number, o = {}): Pic => ({
      px: time(`scale ${n} ${p.w}x${p.h} to ${w}x${h}`, () => contentScale(p.px, p.w, p.h, w, h, o)),
      w,
      h,
    }),
    b = load(EX + 'balloons.jpg'),
    o = load(EX + 'ocean.jpg')
  save(
    'scale',
    col([
      row([b, scale('balloons', b, 560, 810), scale('balloons', b, 1100, 810)]),
      row([o, scale('ocean', o, 1150, 810), scale('ocean', o, 810, 560)]),
    ]),
  )
  if (have) {
    const t = load(OWN + 'photo.png'),
      a = load(OWN + 'astro.png')
    save(
      'scale',
      col([
        row([t, scale('tower', t, 650, 640), scale('tower', t, 1250, 640)]),
        row([
          a,
          scale('person', a, 450, 640, { skin: true }),
          scale('person, protected', a, 450, 640, { protect: oval(a, 280, 130, 110, 130) }),
        ]),
      ]),
      true,
    )
  }
}
