import type { Doc, Layer } from './types'
import type { Rect } from './gpu'
import { cut } from './gpu'
import { gpu } from './engine'
import { chain, ctx, reachOf } from './proc'
import { Surface } from './surface'
import { download, drawMesh, drawQuad, netMesh, quadBox, roundOut, toQuad, upload, warpMesh } from './transform'
import { mat, rasterText } from './text'
import { canvas2d, fillSubs, moveSubs, subsBox, toPath } from './path'
import type { Paint } from './types'

/** Layers that are drawn from something else (text, shapes, smart objects) get their pixels made here. */
export function redo(l: Layer, d: Doc): Layer {
  return l.kind === 'text' ? drawTextLayer(l, d) : l.kind === 'shape' ? drawShapeLayer(l, d) : l.kind === 'smart' ? drawSmart(l, d) : l
}
const near = (d: Doc): Rect => [-d.w, -d.h, d.w * 2, d.h * 2]
function drawTextLayer(l: Layer, d: Doc): Layer {
  const t = l.text!,
    r = rasterText(t, t.warp ? undefined : near(d))
  if (!r) return { ...l, x: 0, y: 0, pix: new Surface(4) }
  if (!t.warp || t.warp.style === 'none') return { ...l, x: r.x, y: r.y, pix: Surface.from(r.px, r.w, r.h) }
  // bend first (at the size it ends up), then move and turn
  const gp = gpu(),
    b = r.L.box,
    box: Rect = [b[0], b[1] + 0, b[2], b[3]],
    n = 48,
    pos = warpMesh(t.warp.style, t.warp.bend, t.warp.h, t.warp.v, box, n),
    uv = new Float32Array((n + 1) * (n + 1) * 2)
  for (let j = 0, i = 0; j <= n; j++)
    for (let k = 0; k <= n; k++) {
      uv[i++] = (box[0] + ((box[2] - box[0]) * k) / n - r.x) / r.w
      uv[i++] = (box[1] + ((box[3] - box[1]) * j) / n - r.y) / r.h
    }
  const m = mat(t.m),
    q: number[] = []
  for (let i = 0; i < pos.length; i += 2) q.push(m[0] * pos[i] + m[1] * pos[i + 1] + m[2], m[3] * pos[i] + m[4] * pos[i + 1] + m[5])
  const out = cut(roundOut(quadBox(q), 2), near(d))
  if (!out) return { ...l, x: 0, y: 0, pix: new Surface(4) }
  return gp.full(() => {
    const s = upload(gp, r.px, r.w, r.h),
      o = drawMesh(gp, s, q, n, n, out, uv),
      px = download(gp, o)
    gp.g.free(s, o)
    return { ...l, x: out[0], y: out[1], pix: Surface.from(px, out[2] - out[0], out[3] - out[1]) }
  })
}
/** Paint for canvas drawing: a solid color, or a mask that gets the gradient or pattern later. */
function drawShapeLayer(l: Layer, d: Doc): Layer {
  const s = l.shape!,
    b = subsBox(s.subs)
  if (!b) return { ...l, x: 0, y: 0, pix: new Surface(4) }
  const inv = s.subs[0]?.op === 'sub',
    g = s.stroke.k === 'none' ? 1 : s.sw * (s.join === 'miter' ? 3 : 1) + 2,
    r = cut(inv ? [0, 0, d.w, d.h] : roundOut([b[0] - g, b[1] - g, b[2] + g, b[3] + g]), near(d))
  if (!r) return { ...l, x: 0, y: 0, pix: new Surface(4) }
  const w = r[2] - r[0],
    h = r[3] - r[1],
    subs = moveSubs(s.subs, -r[0], -r[1]),
    closed = subs.filter(p => p.closed || p.pts.length > 2)
  const area = canvas2d(w, h)
  area.x.fillStyle = '#fff'
  fillSubs(area.x, closed)
  const base = canvas2d(w, h),
    put = (p: Paint, m: OffscreenCanvas) => {
      if (p.k === 'none') return
      const c = canvas2d(w, h)
      if (p.k === 'color') {
        c.x.fillStyle = `rgb(${p.c.map(v => Math.round(v * 255)).join()})`
        c.x.fillRect(0, 0, w, h)
      } else {
        const gp = gpu(),
          src = gp.paintSrc(d, p, inv ? [0, 0, d.w, d.h] : (b as Rect)),
          t = gp.full(() => {
            const t = gp.g.rt(w, h)
            gp.g.pass(
              `${src.code} uniform vec2 org; void main(){ o=S(ivec2(gl_FragCoord.xy)+ivec2(org)); }`,
              { tex: gp.white(), ...src.u, org: [r[0], r[1]] },
              t,
            )
            return t
          })
        c.x.putImageData(new ImageData(gp.readRT(t), w, h), 0, 0)
        gp.g.free(t)
      }
      c.x.globalCompositeOperation = 'destination-in'
      c.x.drawImage(m, 0, 0)
      base.x.drawImage(c.c, 0, 0)
    }
  if (s.fill.k !== 'none') put(s.fill, area.c)
  if (s.stroke.k !== 'none' && s.sw > 0) {
    const e = canvas2d(w, h)
    e.x.strokeStyle = '#fff'
    e.x.lineCap = s.cap
    e.x.lineJoin = s.join
    e.x.lineWidth = s.align === 'center' ? s.sw : s.sw * 2
    if (s.dash?.length) e.x.setLineDash(s.dash.map(v => v * s.sw))
    e.x.stroke(toPath(subs))
    if (s.align !== 'center') {
      e.x.globalCompositeOperation = s.align === 'inside' ? 'destination-in' : 'destination-out'
      e.x.drawImage(area.c, 0, 0)
    }
    put(s.stroke, e.c)
  }
  return { ...l, x: r[0], y: r[1], pix: Surface.from(base.x.getImageData(0, 0, w, h).data, w, h) }
}
/** Place the inside document on its corners (or bent), then run its filters. */
function drawSmart(l: Layer, d: Doc): Layer {
  const s = l.smart!,
    i = d.inner[s.doc]
  if (!i) return l
  const gp = gpu(),
    pts = s.warp ?? s.quad,
    grow = s.fon ? reachOf(s.filters) : 0,
    base = cut(roundOut(quadBox(s.warp ? netMesh(s.warp, 8) : pts), 1), near(d))
  if (!base) return { ...l, pix: new Surface(4) }
  const c0: Rect = [base[0] - grow, base[1] - grow, base[2] + grow, base[3] + grow],
    max = gp.g.maxTex
  if (c0[2] - c0[0] > max) c0[2] = c0[0] + max
  if (c0[3] - c0[1] > max) c0[3] = c0[1] + max
  const fills =
    s.quad[0] <= 0 && s.quad[1] <= 0 && s.quad[4] >= d.w && s.quad[5] >= d.h && Math.abs(s.quad[1] - s.quad[3]) < 0.01 && !s.warp
  return gp.full(() => {
    const px = gp.flat(i),
      src = upload(gp, px, i.w, i.h)
    let o = s.warp ? drawMesh(gp, src, netMesh(s.warp, 32), 32, 32, c0) : drawQuad(gp, src, toQuad(i.w, i.h, s.quad), c0)
    gp.g.free(src)
    const fs = s.fon ? s.filters.filter(f => f.on) : []
    if (fs.length) {
      if (fills && grow) {
        const e = gp.g.rt(o.w, o.h)
        gp.g.pass(
          `uniform vec4 q; void main(){ o=texelFetch(tex,ivec2(clamp(gl_FragCoord.xy,q.xy+1.5,q.zw-1.5)),0); }`,
          { tex: o, q: [s.quad[0] - c0[0], s.quad[1] - c0[1], s.quad[4] - c0[0], s.quad[5] - c0[1]] },
          e,
        )
        gp.g.free(o)
        o = e
      }
      const n = chain(ctx(gp, d, c0), o, fs)
      if (n !== o) {
        if (s.fmask?.on) {
          const m = gp.mask(l.id + ':fm', s.fmask, d, c0),
            k = gp.g.rt(o.w, o.h)
          if (m) {
            gp.g.pass(
              `uniform sampler2D nw,mt; uniform vec4 mr; uniform vec2 org; uniform float mo,mk; void main(){ ivec2 P=ivec2(gl_FragCoord.xy),q=P+ivec2(org)-ivec2(mr.xy); float v=mo; if(q.x>=0&&q.y>=0&&q.x<int(mr.z)&&q.y<int(mr.w)) v=texelFetch(mt,q,0).r; o=mix(texelFetch(tex,P,0),texelFetch(nw,P,0),mix(1.,v,mk)); }`,
              { tex: o, nw: n, mt: m.t, mr: [m.x, m.y, m.t.w, m.t.h], org: [c0[0], c0[1]], mo: m.out ?? 0, mk: m.k ?? 1 },
              k,
            )
            gp.g.free(n, o)
            o = k
          } else {
            gp.g.free(k, o)
            o = n
          }
        } else {
          gp.g.free(o)
          o = n
        }
      }
    }
    let r = c0
    if (fills && grow) {
      r = [Math.floor(s.quad[0]), Math.floor(s.quad[1]), Math.ceil(s.quad[4]), Math.ceil(s.quad[5])]
      const k = gp.g.rt(r[2] - r[0], r[3] - r[1])
      gp.g.pass(
        `uniform vec2 of; void main(){ o=texelFetch(tex,ivec2(gl_FragCoord.xy+of),0); }`,
        { tex: o, of: [r[0] - c0[0], r[1] - c0[1]] },
        k,
      )
      gp.g.free(o)
      o = k
    }
    const b = download(gp, o)
    gp.g.free(o)
    return { ...l, x: r[0], y: r[1], pix: Surface.from(b, r[2] - r[0], r[3] - r[1]) }
  })
}
