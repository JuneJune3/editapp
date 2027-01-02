import type { Asset, BlendMode, Comp, Effect, Layer, Project } from '../core/types'
import { animated, bezier, evalProp, keyBefore, num, sourceTime, vec } from '../core/anim'
import { FX } from '../core/effects'
import { apply, ident, lookAt, mul, ortho, perspective, rotX, rotY, rotZ, scaling, translate, type M4 } from '../core/mat'
import { picOf, solid, type Geo } from '../core/mesh'
import { readModel } from '../core/model'
import { GL, type RT, type Solid, type Tex } from './gl'
import { blur, COPY, type FxCtx, type P } from './fxrun'
import { MORE as RUN } from './fxmore'
import { canDraw, draw as drawPlus, plusRev } from '../plus/run'
import { behind, type Early } from '../plus/behind'
import { assetBlob, available, isSpot, FrameProvider, type Frame } from './media'
import { canvas, drawMasks, drawShape, drawText, litKey } from './raster'

const DRAW = `uniform float op,edge; void main(){ o=se(tex,uv,edge)*op; }`
/** In a 3D scene, where nothing is drawn nothing may hide what's behind it. */
const CUT = `uniform float op,edge; void main(){ vec4 c=se(tex,uv,edge)*op; if(c.a<.004) discard; o=c; }`
const SOLID = `uniform vec3 fill,sun; uniform vec2 fit; uniform float op,shade,shine,has;
void main(){ vec3 n=normalize(nn),v=normalize(-pp); bool back=dot(n,v)<0.; if(back){ if(op<.999) discard; n=-n; }
 vec4 t=vec4(0); if(has>.5){ vec2 p=(uv-.5)*fit+.5,dx=dFdx(p)*.25,dy=dFdy(p)*.25;
  t=(textureLod(tex,clamp(p+dx+dy*.5,0.,1.),0.)+textureLod(tex,clamp(p-dx-dy*.5,0.,1.),0.)+textureLod(tex,clamp(p+dy-dx*.5,0.,1.),0.)+textureLod(tex,clamp(p-dy+dx*.5,0.,1.),0.))*.25; }
 vec3 c=t.rgb+fill*(1.-t.a); float d=max(dot(n,sun),0.),h=pow(max(dot(n,normalize(sun+v)),0.),48.);
 c*=mix(1.,.34+.74*d+.1*max(-n.y,0.),shade); c+=h*shine*(1.-c*.5); o=vec4(min(c,1.)*op,op); }`
/** Where the light comes from: above, a little to the left, and from the viewer's side. */
const SUN = [-0.42, -0.62, -0.66]
const MODES: BlendMode[] = [
  'normal',
  'add',
  'screen',
  'multiply',
  'overlay',
  'softLight',
  'hardLight',
  'lighten',
  'darken',
  'colorDodge',
  'colorBurn',
  'difference',
  'exclusion',
  'subtract',
  'hue',
  'saturation',
  'color',
  'luminosity',
]
const BLEND = `uniform sampler2D top,mt; uniform float md,op,mm; 
vec3 sl(vec3 c,float l){ float d=l-dot(c,vec3(.3,.59,.11)); c+=d; float L=dot(c,vec3(.3,.59,.11)),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)); if(n<0.) c=L+(c-L)*L/(L-n+1e-5); if(x>1.) c=L+(c-L)*(1.-L)/(x-L+1e-5); return c; }
float st(vec3 c){ return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)); }
vec3 ss(vec3 c,float s){ float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)); return x>n?(c-n)*s/(x-n):vec3(0); }
float LL(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
vec3 bl(vec3 b,vec3 t,int m){
 if(m==1) return min(b+t,1.); if(m==2) return b+t-b*t; if(m==3) return b*t; if(m==4) return mix(2.*b*t,1.-2.*(1.-b)*(1.-t),step(.5,b));
 if(m==5){ vec3 d=mix(((16.*b-12.)*b+4.)*b,sqrt(b),step(.25,b)); return mix(b-(1.-2.*t)*b*(1.-b),b+(2.*t-1.)*(d-b),step(.5,t)); }
 if(m==6) return mix(2.*b*t,1.-2.*(1.-b)*(1.-t),step(.5,t)); if(m==7) return max(b,t); if(m==8) return min(b,t);
 if(m==9) return min(b/max(1.-t,1e-4),1.); if(m==10) return 1.-min((1.-b)/max(t,1e-4),1.); if(m==11) return abs(b-t); if(m==12) return b+t-2.*b*t; if(m==13) return max(b-t,0.);
 if(m==14) return sl(ss(t,st(b)),LL(b)); if(m==15) return sl(ss(b,st(t)),LL(b)); if(m==16) return sl(t,LL(b)); if(m==17) return sl(b,LL(t)); return t; }
void main(){ vec4 b=textureLod(tex,uv,0.),t=textureLod(top,uv,0.); if(mm>.5){ vec4 m=textureLod(mt,uv,0.); float k=mm<2.5?m.a:luma(m.rgb); if(mm>1.5&&mm<2.5||mm>3.5) k=1.-k; t*=k; } t*=op;
 vec3 B=un(b).rgb,T=min(un(t).rgb,1.); vec3 c=bl(B,T,int(md+.5)); o=vec4((1.-t.a)*b.rgb+t.a*((1.-b.a)*T+b.a*c), t.a+b.a*(1.-t.a)); }`

export interface FrameOpts {
  scale: number
  samples: number
  bg?: boolean
  ignoreFx?: boolean
  /** turn the frame into NV12 video data and fetch that in the background; see Renderer.take */ nv12?: boolean
  /** leave the canvas alone, when nobody is looking at it */ dark?: boolean
}
/** Pixels on their way back from the graphics card. */
export interface Grab {
  b: WebGLBuffer
  sync: WebGLSync | null
  n: number
}
/** Lets everything else run for a moment. Unlike a timer it isn't slowed down when the window is behind others. */
const chan = typeof MessageChannel === 'undefined' ? null : new MessageChannel(),
  due: (() => void)[] = []
if (chan) chan.port1.onmessage = () => due.shift()?.()
export const breathe = () =>
  new Promise<void>(r => {
    if (!chan) return void setTimeout(r)
    due.push(r)
    chan.port2.postMessage(0)
  })
interface Src {
  tex: Tex
  w: number
  h: number
  own: RT | null
}
interface Need {
  key: string
  run: () => Promise<Frame | null>
}

const zoomOf = (w: number) => w * 1.3889
/** The camera as it's being moved by hand right now, before any of it is kept. Only the preview ever sets this, and only while it records. */
export const live: { cam: { id: string; pos: number[]; poi: number[]; zoom: number; roll: number } | null } = { cam: null }
/** Where a camera is, and what it looks at. One with `arc` swings around between its keyframes. */
export function camPose(l: Layer, lt: number, w: number): { pos: number[]; poi: number[]; zoom: number; roll: number } {
  if (live.cam?.id === l.id) return live.cam
  const poi = vec(l.p.poi, lt),
    out = { pos: vec(l.p.pos, lt), poi, zoom: num(l.p.zoom, lt, zoomOf(w)), roll: num(l.p.roll, lt) },
    k = l.p.pos.k
  if (!l.arc || !k || k.length < 2) return out
  const i = keyBefore(k, lt)
  if (i < 0 || i >= k.length - 1 || k[i].hold) return out
  const turn = (q: number) => {
      const p = vec({ v: k[q].v }, 0),
        o = vec(l.p.poi, k[q].t),
        d = p.map((v, n) => v - o[n]),
        r = Math.hypot(...d) || 1
      return [Math.atan2(d[0], -d[2]), Math.asin(Math.max(-1, Math.min(1, d[1] / r))), r]
    },
    a = turn(i),
    b = turn(i + 1),
    u = bezier(k[i].e, (lt - k[i].t) / (k[i + 1].t - k[i].t)),
    yaw = a[0] + (((((b[0] - a[0] + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI) * u,
    tip = a[1] + (b[1] - a[1]) * u,
    r = Math.exp(Math.log(a[2]) + (Math.log(b[2]) - Math.log(a[2])) * u)
  out.pos = [poi[0] + r * Math.sin(yaw) * Math.cos(tip), poi[1] + r * Math.sin(tip), poi[2] - r * Math.cos(yaw) * Math.cos(tip)]
  return out
}
/** Camera view-projection for a comp at time t (falls back to a 50 mm-style default camera). */
export function cameraAt(c: Comp, t: number): { vp: M4; view: M4; zoom: number; ap: number; focus: number } {
  const cam = c.layers.find(l => l.type === 'camera' && l.visible && t >= l.in && t < l.out)
  if (!cam) {
    const z = zoomOf(c.w),
      view = lookAt([c.w / 2, c.h / 2, -z], [c.w / 2, c.h / 2, 0], 0)
    return { vp: mul(perspective(z, c.w, c.h), view), view, zoom: z, ap: 0, focus: z }
  }
  const lt = t - cam.start,
    at = camPose(cam, lt, c.w),
    z = at.zoom
  let { pos, poi } = at
  if (cam.parent) {
    const m = worldMatrix(c, cam.parent, t)
    pos = apply(m, pos[0], pos[1], pos[2]).slice(0, 3)
    poi = apply(m, poi[0], poi[1], poi[2]).slice(0, 3)
  }
  const view = lookAt(pos, poi, at.roll)
  return { vp: mul(perspective(z, c.w, c.h), view), view, zoom: z, ap: num(cam.p.aperture, lt), focus: num(cam.p.focus, lt, z) }
}
export function localMatrix(l: Layer, t: number): M4 {
  const lt = t - l.start,
    p = l.p,
    pos = vec(p.pos, lt),
    an = vec(p.anchor, lt),
    sc = vec(p.scale, lt, [100, 100, 100])
  let m = translate(pos[0], pos[1], l.threeD ? (pos[2] ?? 0) : 0)
  m = mul(m, rotZ(num(p.rot, lt)))
  if (l.threeD) m = mul(mul(m, rotY(num(p.rotY, lt))), rotX(num(p.rotX, lt)))
  m = mul(m, scaling(sc[0] / 100, sc[1] / 100, l.threeD ? (sc[2] ?? 100) / 100 : 1))
  return mul(m, translate(-an[0], -an[1], l.threeD ? -(an[2] ?? 0) : 0))
}
export function worldMatrix(c: Comp, id: string, t: number, depth = 0): M4 {
  const l = c.layers.find(x => x.id === id)
  if (!l || depth > 32) return ident()
  const m = localMatrix(l, t)
  return l.parent ? mul(worldMatrix(c, l.parent, t, depth + 1), m) : m
}
export function layerSize(p: Project, c: Comp, l: Layer): [number, number] {
  if (l.asset) {
    const a = p.assets[l.asset]
    if (a) return [a.w || c.w, a.h || c.h]
  }
  if (l.comp) {
    const k = p.comps[l.comp]
    if (k) return [k.w, k.h]
  }
  return l.size ?? [c.w, c.h]
}
/** Layer pixels -> clip space (y down). */
export function layerMVP(c: Comp, l: Layer, t: number): M4 {
  const w = worldMatrix(c, l.id, t)
  return mul(l.threeD ? cameraAt(c, t).vp : ortho(c.w, c.h), w)
}
/** Layer pixel -> comp pixel. */
export function project(c: Comp, m: M4, x: number, y: number): [number, number] | null {
  const q = apply(m, x, y)
  return q[3] <= 0 ? null : [((q[0] / q[3] + 1) / 2) * c.w, ((q[1] / q[3] + 1) / 2) * c.h]
}

/** The outline of a solid on the picture, in comp pixels: the corners of the box around it, and nothing when part of it is behind the camera. */
export function outline(c: Comp, l: Layer, t: number): [number, number][] | null {
  if (!l.mesh) return null
  const m = layerMVP(c, l, t),
    [w, h, d] = l.mesh.dims,
    p: [number, number][] = []
  for (const x of [0, w])
    for (const y of [0, h])
      for (const z of [-d / 2, d / 2]) {
        const q = apply(m, x, y, z)
        if (q[3] <= 1) return null
        p.push([((q[0] / q[3] + 1) / 2) * c.w, ((q[1] / q[3] + 1) / 2) * c.h])
      }
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (s: [number, number][]) => {
    const o: [number, number][] = []
    for (const q of s) {
      while (
        o.length > 1 &&
        (o.at(-1)![0] - o.at(-2)![0]) * (q[1] - o.at(-2)![1]) - (o.at(-1)![1] - o.at(-2)![1]) * (q[0] - o.at(-2)![0]) <= 0
      )
        o.pop()
      o.push(q)
    }
    return o.slice(0, -1)
  }
  return [...half(p), ...half([...p].reverse())]
}
/** Video sizes are kept to multiples of four pixels. */
export const four = (x: number) => Math.max(4, Math.round(x / 4) * 4)
const RASTER_TYPES = new Set(['text', 'shape'])
export class Renderer {
  g: GL
  fp: FrameProvider
  busy: Promise<unknown> = Promise.resolve()
  private frames = new Map<string, Frame>()
  private rasters = new Map<string, { sig: unknown; tex: Tex; used: number }>()
  private o!: FrameOpts
  private p!: Project
  missing = new Set<string>()
  private solids = new Map<string, { s: Solid; geo: Geo; tex: Tex[]; used: number }>()
  private models = new Map<string, Promise<Geo>>()
  constructor(
    public canvas: OffscreenCanvas | HTMLCanvasElement,
    maxDim = 1920,
    budget?: number,
  ) {
    this.g = new GL(canvas)
    this.fp = new FrameProvider(this.g, maxDim, budget)
  }

  /** Render one frame of a comp to the canvas. Calls queue up; they never overlap. */
  render(p: Project, compId: string, t: number, o: FrameOpts): Promise<void> {
    const run = this.busy.then(() => this.go(p, compId, t, o))
    this.busy = run.catch(() => {})
    return run
  }
  private spare: WebGLBuffer[] = []
  /** Frames asked for with `nv12`, oldest first. */
  grabs: Grab[] = []
  /** The oldest of them, once it has arrived. */
  async take(out: Uint8Array): Promise<void> {
    const q = this.grabs.shift(),
      gl = this.g.gl
    if (!q) return
    if (q.sync) {
      for (const end = performance.now() + 20000; performance.now() < end && !gl.isContextLost();) {
        const s = gl.clientWaitSync(q.sync, 0, 0)
        if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED || s === gl.WAIT_FAILED) break
        await breathe()
      }
      gl.deleteSync(q.sync)
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, q.b)
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out, 0, q.n)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    this.spare.push(q.b)
  }
  private async go(p: Project, compId: string, t: number, o: FrameOpts) {
    const c = p.comps[compId]
    if (!c) return
    this.p = p
    this.o = o
    this.missing.clear()
    const g = this.g,
      W = o.nv12 ? four(c.w * o.scale) : Math.round(c.w * o.scale),
      H = o.nv12 ? four(c.h * o.scale) : Math.round(c.h * o.scale)
    if (g.canvas.width !== W || g.canvas.height !== H) {
      g.canvas.width = W
      g.canvas.height = H
    }
    const mark = this.fp.clock
    const needs = new Map<string, Need>()
    this.collect(c, t, '', needs, 0)
    for (const n of needs.values()) {
      const f = await n.run().catch(e => {
        console.warn(e)
        return null
      })
      if (f) this.frames.set(n.key, f)
    }
    const r = this.comp(c, t, '', o.bg !== false)
    // textures are top-down, the canvas is bottom-up
    if (!o.dark) g.pass(`void main(){ o=textureLod(tex,vec2(uv.x,1.-uv.y),0.); }`, { tex: r }, null)
    if (o.nv12) {
      const y = g.rt(W / 4, H * 1.5),
        gl = g.gl,
        n = W * H * 1.5
      g.pass(NV12, { tex: r, sz: [W, H] }, y)
      // reading straight away would make the graphics card and the processor wait for each other on every frame
      const b = this.spare.pop() ?? gl.createBuffer()!
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b)
      gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ)
      gl.readPixels(0, 0, W / 4, H * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, 0)
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      this.grabs.push({ b, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), n })
      gl.flush()
      g.free(y)
    }
    g.free(r)
    for (const f of this.frames.values()) g.free(f.free)
    this.frames.clear()
    this.fp.trim(mark + 1)
    g.gc()
    for (const [k, v] of this.solids)
      if (v.used < g.tick - 300) {
        g.dropSolid(v.s)
        v.tex.forEach(t => g.del(t))
        this.solids.delete(k)
        this.models.delete(k)
      }
    if (this.rasters.size > 60)
      for (const [k, v] of this.rasters)
        if (v.used < g.tick - 200) {
          g.del(v.tex)
          this.rasters.delete(k)
        }
  }

  private fxOf(l: Layer) {
    return l.fx && !this.o.ignoreFx ? l.effects.filter(e => e.on) : []
  }
  private live(c: Comp, l: Layer, t: number) {
    return t >= l.in - 1e-6 && t < l.out - 1e-6 && l.type !== 'audio' && l.type !== 'null' && l.type !== 'camera'
  }
  private shown(c: Comp, t: number) {
    const solo = c.layers.some(l => l.solo),
      list = c.layers.filter(l => (solo ? l.solo : l.visible) && this.live(c, l, t))
    return list.flatMap(l => {
      const n = l.fx && !this.o.ignoreFx && l.effects.some(e => e.tr === 'out') ? behind(c, l, t) : null
      return n && !list.includes(n) ? [l, n] : [l]
    })
  }
  /** Times to draw this layer at: itself, preceded by echoes. */
  private instances(l: Layer, t: number): { t: number; a: number }[] {
    const e = this.fxOf(l).find(x => x.type === 'echo')
    if (!e) return [{ t, a: 1 }]
    const lt = t - l.start,
      n = Math.round(num(e.p.count, lt)),
      d = num(e.p.delay, lt),
      f = num(e.p.fade, lt),
      o = []
    for (let i = n; i > 0; i--) if (t - i * d >= l.in) o.push({ t: t - i * d, a: Math.pow(f, i) })
    return [...o, { t, a: 1 }]
  }
  private srcT(l: Layer, t: number, dur: number) {
    t = Math.max(t, (l as Partial<Early>).hold ?? t)
    const e = this.fxOf(l).find(x => x.type === 'poster')
    if (e) {
      const f = Math.max(1, num(e.p.fps, t - l.start))
      t = Math.max(l.in, Math.floor((t - l.in) * f + 1e-4) / f + l.in)
    }
    return sourceTime(l, t, dur)
  }
  private collect(c: Comp, t: number, path: string, out: Map<string, Need>, depth: number) {
    if (depth > 8) return
    const list = this.shown(c, t),
      extra = list.map(l => l.matte && c.layers.find(x => x.id === l.matte!.layer)).filter((l): l is Layer => !!l && this.live(c, l, t))
    for (const l of new Set([...list, ...extra]))
      for (const i of this.instances(l, t)) {
        const key = `${path}/${l.id}@${i.t.toFixed(5)}`
        if (l.asset) {
          const a = this.p.assets[l.asset]
          if (!a || !available(a)) {
            if (a && !isSpot(a)) this.missing.add(a.id)
            continue
          }
          out.set(key, {
            key,
            run:
              a.kind === 'image' ? () => this.fp.image(a) : () => this.fp.video(a, this.srcT(l, i.t, a.dur), l.interp, path + '/' + l.id),
          })
        } else if (l.mesh) {
          const m = l.mesh
          for (const id of new Set(Object.values(m.pics ?? {}))) {
            const a = this.p.assets[id]
            if (!a || !available(a)) {
              if (a && !isSpot(a)) this.missing.add(id)
              continue
            }
            // a video on a side starts over when it ends
            const at = a.dur > 0 ? Math.max(0, i.t - l.start) % a.dur : 0
            out.set(`${key}#${id}`, {
              key: `${key}#${id}`,
              run: a.kind === 'image' ? () => this.fp.image(a) : () => this.fp.video(a, at, 'none', `${path}/${l.id}#${id}`),
            })
          }
          const f = m.file ? this.p.assets[m.file] : undefined
          if (f && !available(f)) this.missing.add(f.id)
          else if (f && !this.solids.has('file:' + f.id))
            out.set('file:' + f.id, {
              key: 'file:' + f.id,
              run: async () => {
                let g = this.models.get('file:' + f.id)
                if (!g) {
                  g = assetBlob(f)
                    .then(b => readModel(b, f.name))
                    .then(r => r.geo)
                  this.models.set('file:' + f.id, g)
                }
                const geo = await g
                this.solids.set('file:' + f.id, {
                  s: this.g.solid(geo.v),
                  geo,
                  tex: (geo.pics ?? []).map(b => this.g.upload(b, b.width, b.height)),
                  used: this.g.tick,
                })
                return null
              },
            })
        } else if (l.comp) {
          const k = this.p.comps[l.comp]
          if (k) this.collect(k, Math.min(this.srcT(l, i.t, k.dur), k.dur - 1e-4), key, out, depth + 1)
        }
      }
  }

  private comp(c: Comp, t: number, path: string, bg: boolean, depth = 0): RT {
    const g = this.g,
      s = this.o.scale
    let A = g.rt(c.w * s, c.h * s)
    g.clear(A, bg ? [...c.bg, 1] : [0, 0, 0, 0])
    if (depth > 8) return A
    const list = this.shown(c, t).reverse(),
      cam = cameraAt(c, t)
    for (let i = 0; i < list.length;) {
      let j = i + 1
      if (list[i].threeD) while (j < list.length && list[j].threeD && list[j].type !== 'adjust') j++
      let run = list.slice(i, j)
      if (run.length > 1) {
        const z = new Map(
          run.map(l => {
            const [w, h] = layerSize(this.p, c, l),
              m = mul(cam.view, worldMatrix(c, l.id, t))
            return [l.id, apply(m, w / 2, h / 2)[2]]
          }),
        )
        run = run
          .map((l, k) => ({ l, k }))
          .sort((a, b) => z.get(b.l.id)! - z.get(a.l.id)! || a.k - b.k)
          .map(x => x.l)
      }
      // solids, and the flat layers between them, are in one space: what's nearer hides what's behind it
      for (let k = 0; k < run.length;) {
        let n = k
        while (n < run.length && this.joins(c, run[n], t)) n++
        if (n > k && run.slice(k, n).some(l => l.type === 'mesh')) {
          A = this.space(c, run.slice(k, n), t, A, path, depth)
          k = n
        } else A = this.layer(c, run[k++], t, A, path, depth)
      }
      i = j
    }
    return A
  }

  /** Whether a layer can share a 3D scene with others. Ones that mix with what's behind them are laid on top instead. */
  private joins(c: Comp, l: Layer, t: number) {
    if (!l.threeD || l.matte || l.blend !== 'normal' || l.type === 'adjust') return false
    return l.type !== 'mesh' || (!this.fxOf(l).length && !l.masks.length && this.dof(c, l, t) < 0.5)
  }
  private space(c: Comp, ls: Layer[], t: number, A: RT, path: string, depth: number): RT {
    const g = this.g,
      sh = c.shutter / 360 / c.fps,
      far =
        this.o.samples > 1 && g.hdrOk
          ? Math.max(
              0,
              ...ls
                .filter(l => l.motionBlur)
                .map(l => {
                  const [w, h] = layerSize(this.p, c, l)
                  return this.moves(c, l, t, sh, { w, h } as Src)
                }),
            )
          : 0,
      N = !far ? 1 : Math.min(this.o.samples, Math.max(4, Math.ceil(far * 0.8) + 2)),
      flat = ls.flatMap(l =>
        l.type === 'mesh'
          ? [{ l, t, a: 1, src: null as Src | null }]
          : this.instances(l, t).map(i => ({ l, ...i, src: this.source(c, l, i.t, path, depth) })),
      ),
      acc = N > 1 ? g.rt(A.w, A.h, true, true) : null
    let out = A
    for (let i = 0; i < N; i++) {
      const off = N > 1 ? ((i + 0.5) / N - 0.5) * sh : 0,
        ready = flat.map(x => {
          if (!x.src) return null
          const tt = x.t + (x.l.motionBlur ? off : 0),
            m = layerMVP(c, x.l, tt)
          return { m, F: this.effects(c, x.l, x.src, tt, this.disp(c, m, x.src), this.dof(c, x.l, x.t)) }
        }),
        d = g.deep(A.w, A.h)
      g.quad(DRAW, { tex: A, mvp: FULL, rect: [0, 0, 1, 1], edge: 1, op: 1 }, d, 'over')
      g.depth(true)
      flat.forEach((x, k) => {
        if (x.l.type === 'mesh') return this.solid(c, x.l, x.t, x.l.motionBlur ? off : 0, d, path)
        const r = ready[k]
        if (!r) return
        const op = Math.max(0, Math.min(1, num(x.l.p.opacity, x.t - x.l.start, 100) / 100)) * x.a,
          [ex, ey] = r.F.ext
        if (op > 0)
          g.quad(
            CUT,
            {
              tex: r.F.tex,
              mvp: mul(r.m, scaling(x.src!.w, x.src!.h)),
              rect: [0.5 - ex / 2, 0.5 - ey / 2, 0.5 + ex / 2, 0.5 + ey / 2],
              edge: r.F.edge,
              op,
            },
            d,
            'over',
          )
      })
      g.depth(false)
      for (const r of ready) g.free(r?.F.own)
      const n = g.rt(A.w, A.h)
      g.flat(d, n)
      if (acc) {
        g.quad(DRAW, { tex: n, mvp: FULL, rect: [0, 0, 1, 1], edge: 1, op: 1 / N }, acc, 'add')
        g.free(n)
      } else out = n
    }
    for (const x of flat) g.free(x.src?.own)
    if (acc) {
      out = g.rt(A.w, A.h)
      g.pass(COPY, { tex: acc }, out)
      g.free(acc)
    }
    g.free(A)
    return out
  }
  /** Draws a solid where the camera sees it. Needs a target that knows depth. */
  private solid(c: Comp, l: Layer, t: number, off: number, to: { f: WebGLFramebuffer; w: number; h: number }, path: string) {
    const g = this.g,
      m = l.mesh!,
      lt = t - l.start,
      op = Math.max(0, Math.min(1, num(l.p.opacity, lt, 100) / 100)),
      key = m.file ? 'file:' + m.file : JSON.stringify([m.kind, m.dims, m.paths])
    if (op <= 0) return
    let e = this.solids.get(key)
    if (!e) {
      if (m.file) return
      const geo = solid(m)
      e = { s: g.solid(geo.v), geo, tex: [], used: g.tick }
      this.solids.set(key, e)
    }
    e.used = g.tick
    const cam = cameraAt(c, t + off),
      w = mul(worldMatrix(c, l.id, t + off), translate(m.dims[0] / 2, m.dims[1] / 2, 0)),
      v = cam.view,
      fill = vec(l.p.fill, lt, [1, 1, 1]),
      base = {
        mvp: mul(cam.vp, w),
        mv: mul(v, w),
        size: m.file ? m.dims : [1, 1, 1],
        sun: [0, 1, 2].map(i => v[i] * SUN[0] + v[4 + i] * SUN[1] + v[8 + i] * SUN[2]),
        op,
        shade: num(l.p.shade, lt, 60) / 100,
        shine: num(l.p.shine, lt, 20) / 100,
      }
    for (const p of e.geo.parts) {
      const id = picOf(m, p.slot),
        a = id ? this.p.assets[id] : undefined,
        f = id ? this.frames.get(`${path}/${l.id}@${t.toFixed(5)}#${id}`) : undefined
      let tex: Tex | undefined = f?.tex,
        own: RT | null = null,
        fit = [1, 1]
      if (!tex && a) {
        g.depth(false)
        tex = own = this.stand(a)
        g.depth(true)
      }
      if (tex && p.ratio) {
        const r = p.ratio / (f ? f.w / f.h : a!.w / Math.max(1, a!.h) || 1)
        fit = r > 1 ? [1, 1 / r] : [r, 1]
      }
      if (!tex && p.pic !== undefined) tex = e.tex[p.pic]
      const tint = p.color && !a ? fill.slice(0, 3).map((x, i) => x * p.color![i]) : fill.slice(0, 3)
      // without a picture `tex` still has to point at something that isn't being drawn on
      g.tris(SOLID, { ...base, fill: tint, fit, has: !!tex, ...(tex ? { tex } : {}) }, e.s, p.from, p.n, to)
      g.free(own)
    }
  }
  /** What's shown for a clip that isn't here: a soft color for a spot that waits for one, stripes for a lost file. */
  private stand(a: Asset): RT {
    const g = this.g
    if (isSpot(a)) {
      const r = g.rt(32, 32),
        n = Object.keys(this.p.assets).indexOf(a.id) % 5
      g.pass(
        `uniform vec3 a,b; void main(){ o=vec4(mix(a,b,uv.x*.4+uv.y*.6),1.); }`,
        {
          a: [
            [0.2, 0.24, 0.36],
            [0.33, 0.2, 0.33],
            [0.16, 0.3, 0.32],
            [0.36, 0.25, 0.18],
            [0.24, 0.2, 0.4],
          ][n],
          b: [
            [0.09, 0.1, 0.16],
            [0.13, 0.08, 0.14],
            [0.06, 0.12, 0.13],
            [0.15, 0.1, 0.07],
            [0.1, 0.08, 0.17],
          ][n],
        },
        r,
      )
      return r
    }
    const r = g.rt(16, 16)
    g.pass(`void main(){ float k=step(.5,fract((uv.x+uv.y)*4.)); o=vec4(mix(vec3(.16,.05,.08),vec3(.42,.1,.16),k),1.); }`, {}, r)
    return r
  }

  private source(c: Comp, l: Layer, t: number, path: string, depth: number): Src | null {
    const g = this.g,
      s = this.o.scale,
      [w, h] = layerSize(this.p, c, l),
      key = `${path}/${l.id}@${t.toFixed(5)}`
    if (l.asset) {
      const f = this.frames.get(key)
      if (f) return { tex: f.tex, w, h, own: null }
      const a = this.p.assets[l.asset],
        r = a ? this.stand(a) : g.rt(16, 16, false, true)
      return { tex: r, w, h, own: r }
    }
    if (l.mesh) {
      const d = g.deep(c.w * s, c.h * s),
        r = g.rt(c.w * s, c.h * s)
      g.depth(true)
      this.solid(c, { ...l, p: { ...l.p, opacity: { v: 100 } } }, t, 0, d, path)
      g.depth(false)
      g.flat(d, r)
      return { tex: r, w: c.w, h: c.h, own: r }
    }
    if (l.comp) {
      const k = this.p.comps[l.comp]
      if (!k) return null
      const st = Math.min(this.srcT(l, t, k.dur), k.dur - 1e-4)
      if (st < 0) return null
      const r = this.comp(k, st, key, false, depth + 1)
      return { tex: r, w, h, own: r }
    }
    if (l.type === 'solid') {
      const r = g.rt(4, 4),
        q = vec(l.p.fill, t - l.start, [1, 1, 1])
      g.clear(r, [q[0], q[1], q[2], 1])
      return { tex: r, w, h, own: r }
    }
    if (RASTER_TYPES.has(l.type)) {
      const lt = t - l.start,
        sc = vec(l.p.scale, lt, [100, 100]),
        k = Math.min(
          3,
          s * Math.max(1, Math.min(3, Math.ceil(Math.max(Math.abs(sc[0]), Math.abs(sc[1])) / 100))),
          4096 / Math.max(c.w, c.h),
        )
      const moving =
        l.type === 'text' &&
        l.text &&
        ((l.text.animIn !== 'None' && t - l.in < l.text.animInDur) || (l.text.animOut !== 'None' && l.out - t < l.text.animOutDur))
      const vals = Object.keys(l.p)
        .filter(n => !XFORM.has(n))
        .map(n => JSON.stringify(evalProp(l.p[n], lt)))
        .join()
      const sig = `${k}|${c.w}x${c.h}|${moving ? t : l.text ? litKey(l, lt) : ''}|${vals}|${JSON.stringify(l.text ?? l.shape)}|${fontRev}|${plusRev()}`
      const old = this.rasters.get(path + l.id)
      if (old && old.sig === sig) {
        old.used = g.tick
        return { tex: old.tex, w, h, own: null }
      }
      const { c: cv, x } = canvas(c.w * k, c.h * k)
      l.type === 'text' ? drawText(x, l, c, t, k) : drawShape(x, l, c, t, k)
      const tex = g.upload(cv, cv.width, cv.height, old?.tex)
      this.rasters.set(path + l.id, { sig, tex, used: g.tick })
      return { tex, w, h, own: null }
    }
    return null
  }

  /** Masks and effects, in the layer's own pixels. */
  private effects(
    c: Comp,
    l: Layer,
    src: Src,
    t: number,
    disp: number,
    dof = 0,
    exact = false,
  ): { tex: Tex; own: RT | null; ext: [number, number]; edge: number } {
    const g = this.g,
      list = this.fxOf(l).filter(e => RUN[e.type] || canDraw(e.type)),
      masks = l.masks.length > 0
    if (!list.length && !masks && dof < 0.5) return { tex: src.tex, own: null, ext: [1, 1], edge: 0 }
    const lt = t - l.start
    // text and shapes may be rasterised above 1:1, so let their effects run at that detail too
    const top = Math.max(1, src.tex.w / src.w)
    let q = exact ? disp : ([0.125, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2, 3].find(x => x >= disp * 0.98) ?? 3)
    if (!exact) q = Math.min(q, top, 4096 / Math.max(src.w, src.h))
    const ctx: FxCtx = { g, w: src.w, h: src.h, s: q, t: lt, tin: t - l.in, ct: t, ext: [1, 1], edge: 0 }
    let cur = g.rt(src.w * q, src.h * q)
    const mc = masks ? drawMasks(l, src.w, src.h, t, Math.min(q, 1)) : null
    if (mc) {
      const mt = g.upload(mc, mc.width, mc.height)
      g.pass(`uniform sampler2D m; void main(){ o=textureLod(tex,uv,0.)*textureLod(m,uv,0.).a; }`, { tex: src.tex, m: mt }, cur)
      g.del(mt)
    } else g.pass(COPY, { tex: src.tex }, cur)
    const step = (n: Tex) => {
      if (n !== cur) {
        g.free(cur)
        cur = n as RT
      }
    }
    for (const e of list) step(RUN[e.type] ? RUN[e.type](ctx, cur, params(e, lt)) : drawPlus(e.type, ctx, cur, params(e, lt)))
    if (dof >= 0.5) step(blur(ctx, cur, dof * q, dof * q, 0))
    return { tex: cur, own: cur, ext: ctx.ext, edge: ctx.edge }
  }

  private layer(c: Comp, l: Layer, t: number, A: RT, path: string, depth: number): RT {
    const g = this.g,
      s = this.o.scale
    if (l.type === 'adjust') return this.adjust(c, l, t, A)
    const inst = this.instances(l, t)
    let mt: RT | null = null,
      mode = 0
    if (l.matte) {
      const m = c.layers.find(x => x.id === l.matte!.layer)
      mt = g.rt(A.w, A.h, false, true)
      mode = { alpha: 1, alphaInv: 2, luma: 3, lumaInv: 4 }[l.matte.mode]
      if (m && this.live(c, m, t)) mt = this.layer(c, { ...m, matte: undefined, blend: 'normal' }, t, mt, path, depth)
    }
    const sh = c.shutter / 360 / c.fps
    let T: RT | null = null
    const solidly = l.type === 'mesh' // drawn as the whole picture already
    const direct = l.blend === 'normal' && !mt
    if (!direct) T = g.rt(A.w, A.h, false, true)
    for (const it of inst) {
      const src = this.source(c, l, it.t, path, depth)
      if (!src) continue
      const op = Math.max(0, Math.min(1, num(l.p.opacity, it.t - l.start, 100) / 100)) * it.a
      if (op > 0) {
        const far = l.motionBlur && this.o.samples > 1 && !solidly ? this.moves(c, l, it.t, sh, src) : 0
        // a short move looks the same with fewer in-between pictures
        const N = !far ? 1 : Math.min(this.o.samples, Math.max(4, Math.ceil(far * 0.8) + 2))
        const fxMove = N > 1 && this.fxOf(l).some(e => FX[e.type]?.moves || Object.values(e.p).some(animated))
        const dst = T ?? A
        let F: ReturnType<Renderer['effects']> | null = null
        const acc = N > 1 ? g.rt(A.w, A.h, true, true) : null
        for (let i = 0; i < N; i++) {
          const tt = N > 1 ? it.t + ((i + 0.5) / N - 0.5) * sh : it.t
          const m = solidly ? ortho(c.w, c.h) : layerMVP(c, l, tt)
          if (!F || fxMove) {
            if (F) g.free(F.own)
            F = this.effects(c, l, src, tt, this.disp(c, m, src), this.dof(c, l, it.t))
          }
          const [ex, ey] = F.ext,
            rect = [0.5 - ex / 2, 0.5 - ey / 2, 0.5 + ex / 2, 0.5 + ey / 2]
          g.quad(
            DRAW,
            { tex: F.tex, mvp: mul(m, scaling(src.w, src.h)), rect, edge: F.edge, op: acc ? 1 / N : op },
            acc ?? dst,
            acc ? 'add' : 'over',
          )
        }
        if (F) g.free(F.own)
        if (acc) {
          g.quad(DRAW, { tex: acc, mvp: FULL, rect: [0, 0, 1, 1], edge: 1, op }, dst, 'over')
          g.free(acc)
        }
      }
      g.free(src.own)
    }
    if (T) {
      const n = g.rt(A.w, A.h)
      g.pass(BLEND, { tex: A, top: T, mt: mt ?? T, mm: mode, md: MODES.indexOf(l.blend), op: 1 }, n)
      g.free(A, T, mt)
      A = n
    }
    void s
    return A
  }
  private adjust(c: Comp, l: Layer, t: number, A: RT): RT {
    const g = this.g,
      lt = t - l.start,
      op = num(l.p.opacity, lt, 100) / 100,
      list = this.fxOf(l)
    if (op <= 0 || !list.length) return A
    const N =
        l.motionBlur && this.o.samples > 1 && list.some(e => FX[e.type]?.moves || Object.values(e.p).some(animated)) ? this.o.samples : 1,
      sh = c.shutter / 360 / c.fps
    const bare = { ...l, masks: [] },
      acc = N > 1 ? g.rt(A.w, A.h, true, true) : null
    let res: Tex = A
    for (let i = 0; i < N; i++) {
      const tt = N > 1 ? t + ((i + 0.5) / N - 0.5) * sh : t
      const F = this.effects(c, bare, { tex: A, w: c.w, h: c.h, own: null }, tt, this.o.scale, 0, true)
      if (acc) {
        g.quad(DRAW, { tex: F.tex, mvp: FULL, rect: [0, 0, 1, 1], edge: 1, op: 1 / N }, acc, 'add')
        g.free(F.own)
      } else res = F.tex
    }
    if (acc) res = acc
    const mc = l.masks.length ? drawMasks(l, c.w, c.h, t, this.o.scale) : null,
      mk = mc ? g.upload(mc, mc.width, mc.height) : null
    const n = g.rt(A.w, A.h)
    if (l.blend !== 'normal') {
      const q = g.rt(A.w, A.h)
      g.pass(
        `uniform sampler2D m; uniform float h; void main(){ o=textureLod(tex,uv,0.)*(h>.5?textureLod(m,uv,0.).a:1.); }`,
        { tex: res, m: mk ?? A, h: !!mk },
        q,
      )
      g.pass(BLEND, { tex: A, top: q, mt: q, mm: 0, md: MODES.indexOf(l.blend), op }, n)
      g.free(q)
    } else
      g.pass(
        `uniform sampler2D b,m; uniform float op,h; void main(){ float k=op*(h>.5?textureLod(m,uv,0.).a:1.); o=mix(textureLod(tex,uv,0.),textureLod(b,uv,0.),k); }`,
        { tex: A, b: res, m: mk ?? A, h: !!mk, op },
        n,
      )
    g.del(mk)
    if (res !== A) g.free(res)
    g.free(A)
    return n
  }
  /** How far a layer moves while the shutter is open, in pixels of the picture. 0 when it's too little to see. */
  private moves(c: Comp, l: Layer, t: number, sh: number, src: Src): number {
    if (this.fxOf(l).some(e => FX[e.type]?.moves || Object.values(e.p).some(animated))) return Infinity
    let far = 0,
      old: ([number, number] | null)[] = []
    // looked at in a few steps, so a shake that comes back to where it started still counts
    for (let i = 0; i <= 4; i++) {
      const m = layerMVP(c, l, t + sh * (i / 4 - 0.5)),
        now = [
          [0, 0],
          [src.w, 0],
          [0, src.h],
          [src.w, src.h],
        ].map(([x, y]) => project(c, m, x, y))
      if (i)
        far +=
          Math.max(
            ...now.map((p, k) => {
              const q = old[k]
              return p && q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : 0
            }),
          ) * this.o.scale
      old = now
    }
    return far > 0.4 ? far : 0
  }
  /** On-screen pixels per layer pixel, to pick an effect buffer size. */
  private disp(c: Comp, m: M4, src: Src) {
    const o = project(c, m, src.w / 2, src.h / 2),
      x = project(c, m, src.w / 2 + 10, src.h / 2),
      y = project(c, m, src.w / 2, src.h / 2 + 10)
    if (!o || !x || !y) return this.o.scale
    return (Math.max(Math.hypot(x[0] - o[0], x[1] - o[1]), Math.hypot(y[0] - o[0], y[1] - o[1])) / 10) * this.o.scale
  }
  private dof(c: Comp, l: Layer, t: number) {
    if (!l.threeD) return 0
    const cam = cameraAt(c, t)
    if (cam.ap <= 0) return 0
    const [w, h] = layerSize(this.p, c, l),
      z = apply(mul(cam.view, worldMatrix(c, l.id, t)), w / 2, h / 2)[2]
    return z > 1 ? Math.min(200, (cam.ap * Math.abs(z - cam.focus)) / z) : 0
  }
  forget(asset: string) {
    this.fp.flush(asset)
    this.models.delete('file:' + asset)
  }
  dispose() {
    this.fp.dispose()
    this.g.dispose()
  }
}
/** BT.709 limited range, which every player and social app reads the same way. Four bytes per output pixel. */
const NV12 = `uniform vec2 sz; const vec3 K=vec3(.2126,.7152,.0722);
float Y(vec2 p){ return (16.+219.*dot(textureLod(tex,(p+.5)/sz,0.).rgb,K))/255.; }
vec2 C(vec2 p){ vec3 c=textureLod(tex,(p+1.)/sz,0.).rgb; float y=dot(c,K); return (128.+224.*vec2((c.b-y)/1.8556,(c.r-y)/1.5748))/255.; }
void main(){ vec2 q=floor(gl_FragCoord.xy); float x=q.x*4.; if(q.y<sz.y) o=vec4(Y(vec2(x,q.y)),Y(vec2(x+1.,q.y)),Y(vec2(x+2.,q.y)),Y(vec2(x+3.,q.y))); else { float y=(q.y-sz.y)*2.; o=vec4(C(vec2(x,y)),C(vec2(x+2.,y))); } }`
const FULL = ortho(1, 1)
const XFORM = new Set(['pos', 'anchor', 'scale', 'rot', 'rotX', 'rotY', 'opacity'])
let fontRev = 0
export const bumpFonts = () => {
  fontRev++
}
function params(e: Effect, lt: number): P {
  const o: P = {}
  for (const d of FX[e.type].params) o[d.id] = e.p[d.id] ? evalProp(e.p[d.id], lt) : d.def
  return o
}
