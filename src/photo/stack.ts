import type { Layer, SubPath } from './types'
import { act, doc, edit, fail, pset } from './store'
import { chosen, mkDoc, mkLayer, patch, put } from './doc'
import { flat } from './engine'
import * as O from './ops'
import { run as algo } from './algo/client'
import { Surface } from './surface'
import { boxQuad, type M3 } from './transform'
import { redo } from './smart'
import { rasterText, mat } from './text'
import { mapSubs } from './path'
import { pickFiles } from '../ui/platform'
import { pixels } from './io/files'
import { curveLut } from './paint'
import { mkAdjust } from './adjust'

/** Working with several layers at once, and a few one-off conversions. */
const alone = (l: Layer) =>
  flat({ ...doc(), layers: [{ ...l, op: 100, fill: 100, blend: 'normal', vis: true, clip: false, mask: undefined, fx: undefined }] })
const busy = async (t: string, f: () => Promise<void>) => {
  pset({ busy: t })
  try {
    await f()
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
export const alignPicked = () =>
  busy('Lining up', async () => {
    const d = doc(),
      ls = chosen(d),
      base = ls[ls.length - 1],
      b = alone(base),
      mv = new Map<string, M3>()
    for (const l of ls.slice(0, -1)) {
      const { m }: any = await algo('alignLayers', b, alone(l), d.w, d.h)
      mv.set(l.id, [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1])
    }
    edit('Auto-Align Layers', d =>
      patch(d, [...mv.keys()], l => O.transformed(l, { m: mv.get(l.id)!, from: boxQuad([0, 0, d.w, d.h]) }, d)),
    )
  })
export const blendPicked = (how: 'focus' | 'mean' | 'median' | 'max' | 'min') =>
  busy('Blending', async () => {
    const d = doc(),
      ls = chosen(d),
      px = ls.map(alone)
    if (how === 'focus') {
      const r: any = await algo('focusStack', px, d.w, d.h),
        ms: Uint8Array[] = Array.isArray(r) ? r : r.masks
      edit('Auto-Blend Layers', d =>
        ls.reduce(
          (e, l, i) =>
            patch(e, l.id, q => ({
              ...q,
              mask: { s: Surface.from(ms[i], d.w, d.h, 1), x: 0, y: 0, on: true, linked: true, density: 100, feather: 0 },
            })),
          d,
        ),
      )
      return
    }
    const o = await algo<Uint8ClampedArray>('stack', px, d.w, d.h, how)
    edit('Auto-Blend Layers', d => put(d, [mkLayer({ name: 'Blended', pix: Surface.from(o, d.w, d.h) })], ls[0].id))
  })
export function equalize() {
  const l = act()
  if (!O.paintable(l) || !l.pix?.box) return
  const b = l.pix.box,
    px = l.pix.read(b[0], b[1], b[2] - b[0], b[3] - b[1]),
    h = new Float64Array(256)
  let n = 0
  for (let i = 0; i < px.length; i += 4)
    if (px[i + 3]) {
      h[Math.round(0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2])]++
      n++
    }
  let c = 0
  const pts: [number, number][] = [[0, 0]]
  for (let i = 0; i < 256; i++) {
    c += h[i]
    if (i % 16 === 15) pts.push([i, Math.round((c / n) * 255)])
  }
  void curveLut
  O.applyAdjust(mkAdjust('curves', { rgb: pts }))
}
/** Letters as vector shapes: traced from a large drawing of them. */
export const textToShape = () =>
  busy('Converting', async () => {
    const l = act()
    if (l?.kind !== 'text') return
    const d = doc(),
      t = l.text!,
      k = Math.min(8, Math.max(1, 1600 / Math.max(1, (l.pix?.box?.[2] ?? 1) - (l.pix?.box?.[0] ?? 0)))),
      m = t.m,
      big = rasterText({ ...t, warp: undefined, m: [m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k] })
    if (!big) return
    void mat
    let subs: SubPath[] = []
    if (t.warp && t.warp.style !== 'none') {
      const b = l.pix!.box!,
        w = b[2] - b[0],
        h = b[3] - b[1],
        a = l.pix!.read(b[0], b[1], w, h),
        al = new Uint8Array(w * h)
      for (let i = 0; i < al.length; i++) al[i] = a[i * 4 + 3]
      subs = mapSubs(await trace(al, w, h), (x, y) => [x + b[0] + l.x, y + b[1] + l.y])
    } else {
      const al = new Uint8Array(big.w * big.h)
      for (let i = 0; i < al.length; i++) al[i] = big.px[i * 4 + 3]
      subs = mapSubs(await trace(al, big.w, big.h), (x, y) => [(x + big.x) / k, (y + big.y) / k])
    }
    edit('Convert to Shape', d =>
      patch(d, l.id, q =>
        redo(
          {
            ...q,
            kind: 'shape',
            text: undefined,
            shape: {
              subs,
              fill: { k: 'color', c: t.runs[0].s.c },
              stroke: { k: 'none' },
              sw: 1,
              align: 'center',
              cap: 'butt',
              join: 'miter',
            },
          },
          d,
        ),
      ),
    )
    void d
  })
async function trace(a: Uint8Array, w: number, h: number): Promise<SubPath[]> {
  const o = await algo<[number, number][][]>('outline', a, w, h),
    s: SubPath[] = []
  for (const p of o) if (p.length > 5) s.push({ closed: true, pts: await algo('toKnots', p, 0.8), op: 'xor' })
  return s
}
export const replaceInner = async () => {
  const l = act(),
    [f] = await pickFiles('image/*,.heic,.avif,.webp', false)
  if (!f || !l?.smart) return
  await busy('Placing', async () => {
    const p = await pixels(f),
      n = f.name.replace(/\.[^.]+$/, ''),
      i = mkDoc(n, p.w, p.h, [mkLayer({ name: n, pix: Surface.from(p.px, p.w, p.h) })])
    edit('Replace Contents', d => {
      const q = l.smart!.quad,
        cx = (q[0] + q[2] + q[4] + q[6]) / 4,
        cy = (q[1] + q[3] + q[5] + q[7]) / 4,
        W = Math.hypot(q[2] - q[0], q[3] - q[1]),
        k = W / p.w,
        w = (p.w * k) / 2,
        h = (p.h * k) / 2,
        e = { ...d, inner: { ...d.inner, [i.id]: i } }
      return {
        ...e,
        layers: patch(e, l.id, z =>
          redo(
            {
              ...z,
              smart: { ...z.smart!, doc: i.id, warp: undefined, quad: [cx - w, cy - h, cx + w, cy - h, cx + w, cy + h, cx - w, cy + h] },
            },
            e,
          ),
        ).layers,
      }
    })
  })
}
const pixDo = (label: string, f: (px: Uint8ClampedArray, w: number, h: number) => Uint8ClampedArray | Promise<Uint8ClampedArray>) =>
  busy('Working', async () => {
    const l = act()
    if (!O.paintable(l, 'pix') || !l.pix?.box) return
    const b = l.pix.box,
      w = b[2] - b[0],
      h = b[3] - b[1],
      o = await f(l.pix.read(b[0], b[1], w, h), w, h)
    edit(label, d => patch(d, l.id, q => ({ ...q, pix: q.pix!.write(b[0], b[1], w, h, o) })))
  })
export const defringe = () =>
  pixDo('Clean Up Edge Colors', (px, w, h) => {
    const a = new Uint8Array(w * h)
    for (let i = 0; i < a.length; i++) a[i] = px[i * 4 + 3]
    return algo('decontaminate', px, w, h, a, 1)
  })
export const unmatte = (m: 0 | 1) =>
  pixDo(m ? 'Remove White Matte' : 'Remove Black Matte', px => {
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3] / 255
      if (a > 0 && a < 1) for (let k = 0; k < 3; k++) px[i + k] = (px[i + k] - m * 255 * (1 - a)) / a
    }
    return px
  })
