import type { TextData, TextRun, TextStyle } from './types'
import { canvas2d } from './path'
import { cssOf } from './paint'
import { mapM, quadBox, type M3 } from './transform'
import type { Rect } from './gpu'

export const TS0: TextStyle = {
  font: 'Montserrat',
  weight: 600,
  italic: false,
  size: 48,
  c: [0, 0, 0],
  track: 0,
  lead: 0,
  base: 0,
  sx: 100,
  sy: 100,
  caps: '',
  under: false,
  strike: false,
}
export const mkText = (
  x: number,
  y: number,
  s: TextStyle,
  box?: { w: number; h: number },
  align: TextData['align'] = 'left',
): TextData => ({ text: '', runs: [{ n: 0, s }], align, x, y, box, m: [1, 0, 0, 1, 0, 0], aa: 'smooth' })
export const styleAt = (t: TextData, i: number): TextStyle => {
  let p = 0
  for (const r of t.runs) {
    if (i < p + r.n) return r.s
    p += r.n
  }
  return t.runs[t.runs.length - 1].s
}
const same = (a: TextStyle, b: TextStyle) => JSON.stringify(a) === JSON.stringify(b)
const tidyRuns = (rs: TextRun[]): TextRun[] => {
  const o: TextRun[] = []
  for (const r of rs) {
    if (!r.n && rs.length > 1 && !(o.length === 0 && rs.every(x => !x.n))) continue
    const l = o[o.length - 1]
    if (l && same(l.s, r.s)) o[o.length - 1] = { ...l, n: l.n + r.n }
    else o.push(r)
  }
  return o.length ? o : [rs[0]]
}
/** Cut the runs at two places so a part of the text can get its own look. */
export function restyle(t: TextData, a: number, b: number, f: (s: TextStyle) => TextStyle): TextData {
  if (a === b && t.text) return t
  if (!t.text) return { ...t, runs: [{ n: 0, s: f(t.runs[0].s) }] }
  const o: TextRun[] = []
  let p = 0
  for (const r of t.runs) {
    const s = p,
      e = p + r.n,
      x = Math.max(s, a),
      y = Math.min(e, b)
    if (y <= x) o.push(r)
    else {
      if (x > s) o.push({ n: x - s, s: r.s })
      o.push({ n: y - x, s: f(r.s) })
      if (e > y) o.push({ n: e - y, s: r.s })
    }
    p = e
  }
  return { ...t, runs: tidyRuns(o) }
}
/** Type or delete: replace characters a to b with new ones, keeping the look of the character before. */
export function splice(t: TextData, a: number, b: number, ins: string, st?: TextStyle): TextData {
  const s = st ?? styleAt(t, Math.max(0, a === b ? a - 1 : a)),
    o: TextRun[] = []
  let p = 0,
    put = false
  for (const r of t.runs) {
    const e = p + r.n,
      L = Math.max(0, Math.min(e, a) - p),
      R = Math.max(0, e - Math.max(p, b))
    if (L) o.push({ n: L, s: r.s })
    if (!put && a <= e) {
      if (ins) o.push({ n: ins.length, s })
      put = true
    }
    if (R) o.push({ n: R, s: r.s })
    p = e
  }
  if (!put && ins) o.push({ n: ins.length, s })
  return { ...t, text: t.text.slice(0, a) + ins + t.text.slice(b), runs: tidyRuns(o.length ? o : [{ n: 0, s }]) }
}
interface Seg {
  s: string
  at: number
  n: number
  x: number
  w: number
  st: TextStyle
  up: boolean
}
interface Line {
  at: number
  end: number
  x: number
  y: number
  w: number
  asc: number
  desc: number
  segs: Seg[]
  gap: number
}
export interface Layout {
  lines: Line[]
  box: Rect
}
const mx = canvas2d(8, 8).x
const fontOf = (s: TextStyle, k = 1) =>
  `${s.italic ? 'italic ' : ''}${s.weight} ${s.size * k}px "${s.font}", "Figtree Variable", "Noto Color Emoji", sans-serif`
const small = (s: TextStyle, up: boolean) => (s.caps === 'small' && up ? 0.72 : 1)
function setFont(x: OffscreenCanvasRenderingContext2D, s: TextStyle, up: boolean) {
  x.font = fontOf(s, small(s, up))
  if ('letterSpacing' in x) (x as any).letterSpacing = `${(s.track / 1000) * s.size * small(s, up)}px`
}
const shown = (s: string, st: TextStyle) => (st.caps ? s.toUpperCase() : s)
const width = (s: string, st: TextStyle, up: boolean) => {
  setFont(mx, st, up)
  let w = mx.measureText(shown(s, st)).width
  if (!('letterSpacing' in mx)) w += (st.track / 1000) * st.size * s.length
  return (w * st.sx) / 100
}
/** Break the text into lines and work out where everything goes, before turning or bending. */
export function layout(t: TextData): Layout {
  const lines: Line[] = [],
    txt = t.text,
    st = (i: number) => styleAt(t, i)
  let i = 0
  const segsOf = (a: number, b: number) => {
    const o: Seg[] = []
    let j = a
    while (j < b) {
      const s = st(j),
        lo = (k: number) => s.caps === 'small' && txt[k] !== txt[k].toUpperCase(),
        up = lo(j)
      let e = j + 1
      while (e < b && st(e) === s && lo(e) === up) e++
      const str = txt.slice(j, e)
      o.push({ s: str, at: j, n: e - j, x: 0, w: width(str, s, up), st: s, up })
      j = e
    }
    return o
  }
  const wOf = (a: number, b: number) => segsOf(a, b).reduce((p, s) => p + s.w, 0)
  const push = (a: number, b: number, end: number, soft: boolean) => {
    const segs = segsOf(a, b),
      ss = segs.length ? segs.map(s => s.st) : [st(Math.max(0, a < txt.length ? a : a - 1))]
    let x = 0
    for (const s of segs) {
      s.x = x
      x += s.w
    }
    const vis = segsOf(a, a + txt.slice(a, b).trimEnd().length).reduce((p, s) => p + s.w, 0),
      big = ss.reduce((p, s) => (s.size * s.sy > p.size * p.sy ? s : p))
    lines.push({
      at: a,
      end,
      x: 0,
      y: 0,
      w: vis,
      asc: ((big.size * big.sy) / 100) * 0.8,
      desc: ((big.size * big.sy) / 100) * 0.24,
      segs,
      gap: Math.max(...ss.map(s => s.lead || s.size * 1.2)),
    })
    ;(lines[lines.length - 1] as any).soft = soft
  }
  if (t.vertical) {
    // letters stacked in columns, the first column on the right
    const cols: Line[][] = [[]]
    let gap = 0
    for (;;) {
      let nl = txt.indexOf('\n', i)
      if (nl < 0) nl = txt.length
      let y = 0
      if (i === nl) {
        push(i, i, i, false)
        cols[cols.length - 1].push(lines[lines.length - 1])
      }
      for (let k = i; k < nl;) {
        const n = String.fromCodePoint(txt.codePointAt(k)!).length
        push(k, k + n, k + n, k + n < nl)
        const l = lines[lines.length - 1],
          h = (l.asc + l.desc) * 0.98 + (st(k).track / 1000) * st(k).size
        if (t.box && y > 0 && y + h > t.box.h) {
          cols.push([])
          y = 0
        }
        l.y = y + l.asc
        y += h
        cols[cols.length - 1].push(l)
        gap = Math.max(gap, l.gap)
        k += n
      }
      if (nl >= txt.length) break
      i = nl + 1
      cols.push([])
    }
    const top = t.box ? t.y : t.y - (lines[0]?.asc ?? 0)
    let X = t.box ? t.x + t.box.w - gap / 2 : t.x + 0
    for (const c of cols) {
      const H = c.length ? c[c.length - 1].y + c[c.length - 1].desc : 0,
        off = t.align === 'center' ? ((t.box?.h ?? 0) - H) / 2 : t.align === 'right' ? (t.box?.h ?? 0) - H : 0
      for (const l of c) {
        l.x = X - l.w / 2
        l.y += top + off
      }
      X -= gap || 40
    }
    return { lines, box: boxOf(t, lines) }
  }
  for (;;) {
    let nl = txt.indexOf('\n', i)
    if (nl < 0) nl = txt.length
    if (!t.box) push(i, nl, nl, false)
    else {
      let a = i
      for (;;) {
        if (a >= nl) {
          if (a === i) push(a, nl, nl, false)
          break
        }
        let e = nl
        if (wOf(a, txt.slice(a, nl).trimEnd().length + a) > t.box.w) {
          // the longest part that fits, broken at a space if there is one
          let lo = a + 1,
            hi = nl
          while (lo < hi) {
            const m = (lo + hi + 1) >> 1
            if (wOf(a, a + txt.slice(a, m).trimEnd().length) <= t.box.w) lo = m
            else hi = m - 1
          }
          e = lo
          const sp = Math.max(txt.lastIndexOf(' ', e - 1), txt.lastIndexOf('-', e - 1))
          if (e < nl && txt[e] !== ' ' && sp >= a) e = sp + 1
          while (e < nl && txt[e] === ' ') e++
        }
        push(a, e, e, e < nl)
        a = e
        if (a >= nl) break
      }
    }
    if (nl >= txt.length) break
    i = nl + 1
  }
  let y = t.box ? t.y + lines[0].asc : t.y
  lines.forEach((l, n) => {
    if (n) y += l.gap
    l.y = y
    const W = t.box?.w
    l.x = t.box
      ? t.x + (t.align === 'center' ? (W! - l.w) / 2 : t.align === 'right' ? W! - l.w : 0)
      : t.x - (t.align === 'center' ? l.w / 2 : t.align === 'right' ? l.w : 0)
    if (t.align === 'justify' && W && (l as any).soft && l.w < W) {
      const words = l.segs.reduce((p, s) => p + (s.s.trimEnd().match(/ /g)?.length ?? 0), 0)
      if (words) {
        const add = (W - l.w) / words
        const o: Seg[] = []
        let x = 0
        for (const s of l.segs) {
          let at = s.at
          for (const part of s.s.split(/(?<= )/)) {
            const w = width(part, s.st, s.up)
            o.push({ ...s, s: part, at, n: part.length, x, w: w + (part.endsWith(' ') ? add : 0) })
            x += w + (part.endsWith(' ') ? add : 0)
            at += part.length
          }
        }
        l.segs = o
        l.w = W
      }
    }
  })
  return { lines, box: boxOf(t, lines) }
}
function boxOf(t: TextData, lines: Line[]): Rect {
  let b: Rect = [1e9, 1e9, -1e9, -1e9]
  for (const l of lines) {
    const m = Math.max(4, (l.asc + l.desc) * 0.35)
    b = [Math.min(b[0], l.x - m), Math.min(b[1], l.y - l.asc - m), Math.max(b[2], l.x + l.w + m), Math.max(b[3], l.y + l.desc + m)]
  }
  if (t.box) b = [Math.min(b[0], t.x), Math.min(b[1], t.y), Math.max(b[2], t.x + t.box.w), Math.max(b[3], t.y + t.box.h)]
  return b
}
export const mat = (m: TextData['m']): M3 => [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1]
/** Where the caret sits before character i: x, baseline, height above and below. */
export function caret(t: TextData, L: Layout, i: number): { x: number; y: number; a: number; d: number; line: number } {
  let n = L.lines.findIndex((l, k) => i >= l.at && (i < l.end || k === L.lines.length - 1 || (i === l.end && !(l as any).soft)))
  if (n < 0) n = L.lines.length - 1
  const l = L.lines[n]
  let x = l.x
  for (const s of l.segs) {
    if (i >= s.at + s.n) x = l.x + s.x + s.w
    else if (i > s.at) {
      x = l.x + s.x + width(s.s.slice(0, i - s.at), s.st, s.up)
      break
    } else {
      x = l.x + s.x
      break
    }
  }
  const s = styleAt(t, Math.max(0, i - 1))
  return { x, y: l.y - s.base, a: ((s.size * s.sy) / 100) * 0.8, d: ((s.size * s.sy) / 100) * 0.22, line: n }
}
/** Which character a point (before turning) is closest to. */
export function hit(t: TextData, L: Layout, x: number, y: number): number {
  if (t.vertical) {
    let b = L.lines[0],
      bd = 1e9
    for (const q of L.lines) {
      const d = Math.abs(x - q.x - q.w / 2) * 2 + Math.abs(y - q.y + q.asc / 2)
      if (d < bd) {
        bd = d
        b = q
      }
    }
    return y > b.y - b.asc / 2 && b.segs.length ? b.end : b.at
  }
  let l = L.lines[0]
  for (const q of L.lines) if (y > q.y - q.asc - (q.gap - q.asc - q.desc) / 2) l = q
  const end = (l as any).soft ? l.end - 1 : l.end
  let best = l.at,
    bd = 1e9
  for (let i = l.at; i <= end; i++) {
    const c = caret(t, L, i),
      d = Math.abs(c.x - x)
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best
}
/** Draw the text. Returns plain pixels and where they go in the document (before a warp, which the caller adds). */
export function rasterText(
  t: TextData,
  limit?: Rect,
): { px: Uint8ClampedArray; x: number; y: number; w: number; h: number; L: Layout } | null {
  const L = layout(t)
  if (!t.text) return null
  const M = mat(t.warp ? [1, 0, 0, 1, 0, 0] : t.m),
    q = quadBox(
      [
        [L.box[0], L.box[1]],
        [L.box[2], L.box[1]],
        [L.box[2], L.box[3]],
        [L.box[0], L.box[3]],
      ].flatMap(p => mapM(M, p[0], p[1])),
    )
  let r: Rect = [Math.floor(q[0]) - 1, Math.floor(q[1]) - 1, Math.ceil(q[2]) + 1, Math.ceil(q[3]) + 1]
  if (limit) r = [Math.max(r[0], limit[0]), Math.max(r[1], limit[1]), Math.min(r[2], limit[2]), Math.min(r[3], limit[3])]
  const w = Math.min(8192, r[2] - r[0]),
    h = Math.min(8192, r[3] - r[1])
  if (w <= 0 || h <= 0) return null
  const { x } = canvas2d(w, h),
    m = t.warp ? [1, 0, 0, 1, 0, 0] : t.m
  x.textBaseline = 'alphabetic'
  x.fontKerning = 'normal'
  for (const l of L.lines)
    for (const s of l.segs) {
      if (t.box && l.y - l.asc > t.y + t.box.h) continue // doesn't fit the box
      const S = s.st
      x.setTransform(m[0], m[1], m[2], m[3], m[4] - r[0], m[5] - r[1])
      x.translate(l.x + s.x, l.y - S.base)
      if (S.fauxItalic) x.transform(1, 0, -0.21, 1, 0, 0)
      x.scale(S.sx / 100, S.sy / 100)
      setFont(x, S, s.up)
      x.fillStyle = cssOf(S.c)
      const str = shown(s.s, S)
      if ('letterSpacing' in x || !S.track) x.fillText(str, 0, 0)
      else {
        let p = 0
        for (const c of str) {
          ;(x as any).fillText(c, p, 0)
          p += (x as any).measureText(c).width + (S.track / 1000) * S.size
        }
      }
      if (S.fauxBold) {
        x.strokeStyle = cssOf(S.c)
        x.lineWidth = S.size * 0.035
        x.lineJoin = 'round'
        x.strokeText(str, 0, 0)
      }
      const u = S.size * 0.055,
        sw = s.w / (S.sx / 100)
      if (S.under) x.fillRect(0, S.size * 0.11, sw, u)
      if (S.strike) x.fillRect(0, -S.size * 0.26, sw, u)
    }
  const d = x.getImageData(0, 0, w, h).data
  if (t.aa !== 'smooth')
    for (let i = 3; i < d.length; i += 4)
      d[i] = t.aa === 'none' ? (d[i] > 127 ? 255 : 0) : Math.max(0, Math.min(255, (d[i] - 128) * 1.5 + 128))
  return { px: d, x: r[0], y: r[1], w, h, L }
}
