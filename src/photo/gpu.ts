import { GL, type RT, type Tex, type Uni } from '../engine/gl'
import type { Adjust, Blend, BlendIf, Doc, Gradient, GradKind, If4, Layer, Mask, Paint, PatternRef, Sel } from './types'
import { Surface, T } from './surface'
import { BGLSL, NEUTRAL } from './blend'
import { adjDef } from './adjust'
import { gradLut } from './paint'
import { blur } from '../engine/fxrun'
import { effects, type FxOp } from './fx'
import { patternPixels } from './patterns'
import { rasterPath } from './path'

export type Rect = [number, number, number, number]
export const uni2 = (a: Rect | null, b: Rect | null): Rect | null =>
  !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
export const cut = (a: Rect, b: Rect): Rect | null => {
  const r: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]
  return r[2] > r[0] && r[3] > r[1] ? r : null
}
/** A picture of a layer on the graphics card, and which tiles it already has. */
interface LTex {
  t: Tex
  /** its top left in the layer's own pixels */ x: number
  y: number
  up: Map<string, Uint8Array>
  used: number
  ch: 1 | 4
  def: number
}
/** Where a layer's color comes from: shader code for `vec4 S(ivec2 P)` (P is a document pixel) and its settings. */
export interface Src {
  code: string
  u: Record<string, Uni>
}
/** A picture standing in for a layer's own while something is being tried out. */
export interface Live {
  t: Tex
  x: number
  y: number
  /** premultiplied, like filter results */ pm?: boolean
}

const TEXSRC = `uniform sampler2D src; uniform vec4 sr; uniform float spm; vec4 S(ivec2 P){ ivec2 q=P-ivec2(sr.xy); if(q.x<0||q.y<0||q.x>=int(sr.z)||q.y>=int(sr.w)) return vec4(0); vec4 c=texelFetch(src,q,0); return spm>.5?un(c):c; }`
export const texSrc = (t: Tex, x: number, y: number, pm = false): Src => ({ code: TEXSRC, u: { src: t, sr: [x, y, t.w, t.h], spm: pm } })
export const solid = (c: number[], a = 1): Src => ({
  code: `uniform vec4 sc; vec4 S(ivec2 P){ return sc; }`,
  u: { sc: [c[0], c[1], c[2], a] },
})
const KINDS: Record<GradKind, number> = { linear: 0, radial: 1, angle: 2, reflected: 3, diamond: 4 }
const GRAD = `uniform sampler2D gdt; uniform vec4 g0; uniform float gk,gd; vec4 S(ivec2 P){ vec2 p=vec2(P)+.5-g0.xy,d=g0.zw; float L=dot(d,d)+1e-6,t=dot(p,d)/L,u=dot(p,vec2(-d.y,d.x))/L;
 if(gk>3.5) t=abs(t)+abs(u); else if(gk>2.5) t=abs(t); else if(gk>1.5) t=fract(atan(u,t)/(2.*PI)+1.); else if(gk>.5) t=length(vec2(t,u));
 vec4 c=textureLod(gdt,vec2((clamp(t,0.,1.)*1023.+.5)/1024.,.5),0.); if(gd>.5) c.rgb+=(h21(vec2(P))-.5)/255.; return c; }`
const PAT = `uniform sampler2D pt; uniform vec4 pr; uniform float pa; vec4 S(ivec2 P){ vec2 p=vec2(P)+.5-pr.xy; p=vec2(cos(pa)*p.x-sin(pa)*p.y,sin(pa)*p.x+cos(pa)*p.y)/pr.zw; vec2 sz=vec2(textureSize(pt,0)); vec2 q=p*sz-.5,f=fract(q); ivec2 i=ivec2(floor(q)),n=ivec2(sz);
#define PX(a,b) texelFetch(pt,ivec2(((i.x+a)%n.x+n.x)%n.x,((i.y+b)%n.y+n.y)%n.y),0)
 vec4 a=PX(0,0),b=PX(1,0),c=PX(0,1),d=PX(1,1); vec4 r=mix(mix(vec4(a.rgb*a.a,a.a),vec4(b.rgb*b.a,b.a),f.x),mix(vec4(c.rgb*c.a,c.a),vec4(d.rgb*d.a,d.a),f.x),f.y); return un(r); }`
const MASK = (n: string) =>
  `uniform sampler2D ${n}t; uniform vec4 ${n}r; uniform vec4 ${n}c; uniform vec3 ${n}k; float ${n}(ivec2 P){ ivec2 q=P-ivec2(${n}r.xy); float v=${n}k.x; if(q.x>=0&&q.y>=0&&q.x<int(${n}r.z)&&q.y<int(${n}r.w)) v=dot(texelFetch(${n}t,q,0),${n}c); return mix(1.,v,${n}k.y); }`
/** Part of a mask pass: which picture, which channel, what's outside it (x), how strong (y). */
export interface Cover {
  t: Tex
  x: number
  y: number
  ch?: number[]
  out?: number
  k?: number
}
const covU = (n: string, c: Cover): Record<string, Uni> => ({
  [n + 't']: c.t,
  [n + 'r']: [c.x, c.y, c.t.w, c.t.h],
  [n + 'c']: c.ch ?? [1, 0, 0, 0],
  [n + 'k']: [c.out ?? 0, c.k ?? 1, 0],
})
const IFS = `uniform vec4 bi[8]; float rp(float a,float b,float v){ return b<=a?step(a-.001,v):clamp((v-a)/(b-a),0.,1.); } float w4(vec4 k,float v){ return rp(k.x,k.y,v)*(1.-(k.w<=k.z?step(k.z+.001,v):clamp((v-k.z)/(k.w-k.z),0.,1.))); }
float BI(vec4 s,vec4 b){ float ls=dot(s.rgb,vec3(.3,.59,.11)),lb=dot(b.rgb,vec3(.3,.59,.11)); return w4(bi[0],ls)*w4(bi[1],lb)*w4(bi[2],s.r)*w4(bi[3],b.r)*w4(bi[4],s.g)*w4(bi[5],b.g)*w4(bi[6],s.b)*w4(bi[7],b.b); }`
const FULL: If4 = [0, 0, 255, 255]
const ifU = (b: BlendIf) =>
  ['gray', 'r', 'g', 'b']
    .flatMap(k => {
      const v = (b as any)[k]
      return [...(v?.self ?? FULL), ...(v?.under ?? FULL)]
    })
    .map((x: number) => x / 255)
export interface Pair {
  a: RT
  b: RT
}
export interface BlendOpt {
  mode: Blend
  op: number
  fill?: number
  covers?: Cover[]
  keepA?: boolean
  off?: { r?: boolean; g?: boolean; b?: boolean }
  bif?: BlendIf
  adj?: boolean
  /** erase instead of paint */ cutout?: boolean
}

export class Gpu {
  g: GL
  gl: WebGL2RenderingContext
  tex = new Map<string, LTex>()
  lut = new Map<object, { t: Tex; used: number; extra?: any }>()
  pats = new Map<string, Tex>()
  fxs = new Map<string, { key: any[]; x: number; y: number; ops: FxOp[]; free: () => void; used: number }>()
  /** the finished picture */ out: RT | null = null
  live = new Map<string, Live>()
  liveMask = new Map<string, Live>()
  /** tiles that were changed in place while painting: re-send this part */ touched: { id: string; rect: Rect } | null = null
  n = 0
  lost = false
  constructor(public canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.g = new GL(canvas)
    this.gl = this.g.gl
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault()
      this.lost = true
    })
  }
  // ---- pictures of layers ----
  tex1(w: number, h: number, fmt: number): Tex {
    const gl = this.gl,
      t = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h)
    this.g.params()
    return { t, w, h }
  }
  /** Bytes straight to the graphics card, no alpha changes. */
  put(t: Tex, x: number, y: number, w: number, h: number, px: ArrayBufferView, ch: 1 | 4, row = 0, sx = 0, sy = 0) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, row)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, sx)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, sy)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, ch === 1 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
  }
  /** The layer's tiles as one picture, limited to `need` (in the layer's own pixels). Only new tiles are sent. */
  surf(id: string, s: Surface, need: Rect): Live | null {
    const sp = s.span
    if (!sp) return null
    const r = cut(
      [sp[0] * T, sp[1] * T, sp[2] * T, sp[3] * T],
      [Math.floor(need[0] / T) * T, Math.floor(need[1] / T) * T, Math.ceil(need[2] / T) * T, Math.ceil(need[3] / T) * T],
    )
    if (!r) return null
    let l = this.tex.get(id)
    const gl = this.gl
    if (!l || l.ch !== s.ch || l.def !== s.def || r[0] < l.x || r[1] < l.y || r[2] > l.x + l.t.w || r[3] > l.y + l.t.h) {
      // room to grow, so painting outwards doesn't start over with every tile
      const old = l,
        g: Rect = old ? uni2(r, [old.x, old.y, old.x + old.t.w, old.y + old.t.h])! : r,
        w = Math.min(this.g.maxTex, g[2] - g[0]),
        h = Math.min(this.g.maxTex, g[3] - g[1])
      if (old) this.g.del(old.t)
      l = { t: this.tex1(w, h, s.ch === 1 ? gl.R8 : gl.RGBA8), x: g[0], y: g[1], up: new Map(), used: this.n, ch: s.ch, def: s.def }
      const f = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, l.t.t, 0)
      const sc = gl.isEnabled(gl.SCISSOR_TEST)
      gl.disable(gl.SCISSOR_TEST)
      gl.clearColor(s.def / 255, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (sc) gl.enable(gl.SCISSOR_TEST)
      gl.deleteFramebuffer(f)
      this.tex.set(id, l)
    }
    l.used = this.n
    const hot = this.touched?.id === id ? this.touched.rect : null
    for (let ty = l.y / T; ty * T < l.y + l.t.h; ty++)
      for (let tx = l.x / T; tx * T < l.x + l.t.w; tx++) {
        const k = tx + ',' + ty,
          d = s.tiles.get(k),
          was = l.up.get(k)
        if (d !== was) {
          if (d) {
            this.put(l.t, tx * T - l.x, ty * T - l.y, T, T, d, s.ch)
            l.up.set(k, d)
          } else {
            this.put(l.t, tx * T - l.x, ty * T - l.y, T, T, new Uint8Array(T * T * s.ch).fill(s.def), s.ch)
            l.up.delete(k)
          }
        } else if (d && hot) {
          const q = cut(hot, [tx * T, ty * T, tx * T + T, ty * T + T])
          if (q) this.put(l.t, q[0] - l.x, q[1] - l.y, q[2] - q[0], q[3] - q[1], d, s.ch, T, q[0] - tx * T, q[1] - ty * T)
        }
      }
    return { t: l.t, x: l.x, y: l.y }
  }
  sel(s: Sel, id = 'sel'): Tex {
    let l = this.tex.get(id)
    if (!l || l.t.w !== s.w || l.t.h !== s.h) {
      if (l) this.g.del(l.t)
      l = { t: this.tex1(s.w, s.h, this.gl.R8), x: 0, y: 0, up: new Map(), used: 0, ch: 1, def: 0 }
      this.tex.set(id, l)
    }
    l.used = this.n
    if (l.up.get('s') !== s.a) {
      this.put(l.t, 0, 0, s.w, s.h, s.a, 1)
      l.up.set('s', s.a)
    }
    return l.t
  }
  /** Small pictures made from settings (color tables, gradients), kept while the settings object is in use. */
  table(k: object, make: () => { w: number; h: number; px: Uint8Array | Uint8ClampedArray; extra?: any }) {
    let e = this.lut.get(k)
    if (!e) {
      const m = make(),
        t = this.tex1(m.w, m.h, this.gl.RGBA8)
      this.put(t, 0, 0, m.w, m.h, m.px, 4)
      this.lut.set(k, (e = { t, used: 0, extra: m.extra }))
    }
    e.used = this.n
    return e
  }
  grad(g: Gradient, rev = false) {
    const k = rev ? (revs.get(g) ?? (revs.set(g, {}), revs.get(g)!)) : g
    return this.table(k, () => ({ w: 1024, h: 1, px: gradLut(g, rev) })).t
  }
  pattern(d: Doc, p: PatternRef): Tex | null {
    const key = d.pats[p.id] ? d.id + p.id : p.id
    let t = this.pats.get(key)
    if (!t) {
      const m = patternPixels(p.id, d)
      if (!m) return null
      t = this.tex1(m.w, m.h, this.gl.RGBA8)
      this.put(t, 0, 0, m.w, m.h, m.px, 4)
      this.pats.set(key, t)
    }
    return t
  }
  /** A gradient from p to q (document pixels). */
  gradSrc(g: Gradient, kind: GradKind, x0: number, y0: number, x1: number, y1: number, rev = false, dither = true): Src {
    return { code: GRAD, u: { gdt: this.grad(g, rev), g0: [x0, y0, x1 - x0, y1 - y0], gk: KINDS[kind], gd: dither } }
  }
  /** A gradient laid over a box at an angle, the way fill layers and gradient overlays do it. */
  gradBox(g: Gradient, kind: GradKind, ang: number, scale: number, b: Rect, rev = false, ox = 0, oy = 0): Src {
    const w = b[2] - b[0],
      h = b[3] - b[1],
      cx = (b[0] + b[2]) / 2 + ox,
      cy = (b[1] + b[3]) / 2 + oy,
      a = (ang * Math.PI) / 180,
      c = Math.cos(a),
      s = -Math.sin(a)
    const L = (Math.min(Math.abs(c) > 1e-6 ? w / Math.abs(c) : 1e9, Math.abs(s) > 1e-6 ? h / Math.abs(s) : 1e9) * scale) / 100,
      mid = kind !== 'linear'
    return mid
      ? this.gradSrc(g, kind, cx, cy, cx + (c * L) / 2, cy + (s * L) / 2, rev)
      : this.gradSrc(g, kind, cx - (c * L) / 2, cy - (s * L) / 2, cx + (c * L) / 2, cy + (s * L) / 2, rev)
  }
  patSrc(d: Doc, p: PatternRef, ox = 0, oy = 0): Src | null {
    const t = this.pattern(d, p)
    if (!t) return null
    const k = Math.max(0.01, p.scale / 100)
    return { code: PAT, u: { pt: t, pr: [ox + (p.x ?? 0), oy + (p.y ?? 0), t.w * k, t.h * k], pa: ((p.angle ?? 0) * Math.PI) / 180 } }
  }
  paintSrc(d: Doc, p: Exclude<Paint, { k: 'none' }>, box: Rect): Src {
    return p.k === 'color'
      ? solid(p.c)
      : p.k === 'gradient'
        ? this.gradBox(p.grad, p.kind, p.angle, p.scale, box, p.reverse)
        : (this.patSrc(d, p.pat) ?? solid([0.5, 0.5, 0.5]))
  }
  // ---- blending ----
  blend(p: Pair, s: Src, o: BlendOpt) {
    const cs = o.covers ?? [],
      names = cs.map((_, i) => 'm' + i),
      neutral = o.fill !== undefined && o.fill < 1 ? NEUTRAL[o.mode] : undefined
    const u: Record<string, Uni> = { op: o.op * (o.fill !== undefined && neutral === undefined ? o.fill : 1), ...s.u }
    cs.forEach((c, i) => Object.assign(u, covU('m' + i, c)))
    if (o.bif) u.bi = new F4(ifU(o.bif)) as any
    if (neutral !== undefined) {
      u.nt = neutral
      u.fl = o.fill!
    }
    if (o.off) u.ch = [o.off.r ? 0 : 1, o.off.g ? 0 : 1, o.off.b ? 0 : 1]
    const frag = `vec4 bk; ${names.map(MASK).join('')} ${s.code} ${BGLSL[o.mode]} uniform float op; ${o.bif ? IFS : ''} ${neutral !== undefined ? 'uniform float nt,fl;' : ''} ${o.off ? 'uniform vec3 ch;' : ''}
void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 b=texelFetch(tex,P,0); bk=b; vec4 s=S(P); float a=s.a*op${names.map(n => `*${n}(P)`).join('')}${o.bif ? '*BI(s,b)' : ''};
${neutral !== undefined ? 's.rgb=mix(vec3(nt),s.rgb,fl);' : ''} ${o.mode === 'dissolve' ? 'a=h21(vec2(P)+.37)<a?1.:0.;' : ''}
${o.cutout ? 'o=vec4(b.rgb,b.a*(1.-a));' : o.adj || o.keepA ? 'o=vec4(mix(b.rgb,clamp(B(b.rgb,s.rgb),0.,1.),a),b.a);' : 'float ao=a+b.a*(1.-a); vec3 c=((1.-b.a)*a*s.rgb+a*b.a*clamp(B(b.rgb,s.rgb),0.,1.)+(1.-a)*b.a*b.rgb)/max(ao,1e-5); o=vec4(c,ao);'}
${o.off ? 'o.rgb=mix(b.rgb,o.rgb,ch);' : ''} }`
    this.pass(frag, { tex: p.a, ...u }, p.b)
    const t = p.a
    p.a = p.b
    p.b = t
  }
  pass(frag: string, u: Record<string, Uni>, dst: RT | null) {
    const bi = u.bi as any
    if (bi instanceof F4) {
      delete u.bi
      const e = this.g.prog(frag)
      this.gl.useProgram(e.p)
      this.gl.uniform4fv(this.gl.getUniformLocation(e.p, 'bi'), bi.v)
    }
    this.g.pass(frag, u, dst)
  }
  pair(w: number, h: number): Pair {
    const a = this.g.rt(w, h, false, true),
      b = this.g.rt(w, h)
    return { a, b }
  }
  drop(p: Pair) {
    this.g.free(p.a, p.b)
  }
  // ---- the parts of a layer ----
  mask(id: string, m: Mask, d: Doc, need: Rect): Cover | null {
    if (!m.on) return null
    const lv = this.liveMask.get(id)
    if (lv) return { t: lv.t, x: lv.x, y: lv.y, out: m.s.def / 255, k: m.density / 100 }
    const t = this.surf(id + ':m', m.s, [
      need[0] - m.x - m.feather * 3,
      need[1] - m.y - m.feather * 3,
      need[2] - m.x + m.feather * 3,
      need[3] - m.y + m.feather * 3,
    ])
    if (!t) return { t: this.white(), x: -1e6, y: 0, out: m.s.def / 255, k: m.density / 100 }
    if (m.feather <= 0) return { t: t.t, x: t.x + m.x, y: t.y + m.y, out: m.s.def / 255, k: m.density / 100 }
    // a soft mask is blurred once and kept until it changes
    const key = [m.s, m.feather, t.x, t.y, t.t, this.touched?.id === id + ':m' ? this.n : 0],
      c = this.fxs.get(id + ':mf')
    if (!c || c.key.some((v, i) => v !== key[i])) {
      c?.free()
      const pad = Math.ceil(m.feather * 3),
        w = t.t.w + pad * 2,
        h = t.t.h + pad * 2
      const r = this.full(() => {
        const a = this.g.rt(w, h)
        this.g.pass(
          `uniform vec3 q; void main(){ ivec2 p=ivec2(gl_FragCoord.xy)-ivec2(q.xy); ivec2 z=textureSize(tex,0); float v=q.z; if(p.x>=0&&p.y>=0&&p.x<z.x&&p.y<z.y) v=texelFetch(tex,p,0).r; o=vec4(v); }`,
          { tex: t.t, q: [pad, pad, m.s.def / 255] },
          a,
        )
        const b = blur(this.fctx(w, h), a, m.feather * 2, m.feather * 2, 1)
        this.g.free(a)
        return b
      })
      this.fxs.set(id + ':mf', { key, x: t.x - pad, y: t.y - pad, ops: [{ t: r } as any], free: () => this.g.free(r), used: this.n })
    }
    const e = this.fxs.get(id + ':mf')!
    e.used = this.n
    return { t: (e.ops[0] as any).t, x: e.x + m.x, y: e.y + m.y, out: m.s.def / 255, k: m.density / 100 }
  }
  private one: Tex | null = null
  white() {
    if (!this.one) {
      this.one = this.tex1(1, 1, this.gl.RGBA8)
      this.put(this.one, 0, 0, 1, 1, new Uint8Array([255, 255, 255, 255]), 4)
    }
    return this.one
  }
  white1(w: number, h: number, keep: Tex[]): Tex {
    const r = this.g.rt(w, h)
    this.g.clear(r, [1, 1, 1, 1])
    keep.push(r)
    return r
  }
  vmask(l: Layer, d: Doc): Cover | null {
    const v = l.vmask
    if (!v?.on) return null
    const t = this.table(v.subs, () => {
      const r = rasterPath(v.subs, d.w, d.h),
        px = new Uint8Array(r.a.length * 4)
      for (let i = 0; i < r.a.length; i++) px[i * 4] = px[i * 4 + 3] = r.a[i]
      return { w: r.w, h: r.h, px, extra: [r.x, r.y] }
    })
    return { t: t.t, x: t.extra[0], y: t.extra[1] }
  }
  fctx(w: number, h: number) {
    return { g: this.g, w, h, s: 1, t: 0, tin: 0, ct: 0, ext: [1, 1] as [number, number], edge: 1 }
  }
  /** Run something that needs whole buffers while only a part of the picture is being redone. */
  full<R>(f: () => R): R {
    const gl = this.gl,
      on = gl.isEnabled(gl.SCISSOR_TEST)
    if (on) gl.disable(gl.SCISSOR_TEST)
    try {
      return f()
    } finally {
      if (on) gl.enable(gl.SCISSOR_TEST)
    }
  }
  covers(l: Layer, d: Doc, need: Rect) {
    const c: Cover[] = []
    if (l.mask) {
      const m = this.mask(l.id, l.mask, d, need)
      if (m) c.push(m)
    }
    const v = this.vmask(l, d)
    if (v) c.push(v)
    return c
  }
  adjSrc(a: Adjust): Src {
    const f = adjDef(a.k),
      u: Record<string, Uni> = { ...f.uni?.(a.v) }
    if (f.lut) u.lut = this.table(a, () => ({ w: 256, h: 1, px: f.lut!(a.v) })).t
    if (f.cube) {
      const e = this.table(a.v.cube ?? a, () => {
        const c = f.cube!(a.v)
        return { w: c.n * c.n, h: c.n, px: c.px, extra: c.n }
      })
      u.cube = e.t
      u.cn = e.extra
    }
    return { code: f.glsl + ' vec4 S(ivec2 P){ return vec4(A(bk.rgb),1.); }', u }
  }
  /** The layer's own color, without mask or styles. Null when there's nothing to draw. */
  source(l: Layer, d: Doc, need: Rect): Src | null {
    const lv = this.live.get(l.id)
    if (lv) return texSrc(lv.t, lv.x, lv.y, lv.pm)
    if (l.kind === 'fill') return this.paintSrc(d, l.paint!, [0, 0, d.w, d.h])
    if (!l.pix) return null
    const t = this.surf(l.id, l.pix, [need[0] - l.x, need[1] - l.y, need[2] - l.x, need[3] - l.y])
    return t && texSrc(t.t, t.x + l.x, t.y + l.y)
  }
  // ---- drawing layers, bottom to top ----
  stack(p: Pair, ls: Layer[], d: Doc, keepA = false) {
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i],
        clips: Layer[] = []
      while (i > 0 && ls[i - 1].clip && l.kind !== 'adjust') clips.push(ls[--i])
      if (l.vis && l.op > 0)
        this.layer(
          p,
          l,
          clips.filter(c => c.vis && c.op > 0),
          d,
          keepA,
        )
    }
  }
  layer(p: Pair, l: Layer, clips: Layer[], d: Doc, keepA: boolean) {
    const need: Rect = [0, 0, d.w, d.h],
      op = l.op / 100,
      fill = l.fill / 100,
      covers = this.covers(l, d, need)
    if (l.kind === 'adjust')
      return this.blend(p, this.adjSrc(l.adj!), {
        mode: l.blend === 'pass' ? 'normal' : l.blend,
        op: op * fill,
        covers,
        adj: true,
        off: l.off,
        bif: l.blendIf,
      })
    if (l.kind === 'group' && l.blend === 'pass' && !clips.length && !l.fx?.on && !l.blendIf && !l.off) {
      if (op >= 1 && !covers.length) return this.stack(p, l.kids ?? [], d, keepA)
      const was = this.g.rt(d.w, d.h)
      this.g.pass(COPYF, { tex: p.a }, was)
      this.stack(p, l.kids ?? [], d, keepA)
      // fade between before and after the group
      const u: Record<string, Uni> = { tex: was, nw: p.a, op }
      covers.forEach((c, i) => Object.assign(u, covU('m' + i, c)))
      this.g.pass(
        `uniform sampler2D nw; uniform float op; ${covers.map((_, i) => MASK('m' + i)).join('')} void main(){ ivec2 P=ivec2(gl_FragCoord.xy); vec4 a=texelFetch(tex,P,0),b=texelFetch(nw,P,0); float k=op${covers.map((_, i) => `*m${i}(P)`).join('')}; float A=mix(a.a,b.a,k); o=A>0.?vec4(mix(a.rgb*a.a,b.rgb*b.a,k)/A,A):vec4(0); }`,
        u,
        p.b,
      )
      const t = p.a
      p.a = p.b
      p.b = t
      this.g.free(was)
      return
    }
    let src: Src | null,
      group: Pair | null = null
    if (l.kind === 'group') {
      group = this.pair(d.w, d.h)
      this.stack(group, l.kids ?? [], d)
      src = texSrc(group.a, 0, 0)
    } else src = this.source(l, d, need)
    if (!src) {
      if (group) this.drop(group)
      return
    }
    const mode = l.blend === 'pass' ? 'normal' : l.blend,
      fx = l.fx?.on ? effects(this, l, src, covers, d, group) : null
    for (const e of fx?.under ?? []) this.blend(p, e.src, { mode: e.blend, op: e.op * op, covers: e.cover, keepA })
    if (clips.length) {
      const iso = this.pair(d.w, d.h)
      this.blend(iso, src, { mode: 'normal', op: 1, covers })
      // the base's own shape decides what shows of the layers clipped to it
      this.stack(
        iso,
        clips.map(c => ({ ...c, clip: false })),
        d,
        true,
      )
      this.blend(p, texSrc(iso.a, 0, 0), { mode, op, fill, keepA, off: l.off, bif: l.blendIf })
      this.drop(iso)
    } else this.blend(p, src, { mode, op, fill, covers, keepA, off: l.off, bif: l.blendIf })
    for (const e of fx?.over ?? []) this.blend(p, e.src, { mode: e.blend, op: e.op * op, covers: e.cover, keepA: keepA || e.inside })
    if (group) this.drop(group)
  }
  /** Bring the finished picture up to date. `dirty` limits the work to a part of the document. */
  render(d: Doc, dirty: Rect | null = null) {
    const g = this.g,
      gl = this.gl
    this.n++
    g.gc()
    if (!this.out || this.out.w !== d.w || this.out.h !== d.h) {
      if (this.out) g.free(this.out)
      this.out = g.rt(d.w, d.h)
      dirty = null
    }
    const r = dirty
      ? cut([Math.floor(dirty[0]), Math.floor(dirty[1]), Math.ceil(dirty[2]), Math.ceil(dirty[3])], [0, 0, d.w, d.h])
      : ([0, 0, d.w, d.h] as Rect)
    if (!r) return
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(r[0], r[1], r[2] - r[0], r[3] - r[1])
    try {
      const p = this.pair(d.w, d.h)
      this.stack(p, d.layers, d)
      g.pass(COPYF, { tex: p.a }, this.out)
      this.drop(p)
    } finally {
      gl.disable(gl.SCISSOR_TEST)
    }
    this.touched = null
    this.tidy()
  }
  /** The document as bytes (not multiplied by alpha), or a part of it. Doesn't touch what's on screen. */
  flat(d: Doc, r: Rect = [0, 0, d.w, d.h]): Uint8ClampedArray<ArrayBuffer> {
    this.n++
    const p = this.full(() => {
        const p = this.pair(d.w, d.h)
        this.stack(p, d.layers, d)
        return p
      }),
      o = this.readRT(p.a, r)
    this.drop(p)
    return o
  }
  readRT(t: RT, r: Rect = [0, 0, t.w, t.h]): Uint8ClampedArray<ArrayBuffer> {
    const gl = this.gl,
      w = r[2] - r[0],
      h = r[3] - r[1],
      b = new Uint8Array(w * h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f)
    gl.readPixels(r[0], r[1], w, h, gl.RGBA, gl.UNSIGNED_BYTE, b)
    return new Uint8ClampedArray(b.buffer)
  }
  /** Throw out pictures nobody asked for lately. */
  tidy(all = false) {
    const old = all ? this.n + 1 : this.n - 40
    for (const [k, l] of this.tex)
      if (l.used < old) {
        this.g.del(l.t)
        this.tex.delete(k)
      }
    for (const [k, l] of this.lut)
      if (l.used < old) {
        this.g.del(l.t)
        this.lut.delete(k)
      }
    for (const [k, f] of this.fxs)
      if (f.used < old - (all ? 0 : 20)) {
        f.free()
        this.fxs.delete(k)
      }
  }
  dropLive() {
    for (const l of [...this.live.values(), ...this.liveMask.values()]) this.g.free(l.t)
    this.live.clear()
    this.liveMask.clear()
  }
  dispose() {
    this.tidy(true)
    this.g.dispose()
  }
}
const COPYF = `void main(){ o=texelFetch(tex,ivec2(gl_FragCoord.xy),0); }`
class F4 {
  constructor(public v: number[]) {}
}
const revs = new WeakMap<Gradient, object>()
