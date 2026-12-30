import { mkComp, mkLayer, mkMask, pr } from '../core/factory'
import type { Asset, BlendMode, Comp, Ease, Layer, Prop, Val } from '../core/types'
import { mkKey, uid } from '../core/anim'
import { buildFx, TRANSITIONS } from '../core/presets'
import { base, clampN, fin, fontFor, mapProp, miss, onTop, rectPts, wrap, type Plan, type Ref } from './common'

/**
 * Reads a phone or computer editor's draft: tracks of segments that point at materials. Times are in millionths of a second.
 * A clip at scale 1 fits inside the frame; positions count in half frames from the middle, with up being positive.
 */
type J = Record<string, any>
const S = 1e6,
  arr = (v: unknown): J[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
const hex = (s: unknown, d: number[]) => {
  const m = /^#?([0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(s ?? ''))
  if (!m) return d
  const v = parseInt(m[2], 16)
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}
const BLEND: [RegExp, BlendMode][] = [
  [/screen/i, 'screen'],
  [/multipl/i, 'multiply'],
  [/overlay/i, 'overlay'],
  [/soft/i, 'softLight'],
  [/hard/i, 'hardLight'],
  [/light|brighten/i, 'lighten'],
  [/dark/i, 'darken'],
  [/dodge/i, 'colorDodge'],
  [/burn/i, 'colorBurn'],
  [/add/i, 'add'],
]
const MOVES: [RegExp, string][] = [
  [/spin|rotat/i, 't-spin'],
  [/flash|white|light/i, 't-flash'],
  [/glitch/i, 't-glitch'],
  [/blur/i, 't-blur'],
  [/shake/i, 't-shake'],
  [/rgb|color/i, 't-rgb'],
  [/twirl|swirl/i, 't-twirl'],
  [/zoom|pull in|push in/i, 't-zoom'],
  [/right/i, 't-right'],
  [/left|slide|swipe/i, 't-left'],
  [/down/i, 't-down'],
  [/up/i, 't-up'],
  [/lens|warp/i, 't-lens'],
  [/burn/i, 't-burn'],
  [/./, 't-fade'],
]
/** Text sizes there are a share of the frame: 15 is about 5.5% of its height. */
const TEXT = 4 / 1080
const kindOf = (m: J): Asset['kind'] =>
  m.type === 'photo' || /\.(png|jpe?g|webp|gif|bmp|avif|heic)$/i.test(m.path ?? '') ? 'image' : 'video'

export const isDraft = (j: unknown): j is J =>
  !!j && typeof j === 'object' && Array.isArray((j as J).tracks) && typeof (j as J).materials === 'object'

export function readDraft(j: J, fallback: string): Plan {
  const refs = new Map<string, Ref>()
  const gather = (d: J, depth: number) => {
    for (const m of arr(d.materials?.videos))
      if (m.path)
        refs.set(m.id, {
          key: m.id,
          name: base(m.material_name && /\.\w{2,4}$/.test(m.material_name) && !/\.\w{2,4}$/.test(m.path) ? m.material_name : m.path),
          kind: kindOf(m),
          w: fin(m.width),
          h: fin(m.height),
          dur: fin(m.duration) / S,
          fps: 30,
        })
    for (const m of arr(d.materials?.audios))
      if (m.path) refs.set(m.id, { key: m.id, name: base(m.path), kind: 'audio', w: 0, h: 0, dur: fin(m.duration) / S, fps: 0 })
    if (depth < 8) for (const m of arr(d.materials?.drafts)) if (isDraft(m.draft)) gather(m.draft, depth + 1)
  }
  gather(j, 0)
  return {
    name: String(j.name || j.draft_name || '').trim() || fallback,
    refs: [...refs.values()],
    build: async assets => {
      const comps: Comp[] = [],
        missed = new Map<string, number>()
      await timeline(j, 'Main', assets, missed, comps, 0)
      return { comps, missed }
    },
  }
}

async function timeline(
  j: J,
  name: string,
  assets: Map<string, Asset>,
  missed: Map<string, number>,
  comps: Comp[],
  depth: number,
  like?: Comp,
): Promise<Comp> {
  const M = j.materials as J,
    mat = (k: string) => new Map(arr(M[k]).map(m => [m.id as string, m])),
    V = mat('videos'),
    A = mat('audios'),
    T = mat('texts'),
    SP = mat('speeds'),
    TR = mat('transitions'),
    FA = mat('audio_fades'),
    AN = mat('material_animations'),
    DR = mat('drafts'),
    CV = mat('canvases'),
    FXS = mat('video_effects'),
    ST = mat('stickers')
  const cc = j.canvas_config ?? {},
    W = clampN(Math.round(fin(cc.width) || like?.w || 1080), 2, 8192),
    H = clampN(Math.round(fin(cc.height) || like?.h || 1920), 2, 8192),
    tracks = arr(j.tracks),
    segs = tracks.flatMap(t => arr(t.segments))
  const end = Math.max(...segs.map(s => (fin(s.target_timerange?.start) + fin(s.target_timerange?.duration)) / S), 0),
    dur = Math.max(end || fin(j.duration) / S, 0.1),
    c = mkComp({ name, w: W, h: H, fps: clampN(fin(j.fps) || 30, 1, 120), dur })
  comps.push(c)
  for (const tk of tracks) {
    let prev: { l: Layer; tr?: J; end: number } | null = null
    for (const s of arr(tk.segments)) {
      const t0 = fin(s.target_timerange?.start) / S,
        len = fin(s.target_timerange?.duration) / S
      if (len <= 0) continue
      const extra = (Array.isArray(s.extra_material_refs) ? s.extra_material_refs : []) as string[],
        from = <X>(m: Map<string, X>) => {
          for (const id of extra) if (m.has(id)) return m.get(id)
          return undefined
        }
      const v = V.get(s.material_id),
        a = assets.get(s.material_id),
        txt = T.get(s.material_id),
        nest = from(DR),
        sp = from(SP),
        src0 = fin(s.source_timerange?.start) / S,
        srcLen = fin(s.source_timerange?.duration) / S,
        rate = clampN(fin(sp?.speed ?? s.speed, 1) || (srcLen ? srcLen / len : 1), 0.02, 100)
      const when = { in: t0, out: t0 + len, start: t0 }
      let l: Layer,
        fit = 1,
        shift = 0
      if (tk.type === 'filter' || FXS.has(s.material_id)) {
        miss(missed, tk.type === 'filter' ? 'filters' : 'effects')
        continue
      }
      if (ST.has(s.material_id) || (tk.type === 'sticker' && !txt)) {
        miss(missed, 'stickers')
        continue
      }
      if (nest && isDraft(nest.draft)) {
        if (depth > 8) continue
        const g = await timeline(nest.draft, String(nest.name || nest.draft.name || 'Compound clip'), assets, missed, comps, depth + 1, c)
        shift = src0 / rate
        l = mkLayer('comp', c, { name: g.name, comp: g.id, ...when, start: t0 - shift }, [g.w, g.h])
        l.p.speed = pr(rate * 100)
        fit = Math.min(W / g.w, H / g.h)
      } else if (a && a.kind !== 'audio' && !A.has(s.material_id)) {
        l = mkLayer(
          a.kind === 'image' ? 'image' : 'video',
          c,
          { name: a.name.replace(/\.[^.]+$/, ''), asset: a.id, audio: a.hasAudio, ...when },
          [a.w, a.h],
        )
        fit = Math.min(W / a.w, H / a.h)
        if (a.kind === 'video') shift = pace(l, s, sp, a, rate, src0, srcLen, len)
        // cropped clips fill the frame with the part that's kept
        const q = v?.crop,
          x0 = Math.min(fin(q?.upper_left_x), fin(q?.lower_left_x)),
          x1 = Math.max(fin(q?.upper_right_x, 1), fin(q?.lower_right_x, 1)),
          y0 = Math.min(fin(q?.upper_left_y), fin(q?.upper_right_y)),
          y1 = Math.max(fin(q?.lower_left_y, 1), fin(q?.lower_right_y, 1))
        if (q && x1 > x0 && y1 > y0 && (x0 > 0.001 || y0 > 0.001 || x1 < 0.999 || y1 < 0.999)) {
          const w = (x1 - x0) * a.w,
            h = (y1 - y0) * a.h
          l.masks.push(mkMask(rectPts(x0 * a.w, y0 * a.h, w, h)))
          l.p.anchor = pr([((x0 + x1) / 2) * a.w, ((y0 + y1) / 2) * a.h, 0])
          fit = Math.min(W / w, H / h)
        }
      } else if (a) {
        l = mkLayer('audio', c, { name: String(A.get(s.material_id)?.name || a.name).replace(/\.[^.]+$/, ''), asset: a.id, ...when })
        shift = pace(l, s, sp, a, rate, src0, srcLen, len)
        for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
      } else if (txt) l = await words(txt, c, when, s, missed)
      else {
        miss(missed, tk.type === 'effect' ? 'effects' : tk.type === 'adjust' ? 'adjustments' : 'items with no file')
        continue
      }
      if (s.visible === false) l.visible = false
      if (l.p.volume) {
        l.p.volume = pr(clampN(fin(s.volume, 1) * 100, 0, 400))
        const f = from(FA)
        if (f) {
          l.p.fadeIn = pr(fin(f.fade_in_duration) / S)
          l.p.fadeOut = pr(fin(f.fade_out_duration) / S)
        }
      }
      if (l.type !== 'audio') {
        const k = s.clip ?? {},
          sx = fin(k.scale?.x, 1),
          sy = fin(k.scale?.y, 1),
          fx = k.flip?.horizontal ? -1 : 1,
          fy = k.flip?.vertical ? -1 : 1,
          X = (n: number) => (W / 2) * (1 + n),
          Y = (n: number) => (H / 2) * (1 - n)
        l.p.pos = pr([X(fin(k.transform?.x)), Y(fin(k.transform?.y)), 0])
        l.p.scale = pr([sx * fit * 100 * fx, sy * fit * 100 * fy, 100])
        l.p.rot = pr(fin(k.rotation))
        l.p.opacity = pr(clampN(fin(k.alpha, 1), 0, 1) * 100)
        const key = (n: RegExp) => {
          const g = arr(s.common_keyframes).find(g => n.test(g.property_type ?? ''))
          return g ? moving(arr(g.keyframe_list), shift) : null
        }
        const px = key(/PositionX$/i),
          py = key(/PositionY$/i),
          kx = key(/ScaleX$|UNIFORM_SCALE$|UniformScale$/i),
          ky = key(/ScaleY$/i),
          r = key(/Rotation$/i),
          o = key(/Alpha$/i),
          vol = key(/Volume$/i)
        if (px || py) l.p.pos = pair(px, py, l.p.pos.v as number[], X, Y)
        if (kx || ky)
          l.p.scale = pair(
            kx,
            ky ?? kx,
            l.p.scale.v as number[],
            n => n * fit * 100 * fx,
            n => n * fit * 100 * fy,
          )
        if (r) l.p.rot = r
        if (o) l.p.opacity = mapProp(o, n => clampN(n as number, 0, 1) * 100)
        if (vol && l.p.volume) l.p.volume = mapProp(vol, n => clampN((n as number) * 100, 0, 400))
        const an = from(AN),
          list = arr(an?.animations)
        if (list.length) {
          if (l.text) {
            for (const q of list) {
              const d = clampN(fin(q.duration) / S || 0.5, 0.05, len)
              if (q.type === 'in') {
                l.text.animIn = textMove(q.name)
                l.text.animInDur = d
              } else if (q.type === 'out') {
                l.text.animOut = textMove(q.name)
                l.text.animOutDur = d
              }
            }
          } else miss(missed, 'clip animations')
        }
        const blend = arr(M.effects).find(e => extra.includes(e.id) && /mix|blend/i.test(e.type ?? ''))
        if (blend) {
          const b = BLEND.find(([r]) => r.test(blend.name ?? ''))
          if (b) l.blend = b[1]
          else miss(missed, 'blend modes')
        }
        if (arr(M.effects).some(e => extra.includes(e.id) && /filter/i.test(e.type ?? '') && fin(e.value, 1) > 0)) miss(missed, 'filters')
        if (arr(M.common_mask ?? M.masks).some(e => extra.includes(e.id))) miss(missed, 'masks')
        const cv = from(CV)
        if (tk.type === 'video' && cv?.type === 'canvas_color' && cv.color && !depth && tk === tracks.find(t => t.type === 'video'))
          c.bg = hex(cv.color, c.bg) as [number, number, number]
        else if (cv?.type === 'canvas_blur' && a) {
          const b: Layer = { ...structuredClone(l), id: uid('l'), name: l.name + ' behind', audio: false, masks: [], blend: 'normal' },
            z = Math.max(W / a.w, H / a.h) * 108
          b.p.pos = pr([W / 2, H / 2, 0])
          b.p.anchor = pr([a.w / 2, a.h / 2, 0])
          b.p.scale = pr([z, z, 100])
          b.p.rot = pr(0)
          b.effects = buildFx([{ type: 'gblur', p: { r: 60 } }], b)
          onTop(c, b)
        }
      }
      onTop(c, l)
      if (prev?.tr && Math.abs(prev.end - t0) < 0.1) {
        const nm = String(prev.tr.name ?? ''),
          id = MOVES.find(([r]) => r.test(nm))![1],
          t = TRANSITIONS.find(t => t.id === id)
        if (t) {
          const d = clampN(fin(prev.tr.duration) / S / 2 || t.dur, 0.05, 1.5)
          for (const [x, side] of [
            [prev.l, 'out'],
            [l, 'in'],
          ] as [Layer, 'in' | 'out'][]) {
            const f = buildFx(t[side], x, side, Math.min(d, (x.out - x.in) / 2))
            for (const e of f) {
              e.tr = side
              e.trId = t.id
            }
            x.effects.push(...f)
          }
          miss(missed, 'transitions, swapped for a close one')
        }
      }
      prev = { l, tr: from(TR), end: t0 + len }
    }
  }
  for (const m of arr(j.time_marks?.mark_items)) {
    const t = fin(m.time_range?.start) / S
    if (t <= c.dur) c.markers.push({ t, kind: 'user', ...(m.title ? { label: String(m.title).slice(0, 60) } : {}) })
  }
  return c
}
/** Speed, speed curves and playing backwards. Returns how far the layer's own clock is ahead when it appears. */
function pace(l: Layer, s: J, sp: J | undefined, a: Asset, rate: number, src0: number, srcLen: number, len: number): number {
  const pts = arr(sp?.curve_speed?.speed_points),
    n = srcLen || len * rate
  let shift: number
  if (pts.length > 1 && !s.reverse) {
    // points sit at a share of the footage used; between two the speed changes evenly over time
    let t = 0
    const q = pts.map((p, i) => {
        if (i) t += (n * Math.max(0, fin(p.x) - fin(pts[i - 1].x)) * 2) / Math.max(0.02, fin(p.y, 1) + fin(pts[i - 1].y, 1))
        return { t, v: clampN(fin(p.y, 1), 0.02, 100) * 100 }
      }),
      k = len / (t || len)
    shift = src0 / (q[0].v / 100)
    const ks = q.filter((x, i) => !i || x.t - q[i - 1].t > 1e-4).map(x => mkKey(shift + x.t * k, x.v / k))
    l.p.speed = { v: ks[0].v, k: ks }
    shift = src0 / ((ks[0].v as number) / 100)
    const move = shift - ks[0].t
    for (const x of ks) x.t += move
  } else if (s.reverse) {
    l.p.speed = pr(-rate * 100)
    shift = Math.max(0, (a.dur - src0 - n) / rate)
  } else {
    l.p.speed = pr(rate * 100)
    shift = src0 / rate
  }
  l.start = l.in - shift
  return shift
}
function moving(list: J[], shift: number): Prop | null {
  const k = list
    .map(q => ({ t: fin(q.time_offset) / S, v: fin(q.values?.[0]), r: q.right_control ?? {}, l: q.left_control ?? {} }))
    .sort((a, b) => a.t - b.t)
  if (!k.length) return null
  if (k.length === 1) return { v: k[0].v }
  const keys = k
    .map((a, i) => {
      const b = k[i + 1],
        d = b ? b.t - a.t : 0,
        dv = b ? b.v - a.v : 0
      let e: Ease | undefined
      if (b && d > 0 && (fin(a.r.x) || fin(b.l.x))) {
        const rx = fin(a.r.x) / S,
          lx = fin(b.l.x) / S
        e = [
          clampN(rx / d, 0, 1),
          dv ? clampN(fin(a.r.y) / dv, -3, 4) : 0,
          clampN(1 + lx / d, 0, 1),
          dv ? clampN(1 + fin(b.l.y) / dv, -3, 4) : 1,
        ]
      }
      return mkKey(a.t + shift, a.v, e)
    })
    .filter((x, i, a) => i === a.length - 1 || a[i + 1].t - x.t > 1e-4)
  return { v: keys[0].v, k: keys }
}
/** Two settings with keys of their own become one position (or size) with keys at every moment either had one. */
function pair(a: Prop | null, b: Prop | null, still: number[], fa: (n: number) => number, fb: (n: number) => number): Prop {
  const at = (p: Prop | null, i: number, f: (n: number) => number, t: number) => {
    if (!p) return still[i]
    if (!p.k?.length) return f(p.v as number)
    const k = p.k,
      j = k.findIndex(x => x.t > t + 1e-6)
    if (j < 0) return f(k.at(-1)!.v as number)
    if (!j) return f(k[0].v as number)
    const u = (t - k[j - 1].t) / (k[j].t - k[j - 1].t)
    return f((k[j - 1].v as number) + ((k[j].v as number) - (k[j - 1].v as number)) * u)
  }
  const ts = [...new Set([...(a?.k ?? []), ...(b?.k ?? [])].map(k => Math.round(k.t * 1e4) / 1e4))].sort((x, y) => x - y),
    val = (t: number): Val => [at(a, 0, fa, t), at(b, 1, fb, t), still[2] ?? 0]
  if (ts.length < 2) return { v: val(ts[0] ?? 0) }
  const e = (t: number) => (a?.k ?? b?.k ?? []).find(k => Math.abs(k.t - t) < 2e-4)?.e ?? b?.k?.find(k => Math.abs(k.t - t) < 2e-4)?.e,
    k = ts.map(t => mkKey(t, val(t), e(t)))
  return { v: k[0].v, k }
}
const textMove = (n: unknown) => {
  const s = String(n ?? '').toLowerCase()
  return (
    (
      [
        [/type/, 'Typewriter'],
        [/bounc/, 'Bounce'],
        [/wave/, 'Wave'],
        [/blur|fade|dissolve/, 'Blur'],
        [/zoom out|shrink/, 'Zoom out'],
        [/zoom|pop|spring|scale/, 'Pop'],
        [/slide|left|right/, 'Slide'],
        [/up|rise/, 'Rise'],
        [/down|drop/, 'Drop'],
        [/spin|rotat/, 'Spin'],
        [/flick|glitch/, 'Flicker'],
      ] as [RegExp, string][]
    ).find(([r]) => r.test(s))?.[1] ?? 'Rise'
  )
}
async function words(m: J, c: Comp, when: { in: number; out: number; start: number }, s: J, missed: Map<string, number>): Promise<Layer> {
  let d: J = {}
  try {
    d = JSON.parse(m.content)
  } catch {
    d = { text: String(m.content ?? '').replace(/<[^>]+>/g, '') }
  }
  const st = arr(d.styles)[0] ?? {},
    file = base(String(st.font?.path || m.font_path || '')),
    name = String(m.font_name || m.font_title || (file && !/^\d+$|^[0-9a-f]{20,}/i.test(file) ? file : '') || ''),
    f = fontFor(/^(system|none)?$/i.test(name) ? '' : name),
    px = fin(st.size, fin(m.font_size, 15)) * TEXT * c.h,
    weight = st.bold || m.bold_width > 0 ? 800 : 500,
    italic = !!(st.italic || m.italic_degree)
  if (!f.same) miss(missed, 'fonts, swapped for a close one')
  const css = `${italic ? 'italic ' : ''}${weight} {} "${f.font}"`
  await document.fonts?.load(css.replace('{}', '40px')).catch(() => null)
  const max = (c.w * (fin(m.line_max_width) > 0.05 ? fin(m.line_max_width) : 0.82)) / Math.max(0.05, Math.abs(fin(s.clip?.scale?.x, 1))),
    text = wrap(String(d.text ?? ''), css, px, max),
    solid = st.fill?.content?.solid?.color,
    l = mkLayer('text', c, { name: text.trim().slice(0, 30) || 'Text', ...when })
  Object.assign(l.text!, {
    text,
    font: f.font,
    weight,
    italic,
    align: fin(m.alignment, 1) === 0 ? 'left' : fin(m.alignment, 1) === 2 ? 'right' : 'center',
  })
  l.p.size = pr(px)
  l.p.fill = pr(Array.isArray(solid) ? solid.slice(0, 3).map(n => fin(n, 1)) : hex(m.text_color, [1, 1, 1]))
  l.p.track = pr(fin(m.letter_spacing) * 1000)
  l.p.lead = pr(118 + fin(m.line_spacing) * 100)
  const k = arr(st.strokes)[0],
    kc = k?.content?.solid?.color,
    bw = fin(k?.width ?? (m.border_color ? m.border_width : 0))
  if (bw > 0) {
    l.p.strokeW = pr(clampN(bw * px * 0.9, 0, px * 0.3))
    l.p.stroke = pr(Array.isArray(kc) ? kc.slice(0, 3) : hex(m.border_color, [0, 0, 0]))
  }
  if (fin(m.background_style) > 0 && fin(m.background_alpha, 1) > 0 && m.background_color)
    l.text!.plate = { c: hex(m.background_color, [0, 0, 0]), o: clampN(fin(m.background_alpha, 1) * 100, 0, 100) }
  if (m.has_shadow)
    l.effects = buildFx(
      [
        {
          type: 'shadow',
          p: {
            color: hex(m.shadow_color, [0, 0, 0]),
            op: clampN(fin(m.shadow_alpha, 0.8) * 100, 0, 100),
            dist: fin(m.shadow_distance, 5) * 0.02 * px,
            soft: fin(m.shadow_smoothing, 0.45) * 0.3 * px,
            angle: -fin(m.shadow_angle, -45),
          },
        },
      ],
      l,
    )
  if (m.type === 'subtitle') l.cap = true
  return l
}
