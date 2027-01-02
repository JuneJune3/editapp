import type { Geo, Part } from './mesh'

/** Files with a 3D model in them that can be opened. */
export const isModel = (name: string) => /\.(glb|gltf|obj|stl)$/i.test(name)
export const MODEL_FILES = '.glb,.gltf,.obj,.stl'
const MOST = 500_000
const bad = (why: string): never => {
  throw new Error(why)
}
const tooBig = () => bad('That model has too much detail to move smoothly. Try one with fewer than 500,000 triangles.')

/** Collects triangles, then fits them into a box from -0.5 to 0.5. */
class Mesh {
  v: number[] = []
  parts: Part[] = []
  pics: ImageBitmap[] = []
  begin(color?: number[], pic?: number) {
    this.parts.push({ from: this.v.length / 8, n: 0, slot: 0, ratio: 0, color, pic })
  }
  tri(p: number[][], n: (number[] | null)[], uv: number[][]) {
    if (this.v.length > MOST * 24) tooBig()
    const a = [0, 1, 2].map(i => p[1][i] - p[0][i]),
      b = [0, 1, 2].map(i => p[2][i] - p[0][i]),
      f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
      l = Math.hypot(...f) || 1
    for (let i = 0; i < 3; i++) {
      const m = n[i] ?? f.map(x => x / l)
      this.v.push(p[i][0], p[i][1], p[i][2], m[0], m[1], m[2], uv[i]?.[0] ?? 0.5, uv[i]?.[1] ?? 0.5)
    }
    this.parts.at(-1)!.n += 3
  }
  done(): { geo: Geo; size: [number, number, number] } {
    const v = this.v,
      lo = [1e30, 1e30, 1e30],
      hi = [-1e30, -1e30, -1e30]
    for (let i = 0; i < v.length; i += 8)
      for (let k = 0; k < 3; k++) {
        if (!Number.isFinite(v[i + k])) bad('That model file is damaged.')
        lo[k] = Math.min(lo[k], v[i + k])
        hi[k] = Math.max(hi[k], v[i + k])
      }
    if (!v.length) bad('There’s nothing to show in that model file.')
    const long = Math.max(...hi.map((h, k) => h - lo[k])) || 1,
      size = hi.map((h, k) => Math.max(h - lo[k], long * 1e-3)) as [number, number, number]
    for (let i = 0; i < v.length; i += 8)
      for (let k = 0; k < 3; k++) {
        v[i + k] = (v[i + k] - (lo[k] + hi[k]) / 2) / size[k]
        v[i + 3 + k] *= size[k] / long
      }
    return {
      geo: { v: new Float32Array(v), parts: this.parts.filter(p => p.n), pics: this.pics },
      size: size.map(x => x / long) as [number, number, number],
    }
  }
}

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
type Get = (i: number) => number[]
async function gltf(buf: ArrayBuffer, name: string) {
  let json: any, bin: Uint8Array | undefined
  const dv = new DataView(buf)
  if (buf.byteLength > 20 && dv.getUint32(0, true) === 0x46546c67) {
    for (let at = 12; at + 8 <= buf.byteLength;) {
      const n = dv.getUint32(at, true),
        kind = dv.getUint32(at + 4, true)
      if (at + 8 + n > buf.byteLength) bad('That model file is damaged.')
      const part = new Uint8Array(buf, at + 8, n)
      if (kind === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(part))
      else if (kind === 0x004e4942) bin ??= part
      at += 8 + n
    }
  } else json = JSON.parse(new TextDecoder().decode(buf))
  if (!json?.meshes) bad(`There’s no 3D model in “${name}”.`)
  const need: string[] = json.extensionsRequired ?? []
  if (need.some(x => /draco|meshopt|basisu/i.test(x)))
    bad('That model is squeezed in a way EditApp can’t open yet. Save it again without compression and it will work.')
  const from = (uri: string) => {
    const m = /^data:[^,]*;base64,(.*)$/s.exec(uri)
    if (!m) bad('That model keeps its parts in other files. Save it as a .glb, which has everything in one.')
    return Uint8Array.from(atob(m![1]), c => c.charCodeAt(0))
  }
  const buffers: Uint8Array[] = (json.buffers ?? []).map((b: any) => (b.uri ? from(b.uri) : (bin ?? bad('That model file is damaged.')))),
    view = (i: number) => {
      const w = json.bufferViews[i],
        b = buffers[w.buffer]
      return { b: b.subarray(w.byteOffset ?? 0, (w.byteOffset ?? 0) + w.byteLength), stride: w.byteStride as number | undefined }
    }
  const read = (i: number): { n: number; get: Get } => {
    const a = json.accessors[i],
      k = SIZE[a.type],
      bytes = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType]
    if (a.sparse) bad('That model is saved in a way EditApp can’t open yet. Save it again as a plain .glb.')
    if (a.bufferView === undefined) return { n: a.count, get: () => Array(k).fill(0) }
    const { b, stride } = view(a.bufferView),
      d = new DataView(b.buffer, b.byteOffset, b.byteLength),
      step = stride || k * bytes,
      off = a.byteOffset ?? 0
    if (off + step * (a.count - 1) + k * bytes > b.byteLength) bad('That model file is damaged.')
    const one = (o: number) => {
      switch (a.componentType) {
        case 5126:
          return d.getFloat32(o, true)
        case 5125:
          return d.getUint32(o, true)
        case 5123:
          return d.getUint16(o, true) / (a.normalized ? 65535 : 1)
        case 5122:
          return d.getInt16(o, true) / (a.normalized ? 32767 : 1)
        case 5121:
          return d.getUint8(o) / (a.normalized ? 255 : 1)
        default:
          return d.getInt8(o) / (a.normalized ? 127 : 1)
      }
    }
    return { n: a.count, get: q => Array.from({ length: k }, (_, j) => one(off + q * step + j * bytes)) }
  }
  const m = new Mesh(),
    pics = new Map<number, number>()
  const picture = async (tex: any): Promise<number | undefined> => {
    const src = json.textures?.[tex?.index]?.source
    if (src === undefined) return
    if (pics.has(src)) return pics.get(src)
    const im = json.images[src],
      data = im.uri ? from(im.uri) : view(im.bufferView).b
    try {
      const b = new Blob([data as BlobPart], { type: im.mimeType }),
        full = await createImageBitmap(b),
        k = Math.min(1, 2048 / Math.max(full.width, full.height))
      let out = full
      if (k < 1) {
        out = await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k) })
        full.close()
      }
      m.pics.push(out)
      pics.set(src, m.pics.length - 1)
      return m.pics.length - 1
    } catch {
      return
    }
  }
  const mul = (a: number[], b: number[]) => {
      const o = Array(16).fill(0)
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
      return o
    },
    local = (n: any): number[] => {
      if (n.matrix) return n.matrix
      const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1],
        s = n.scale ?? [1, 1, 1],
        t = n.translation ?? [0, 0, 0]
      return [
        (1 - 2 * (y * y + z * z)) * s[0],
        2 * (x * y + z * w) * s[0],
        2 * (x * z - y * w) * s[0],
        0,
        2 * (x * y - z * w) * s[1],
        (1 - 2 * (x * x + z * z)) * s[1],
        2 * (y * z + x * w) * s[1],
        0,
        2 * (x * z + y * w) * s[2],
        2 * (y * z - x * w) * s[2],
        (1 - 2 * (x * x + y * y)) * s[2],
        0,
        ...t,
        1,
      ]
    },
    walk = async (i: number, M: number[], deep: number) => {
      const n = json.nodes[i]
      if (deep > 60) bad('That model file is damaged.')
      const W = mul(M, local(n))
      // y goes up in these files and down here, and they look the other way
      const P = (p: number[]) => [
          W[0] * p[0] + W[4] * p[1] + W[8] * p[2] + W[12],
          -(W[1] * p[0] + W[5] * p[1] + W[9] * p[2] + W[13]),
          -(W[2] * p[0] + W[6] * p[1] + W[10] * p[2] + W[14]),
        ],
        // lengths along each axis, so squashed parts still catch the light the right way
        L = [0, 4, 8].map(k => W[k] ** 2 + W[k + 1] ** 2 + W[k + 2] ** 2 || 1),
        N = (q: number[]) => {
          const r = [q[0] / L[0], q[1] / L[1], q[2] / L[2]],
            o = [
              W[0] * r[0] + W[4] * r[1] + W[8] * r[2],
              -(W[1] * r[0] + W[5] * r[1] + W[9] * r[2]),
              -(W[2] * r[0] + W[6] * r[1] + W[10] * r[2]),
            ],
            l = Math.hypot(...o) || 1
          return o.map(x => x / l)
        }
      for (const g of n.mesh === undefined ? [] : json.meshes[n.mesh].primitives) {
        const mode = g.mode ?? 4
        if (mode < 4 || g.attributes?.POSITION === undefined) continue
        const pos = read(g.attributes.POSITION),
          nor = g.attributes.NORMAL === undefined ? null : read(g.attributes.NORMAL),
          uv = g.attributes.TEXCOORD_0 === undefined ? null : read(g.attributes.TEXCOORD_0),
          ix = g.indices === undefined ? null : read(g.indices),
          count = ix ? ix.n : pos.n,
          id = (k: number) => (ix ? ix.get(k)[0] : k),
          mat = json.materials?.[g.material],
          pbr = mat?.pbrMetallicRoughness,
          old = mat?.extensions?.KHR_materials_pbrSpecularGlossiness,
          // colors in these files are for light, not for a screen
          col = (pbr?.baseColorFactor ?? old?.diffuseFactor ?? [1, 1, 1]).slice(0, 3).map((x: number) => Math.pow(Math.max(0, x), 1 / 2.2))
        if (count > MOST * 3) tooBig()
        m.begin(col, uv ? await picture(pbr?.baseColorTexture ?? old?.diffuseTexture) : undefined)
        const add = (a: number, b: number, c: number) => {
          const t = [id(a), id(b), id(c)]
          if (t.some(x => x >= pos.n)) bad('That model file is damaged.')
          m.tri(
            t.map(x => P(pos.get(x))),
            t.map(x => (nor ? N(nor.get(x)) : null)),
            uv ? t.map(x => uv.get(x)) : [],
          )
        }
        if (mode === 4) for (let k = 0; k + 2 < count; k += 3) add(k, k + 1, k + 2)
        else if (mode === 5) for (let k = 0; k + 2 < count; k++) k % 2 ? add(k + 1, k, k + 2) : add(k, k + 1, k + 2)
        else for (let k = 1; k + 1 < count; k++) add(0, k, k + 1)
      }
      for (const c of n.children ?? []) await walk(c, W, deep + 1)
    }
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    kids = new Set((json.nodes ?? []).flatMap((n: any) => n.children ?? [])),
    roots: number[] =
      json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_: any, i: number) => i).filter((i: number) => !kids.has(i))
  for (const r of roots) await walk(r, I, 0)
  return m.done()
}
function obj(text: string) {
  const m = new Mesh(),
    V: number[][] = [],
    T: number[][] = [],
    N: number[][] = []
  m.begin()
  for (const line of text.split(/\r?\n/)) {
    const [k, ...r] = line.trim().split(/\s+/)
    if (k === 'v') V.push([+r[0], -r[1], -r[2]])
    else if (k === 'vt') T.push([+r[0], 1 - +(r[1] ?? 0)])
    else if (k === 'vn') N.push([+r[0], -r[1], -r[2]])
    else if (k === 'f') {
      const c = r.map(x => x.split('/').map((y, i) => (y ? (+y < 0 ? [V, T, N][i].length + +y : +y - 1) : -1)))
      if (c.some(x => !V[x[0]])) bad('That model file is damaged.')
      for (let i = 1; i + 1 < c.length; i++) {
        const t = [c[0], c[i], c[i + 1]]
        m.tri(
          t.map(x => V[x[0]]),
          t.map(x => N[x[2]] ?? null),
          t.map(x => T[x[1]]),
        )
      }
    }
  }
  return m.done()
}
function stl(buf: ArrayBuffer) {
  const m = new Mesh(),
    d = new DataView(buf),
    n = buf.byteLength > 84 ? d.getUint32(80, true) : 0,
    flip = (p: number[]) => [p[0], -p[2], p[1]]
  m.begin()
  if (n && buf.byteLength >= 84 + n * 50) {
    if (n > MOST) tooBig()
    for (let i = 0; i < n; i++) {
      const at = (k: number) => flip([0, 4, 8].map(o => d.getFloat32(84 + i * 50 + 12 + k * 12 + o, true)))
      m.tri([at(0), at(1), at(2)], [null, null, null], [])
    }
  } else {
    const q = [...new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map(x => flip([+x[1], +x[2], +x[3]]))
    for (let i = 0; i + 2 < q.length; i += 3) m.tri([q[i], q[i + 1], q[i + 2]], [null, null, null], [])
  }
  return m.done()
}
export async function readModel(b: Blob, name: string): Promise<{ geo: Geo; size: [number, number, number] }> {
  if (b.size > 150 << 20) bad('That model file is over 150 MB, which is too big to move smoothly.')
  const buf = await b.arrayBuffer()
  try {
    return /\.obj$/i.test(name) ? obj(new TextDecoder().decode(buf)) : /\.stl$/i.test(name) ? stl(buf) : await gltf(buf, name)
  } catch (e) {
    // our own messages read well, the machine's don't
    if (e instanceof Error && e.constructor === Error) throw e
    return bad('That model file couldn’t be opened. It may be damaged.')
  }
}
