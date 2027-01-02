import type { Layer, MaskPoint } from '../core/types'
import { num, vec, bezier } from '../core/anim'
import { capsSame, pieces } from '../core/textmarks'

const css = (c: number[], a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`
type Ctx = OffscreenCanvasRenderingContext2D
export function canvas(w: number, h: number) {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)))
  return { c, x: c.getContext('2d', { willReadFrequently: false })! as Ctx }
}

// Safari has no canvas filters and only newer versions space letters, so both have hand-made stand-ins.
const probe = canvas(4, 4).x as any,
  FILTER = 'filter' in probe,
  SPACING = 'letterSpacing' in probe
/** Blur a canvas in place by shrinking and enlarging it. */
function soften(src: OffscreenCanvas, r: number): OffscreenCanvas {
  let cur = src
  for (let left = r; left > 0.4;) {
    const k = Math.min(8, Math.max(1.2, left * 0.9)),
      a = canvas(src.width / k, src.height / k),
      b = canvas(src.width, src.height)
    for (const x of [a.x, b.x]) {
      x.imageSmoothingEnabled = true
      x.imageSmoothingQuality = 'high'
    }
    a.x.drawImage(cur, 0, 0, a.c.width, a.c.height)
    b.x.drawImage(a.c, 0, 0, src.width, src.height)
    cur = b.c
    left -= k * 0.8
  }
  return cur
}
function textWidth(x: Ctx, s: string, track: number) {
  return SPACING || !track ? x.measureText(s).width : x.measureText(s).width + track * [...s].length
}
function eachRun(x: Ctx, s: string, px: number, track: number, f: (s: string, px: number) => void) {
  if (SPACING || !track) return f(s, px)
  let at = px
  for (const ch of s) {
    f(ch, at)
    at += x.measureText(ch).width + track
  }
}

// ---- text ---------------------------------------------------------------
export { TEXT_ANIMS } from '../core/textAnims'
import { lettersFor, type Letters, type Move } from '../plus/run'
const bounceOut = (x: number) => {
  const n = 7.5625,
    d = 2.75
  if (x < 1 / d) return n * x * x
  if (x < 2 / d) {
    x -= 1.5 / d
    return n * x * x + 0.75
  }
  if (x < 2.5 / d) {
    x -= 2.25 / d
    return n * x * x + 0.9375
  }
  x -= 2.625 / d
  return n * x * x + 0.984375
}
interface Unit {
  dx: number
  dy: number
  sc: number
  sx: number
  sy: number
  rot: number
  a: number
  blur: number
  as?: string
}
const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453
  return x - Math.floor(x)
}
const SETTLE = {
  out: (u: number) => bezier([0.16, 1, 0.3, 1], u),
  back: (u: number) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2),
  bounce: (u: number) => bounceOut(u),
  in: (u: number) => bezier([0.6, 0.05, 0.9, 0.5], u),
}
/** A letter partway through an animation the server sent. */
function plusUnit(d: Letters, u: number, size: number, i: number): Unit {
  const v = (m: Move | undefined, n: number) =>
      m ? m[0] * (1 - SETTLE[m[2] ?? 'out'](u)) * (1 - (m[1] ?? 0) + (m[1] ?? 0) * (rnd(i, n) * 2 - 1)) : 0,
    set = d.scramble && u < 0.55 + 0.4 * rnd(i, 9) ? [...d.scramble] : null
  return {
    dx: v(d.dx, 1) * size,
    dy: v(d.dy, 2) * size,
    sc: Math.max(0.01, 1 - v(d.sc, 3)),
    sx: Math.max(0.01, 1 - v(d.sx, 4)),
    sy: Math.max(0.01, 1 - v(d.sy, 5)),
    rot: v(d.rot, 6),
    blur: Math.abs(v(d.blur, 7)) * size,
    a: Math.min(1, Math.max(0, u) * (d.a ?? 3)),
    ...(set ? { as: set[Math.floor(rnd(i, Math.floor(u * 22) + 11) * set.length)] } : {}),
  }
}
/** u: 0 = hidden, 1 = settled */
function animUnit(name: string, u: number, size: number, i: number): Unit {
  const r: Unit = { dx: 0, dy: 0, sc: 1, sx: 1, sy: 1, rot: 0, a: 1, blur: 0 }
  if (name === 'None' || u >= 1) return r
  if (u <= 0) {
    r.a = 0
    return r
  }
  const plus = lettersFor(name)
  if (plus) return plusUnit(plus, u, size, i)
  const e = bezier([0.16, 1, 0.3, 1], u),
    back = 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2)
  r.a = Math.min(1, u * 2.5)
  if (name === 'Rise') r.dy = (1 - e) * size * 0.9
  else if (name === 'Drop') r.dy = -(1 - e) * size * 0.9
  else if (name === 'Pop') r.sc = Math.max(0.01, back)
  else if (name === 'Bounce') {
    r.dy = (1 - bounceOut(u)) * size * 0.95
    r.a = Math.min(1, u * 3)
  } else if (name === 'Wave') {
    r.dy = (1 - e) * size * 0.7 * Math.sin(i * 0.9 + 0.4)
    r.a = Math.min(1, u * 2.5)
  } else if (name === 'Elastic') {
    const eo = u <= 0 ? 0 : u >= 1 ? 1 : Math.pow(2, -10 * u) * Math.sin(((u * 10 - 0.75) * (2 * Math.PI)) / 3) + 1
    r.sc = Math.max(0.01, eo)
    r.a = Math.min(1, u * 4)
  } else if (name === 'Zoom out') {
    r.sc = 1 + (1 - e) * 2
    r.blur = (1 - e) * size * 0.08
  } else if (name === 'Typewriter') r.a = u > 0.5 ? 1 : 0
  else if (name === 'Slide') {
    r.dx = (1 - e) * size * 1.6
    r.blur = (1 - e) * size * 0.05
  } else if (name === 'Spin') {
    r.rot = (1 - e) * -120
    r.sc = Math.max(0.01, e)
  } else if (name === 'Roll') {
    r.rot = (1 - e) * -90
    r.dx = (1 - e) * size * 0.45
    r.sc = Math.max(0.1, e)
  } else if (name === 'Blur') {
    r.a = u
    r.blur = (1 - e) * size * 0.35
  } else if (name === 'Flicker') {
    const k = Math.sin((u * 37 + i * 3.1) * 7.3)
    r.a = u > 0.85 ? 1 : k > 0.1 ? 0.9 : 0.08
  } else if (name === 'Stretch') {
    r.sx = Math.max(0.01, e)
    r.a = Math.min(1, u * 3)
  }
  return r
}
export interface TextLayout {
  lines: { s: string; w: number; x: number; y: number; /** where it starts in the whole text */ at: number }[]
  w: number
  h: number
  size: number
  font: string
  lead: number
  track: number
}
const measure = canvas(4, 4).x
export function layoutText(l: Layer, comp: { w: number; h: number }, lt: number): TextLayout {
  const d = l.text!,
    size = Math.max(1, num(l.p.size, lt, 100)),
    track = (num(l.p.track, lt, 0) / 1000) * size,
    lead = (size * num(l.p.lead, lt, 110)) / 100
  const font = `${d.italic ? 'italic ' : ''}${d.weight} ${size}px "${d.font}", "Segoe UI", sans-serif`
  measure.font = font
  ;(measure as any).letterSpacing = track + 'px'
  const raw = (d.caps ? (d.marks?.length ? capsSame(d.text) : d.text.toUpperCase()) : d.text).split('\n')
  let from = 0
  const ws = raw.map(s => Math.max(0, textWidth(measure, s, track) - (s ? track : 0)))
  const W = Math.max(1, ...ws),
    H = size + lead * (raw.length - 1)
  const x0 = comp.w / 2 - W / 2,
    y0 = comp.h / 2 - H / 2 + size * 0.82
  return {
    lines: raw.map((s, i) => ({
      s,
      w: ws[i],
      x: x0 + (d.align === 'center' ? (W - ws[i]) / 2 : d.align === 'right' ? W - ws[i] : 0),
      y: y0 + i * lead,
      at: (from += s.length + 1) - s.length - 1,
    })),
    w: W,
    h: H,
    size,
    font,
    lead,
    track,
  }
}
/** Which word is being said, and how long ago it started. Times that don't match the words any more (someone edited them) are spread out evenly. */
function litAt(l: Layer, lt: number, n: number): { i: number; since: number } {
  let w = l.text!.words ?? []
  if (!w.length || !n) return { i: -1, since: 0 }
  if (w.length !== n) {
    const a = w[0][0],
      b = w.at(-1)![1],
      d = (b - a) / n
    w = Array.from({ length: n }, (_, i) => [a + i * d, a + (i + 1) * d])
  }
  let i = -1
  for (let k = 0; k < n; k++) if (lt >= w[k][0] - 1e-3) i = k
  return { i, since: i >= 0 ? lt - w[i][0] : 0 }
}
/** Changes whenever the lit words would look different, so still moments don't have to be drawn again. */
export const litKey = (l: Layer, lt: number) => {
  const d = l.text!
  if (!d.lit || !d.words?.length) return ''
  const { i, since } = litAt(l, lt, d.text.split(/\s+/).filter(Boolean).length)
  return i + (d.lit.mode === 'pop' && since < 0.14 ? ':' + since.toFixed(3) : '')
}
export function drawText(x: Ctx, l: Layer, comp: { w: number; h: number }, t: number, k: number) {
  const lt = t - l.start,
    d = l.text!,
    L = layoutText(l, comp, lt)
  const fill = css(vec(l.p.fill, lt, [1, 1, 1])),
    sw = num(l.p.strokeW, lt),
    stroke = css(vec(l.p.stroke, lt, [0, 0, 0]))
  const fillB = d.fillB ? css(d.fillB) : null,
    gloss = !!d.gloss
  x.setTransform(k, 0, 0, k, 0, 0)
  x.font = L.font
  ;(x as any).letterSpacing = L.track + 'px'
  x.lineJoin = 'round'
  x.textBaseline = 'alphabetic'
  const inOn = d.animIn !== 'None' && d.animInDur > 0,
    outOn = d.animOut !== 'None' && d.animOutDur > 0
  const tin = t - l.in,
    tout = l.out - t
  // a vertical gradient (and optional gloss band) in the glyph's own space, for chrome / holo / gold looks
  let ink = '' // the color of the word that's lit
  const paint = (py: number, own?: number[] | null): string | CanvasGradient => {
    if (ink) return ink
    const top = own ? css(own) : fill,
      low = own ? css(own.map(v => v * 0.62)) : fillB
    if (!fillB) return top
    const g = x.createLinearGradient(0, py - L.size * 0.95, 0, py + L.size * 0.12)
    g.addColorStop(0, top)
    if (gloss) {
      g.addColorStop(0.4, 'rgba(255,255,255,0.95)')
      g.addColorStop(0.47, top)
    }
    g.addColorStop(1, low!)
    return g
  }
  const draw = (s: string, px: number, py: number, from: number) => {
    if (sw > 0) {
      x.strokeStyle = stroke
      x.lineWidth = sw * 2
      eachRun(x, s, px, L.track, (c, at) => x.strokeText(c, at, py))
    }
    const bits = d.marks?.length && !ink ? pieces(d.marks, from, from + s.length) : null
    if (!bits || (bits.length === 1 && !bits[0].c)) {
      x.fillStyle = paint(py)
      eachRun(x, s, px, L.track, (c, at) => x.fillText(c, at, py))
      return
    }
    // each stretch of one color on its own, starting where it would sit in the whole line
    for (const b of bits) {
      const t = s.slice(b.a - from, b.b - from)
      if (!t.trim()) continue
      x.fillStyle = paint(py, b.c)
      eachRun(x, t, px + textWidth(x, s.slice(0, b.b - from), L.track) - textWidth(x, t, L.track), L.track, (c, at) =>
        x.fillText(c, at, py),
      )
    }
  }
  // a mirrored copy flipped about a line just under the baseline, faded, like a reflection on a glossy floor
  const put = (s: string, px: number, py: number, from: number) => {
    if (d.mirror) {
      const a = x.globalAlpha,
        axis = py + L.size * 0.1
      x.save()
      x.globalAlpha = a * 0.28
      x.translate(0, axis * 2)
      x.scale(1, -1)
      draw(s, px, py, from)
      x.restore()
    }
    draw(s, px, py, from)
  }
  if (d.plate && d.plate.o > 0) {
    // it comes and goes with the words, a little ahead of them
    const show = Math.max(0, Math.min(1, inOn ? tin / (d.animInDur * 0.4) : 1, outOn ? tout / (d.animOutDur * 0.4) : 1)),
      m = L.size * 0.26,
      P = new Path2D()
    for (const n of L.lines) if (n.s.trim()) P.roundRect(n.x - m, n.y - L.size * 0.95, n.w + m * 2, L.size * 1.26, L.size * 0.2)
    if (show > 0) {
      x.globalAlpha = (d.plate.o / 100) * show
      x.fillStyle = css(d.plate.c)
      x.fill(P)
      x.globalAlpha = 1
    }
  }
  const lights = d.lit && d.words?.length ? { ...litAt(l, lt, d.text.split(/\s+/).filter(Boolean).length), lit: d.lit } : null
  if (d.lit && d.words?.length && !(inOn && tin < d.animInDur) && !(outOn && tout < d.animOutDur)) {
    const { i: on, since } = litAt(l, lt, d.text.split(/\s+/).filter(Boolean).length),
      lit = css(d.lit.color),
      mode = d.lit.mode
    let i = 0
    for (const n of L.lines) {
      let pre = ''
      for (const p of n.s.split(/(\s+)/)) {
        if (p.trim()) {
          const px = n.x + textWidth(x, pre, L.track),
            w = textWidth(x, p, L.track),
            now = i === on,
            past = mode === 'fill' && i < on
          if (now && mode === 'box') {
            const m = L.size * 0.14,
              r = L.size * 0.16
            x.fillStyle = lit
            x.beginPath()
            x.roundRect(px - m, n.y - L.size * 0.86, w + m * 2, L.size * 1.1, r)
            x.fill()
          }
          ink = (now && mode !== 'box') || past ? lit : ''
          if (now && mode === 'pop') {
            const u = Math.min(1, since / 0.13),
              k = 1 + (0.09 * Math.sin(Math.min(1, u) * Math.PI * 0.72)) / Math.sin(Math.PI * 0.72),
              cx = px + w / 2,
              cy = n.y - L.size * 0.35
            x.save()
            x.translate(cx, cy)
            x.scale(k, k)
            put(p, -w / 2, L.size * 0.35, n.at + pre.length)
            x.restore()
          } else put(p, px, n.y, n.at + pre.length)
          ink = ''
          i++
        }
        pre += p
      }
    }
    return
  }
  if (!(inOn && tin < d.animInDur) && !(outOn && tout < d.animOutDur)) {
    for (const n of L.lines) put(n.s, n.x, n.y, n.at)
    return
  }
  const units: { s: string; x: number; y: number; w: number; at: number }[] = []
  for (const n of L.lines) {
    if (d.animBy === 'line') {
      units.push({ s: n.s, x: n.x, y: n.y, w: n.w, at: n.at })
      continue
    }
    const parts = d.animBy === 'word' ? n.s.split(/(\s+)/) : [...n.s]
    let pre = ''
    for (const p of parts) {
      if (p.trim()) units.push({ s: p, x: n.x + textWidth(x, pre, L.track), y: n.y, w: textWidth(x, p, L.track), at: n.at + pre.length })
      pre += p
    }
  }
  const N = units.length,
    span = 0.45
  const prog = (time: number, dur: number, i: number) => (N > 1 ? (time / dur - (i / (N - 1)) * (1 - span)) / span : time / dur)
  // which word each piece belongs to, so the one being said is lit while it's still moving in
  const nth = (u: { at: number; s: string }) =>
    d.text
      .slice(0, u.at + 1)
      .split(/\s+/)
      .filter(Boolean).length - 1
  // Plus animations can start from the middle, the ends or anywhere
  const turn = (name: string, i: number) => {
    const o = N > 1 ? lettersFor(name)?.order : undefined,
      m = (N - 1) / 2
    return o === 'random'
      ? rnd(i, 21) * (N - 1)
      : o === 'middle'
        ? (Math.abs(i - m) * 2 * (N - 1)) / Math.max(1, N - 1)
        : o === 'ends'
          ? (m - Math.abs(i - m)) * 2
          : i
  }
  units.forEach((u, i) => {
    if (lights && d.animBy !== 'line') {
      const w = nth(u)
      ink = (w === lights.i && lights.lit.mode !== 'box') || (lights.lit.mode === 'fill' && w < lights.i) ? css(lights.lit.color) : ''
    }
    let a = animUnit('None', 1, L.size, i)
    if (inOn && tin < d.animInDur) a = animUnit(d.animIn, prog(tin, d.animInDur, turn(d.animIn, i)), L.size, i)
    else if (outOn && tout < d.animOutDur) a = animUnit(d.animOut, prog(tout, d.animOutDur, turn(d.animOut, N - 1 - i)), L.size, i)
    if (a.a <= 0) return
    const cx = u.x + u.w / 2,
      cy = u.y - L.size * 0.35
    x.save()
    x.globalAlpha = a.a
    if (a.blur > 0.3 && FILTER) x.filter = `blur(${(a.blur * k).toFixed(2)}px)`
    x.translate(cx + a.dx, cy + a.dy)
    x.rotate((a.rot * Math.PI) / 180)
    x.scale(a.sc * a.sx, a.sc * a.sy)
    if (a.blur > 0.3 && !FILTER) {
      x.globalAlpha = a.a / 13
      for (let q = 0; q < 13; q++) {
        const g = q * 2.4,
          d = q ? a.blur * Math.sqrt(q / 12) * 1.4 : 0
        x.save()
        x.translate(Math.cos(g) * d, Math.sin(g) * d)
        put(a.as ?? u.s, -u.w / 2, L.size * 0.35, u.at)
        x.restore()
      }
    } else put(a.as ?? u.s, -u.w / 2, L.size * 0.35, u.at)
    x.restore()
  })
}

// ---- shapes -------------------------------------------------------------
export const SHAPES = [
  'Rectangle',
  'Ellipse',
  'Triangle',
  'Polygon',
  'Star',
  'Heart',
  'Arrow',
  'Line',
  'Ring',
  'Cross',
  'Bolt',
  'Speech',
  'Path',
]
export function flatten(pts: MaskPoint[], closed: boolean, steps = 24): number[][] {
  const o: number[][] = [],
    n = pts.length
  if (!n) return o
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i],
      b = pts[(i + 1) % n]
    const straight = !a.ox && !a.oy && !b.ix && !b.iy,
      m = straight ? 1 : steps
    for (let s = 0; s < m; s++) {
      const u = s / m,
        v = 1 - u
      const f = (p: number, q: number, r: number, w: number) => v * v * v * p + 3 * v * v * u * q + 3 * v * u * u * r + u * u * u * w
      o.push([f(a.x, a.x + a.ox, b.x + b.ix, b.x), f(a.y, a.y + a.oy, b.y + b.iy, b.y)])
    }
  }
  if (!closed) o.push([pts[n - 1].x, pts[n - 1].y])
  return o
}
/** Outline(s) centred on 0,0. */
export function shapePaths(l: Layer, lt: number): { pts: number[][]; closed: boolean }[] {
  const s = l.shape!,
    w = num(l.p.w, lt, 300) / 2,
    h = num(l.p.h, lt, 300) / 2,
    k = s.kind
  const poly = (n: number, inner = 0) => {
    const o: number[][] = [],
      m = inner ? n * 2 : n
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 - Math.PI / 2,
        r = inner && i % 2 ? inner : 1
      o.push([Math.cos(a) * w * r, Math.sin(a) * h * r])
    }
    return o
  }
  const unit = (p: number[][]) => p.map(([x, y]) => [x * w, y * h])
  const ell = (a: number, b: number) =>
    Array.from({ length: 96 }, (_, i) => [Math.cos((i / 48) * Math.PI) * a, Math.sin((i / 48) * Math.PI) * b])
  const one = (pts: number[][], closed = true) => [{ pts, closed }]
  if (k === 'Path') return one(flatten(s.pts ?? [], !!s.closed), !!s.closed)
  if (k === 'Ellipse') return one(ell(w, h))
  if (k === 'Ring') {
    const r = num(l.p.inner, lt, 60) / 100
    return [...one(ell(w, h)), ...one(ell(w * r, h * r).reverse())]
  }
  if (k === 'Triangle') return one(poly(3))
  if (k === 'Polygon') return one(poly(Math.max(3, Math.round(num(l.p.points, lt, 6)))))
  if (k === 'Star') return one(poly(Math.max(3, Math.round(num(l.p.points, lt, 5))), num(l.p.inner, lt, 45) / 100))
  if (k === 'Heart')
    return one(
      Array.from({ length: 96 }, (_, i) => {
        const a = (i / 96) * Math.PI * 2
        return [
          Math.pow(Math.sin(a), 3) * w,
          (-(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16.5) * h,
        ]
      }),
    )
  if (k === 'Arrow')
    return one(
      unit([
        [-1, -0.35],
        [0.2, -0.35],
        [0.2, -1],
        [1, 0],
        [0.2, 1],
        [0.2, 0.35],
        [-1, 0.35],
      ]),
    )
  if (k === 'Line')
    return one(
      [
        [-w, 0],
        [w, 0],
      ],
      false,
    )
  if (k === 'Cross')
    return one(
      unit([
        [-0.33, -1],
        [0.33, -1],
        [0.33, -0.33],
        [1, -0.33],
        [1, 0.33],
        [0.33, 0.33],
        [0.33, 1],
        [-0.33, 1],
        [-0.33, 0.33],
        [-1, 0.33],
        [-1, -0.33],
        [-0.33, -0.33],
      ]),
    )
  if (k === 'Bolt')
    return one(
      unit([
        [0.25, -1],
        [-0.7, 0.15],
        [-0.05, 0.15],
        [-0.25, 1],
        [0.7, -0.2],
        [0.05, -0.2],
      ]),
    )
  if (k === 'Speech')
    return one([
      ...unit([
        [-1, -1],
        [1, -1],
        [1, 0.5],
        [-0.1, 0.5],
        [-0.5, 1],
        [-0.45, 0.5],
        [-1, 0.5],
      ]),
    ])
  const r = Math.min(num(l.p.round, lt, 0), w, h)
  if (r <= 0)
    return one(
      unit([
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]),
    )
  const o: number[][] = []
  for (const [cx, cy, a0] of [
    [w - r, -h + r, -90],
    [w - r, h - r, 0],
    [-w + r, h - r, 90],
    [-w + r, -h + r, 180],
  ])
    for (let i = 0; i <= 12; i++) {
      const a = ((a0 + i * 7.5) * Math.PI) / 180
      o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  return one(o)
}
export function drawShape(x: Ctx, l: Layer, comp: { w: number; h: number }, t: number, k: number) {
  const lt = t - l.start,
    paths = shapePaths(l, lt)
  x.setTransform(k, 0, 0, k, (comp.w / 2) * k, (comp.h / 2) * k)
  const fo = num(l.p.fillOp, lt, 100) / 100,
    sw = num(l.p.strokeW, lt),
    a = Math.min(num(l.p.trimA, lt), num(l.p.trimB, lt, 100)) / 100,
    b = Math.max(num(l.p.trimA, lt), num(l.p.trimB, lt, 100)) / 100,
    off = num(l.p.trimO, lt) / 360
  const P = new Path2D()
  for (const { pts, closed } of paths) {
    pts.forEach(([px, py], i) => (i ? P.lineTo(px, py) : P.moveTo(px, py)))
    if (closed) P.closePath()
  }
  if (fo > 0 && paths.some(p => p.closed)) {
    x.globalAlpha = fo
    x.fillStyle = css(vec(l.p.fill, lt, [1, 1, 1]))
    x.fill(P, 'nonzero')
    x.globalAlpha = 1
  }
  if (sw > 0 && b > a) {
    x.strokeStyle = css(vec(l.p.stroke, lt, [1, 1, 1]))
    x.lineWidth = sw
    x.lineJoin = 'round'
    x.lineCap = a > 0 || b < 1 || !paths[0]?.closed ? 'round' : 'butt'
    if (a > 0 || b < 1)
      for (const { pts, closed } of paths) {
        let len = 0
        const q = closed ? [...pts, pts[0]] : pts
        for (let i = 1; i < q.length; i++) len += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])
        const one = new Path2D()
        q.forEach(([px, py], i) => (i ? one.lineTo(px, py) : one.moveTo(px, py)))
        x.setLineDash([Math.max(0.01, (b - a) * len), (1 - (b - a)) * len])
        x.lineDashOffset = -((a + off) * len)
        x.stroke(one)
      }
    else {
      x.setLineDash([])
      x.stroke(P)
    }
  }
}
/** Bounds of the visible content in layer pixels, used for selection boxes and snapping. */
export function contentBox(l: Layer, size: [number, number], t: number, comp: { w: number; h: number }): [number, number, number, number] {
  const lt = t - l.start
  if (l.type === 'text') {
    const L = layoutText(l, comp, lt)
    return [comp.w / 2 - L.w / 2, comp.h / 2 - L.h / 2, comp.w / 2 + L.w / 2, comp.h / 2 + L.h / 2]
  }
  if (l.type === 'shape') {
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9
    for (const { pts } of shapePaths(l, lt))
      for (const [x, y] of pts) {
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
      }
    if (x0 > x1) return [0, 0, comp.w, comp.h]
    return [x0 + comp.w / 2, y0 + comp.h / 2, x1 + comp.w / 2, y1 + comp.h / 2]
  }
  return [0, 0, size[0], size[1]]
}

// ---- masks --------------------------------------------------------------
export function drawMasks(l: Layer, w: number, h: number, t: number, s: number) {
  const { c, x } = canvas(w * s, h * s),
    lt = t - l.start
  const on = l.masks.filter(m => m.pts.length > 2 && m.closed)
  if (!on.length) return null
  if (on[0].mode !== 'add') {
    x.fillStyle = '#fff'
    x.fillRect(0, 0, c.width, c.height)
  }
  on.forEach((m, i) => {
    const fe = num(m.p.feather, lt) * s,
      op = num(m.p.opacity, lt, 100) / 100,
      ex = num(m.p.expand, lt) * s,
      off = vec(m.p.offset, lt, [0, 0]),
      sc = num(m.p.scale, lt, 100) / 100
    const one = canvas(w * s, h * s),
      pts = flatten(m.pts, true)
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length,
      cy = pts.reduce((a, p) => a + p[1], 0) / pts.length
    const P = new Path2D()
    pts.forEach((p, j) => {
      const X = ((p[0] - cx) * sc + cx + off[0]) * s,
        Y = ((p[1] - cy) * sc + cy + off[1]) * s
      j ? P.lineTo(X, Y) : P.moveTo(X, Y)
    })
    P.closePath()
    one.x.fillStyle = '#fff'
    if (fe > 0 && FILTER) one.x.filter = `blur(${fe / 2}px)`
    one.x.globalAlpha = op
    if (m.inverted) P.rect(-c.width, -c.height, c.width * 3, c.height * 3)
    one.x.fill(P, 'evenodd')
    if (ex) {
      one.x.lineWidth = Math.abs(ex) * 2
      one.x.lineJoin = 'round'
      one.x.strokeStyle = '#fff'
      one.x.globalCompositeOperation = ex > 0 !== m.inverted ? 'source-over' : 'destination-out'
      one.x.stroke(P)
    }
    x.globalCompositeOperation = m.mode === 'add' ? 'source-over' : m.mode === 'subtract' ? 'destination-out' : 'destination-in'
    if (i === 0 && m.mode === 'intersect') x.globalCompositeOperation = 'destination-in'
    x.drawImage(fe > 0 && !FILTER ? soften(one.c, fe / 2) : one.c, 0, 0)
  })
  return c
}
