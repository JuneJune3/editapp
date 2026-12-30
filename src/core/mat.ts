/** Column-major 4x4 matrices. */
export type M4 = Float32Array
export const ident = (): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
export function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
export const translate = (x: number, y: number, z = 0) => {
  const m = ident()
  m[12] = x
  m[13] = y
  m[14] = z
  return m
}
export const scaling = (x: number, y: number, z = 1) => {
  const m = ident()
  m[0] = x
  m[5] = y
  m[10] = z
  return m
}
const D = Math.PI / 180
export function rotX(d: number) {
  const m = ident(),
    c = Math.cos(d * D),
    s = Math.sin(d * D)
  m[5] = c
  m[6] = s
  m[9] = -s
  m[10] = c
  return m
}
export function rotY(d: number) {
  const m = ident(),
    c = Math.cos(d * D),
    s = Math.sin(d * D)
  m[0] = c
  m[2] = -s
  m[8] = s
  m[10] = c
  return m
}
export function rotZ(d: number) {
  const m = ident(),
    c = Math.cos(d * D),
    s = Math.sin(d * D)
  m[0] = c
  m[1] = s
  m[4] = -s
  m[5] = c
  return m
}
export const apply = (m: M4, x: number, y: number, z = 0): [number, number, number, number] => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
  m[3] * x + m[7] * y + m[11] * z + m[15],
]
export function invert(m: M4): M4 | null {
  const a = Array.from(m),
    inv = Array.from(ident())
  for (let i = 0; i < 4; i++) {
    let p = i
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[i * 4 + r]) > Math.abs(a[i * 4 + p])) p = r
    if (Math.abs(a[i * 4 + p]) < 1e-12) return null
    for (let c = 0; c < 4; c++) {
      ;[a[c * 4 + i], a[c * 4 + p]] = [a[c * 4 + p], a[c * 4 + i]]
      ;[inv[c * 4 + i], inv[c * 4 + p]] = [inv[c * 4 + p], inv[c * 4 + i]]
    }
    const d = a[i * 4 + i]
    for (let c = 0; c < 4; c++) {
      a[c * 4 + i] /= d
      inv[c * 4 + i] /= d
    }
    for (let r = 0; r < 4; r++)
      if (r !== i) {
        const f = a[i * 4 + r]
        for (let c = 0; c < 4; c++) {
          a[c * 4 + r] -= f * a[c * 4 + i]
          inv[c * 4 + r] -= f * inv[c * 4 + i]
        }
      }
  }
  return new Float32Array(inv)
}
/** Camera view: world point -> camera space, y down, z forward. */
export function lookAt(pos: number[], poi: number[], roll: number): M4 {
  const n = (v: number[]) => {
    const l = Math.hypot(...v) || 1
    return v.map(x => x / l)
  }
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const f = n([poi[0] - pos[0], poi[1] - pos[1], poi[2] - pos[2]])
  const up = Math.abs(f[1]) > 0.999 ? [0, 0, f[1] > 0 ? -1 : 1] : [0, 1, 0]
  const r = n(cross(up, f)),
    d = cross(f, r)
  const m = new Float32Array([r[0], d[0], f[0], 0, r[1], d[1], f[1], 0, r[2], d[2], f[2], 0, 0, 0, 0, 1])
  return mul(rotZ(-roll), mul(m, translate(-pos[0], -pos[1], -pos[2])))
}
export function perspective(zoom: number, w: number, h: number): M4 {
  // clip.x = 2*zoom*x/w, clip.w = z ; near plane 1px, far 1e5
  const n = 1,
    f = 1e5,
    m = new Float32Array(16)
  m[0] = (2 * zoom) / w
  m[5] = (2 * zoom) / h
  m[10] = (f + n) / (f - n)
  m[11] = 1
  m[14] = (-2 * f * n) / (f - n)
  return m
}
export const ortho = (w: number, h: number): M4 => {
  const m = ident()
  m[0] = 2 / w
  m[5] = 2 / h
  m[10] = 0
  m[12] = -1
  m[13] = -1
  return m
}
