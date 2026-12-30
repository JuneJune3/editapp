import type { Brush, Doc, Layer } from './types'
import type { Rect } from './gpu'
import { cut, uni2 } from './gpu'
import { Stroke, type Mode } from './brush'
import { Surface, T } from './surface'
import { active, find, patch, mkLayer, put, nextName } from './doc'
import { act, brushOf, doc, edit, fail, HEAL, open, opt, ps, pset, revert, say, settled, show, type ToolId } from './store'
import { flat, gpu, painting, seen } from './engine'
import { docRect, over as overS, paintable, paintPixels } from './ops'
import { patternPixels } from './patterns'
import { run as algo } from './algo/client'
import { tip as builtTip } from './presets/tips'
import type { Tip } from './types'

/** Tips the person made themselves. */
export const ownTips = new Map<string, Tip>()
export const tipOf = (id: string) => ownTips.get(id) ?? builtTip(id)
const at = (p: Uint8Array | Uint8ClampedArray, i: number) => p[i]
/** What a brush-like tool does to each tile it touches. */
function altFor(t: ToolId, s: Surface): ((tx: number, ty: number) => Uint8Array) | null {
  const near = (tx: number, ty: number, m: number) => s.read(tx * T - m, ty * T - m, T + m * 2, T + m * 2),
    own = (tx: number, ty: number) => s.read(tx * T, ty * T, T, T),
    c = s.ch
  if (t === 'blur' || t === 'sharpen')
    return (tx, ty) => {
      const r = t === 'blur' ? Math.max(2, Math.min(12, Math.round((brushOf('blur')?.size ?? 60) / 14))) : 1,
        W = T + r * 4,
        m = r * 2,
        px = near(tx, ty, m),
        n = W * W,
        f = new Float32Array(n * c)
      if (c === 4)
        for (let i = 0; i < n; i++) {
          const a = px[i * 4 + 3] / 255
          for (let k = 0; k < 3; k++) f[i * 4 + k] = px[i * 4 + k] * a
          f[i * 4 + 3] = px[i * 4 + 3]
        }
      else for (let i = 0; i < n; i++) f[i] = px[i]
      let a = f,
        b = new Float32Array(n * c)
      const L = 2 * r + 1
      for (let pass = 0; pass < 4; pass++) {
        const h = pass % 2 === 0,
          st = (h ? 1 : W) * c,
          ln = (h ? W : 1) * c
        for (let q = 0; q < W; q++)
          for (let k = 0; k < c; k++) {
            let o = q * ln + k,
              sum = a[o] * (r + 1)
            for (let i = 1; i <= r; i++) sum += a[o + i * st]
            for (let i = 0; i < W; i++) {
              b[o + i * st] = sum / L
              sum += a[o + Math.min(W - 1, i + r + 1) * st] - a[o + Math.max(0, i - r) * st]
            }
          }
        const t2 = a
        a = b
        b = t2
      }
      const src = c === 4 ? own(tx, ty) : px,
        o = new Uint8Array(T * T * c)
      for (let y = 0; y < T; y++)
        for (let x = 0; x < T; x++) {
          const i = (y * T + x) * c,
            j = ((y + m) * W + x + m) * c
          if (c === 1) {
            o[i] = t === 'blur' ? a[j] : Math.max(0, Math.min(255, px[j] * 2 - a[j]))
            continue
          }
          const A = a[j + 3] / 255
          for (let k = 0; k < 3; k++) {
            const bl = A > 0.001 ? a[j + k] / A : src[i + k]
            o[i + k] = t === 'blur' ? bl : Math.max(0, Math.min(255, src[i + k] + (src[i + k] - bl) * 1.2))
          }
          o[i + 3] = t === 'blur' ? a[j + 3] : src[i + 3]
        }
      return o
    }
  if (t === 'dodge' || t === 'burn') {
    const rng = opt(t, 'range', 'mid'),
      keep = opt(t, 'protect', true)
    return (tx, ty) => {
      const p = own(tx, ty),
        o = new Uint8Array(p.buffer),
        k0 = 0.5
      for (let i = 0; i < p.length; i += c) {
        const L = c === 1 ? p[i] / 255 : (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255,
          w =
            rng === 'sh'
              ? Math.max(0, 1 - L * 1.6) + 0.12
              : rng === 'hi'
                ? Math.min(1, L * L * 1.3) + 0.04
                : 1 - Math.pow(Math.abs(L * 2 - 1), 2.2) * 0.8,
          q = w * k0
        for (let k = 0; k < Math.min(3, c); k++) {
          const v = p[i + k] / 255
          let n =
            t === 'dodge'
              ? rng === 'sh'
                ? v + (1 - v) * q * 0.55
                : Math.pow(v, 1 / (1 + q * 1.2))
              : rng === 'hi'
                ? v * (1 - q * 0.6)
                : Math.pow(v, 1 + q * 1.2)
          if (!keep) n = t === 'dodge' ? Math.min(1, v / (1 - q * 0.7)) : 1 - Math.min(1, (1 - v) / (1 - q * 0.7))
          o[i + k] = Math.round(Math.max(0, Math.min(1, n)) * 255)
        }
      }
      return o
    }
  }
  if (t === 'sponge') {
    const up = opt('sponge', 'mode', 'desat') === 'sat',
      vib = opt('sponge', 'vib', true)
    return (tx, ty) => {
      const p = own(tx, ty),
        o = new Uint8Array(p.buffer)
      for (let i = 0; i < p.length; i += 4) {
        const L = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2],
          mx = Math.max(p[i], p[i + 1], p[i + 2]),
          sat = mx ? (mx - Math.min(p[i], p[i + 1], p[i + 2])) / mx : 0,
          k = up ? 1 + (vib ? 1.2 * (1 - sat) : 1) : 0
        for (let q = 0; q < 3; q++) o[i + q] = Math.max(0, Math.min(255, L + (p[i + q] - L) * k))
      }
      return o
    }
  }
  return null
}
/** The picture a clone-like brush copies from. */
function source(d: Doc, what: string, l?: Layer): Uint8ClampedArray {
  if (what === 'all') return seen()
  const i = d.layers.findIndex(x => x.id === l?.id),
    ls =
      what === 'below' && i >= 0
        ? d.layers.slice(i)
        : l
          ? [{ ...l, op: 100, fill: 100, blend: 'normal' as const, clip: false, fx: undefined, mask: undefined, vis: true }]
          : []
  return flat({ ...d, layers: ls })
}
export interface Paint {
  stroke: Stroke
  go: (x: number, y: number, p: number, tilt: number) => void
  end: (x?: number, y?: number) => void
  drop: () => void
}
const LABEL: Partial<Record<ToolId, string>> = {
  brush: 'Brush Tool',
  pencil: 'Pencil Tool',
  recolor: 'Color Replacement Tool',
  mixer: 'Mixer Brush Tool',
  clone: 'Clone Stamp Tool',
  patstamp: 'Pattern Stamp Tool',
  histbrush: 'History Brush Tool',
  eraser: 'Eraser Tool',
  bgeraser: 'Background Eraser Tool',
  spot: 'Spot Healing Brush Tool',
  heal: 'Healing Brush Tool',
  blur: 'Blur Tool',
  sharpen: 'Sharpen Tool',
  smudge: 'Smudge Tool',
  dodge: 'Dodge Tool',
  burn: 'Burn Tool',
  sponge: 'Sponge Tool',
}
export const PAINTERS = Object.keys(LABEL) as ToolId[]
let lastEnd: { x: number; y: number; id: string } | null = null
export const lastPoint = () => (lastEnd?.id === doc().id ? lastEnd : null)
/** Start painting with whichever brush tool is on. */
export function paintStart(
  x: number,
  y: number,
  p = 1,
  o: { tool?: ToolId; brush?: Partial<Brush>; from?: { x: number; y: number } | null; seed?: number } = {},
): Paint | null {
  const s = ps(),
    t = o.tool ?? s.tool,
    d = settled(doc()),
    b0 = brushOf(t, s)
  if (!b0) return null
  const brush = { ...b0, ...o.brush }
  const quick = !!d.quick
  const l = act()
  // healing onto an empty layer reads what's visible instead
  const cur = opt(t, 'sample', t === 'heal' || t === 'clone' ? 'layer' : 'layer'),
    heals = t === 'spot' || t === 'heal'
  if (!quick && !paintable(l)) return null
  const mask = !quick && d.on === 'mask' && l!.mask ? l!.mask : null,
    base = quick ? d.quick! : mask ? mask.s : (l!.pix ?? new Surface(4)),
    ox = quick ? 0 : mask ? mask.x : l!.x,
    oy = quick ? 0 : mask ? mask.y : l!.y
  let mode: Mode = { k: 'paint' }
  if (t === 'eraser') mode = { k: 'erase' }
  else if (t === 'mixer') mode = { k: 'mixer', wet: opt(t, 'wet', 50), load: opt(t, 'load', 50), mix: opt(t, 'mix', 50), clean: true }
  else if (t === 'smudge') mode = { k: 'smudge', finger: opt(t, 'finger', false) }
  else if (t === 'bgeraser') mode = { k: 'bgerase', tol: opt(t, 'tol', 35), once: opt(t, 'once', false), near: true }
  else if (t === 'recolor') mode = { k: 'recolor', tol: opt(t, 'tol', 30), how: opt(t, 'how', 'color') as any }
  else if (t === 'patstamp') {
    const q = patternPixels(s.pattern, d)
    if (!q) {
      say('Pick a pattern first.')
      return null
    }
    mode = { k: 'copy', px: q.px, w: q.w, h: q.h, dx: 0, dy: 0, wrap: true }
  } else if (t === 'histbrush') {
    const h = open()!.hist[open()!.src]?.doc,
      hl = h && active({ ...h, act: [l!.id] })
    if (!h || h.w !== d.w || h.h !== d.h || !hl) {
      say('That step doesn’t have this layer. Pick another step in the History panel.', true)
      return null
    }
    mode = {
      k: 'copy',
      px: flat({ ...h, layers: [{ ...hl, op: 100, fill: 100, blend: 'normal', fx: undefined, mask: undefined, vis: true, clip: false }] }),
      w: d.w,
      h: d.h,
      dx: 0,
      dy: 0,
      swap: true,
    }
  } else if (t === 'clone' || t === 'heal') {
    const c = s.clone
    if (!c.set) {
      say(
        matchMedia('(pointer:coarse)').matches
          ? 'Tap “Set source”, then tap the spot to copy from.'
          : 'Hold Alt and click the spot to copy from.',
      )
      return null
    }
    const from = ps().docs.find(q => q.id === c.doc)?.doc ?? d,
      same = from.id === d.id
    if (!opt(t, 'aligned', true) || !(c as any).started) pset({ clone: { ...c, dx: c.x - x, dy: c.y - y, started: true } as any })
    const n = ps().clone,
      k = opt('source', 'scale', 100) / 100,
      a = (opt('source', 'angle', 0) * Math.PI) / 180,
      fx = opt('source', 'flip', false) ? -1 : 1,
      co = Math.cos(a) / k,
      si = Math.sin(a) / k
    mode = {
      k: 'copy',
      px: same ? source(d, cur, l) : flat(from),
      w: from.w,
      h: from.h,
      dx: Math.round(n.dx),
      dy: Math.round(n.dy),
      ...(k !== 1 || a || fx < 0
        ? { m: [co * fx, -si * fx, si, co] as [number, number, number, number], cx: c.x - n.dx, cy: c.y - n.dy }
        : {}),
    }
  } else {
    const f = altFor(t, base)
    if (f) mode = { k: 'alt', f }
  }
  if (quick || mask) {
    if (['bgerase', 'recolor', 'mixer'].includes(mode.k)) mode = { k: 'paint' }
  }
  const sym = opt('sym', 'k', ''),
    fg = t === 'spot' ? ([0, 0, 0] as [number, number, number]) : s.fg,
    spotLive = t === 'spot'
  const st = new Stroke({
    w: d.w,
    h: d.h,
    base: spotLive ? new Surface(4) : base,
    x: spotLive ? 0 : ox,
    y: spotLive ? 0 : oy,
    brush: spotLive ? { ...brush, blend: 'normal', op: 45, flow: 100 } : brush,
    fg,
    bg: s.bg,
    mode,
    sel: d.sel,
    lockA: !mask && !quick && !spotLive && l!.lock?.trans && t !== 'mixer',
    pencil: t === 'pencil' || (t === 'eraser' && opt('eraser', 'mode', 'brush') === 'pencil'),
    tip: tipOf,
    pat: id => patternPixels(id, d),
    seed: o.seed,
    sym: sym ? { k: sym as any, n: opt('sym', 'n', 6), x: opt('sym', 'x', d.w / 2), y: opt('sym', 'y', d.h / 2) } : undefined,
  })
  painting.on = quick
  strokeOn = true
  const float = spotLive ? mkLayer({ name: HEAL, id: HEAL, pix: st.out }) : null
  const live = (r: Rect | null) => {
    if (!r) return
    const id = quick ? 'q' : mask ? l!.id + ':m' : spotLive ? HEAL : l!.id,
      g = gpu(),
      loc: Rect = spotLive ? r : [r[0] - ox, r[1] - oy, r[2] - ox, r[3] - oy]
    g.touched = g.touched?.id === id ? { id, rect: uni2(g.touched.rect, loc)! } : { id, rect: loc }
    const reach = !quick && l!.fx?.on ? null : r
    show(
      quick
        ? { ...d, quick: st.out }
        : float
          ? { ...d, layers: [{ ...float, pix: st.out }, ...d.layers] }
          : patch(d, l!.id, q => (mask ? { ...q, mask: { ...mask, s: st.out } } : { ...q, pix: st.out })),
      quick ? [0, 0, 0, 0] : mask && l!.kind === 'group' ? null : reach,
    )
  }
  const timer = brush.build ? setInterval(() => live(st.hold()), 60) : 0
  if (o.from)
    live(
      st.run([
        { x: o.from.x, y: o.from.y, p },
        { x, y, p },
      ]),
    )
  else live(st.move(x, y, p))
  const over = () => {
    clearInterval(timer)
    painting.on = false
    strokeOn = false
  }
  return {
    stroke: st,
    go: (x, y, p, tl) => live(st.move(x, y, p, tl)),
    drop: () => {
      over()
      revert()
    },
    end: (ex, ey) => {
      live(st.end(ex, ey))
      over()
      lastEnd = { x: ex ?? x, y: ey ?? y, id: d.id }
      const name = LABEL[t] ?? 'Brush'
      if (heals && !quick && !mask) return void healNow(d, l!, st, t, name, mode)
      const f = (d: Doc): Doc =>
        quick ? { ...d, quick: st.out } : patch(d, l!.id, q => (mask ? { ...q, mask: { ...mask, s: st.out } } : { ...q, pix: st.out }))
      edit(name, f, { dirty: quick ? [0, 0, 0, 0] : l!.fx?.on || l!.kind === 'group' ? null : st.box })
    },
  }
}
/** A brush is on the picture right now. Healing that finishes meanwhile waits, because the stroke ends with its own copy of the layer. */
let strokeOn = false
async function healNow(d: Doc, l: Layer, st: Stroke, t: ToolId, name: string, mode: Mode) {
  const b = st.box && cut(st.box, docRect(d))
  if (!b) return revert()
  const big = Math.max(b[2] - b[0], b[3] - b[1]),
    m = Math.max(40, Math.round(big * (t === 'spot' ? 1.4 : 0.35))),
    r = cut([b[0] - m, b[1] - m, b[2] + m, b[3] + m], docRect(d))!,
    w = r[2] - r[0],
    h = r[3] - r[1]
  const all = opt(t, 'sample', 'layer') !== 'layer' || !l.pix?.box,
    kind = opt('spot', 'type', 'aware')
  try {
    const cov = st.coverage(r),
      base = all ? flat({ ...d, layers: d.layers }, r) : l.pix!.read(r[0] - l.x, r[1] - l.y, w, h)
    let out: Uint8ClampedArray
    if (t === 'spot') {
      for (let i = 0; i < cov.length; i++) cov[i] = Math.min(255, (cov[i] * 255) / 115)
      out =
        kind === 'aware' && big > 34
          ? await algo(
              'contentFill',
              base,
              w,
              h,
              cov.map(v => (v > 40 ? 255 : 0)),
              { seed: 1 },
            )
          : await algo('healSpot', base, w, h, cov, 1)
    } else {
      const c = mode as Extract<Mode, { k: 'copy' }>,
        src = new Uint8ClampedArray(w * h * 4)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let X = x + r[0] + c.dx,
            Y = y + r[1] + c.dy
          if (c.m) {
            const a = x + r[0] - c.cx!,
              e = y + r[1] - c.cy!
            X = Math.round(c.cx! + c.dx + a * c.m[0] + e * c.m[2])
            Y = Math.round(c.cy! + c.dy + a * c.m[1] + e * c.m[3])
          }
          if (X < 0 || Y < 0 || X >= c.w || Y >= c.h) {
            const j = (y * w + x) * 4
            src.set(base.subarray(j, j + 4), j)
            cov[y * w + x] = 0
            continue
          }
          const i = (Y * c.w + X) * 4
          src.set(c.px.subarray(i, i + 4), (y * w + x) * 4)
        }
      out = await algo('heal', base, src, cov, w, h, { diffuse: opt('heal', 'diffuse', 5) })
    }
    while (strokeOn) await new Promise(r => setTimeout(r, 30))
    if (doc().id !== d.id) return leave(d.id)
    if (!find(doc().layers, l.id)) return revert()
    // only where the brush went, on the layer as it is by now: another stroke may have finished first
    edit(name, now =>
      patch(now, l.id, q => {
        const px = all ? new Uint8ClampedArray(w * h * 4) : q.pix!.read(r[0] - l.x, r[1] - l.y, w, h)
        for (let i = 0; i < cov.length; i++) {
          const k = cov[i] / 255
          if (k <= 0) continue
          const j = i * 4
          if (all) {
            px[j] = out[j]
            px[j + 1] = out[j + 1]
            px[j + 2] = out[j + 2]
            px[j + 3] = cov[i]
          } else if (t === 'spot') for (let c = 0; c < 4; c++) px[j + c] += (out[j + c] - px[j + c]) * k
          else for (let c = 0; c < 4; c++) px[j + c] = out[j + c]
        }
        return all ? { ...q, pix: overlay(q, px, r, w, h) } : { ...q, pix: q.pix!.write(r[0] - l.x, r[1] - l.y, w, h, px) }
      }),
    )
  } catch (e) {
    revert()
    fail(e)
  }
}
/** Another picture is open by now: just take the brushed spot off this one. */
const leave = (id: string) => pset(s => ({ docs: s.docs.map(o => (o.doc.id === id ? { ...o, doc: settled(o.doc) } : o)) }))
const overlay = (l: Layer, px: Uint8ClampedArray, r: Rect, w: number, h: number) =>
  overS(l.pix ?? new Surface(4), l.x, l.y, Surface.from(px, w, h), r[0], r[1])
/** Paint along a path, as if drawn by hand. */
export function strokePath(pts: [number, number][][], t: ToolId, sim: boolean) {
  for (const line of pts) {
    if (line.length < 2) continue
    let L = 0
    const ds = line.map((p, i) => (i ? (L += Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1])) : 0)),
      p = (i: number) => (sim ? Math.max(0.02, Math.sin((Math.PI * ds[i]) / (L || 1))) : 1),
      b = brushOf(t)!
    const s = paintStart(line[0][0], line[0][1], p(0), {
      tool: t,
      brush: sim
        ? {
            smoothing: 0,
            shape: { ...b.shape, on: true, size: { jit: b.shape.on ? b.shape.size.jit : 0, ctl: 'pressure', fade: 25, min: 0 } },
          }
        : { smoothing: 0 },
    })
    if (!s) return
    for (let i = 1; i < line.length; i++) {
      const n = Math.max(1, Math.ceil((ds[i] - ds[i - 1]) / 12))
      for (let k = 1; k <= n; k++) {
        const q = k / n
        s.stroke.move(
          line[i - 1][0] + (line[i][0] - line[i - 1][0]) * q,
          line[i - 1][1] + (line[i][1] - line[i - 1][1]) * q,
          p(i - 1) + (p(i) - p(i - 1)) * q,
        )
      }
    }
    s.end()
  }
}
export { paintPixels, put, nextName }
