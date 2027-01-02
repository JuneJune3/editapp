/** Thin WebGL2 layer: programs, pooled render targets, full-screen passes. Row 0 of every texture is the TOP. */
export interface Tex {
  t: WebGLTexture
  w: number
  h: number
}
export interface RT extends Tex {
  f: WebGLFramebuffer
  hdr: boolean
  busy: boolean
  used: number
}
/** Triangles that live on the graphics card. */
export interface Solid {
  a: WebGLVertexArrayObject
  b: WebGLBuffer
}
interface Deep {
  f: WebGLFramebuffer
  c: WebGLRenderbuffer
  z: WebGLRenderbuffer
  w: number
  h: number
  busy: boolean
  used: number
}
export type Uni = number | boolean | number[] | Float32Array | Tex
const VERT = `#version 300 es
layout(location=0) in vec2 a; out vec2 uv; void main(){ uv=a; gl_Position=vec4(a*2.-1.,0,1); }`
const QUAD = `#version 300 es
layout(location=0) in vec2 a; uniform mat4 mvp; uniform vec4 rect; out vec2 uv;
void main(){ vec2 p=mix(rect.xy,rect.zw,a); uv=p; gl_Position=mvp*vec4(p,0,1); }`

const MESH = `#version 300 es
layout(location=0) in vec3 a; layout(location=1) in vec3 n; layout(location=2) in vec2 t; uniform mat4 mvp,mv; uniform vec3 size; out vec2 uv; out vec3 nn,pp;
void main(){ uv=t; vec3 p=a*size; pp=(mv*vec4(p,1)).xyz; nn=mat3(transpose(inverse(mat3(mv))))*(n/size); gl_Position=mvp*vec4(p,1); }`

const HEAD = `#version 300 es
precision highp float; precision highp int;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform vec2 res; uniform float s; uniform float time;
#define PI 3.14159265359
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,r=0.; for(int i=0;i<4;i++){ r+=a*vn(p); p=p*2.03+17.; a*=.5; } return r; }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec4 un(vec4 c){ return c.a>1e-4?vec4(c.rgb/c.a,c.a):vec4(0); }
vec4 pm(vec4 c){ return vec4(c.rgb*c.a,c.a); }
// edge: 0 transparent, 1 clamp, 2 mirror, 3 repeat
vec4 se(sampler2D t, vec2 p, float e){
  if(e<.5){ vec2 px=fwidth(p)+1e-5; vec2 a=smoothstep(vec2(0),px,p)*smoothstep(vec2(0),px,1.-p); return textureLod(t,clamp(p,0.,1.),0.)*a.x*a.y; }
  if(e<1.5) return textureLod(t,clamp(p,0.,1.),0.);
  if(e<2.5){ vec2 q=mod(p,2.); return textureLod(t,mix(q,2.-q,step(1.,q)),0.); }
  return textureLod(t,fract(p),0.); }
vec3 rgb2hsl(vec3 c){ float M=max(c.r,max(c.g,c.b)),m=min(c.r,min(c.g,c.b)),d=M-m,l=(M+m)*.5,h=0.,q=0.;
  if(d>1e-5){ q=d/(1.-abs(2.*l-1.)+1e-5); h=M==c.r?mod((c.g-c.b)/d,6.):M==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.; h/=6.; } return vec3(h,clamp(q,0.,1.),l); }
vec3 hsl2rgb(vec3 c){ vec3 k=clamp(abs(mod(c.x*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); return c.z+c.y*(k-.5)*(1.-abs(2.*c.z-1.)); }
`
export class GL {
  gl: WebGL2RenderingContext
  hdrOk: boolean
  progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>()
  pool: RT[] = []
  tick = 0
  maxTex: number
  constructor(public canvas: OffscreenCanvas | HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext
    if (!gl) throw new Error('This computer’s graphics driver does not support WebGL 2.')
    this.gl = gl
    this.hdrOk = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
    gl.getExtension('OES_texture_float_linear')
    this.maxTex = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE))
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  }
  prog(frag: string, quad: boolean | 'mesh' = false) {
    const key = (quad === 'mesh' ? 'm' : quad ? 'q' : 'f') + frag
    let e = this.progs.get(key)
    if (e) return e
    const gl = this.gl,
      p = gl.createProgram()!
    for (const [type, src] of [
      [gl.VERTEX_SHADER, quad === 'mesh' ? MESH : quad ? QUAD : VERT],
      [gl.FRAGMENT_SHADER, HEAD + (quad === 'mesh' ? 'in vec3 nn, pp;\n' : '') + frag],
    ] as [number, string][]) {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error('Shader: ' + gl.getShaderInfoLog(sh) + '\n' + frag.slice(0, 200))
      gl.attachShader(p, sh)
    }
    gl.linkProgram(p)
    e = { p, u: new Map() }
    this.progs.set(key, e)
    return e
  }
  newTex(w: number, h: number, hdr = false): Tex {
    const gl = this.gl,
      t = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, hdr && this.hdrOk ? gl.RGBA16F : gl.RGBA8, w, h)
    this.params()
    return { t, w, h }
  }
  params() {
    const gl = this.gl
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  /** Borrow a render target. Contents are undefined unless clear is set. */
  rt(w: number, h: number, hdr = false, clear = false): RT {
    w = Math.max(1, Math.min(this.maxTex, Math.round(w)))
    h = Math.max(1, Math.min(this.maxTex, Math.round(h)))
    const gl = this.gl
    let r = this.pool.find(x => !x.busy && x.w === w && x.h === h && x.hdr === hdr)
    if (!r) {
      const t = this.newTex(w, h, hdr),
        f = gl.createFramebuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.t, 0)
      r = { ...t, f, hdr, busy: true, used: this.tick }
      this.pool.push(r)
    }
    r.busy = true
    r.used = this.tick
    if (clear) this.clear(r)
    return r
  }
  free(...ts: (Tex | null | undefined)[]) {
    for (const t of ts) if (t && 'f' in t) (t as RT).busy = false
  }
  /** Drop pooled targets nobody used for a while. */
  gc() {
    this.tick++
    if (this.tick % 30) return
    this.deeps = this.deeps.filter(d => {
      if (d.busy || this.tick - d.used < 90) return true
      this.gl.deleteFramebuffer(d.f)
      this.gl.deleteRenderbuffer(d.c)
      this.gl.deleteRenderbuffer(d.z)
      return false
    })
    this.pool = this.pool.filter(r => {
      if (r.busy || this.tick - r.used < 90) return true
      this.gl.deleteFramebuffer(r.f)
      this.gl.deleteTexture(r.t)
      return false
    })
  }
  clear(r: RT, c = [0, 0, 0, 0]) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.f)
    gl.clearColor(c[0], c[1], c[2], c[3])
    gl.clear(gl.COLOR_BUFFER_BIT)
  }
  private setup(e: { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }, u: Record<string, Uni>) {
    const gl = this.gl
    gl.useProgram(e.p)
    let unit = 0
    for (const k in u) {
      let loc = e.u.get(k)
      if (loc === undefined) {
        loc = gl.getUniformLocation(e.p, k)
        e.u.set(k, loc)
      }
      if (!loc) continue
      const v = u[k]
      if (typeof v === 'number') gl.uniform1f(loc, v)
      else if (typeof v === 'boolean') gl.uniform1f(loc, v ? 1 : 0)
      else if (v instanceof Float32Array && v.length === 16) gl.uniformMatrix4fv(loc, false, v)
      else if (Array.isArray(v)) {
        if (v.length === 2) gl.uniform2fv(loc, v)
        else if (v.length === 3) gl.uniform3fv(loc, v)
        else if (v.length === 4) gl.uniform4fv(loc, v)
        else if (v.length === 9) gl.uniformMatrix3fv(loc, false, v)
        else gl.uniform1fv(loc, v)
      } else {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, (v as Tex).t)
        gl.uniform1i(loc, unit++)
      }
    }
  }
  /** Full-screen pass into dst (null = canvas). */
  pass(frag: string, u: Record<string, Uni>, dst: RT | null) {
    const gl = this.gl
    this.setup(this.prog(frag), { res: dst ? [dst.w, dst.h] : [this.canvas.width, this.canvas.height], ...u })
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null)
    gl.viewport(0, 0, dst ? dst.w : this.canvas.width, dst ? dst.h : this.canvas.height)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  /** Transformed quad, premultiplied. mode: over = normal, add = accumulate. */
  quad(frag: string, u: Record<string, Uni>, dst: { f: WebGLFramebuffer; w: number; h: number }, mode: 'over' | 'add') {
    const gl = this.gl
    this.setup(this.prog(frag, true), u)
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f)
    gl.viewport(0, 0, dst.w, dst.h)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, mode === 'over' ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.disable(gl.BLEND)
  }
  /** Hand triangles to the graphics card: see Geo in core/mesh.ts. */
  solid(v: Float32Array): Solid {
    const gl = this.gl,
      a = gl.createVertexArray()!,
      b = gl.createBuffer()!
    gl.bindVertexArray(a)
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW)
    for (const [i, n, at] of [
      [0, 3, 0],
      [1, 3, 12],
      [2, 2, 24],
    ]) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at)
    }
    gl.bindVertexArray(null)
    return { a, b }
  }
  dropSolid(s: Solid) {
    this.gl.deleteVertexArray(s.a)
    this.gl.deleteBuffer(s.b)
  }
  tris(frag: string, u: Record<string, Uni>, s: Solid, from: number, n: number, dst: { f: WebGLFramebuffer; w: number; h: number }) {
    const gl = this.gl
    this.setup(this.prog(frag, 'mesh'), u)
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f)
    gl.viewport(0, 0, dst.w, dst.h)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(s.a)
    gl.drawArrays(gl.TRIANGLES, from, n)
    gl.bindVertexArray(null)
    gl.disable(gl.BLEND)
  }
  private deeps: Deep[] = []
  /** A target that knows what's in front of what, with smooth edges. Give it back with `flat`. */
  deep(w: number, h: number): Deep {
    const gl = this.gl
    w = Math.max(1, Math.min(this.maxTex, Math.round(w)))
    h = Math.max(1, Math.min(this.maxTex, Math.round(h)))
    let d = this.deeps.find(x => !x.busy && x.w === w && x.h === h)
    if (!d) {
      const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number),
        f = gl.createFramebuffer()!,
        c = gl.createRenderbuffer()!,
        z = gl.createRenderbuffer()!
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.bindRenderbuffer(gl.RENDERBUFFER, c)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA8, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c)
      gl.bindRenderbuffer(gl.RENDERBUFFER, z)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z)
      d = { f, c, z, w, h, busy: true, used: this.tick }
      this.deeps.push(d)
    }
    d.busy = true
    d.used = this.tick
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.f)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    return d
  }
  depth(on: boolean) {
    const gl = this.gl
    if (!on) return gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
  }
  flat(d: Deep, to: RT) {
    const gl = this.gl
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, d.f)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.f)
    gl.blitFramebuffer(0, 0, d.w, d.h, 0, 0, d.w, d.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    d.busy = false
  }
  upload(src: TexImageSource | OffscreenCanvas, w: number, h: number, into?: Tex): Tex {
    const gl = this.gl
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    let t = into
    if (!t || t.w !== w || t.h !== h) {
      if (t) gl.deleteTexture(t.t)
      t = this.newTex(w, h)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.t)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource)
    return t
  }
  del(t?: Tex | null) {
    if (t) this.gl.deleteTexture(t.t)
  }
  read(r: RT): Uint8Array {
    const gl = this.gl,
      b = new Uint8Array(r.w * r.h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.f)
    gl.readPixels(0, 0, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, b)
    return b
  }
  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
