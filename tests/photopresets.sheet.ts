// Contact sheets of the built-in photo content, for looking at: npx tsx tests/photopresets.sheet.ts [tips patterns ...]
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

function png(path: string, w: number, h: number, rgb: Uint8Array) {
  const chunk = (t: string, d: Buffer) => {
    const b = Buffer.concat([Buffer.from(t), d]),
      o = Buffer.alloc(b.length + 8)
    o.writeUInt32BE(d.length, 0)
    b.copy(o, 4)
    o.writeUInt32BE(crc32(b) >>> 0, b.length + 4)
    return o
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1)
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}
/** 3 by 5 dot digits, one number per row, top row first */
const DIGITS = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717']
/** A grid of numbered cells; draw gives the color at u, v (0 to 1) of item i. */
function sheet(name: string, n: number, cols: number, cw: number, ch: number, draw: (i: number) => (x: number, y: number) => number[]) {
  const W = cols * (cw + 4) + 4,
    H = Math.ceil(n / cols) * (ch + 4) + 4,
    px = new Uint8Array(W * H * 3).fill(128)
  for (let i = 0; i < n; i++) {
    const ox = 4 + (i % cols) * (cw + 4),
      oy = 4 + ((i / cols) | 0) * (ch + 4),
      f = draw(i)
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++)
        px.set(
          f(x, y).map(v => Math.max(0, Math.min(255, Math.round(v)))),
          ((oy + y) * W + ox + x) * 3,
        )
    String(i)
      .split('')
      .forEach((c, k) => {
        for (let y = -1; y < 11; y++)
          for (let x = -1; x < 7; x++) {
            const on = x >= 0 && y >= 0 && x < 6 && y < 10 && (+DIGITS[+c][y >> 1] >> (2 - (x >> 1))) & 1
            px.set(on ? [255, 210, 0] : [20, 20, 20], ((oy + 2 + y) * W + ox + 2 + k * 8 + x) * 3)
          }
      })
  }
  png(`test-out/photo-${name}.png`, W, H, px)
}

const want = process.argv.slice(2),
  on = (k: string) => !want.length || want.includes(k)
mkdirSync('test-out', { recursive: true })
if (on('tips')) {
  const { TIPS, tip } = await import('../src/photo/presets/tips')
  const t0 = Date.now(),
    all = TIPS.map(t => tip(t.id)!)
  console.log('tips', all.length, Date.now() - t0, 'ms')
  for (let p = 0; p * 24 < all.length; p++)
    sheet(`tips${p}`, Math.min(24, all.length - p * 24), 6, 256, 256, i => {
      const t = all[p * 24 + i]
      return (x, y) => {
        const x0 = (x * t.w) / 256,
          y0 = (y * t.h) / 256
        let s = 0
        for (let b = 0; b < 2; b++)
          for (let a = 0; a < 2; a++)
            s += t.a[Math.min(t.h - 1, (y0 + (b * t.h) / 512) | 0) * t.w + Math.min(t.w - 1, (x0 + (a * t.w) / 512) | 0)]
        s /= 4
        return [s, s, s]
      }
    })
}
if (on('patterns')) {
  const { PATTERNS } = await import('../src/photo/presets/patterns')
  const t0 = Date.now(),
    all = PATTERNS.map(p => ({ ...p, d: p.make() }))
  console.log('patterns', all.length, Date.now() - t0, 'ms')
  for (let p = 0; p * 20 < all.length; p++)
    sheet(`patterns${p}`, Math.min(20, all.length - p * 20), 5, 340, 340, i => {
      const t = all[p * 20 + i]
      // shown at full size, two tiles each way, so seams would be seen
      return (x, y) => {
        const k = ((y % t.h) * t.w + (x % t.w)) * 4
        return [t.d[k], t.d[k + 1], t.d[k + 2]]
      }
    })
}
if (on('gradients')) {
  const { GRADIENTS } = await import('../src/photo/presets/gradients')
  const all = GRADIENTS.flatMap(g => g.items)
  sheet('gradients', all.length, 4, 300, 36, i => {
    const g = all[i]
    const sample = <T extends { at: number; mid?: number }>(s: T[], t: number, f: (a: T, b: T, k: number) => number[]) => {
      let j = 0
      while (j < s.length - 2 && t > s[j + 1].at) j++
      const a = s[j],
        b = s[j + 1] ?? a,
        k = Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at || 1)))
      return f(a, b, Math.pow(k, Math.log(0.5) / Math.log(a.mid ?? 0.5)))
    }
    return (x, y) => {
      const t = x / 299,
        c = sample(g.stops, t, (a, b, k) => a.c.map((v, n) => (v + (b.c[n] - v) * k) * 255)),
        al = sample(g.alpha, t, (a, b, k) => [a.a + (b.a - a.a) * k])[0]
      const bg = ((x >> 3) + (y >> 3)) & 1 ? 200 : 240
      return c.map(v => bg + (v - bg) * al)
    }
  })
}
if (on('shapes')) {
  const { CUSTOM_SHAPES } = await import('../src/photo/presets/shapes')
  const S = 150,
    Q = 3
  const masks = CUSTOM_SHAPES.map(s => {
    const n = S * Q,
      m = new Uint8Array(n * n),
      k = (n - 16 * Q) / Math.max(1, s.ar),
      kx = k * s.ar,
      ox = (n - kx) / 2,
      oy = (n - k) / 2
    for (const sub of s.subs) {
      const pts: number[][] = [],
        q = sub.pts
      for (let i = 0; i < q.length; i++) {
        const a = q[i],
          b = q[(i + 1) % q.length]
        for (let t = 0; t < 1; t += 1 / 20) {
          const u = 1 - t
          pts.push([
            ox + kx * (u * u * u * a.x + 3 * u * u * t * a.ox + 3 * u * t * t * b.ix + t * t * t * b.x),
            oy + k * (u * u * u * a.y + 3 * u * u * t * a.oy + 3 * u * t * t * b.iy + t * t * t * b.y),
          ])
        }
      }
      for (let y = 0; y < n; y++) {
        const xs: number[] = []
        pts.forEach(([ax, ay], i) => {
          const [bx, by] = pts[(i + 1) % pts.length]
          if (ay > y + 0.5 !== by > y + 0.5) xs.push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax))
        })
        xs.sort((a, b) => a - b)
        for (let i = 0; i + 1 < xs.length; i += 2)
          for (let x = Math.max(0, Math.round(xs[i])); x < Math.min(n, Math.round(xs[i + 1])); x++)
            m[y * n + x] = sub.op === 'sub' ? 0 : sub.op === 'xor' ? m[y * n + x] ^ 1 : 1
      }
    }
    return m
  })
  for (let p = 0; p * 48 < masks.length; p++)
    sheet(`shapes${p}`, Math.min(48, masks.length - p * 48), 8, S, S, i => {
      const m = masks[p * 48 + i]
      return (x, y) => {
        let s = 0
        for (let b = 0; b < Q; b++) for (let a = 0; a < Q; a++) s += m[(y * Q + b) * S * Q + x * Q + a]
        const v = 245 - (215 * s) / (Q * Q)
        return [v, v, v]
      }
    })
}
if (on('looks')) {
  const { LOOKS } = await import('../src/photo/presets/looks')
  // a little scene: sky, sun, hills, skin tones, color patches and a gray ramp
  const scene = (u: number, v: number): [number, number, number] => {
    if (v > 0.9) return [u, u, u]
    if (v > 0.78) {
      const c = [
        [0.8, 0.15, 0.15],
        [0.95, 0.55, 0.1],
        [0.95, 0.85, 0.15],
        [0.2, 0.6, 0.25],
        [0.15, 0.6, 0.75],
        [0.15, 0.25, 0.65],
        [0.55, 0.25, 0.65],
        [0.95, 0.75, 0.62],
        [0.72, 0.5, 0.38],
        [0.38, 0.24, 0.17],
      ][(u * 10) | 0]
      return c as [number, number, number]
    }
    if ((u - 0.72) ** 2 + (v - 0.2) ** 2 < 0.008) return [1, 0.92, 0.65]
    const h1 = 0.55 + 0.08 * Math.sin(u * 7 + 1),
      h2 = 0.66 + 0.05 * Math.sin(u * 11 + 3)
    if (v > h2) return [0.2 + 0.1 * u, 0.38 - (v - h2), 0.12]
    if (v > h1) return [0.28, 0.42, 0.42]
    const t = v / 0.65
    return [0.25 + 0.65 * t * t, 0.48 + 0.34 * t, 0.85 - 0.1 * t]
  }
  sheet('looks', LOOKS.length + 1, 6, 240, 170, i => {
    const f = i ? LOOKS[i - 1].f : (r: number, g: number, b: number) => [r, g, b]
    return (x, y) => f(...scene(x / 240, y / 170)).map(v => v * 255)
  })
}
