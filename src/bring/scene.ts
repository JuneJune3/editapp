import { mkComp, mkEffect, mkLayer, mkMask, pr } from '../core/factory'
import type { Asset, BlendMode, Comp, Ease, Layer, Prop, Val } from '../core/types'
import {
  base,
  clampN,
  fin,
  fontFor,
  keyed,
  mapProp,
  miss,
  onTop,
  ovalPts,
  pathPts,
  rectPts,
  widthOf,
  wrap,
  type Plan,
  type Ref,
} from './common'

/**
 * Reads a scene kept as XML, the kind phone motion editors share.
 * Times are in ms; key times are a share of the layer's length; an `e` curve eases into the key it sits on.
 * A layer sits with its middle on `location`, and a child counts from its parent's middle.
 */
const nums = (s: string | null | undefined) => (s ?? '').split(',').map(x => fin(x))
const color = (s: string | null | undefined): number[] => {
  const m = /^#?([0-9a-f]{2})?([0-9a-f]{6})$/i.exec((s ?? '').trim())
  if (!m) return [1, 1, 1, 1]
  const v = parseInt(m[2], 16)
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, m[1] ? parseInt(m[1], 16) / 255 : 1]
}
const ease = (s: string | null): Ease | undefined => {
  const m = s?.match(/^cubicBezier\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/)
  return m ? [clampN(fin(m[1]), 0, 1), fin(m[2]), clampN(fin(m[3], 1), 0, 1), fin(m[4], 1)] : undefined
}
const kid = (e: Element | null | undefined, tag: string) => (e ? ([...e.children].find(c => c.tagName === tag) ?? null) : null)
const kids = (e: Element, tag: string) => [...e.children].filter(c => c.tagName === tag)
const LAYERS = new Set(['shape', 'text', 'embedScene', 'audio', 'camera', 'nullobj', 'drawing'])
const BLEND: Record<string, BlendMode> = {
  screen: 'screen',
  overlay: 'overlay',
  multiply: 'multiply',
  'soft-overlay': 'softLight',
  'soft-light': 'softLight',
  'hard-light': 'hardLight',
  'linear-dodge': 'add',
  add: 'add',
  lighten: 'lighten',
  'lighter-color': 'lighten',
  darken: 'darken',
  'darker-color': 'darken',
  subtract: 'subtract',
  diff: 'difference',
  difference: 'difference',
  exclude: 'exclusion',
  exclusion: 'exclusion',
  'color-dodge': 'colorDodge',
  'color-burn': 'colorBurn',
  'linear-burn': 'multiply',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
}
/** Their text sizes count in points; about three pixels each on the canvas. */
const TEXT = 3

type P = (name: string, d: number) => Prop
/** Their effect → ours. `n` reads a number setting, with keyframes; null means it's left out on purpose. */
const FXMAP: [RegExp, (n: P, c: (name: string) => number[], h: number) => { type: string; p?: Record<string, Prop | Val> } | null][] = [
  [/^gaussianblur|^blur\d?$|^lensblur|^boxblur/, n => ({ type: 'gblur', p: { r: x(n('strength', 0.15), 120) } })],
  [/^dblur|^directionalblur/, n => ({ type: 'dblur', p: { len: x(n('strength', 0.15), 500), angle: n('angle', 0) } })],
  [/^zoomblur|^radialblur/, n => ({ type: 'zblur', p: { amt: x(n('strength', 0.15), 100) } })],
  [/^spinblur/, n => ({ type: 'sblur', p: { angle: n('angle', 5) } })],
  [
    /^(shake|randomdisplace)\d?$/,
    n => ({ type: 'shake', p: { amp: n('mag', 50), freq: n('freq', 2), zoom: 0, rot: 0, seed: x(n('seed', 0), 100) } }),
  ],
  [/^swing\d?$/, n => ({ type: 'swing', p: { angle: x(n('a2', 30), 1), freq: n('freq', 2) } })],
  [/^oscillate\d?$/, n => ({ type: 'shake', p: { amp: n('mag', 25), freq: n('freq', 2), zoom: 0, rot: 0 } })],
  [/^exposure/, n => ({ type: 'exposure', p: { e: n('exposure', 0), g: n('gamma', 1), off: n('offset', 0) } })],
  [/^(brightcont|brightnesscontrast)/, n => ({ type: 'bc', p: { b: x(n('brightness', 0), 100), c: x(n('contrast', 0), 100) } })],
  [
    /^satvib/,
    n => ({ type: 'grade', p: { con: x(n('contrast', 0), 60), sat: x(n('saturation', 0), 100), vib: x(n('vib', 1), 100, -100) } }),
  ],
  [/^hueshift/, n => ({ type: 'hsl', p: { h: n('hue', 0), s: 0 } })],
  [/^colortemperature/, n => ({ type: 'grade', p: { con: 0, vib: 0, temp: x(n('temperature', 6.5), -12, 78) } })],
  [
    /^highlightshadow/,
    n => ({ type: 'grade', p: { con: 0, vib: 0, hi: x(n('highlights', 1), 100, -100), sh: x(n('shadows', 1), 100, -100) } }),
  ],
  [/^colorize/, (_n, c) => ({ type: 'tint', p: { b: c('tint'), amt: 70 } })],
  [/^invert/, () => ({ type: 'invert' })],
  [/^posterize/, n => ({ type: 'levels', p: { n: n('stepCount', 10) } })],
  [/^threshold/, () => ({ type: 'bw', p: { c: 200 } })],
  [
    /^vignette/,
    n => ({ type: 'vig', p: { amt: x(n('strength', 0.8), 100), size: x(n('scale', 0.95), 65), soft: x(n('feather', 0.5), 100) } }),
  ],
  [/^(rgbsep|rgbsplit|chroma(tic)?aberration)/, n => ({ type: 'rgb', p: { amt: x(n('strength', 0.15), 100), angle: n('angle', 0) } })],
  [/^sharpen|^unsharp/, n => ({ type: 'sharp', p: { amt: x(n('strength', 1), 80), r: n('radius', 1) } })],
  [/^(deep.?glow|softglow|lightglow|bloom)/, n => ({ type: 'dglow', p: { exp: x(n('intensity', 0.7), 1), thr: 25 } })],
  [/^glow/, () => ({ type: 'glow' })],
  [/^edgeglow/, (_n, c) => ({ type: 'neon', p: { color: c('fillColor') } })],
  [
    /^chromakey/,
    (n, c) => ({ type: 'chroma', p: { key: c('keyColor'), tol: x(n('threshold', 0.1), 200), soft: x(n('feather', 0.05), 150) } }),
  ],
  [/^lumakey/, () => ({ type: 'lkey' })],
  [/^(tile|repeat|offset)\d?$/, () => ({ type: 'tile' })],
  [/^mirror/, () => ({ type: 'reflect' })],
  [/^kaleido/, () => ({ type: 'kaleido' })],
  [/^(turbulentdisplace|fractalwarp)/, n => ({ type: 'turb', p: { amp: x(n('intensity', 0.25), 200), speed: 0 } })],
  [/^wavewarp/, n => ({ type: 'wave', p: { amp: n('m1', 20), speed: 0 } })],
  [/^circularripple/, n => ({ type: 'ripple', p: { amp: x(n('strength', 0.025), 1000), speed: 0 } })],
  [/^pinchbulge/, n => ({ type: 'bulge', p: { amt: x(n('strength', -0.9), 1), radius: x(n('radius', 0.3), 200) } })],
  [/^(twirl|swirl)/, n => ({ type: 'twirl', p: { angle: n('angle', 90) } })],
  [/^(mosaic|pixelate)/, n => ({ type: 'pixel', p: { size: n('size', 10) } })],
  [/^halftone/, n => ({ type: 'half', p: { angle: n('angle', 45) } })],
  [/^(noise|grain)/, n => ({ type: 'grain', p: { amt: x(n('amount', 0.25), 100) } })],
  [/^dropshadow/, () => ({ type: 'shadow' })],
  [/^wipe/, n => ({ type: 'wipe', p: { p: x(n('end', 1), -100, 100), angle: x(n('angle', 0), 1, 90) } })],
  [/^blockdissolve/, () => ({ type: 'blocks' })],
  [/^(blink|flicker)/, n => ({ type: 'strobe', p: { freq: n('freq', 2) } })],
]
const x = (p: Prop, k: number, add = 0): Prop => mapProp(p, v => (v as number) * k + add)

export function readScene(text: string, fallback: string): Plan {
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml'),
    root = doc.documentElement
  if (doc.getElementsByTagName('parsererror').length || root.tagName !== 'scene')
    throw new Error('That XML file isn’t a scene EditApp can read.')
  const media = new Map<string, Element>(),
    refs = new Map<string, Ref>()
  for (const m of doc.querySelectorAll('media')) {
    const u = m.getAttribute('uri')
    if (u) media.set(u, m)
  }
  for (const e of doc.querySelectorAll('[fillImage],[fillVideo],[src]'))
    for (const at of ['fillImage', 'fillVideo', 'src'] as const) {
      const u = e.getAttribute(at)
      if (!u || refs.has(u) || /^(sample|asset|font):/.test(u)) continue
      const m = media.get(u),
        w = fin(m?.getAttribute('width')),
        h = fin(m?.getAttribute('height')),
        turn = [90, 270].includes(fin(m?.getAttribute('orientation'))),
        us = fin(m?.getAttribute('duration'))
      refs.set(u, {
        key: u,
        name: m?.getAttribute('filename') || m?.getAttribute('title') || base(decode(u)),
        kind: at === 'fillImage' ? 'image' : at === 'fillVideo' ? 'video' : 'audio',
        w: turn ? h : w,
        h: turn ? w : h,
        fps: fin(m?.getAttribute('fps'), 30),
        dur: us > 1e5 ? us / 1e6 : us > 100 ? us / 1000 : fin(e.getAttribute('outTime')) / 1000 || 10,
      })
    }
  return {
    name: root.getAttribute('title')?.trim() || fallback,
    refs: [...refs.values()],
    build: async assets => {
      const missed = new Map<string, number>(),
        comps: Comp[] = []
      await scene(root, 'Main', assets, missed, comps, 0)
      return { comps, missed }
    },
  }
}
const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

async function scene(
  s: Element,
  name: string,
  assets: Map<string, Asset>,
  missed: Map<string, number>,
  comps: Comp[],
  depth: number,
  atLeast = 0,
): Promise<Comp> {
  const list = [...s.children].filter(e => LAYERS.has(e.tagName)),
    W = clampN(Math.round(fin(s.getAttribute('width'), 1080)), 2, 8192),
    H = clampN(Math.round(fin(s.getAttribute('height'), 1920)), 2, 8192)
  const total =
      Math.max(fin(s.getAttribute('totalTime')), atLeast * 1000) / 1000 ||
      Math.max(...list.map(e => fin(e.getAttribute('endTime')) / 1000), 1),
    bg = color(s.getAttribute('bgcolor') ?? '#FF000000'),
    fps = clampN(fin(s.getAttribute('fps'), 30), 1, 120)
  const c = mkComp({ name, w: W, h: H, fps, dur: total, bg: [bg[0], bg[1], bg[2]] })
  comps.push(c)
  if (depth && bg[3] > 0.5 && s.hasAttribute('bgcolor')) {
    const b = mkLayer('solid', c, { name: 'Background', p: { fill: pr(bg.slice(0, 3)) } })
    c.layers.push(b)
  }
  const deep = list.some(e => e.tagName === 'camera'),
    by = new Map<string, { l: Layer; kx: number; ky: number; e: Element }>(),
    layers: { l: Layer; e: Element }[] = []
  for (const e of list) {
    const tag = e.tagName,
      t0 = fin(e.getAttribute('startTime')) / 1000,
      t1 = Math.max(t0 + 0.001, fin(e.getAttribute('endTime'), total * 1000) / 1000),
      len = t1 - t0,
      label =
        e
          .getAttribute('label')
          ?.replace(/;\s*c:\w+$/, '')
          .trim() ?? ''
    const speed = clampN(fin(e.getAttribute('speed'), 1) || 1, 0.05, 50),
      skip = tag === 'embedScene' || e.getAttribute('fillVideo') || tag === 'audio' ? fin(e.getAttribute('inTime')) / 1000 / speed : 0
    /** One setting, still or moving, with key times moved to where our layer starts counting. */
    const read = (el: Element | null | undefined, conv: (v: string) => Val, d: Val): Prop => {
      if (!el) return { v: d }
      const ks = kids(el, 'kf')
      if (!ks.length) return { v: el.hasAttribute('value') ? conv(el.getAttribute('value')!) : d }
      return keyed(
        ks.map(k => ({
          t: fin(k.getAttribute('t')) * len + skip,
          v: conv(k.getAttribute('v') ?? ''),
          e: ease(k.getAttribute('e')),
          hold: /^(hold|step)/.test(k.getAttribute('e') ?? ''),
        })),
      )
    }
    const own = (n: string) => kids(e, 'property').find(p => p.getAttribute('name') === n) ?? null
    const when = { in: t0, out: t1, start: t0 - skip }
    let l: Layer | null = null,
      kx = 1,
      ky = 1
    const tr = kid(e, 'transform'),
      fill = read(kid(e, 'fillColor'), v => color(v).slice(0, 3), [1, 1, 1]),
      see = color(kid(e, 'fillColor')?.getAttribute('value'))[3]
    const size = read(
        own('size'),
        (v): number[] => {
          const [a, b] = nums(v)
          return [a, b ?? a]
        },
        [100, 100],
      ),
      s0 = (size.k?.[0].v ?? size.v) as number[],
      kind = (e.getAttribute('s') ?? '.rect').split('.').pop()!,
      ft = e.getAttribute('fillType')
    if (tag === 'shape' || tag === 'drawing') {
      const uri = e.getAttribute('fillImage') || e.getAttribute('fillVideo'),
        a = uri ? assets.get(uri) : undefined,
        d = kid(kid(e, 'path') ?? kid(e, 'parameter') ?? undefined, 'contour')?.getAttribute('d') ?? kid(e, 'path')?.getAttribute('d'),
        path = d ? pathPts(d) : null
      if (tag === 'drawing' && !path) {
        miss(missed, 'hand drawings')
        continue
      }
      if (a) {
        // a picture or clip poured into a shape: scaled to fill it, and cut to its outline
        l = mkLayer(
          a.kind === 'image' ? 'image' : 'video',
          c,
          { name: label || a.name.replace(/\.[^.]+$/, ''), asset: a.id, audio: a.hasAudio, ...when },
          [a.w, a.h],
        )
        const w = Math.max(1, s0[0] * 2),
          h = Math.max(1, s0[1] * 2),
          fit = e.getAttribute('mediaFillMode'),
          k = fit === 'fit' ? Math.min(w / a.w, h / a.h) : Math.max(w / a.w, h / a.h)
        kx = fit === 'stretch' ? w / a.w : k
        ky = fit === 'stretch' ? h / a.h : k
        const x0 = a.w / 2 - w / 2 / kx,
          y0 = a.h / 2 - h / 2 / ky,
          pts = path
            ? path.pts.map(p => ({
                x: a.w / 2 + p.x / kx,
                y: a.h / 2 + p.y / ky,
                ix: p.ix / kx,
                iy: p.iy / ky,
                ox: p.ox / kx,
                oy: p.oy / ky,
              }))
            : /circle/.test(kind)
              ? ovalPts(a.w / 2, a.h / 2, w / 2 / kx, h / 2 / ky)
              : rectPts(
                  x0,
                  y0,
                  w / kx,
                  h / ky,
                  /round/.test(kind)
                    ? fin(own('radius')?.getAttribute('value') ?? own('cornerRadius')?.getAttribute('value'), Math.min(w, h) * 0.1) / kx
                    : 0,
                )
        if (path || /circle|round/.test(kind) || x0 > 0.5 || y0 > 0.5) l.masks.push(mkMask(pts))
        if (size.k) miss(missed, 'moving frame sizes')
        if (uri && e.getAttribute('fillVideo')) l.p.speed = pr(speed * 100)
      } else {
        const K = path
          ? 'Path'
          : /circle/.test(kind)
            ? 'Ellipse'
            : /triangle/.test(kind)
              ? 'Triangle'
              : /star/.test(kind)
                ? 'Star'
                : /poly|penta/.test(kind)
                  ? 'Polygon'
                  : /line/.test(kind)
                    ? 'Line'
                    : /arrow/.test(kind)
                      ? 'Arrow'
                      : /plus/.test(kind)
                        ? 'Cross'
                        : /callout/.test(kind)
                          ? 'Speech'
                          : 'Rectangle'
        const rad = own('radius') ?? own('outerRadius'),
          R = K === 'Ellipse' || K === 'Star' || K === 'Polygon' || K === 'Triangle' ? rad && read(rad, v => fin(v) * 2, 200) : null
        l = mkLayer('shape', c, {
          name: label || K,
          shape: path ? { kind: 'Path', pts: path.pts, closed: path.closed } : { kind: K },
          ...when,
        })
        l.p.w = R || mapProp(size, v => (v as number[])[0] * 2)
        l.p.h = R ? structuredClone(R) : mapProp(size, v => (v as number[])[1] * 2)
        l.p.fill = fill
        if (ft === 'none') l.p.fillOp = pr(0)
        else if (see < 1) l.p.fillOp = pr(see * 100)
        if (/round/.test(kind)) l.p.round = read(own('radius') ?? own('cornerRadius'), v => fin(v), Math.min(s0[0], s0[1]) * 0.2)
        if (own('pointCount')) l.p.points = read(own('pointCount'), v => fin(v), 5)
        const inner = fin(own('innerRadius')?.getAttribute('value')),
          outer = fin(own('outerRadius')?.getAttribute('value'))
        if (K === 'Star' && inner && outer) l.p.inner = pr((inner / outer) * 100)
        if (uri) miss(missed, 'sample pictures')
        if (ft === 'gradient') {
          const g = kid(e, 'gradient'),
            A = color(g?.getAttribute('startColor')),
            B = color(g?.getAttribute('endColor'))
          l.p.fill = pr([0, 1, 2].map(i => (A[i] + B[i]) / 2))
          miss(missed, 'gradients, now one color')
        }
      }
    } else if (tag === 'text') {
      const spec = decode(e.getAttribute('font') ?? ''),
        q = new URLSearchParams(spec.split('?')[1] ?? ''),
        f = fontFor(q.get('name') ?? spec),
        px = fin(e.getAttribute('size'), 18) * TEXT,
        weight = clampN(
          fin(q.get('weight'), 0) || (/black|heavy/i.test(spec) ? 900 : /bold/i.test(spec) ? 700 : /imported/.test(spec) ? 700 : 400),
          100,
          900,
        ),
        italic = q.get('italic') === '1' || /italic/i.test(spec),
        align = (['left', 'right'].includes(e.getAttribute('align') ?? '') ? e.getAttribute('align') : 'center') as
          'left' | 'center' | 'right' | 'center' | 'right'
      if (!f.same) miss(missed, 'fonts, swapped for a close one')
      const raw = kid(e, 'content')?.textContent ?? '',
        css = `${italic ? 'italic ' : ''}${weight} {} "${f.font}"`
      await document.fonts?.load(css.replace('{}', '40px')).catch(() => null)
      const box = fin(e.getAttribute('wrapWidth')),
        t = wrap(raw, css, px, box * 1.01)
      l = mkLayer('text', c, { name: label || raw.trim().slice(0, 30) || 'Text', ...when })
      Object.assign(l.text!, { text: t, font: f.font, weight, italic, align })
      l.p.size = pr(px)
      l.p.fill = fill
      l.p.lead = pr(120)
      if (align !== 'center' && box) {
        const wide = Math.max(0, ...t.split('\n').map(s => widthOf(s, css, px))),
          off = ((box - wide) / 2) * (align === 'left' ? 1 : -1)
        l.p.anchor = pr([c.w / 2 + off, c.h / 2, 0])
      }
    } else if (tag === 'embedScene') {
      const inner = kid(e, 'scene')
      if (!inner || depth > 12) continue
      const g = await scene(inner, label || 'Group', assets, missed, comps, depth + 1, (t1 - t0 + skip) * speed)
      l = mkLayer('comp', c, { name: g.name, comp: g.id, ...when }, [g.w, g.h])
      l.p.speed = pr(speed * 100)
    } else if (tag === 'audio') {
      const a = assets.get(e.getAttribute('src') ?? '')
      if (!a) continue
      l = mkLayer('audio', c, { name: label || a.name.replace(/\.[^.]+$/, ''), asset: a.id, ...when })
      l.p.speed = pr(speed * 100)
      for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
    } else if (tag === 'nullobj') l = mkLayer('null', c, { name: label || 'Null', ...when })
    else if (tag === 'camera') {
      l = mkLayer('camera', c, { name: label || 'Camera', ...when })
      const pos = read(
          kid(tr, 'location'),
          v => {
            const [a, b, z] = nums(v)
            return [a, b, z ?? 0]
          },
          [W / 2, H / 2, -H * 1.5397],
        ),
        fov = read(kid(e, 'fov'), v => fin(v), 36)
      l.p.pos = pos
      l.p.poi = mapProp(pos, v => {
        const [a, b, z] = v as number[]
        return [a, b, z + 2000]
      })
      l.p.zoom = mapProp(fov, v => H / 2 / Math.tan((clampN(v as number, 1, 170) * Math.PI) / 360))
      l.p.roll = read(kid(tr, 'rotation'), v => fin(v), 0)
    }
    if (!l) continue
    if (l.p.volume && kid(e, 'gain')) l.p.volume = read(kid(e, 'gain'), v => clampN(fin(v, 1) * 100, 0, 400), 100)
    if (kid(e, 'speedMap') && kids(kid(e, 'speedMap')!, 'kf').length > 1) miss(missed, 'speed curves')
    if (tag !== 'audio' && tag !== 'camera') {
      const loc = read(
          kid(tr, 'location'),
          v => {
            const [a, b, z] = nums(v)
            return [a, b, z ?? 0]
          },
          tr || e.getAttribute('parent') ? [0, 0, 0] : [W / 2, H / 2, 0],
        ),
        piv = nums(kid(tr, 'pivot')?.getAttribute('value') ?? kids(kid(tr, 'pivot') ?? e, 'kf')[0]?.getAttribute('v') ?? '0,0')
      const an = l.p.anchor.v as number[]
      l.p.anchor = pr([an[0] + piv[0] / kx, an[1] + (piv[1] ?? 0) / ky, 0])
      l.p.pos = mapProp(loc, v => {
        const [a, b, z] = v as number[]
        return [a + piv[0], b + (piv[1] ?? 0), z]
      })
      l.p.scale = mapProp(
        read(
          kid(tr, 'scale'),
          v => {
            const [a, b] = nums(v)
            return [a, b ?? a]
          },
          [1, 1],
        ),
        v => {
          const [a, b] = v as number[]
          return [a * kx * 100, b * ky * 100, 100]
        },
      )
      l.p.rot = read(kid(tr, 'rotation'), v => fin(v), 0)
      l.p.opacity = read(kid(tr, 'opacity'), v => clampN(fin(v, 1) * 100, 0, 100), 100)
      if (loc.k ? loc.k.some(k => Math.abs((k.v as number[])[2]) > 0.5) : Math.abs((loc.v as number[])[2]) > 0.5) l.threeD = true
    }
    // a shape that lifts what's under it is what EditApp calls an adjustment layer; moving it moves the picture below
    if (
      tag === 'shape' &&
      l.type === 'shape' &&
      kids(e, 'effect').some(f => /\.lift\d*$/.test(f.getAttribute('id') ?? '') && f.getAttribute('enabled') !== 'false') &&
      !e.getAttribute('parent')
    ) {
      const q = l.p,
        cx = W / 2,
        cy = H / 2,
        w = q.w.v as number,
        h = q.h.v as number,
        still = (['pos', 'scale', 'rot'] as const).every(k => !q[k].k?.length),
        [x0, y0] = q.pos.v as number[],
        [a, b] = q.scale.v as number[],
        adj = mkLayer('adjust', c, { id: l.id, name: label || 'Adjustment', ...when })
      if (still && !(q.rot.v as number) && ((w * a) / 100 < W * 0.97 || (h * b) / 100 < H * 0.97))
        adj.masks.push(
          mkMask(
            /circle/.test(kind)
              ? ovalPts(x0, y0, (w * a) / 200, (h * b) / 200)
              : rectPts(x0 - (w * a) / 200, y0 - (h * b) / 200, (w * a) / 100, (h * b) / 100),
          ),
        )
      else if (!still) {
        const f = mkEffect('transform')
        f.open = false
        f.p.x = mapProp(q.pos, v => (v as number[])[0] - cx)
        f.p.y = mapProp(q.pos, v => (v as number[])[1] - cy)
        f.p.scale = mapProp(q.scale, v => (v as number[])[0])
        f.p.rot = structuredClone(q.rot)
        adj.effects.push(f)
      }
      adj.p.opacity = q.opacity
      l = adj
    }
    if (e.getAttribute('hidden') === 'true') l.visible = false
    const mode = e.getAttribute('blending')
    if (mode && BLEND[mode]) l.blend = BLEND[mode]
    if (tag !== 'audio' && tag !== 'camera' && tag !== 'nullobj') {
      for (const f of kids(e, 'effect')) {
        const id = (f.getAttribute('id') ?? '').split('.').pop()!.toLowerCase()
        if (/^motionblur/.test(id)) {
          l.motionBlur = true
          continue
        }
        if (/^lift\d*$/.test(id) && l.type === 'adjust') continue
        const get = (n: string) => kids(f, 'property').find(q => q.getAttribute('name') === n)
        if (/^fade$/.test(id)) {
          const a = fin(get('inTime')?.getAttribute('value'), 0.5),
            b = fin(get('outTime')?.getAttribute('value'), 0.5),
            o = l.p.opacity
          if (!o.k)
            l.p.opacity = keyed([
              ...(a > 0
                ? [
                    { t: skip, v: 0 },
                    { t: skip + Math.min(a, len / 2), v: o.v },
                  ]
                : []),
              ...(b > 0
                ? [
                    { t: skip + Math.max(len - b, len / 2 + 0.01), v: o.v },
                    { t: skip + len, v: 0 },
                  ]
                : []),
            ])
          continue
        }
        if (id === 'textprogress' && l.text) {
          const p = get('end') ?? get('start'),
            ks = p
              ? kids(p, 'kf')
                  .map(k => fin(k.getAttribute('t')))
                  .sort((a, b) => a - b)
              : []
          if (ks.length > 1) {
            l.text.animIn = 'Typewriter'
            l.text.animInDur = clampN((ks.at(-1)! - ks[0]) * len, 0.1, 20)
            continue
          }
        }
        const hit = FXMAP.find(([r]) => r.test(id))
        if (!hit) {
          miss(missed, NAMES[id.replace(/\d+$/, '')] ?? 'effects without a match')
          continue
        }
        const made = hit[1](
          (n, d) => read(get(n), v => fin(v, d), d),
          n => color(get(n)?.getAttribute('value') ?? kids(get(n) ?? f, 'kf')[0]?.getAttribute('v')).slice(0, 3),
          H,
        )
        if (!made) continue
        const fx = mkEffect(made.type)
        fx.open = false
        fx.on = f.getAttribute('enabled') !== 'false' && f.getAttribute('hidden') !== 'true'
        for (const [k, v] of Object.entries(made.p ?? {})) if (fx.p[k]) fx.p[k] = typeof v === 'object' && !Array.isArray(v) ? v : pr(v)
        l.effects.push(fx)
      }
      for (const b of kids(e, 'border'))
        if (b.getAttribute('enabled') !== 'false') {
          const w = read(kid(b, 'size'), v => fin(v), 5),
            co = color(kid(b, 'color')?.getAttribute('value') ?? '#FFFFFFFF')
          if (l.type === 'shape' || l.type === 'text') {
            l.p.strokeW = w
            l.p.stroke = pr(co.slice(0, 3))
          } else {
            const f = mkEffect('stroke', { color: co.slice(0, 3) })
            f.p.w = mapProp(w, v => (v as number) / kx)
            l.effects.push(f)
          }
        }
      const sh = kid(e, 'shadow')
      if (sh && sh.getAttribute('enabled') !== 'false' && sh.children.length) {
        const [ox, oy] = nums(kid(sh, 'offset')?.getAttribute('value') ?? '0,0'),
          co = color(kid(sh, 'color')?.getAttribute('value') ?? '#FF000000')
        l.effects.push(
          mkEffect('shadow', {
            color: co.slice(0, 3),
            op: co[3] * 100,
            soft: fin(kid(sh, 'size')?.getAttribute('value'), 20) / kx,
            dist: Math.hypot(ox, oy ?? 0) / kx,
            angle: (Math.atan2(oy ?? 0, ox) * 180) / Math.PI,
          }),
        )
      }
    }
    by.set(e.getAttribute('id') ?? '', { l, kx, ky, e })
    layers.push({ l, e })
    onTop(c, l)
  }
  // children count from their parent's middle, in the parent's own size
  for (const { l, e } of layers) {
    const p = by.get(e.getAttribute('parent') ?? '')
    if (!p || p.l === l || p.l.type === 'audio') continue
    if (l.type === 'camera') {
      l.parent = p.l.id
      continue
    }
    if (!l.p.pos || p.l.type === 'camera') continue
    const [w, h] = sizeOf(p.l, c, assets, comps)
    l.parent = p.l.id
    l.p.pos = mapProp(l.p.pos, v => {
      const [a, b, z] = v as number[]
      return [w / 2 + a / p.kx, h / 2 + b / p.ky, z]
    })
    l.p.scale = mapProp(l.p.scale, v => {
      const [a, b, z] = v as number[]
      return [a / p.kx, b / p.ky, z]
    })
  }
  // clipped layers only show where the layer they sit on does; a mask cuts everything under it
  layers.forEach(({ l, e }, i) => {
    if (e.getAttribute('clippingMask') === 'true') {
      let j = i - 1
      while (j >= 0 && layers[j].e.getAttribute('clippingMask') === 'true') j--
      if (j >= 0 && layers[j].l.type !== 'audio') l.matte = { layer: layers[j].l.id, mode: 'alpha' }
    }
    if (e.getAttribute('blending') === 'mask') {
      l.visible = false
      for (let j = 0; j < i; j++)
        if (!layers[j].l.matte && !['audio', 'null', 'camera'].includes(layers[j].l.type))
          layers[j].l.matte = { layer: l.id, mode: 'alpha' }
    }
  })
  const threeD = layers.some(x => x.l.threeD)
  if (deep || threeD) {
    const up = (l: Layer): boolean => l.threeD || (!!l.parent && up(c.layers.find(x => x.id === l.parent)!))
    for (const { l } of layers) if (!['audio', 'camera', 'adjust'].includes(l.type) && (deep || up(l))) l.threeD = true
    if (!deep)
      onTop(
        c,
        mkLayer('camera', c, { name: 'Camera' }, undefined, {
          pos: pr([W / 2, H / 2, -H * 1.5397]),
          poi: pr([W / 2, H / 2, 0]),
          zoom: pr(H * 1.5397),
        }),
      )
  }
  for (const b of kids(s, 'bookmark')) {
    const t = fin(b.getAttribute('t')) / 1000
    if (t <= c.dur) c.markers.push({ t, kind: 'user' })
  }
  return c
}
const NAMES: Record<string, string> = { textspacing: 'text spacing' }
const sizeOf = (l: Layer, c: Comp, assets: Map<string, Asset>, comps: Comp[]): [number, number] => {
  if (l.asset) {
    const a = [...assets.values()].find(a => a.id === l.asset)
    if (a) return [a.w, a.h]
  }
  if (l.comp) {
    const g = comps.find(x => x.id === l.comp)
    if (g) return [g.w, g.h]
  }
  return [c.w, c.h]
}
