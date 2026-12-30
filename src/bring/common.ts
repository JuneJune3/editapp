import type { Asset, Comp, Key, Layer, MaskPoint, Prop, Val, Ease } from '../core/types'
import { mkKey, uid } from '../core/anim'

/** A clip, picture or sound the other project uses, before its file is found. */
export interface Ref {
  key: string
  name: string
  kind: Asset['kind']
  w: number
  h: number
  dur: number
  fps: number
}
/** What a reader makes: the clips it needs, then the project once those are known. */
export interface Plan {
  name: string
  refs: Ref[]
  build(assets: Map<string, Asset>): Promise<{ comps: Comp[]; missed: Map<string, number> }>
}

export const base = (p: string) => p.split(/[\\/]/).pop()!.replace(/\?.*$/, '')
export const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const fin = (v: unknown, d = 0) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : d
}
export const placeholder = (r: Ref): Asset => ({
  id: uid('a'),
  name: r.name,
  kind: r.kind,
  w: r.kind === 'audio' ? 0 : r.w || 1080,
  h: r.kind === 'audio' ? 0 : r.h || 1080,
  dur: r.kind === 'image' ? 0 : r.dur || 10,
  fps: r.fps || 30,
  hasAudio: r.kind !== 'image',
  bytes: 0,
})

/** Keys that arrive unsorted or twice at one moment, put in order. `e` eases INTO the key that carries it, so it moves to the one before. */
export function keyed(ks: { t: number; v: Val; e?: Ease; hold?: boolean }[]): Prop {
  const s = [...ks].sort((a, b) => a.t - b.t).filter((k, i, a) => i === a.length - 1 || a[i + 1].t - k.t > 1e-4)
  if (!s.length) return { v: 0 }
  if (s.length === 1) return { v: s[0].v }
  const out: Key[] = s.map((k, i) => mkKey(k.t, k.v, s[i + 1]?.e, s[i + 1]?.hold))
  return { v: out[0].v, k: out }
}
export const mapProp = (p: Prop, f: (v: Val) => Val, shift = 0): Prop => ({
  v: f(p.v),
  ...(p.k?.length ? { k: p.k.map(k => ({ ...k, t: k.t + shift, v: f(k.v) })) } : {}),
})

const HAVE = [
  'Montserrat',
  'Poppins',
  'Anton',
  'Bebas Neue',
  'Oswald',
  'Archivo Black',
  'Barlow Condensed',
  'Bangers',
  'Permanent Marker',
  'Pacifico',
  'Playfair Display',
  'Cinzel',
  'UnifrakturCook',
  'Press Start 2P',
  'VT323',
  'Space Mono',
  'Rubik Glitch',
  'Arial',
  'Impact',
  'Georgia',
  'Comic Sans MS',
  'Times New Roman',
  'Courier New',
  'Verdana',
  'Trebuchet MS',
]
/** The closest font EditApp has. */
export function fontFor(name: string, own: string[] = []): { font: string; same: boolean } {
  const n = name
      .replace(/\.(ttf|otf|woff2?)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim(),
    low = n.toLowerCase(),
    hit = [...own, ...HAVE].find(f => low === f.toLowerCase() || low.startsWith(f.toLowerCase() + ' '))
  if (hit) return { font: hit, same: true }
  const [, f] = (
    [
      [/cond|narrow|compact|gothic|league/, 'Oswald'],
      [/brush|script|hand|sign|dancing|lobster/, 'Pacifico'],
      [/marker|road|rage|paint/, 'Permanent Marker'],
      [/pixel|8.?bit|arcade/, 'Press Start 2P'],
      [/mono|code|console/, 'Space Mono'],
      [/serif|times|garamond|baskerville|didot|bodoni|merriweather|playfair/, 'Playfair Display'],
      [/comic|cartoon|bang/, 'Bangers'],
      [/black|heavy|ultra|impact/, 'Archivo Black'],
      [/black.?letter|old.?english|fraktur/, 'UnifrakturCook'],
    ] as [RegExp, string][]
  ).find(([r]) => r.test(low.replace('sans serif', ''))) ?? [0, 'Poppins']
  return { font: f as string, same: !n }
}

const measure = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(4, 4).getContext('2d')
export function widthOf(s: string, font: string, size: number) {
  if (!measure) return s.length * size * 0.55
  measure.font = font.replace('{}', `${size}px`)
  return measure.measureText(s).width
}
/** Break lines where they'd run past `max`. EditApp's own text only breaks where there's a new line. */
export function wrap(text: string, font: string, size: number, max: number): string {
  if (!(max > 0)) return text
  return text
    .split('\n')
    .map(p => {
      const out: string[] = []
      let line = ''
      for (const w of p.split(' ')) {
        const t = line ? line + ' ' + w : w
        if (line && widthOf(t.trimEnd(), font, size) > max) {
          out.push(line)
          line = w
        } else line = t
      }
      out.push(line)
      return out.join('\n')
    })
    .join('\n')
}

const pt = (x: number, y: number, ix = 0, iy = 0, ox = 0, oy = 0): MaskPoint => ({ x, y, ix, iy, ox, oy })
export function rectPts(x: number, y: number, w: number, h: number, r = 0): MaskPoint[] {
  r = Math.min(r, w / 2, h / 2)
  if (r <= 0.5) return [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)]
  const c = r * 0.5523
  return [
    pt(x + r, y, -c, 0),
    pt(x + w - r, y, 0, 0, c, 0),
    pt(x + w, y + r, 0, -c),
    pt(x + w, y + h - r, 0, 0, 0, c),
    pt(x + w - r, y + h, c, 0),
    pt(x + r, y + h, 0, 0, -c, 0),
    pt(x, y + h - r, 0, c),
    pt(x, y + r, 0, 0, 0, -c),
  ]
}
export function ovalPts(cx: number, cy: number, rx: number, ry: number): MaskPoint[] {
  const a = rx * 0.5523,
    b = ry * 0.5523
  return [pt(cx, cy - ry, -a, 0, a, 0), pt(cx + rx, cy, 0, -b, 0, b), pt(cx, cy + ry, a, 0, -a, 0), pt(cx - rx, cy, 0, b, 0, -b)]
}

/** A drawn outline (SVG style: M L H V C S Q T Z, either case) as editable points. Only the first shape in it is used. */
export function pathPts(d: string): { pts: MaskPoint[]; closed: boolean } | null {
  const tk = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi)
  if (!tk) return null
  const pts: MaskPoint[] = []
  let i = 0,
    c = '',
    x = 0,
    y = 0,
    closed = false,
    cx = 0,
    cy = 0,
    was = ''
  const num = () => parseFloat(tk[i++]),
    more = () => i < tk.length && !/[a-z]/i.test(tk[i])
  const curve = (x1: number, y1: number, x2: number, y2: number, X: number, Y: number) => {
    const p = pts.at(-1)!
    p.ox = x1 - x
    p.oy = y1 - y
    pts.push(pt(X, Y, x2 - X, y2 - Y))
    cx = x2
    cy = y2
    x = X
    y = Y
  }
  while (i < tk.length) {
    if (!more()) c = tk[i++]
    const C = c.toUpperCase(),
      rel = c !== C,
      bx = rel ? x : 0,
      by = rel ? y : 0
    if (C === 'Z') {
      closed = true
      break
    }
    if (!more()) {
      was = C
      continue
    }
    if (C === 'M') {
      if (pts.length > 1) break
      x = bx + num()
      y = by + num()
      pts.length = 0
      pts.push(pt(x, y))
      c = rel ? 'l' : 'L'
    } else if (!pts.length) return null
    else if (C === 'L') {
      x = bx + num()
      y = by + num()
      pts.push(pt(x, y))
    } else if (C === 'H') {
      x = bx + num()
      pts.push(pt(x, y))
    } else if (C === 'V') {
      y = by + num()
      pts.push(pt(x, y))
    } else if (C === 'C') curve(bx + num(), by + num(), bx + num(), by + num(), bx + num(), by + num())
    else if (C === 'S') {
      const s = 'CS'.includes(was)
      curve(s ? 2 * x - cx : x, s ? 2 * y - cy : y, bx + num(), by + num(), bx + num(), by + num())
    } else if (C === 'Q' || C === 'T') {
      const t = C === 'T',
        qx = t ? ('QT'.includes(was) ? 2 * x - cx : x) : bx + num(),
        qy = t ? ('QT'.includes(was) ? 2 * y - cy : y) : by + num(),
        X = bx + num(),
        Y = by + num()
      curve(x + ((qx - x) * 2) / 3, y + ((qy - y) * 2) / 3, X + ((qx - X) * 2) / 3, Y + ((qy - Y) * 2) / 3, X, Y)
      cx = qx
      cy = qy
    } else return null
    was = C
    if (pts.length > 4000) break
  }
  const a = pts[0],
    z = pts.at(-1)!
  if (pts.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 0.01) {
    a.ix = z.ix
    a.iy = z.iy
    pts.pop()
    closed = true
  }
  return pts.length > 1 ? { pts, closed } : null
}
export const miss = (m: Map<string, number>, what: string) => {
  m.set(what, (m.get(what) ?? 0) + 1)
}
export const onTop = (c: Comp, l: Layer) => {
  if (l.type === 'audio') c.layers.push(l)
  else {
    c.layers.unshift(l)
  }
}
