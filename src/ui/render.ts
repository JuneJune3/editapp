import { mkKey } from '../core/anim'
import { fitScale, mkComp, mkEffect, mkLayer, pr } from '../core/factory'
import type { Comp, Ease, Layer, MaskPoint, Project } from '../core/types'

/** Getting an edit ready to export, on a copy: made to fit a phone screen, and with the short ending if it's wanted. */
export const END = 1.5
export interface Plan {
  p: Project
  comp: string
  range: [number, number]
}
/** Already the shape of a phone screen, near enough. */
export const isTall = (c: Pick<Comp, 'w' | 'h'>) => Math.abs(c.w / c.h - 9 / 16) < 0.004

export function plan(p: Project, compId: string, o: { range: [number, number]; tall?: boolean; ending?: boolean }): Plan {
  const comps = { ...p.comps },
    c = comps[compId]
  let id = compId,
    range = o.range
  if (o.tall && !isTall(c)) {
    const t = mkComp({ name: 'Phone', w: 1080, h: 1920, fps: c.fps, dur: c.dur, bg: [0, 0, 0], shutter: c.shutter })
    const put = (cover: boolean, l: Layer) => {
      const s = fitScale(t, c.w, c.h, cover) * (cover ? 1.1 : 1)
      l.p.scale = pr([s, s, 100])
      return l
    }
    const show = (cover: boolean) =>
      put(cover, mkLayer('comp', t, { name: c.name, comp: c.id, in: 0, start: 0, out: c.dur, audio: !cover }, [c.w, c.h]))
    const plate = (cover: boolean) =>
        put(cover, mkLayer('solid', t, { in: 0, start: 0, out: c.dur, size: [c.w, c.h] }, [c.w, c.h], { fill: pr([...c.bg]) })),
      back = show(true)
    back.effects = [mkEffect('gblur', { r: Math.round(Math.min(c.w, c.h) / 14) }), mkEffect('exposure', { e: -0.55 })]
    t.layers = [show(false), plate(false), back, plate(true)]
    comps[t.id] = t
    id = t.id
  }
  if (o.ending) {
    const m = comps[id],
      len = range[1] - range[0],
      e = ending(m),
      x = mkComp({ name: 'With ending', w: m.w, h: m.h, fps: m.fps, dur: len + END, bg: m.bg, shutter: m.shutter })
    x.layers = [
      mkLayer('comp', x, { comp: e.id, start: len, in: len, out: len + END, audio: false }, [m.w, m.h]),
      mkLayer('comp', x, { comp: id, start: -range[0], in: 0, out: len, audio: true }, [m.w, m.h]),
    ]
    comps[e.id] = e
    comps[x.id] = x
    id = x.id
    range = [0, len + END]
  }
  return { p: id === compId ? p : { ...p, comps, order: [...p.order, ...Object.keys(comps).filter(k => !p.comps[k])] }, comp: id, range }
}

const POP: Ease = [0.34, 1.56, 0.64, 1],
  SOFT: Ease = [0.05, 0.9, 0.1, 1]
/** The mark and “Made with EditApp”, on a dark card. */
function ending({ w, h, fps }: Pick<Comp, 'w' | 'h' | 'fps'>): Comp {
  const c = mkComp({ name: 'Made with EditApp', w, h, fps, dur: END, bg: [0.071, 0.075, 0.086] }),
    u = (Math.min(w, h) * 0.19) / 32,
    cy = h / 2 - 32 * u * 0.42
  const card = mkLayer('solid', c, { size: [w, h] }, [w, h], { fill: pr([0.071, 0.075, 0.086]) })
  const hub = mkLayer('null', c, { name: 'Mark' }, [100, 100])
  hub.p.pos = pr([w / 2, cy, 0])
  hub.p.anchor = pr([50, 50, 0])
  hub.p.scale = { v: [100, 100, 100], k: [mkKey(0, [40, 40, 100], POP), mkKey(0.38, [100, 100, 100])] }
  // everything in the mark sits at its own spot around the hub, in the logo's 32-unit grid
  const part = (kind: string, x: number, y: number, p: Record<string, any>, pts?: MaskPoint[]) => {
    const l = mkLayer('shape', c, { shape: { kind, ...(pts ? { pts, closed: false } : {}) }, parent: hub.id }, undefined, p)
    l.p.pos = pr([50 + x * u, 50 + y * u, 0])
    l.p.opacity = { v: 100, k: [mkKey(0, 0), mkKey(0.1, 100)] }
    return l
  }
  const q = (x: number, y: number, ix: number, iy: number, ox: number, oy: number): MaskPoint => ({
    x: (x - 16) * u,
    y: (y - 16) * u,
    ix: ix * u,
    iy: iy * u,
    ox: ox * u,
    oy: oy * u,
  })
  const box = part('Rectangle', 0, 0, { w: pr(32 * u), h: pr(32 * u), round: pr(8 * u), fill: pr([1, 0.42, 0.271]) })
  const line = part(
    'Path',
    0,
    0,
    { fillOp: pr(0), stroke: pr([0.09, 0.067, 0.059]), strokeW: pr(3 * u), trimB: { v: 100, k: [mkKey(0.12, 0, SOFT), mkKey(0.6, 100)] } },
    [q(7, 21.5, 0, 0, 5, 0), q(17, 10.5, -4.5, 0, 4, 0), q(25, 21.5, -4, 0, 0, 0)],
  )
  const dot = part('Rectangle', 1, -5.5, { w: pr(5.2 * u), h: pr(5.2 * u), round: pr(u), fill: pr([1, 1, 1]) })
  dot.p.rot = pr(45)
  dot.p.scale = { v: [100, 100, 100], k: [mkKey(0.3, [0, 0, 100], POP), mkKey(0.58, [100, 100, 100])] }
  const size = Math.round(Math.min(w, h) * 0.058),
    words = mkLayer('text', c, { name: 'Words' }, undefined, { size: pr(size), fill: pr([0.914, 0.922, 0.937]) })
  words.text = { ...words.text!, text: 'Made with EditApp', font: 'Figtree Variable', weight: 700 }
  const y = cy + 16 * u + size * 1.5
  words.p.pos = { v: [w / 2, y, 0], k: [mkKey(0.14, [w / 2, y + size * 0.8, 0], SOFT), mkKey(0.55, [w / 2, y, 0])] }
  words.p.opacity = { v: 100, k: [mkKey(0.14, 0), mkKey(0.4, 100)] }
  c.layers = [words, dot, line, box, hub, card]
  hub.visible = true
  for (const l of c.layers) {
    l.in = l.start = 0
    l.out = END
  }
  return c
}
