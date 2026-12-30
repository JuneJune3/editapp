import { mkKey } from '../core/anim'
import { mkEffect, mkLayer, mkMask, mkProject, pr } from '../core/factory'
import { buildFx, TRANSITIONS } from '../core/presets'
import type { Asset, Ease, Layer, Project } from '../core/types'

/** The pictures the example uses. They're our own 3D scenes, in public/ex. */
export const EXAMPLE = [
  'nightcar',
  'drive',
  'skate',
  'hoops',
  'concert',
  'balloons',
  'ocean',
  'coffee',
  'headphones',
  'peaks',
  'city',
] as const
export const NAMES: Record<string, string> = {
  nightcar: 'Night drive',
  drive: 'Sunset drive',
  skate: 'Skateboard',
  hoops: 'Basketball',
  concert: 'Concert',
  balloons: 'Balloons',
  ocean: 'Ocean',
  coffee: 'Coffee',
  headphones: 'Headphones',
  peaks: 'Mountains',
  city: 'City',
}
const IO: Ease = [0.6, 0, 0.2, 1],
  OUT: Ease = [0.1, 0.7, 0.2, 1]
/** Eight seconds on the beat: five quick shots with transitions, then the camera flies through a room full of pictures. Here to be taken apart. Keyframe times count from the start of their layer. */
export function sampleProject(pics: Partial<Record<string, Asset>> = {}): Project {
  const p = mkProject('Example', { w: 1080, h: 1350, fps: 30, dur: 8, bg: [0.02, 0.02, 0.04] }),
    c = p.comps[p.order[0]],
    W = c.w,
    H = c.h
  c.markers = Array.from({ length: 16 }, (_, i) => ({ t: i * 0.5, kind: 'beat' as const }))
  for (const a of Object.values(pics)) if (a) p.assets[a.id] = a
  const pic = (n: string, a: number, b: number, k: number, name = NAMES[n]) => {
    const s = pics[n],
      w = s?.w || 1080,
      h = s?.h || 1080,
      l = mkLayer(s ? 'image' : 'solid', c, { name, ...(s ? { asset: s.id } : {}), in: a, start: a, out: b, motionBlur: true }, [w, h]),
      z = Math.max(W / w, H / h) * k * 100
    l.p.scale = pr([z, z, 100])
    return l
  }
  const push = (l: Layer, from: number, to: number, e: Ease = IO) => {
    const z = (l.p.scale.v as number[])[0]
    l.p.scale = { v: 0, k: [mkKey(0, [z * from, z * from, 100], e), mkKey(l.out - l.in, [z * to, z * to, 100])] }
    return l
  }
  const shots = [
    push(pic('nightcar', 0, 1.5, 1), 1.45, 1.06, OUT),
    push(pic('drive', 1.5, 2, 1), 1.05, 1.2),
    push(pic('skate', 2, 2.5, 1), 1.22, 1.05),
    push(pic('hoops', 2.5, 3, 1), 1.05, 1.18),
    push(pic('concert', 3, 4, 1), 1.3, 1.05, OUT),
  ]
  shots[0].effects = [{ ...mkEffect('gblur'), p: { ...mkEffect('gblur').p, r: { v: 0, k: [mkKey(0, 60, OUT), mkKey(0.5, 0)] } } }]
  for (const [i, id] of [
    [0, 't-left'],
    [1, 't-zoom'],
    [2, 't-spin'],
    [3, 't-up'],
  ] as const) {
    const t = TRANSITIONS.find(x => x.id === id)!,
      add = (l: Layer, side: 'in' | 'out') =>
        l.effects.push(...buildFx(t[side], l, side, Math.min(t.dur, 0.22)).map(e => ({ ...e, tr: side, trId: t.id })))
    add(shots[i], 'out')
    add(shots[i + 1], 'in')
  }
  const hit = mkLayer('adjust', c, { name: 'Beat shake', in: 3, start: 3, out: 4, motionBlur: true })
  hit.effects = [
    mkEffect('shake', { amp: 80, freq: 13, zoom: 12, rot: 4, decay: 5 }),
    mkEffect('rgb', { amt: 9, radial: true }),
    mkEffect('flash', { amt: 55, decay: 8 }),
  ]
  // the room: pictures standing in space, with rounded corners and a thin light edge
  const card = (
    [
      ['balloons', 170, 190, 250, 24, 560],
      ['ocean', 960, 210, 420, -28, 580],
      ['coffee', 110, 1190, 420, 28, 580],
      ['headphones', 940, 1170, 250, -24, 560],
      ['peaks', 540, -60, 1300, 5, 820],
      ['city', 560, 1430, 1300, -6, 820],
    ] as [string, number, number, number, number, number][]
  ).map(([n, x, y, z, ry, size], i) => {
    const l = pic(n, 4, 8, 1),
      a = pics[n],
      w = a?.w || 1080,
      h = a?.h || 1080,
      s = (size / w) * 100,
      r = w * 0.06,
      k = r * 0.5523,
      P = (x: number, y: number, ix: number, iy: number, ox: number, oy: number) => ({ x, y, ix, iy, ox, oy })
    l.threeD = true
    l.p.scale = pr([s, s, 100])
    l.p.pos = pr([x, y, z])
    l.p.rotY = { v: 0, k: [mkKey(0, ry * 2.6, OUT), mkKey(2.4, ry), mkKey(4, ry * 0.6)] }
    l.masks = [
      mkMask([
        P(r, 0, -k, 0, 0, 0),
        P(w - r, 0, 0, 0, k, 0),
        P(w, r, 0, -k, 0, 0),
        P(w, h - r, 0, 0, 0, k),
        P(w - r, h, k, 0, 0, 0),
        P(r, h, 0, 0, -k, 0),
        P(0, h - r, 0, k, 0, 0),
        P(0, r, 0, 0, 0, -k),
      ]),
    ]
    l.p.opacity = { v: 0, k: [mkKey(0, 0, OUT), mkKey(0.35 + i * 0.06, 100)] }
    return l
  })
  const back = pic('nightcar', 4, 8, 1.25, 'Background')
  back.effects = [mkEffect('gblur', { r: 60 }), mkEffect('exposure', { e: -1.5 })]
  back.motionBlur = false
  const cam = mkLayer('camera', c, { name: 'Camera', in: 4, start: 4, out: 8 })
  cam.p.pos = {
    v: 0,
    k: [mkKey(0, [1250, 1100, -500], [0.15, 0.7, 0.2, 1]), mkKey(2.2, [470, 640, -1450], [0.4, 0, 0.4, 1]), mkKey(4, [610, 690, -1560])],
  }
  cam.p.roll = { v: 0, k: [mkKey(0, -14, OUT), mkKey(2, 0)] }
  const title = mkLayer('text', c, { name: 'Title', in: 4.5, start: 4.5, out: 8, motionBlur: true })
  Object.assign(title.text!, {
    text: 'MAKE IT\nMOVE',
    font: 'Anton',
    weight: 400,
    animIn: 'Pop',
    animInDur: 0.8,
    animOut: 'Blur',
    animOutDur: 0.4,
  })
  title.p.size = pr(230)
  title.p.lead = pr(105)
  title.effects = [mkEffect('dglow', { thr: 30, exp: 0.4, tint: [1, 0.55, 0.4] })]
  for (const l of [...shots, back]) l.main = true
  c.layers = [cam, hit, title, ...shots, ...card, back]
  return p
}
