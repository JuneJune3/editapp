import type { Blend, Doc, Layer } from '../types'
import { mkDoc, mkLayer } from '../doc'
import { Surface } from '../surface'

/** Opens layered .psd pictures: pixels, groups, masks, opacity and blend modes. Text and effects come in as pixels. 8 bits per color, RGB or gray. */
const MODES: Record<string, Blend> = {
  pass: 'pass',
  norm: 'normal',
  diss: 'dissolve',
  dark: 'darken',
  'mul ': 'multiply',
  idiv: 'colorburn',
  lbrn: 'linearburn',
  dkCl: 'darkercolor',
  lite: 'lighten',
  scrn: 'screen',
  'div ': 'colordodge',
  lddg: 'lineardodge',
  lgCl: 'lightercolor',
  over: 'overlay',
  sLit: 'softlight',
  hLit: 'hardlight',
  vLit: 'vividlight',
  lLit: 'linearlight',
  pLit: 'pinlight',
  hMix: 'hardmix',
  diff: 'difference',
  smud: 'exclusion',
  fsub: 'subtract',
  fdiv: 'divide',
  'hue ': 'hue',
  'sat ': 'saturation',
  colr: 'color',
  'lum ': 'luminosity',
}
export function readLayered(b: ArrayBuffer, name: string): Doc {
  const v = new DataView(b),
    u = new Uint8Array(b)
  let p = 0
  const s4 = () => String.fromCharCode(u[p++], u[p++], u[p++], u[p++]),
    u32 = () => ((p += 4), v.getUint32(p - 4)),
    u16 = () => ((p += 2), v.getUint16(p - 2)),
    i32 = () => ((p += 4), v.getInt32(p - 4)),
    i16 = () => ((p += 2), v.getInt16(p - 2)),
    skip = () => {
      const n = u32()
      p += n
    }
  const bad = () => new Error('That layered file can’t be opened. Save it as 8 bit RGB and try again.')
  if (s4() !== '8BPS' || u16() !== 1) throw bad()
  p += 6
  const ch = u16(),
    H = u32(),
    W = u32(),
    depth = u16(),
    mode = u16()
  if (depth !== 8 || (mode !== 3 && mode !== 1)) throw bad()
  skip()
  skip()
  const end0 = p + 4 + v.getUint32(p)
  p += 4
  const layers: Layer[] = []
  /** One color channel, plain or run-length packed. */
  const chan = (w: number, h: number, len: number): Uint8Array => {
      const at = p,
        k = u16(),
        o = new Uint8Array(w * h)
      if (k === 0) o.set(u.subarray(p, p + w * h))
      else if (k === 1) {
        const ls: number[] = []
        for (let y = 0; y < h; y++) ls.push(u16())
        unpack(ls, w, o)
      }
      p = at + len
      return o
    },
    unpack = (ls: number[], w: number, o: Uint8Array, off = 0) => {
      let q = off
      for (const n of ls) {
        const e = p + n,
          stop = q + w
        while (p < e && q < stop) {
          let c = v.getInt8(p++)
          if (c >= 0) {
            for (; c >= 0 && q < stop; c--) o[q++] = u[p++]
          } else if (c > -128) {
            const x = u[p++]
            for (let i = 1 - c; i > 0 && q < stop; i--) o[q++] = x
          }
        }
        p = e
        q = stop
      }
    }
  if (end0 > p) {
    const L = u32(),
      end = p + L
    if (L) {
      const n = Math.abs(i16()),
        rec: any[] = []
      for (let i = 0; i < n; i++) {
        const t = i32(),
          l = i32(),
          bt = i32(),
          r = i32(),
          k = u16(),
          cs: [number, number][] = []
        for (let c = 0; c < k; c++) cs.push([i16(), u32()])
        s4()
        const bm = s4(),
          op = u[p++],
          clip = u[p++],
          fl = u[p++]
        p++
        const ex = u32(),
          stop = p + ex
        let mask: any = null
        const ml = u32()
        if (ml) {
          const q = p
          const mt = i32(),
            mlft = i32(),
            mb = i32(),
            mr = i32(),
            def = u[p++],
            mf = u[p++]
          mask = { t: mt, l: mlft, b: mb, r: mr, def, off: !!(mf & 2) }
          p = q + ml
        }
        skip()
        const nl = u[p]
        let nm = String.fromCharCode(...u.subarray(p + 1, p + 1 + nl))
        p += Math.ceil((nl + 1) / 4) * 4
        let kind = 0,
          fill = 255
        while (p + 12 <= stop) {
          const sg = s4()
          if (sg !== '8BIM' && sg !== '8B64') break
          const key = s4(),
            len = u32(),
            q = p
          if (key === 'luni') {
            const c = u32()
            nm = ''
            for (let z = 0; z < c; z++) {
              const x = u16()
              if (x) nm += String.fromCharCode(x)
            }
          } else if (key === 'lsct') kind = u32()
          else if (key === 'iOpa') fill = u[p]
          p = q + len + (len & 1)
        }
        p = stop
        rec.push({ t, l, b: bt, r, cs, bm, op, clip, fl, mask, nm, kind, fill })
      }
      const stack: Layer[][] = [layers]
      for (const r of rec) {
        const w = Math.max(0, r.r - r.l),
          h = Math.max(0, r.b - r.t),
          px = new Uint8Array(w * h * 4)
        if (!r.cs.some((c: any) => c[0] === -1)) for (let i = 3; i < px.length; i += 4) px[i] = 255
        let mk: Uint8Array | null = null
        for (const [id, len] of r.cs) {
          if (id === -2 && r.mask) {
            mk = chan(r.mask.r - r.mask.l, r.mask.b - r.mask.t, len)
            continue
          }
          if (id < -1 || !w || !h) {
            p += len
            continue
          }
          const c = chan(w, h, len)
          if (mode === 1 && id === 0) for (let i = 0; i < c.length; i++) px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = c[i]
          else {
            const k = id === -1 ? 3 : id
            if (k < 4) for (let i = 0; i < c.length; i++) px[i * 4 + k] = c[i]
          }
        }
        const base: Partial<Layer> & { name: string } = {
          name: r.nm || 'Layer',
          op: Math.round(r.op / 2.55),
          fill: Math.round(r.fill / 2.55),
          vis: !(r.fl & 2),
          blend: MODES[r.bm] ?? 'normal',
          clip: !!r.clip || undefined,
          mask:
            r.mask && mk
              ? {
                  s: Surface.from(mk, r.mask.r - r.mask.l, r.mask.b - r.mask.t, 1, 0, 0, r.mask.def),
                  x: r.mask.l,
                  y: r.mask.t,
                  on: !r.mask.off,
                  linked: true,
                  density: 100,
                  feather: 0,
                }
              : undefined,
        }
        // groups come closing line first
        if (r.kind === 3) {
          stack.push([])
          continue
        }
        if (r.kind === 1 || r.kind === 2) {
          const kids = stack.length > 1 ? stack.pop()! : []
          stack[stack.length - 1].unshift(mkLayer({ ...base, kind: 'group', kids, open: r.kind === 1 }))
          continue
        }
        stack[stack.length - 1].unshift(mkLayer({ ...base, pix: Surface.from(px, w, h), x: r.l, y: r.t }))
      }
      while (stack.length > 1) {
        const k = stack.pop()!
        stack[stack.length - 1].unshift(...k)
      }
    }
    void end
  }
  if (!layers.length) {
    p = end0
    const k = u16(),
      o = new Uint8Array(W * H * ch),
      px = new Uint8Array(W * H * 4)
    if (k === 1) {
      const ls: number[] = []
      for (let i = 0; i < H * ch; i++) ls.push(u16())
      unpack(ls, W, o)
    } else o.set(u.subarray(p, p + o.length))
    const n = W * H
    for (let i = 0; i < n; i++) {
      const g = mode === 1
      px[i * 4] = o[i]
      px[i * 4 + 1] = g ? o[i] : o[n + i]
      px[i * 4 + 2] = g ? o[i] : o[2 * n + i]
      px[i * 4 + 3] = 255
    }
    layers.push(mkLayer({ name: 'Background', pix: Surface.from(px, W, H), lock: { trans: true, pos: true } }))
  }
  return mkDoc(name, W, H, layers)
}
