import type { RT, Tex } from '../engine/gl'
import type { Gpu, Rect } from './gpu'
import { Surface } from './surface'

/** Moving, turning and bending pictures. Matrices are 3x3, row by row. Points are document pixels. */
export type Quad = number[] // tl, tr, br, bl as x,y pairs
export type M3 = [number, number, number, number, number, number, number, number, number]
export function mulM(a: number[], b: number[]): M3 {
  const o = [] as number[]
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c])
  return o as M3
}
export function invM(m: number[]): M3 {
  const [a, b, c, d, e, f, g, h, i] = m,
    A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g,
    D = a * A + b * B + c * C || 1e-12
  return [
    A / D,
    (c * h - b * i) / D,
    (b * f - c * e) / D,
    B / D,
    (a * i - c * g) / D,
    (c * d - a * f) / D,
    C / D,
    (b * g - a * h) / D,
    (a * e - b * d) / D,
  ]
}
export const mapM = (m: number[], x: number, y: number): [number, number] => {
  const w = m[6] * x + m[7] * y + m[8] || 1e-12
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}
/** The view change that takes a w by h picture onto four corners. */
export function toQuad(w: number, h: number, q: Quad): M3 {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q,
    dx1 = x1 - x2,
    dx2 = x3 - x2,
    dx3 = x0 - x1 + x2 - x3,
    dy1 = y1 - y2,
    dy2 = y3 - y2,
    dy3 = y0 - y1 + y2 - y3,
    D = dx1 * dy2 - dx2 * dy1 || 1e-9
  const g = (dx3 * dy2 - dx2 * dy3) / D,
    k = (dx1 * dy3 - dx3 * dy1) / D
  return mulM(
    [x1 - x0 + g * x1, x3 - x0 + k * x3, x0, y1 - y0 + g * y1, y3 - y0 + k * y3, y0, g, k, 1],
    [1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1],
  )
}
export const quadToQuad = (a: Quad, b: Quad) => mulM(toQuad(1, 1, b), invM(toQuad(1, 1, a)))
export const boxQuad = (r: Rect): Quad => [r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]]
export const quadBox = (q: number[]): Rect => {
  let r: Rect = [1e9, 1e9, -1e9, -1e9]
  for (let i = 0; i < q.length; i += 2) r = [Math.min(r[0], q[i]), Math.min(r[1], q[i + 1]), Math.max(r[2], q[i]), Math.max(r[3], q[i + 1])]
  return r
}
export const mapQuad = (m: number[], q: number[]) => {
  const o: number[] = []
  for (let i = 0; i < q.length; i += 2) o.push(...mapM(m, q[i], q[i + 1]))
  return o
}
export const roundOut = (r: Rect, p = 1): Rect => [Math.floor(r[0]) - p, Math.floor(r[1]) - p, Math.ceil(r[2]) + p, Math.ceil(r[3]) + p]
export type Interp = 'bicubic' | 'bilinear' | 'nearest'
const SAMP = `uniform float ip; vec4 at(ivec2 q){ ivec2 z=textureSize(tex,0); if(q.x<0||q.y<0||q.x>=z.x||q.y>=z.y) return vec4(0); return texelFetch(tex,q,0); }
vec4 lin(vec2 p){ p-=.5; ivec2 i=ivec2(floor(p)); vec2 f=p-vec2(i); return mix(mix(at(i),at(i+ivec2(1,0)),f.x),mix(at(i+ivec2(0,1)),at(i+ivec2(1,1)),f.x),f.y); }
vec4 cw(float x){ float a=-.5,b=x*x,c=b*x; return vec4(a*x-2.*a*b+a*c,1.-(a+3.)*b+(a+2.)*c,-a*x+(2.*a+3.)*b-(a+2.)*c,a*b-a*c); }
vec4 cub(vec2 p){ p-=.5; ivec2 i=ivec2(floor(p)); vec2 f=p-vec2(i); vec4 u=cw(f.x),v=cw(f.y),r=vec4(0); for(int y=0;y<4;y++) for(int x=0;x<4;x++) r+=at(i+ivec2(x-1,y-1))*u[x]*v[y]; r=clamp(r,0.,1.); return vec4(min(r.rgb,r.a),r.a); }
vec4 samp(vec2 p,vec2 dx,vec2 dy){ if(ip>1.5) return at(ivec2(floor(p))); float k=max(length(dx),length(dy)); if(k<=1.05) return ip>.5?lin(p):(fract(p.x)==.5&&fract(p.y)==.5?at(ivec2(p)):cub(p)); int n=int(min(8.,ceil(k))); vec4 r=vec4(0); for(int y=0;y<n;y++) for(int x=0;x<n;x++) r+=lin(p+dx*((float(x)+.5)/float(n)-.5)+dy*((float(y)+.5)/float(n)-.5)); return r/float(n*n); }`
const IP: Record<Interp, number> = { bicubic: 0, bilinear: 1, nearest: 2 }
/** Draw a premultiplied picture through a view change into a buffer covering `out`. */
export function drawQuad(gp: Gpu, src: Tex, m: number[], out: Rect, how: Interp = 'bicubic'): RT {
  const r = gp.g.rt(out[2] - out[0], out[3] - out[1]),
    I = invM(m)
  gp.g.pass(
    `${SAMP} uniform vec3 a0,a1,a2; uniform vec2 org; vec2 F(vec2 q){ vec3 v=vec3(q,1.); float w=dot(a2,v); return vec2(dot(a0,v),dot(a1,v))/w; }
void main(){ vec2 q=gl_FragCoord.xy+org,p=F(q),dx=F(q+vec2(.5,0))-F(q-vec2(.5,0)),dy=F(q+vec2(0,.5))-F(q-vec2(0,.5)); if(dot(a2,vec3(q,1.))<=0.){ o=vec4(0); return; }
 vec2 z=vec2(textureSize(tex,0)); vec2 mg=vec2(max(length(dx),length(dy))+2.); if(p.x<-mg.x||p.y<-mg.y||p.x>z.x+mg.x||p.y>z.y+mg.y){ o=vec4(0); return; } o=samp(p,dx,dy); }`,
    { tex: src, a0: I.slice(0, 3), a1: I.slice(3, 6), a2: I.slice(6), org: [out[0], out[1]], ip: IP[how] },
    r,
  )
  return r
}
const meshes = new WeakMap<Gpu, { p: WebGLProgram; vao: WebGLVertexArrayObject; vb: WebGLBuffer; ib: WebGLBuffer }>()
/** Draw a premultiplied picture stretched over a grid. `pos` holds (nx+1)*(ny+1) points in document pixels. */
export function drawMesh(gp: Gpu, src: Tex, pos: number[] | Float32Array, nx: number, ny: number, out: Rect, uvs?: Float32Array): RT {
  const gl = gp.gl,
    r = gp.g.rt(out[2] - out[0], out[3] - out[1], false, true)
  let e = meshes.get(gp)
  if (!e) {
    const mk = (t: number, s: string) => {
        const sh = gl.createShader(t)!
        gl.shaderSource(sh, s)
        gl.compileShader(sh)
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(sh))
        return sh
      },
      p = gl.createProgram()!
    gl.attachShader(
      p,
      mk(
        gl.VERTEX_SHADER,
        `#version 300 es\nlayout(location=0) in vec2 a; layout(location=1) in vec2 b; uniform vec4 r; out vec2 uv; void main(){ uv=b; vec2 q=(a-r.xy)/r.zw; gl_Position=vec4(q*2.-1.,0,1); }`,
      ),
    )
    gl.attachShader(
      p,
      mk(
        gl.FRAGMENT_SHADER,
        `#version 300 es\nprecision highp float; precision highp int; in vec2 uv; out vec4 o; uniform sampler2D tex; ${SAMP} void main(){ vec2 z=vec2(textureSize(tex,0)),p=uv*z; o=samp(p,dFdx(p),dFdy(p)); }`,
      ),
    )
    gl.linkProgram(p)
    const vao = gl.createVertexArray()!
    meshes.set(gp, (e = { p, vao, vb: gl.createBuffer()!, ib: gl.createBuffer()! }))
  }
  const vd = new Float32Array((nx + 1) * (ny + 1) * 4),
    id = new Uint32Array(nx * ny * 6)
  for (let y = 0, i = 0; y <= ny; y++)
    for (let x = 0; x <= nx; x++, i++) {
      vd[i * 4] = pos[i * 2]
      vd[i * 4 + 1] = pos[i * 2 + 1]
      vd[i * 4 + 2] = uvs ? uvs[i * 2] : x / nx
      vd[i * 4 + 3] = uvs ? uvs[i * 2 + 1] : y / ny
    }
  for (let y = 0, i = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const a = y * (nx + 1) + x,
        b = a + nx + 1
      id[i++] = a
      id[i++] = a + 1
      id[i++] = b
      id[i++] = a + 1
      id[i++] = b + 1
      id[i++] = b
    }
  gl.useProgram(e.p)
  gl.bindVertexArray(e.vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, e.vb)
  gl.bufferData(gl.ARRAY_BUFFER, vd, gl.STREAM_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e.ib)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, id, gl.STREAM_DRAW)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, src.t)
  gl.uniform1i(gl.getUniformLocation(e.p, 'tex'), 0)
  gl.uniform1f(gl.getUniformLocation(e.p, 'ip'), 0)
  gl.uniform4f(gl.getUniformLocation(e.p, 'r'), out[0], out[1], r.w, r.h)
  gl.bindFramebuffer(gl.FRAMEBUFFER, r.f)
  gl.viewport(0, 0, r.w, r.h)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.drawElements(gl.TRIANGLES, id.length, gl.UNSIGNED_INT, 0)
  gl.disable(gl.BLEND)
  gl.bindVertexArray(null)
  return r
}
/** A 4x4 net of handles (16 points) as a smooth surface: where u, v (0 to 1) lands. */
export function bezier(net: number[], u: number, v: number): [number, number] {
  const B = (t: number) => {
      const s = 1 - t
      return [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
    },
    a = B(u),
    b = B(v)
  let x = 0,
    y = 0
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const w = a[i] * b[j]
      x += net[(j * 4 + i) * 2] * w
      y += net[(j * 4 + i) * 2 + 1] * w
    }
  return [x, y]
}
export const netOf = (q: Quad) => {
  const m = toQuad(1, 1, q),
    o: number[] = []
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) o.push(...mapM(m, i / 3, j / 3))
  return o
}
export const netMesh = (net: number[], n = 24) => {
  const o: number[] = []
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) o.push(...bezier(net, x / n, y / n))
  return o
}
export const WARPS = [
  'none',
  'arc',
  'arclower',
  'arcupper',
  'arch',
  'bulge',
  'shelllower',
  'shellupper',
  'flag',
  'wave',
  'fish',
  'rise',
  'fisheye',
  'inflate',
  'squeeze',
  'twist',
] as const
export const WARP_NAMES: Record<string, string> = {
  none: 'None',
  arc: 'Arc',
  arclower: 'Arc Lower',
  arcupper: 'Arc Upper',
  arch: 'Arch',
  bulge: 'Bulge',
  shelllower: 'Shell Lower',
  shellupper: 'Shell Upper',
  flag: 'Flag',
  wave: 'Wave',
  fish: 'Fish',
  rise: 'Rise',
  fisheye: 'Fisheye',
  inflate: 'Inflate',
  squeeze: 'Squeeze',
  twist: 'Twist',
}
/** Ready-made bends, like the ones text can have. */
export function warpMesh(style: string, bend: number, hd: number, vd: number, r: Rect, n = 40): number[] {
  const w = r[2] - r[0],
    h = r[3] - r[1],
    b = bend / 100,
    o: number[] = []
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1,
        v = (j / n) * 2 - 1
      const S = Math.sin,
        P = Math.PI
      let x = u,
        y = v
      switch (style) {
        case 'arc': {
          if (Math.abs(b) > 0.001) {
            const th = ((b * P) / 2) * 1.0,
              R = (w / 2 / Math.sin(Math.min(P / 2, Math.abs(th)))) * Math.sign(b),
              a = u * Math.abs(th) * Math.sign(1),
              rr = R - (v * h) / 2
            x = ((S(a) * rr) / (w / 2)) * Math.sign(b)
            y = (R - Math.cos(a) * rr) / (h / 2) - 0
            if (b < 0) {
              x = (S(a) * Math.abs(rr)) / (w / 2)
            }
          }
          break
        }
        case 'arch':
          y = v - b * (1 - u * u) * (w / h > 1 ? 1 : 1)
          break
        case 'arclower':
          y = v + (b * (1 - u * u) * (v + 1)) / 2
          break
        case 'arcupper':
          y = v - (b * (1 - u * u) * (1 - v)) / 2
          break
        case 'bulge':
          y = v * (1 + b * (1 - u * u))
          break
        case 'shelllower':
          x = u * (1 + (b * 0.5 * (v + 1)) / 2)
          y = v + (b * 0.8 * (1 - u * u) * (v + 1)) / 2
          break
        case 'shellupper':
          x = u * (1 + (b * 0.5 * (1 - v)) / 2)
          y = v - (b * 0.8 * (1 - u * u) * (1 - v)) / 2
          break
        case 'flag':
          y = v - b * S(u * P) * 0.7
          break
        case 'wave':
          y = v - b * S(u * P + (v * P) / 2) * 0.55
          break
        case 'fish':
          y = v * (1 - b * S(u * P) * -0.6 * (u < 0.55 ? 1 : 1))
          break
        case 'rise':
          y = v - b * S((u * P) / 2)
          break
        case 'fisheye': {
          const d = Math.max(0, 1 - u * u) * Math.max(0, 1 - v * v)
          x = u * (1 + b * 0.7 * d)
          y = v * (1 + b * 0.7 * d)
          break
        }
        case 'inflate':
          x = u * (1 + b * 0.4 * (1 - v * v))
          y = v * (1 + b * 0.4 * (1 - u * u))
          break
        case 'squeeze':
          x = u * (1 - b * 0.4 * (1 - v * v))
          y = v * (1 + b * 0.4 * (1 - u * u))
          break
        case 'twist': {
          const a = ((b * P) / 2) * (1 - Math.min(1, Math.hypot(u, v) / 1.42)),
            c = Math.cos(a),
            s = S(a),
            U = (u * w) / h
          x = ((U * c - v * s) * h) / w
          y = U * s + v * c
        }
      }
      const kx = 1 + (hd / 100) * u * 0.8,
        ky = 1 + (vd / 100) * v * 0.8
      y *= kx
      x *= ky
      o.push(r[0] + ((x + 1) / 2) * w, r[1] + ((y + 1) / 2) * h)
    }
  return o
}
/** Send bytes (not multiplied by alpha) up as a premultiplied picture. */
export function upload(gp: Gpu, px: Uint8Array | Uint8ClampedArray, w: number, h: number): RT {
  const t = gp.tex1(w, h, gp.gl.RGBA8)
  gp.put(t, 0, 0, w, h, px, 4)
  const r = gp.g.rt(w, h)
  gp.g.pass(`void main(){ o=pm(texelFetch(tex,ivec2(gl_FragCoord.xy),0)); }`, { tex: t }, r)
  gp.g.del(t)
  return r
}
/** Read a premultiplied buffer back as plain bytes. */
export function download(gp: Gpu, t: RT): Uint8ClampedArray<ArrayBuffer> {
  const r = gp.g.rt(t.w, t.h)
  gp.g.pass(`void main(){ o=un(clamp(texelFetch(tex,ivec2(gl_FragCoord.xy),0),0.,1.)); }`, { tex: t }, r)
  const b = gp.readRT(r)
  gp.g.free(r)
  return b
}
export const surfUp = (gp: Gpu, s: Surface, r: Rect) =>
  upload(
    gp,
    s.ch === 4 ? s.read(r[0], r[1], r[2] - r[0], r[3] - r[1]) : gray4(s.read(r[0], r[1], r[2] - r[0], r[3] - r[1])),
    r[2] - r[0],
    r[3] - r[1],
  )
const gray4 = (a: Uint8ClampedArray) => {
  const o = new Uint8Array(a.length * 4)
  for (let i = 0; i < a.length; i++) {
    o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = a[i]
    o[i * 4 + 3] = 255
  }
  return o
}
