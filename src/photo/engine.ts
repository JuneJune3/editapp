import type { Tex } from '../engine/gl'
import type { Doc, Layer } from './types'
import { Gpu, uni2, type Rect } from './gpu'
import { applyFrame, find, mkDoc } from './doc'
import { Surface } from './surface'
import { isPhone } from '../ui/platform'
import { doc, open, ps, setView, usePhoto, watch, type View } from './store'

/** The one graphics card picture everything is drawn with, and the screen it shows on. */
let gp: Gpu | null = null,
  host: HTMLElement | null = null,
  over: HTMLCanvasElement | null = null,
  raf = 0,
  all = true,
  dirty: Rect | null = null,
  lastDoc: Doc | null = null,
  stale = true
export const dpr = () => Math.min(3, devicePixelRatio || 1)
export const paintOver: { f: ((x: CanvasRenderingContext2D, w: number, h: number) => void) | null } = { f: null }
export function gpu(): Gpu {
  if (!gp || gp.lost) {
    gp = new Gpu(document.createElement('canvas'))
    all = true
    stale = true
  }
  return gp
}
/** Hook the editor's screen up. Returns a function that lets go of it. */
export function mount(el: HTMLElement, overlay: HTMLCanvasElement) {
  host = el
  over = overlay
  const c = gpu().canvas as HTMLCanvasElement
  c.className = 'ph-canvas'
  el.prepend(c)
  all = true
  const ro = new ResizeObserver(() => {
    fitSize()
    const o = open()
    if (o && (!o.view || same(o.view, fitted))) fit()
    redraw()
  })
  ro.observe(el)
  let t = 0
  const ants = setInterval(() => {
    t++
    if (ps().show.edges && (open()?.doc.sel || ps().chan) && !document.hidden) redraw()
  }, 140)
  watch.dirty = invalidate
  const off = usePhoto.subscribe((s, p) => {
    if (s !== p) redraw()
  })
  fitSize()
  redraw()
  void t
  return () => {
    off()
    clearInterval(ants)
    ro.disconnect()
    c.remove()
    host = over = null
    cancelAnimationFrame(raf)
    raf = 0
  }
}
/** Free the memory when the photo editor closes. */
export function unload() {
  gp?.dispose()
  gp = null
  lastDoc = null
}
export const size = () => ({ w: host?.clientWidth ?? 800, h: host?.clientHeight ?? 600 })
function fitSize() {
  const { w, h } = size(),
    k = dpr()
  for (const c of [gpu().canvas as HTMLCanvasElement, over!]) {
    const W = Math.max(1, Math.round(w * k)),
      H = Math.max(1, Math.round(h * k))
    if (c.width !== W || c.height !== H) {
      c.width = W
      c.height = H
    }
  }
}
export function invalidate(r: Rect | null) {
  if (r === null) all = true
  else dirty = uni2(dirty, r)
  stale = true
  redraw()
}
export function redraw() {
  if (!raf && host)
    raf = requestAnimationFrame(() => {
      raf = 0
      frame()
    })
}
/** Finish waiting work right now (before reading pixels back, or in tests). */
export function settle() {
  const o = open()
  if (o && (stale || lastDoc?.id !== o.doc.id)) update(o.doc)
}
export const vis: { f: ((d: Doc) => Doc) | null } = { f: null }
function update(d: Doc) {
  const g = gpu()
  if (lastDoc?.id !== d.id || lastDoc.w !== d.w || lastDoc.h !== d.h) all = true
  try {
    g.render(vis.f ? vis.f(d) : d, all ? null : dirty)
  } catch (e) {
    console.error(e)
  }
  lastDoc = d
  all = false
  dirty = null
  stale = false
}
/** Screen (page pixels inside the canvas area) to document and back. */
export const toDoc = (x: number, y: number, v: View = open()!.view!): [number, number] => {
  const a = x - v.x,
    b = y - v.y,
    c = Math.cos(-v.r),
    s = Math.sin(-v.r)
  return [(a * c - b * s) / v.z, (a * s + b * c) / v.z]
}
export const toScreen = (x: number, y: number, v: View = open()!.view!): [number, number] => {
  const c = Math.cos(v.r),
    s = Math.sin(v.r),
    a = x * v.z,
    b = y * v.z
  return [a * c - b * s + v.x, a * s + b * c + v.y]
}
const inset = () => ({ l: 0, t: 0, r: 0, b: 0, ...insets.v })
export const insets: { v: Partial<{ l: number; t: number; r: number; b: number }> } = { v: {} }
let fitted: View | null = null
const same = (a: View, b: View | null) => !!b && a.z === b.z && a.x === b.x && a.y === b.y && a.r === b.r
export function fit(pad = isPhone ? 12 : 28) {
  const o = open()
  if (!o) return
  const i = inset(),
    { w: W, h: H } = size(),
    w = W - i.l - i.r,
    h = H - i.t - i.b,
    z = Math.max(
      0.005,
      Math.min(
        (w - pad * 2) / o.doc.w,
        (h - pad * 2) / o.doc.h,
        o.doc.w < 64 ? 16 : 1.0001 * Math.max(1, Math.min(4, 400 / Math.max(o.doc.w, o.doc.h))),
      ),
    )
  place(z, 0, w, h, i)
  fitted = open()!.view
}
function place(z: number, r: number, w: number, h: number, i = inset()) {
  const o = open()!,
    k = o.doc,
    c = Math.cos(r),
    s = Math.sin(r),
    cx = (k.w / 2) * z,
    cy = (k.h / 2) * z
  usePhoto.setState(q => ({
    docs: q.docs.map(d =>
      d.id === q.cur ? { ...d, view: { z, r, x: i.l + w / 2 - (cx * c - cy * s), y: i.t + h / 2 - (cx * s + cy * c) } } : d,
    ),
  }))
}
export function actual(z = 1) {
  const { w, h } = size(),
    i = inset()
  if (open()) place(z, 0, w - i.l - i.r, h - i.t - i.b, i)
}
export const fillView = () => {
  const o = open()
  if (!o) return
  const { w, h } = size()
  place(Math.max(w / o.doc.w, h / o.doc.h), 0, w, h)
}
/** Zoom so the spot under the pointer stays where it is. */
export function zoomAt(z: number, x = size().w / 2, y = size().h / 2) {
  const v = open()?.view
  if (!v) return
  z = Math.max(0.01, Math.min(64, z))
  const k = z / v.z
  setView({ z, x: x - (x - v.x) * k, y: y - (y - v.y) * k })
}
export function turnTo(r: number, x = size().w / 2, y = size().h / 2) {
  const v = open()?.view
  if (!v) return
  const d = r - v.r,
    c = Math.cos(d),
    s = Math.sin(d),
    a = v.x - x,
    b = v.y - y
  setView({ r, x: x + a * c - b * s, y: y + a * s + b * c })
}
export const setView2 = (v: View) => {
  setView(v)
  redraw()
}
export const STEPS = [
  0.01, 0.02, 0.03, 0.05, 0.0667, 0.1, 0.125, 0.1667, 0.25, 0.3333, 0.5, 0.6667, 1, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 48, 64,
]
export const zoomStep = (d: 1 | -1, x?: number, y?: number) => {
  const z = open()?.view?.z ?? 1
  zoomAt(d > 0 ? (STEPS.find(s => s > z * 1.001) ?? 64) : ([...STEPS].reverse().find(s => s < z * 0.999) ?? 0.01), x, y)
}
const VIEW = `uniform vec2 cs,sn,org; uniform vec2 cv,ds; uniform float z,ants,tt,qm,chn,grid,dk; uniform sampler2D sl,qk; uniform vec3 bgc;
vec2 D(vec2 q){ q-=org; return vec2(dot(q,cs),dot(q,sn))/z; }
float se1(vec2 p){ ivec2 i=ivec2(floor(p)); if(i.x<0||i.y<0||i.x>=int(ds.x)||i.y>=int(ds.y)) return 0.; return texelFetch(sl,i,0).r; }
vec4 pic(vec2 p){ ivec2 i=ivec2(floor(p)); if(i.x<0||i.y<0||i.x>=int(ds.x)||i.y>=int(ds.y)) return vec4(0,0,0,-1); vec4 c=texelFetch(tex,i,0); return c; }
void main(){ vec2 q=vec2(uv.x,1.-uv.y)*cv; vec2 p=D(q); vec4 a=vec4(0); float n=clamp(ceil(1./z),1.,5.),in_=0.; vec4 qa=vec4(0);
 for(float y=0.;y<n;y++) for(float x=0.;x<n;x++){ vec2 t=n>1.?D(q+(vec2(x,y)+.5)/n-.5):p; vec4 c=pic(t); if(c.a<0.) continue; in_++; if(chn>.5) c=vec4(vec3(chn<1.5?c.r:chn<2.5?c.g:chn<3.5?c.b:texelFetch(qk,ivec2(t),0).r),1.); else if(qm>.5){ float m=1.-texelFetch(qk,ivec2(t),0).r; qa.r+=m; } a+=vec4(c.rgb*c.a,c.a); }
 float N=n*n; vec3 bg=bgc; vec2 e=min(p,ds-p)*z; if(in_<.5){ float sh=max(0.,1.-length(max(vec2(0),-min(e,vec2(0))))/(14.*dk)); o=vec4(bg*(1.-.35*sh*sh),1.); return; }
 a/=in_; vec2 k=floor(q/(8.*dk)); vec3 ck=mix(vec3(1),vec3(.8),mod(k.x+k.y,2.)); vec3 r=a.rgb+ck*(1.-a.a); if(qm>.5) r=mix(r,vec3(1,.12,.1),qa.r/in_*.5); r=mix(bg,r,in_/N);
 if(grid>.5&&z>=8.*dk){ vec2 f=fract(p)*z; if(f.x<1.||f.y<1.) r=mix(r,vec3(.55),.45); }
 if(ants>.5){ float s=se1(p); float d=max(1.,dk); float s1=se1(D(q+vec2(d,0))),s2=se1(D(q+vec2(0,d))); bool c=s>=.5; if(c!=(s1>=.5)||c!=(s2>=.5)) r=vec3(mod(floor((q.x+q.y)/dk+tt),8.)<4.?0.:1.); }
 o=vec4(r,1.); }`
export const look = { bg: [0.157, 0.161, 0.173] }
function frame() {
  const o = open(),
    g = gpu()
  if (!host) return
  if (!o) {
    g.g.clear({ f: null } as any, [look.bg[0], look.bg[1], look.bg[2], 1])
    const x = over!.getContext('2d')!
    x.clearRect(0, 0, over!.width, over!.height)
    return
  }
  if (!o.view) return fit()
  if (stale || lastDoc?.id !== o.doc.id) update(o.doc)
  const v = o.view,
    k = dpr(),
    d = o.doc,
    s = ps(),
    c = Math.cos(v.r),
    n = Math.sin(v.r),
    w = g.white()
  let qk: Tex = w,
    chn = 0
  if (s.chan) {
    chn = ({ r: 1, g: 2, b: 3 } as any)[s.chan] ?? 4
    if (chn === 4) qk = chanTex(d, s.chan) ?? w
  } else if (d.quick) {
    const t = flatMask(d.quick, d)
    qk = t
  }
  g.g.pass(
    VIEW,
    {
      tex: g.out!,
      sl: d.sel ? g.sel(d.sel) : w,
      qk,
      cv: [g.canvas.width, g.canvas.height],
      ds: [d.w, d.h],
      cs: [c, n],
      sn: [-n, c],
      org: [v.x * k, v.y * k],
      z: v.z * k,
      ants: !!d.sel && s.show.edges && s.mode !== 'refine',
      tt: Math.floor(performance.now() / 110) % 8,
      qm: !!d.quick && !s.chan,
      chn,
      grid: s.show.pixels,
      dk: k,
      bgc: look.bg,
    },
    null,
  )
  const x = over!.getContext('2d')!
  x.setTransform(1, 0, 0, 1, 0, 0)
  x.clearRect(0, 0, over!.width, over!.height)
  x.setTransform(k, 0, 0, k, 0, 0)
  paintOver.f?.(x, over!.width / k, over!.height / k)
}
/** A mask or saved selection as a picture the size of the document. */
let mk: { s: any; t: Tex } | null = null
function flatMask(s: Surface, d: Doc, x = 0, y = 0): Tex {
  const g = gpu()
  if (mk?.s === s && mk.t.w === d.w && mk.t.h === d.h && g.touched === null && !painting.on) return mk.t
  const a = s.read(-x, -y, d.w, d.h)
  if (!mk || mk.t.w !== d.w || mk.t.h !== d.h) {
    if (mk) g.g.del(mk.t)
    mk = { s, t: g.tex1(d.w, d.h, g.gl.R8) }
  }
  g.put(mk.t, 0, 0, d.w, d.h, a, 1)
  mk.s = s
  return mk.t
}
export const painting = { on: false }
function chanTex(d: Doc, id: string): Tex | null {
  const c = d.chans.find(c => c.id === id)
  if (c) return gpu().sel(c.sel, 'chan')
  const l = find(d.layers, id)
  if (l?.mask) return flatMask(l.mask.s, d, l.mask.x, l.mask.y)
  return null
}
// ---- pictures of documents and layers as plain pixels ----
export const flat = (d: Doc = doc(), r?: Rect) => gpu().flat(d, r)
/** What the person sees right now, without rendering again. */
export const seen = (r?: Rect) => {
  settle()
  const g = gpu()
  return g.readRT(g.out!, r)
}
/** Layers drawn on their own into a picture covering `r` (document pixels, may reach outside). */
export function bake(ls: Layer[], r: Rect, d: Doc = doc()): Surface {
  const w = r[2] - r[0],
    h = r[3] - r[1],
    mv = (l: Layer): Layer => ({
      ...l,
      x: l.x - r[0],
      y: l.y - r[1],
      id: l.id + '~',
      kids: l.kids?.map(mv),
      mask: l.mask && { ...l.mask, x: l.mask.x - r[0], y: l.mask.y - r[1] },
      vmask: l.vmask && {
        ...l.vmask,
        subs: l.vmask.subs.map(s => ({
          ...s,
          pts: s.pts.map(p => ({ ...p, x: p.x - r[0], ix: p.ix - r[0], ox: p.ox - r[0], y: p.y - r[1], iy: p.iy - r[1], oy: p.oy - r[1] })),
        })),
      },
    })
  const t = { ...mkDoc('', w, h, ls.map(mv)), light: d.light, pats: d.pats, inner: d.inner }
  const px = gpu().flat(t)
  return Surface.from(px, w, h)
}
export function picture(d: Doc, max = 0): OffscreenCanvas {
  const px = flat(d.frames ? applyFrame(d, d.frames.list[d.frames.cur]) : d),
    c = new OffscreenCanvas(d.w, d.h)
  c.getContext('2d')!.putImageData(new ImageData(px, d.w, d.h), 0, 0)
  if (!max || Math.max(d.w, d.h) <= max) return c
  const k = max / Math.max(d.w, d.h),
    s = new OffscreenCanvas(Math.max(1, Math.round(d.w * k)), Math.max(1, Math.round(d.h * k))),
    x = s.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(c, 0, 0, s.width, s.height)
  return s
}
