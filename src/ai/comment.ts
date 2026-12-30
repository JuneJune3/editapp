import { mkKey } from '../core/anim'
import { mkComp, mkLayer, pr } from '../core/factory'
import { canvas } from '../engine/raster'
import type { Comp, Layer } from '../core/types'

/** A comment on a card, like the ones people answer in a video. Drawn from plain shapes and words, so every bit can be changed. */
export interface Said {
  name: string
  text: string
  dark: boolean
  color: number[]
}
const FONT = 'Figtree Variable'
/** Break words into lines that fit, at most `most` of them. */
export function wrap(text: string, max: number, most: number, wide: (s: string) => number): string[] {
  const out: string[] = []
  let cur = ''
  for (let w of text.trim().split(/\s+/)) {
    while (wide(w) > max && w.length > 1) {
      let n = w.length
      while (n > 1 && wide(w.slice(0, n)) > max) n--
      if (cur) {
        out.push(cur)
        cur = ''
      }
      out.push(w.slice(0, n))
      w = w.slice(n)
    }
    const t = cur ? cur + ' ' + w : w
    if (cur && wide(t) > max) {
      out.push(cur)
      cur = w
    } else cur = t
  }
  if (cur) out.push(cur)
  if (out.length <= most) return out
  let last = out[most - 1]
  while (last && wide(last + '…') > max) last = last.slice(0, -1).trimEnd()
  return [...out.slice(0, most - 1), last + '…']
}
/** The card is its own comp, just as big as it needs to be. `W` is how wide it may get. */
export function card(s: Said, W: number, fps: number, dur: number): Comp {
  const u = W / 100,
    x = canvas(4, 4).x,
    size = Math.round(s.text.length > 110 ? 5 * u : s.text.length > 50 ? 5.8 * u : 6.8 * u),
    small = Math.round(3.9 * u),
    pad = 5 * u,
    dot = 14 * u,
    wide = (px: number, wt: number) => (t: string) => {
      x.font = `${wt} ${px}px "${FONT}", sans-serif`
      return x.measureText(t).width
    }
  const left = pad + dot + 3.4 * u,
    room = W - left - pad,
    lines = wrap(s.text, room, 5, wide(size, 700)),
    who = wrap(`Reply to ${s.name || 'someone'}`, room, 1, wide(small, 600))[0],
    lead = size * 1.2,
    H = Math.round(Math.max(dot + pad * 2, pad * 1.7 + small * 1.5 + lead * lines.length)),
    w = Math.round(Math.max(left + pad + Math.max(wide(small, 600)(who), ...lines.map(wide(size, 700))), W * 0.5)),
    c = mkComp({ name: 'Comment', w, h: H, fps, dur, bg: [0, 0, 0] })
  const ink = s.dark ? [0.95, 0.95, 0.96] : [0.09, 0.09, 0.11],
    soft = s.dark ? [0.62, 0.64, 0.69] : [0.45, 0.46, 0.5]
  const words = (name: string, text: string, px: number, weight: number, fill: number[], X: number, top: number, block: number): Layer => {
    const l = mkLayer('text', c, { name, in: 0, start: 0, out: dur })
    Object.assign(l.text!, { text, font: FONT, weight, align: 'left' })
    const f = wide(px, weight),
      W1 = Math.max(...text.split('\n').map(f))
    l.p.size = pr(px)
    l.p.lead = pr(120)
    l.p.fill = pr(fill)
    l.p.pos = pr([X + W1 / 2, top + block / 2, 0])
    return l
  }
  const round = (name: string, kind: string, X: number, Y: number, a: number, b: number, fill: number[], r = 0) => {
    const l = mkLayer('shape', c, { name, in: 0, start: 0, out: dur, shape: { kind } })
    l.p.w = pr(a)
    l.p.h = pr(b)
    l.p.round = pr(r)
    l.p.fill = pr(fill)
    l.p.pos = pr([X, Y, 0])
    return l
  }
  const body = small * 1.5 + lead * lines.length,
    top = (H - body) / 2,
    letter = words(
      'Letter',
      ([...(s.name.replace(/^@/, '') || '?')][0] ?? '?').toUpperCase(),
      Math.round(dot * 0.5),
      800,
      [1, 1, 1],
      0,
      0,
      0,
    )
  letter.text!.align = 'center'
  letter.p.pos = pr([pad + dot / 2, H / 2, 0])
  c.layers = [
    letter,
    round('Circle', 'Ellipse', pad + dot / 2, H / 2, dot, dot, s.color),
    words('Name', who, small, 600, soft, left, top, small),
    words('Comment', lines.join('\n'), size, 700, ink, left, top + small * 1.5, size + size * 1.2 * (lines.length - 1)),
    round('Card', 'Rectangle', w / 2, H / 2, w, H, s.dark ? [0.11, 0.115, 0.135] : [1, 1, 1], 4.5 * u),
  ]
  return c
}
/** Put a card on an edit: it pops in at the top and shrinks away at the end. */
export function onEdit(c: Comp, k: Comp, at: number): Layer {
  const out = Math.min(c.dur, at + k.dur),
    d = out - at,
    l = mkLayer('comp', c, { name: 'Comment', comp: k.id, in: at, start: at, out, audio: false }, [k.w, k.h])
  l.p.pos = pr([c.w / 2, c.h * 0.16 + k.h / 2, 0])
  l.p.rot = pr(-1.5)
  l.p.scale = {
    v: [100, 100, 100],
    k: [
      mkKey(0, [0, 0, 100], [0.34, 1.56, 0.64, 1]),
      mkKey(0.34, [100, 100, 100]),
      ...(d > 1 ? [mkKey(d - 0.22, [100, 100, 100], [0.5, 0, 0.9, 0.4]), mkKey(d, [0, 0, 100])] : []),
    ],
  }
  return l
}
