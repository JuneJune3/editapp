// Runs the photo filters in the browser, one at a time, and measures what comes out.
import { GL, type RT, type Tex } from '../src/engine/gl'
import { FILTERS, GROUPS, filter } from '../src/photo/filters'
import { defaults, type FCtx } from '../src/photo/filters/kit'

const cv = new OffscreenCanvas(16, 16),
  g = new GL(cv),
  pics: Record<string, Tex> = {},
  COPY = 'void main(){ o=textureLod(tex,uv,0.); }'
async function picture(name: string, url: string, size: number) {
  const b = await createImageBitmap(await (await fetch(url)).blob()),
    k = size / Math.max(b.width, b.height),
    w = Math.round(b.width * k),
    h = Math.round(b.height * k),
    c = new OffscreenCanvas(w, h),
    x = c.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(b, 0, 0, w, h)
  pics[name] = g.upload(c, w, h)
}
type Ask = {
  pic?: string
  mode?: 'def' | 'max' | 'min'
  p?: Record<string, any>
  hdr?: boolean
  path?: number[][]
  map?: string
  fg?: number[]
  bg?: number[]
  url?: boolean
  twice?: boolean
  bgcol?: string
  grow?: boolean
  vs?: string
}
function settings(id: string, mode: string, over: Record<string, any> = {}) {
  const f = filter(id)!,
    p = defaults(f.params)
  if (mode !== 'def')
    for (const q of f.params) {
      if (q.t === 'num') p[q.k] = mode === 'max' ? q.max : q.min
      else if (q.t === 'pick') p[q.k] = q.opts[mode === 'max' ? q.opts.length - 1 : 0][0]
      else if (q.t === 'bool') p[q.k] = mode === 'max'
      else if (q.t === 'angle') p[q.k] = mode === 'max' ? 217 : 0
      else if (q.t === 'point') p[q.k] = mode === 'max' ? [0.9, 0.15] : [0.1, 0.9]
      else if (q.t === 'seed') p[q.k] = mode === 'max' ? 98765 : 0
    }
  return { ...p, ...over }
}
/** Pixels as numbers, from 0 to 1 and beyond. */
function floats(r: RT): Float32Array {
  if (!r.hdr) return Float32Array.from(g.read(r), v => v / 255)
  const gl = g.gl,
    b = new Float32Array(r.w * r.h * 4)
  gl.bindFramebuffer(gl.FRAMEBUFFER, r.f)
  gl.readPixels(0, 0, r.w, r.h, gl.RGBA, gl.FLOAT, b)
  return b
}
const same = (a: Uint8Array, b: Uint8Array) => {
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]))
  return m
}
async function run(id: string, a: Ask = {}) {
  const f = filter(id)!,
    pic = pics[a.pic ?? 'room'] ?? null,
    p = settings(id, a.mode ?? 'def', a.p),
    size = pic ?? pics.room,
    gr = a.grow === false ? 0 : Math.min(40, Math.ceil(f.grow?.(p) ?? 0)),
    w = size.w + gr * 2,
    h = size.h + gr * 2,
    src = g.rt(w, h, !!a.hdr)
  g.pass(
    `uniform vec2 sz,of; uniform float e; void main(){ vec2 p=(uv*res-of)/sz; o=e>.5||p.x<0.||p.y<0.||p.x>1.||p.y>1.?vec4(0):textureLod(tex,p,0.); }`,
    { tex: size, sz: [size.w, size.h], of: [gr, gr], e: pic ? 0 : 1 },
    src,
  )
  const before = g.read8(src),
    c: FCtx = {
      g,
      w,
      h,
      x: -gr,
      y: -gr,
      dw: size.w,
      dh: size.h,
      fg: (a.fg ?? [0, 0, 0]) as any,
      bg: (a.bg ?? [1, 1, 1]) as any,
      map: a.map ? pics[a.map] : undefined,
      path: a.path,
    }
  const t0 = performance.now(),
    busy0 = g.pool.filter(r => r.busy).length
  let r: RT
  try {
    r = f.run(c, src, p)
  } catch (e) {
    g.pool.forEach(x => (x.busy = false))
    return { id, error: String((e as Error).message).slice(0, 900) }
  }
  g.gl.finish()
  const px = floats(r),
    ms = performance.now() - t0
  let nan = 0,
    over = 0,
    sum = 0,
    alpha = 0,
    diff = 0,
    lo = 9,
    hi = -9
  const now = g.read8(r)
  for (let i = 0; i < px.length; i += 4) {
    const A = px[i + 3]
    for (let k = 0; k < 4; k++) if (!Number.isFinite(px[i + k])) nan++
    const m = Math.max(px[i], px[i + 1], px[i + 2])
    if (m > A + 2.5 / 255 || A > 1.004 || Math.min(px[i], px[i + 1], px[i + 2], A) < -0.004) over++
    sum += px[i] + px[i + 1] + px[i + 2]
    alpha += A
    lo = Math.min(lo, m)
    hi = Math.max(hi, m)
    for (let k = 0; k < 4; k++) diff += Math.abs(now[i + k] - before[i + k])
  }
  const n = px.length / 4,
    out: Record<string, any> = {
      id,
      ms: Math.round(ms),
      size: r.w === w && r.h === h && r.hdr === src.hdr,
      nan,
      over,
      mean: sum / n / 3,
      alpha: alpha / n,
      range: hi - lo,
      diff: diff / n / 4 / 255,
      gl: g.gl.getError(),
      kept: same(before, g.read8(src)) === 0,
      own: r !== src,
      leaks: g.pool.filter(x => x.busy).length - busy0 - 1,
    }
  if (a.url) {
    const k = new OffscreenCanvas(size.w, size.h),
      x = k.getContext('2d')!
    if (out.alpha < 0.995) {
      for (let y = 0; y < size.h; y += 12)
        for (let z = 0; z < size.w; z += 12) {
          x.fillStyle = ((y + z) / 12) % 2 ? '#c9c9c9' : '#f2f2f2'
          x.fillRect(z, y, 12, 12)
        }
    }
    if (a.bgcol) {
      x.fillStyle = a.bgcol
      x.fillRect(0, 0, size.w, size.h)
    }
    const d = new OffscreenCanvas(w, h),
      im = new ImageData(w, h)
    for (let i = 0; i < now.length; i += 4) {
      const A = now[i + 3]
      for (let q = 0; q < 3; q++) im.data[i + q] = A ? (now[i + q] * 255) / A : 0
      im.data[i + 3] = A
    }
    d.getContext('2d')!.putImageData(im, 0, 0)
    x.drawImage(d, -gr, -gr)
    out.pic = k
  }
  if (a.vs) {
    const q = g.rt(w, h)
    g.pass(COPY, { tex: pics[a.vs] }, q)
    const b = g.read(q)
    g.free(q)
    let d = 0
    for (let i = 0; i < b.length; i++) d += Math.abs(b[i] - now[i])
    out.vs = d / b.length
  }
  if (a.twice) {
    const r2 = f.run(c, src, p)
    out.steady = same(now, g.read8(r2)) <= 1
    g.free(r2)
  }
  g.free(r, src)
  return out
}
declare module '../src/engine/gl' {
  interface GL {
    read8(r: RT): Uint8Array
  }
}
GL.prototype.read8 = function (r: RT) {
  if (!r.hdr) return this.read(r)
  const t = this.rt(r.w, r.h)
  this.pass(COPY, { tex: r }, t)
  const b = this.read(t)
  this.free(t)
  return b
}
/** A sheet of results with their names. */
async function sheet(asks: [string, Ask, string?][], cols = 5, cell = 380) {
  const rows = Math.ceil(asks.length / cols),
    c = new OffscreenCanvas(cols * cell, rows * (cell + 22)),
    x = c.getContext('2d')!,
    info: any[] = []
  x.fillStyle = '#222'
  x.fillRect(0, 0, c.width, c.height)
  x.font = '14px sans-serif'
  x.imageSmoothingQuality = 'high'
  for (const [i, [id, a, label]] of asks.entries()) {
    const r: any = await run(id, { ...a, url: true }),
      X = (i % cols) * cell,
      Y = Math.floor(i / cols) * (cell + 22)
    if (r.pic) {
      const k = Math.min((cell - 4) / r.pic.width, cell / r.pic.height)
      x.drawImage(r.pic, X, Y + 20, r.pic.width * k, r.pic.height * k)
      delete r.pic
    }
    x.fillStyle = r.error ? '#f66' : '#fff'
    x.fillText(label ?? `${filter(id)!.name} (${id})`, X + 4, Y + 15)
    info.push(r)
  }
  const b = await c.convertToBlob({ type: 'image/png' }),
    f = new Uint8Array(await b.arrayBuffer())
  let s = ''
  for (let i = 0; i < f.length; i += 32768) s += String.fromCharCode(...f.subarray(i, i + 32768))
  return { png: btoa(s), info }
}
const S = +(new URLSearchParams(location.search).get('size') ?? 480)
await Promise.all([
  picture('room', '/scripts/plates/room2.jpg', S),
  picture('shoe', '/scripts/plates/shoe.webp', S),
  ...['coffee', 'peaks', 'nightcar', 'balloons', 'city', 'snow', 'forest', 'headphones', 'concert', 'drive'].map(n =>
    picture(n, `/scripts/plates/${n}.jpg`, S),
  ),
  picture('bust', '/scripts/plates/bust.webp', S),
])
{
  // a picture with the color rims of a cheap lens
  const s = pics.peaks,
    r = g.rt(s.w, s.h)
  g.pass(
    'void main(){ vec2 d=uv-.5; o=vec4(textureLod(tex,.5+d*1.012,0.).r,textureLod(tex,uv,0.).g,textureLod(tex,.5+d*.991,0.).b,1.); }',
    { tex: s },
    r,
  )
  const b = g.read(r)
  g.free(r)
  const c = new OffscreenCanvas(s.w, s.h)
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(b), s.w, s.h), 0, 0)
  pics.fringe = g.upload(c, s.w, s.h)
}
for (const [n, w, h] of [
  ['tiny', 3, 2],
  ['dot', 1, 1],
  ['thin', 700, 5],
] as const) {
  const c = new OffscreenCanvas(w, h),
    x = c.getContext('2d')!
  x.fillStyle = '#c84'
  x.fillRect(0, 0, w, h)
  x.fillStyle = '#248'
  x.fillRect(0, 0, w / 2, h / 2)
  pics[n] = g.upload(c, w, h)
}
/** As on a graphics chip that can't draw into float buffers. */
const plain = (on: boolean) => {
    const gl = g.gl
    for (const r of g.pool) {
      gl.deleteFramebuffer(r.f)
      gl.deleteTexture(r.t)
    }
    g.pool = []
    g.hdrOk = !on && float
  },
  float = g.hdrOk
Object.assign(window, {
  fx: {
    run,
    plain,
    sheet,
    list: FILTERS.map(f => ({ id: f.id, name: f.name, group: f.group, makes: !!f.makes, gallery: !!f.gallery, params: f.params })),
    groups: GROUPS,
    hdrOk: g.hdrOk,
  },
  ready: true,
})
