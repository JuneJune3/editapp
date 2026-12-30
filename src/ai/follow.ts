import { sourceTime } from '../core/anim'
import type { Asset, Layer } from '../core/types'
import { findFaces, type Face } from './face'
import { lookAt } from './frames'
import { Follower, greyOf, linkFaces, type Path, type Spot } from './track'

export type OnStep = (done: number, total: number) => void
/** Moments to look at, a few a second. Longer clips get fewer, so a phone is never busy for more than a minute or so. */
const moments = (from: number, to: number, a: Asset, most: number) => {
  if (a.kind === 'image') return [from]
  const n = Math.max(2, Math.min(600, Math.ceil((to - from) * most)))
  return Array.from({ length: n }, (_, i) => from + ((to - from - 0.001) * i) / (n - 1))
}
const back = (k: number, s: Spot): Spot => ({
  ...s,
  x: s.x * k,
  y: s.y * k,
  w: s.w * k,
  h: s.h * k,
  pts: s.pts?.map(p => [p[0] * k, p[1] * k]),
})

/** Everyone's face through a stretch of a layer, biggest first. Times are on the timeline, places in the clip's own pixels. */
export async function faces(l: Layer, a: Asset, on: OnStep = () => {}, stop = () => false, perSec = 10, side = 416): Promise<Path[]> {
  const ts = moments(l.in, l.out, a, perSec),
    got: { t: number; faces: Face[] }[] = []
  let k = 1
  await lookAt(
    a,
    ts.map(t => Math.max(0, Math.min(a.dur - 0.01, sourceTime(l, t, a.dur)))),
    side,
    async (x, w, h, i) => {
      k = a.w / w
      got.push({ t: ts[i], faces: await findFaces(x, w, h) })
      on(i + 1, ts.length)
      return !stop()
    },
  )
  if (stop()) throw new Error('cancelled')
  return linkFaces(got).map(p => ({ ...p, spots: p.spots.map(s => back(k, s)) }))
}
/** Faces in a stretch of a file, for clips that aren't on a timeline yet. Times count from `from`. */
export async function facesIn(a: Asset, from: number, to: number, perSec = 4, stop = () => false): Promise<Path[]> {
  const ts = moments(from, to, a, perSec),
    got: { t: number; faces: Face[] }[] = []
  let k = 1
  await lookAt(a, ts, 352, async (x, w, h, i) => {
    k = a.w / w
    got.push({ t: ts[i] - from, faces: await findFaces(x, w, h) })
    return !stop()
  })
  return linkFaces(got).map(p => ({ ...p, spots: p.spots.map(s => back(k, s)) }))
}
/** Follow whatever is in the box at `at`, forward and backward through the layer. */
export async function thing(
  l: Layer,
  a: Asset,
  at: number,
  box: { x: number; y: number; w: number; h: number },
  on: OnStep = () => {},
  stop = () => false,
): Promise<Path> {
  const ts = moments(l.in, l.out, a, 20),
    start = ts.reduce((m, t, i) => (Math.abs(t - at) < Math.abs(ts[m] - at) ? i : m), 0),
    src = (t: number) => Math.max(0, Math.min(a.dur - 0.01, sourceTime(l, t, a.dur))),
    spots: Spot[] = []
  let done = 0
  const run = async (order: number[]) => {
    let f: Follower | null = null,
      k = 1
    // backward is read in pieces, since a video only plays forward
    const see = (px: Uint8ClampedArray, w: number, h: number, i: number) => {
      const g = greyOf(px, w, h)
      k = a.w / w
      if (!f) {
        f = new Follower(g, { x: box.x / k, y: box.y / k, w: box.w / k, h: box.h / k })
        if (!spots.length) spots.push(back(k, { t: ts[i], ...f.box, a: 0 }))
      } else {
        const r = f.step(g)
        if (r.sure >= 0.5) spots.push(back(k, { t: ts[i], x: r.x, y: r.y, w: r.w, h: r.h, a: 0 }))
      }
      on(++done, ts.length)
      return !stop() && f.lost < 12
    }
    if (order.length > 1 && order[1] > order[0])
      return lookAt(
        a,
        order.map(i => src(ts[i])),
        360,
        (x, w, h, j) => see(x.getImageData(0, 0, w, h).data, w, h, order[j]),
      )
    for (let p = 0; p < order.length; p += 24) {
      const part = order.slice(p, p + 24),
        up = [...part].reverse(),
        held: [Uint8ClampedArray, number, number][] = []
      await lookAt(
        a,
        up.map(i => src(ts[i])),
        360,
        (x, w, h) => {
          held.push([x.getImageData(0, 0, w, h).data, w, h])
        },
      )
      held.reverse()
      for (let j = 0; j < part.length; j++) if (see(...held[j], part[j]) === false) return
    }
  }
  await run(ts.map((_, i) => i).slice(start))
  if (start > 0 && !stop())
    await run(
      ts
        .map((_, i) => i)
        .slice(0, start + 1)
        .reverse(),
    )
  if (stop()) throw new Error('cancelled')
  spots.sort((p, q) => p.t - q.t)
  return { spots: spots.filter((s, i) => !i || s.t - spots[i - 1].t > 1e-4), seen: spots.length / ts.length }
}
