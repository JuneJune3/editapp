import { open, opt, ps } from './store'
import { paintOver, toScreen } from './engine'
import { cropPts, ov, penOpen, rotKnob, toolNow, workPath } from './tools'
import { xf } from './bend'
import { chosen, find } from './doc'
import { layerBox } from './ops'
import { caret, layout, mat } from './text'
import { typing } from './typing'
import { bezier, boxQuad, mapM } from './transform'
import { brushOf } from './store'
import { cssOf } from './paint'
import { frozen } from './liquify'
import { tipOf } from './paintops'
import type { SubPath } from './types'
import { isPhone } from '../ui/platform'

type X = CanvasRenderingContext2D
const AC = '#ff6b45'
const S = (x: number, y: number) => toScreen(x, y)
/** A line that shows on any picture: dark underneath, light on top. */
function duo(x: X, c = '#fff', w = 1, dash: number[] = []) {
  x.setLineDash([])
  x.lineWidth = w + 1.4
  x.strokeStyle = '#0008'
  x.stroke()
  x.setLineDash(dash)
  x.lineWidth = w
  x.strokeStyle = c
  x.stroke()
  x.setLineDash([])
}
const knob = (x: X, p: [number, number], r = 4, fill = '#fff', round = false) => {
  x.beginPath()
  if (round) x.arc(p[0], p[1], r, 0, 7)
  else x.rect(p[0] - r, p[1] - r, r * 2, r * 2)
  x.fillStyle = fill
  x.fill()
  x.lineWidth = 1.2
  x.strokeStyle = fill === '#fff' ? '#1a1c20' : '#fff'
  x.stroke()
}
const quadPath = (x: X, q: number[]) => {
  x.beginPath()
  for (let i = 0; i < q.length; i += 2) {
    const p = S(q[i], q[i + 1])
    i ? x.lineTo(...p) : x.moveTo(...p)
  }
  x.closePath()
}
function subsPath(x: X, subs: SubPath[]) {
  x.beginPath()
  for (const s of subs) {
    const p = s.pts
    if (!p.length) continue
    x.moveTo(...S(p[0].x, p[0].y))
    for (let i = 1; i < p.length + (s.closed ? 1 : 0); i++) {
      const a = p[i - 1],
        b = p[i % p.length]
      x.bezierCurveTo(...S(a.ox, a.oy), ...S(b.ix, b.iy), ...S(b.x, b.y))
    }
  }
}
let tipShape: { id: string; c: OffscreenCanvas } | null = null
/** The outline of a picture brush for the pointer. */
function outlineOf(id: string) {
  if (tipShape?.id === id) return tipShape.c
  const t = tipOf(id)
  if (!t) return null
  const n = 128,
    k = n / Math.max(t.w, t.h),
    c = new OffscreenCanvas(n, n),
    x = c.getContext('2d')!,
    d = x.createImageData(n, n),
    g = (i: number, j: number) => {
      const u = Math.floor((i - (n - t.w * k) / 2) / k),
        v = Math.floor((j - (n - t.h * k) / 2) / k)
      return u >= 0 && v >= 0 && u < t.w && v < t.h ? t.a[v * t.w + u] > 100 : false
    }
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++)
      if (g(i, j) && (!g(i - 1, j) || !g(i + 1, j) || !g(i, j - 1) || !g(i, j + 1))) {
        const o = (j * n + i) * 4
        d.data[o] = d.data[o + 1] = d.data[o + 2] = 255
        d.data[o + 3] = 230
      }
  x.putImageData(d, 0, 0)
  tipShape = { id, c }
  return c
}
function drawOver(x: X, w: number, h: number) {
  const s = ps(),
    o = open()
  if (!o?.view) return
  const d = o.doc,
    v = o.view,
    z = v.z,
    t = toolNow()
  x.lineJoin = 'round'
  // ---- guides and grid ----
  if (s.show.grid) {
    const st = gridStep(z),
      n = 4
    x.lineWidth = 1
    for (let i = 0; i * st <= d.w; i++) {
      x.strokeStyle = i % n ? '#7f8a9a30' : '#7f8a9a66'
      x.beginPath()
      x.moveTo(...S(i * st, 0))
      x.lineTo(...S(i * st, d.h))
      x.stroke()
    }
    for (let i = 0; i * st <= d.h; i++) {
      x.strokeStyle = i % n ? '#7f8a9a30' : '#7f8a9a66'
      x.beginPath()
      x.moveTo(...S(0, i * st))
      x.lineTo(...S(d.w, i * st))
      x.stroke()
    }
  }
  if (s.show.guides) {
    x.lineWidth = 1
    x.strokeStyle = '#25d0ff'
    const e = 1e5
    for (const g of d.guides.v) {
      x.beginPath()
      x.moveTo(...S(g, -e / z))
      x.lineTo(...S(g, e / z))
      x.stroke()
    }
    for (const g of d.guides.h) {
      x.beginPath()
      x.moveTo(...S(-e / z, g))
      x.lineTo(...S(e / z, g))
      x.stroke()
    }
  }
  if (ov.snap.v.length || ov.snap.h.length) {
    x.strokeStyle = '#ff3df0'
    x.lineWidth = 1
    for (const g of ov.snap.v) {
      x.beginPath()
      x.moveTo(...S(g, -20 / z))
      x.lineTo(...S(g, d.h + 20 / z))
      x.stroke()
    }
    for (const g of ov.snap.h) {
      x.beginPath()
      x.moveTo(...S(-20 / z, g))
      x.lineTo(...S(d.w + 20 / z, g))
      x.stroke()
    }
  }
  const sy = opt('sym', 'k', '')
  if (sy && ['brush', 'pencil', 'eraser'].includes(t)) {
    const cx = opt('sym', 'x', d.w / 2),
      cy = opt('sym', 'y', d.h / 2),
      n = opt('sym', 'n', 6),
      L = Math.max(d.w, d.h) * 1.5
    x.beginPath()
    const ln = (a: number) => {
      x.moveTo(...S(cx, cy))
      x.lineTo(...S(cx + Math.cos(a) * L, cy + Math.sin(a) * L))
    }
    if (sy !== 'h')
      if (sy !== 'radial' && sy !== 'mandala') {
        ln(Math.PI / 2)
        ln(-Math.PI / 2)
      }
    if (sy === 'h' || sy === 'both') {
      ln(0)
      ln(Math.PI)
    }
    if (sy === 'radial' || sy === 'mandala') for (let i = 0; i < n; i++) ln(-Math.PI / 2 + (i * 2 * Math.PI) / n)
    x.lineWidth = 1
    x.strokeStyle = '#4bb8ff99'
    x.stroke()
  }
  // ---- the box around the picked layer ----
  if (t === 'move' && !s.mode && !s.dlg && (opt('move', 'controls', false) || isPhone)) {
    const bs = chosen(d)
      .map(l => (l.kind === 'fill' || l.kind === 'adjust' ? null : layerBox(l)))
      .filter(Boolean) as any[]
    for (const b of bs.slice(0, 20)) {
      quadPath(x, boxQuad(b))
      duo(x, AC, 1)
      if (opt('move', 'controls', false))
        for (let i = 0; i < 4; i++)
          knob(
            x,
            S(
              ...([
                [b[0], b[1]],
                [b[2], b[1]],
                [b[2], b[3]],
                [b[0], b[3]],
              ][i] as [number, number]),
            ),
            isPhone ? 5 : 3.5,
          )
    }
  }
  // ---- paths ----
  const wp = workPath(d),
    showPath = wp && (['pen', 'freepen', 'addpt', 'delpt', 'convert', 'pathsel', 'direct'].includes(t) || (d.path && !s.dlg))
  if (showPath) {
    subsPath(x, wp.subs)
    duo(x, '#4bb8ff', 1.2)
    if (['pen', 'freepen', 'addpt', 'delpt', 'convert', 'pathsel', 'direct'].includes(t))
      wp.subs.forEach((p, a) =>
        p.pts.forEach((k, b) => {
          const on = s.pathPts.includes(a * 1e4 + b),
            c = S(k.x, k.y)
          if (on || p.pts.length < 2)
            for (const [hx, hy] of [
              [k.ix, k.iy],
              [k.ox, k.oy],
            ])
              if (hx !== k.x || hy !== k.y) {
                const q = S(hx, hy)
                x.beginPath()
                x.moveTo(...c)
                x.lineTo(...q)
                x.lineWidth = 1
                x.strokeStyle = '#4bb8ff'
                x.stroke()
                knob(x, q, isPhone ? 4.5 : 3, '#4bb8ff', true)
              }
          knob(x, c, isPhone ? 5 : 3, on ? '#4bb8ff' : '#fff')
        }),
      )
    const po = penOpen()
    if (po && ov.pen) {
      const l = po.w.subs[po.k].pts[po.w.subs[po.k].pts.length - 1]
      if (l) {
        x.beginPath()
        x.moveTo(...S(l.x, l.y))
        x.bezierCurveTo(...S(l.ox, l.oy), ...S(ov.pen.x, ov.pen.y), ...S(ov.pen.x, ov.pen.y))
        x.lineWidth = 1
        x.strokeStyle = '#4bb8ffaa'
        x.stroke()
      }
    }
  }
  if (ov.shape) {
    subsPath(x, ov.shape)
    duo(x, '#4bb8ff', 1.2)
  }
  // ---- being drawn ----
  if (ov.sel) {
    const [a, b, c, e] = ov.sel.p
    x.beginPath()
    if (ov.sel.k === 'ellipse') {
      const m = S((a + c) / 2, (b + e) / 2)
      x.ellipse(m[0], m[1], ((c - a) / 2) * z, ((e - b) / 2) * z, v.r, 0, 7)
    } else quadPath(x, boxQuad([a, b, c, e]))
    duo(x, '#fff', 1, [4, 4])
  }
  if (ov.lasso?.length) {
    x.beginPath()
    ov.lasso.forEach((p, i) => (i ? x.lineTo(...S(...p)) : x.moveTo(...S(...p))))
    duo(x, '#fff', 1)
    if (ov.lassoOpen) knob(x, S(...ov.lasso[0]), isPhone ? 6 : 3.5)
  }
  if (ov.line) {
    const a = S(ov.line[0], ov.line[1]),
      b = S(ov.line[2], ov.line[3])
    x.beginPath()
    x.moveTo(...a)
    x.lineTo(...b)
    duo(x, '#fff', 1.4)
    knob(x, a, 4, cssOf(s.fg), true)
    knob(x, b, 4, cssOf(s.bg), true)
  }
  if (s.ruler && t === 'ruler') {
    const a = S(s.ruler[0], s.ruler[1]),
      b = S(s.ruler[2], s.ruler[3])
    x.beginPath()
    x.moveTo(...a)
    x.lineTo(...b)
    duo(x, '#fff', 1.2)
    for (const p of [a, b]) {
      x.beginPath()
      x.moveTo(p[0] - 6, p[1])
      x.lineTo(p[0] + 6, p[1])
      x.moveTo(p[0], p[1] - 6)
      x.lineTo(p[0], p[1] + 6)
      duo(x)
    }
  }
  if (t === 'sampler' || s.panels.info)
    s.samples.forEach((p, i) => {
      const c = S(p[0] + 0.5, p[1] + 0.5)
      x.beginPath()
      x.arc(c[0], c[1], 6, 0, 7)
      x.moveTo(c[0] - 10, c[1])
      x.lineTo(c[0] + 10, c[1])
      x.moveTo(c[0], c[1] - 10)
      x.lineTo(c[0], c[1] + 10)
      duo(x)
      label(x, c[0] + 12, c[1] + 16, '#' + (i + 1))
    })
  // ---- crop ----
  if (ov.crop) {
    const { r, a } = ov.crop,
      m = S((r[0] + r[2]) / 2, (r[1] + r[3]) / 2)
    x.save()
    x.fillStyle = '#0009'
    x.beginPath()
    x.rect(0, 0, w, h)
    const box = boxQuad(r)
    x.translate(0, 0)
    const turn = (px: number, py: number): [number, number] => {
      const q = S(px, py),
        c = Math.cos(a),
        n = Math.sin(a),
        dx = q[0] - m[0],
        dy = q[1] - m[1]
      return [m[0] + dx * c - dy * n, m[1] + dx * n + dy * c]
    }
    for (let i = 0; i < 4; i++) {
      const p = turn(box[i * 2], box[i * 2 + 1])
      i ? x.lineTo(...p) : x.moveTo(...p)
    }
    x.closePath()
    x.fill('evenodd')
    x.restore()
    const L = (x0: number, y0: number, x1: number, y1: number) => {
        x.moveTo(...turn(x0, y0))
        x.lineTo(...turn(x1, y1))
      },
      W = r[2] - r[0],
      H = r[3] - r[1]
    const gd = opt('crop', 'over', 'thirds')
    if (gd !== 'none') {
      x.beginPath()
      const f = gd === 'golden' ? [0.382, 0.618] : gd === 'grid' ? [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] : [1 / 3, 2 / 3]
      if (gd === 'diagonal') {
        L(r[0], r[1], r[2], r[3])
        L(r[2], r[1], r[0], r[3])
      } else
        for (const k of f) {
          L(r[0] + W * k, r[1], r[0] + W * k, r[3])
          L(r[0], r[1] + H * k, r[2], r[1] + H * k)
        }
      x.lineWidth = 1
      x.strokeStyle = '#fff6'
      x.stroke()
    }
    x.beginPath()
    L(r[0], r[1], r[2], r[1])
    L(r[2], r[1], r[2], r[3])
    L(r[2], r[3], r[0], r[3])
    L(r[0], r[3], r[0], r[1])
    duo(x, '#fff', 1.4)
    x.lineCap = 'square'
    x.lineWidth = 3.5
    x.strokeStyle = '#fff'
    const k = Math.min(18, (W * z) / 4),
      q = Math.min(18, (H * z) / 4)
    x.beginPath()
    cropPts(r).forEach((p, i) => {
      const c = turn(p[0], p[1]),
        rx = (dx: number, dy: number): [number, number] => {
          const e = a + v.r,
            C = Math.cos(e),
            N = Math.sin(e)
          return [c[0] + dx * C - dy * N, c[1] + dx * N + dy * C]
        },
        hx = i === 0 || i === 6 || i === 7 ? 1 : i === 1 || i === 5 ? 0 : -1,
        hy = i < 3 ? 1 : i === 3 || i === 7 ? 0 : -1
      if (hx && hy) {
        x.moveTo(...rx(hx * k, 0))
        x.lineTo(...rx(0, 0))
        x.lineTo(...rx(0, hy * q))
      } else if (hx) {
        x.moveTo(...rx(0, -q / 2))
        x.lineTo(...rx(0, q / 2))
      } else {
        x.moveTo(...rx(-k / 2, 0))
        x.lineTo(...rx(k / 2, 0))
      }
    })
    x.stroke()
  }
  if (ov.quad) {
    x.save()
    x.beginPath()
    x.rect(0, 0, w, h)
    const q = ov.quad
    for (let i = 0; i < 4; i++) {
      const p = S(q[i * 2], q[i * 2 + 1])
      i ? x.lineTo(...p) : x.moveTo(...p)
    }
    x.closePath()
    x.fillStyle = '#0008'
    x.fill('evenodd')
    x.restore()
    quadPath(x, q)
    duo(x, '#fff', 1.3)
    for (let i = 0; i < 4; i++) knob(x, S(q[i * 2], q[i * 2 + 1]), isPhone ? 7 : 5, '#fff', true)
  }
  // ---- free transform ----
  if (xf.v) {
    const q = xf.v.quad,
      n = xf.v.net,
      r = isPhone ? 6 : 4
    if (n) {
      x.beginPath()
      for (let k = 0; k < 4; k++) {
        for (let i = 0; i <= 20; i++) {
          const p = S(...bezier(n, i / 20, k / 3))
          i ? x.lineTo(...p) : x.moveTo(...p)
        }
        for (let i = 0; i <= 20; i++) {
          const p = S(...bezier(n, k / 3, i / 20))
          i ? x.lineTo(...p) : x.moveTo(...p)
        }
      }
      duo(x, '#fff', 1)
      if (xf.v.style === 'custom') {
        x.beginPath()
        for (const [a, b] of [
          [0, 1],
          [0, 4],
          [3, 2],
          [3, 7],
          [12, 13],
          [12, 8],
          [15, 14],
          [15, 11],
        ]) {
          x.moveTo(...S(n[a * 2], n[a * 2 + 1]))
          x.lineTo(...S(n[b * 2], n[b * 2 + 1]))
        }
        x.lineWidth = 1
        x.strokeStyle = AC
        x.stroke()
        for (let i = 0; i < 16; i++)
          knob(
            x,
            S(n[i * 2], n[i * 2 + 1]),
            [0, 3, 12, 15].includes(i) ? r : r - 1,
            [0, 3, 12, 15].includes(i) ? '#fff' : AC,
            ![0, 3, 12, 15].includes(i),
          )
      }
    } else {
      quadPath(x, q)
      duo(x, '#fff', 1.2)
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        knob(x, S(q[i * 2], q[i * 2 + 1]), r)
        knob(x, S((q[i * 2] + q[j * 2]) / 2, (q[i * 2 + 1] + q[j * 2 + 1]) / 2), r - 0.5)
      }
      const c = S(...xf.v.piv)
      x.beginPath()
      x.arc(c[0], c[1], 5, 0, 7)
      x.moveTo(c[0] - 8, c[1])
      x.lineTo(c[0] + 8, c[1])
      x.moveTo(c[0], c[1] - 8)
      x.lineTo(c[0], c[1] + 8)
      duo(x, '#fff', 1)
      if (isPhone) {
        const k = rotKnob(q)
        x.beginPath()
        x.arc(k[0], k[1], 13, 0, 7)
        x.fillStyle = '#fff'
        x.fill()
        x.beginPath()
        x.arc(k[0], k[1], 5.5, -2.4, 1.9)
        x.lineWidth = 1.8
        x.strokeStyle = '#1a1c20'
        x.stroke()
        x.beginPath()
        x.moveTo(k[0] - 6.5, k[1] + 1)
        x.lineTo(k[0] - 1, k[1] + 5.5)
        x.lineTo(k[0] - 2, k[1] + 9)
        x.fillStyle = '#1a1c20'
        x.fill()
      }
    }
  }
  // ---- typing ----
  const tl = typing.id ? find(d.layers, typing.id)?.text : null
  if (tl) {
    const L = layout(tl),
      M = mat(tl.m),
      P = (a: number, b: number) => S(...mapM(M, a, b))
    if (tl.box) {
      const b = tl.box,
        q = [
          [tl.x, tl.y],
          [tl.x + b.w, tl.y],
          [tl.x + b.w, tl.y + b.h],
          [tl.x, tl.y + b.h],
        ].map(p => P(p[0], p[1]))
      x.beginPath()
      q.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)))
      x.closePath()
      duo(x, '#fff', 1, [4, 3])
      q.forEach(p => knob(x, p, isPhone ? 5 : 3.5))
    } else
      for (const l of L.lines) {
        x.beginPath()
        x.moveTo(...P(l.x, l.y + l.desc * 0.5))
        x.lineTo(...P(l.x + Math.max(l.w, 2), l.y + l.desc * 0.5))
        x.lineWidth = 1
        x.strokeStyle = '#4bb8ffaa'
        x.stroke()
      }
    const [a, b] = [Math.min(typing.a, typing.b), Math.max(typing.a, typing.b)]
    if (a !== b) {
      x.fillStyle = '#4bb8ff66'
      for (const l of L.lines) {
        const s0 = Math.max(a, l.at),
          s1 = Math.min(b, l.end)
        if (s1 < s0 || (s1 === s0 && b <= l.at)) continue
        const c0 = caret(tl, L, s0),
          x1 = s1 >= l.end ? l.x + Math.max(l.w, c0.x - l.x) + (b > l.end ? l.asc * 0.2 : 0) : caret(tl, L, s1).x,
          x0 = c0.line === L.lines.indexOf(l) ? c0.x : l.x
        const q = [P(x0, l.y - l.asc), P(x1, l.y - l.asc), P(x1, l.y + l.desc), P(x0, l.y + l.desc)]
        x.beginPath()
        q.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)))
        x.fill()
      }
    } else if (!typing.blink) {
      const c = caret(tl, L, typing.b),
        p = P(c.x, c.y - c.a),
        q = P(c.x, c.y + c.d)
      x.beginPath()
      x.moveTo(...p)
      x.lineTo(...q)
      duo(x, '#fff', 1.6)
    }
  }
  // ---- reshaping: the frozen part in red ----
  const fz = s.mode === 'liquify' ? frozen() : null
  if (fz) {
    const c = new OffscreenCanvas(fz.w, fz.h),
      k = c.getContext('2d')!,
      im = k.createImageData(fz.w, fz.h)
    for (let i = 0; i < fz.z.length; i++) {
      im.data[i * 4] = 255
      im.data[i * 4 + 1] = 40
      im.data[i * 4 + 2] = 40
      im.data[i * 4 + 3] = fz.z[i] * 120
    }
    k.putImageData(im, 0, 0)
    const p = S(fz.r[0], fz.r[1])
    x.save()
    x.translate(...p)
    x.rotate(v.r)
    x.drawImage(c, 0, 0, fz.w * fz.g * z, fz.h * fz.g * z)
    x.restore()
  }
  // ---- the source of a clone ----
  if ((t === 'clone' || t === 'heal') && s.clone.set && s.clone.doc === d.id) {
    const b = ov.brush,
      st = (s.clone as any).started,
      p = st && b ? S(b.x + s.clone.dx, b.y + s.clone.dy) : S(s.clone.x, s.clone.y)
    x.beginPath()
    x.moveTo(p[0] - 7, p[1])
    x.lineTo(p[0] + 7, p[1])
    x.moveTo(p[0], p[1] - 7)
    x.lineTo(p[0], p[1] + 7)
    duo(x, '#fff', 1.4)
  }
  // ---- the pointer of a brush ----
  const bs =
      s.mode === 'liquify'
        ? { size: opt('liquify', 'size', 120), hard: 100 }
        : s.mode === 'refine'
          ? { size: opt('refine', 'size', 40), hard: 100 }
          : !s.mode
            ? brushOf(t)
            : null,
    hv = ov.hover
  if (bs && hv && (!hv.touch || hv.p > 0) && !s.dlg?.pickAt) {
    const c = S(ov.brush?.x ?? hv.x, ov.brush?.y ?? hv.y),
      r = (bs.size / 2) * z,
      b = bs as any
    if (r < 2) {
      x.beginPath()
      x.moveTo(c[0] - 6, c[1])
      x.lineTo(c[0] - 2, c[1])
      x.moveTo(c[0] + 2, c[1])
      x.lineTo(c[0] + 6, c[1])
      x.moveTo(c[0], c[1] - 6)
      x.lineTo(c[0], c[1] - 2)
      x.moveTo(c[0], c[1] + 2)
      x.lineTo(c[0], c[1] + 6)
      duo(x)
    } else {
      const pic = b.tip && outlineOf(b.tip)
      if (pic) {
        x.save()
        x.translate(...c)
        x.rotate((-(b.angle ?? 0) * Math.PI) / 180 + v.r)
        x.scale(b.flipX ? -1 : 1, ((b.round ?? 100) / 100) * (b.flipY ? -1 : 1))
        x.shadowColor = '#000'
        x.shadowBlur = 1.5
        x.drawImage(pic, -r, -r, r * 2, r * 2)
        x.restore()
      } else {
        const soft = b.hard < 100 && !hv.touch ? 0.5 + b.hard / 200 : 1
        x.beginPath()
        x.ellipse(c[0], c[1], r * soft, Math.max(1, (r * soft * (b.round ?? 100)) / 100), (-(b.angle ?? 0) * Math.PI) / 180 + v.r, 0, 7)
        duo(x)
      }
      if (r > 30 && !hv.touch) {
        x.beginPath()
        x.moveTo(c[0] - 3, c[1])
        x.lineTo(c[0] + 3, c[1])
        x.moveTo(c[0], c[1] - 3)
        x.lineTo(c[0], c[1] + 3)
        duo(x, '#fff', 0.8)
      }
    }
  }
  if (ov.picking) {
    const p = ov.picking,
      y = p.y - (isPhone ? 58 : 0)
    x.beginPath()
    x.arc(p.x, y, 30, 0, 7)
    x.lineWidth = 12
    x.strokeStyle = cssOf(p.c)
    x.stroke()
    x.beginPath()
    x.arc(p.x, y, 37, 0, 7)
    x.moveTo(p.x + 24, y)
    x.arc(p.x, y, 24, 0, 7)
    x.lineWidth = 1.5
    x.strokeStyle = '#fff'
    x.stroke()
  }
  if (ov.tip && hv) label(x, Math.min(w - 90, hv.sx + 16), Math.max(10, hv.sy + (hv.touch ? -62 : 20)), ov.tip)
  if (s.show.rulers) rulers(x, w, h)
}
const gridStep = (z: number) => {
  let s = 1
  while (s * z < 16) s *= s.toString()[0] === '1' ? 2 : s.toString()[0] === '2' ? 2.5 : 2
  return s
}
function label(x: X, a: number, b: number, t: string) {
  x.font = '600 11px "Figtree Variable",sans-serif'
  const w = x.measureText(t).width + 12
  x.fillStyle = '#101114e8'
  x.beginPath()
  x.roundRect(a, b, w, 20, 5)
  x.fill()
  x.fillStyle = '#fff'
  x.textBaseline = 'middle'
  x.fillText(t, a + 6, b + 10.5)
  x.textBaseline = 'alphabetic'
}
export const RULER = 18
function rulers(x: X, w: number, h: number) {
  const v = open()!.view!,
    z = v.z,
    R = RULER
  x.fillStyle = '#212429'
  x.fillRect(0, 0, w, R)
  x.fillRect(0, 0, R, h)
  x.fillStyle = '#8f96a3'
  x.strokeStyle = '#555c68'
  x.lineWidth = 1
  x.font = '9px "Figtree Variable",sans-serif'
  let st = 1
  while (st * z < 50) st *= /^1/.test('' + st) ? 2 : /^2/.test('' + st) ? 2.5 : 2
  const sub = st / 5
  x.save()
  x.beginPath()
  x.rect(R, 0, w, R)
  x.clip()
  x.beginPath()
  for (let k = Math.floor((R - v.x) / z / st) * st; k * z + v.x < w; k += sub) {
    const p = Math.round(k * z + v.x) + 0.5,
      big = Math.abs(k / st - Math.round(k / st)) < 1e-6
    x.moveTo(p, R)
    x.lineTo(p, big ? 0 : R - 4)
    if (big) x.fillText('' + Math.round(k), p + 3, 9)
  }
  x.stroke()
  if (ov.hover) {
    x.beginPath()
    x.moveTo(ov.hover.sx, 0)
    x.lineTo(ov.hover.sx, R)
    x.strokeStyle = AC
    x.stroke()
  }
  x.restore()
  x.save()
  x.strokeStyle = '#555c68'
  x.beginPath()
  x.rect(0, R, R, h)
  x.clip()
  x.beginPath()
  for (let k = Math.floor((R - v.y) / z / st) * st; k * z + v.y < h; k += sub) {
    const p = Math.round(k * z + v.y) + 0.5,
      big = Math.abs(k / st - Math.round(k / st)) < 1e-6
    x.moveTo(R, p)
    x.lineTo(big ? 0 : R - 4, p)
    if (big) [...('' + Math.round(k))].forEach((c, i) => x.fillText(c, 3, p + 9 + i * 9))
  }
  x.stroke()
  if (ov.hover) {
    x.beginPath()
    x.moveTo(0, ov.hover.sy)
    x.lineTo(R, ov.hover.sy)
    x.strokeStyle = AC
    x.stroke()
  }
  x.restore()
  x.fillStyle = '#2b2f36'
  x.fillRect(0, 0, R, R)
}
paintOver.f = drawOver
