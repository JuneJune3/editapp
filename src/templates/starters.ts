import { mkKey } from '../core/anim'
import { mkComp, mkEffect, mkLayer, mkMask, mkProject, pr } from '../core/factory'
import { buildFx, PRESETS, TRANSITIONS, velocityKeys } from '../core/presets'
import { paintLetters } from '../core/textmarks'
import { stylize, TEXT_PRESETS } from '../core/textPresets'
import { nextYear } from '../core/season'
import { SCENES } from '../space/scenes'
import { putMove } from '../space/move'
import type { Comp, Ease, Effect, Layer, Project, Val } from '../core/types'

/**
 * Templates that come with EditApp. Each one is written out here as an ordinary edit with empty spots, so it
 * works offline and without an account, and everything in it can be changed like any other project.
 * The little videos in public/tpl are made from these by scripts/starters.ts.
 */
export type Cat = 'Edits' | 'Photos' | 'Words' | 'Vlog' | 'Gaming & sports' | 'Parties & love' | 'Shop' | '3D'
export const CATS: Cat[] = ['Edits', 'Photos', 'Words', 'Vlog', 'Gaming & sports', 'Parties & love', 'Shop', '3D']
export interface Starter {
  id: string
  name: string
  cat: Cat
  about: string
  tags: string[]
  w: number
  h: number
  dur: number
  season?: string
  /** the moment that makes the best cover */ at: number
  build: (k: Kit) => void
}

const OUT: Ease = [0.05, 0.9, 0.1, 1],
  IO: Ease = [0.65, 0, 0.35, 1],
  OVER: Ease = [0.3, 1.5, 0.5, 1]
type Keys = [number, Val, Ease?][]
const keyed = (k: Keys) => ({ v: k[0][1], k: k.map(([t, v, e]) => mkKey(t, v, e)) })
const fx = (id: string, l: Layer): Effect[] => buildFx(PRESETS.find(p => p.id === id)!.fx, l)

class Kit {
  p: Project
  c: Comp
  private n = 0
  constructor(s: Starter) {
    this.p = mkProject(s.name, { name: s.name, w: s.w, h: s.h, fps: 30, dur: s.dur, work: [0, s.dur] })
    this.c = this.p.comps[this.p.order[0]]
  }
  /** The newest thing goes on top. */
  add(l: Layer, c = this.c) {
    c.layers.unshift(l)
    return l
  }
  /** A spot for a photo that isn't on a layer of its own. */
  pic() {
    return this.spot('image', 1080, 1080, 0)
  }
  private spot(kind: 'video' | 'image', w: number, h: number, dur: number) {
    const i = ++this.n,
      id = `slot${i}`
    this.p.assets[id] = {
      id,
      name: `${kind === 'image' ? 'Photo' : 'Clip'} ${i}`,
      kind,
      w,
      h,
      dur: kind === 'image' ? 0 : dur,
      fps: kind === 'image' ? 0 : 30,
      hasAudio: false,
      bytes: 0,
    }
    return id
  }
  /** An empty spot that fills the whole picture. */
  clip(a: number, b: number, o: { photo?: boolean; again?: string; main?: boolean; pts?: [number, number][]; look?: string[] } = {}) {
    const kind = o.again ? (this.p.assets[o.again].kind as 'video') : o.photo ? 'image' : 'video',
      id = o.again ?? this.spot(kind, this.c.w, this.c.h, Math.max(2, (b - a) * 2.4)),
      l = mkLayer(kind, this.c, { name: this.p.assets[id].name, asset: id, in: a, start: a, out: b, audio: false, main: o.main ?? true }, [
        this.c.w,
        this.c.h,
      ])
    if (o.pts && kind === 'video') {
      l.p.speed = velocityKeys(l, o.pts)
      l.interp = 'blend'
    }
    for (const x of o.look ?? []) l.effects.push(...fx(x, l))
    return this.add(l)
  }
  /** A spot in a box of its own, so any shape of photo is cut to fit. `dress` adds what goes around it. */
  box(
    w: number,
    h: number,
    a: number,
    b: number,
    o: {
      video?: boolean
      again?: string
      x?: number
      y?: number
      pad?: [number, number, number, number]
      paper?: number[]
      round?: number
      name?: string
    } = {},
  ) {
    const [pt, pr_, pb, pl] = o.pad ?? [0, 0, 0, 0],
      W = w + pl + pr_,
      H = h + pt + pb,
      c = mkComp({ name: o.name ?? 'Photo box', w: W, h: H, dur: b - a + 1, work: [0, b - a + 1] }),
      id = o.again ?? this.spot(o.video ? 'video' : 'image', w, h, (b - a) * 1.5)
    let hold = c
    if (o.pad) {
      hold = mkComp({ name: 'Picture', w, h, dur: b - a + 1, work: [0, b - a + 1] })
      this.p.comps[hold.id] = hold
      const s = mkLayer('solid', c, { name: 'Paper', out: c.dur })
      s.p.fill = pr(o.paper ?? [1, 1, 1])
      const q = mkLayer('comp', c, { name: 'Picture', comp: hold.id, out: c.dur, audio: false }, [w, h])
      q.p.pos = pr([pl + w / 2, pt + h / 2, 0])
      c.layers = [q, s]
    }
    const kind = this.p.assets[id].kind as 'image',
      l = mkLayer(kind, hold, { name: this.p.assets[id].name, asset: id, out: hold.dur, audio: false }, [w, h])
    if (o.again) {
      const s = Math.max(w / this.p.assets[id].w, h / this.p.assets[id].h) * 100
      l.p.anchor = pr([this.p.assets[id].w / 2, this.p.assets[id].h / 2, 0])
      l.p.scale = pr([s, s, 100])
    }
    hold.layers.push(l)
    this.p.comps[c.id] = c
    const out = mkLayer('comp', this.c, { name: c.name, comp: c.id, in: a, start: a, out: b, audio: false }, [W, H])
    out.p.pos = pr([o.x ?? this.c.w / 2, o.y ?? this.c.h / 2, 0])
    if (o.round) {
      const r = o.round,
        k = r * 0.5523,
        P = (x: number, y: number, ix: number, iy: number, ox: number, oy: number) => ({ x, y, ix, iy, ox, oy })
      out.masks = [
        mkMask([
          P(r, 0, -k, 0, 0, 0),
          P(W - r, 0, 0, 0, k, 0),
          P(W, r, 0, -k, 0, 0),
          P(W, H - r, 0, 0, 0, k),
          P(W - r, H, k, 0, 0, 0),
          P(r, H, 0, 0, -k, 0),
          P(0, H - r, 0, k, 0, 0),
          P(0, r, 0, 0, 0, -k),
        ]),
      ]
    }
    return this.add(out)
  }
  words(
    text: string,
    a: number,
    b: number,
    look: string,
    o: {
      size?: number
      x?: number
      y?: number
      fill?: number[]
      mark?: [string, number[]][]
      anim?: string
      dur?: number
      by?: 'char' | 'word' | 'line'
      out?: string
      align?: 'left' | 'center' | 'right'
      font?: string
      weight?: number
      lead?: number
      track?: number
      rot?: number
    } = {},
  ) {
    const l = mkLayer('text', this.c, { name: text.split('\n')[0].slice(0, 30), in: a, start: a, out: b })
    l.text!.text = text
    stylize(
      l,
      TEXT_PRESETS.find(p => p.id === look)!,
    )
    l.p.size = pr(o.size ?? 110)
    l.p.pos = pr([o.x ?? this.c.w / 2, o.y ?? this.c.h / 2, 0])
    if (o.fill) {
      l.p.fill = pr(o.fill)
      l.text!.fillB = null
    }
    if (o.font) l.text!.font = o.font
    if (o.weight) l.text!.weight = o.weight
    if (o.anim) l.text!.animIn = o.anim
    if (o.dur) l.text!.animInDur = o.dur
    if (o.by) l.text!.animBy = o.by
    if (o.out) {
      l.text!.animOut = o.out
      l.text!.animOutDur = 0.3
    }
    if (o.align) l.text!.align = o.align
    if (o.lead) l.p.lead = pr(o.lead)
    if (o.track) l.p.track = pr(o.track)
    if (o.rot) l.p.rot = pr(o.rot)
    for (const [w, c] of o.mark ?? []) {
      const i = text.indexOf(w)
      if (i >= 0) l.text!.marks = paintLetters(l.text!.marks, i, i + w.length, c, text.length)
    }
    return this.add(l)
  }
  shape(
    kind: string,
    a: number,
    b: number,
    w: number,
    h: number,
    x: number,
    y: number,
    fill: number[] | null,
    o: { round?: number; stroke?: number[]; sw?: number; rot?: number } = {},
  ) {
    const l = mkLayer('shape', this.c, { name: kind, in: a, start: a, out: b, shape: { kind } })
    Object.assign(l.p, {
      w: pr(w),
      h: pr(h),
      pos: pr([x, y, 0]),
      fill: pr(fill ?? [1, 1, 1]),
      fillOp: pr(fill ? 100 : 0),
      strokeW: pr(o.sw ?? 0),
      stroke: pr(o.stroke ?? [1, 1, 1]),
      round: pr(o.round ?? 0),
      rot: pr(o.rot ?? 0),
    })
    return this.add(l)
  }
  /** Bigger than the picture: drawn at a size that fits, then scaled up. */
  huge(l: Layer, by: number) {
    for (const n of ['w', 'h', 'size', 'round', 'strokeW']) if (l.p[n]) l.p[n] = pr((l.p[n].v as number) / by)
    l.p.scale = pr([by * 100, by * 100, 100])
    return l
  }
  back(rgb: number[], a = 0, b = this.c.dur) {
    const l = mkLayer('solid', this.c, { name: 'Background', in: a, start: a, out: b })
    l.p.fill = pr(rgb)
    return this.add(l)
  }
  /** Effects over everything under them, for a stretch of time. */
  over(name: string, a: number, b: number, e: (l: Layer) => Effect[], mb = false) {
    const l = mkLayer('adjust', this.c, { name, in: a, start: a, out: b, motionBlur: mb })
    l.effects = e(l)
    for (const x of l.effects) x.open = false
    return this.add(l)
  }
  cut(a: Layer, b: Layer, id: string, d?: number) {
    const t = TRANSITIONS.find(x => x.id === id)!,
      n = d ?? t.dur
    for (const [l, side] of [
      [a, 'out'],
      [b, 'in'],
    ] as const) {
      const f = buildFx(t[side], l, side, Math.min(n, (l.out - l.in) * 0.5))
      for (const e of f) {
        e.tr = side
        e.trId = t.id
      }
      l.effects.push(...f)
      if (f.some(e => e.type === 'transform')) l.motionBlur = true
    }
  }
  cuts(ls: Layer[], ids: string[], d?: number) {
    ls.slice(1).forEach((l, i) => this.cut(ls[i], l, ids[i % ids.length], d))
  }
  /** Beats every `s` seconds, marked on the timeline. */
  beats(s: number) {
    this.c.markers = Array.from({ length: Math.floor(this.c.dur / s) }, (_, i) => ({
      t: Math.round(i * s * 1000) / 1000,
      kind: 'beat' as const,
    }))
  }
  song() {
    this.p.assets.song = { id: 'song', name: 'Song', kind: 'audio', w: 0, h: 0, dur: this.c.dur, fps: 0, hasAudio: true, bytes: 0 }
    const l = mkLayer('audio', this.c, { name: 'Song', asset: 'song', in: 0, start: 0, out: this.c.dur, audio: true })
    for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
    l.p.fadeOut = pr(0.6)
    this.c.layers.push(l)
  }
}
const hit = (k: Kit, t: number, amp = 80) =>
  k.over(
    'Hit',
    t,
    t + 0.45,
    () => [
      mkEffect('shake', { amp, freq: 13, zoom: 10, rot: 3, decay: 7 }),
      mkEffect('flash', { amt: 34, decay: 9 }),
      mkEffect('rgb', { amt: 7, radial: true }),
    ],
    true,
  )
const GOLD = [1, 0.84, 0.4],
  INK = [0.09, 0.08, 0.1]

export const STARTERS: Starter[] = [
  {
    id: 's-recap',
    name: `${nextYear() - 1} recap`,
    cat: 'Parties & love',
    season: 'newyear',
    about: 'Your year in twelve quick photos, a countdown, then fireworks.',
    tags: ['new year', 'recap', 'countdown', 'fireworks'],
    w: 1080,
    h: 1920,
    dur: 11,
    at: 9.6,
    build: k => {
      const y = nextYear(),
        M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
      k.beats(0.5)
      const ls = M.map((_, i) => k.clip(i * 0.5, i * 0.5 + 0.5, { photo: true, look: ['zoomin'] }))
      for (const l of ls) {
        l.motionBlur = true
        l.effects.push(mkEffect('flash', { amt: 26, decay: 10 }))
      }
      M.forEach((m, i) => k.words(m, i * 0.5, i * 0.5 + 0.5, 'impact', { size: 300, y: 1560, anim: 'Zoom out', dur: 0.18, by: 'line' }))
      k.back([0.02, 0.02, 0.05], 6, 11)
      ;['3', '2', '1'].forEach((n, i) => k.words(n, 6 + i * 0.75, 6.75 + i * 0.75, 'countdown', { size: 760 }))
      k.words(String(y), 8.25, 11, 'nye', { size: 400, y: 900 })
      k.words('HAPPY NEW YEAR', 8.6, 11, 'nye', { size: 92, y: 1180, track: 120 })
      k.over('Fireworks', 8.25, 11, () => [mkEffect('fireworks', { int: 1.3, rate: 1.6, size: 130 })])
      k.over('Countdown shake', 6, 8.4, () => [mkEffect('pulse', { amt: 10, bpm: 80 })])
    },
  },
  {
    id: 's-velocity',
    name: 'Velocity',
    cat: 'Edits',
    about: 'Fast, slow, fast again, with a hit on every cut. Works best with clips of something moving.',
    tags: ['velocity', 'shake', 'slow motion', 'beat'],
    w: 1080,
    h: 1920,
    dur: 8,
    at: 2.7,
    build: k => {
      k.beats(0.5)
      const T = [0, 1.5, 2.5, 3.5, 4.5, 6, 8],
        hero: [number, number][] = [
          [0, 300],
          [0.24, 300],
          [0.4, 45],
          [0.68, 45],
          [0.84, 300],
          [1, 300],
        ],
        ls = T.slice(1).map((b, i) => k.clip(T[i], b, { pts: hero }))
      k.cuts(ls, ['t-zoom', 't-left', 't-spin', 't-right', 't-zoomin'])
      for (const l of ls) l.effects.unshift(mkEffect('transform', { scale: 106 }))
      for (const t of T.slice(1, -1)) hit(k, t, 90)
      k.over('Color', 0, 8, l => fx('ccdark', l))
    },
  },
  {
    id: 's-flash',
    name: 'Flash cuts',
    cat: 'Edits',
    about: 'Nine quick shots, each with its own hit. Good for the loud part of a song.',
    tags: ['fast', 'glitch', 'flash', 'neon'],
    w: 1080,
    h: 1920,
    dur: 6,
    at: 1.08,
    build: k => {
      k.beats(0.5)
      const H = ['rgbhit', 'inverthit', 'glitchhit', 'flashhit', 'blurhit'],
        ls = Array.from({ length: 9 }, (_, i) =>
          k.clip(i * 0.5, i === 8 ? 6 : i * 0.5 + 0.5, { look: [H[i % 5], i % 2 ? 'zoomin' : 'zoomout'] }),
        )
      for (const l of ls) l.motionBlur = true
      k.over('Color', 0, 6, l => fx('neoncity', l))
      k.over('Beat', 0, 4, () => [mkEffect('pulse', { amt: 7, bpm: 120 })], true)
      hit(k, 4, 130)
    },
  },
  {
    id: 's-swing',
    name: '3D swing',
    cat: 'Edits',
    about: 'Your clips swing past the camera like doors, with a soft glow around them.',
    tags: ['3d', 'camera', 'smooth'],
    w: 1080,
    h: 1920,
    dur: 7.5,
    at: 2.35,
    build: k => {
      k.back([0.03, 0.03, 0.07])
      const L = 1.5,
        n = 5
      for (let i = 0; i < n; i++) {
        const a = i * L,
          s = i % 2 ? 1 : -1,
          l = k.clip(a, a + L, { main: false })
        l.threeD = true
        l.motionBlur = true
        l.p.rotY = keyed([
          [0, s * 78, OUT],
          [0.55, s * 9, [0.4, 0, 0.6, 1]],
          [1, -s * 6, [0.7, 0, 0.95, 0.3]],
          [L, -s * 80],
        ])
        l.p.pos = keyed([
          [0, [540 + s * 560, 960, 500], OUT],
          [0.55, [540, 960, 90], [0.4, 0, 0.6, 1]],
          [1, [540, 960, 60], [0.7, 0, 0.95, 0.3]],
          [L, [540 - s * 560, 960, 500]],
        ])
        l.p.scale = pr([84, 84, 100])
        l.effects.push(mkEffect('stroke', { w: 5 }))
      }
      k.over('Glow', 0, 7.5, () => [
        mkEffect('dglow', { thr: 38, exp: 0.45, r: 150 }),
        mkEffect('leak', { int: 0.5, a: [0.5, 0.25, 1], b: [0.1, 0.5, 1] }),
      ])
    },
  },
  {
    id: 's-dump',
    name: 'Photo dump',
    cat: 'Photos',
    about: 'Eight photos drop onto the table one after another.',
    tags: ['polaroid', 'photos', 'summer'],
    w: 1080,
    h: 1920,
    dur: 7,
    at: 4.7,
    build: k => {
      k.back([0.9, 0.86, 0.79])
      k.over('Paper', 0, 7, () => [mkEffect('grain', { amt: 10 })])
      const P = [
        [330, 560, -9],
        [760, 700, 7],
        [360, 1080, 5],
        [770, 1230, -6],
        [330, 1540, -4],
        [790, 1640, 9],
        [560, 860, 3],
        [540, 1330, -7],
      ]
      P.forEach(([x, y, r], i) => {
        const a = 0.4 + i * 0.5,
          l = k.box(470, 500, a, 7, { x, y, pad: [26, 26, 104, 26], paper: [0.99, 0.98, 0.96], name: `Photo ${i + 1}` })
        l.motionBlur = true
        l.p.rot = keyed([
          [0, r + (i % 2 ? 24 : -24), OUT],
          [0.34, r],
        ])
        l.p.scale = keyed([
          [0, [190, 190, 100], OUT],
          [0.34, [100, 100, 100]],
        ])
        l.p.opacity = keyed([
          [0, 0],
          [0.08, 100],
        ])
        l.effects.push(mkEffect('shadow', { op: 42, dist: 18, soft: 40 }))
      })
      k.words('photo dump', 0.1, 7, 'marker', { size: 150, y: 175, fill: INK, anim: 'Typewriter', dur: 0.8, by: 'char', rot: -3 })
      k.over('Slow push', 0, 7, l => fx('zoomout', l))
    },
  },
  {
    id: 's-grid',
    name: 'Pop grid',
    cat: 'Photos',
    about: 'Four photos pop into a grid on the beat, then the fifth takes over.',
    tags: ['grid', 'collage', 'beat'],
    w: 1080,
    h: 1920,
    dur: 6,
    at: 2.3,
    build: k => {
      k.beats(0.5)
      k.back([0.06, 0.06, 0.08])
      const g = 18,
        w = (1080 - g * 3) / 2,
        h = (1920 - g * 3) / 2
      for (let i = 0; i < 4; i++) {
        const x = g + w / 2 + (i % 2) * (w + g),
          y = g + h / 2 + (i >> 1) * (h + g),
          a = i * 0.5,
          l = k.box(w, h, a, 3.4, { x, y, round: 34 })
        l.motionBlur = true
        l.p.scale = keyed([
          [0, [20, 20, 100], OVER],
          [0.3, [100, 100, 100]],
          [2, [100, 100, 100]],
        ])
        l.effects.push(mkEffect('flash', { amt: 45, decay: 9 }))
      }
      const last = k.clip(3, 6, { photo: true, main: false, look: ['zoomout'] })
      last.motionBlur = true
      last.p.scale = keyed([
        [0, [12, 12, 100], OUT],
        [0.5, [100, 100, 100]],
      ])
      last.p.rot = keyed([
        [0, -25, OUT],
        [0.5, 0],
      ])
      hit(k, 3.1, 60)
      k.words('the best ones', 3.7, 6, 'marker', { size: 130, y: 1610 })
    },
  },
  {
    id: 's-slow',
    name: 'Little moments',
    cat: 'Photos',
    about: 'Slow, warm and quiet. Five shots that melt into each other.',
    tags: ['calm', 'memories', 'soft', 'film'],
    w: 1080,
    h: 1920,
    dur: 10,
    at: 3.1,
    build: k => {
      const ls = Array.from({ length: 5 }, (_, i) => k.clip(i * 2, i * 2 + 2, { look: ['zoomout'] }))
      k.cuts(ls, ['t-blur', 't-fade'], 0.5)
      k.over('Film', 0, 10, l => [
        ...fx('softglow', l),
        mkEffect('look', { look: 1, amt: 60 }),
        mkEffect('grain', { amt: 14 }),
        mkEffect('vig', { amt: 34 }),
      ])
      k.words('little\nmoments', 0.5, 4.6, 'elegant', { size: 170, lead: 96, anim: 'Blur', dur: 1.1, out: 'Blur' }).effects.push(
        mkEffect('shadow', { op: 50, dist: 4, soft: 34 }),
      )
      k.words('are the big ones', 5.2, 10, 'elegant', {
        size: 104,
        y: 1500,
        anim: 'Blur',
        dur: 1.1,
        mark: [['big', [1, 0.8, 0.5]]],
      }).effects.push(mkEffect('shadow', { op: 65, dist: 4, soft: 34 }))
    },
  },
  {
    id: 's-cover',
    name: 'Now playing',
    cat: 'Photos',
    about: 'One photo as the cover of your song, with a bar that fills as it plays.',
    tags: ['music', 'song', 'lyrics', 'player'],
    w: 1080,
    h: 1920,
    dur: 12,
    at: 5,
    build: k => {
      const bg = k.clip(0, 12, { photo: true, main: false })
      bg.effects = [mkEffect('gblur', { r: 90 }), mkEffect('exposure', { e: -1.1 }), mkEffect('hsl', { s: 30 })]
      bg.p.scale = pr([125, 125, 100])
      bg.name = 'Blurred photo'
      const c = k.box(800, 800, 0, 12, { again: 'slot1', y: 760, round: 46, name: 'Cover' })
      c.p.scale = keyed([
        [0, [70, 70, 100], OUT],
        [0.7, [100, 100, 100]],
      ])
      c.effects.push(mkEffect('shadow', { op: 60, dist: 30, soft: 90 }))
      k.words('Song name', 0.3, 12, 'clean', { size: 78, x: 540, y: 1290, anim: 'Rise', by: 'line', dur: 0.5 })
      k.words('Who made it', 0.45, 12, 'clean', {
        size: 50,
        y: 1375,
        fill: [0.75, 0.76, 0.8],
        weight: 600,
        anim: 'Rise',
        by: 'line',
        dur: 0.5,
      })
      k.shape('Rectangle', 0, 12, 800, 10, 540, 1480, [0.42, 0.43, 0.48], { round: 5 })
      const bar = k.shape('Line', 0, 12, 800, 10, 540, 1480, null, { sw: 10 })
      bar.p.trimB = keyed([
        [0, 0],
        [12, 100],
      ])
      const dot = k.shape('Ellipse', 0, 12, 30, 30, 140, 1480, [1, 1, 1])
      dot.p.pos = keyed([
        [0, [140, 1480, 0]],
        [12, [940, 1480, 0]],
      ])
      k.shape('Ellipse', 0, 12, 136, 136, 540, 1640, [1, 1, 1])
      for (const x of [-18, 18]) k.shape('Rectangle', 0, 12, 18, 56, 540 + x, 1640, INK, { round: 5 })
      for (const s of [-1, 1]) {
        k.shape('Triangle', 0, 12, 48, 48, 540 + s * 190, 1640, [1, 1, 1], { rot: s * 90 })
        k.shape('Rectangle', 0, 12, 9, 48, 540 + s * 220, 1640, [1, 1, 1], { round: 3 })
      }
      k.over('Breathing', 0, 12, () => [mkEffect('pulse', { amt: 1.6, bpm: 120 })])
      k.song()
    },
  },
  {
    id: 's-words',
    name: 'Big words',
    cat: 'Words',
    about: 'One word at a time, as big as they go, over three clips.',
    tags: ['typography', 'motivation', 'text'],
    w: 1080,
    h: 1920,
    dur: 6,
    at: 2.7,
    build: k => {
      k.beats(0.5)
      const ls = [0, 2, 4].map(a => k.clip(a, a + 2, { look: ['zoomout'] }))
      k.cuts(ls, ['t-zoom', 't-shake'])
      k.over('Darker', 0, 6, () => [mkEffect('exposure', { e: -1.2 }), mkEffect('bc', { c: 18 }), mkEffect('grain', { amt: 16 })])
      const W: [string, number, number, number, number[]?][] = [
        ['THIS', 0, 0.5, 380],
        ['IS', 0.5, 1, 620],
        ['YOUR', 1, 1.5, 380],
        ['SIGN', 1.5, 2.5, 420, [1, 0.83, 0.2]],
        ['TO', 2.5, 3, 620],
        ['START', 3, 4, 330, [1, 0.42, 0.27]],
        ['RIGHT', 4, 4.5, 330],
        ['NOW', 4.5, 6, 520, [1, 0.83, 0.2]],
      ]
      for (const [t, a, b, size, fill] of W) k.words(t, a, b, 'kinetic', { size, fill, dur: 0.2, by: 'line' })
      hit(k, 1.5, 70)
      hit(k, 3, 70)
      hit(k, 4.5, 110)
    },
  },
  {
    id: 's-quote',
    name: 'Quiet quote',
    cat: 'Words',
    about: 'A few lines over one calm clip. Change the words and color the ones that matter.',
    tags: ['quote', 'poem', 'calm'],
    w: 1080,
    h: 1350,
    dur: 7,
    at: 4,
    build: k => {
      k.clip(0, 7, { look: ['zoomout'] })
      k.over('Mood', 0, 7, () => [
        mkEffect('exposure', { e: -0.9 }),
        mkEffect('look', { look: 1, amt: 70 }),
        mkEffect('vig', { amt: 60 }),
        mkEffect('grain', { amt: 12 }),
      ])
      k.words('Slow days\nmake the best\nstories.', 0.4, 7, 'elegant', {
        size: 128,
        lead: 116,
        anim: 'Fade',
        dur: 2.2,
        by: 'word',
        mark: [['best', GOLD]],
      })
      const l = k.shape('Line', 2.4, 7, 220, 6, 540, 980, null, { sw: 5, stroke: GOLD })
      l.p.trimB = keyed([
        [0, 0, IO],
        [0.8, 100],
      ])
      k.words('your name', 2.9, 7, 'elegant', { size: 46, y: 1050, fill: [0.86, 0.86, 0.88], anim: 'Fade', dur: 0.8, by: 'line' })
    },
  },
  {
    id: 's-top3',
    name: 'Top 3',
    cat: 'Words',
    about: 'Count down your three favorite anything.',
    tags: ['ranking', 'countdown', 'list'],
    w: 1080,
    h: 1920,
    dur: 9,
    at: 4.2,
    build: k => {
      const I = k.clip(0, 1.5, { look: ['zoomout'] }),
        ls = [3, 2, 1].map((_, i) => k.clip(1.5 + i * 2.5, 4 + i * 2.5, { look: ['zoomout'] }))
      I.effects.push(mkEffect('gblur', { r: 26 }), mkEffect('exposure', { e: -0.8 }))
      k.cuts([I, ...ls], ['t-flash', 't-left', 't-zoom'])
      k.words('MY\nTOP 3', 0.1, 1.5, 'title', { size: 330, lead: 98, mark: [['3', [1, 0.83, 0.2]]] })
      ;[3, 2, 1].forEach((n, i) => {
        const a = 1.5 + i * 2.5
        k.words(String(n), a, a + 2.5, 'impact', { size: 520, x: 210, y: 420, fill: [1, 0.83, 0.2], anim: 'Pop', dur: 0.35, by: 'line' })
        k.words(['third place', 'second place', 'the best one'][i], a + 0.2, a + 2.5, 'label', { size: 76, y: 1610 })
      })
      hit(k, 6.5, 100)
    },
  },
  {
    id: 's-tape',
    name: 'Old tape',
    cat: 'Vlog',
    about: 'Looks like it was filmed on a camcorder twenty years ago.',
    tags: ['retro', 'vhs', 'camcorder', '2000s'],
    w: 1080,
    h: 1920,
    dur: 8,
    at: 2.6,
    build: k => {
      const ls = Array.from({ length: 4 }, (_, i) => k.clip(i * 2, i * 2 + 2))
      k.cuts(ls, ['t-glitch'], 0.22)
      k.over('Tape', 0, 8, l => [...fx('retro', l), mkEffect('poster', { fps: 15 })])
      k.words('REC', 0, 8, 'type', { size: 74, x: 230, y: 170, font: 'VT323', weight: 400, anim: 'None' })
      const r = k.shape('Ellipse', 0, 8, 38, 38, 128, 172, [1, 0.16, 0.16])
      r.p.opacity = { v: 100, k: Array.from({ length: 16 }, (_, i) => mkKey(i * 0.5, i % 2 ? 0 : 100, [0, 0, 1, 1], true)) }
      k.words('PLAY ▶', 0, 2, 'type', { size: 74, x: 890, y: 170, font: 'VT323', weight: 400, anim: 'None' })
      k.words('12:04 PM\nJUN 21', 0, 8, 'type', {
        size: 78,
        x: 230,
        y: 1740,
        font: 'VT323',
        weight: 400,
        align: 'left',
        lead: 92,
        anim: 'None',
      })
    },
  },
  {
    id: 's-day',
    name: 'Day in my life',
    cat: 'Vlog',
    about: 'Five parts of your day, each with the time on it.',
    tags: ['vlog', 'routine', 'daily'],
    w: 1080,
    h: 1920,
    dur: 10,
    at: 4.9,
    build: k => {
      const D = [
          ['7:00 AM', 'wake up'],
          ['9:30 AM', 'coffee first'],
          ['1:00 PM', 'out and about'],
          ['6:00 PM', 'golden hour'],
          ['11:00 PM', 'good night'],
        ],
        ls = D.map((_, i) => k.clip(i * 2, i * 2 + 2, { look: ['zoomout'] }))
      k.cuts(ls, ['t-up'], 0.25)
      k.over('Color', 0, 10, () => [mkEffect('look', { look: 3, amt: 45 }), mkEffect('exposure', { e: -0.45 })])
      D.forEach(([t, w], i) => {
        k.words(t, i * 2 + 0.1, i * 2 + 2, 'bebas', { size: 230, y: 860, anim: 'Rise', dur: 0.35, by: 'char' })
        k.words(w, i * 2 + 0.25, i * 2 + 2, 'label', { size: 62, y: 1040 })
      })
    },
  },
  {
    id: 's-intro',
    name: 'Vlog intro',
    cat: 'Vlog',
    about: 'Four fast shots, then your title. Wide, for YouTube.',
    tags: ['youtube', 'title', 'opening'],
    w: 1920,
    h: 1080,
    dur: 6,
    at: 4.2,
    build: k => {
      k.beats(0.6)
      const ls = [0, 0.6, 1.2, 1.8].map((a, i) => k.clip(a, i === 3 ? 6 : a + 0.6, { look: i === 3 ? ['zoomout'] : ['zoomin'] }))
      for (const l of ls) l.motionBlur = true
      k.cuts(ls, ['t-left', 't-up', 't-zoom'], 0.2)
      hit(k, 2.4, 70)
      k.over('Darker', 2.4, 6, l => [mkEffect('exposure', { e: -0.7 }), mkEffect('look', { look: 0, amt: 80 }), ...fx('blurhit', l)])
      k.words('MY CHANNEL', 2.4, 6, 'title', { size: 290, y: 510, track: 20 })
      const u = k.shape('Line', 2.8, 6, 900, 12, 960, 690, null, { sw: 14, stroke: [1, 0.42, 0.27] })
      u.p.trimB = keyed([
        [0, 0, IO],
        [0.6, 100],
      ])
      k.words('new video every week', 3.1, 6, 'clean', { size: 62, y: 780, weight: 600, anim: 'Fade', dur: 0.6 })
    },
  },
  {
    id: 's-reel',
    name: 'Highlight reel',
    cat: 'Gaming & sports',
    about: 'Your best plays, slowed down at the right moment.',
    tags: ['gaming', 'sports', 'highlights', 'clutch'],
    w: 1080,
    h: 1920,
    dur: 9,
    at: 1.35,
    build: k => {
      k.beats(0.5)
      k.back([0.02, 0.02, 0.04], 0, 1)
      k.words('WATCH\nTHIS', 0, 1, 'kinetic', { size: 360, lead: 96, fill: [0.75, 1, 0.2], dur: 0.22, by: 'line' })
      const T = [1, 3, 5, 7, 9],
        ls = T.slice(1).map((b, i) =>
          k.clip(T[i], b, {
            pts: [
              [0, 260],
              [0.3, 260],
              [0.42, 30],
              [0.7, 30],
              [0.82, 260],
              [1, 260],
            ],
          }),
        )
      k.cuts(ls, ['t-rgb', 't-zoom', 't-shake'])
      k.over('Color', 1, 9, l => [...fx('cchdr', l), mkEffect('vig', { amt: 45 })])
      for (const t of [1, 3, 5, 7]) hit(k, t, 100)
      ;['ONE', 'TWO', 'THREE', 'GAME'].forEach((w, i) =>
        k.words(w, T[i] + 0.8, T[i] + 1.6, 'hot', { size: i === 3 ? 330 : 270, y: 1500, fill: [0.75, 1, 0.2], dur: 0.25 }),
      )
      k.c.layers
        .filter(l => l.type === 'text')
        .forEach(l =>
          l.effects.forEach(e => {
            if (e.type === 'dglow') e.p.tint = pr([0.6, 1, 0.1])
          }),
        )
    },
  },
  {
    id: 's-player',
    name: 'Player card',
    cat: 'Gaming & sports',
    about: 'One photo, a name and three numbers. For players, teams or characters.',
    tags: ['stats', 'player', 'team', 'intro'],
    w: 1080,
    h: 1350,
    dur: 6,
    at: 3.6,
    build: k => {
      k.back([0.07, 0.08, 0.12])
      const s = k.huge(k.shape('Rectangle', 0, 6, 900, 2200, 900, 675, [1, 0.36, 0.2], { rot: 18 }), 2.4)
      s.motionBlur = true
      s.p.pos = keyed([
        [0, [2000, 675, 0], OUT],
        [0.6, [900, 675, 0]],
      ])
      const s2 = k.huge(k.shape('Rectangle', 0, 6, 60, 2200, 360, 675, [1, 0.8, 0.3], { rot: 18 }), 2.4)
      s2.motionBlur = true
      s2.p.pos = keyed([
        [0, [1700, 675, 0], OUT],
        [0.75, [395, 675, 0]],
      ])
      const c = k.box(610, 860, 0.25, 6, { x: 700, y: 600, round: 30, name: 'Player' })
      c.motionBlur = true
      c.p.pos = keyed([
        [0, [1500, 600, 0], OUT],
        [0.6, [700, 600, 0]],
      ])
      c.p.rot = pr(3)
      c.effects.push(mkEffect('shadow', { op: 55, dist: 26, soft: 60 }))
      const foot = k.shape('Rectangle', 0.9, 6, 1080, 280, 540, 1210, [0.07, 0.08, 0.12])
      foot.p.pos = keyed([
        [0, [540, 1500, 0], OUT],
        [0.5, [540, 1210, 0]],
      ])
      k.words('YOUR\nNAME', 0.6, 6, 'impact', { size: 215, x: 270, y: 850, align: 'left', lead: 92, anim: 'Slide', dur: 0.4, by: 'line' })
      ;(
        [
          ['98', 'SPEED'],
          ['91', 'SKILL'],
          ['87', 'POWER'],
        ] as const
      ).forEach(([v, n], i) => {
        const x = 200 + i * 330,
          a = 1.2 + i * 0.2
        k.words(v, a, 6, 'bebas', { size: 150, x, y: 1175, fill: [1, 0.8, 0.3], anim: 'Pop', dur: 0.35, by: 'line' })
        k.words(n, a + 0.1, 6, 'bebas', { size: 56, x, y: 1270, track: 80, anim: 'Fade', dur: 0.3 })
      })
    },
  },
  {
    id: 's-bday',
    name: 'Happy birthday',
    cat: 'Parties & love',
    about: 'Four photos, a lot of confetti.',
    tags: ['birthday', 'party', 'confetti', 'friend'],
    w: 1080,
    h: 1920,
    dur: 8,
    at: 1.6,
    build: k => {
      k.back([0.98, 0.55, 0.62])
      const s = k.huge(k.shape('Star', 0, 8, 2700, 2700, 540, 960, [1, 0.66, 0.7]), 2.6)
      s.p.points = pr(16)
      s.p.inner = pr(55)
      s.p.rot = keyed([
        [0, 0],
        [8, 60],
      ])
      k.over('Confetti behind', 0, 8, () => [mkEffect('confetti', { amt: 62, size: 135 })])
      for (let i = 0; i < 4; i++) {
        const a = i * 2,
          l = k.box(780, 940, a, a + 2, { y: 1080, pad: [28, 28, 28, 28], round: 40 })
        l.motionBlur = true
        l.p.rot = keyed([
          [0, i % 2 ? 20 : -20, OVER],
          [0.4, i % 2 ? 4 : -4],
        ])
        l.p.scale = keyed([
          [0, [20, 20, 100], OVER],
          [0.4, [100, 100, 100]],
          [1.75, [100, 100, 100], [0.6, 0, 1, 0.4]],
          [2, [0, 0, 100]],
        ])
        l.effects.push(mkEffect('shadow', { op: 35, dist: 20, soft: 50 }))
      }
      k.words('HAPPY\nBIRTHDAY', 0.1, 8, 'party', { size: 210, y: 350, lead: 92 })
      k.words('love you, Name', 1, 8, 'sweet', { size: 104, y: 1740, fill: [0.86, 0.12, 0.36] })
      k.over('Confetti in front', 0, 8, () => [mkEffect('confetti', { amt: 9, size: 210, seed: 7 })])
    },
  },
  {
    id: 's-love',
    name: 'You and me',
    cat: 'Parties & love',
    season: 'valentine',
    about: 'Four photos inside a beating heart.',
    tags: ['love', 'couple', 'heart', 'anniversary'],
    w: 1080,
    h: 1920,
    dur: 8,
    at: 2.8,
    build: k => {
      k.back([0.33, 0.04, 0.13])
      k.over('Hearts', 0, 8, () => [mkEffect('hearts', { amt: 38, size: 90 }), mkEffect('vig', { amt: 45 })])
      const n = 48,
        W = 900,
        H = 860,
        pts = Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2
          return {
            x: W / 2 + Math.pow(Math.sin(a), 3) * W * 0.49,
            y: H * 0.47 - ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16.5) * H * 0.49,
            ix: 0,
            iy: 0,
            ox: 0,
            oy: 0,
          }
        })
      for (let i = 3; i >= 0; i--) {
        const l = k.box(W, H, i * 2, Math.min(8, i * 2 + 2.4), { y: 880 })
        l.masks = [mkMask(structuredClone(pts))]
        l.effects.push(mkEffect('pulse', { amt: 5, bpm: 60, sharp: 4 }), mkEffect('stroke', { w: 12, color: [1, 0.82, 0.86] }))
        if (i < 3)
          l.p.opacity = keyed([
            [0, 100],
            [2, 100],
            [2.4, 0],
          ])
      }
      k.words('you & me', 0.4, 8, 'sweet', { size: 190, y: 1500, fill: [1, 1, 1] })
      k.words('since 2024', 1.2, 8, 'elegant', { size: 66, y: 1690, anim: 'Fade' })
    },
  },
  {
    id: 's-drop',
    name: 'New drop',
    cat: 'Shop',
    about: 'Show off something new: two photos, a price and where to get it.',
    tags: ['product', 'sale', 'store', 'launch'],
    w: 1080,
    h: 1920,
    dur: 7,
    at: 2.2,
    build: k => {
      k.back([0.95, 0.93, 0.88])
      const t = k.huge(
        k.words('NEW DROP  NEW DROP  NEW DROP', 0, 7, 'bebas', { size: 420, y: 330, fill: [0.88, 0.85, 0.79], anim: 'None' }),
        4,
      )
      t.p.pos = keyed([
        [0, [1500, 330, 0]],
        [7, [-200, 330, 0]],
      ])
      const t2 = k.huge(
        k.words('NEW DROP  NEW DROP  NEW DROP', 0, 7, 'bebas', { size: 420, y: 1640, fill: [0.88, 0.85, 0.79], anim: 'None' }),
        4,
      )
      t2.p.pos = keyed([
        [0, [-400, 1640, 0]],
        [7, [1300, 1640, 0]],
      ])
      const c = k.shape('Ellipse', 0, 7, 980, 980, 540, 940, [1, 0.42, 0.27])
      c.p.scale = keyed([
        [0, [0, 0, 100], OVER],
        [0.5, [100, 100, 100]],
      ])
      for (let i = 0; i < 2; i++) {
        const a = i ? 3.5 : 0.2,
          b = i ? 7 : 3.5,
          l = k.box(740, 980, a, b, { y: 940, round: 44 })
        l.motionBlur = true
        l.p.pos = keyed([
          [0, [540, 2700, 0], OUT],
          [0.6, [540, 940, 0]],
        ])
        l.p.rot = keyed([
          [0, i ? -16 : 16, OUT],
          [0.6, i ? 3 : -3],
          [b - a, i ? 5 : -5],
        ])
        l.effects.push(mkEffect('shadow', { op: 40, dist: 24, soft: 60 }))
      }
      k.words('$49', 0.9, 7, 'tape', { size: 150, x: 850, y: 1330, rot: 9, anim: 'Pop' })
      k.words('The thing\neveryone wants', 0.7, 7, 'clean', { size: 92, y: 1590, fill: INK, lead: 104, anim: 'Rise', by: 'line', dur: 0.5 })
      k.words('LINK IN BIO', 1.6, 7, 'label', { size: 58, y: 1800, fill: [1, 1, 1] }).text!.plate = { c: INK, o: 100 }
    },
  },
  {
    id: 's-before',
    name: 'Before and after',
    cat: 'Shop',
    about: 'A line slides across and shows the difference. Rooms, cars, drawings, haircuts.',
    tags: ['makeover', 'compare', 'transformation'],
    w: 1080,
    h: 1350,
    dur: 7,
    at: 2.75,
    build: k => {
      k.clip(0, 7, { photo: true, main: false }).name = 'After'
      const b = k.clip(0, 7, { photo: true, main: false })
      b.name = 'Before'
      k.p.assets.slot1.name = 'After photo'
      k.p.assets.slot2.name = 'Before photo'
      const at: [number, number, Ease?][] = [
        [0, 0],
        [1, 0, IO],
        [2.4, 62, IO],
        [3.6, 34, IO],
        [5, 100],
      ]
      b.effects.push(mkEffect('wipe', { angle: 90, soft: 0 }))
      b.effects[0].p.p = keyed(at)
      const l = k.shape('Rectangle', 0, 5, 10, 1350, 0, 675, [1, 1, 1])
      l.p.pos = keyed(at.map(([t, v, e]) => [t, [(1080 * v) / 100, 675, 0], e]))
      const L = k.words('BEFORE', 0.2, 3.6, 'label', { size: 54, x: 850, y: 110, anim: 'Fade' }),
        R = k.words('AFTER', 1.6, 7, 'label', { size: 54, x: 190, y: 110, anim: 'Fade' })
      void L
      void R
      k.words('done.', 5.1, 7, 'title', { size: 300, y: 1090 })
      k.over('Shine', 5, 7, () => [mkEffect('flash', { amt: 60, decay: 5 })])
    },
  },
]

/** One of the 3D scenes as a template: its pictures are the spots. */
const inSpace = (id: string, name: string, about: string, back: number[], at: number, add?: (k: Kit, dur: number) => void): Starter => {
  const s = SCENES.find(x => x.id === id)!
  return {
    id: `s-3d${id}`,
    name,
    cat: '3D',
    about,
    tags: ['3d', 'camera', 'photos'],
    w: 1080,
    h: 1920,
    dur: s.dur,
    at,
    build: k => {
      k.back(back)
      const made = s.make(
        k.c,
        Array.from({ length: s.pics }, () => k.pic()),
        0,
        s.dur,
      )
      k.c.layers.unshift(...made.layers)
      putMove(k.c, made.cam, 0, s.dur)
      add?.(k, s.dur)
    },
  }
}
STARTERS.push(
  inSpace('cube', 'Photo cube', 'Six of your photos on a cube that turns while the camera rises past it.', [0.05, 0.05, 0.09], 2.2),
  inSpace('tunnel', 'Picture tunnel', 'Fly straight through your photos. Good for a whole trip in eight seconds.', [0.02, 0.02, 0.05], 3.4),
  inSpace('wall', 'Spinning wall', 'Two rings of photos turning around the camera’s view.', [0.06, 0.04, 0.05], 3.6),
  inSpace('room', 'Gallery room', 'Walk into a room with your photos on the walls and stop at the best one.', [0.1, 0.09, 0.09], 1.2),
  inSpace('planets', 'Planets', 'Your photos as little planets, with a gold ring.', [0.01, 0.01, 0.04], 5.4),
  inSpace('stack', 'Falling stack', 'Photos drop onto a table one by one.', [0.09, 0.07, 0.08], 4.6),
)

/** The edit inside, fresh each time. */
export function starterDoc(id: string): Project | null {
  const s = STARTERS.find(x => x.id === id)
  if (!s) return null
  const k = new Kit(s)
  s.build(k)
  return k.p
}
/** How many clips or photos it takes. A song is extra. */
export const spots = (p: Project) => Object.values(p.assets).filter(a => a.kind !== 'audio').length
