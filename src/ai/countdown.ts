import { mkEffect, mkLayer, pr } from '../core/factory'
import { stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Comp, Layer } from '../core/types'

export const BURSTS = { fireworks: 'Fireworks', confetti: 'Confetti', snow: 'Snow', hearts: 'Hearts', none: 'Nothing' } as const
export interface Count {
  from: number
  at: number
  end: string
  look: string
  burst: keyof typeof BURSTS
  stay: number
}
/** One number a second, then the big moment. Everything is an ordinary text or effect layer. Long words go on two lines. */
export function countdown(c: Comp, o: Count): Layer[] {
  const p = TEXT_PRESETS.find(x => x.id === o.look) ?? TEXT_PRESETS.find(x => x.id === 'nye')!,
    short = Math.min(c.w, c.h),
    out: Layer[] = [],
    zero = o.at + o.from
  const say = (text: string, a: number, b: number, size: number, y = 0.5) => {
    const l = mkLayer('text', c, { name: text.replace(/\n/g, ' '), in: a, start: a, out: b })
    stylize(l, p)
    l.text!.text = text
    l.p.size = pr(Math.round(size))
    l.p.strokeW = pr((((l.p.strokeW?.v as number) ?? 0) * size) / 160)
    l.p.pos = pr([c.w / 2, c.h * y, 0])
    return l
  }
  for (let i = 0; i < o.from; i++) {
    const l = say(String(o.from - i), o.at + i, o.at + i + 1, short * 0.5)
    l.text!.animIn = 'Zoom out'
    l.text!.animInDur = 0.28
    l.text!.animBy = 'line'
    l.text!.animOut = 'Fade'
    l.text!.animOutDur = 0.18
    out.push(l)
  }
  const end = Math.min(c.dur, zero + o.stay),
    w = o.end.trim()
  if (end - zero > 0.2 && w) {
    const ws = w.split(/\s+/)
    let lines = [w]
    if (w.length > 9 && ws.length > 1) {
      let best = 1,
        d = 1e9
      for (let i = 1; i < ws.length; i++) {
        const x = Math.abs(ws.slice(0, i).join(' ').length - ws.slice(i).join(' ').length)
        if (x < d) {
          d = x
          best = i
        }
      }
      lines = [ws.slice(0, best).join(' '), ws.slice(best).join(' ')]
      if (ws.length > 2 && Math.max(...lines.map(l => l.length)) > 11) lines = ws.length <= 4 ? ws : lines
    }
    const long = Math.max(...lines.map(l => l.length))
    out.push(say(lines.join('\n'), zero, end, Math.min(short * 0.26, (c.w * 1.25) / Math.max(4, long))))
  }
  if (end - zero > 0.2) {
    const f = mkLayer('adjust', c, { name: 'Flash', in: zero, start: zero, out: Math.min(end, zero + 1) })
    f.effects = [mkEffect('flash', { amt: 90, decay: 7 })]
    out.push(f)
    if (o.burst !== 'none') {
      const l = mkLayer('adjust', c, { name: BURSTS[o.burst], in: zero, start: zero, out: end })
      l.effects = [mkEffect(o.burst, o.burst === 'fireworks' ? { rate: 1.3, int: 1.2 } : {})]
      out.push(l)
    }
  }
  return out
}
