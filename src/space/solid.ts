import { mkKey, uid } from '../core/anim'
import { mkSolid, pr } from '../core/factory'
import { fitPaths, SOLIDS } from '../core/mesh'
import { MODEL_FILES } from '../core/model'
import type { Asset, Comp, Layer, MeshDoc, MeshKind, Props } from '../core/types'
import { shapePaths } from '../engine/raster'
import { isPhone } from '../ui/platform'
import { comp, editComp, editLayers, get, importMedia, seek, set, toast } from '../ui/store'
import { putMove } from './move'
import { SCENES } from './scenes'

/** Turned a little, so it's plain that it's solid. */
const LEAN: Props = { rotX: pr(18), rotY: pr(-30) }
const until = (c: Comp, t: number) => (c.auto ? t + 5 : c.dur - t > 0.5 ? c.dur : t + 3)
function put(l: Layer) {
  editComp(`Add ${l.name.toLowerCase()}`, c => {
    c.layers.unshift(l)
    if (!c.auto && l.out > c.dur) {
      if (c.work[1] > c.dur - 0.01) c.work = [c.work[0], l.out]
      c.dur = l.out
    }
  })
  set({ sel: [l.id], keys: [], tab: 'fx' })
  return l
}
export function addSolid(kind: MeshKind) {
  const c = comp(),
    t = get().time,
    s = SOLIDS.find(x => x.kind === kind)!,
    u = Math.min(c.w, c.h) * 0.45
  return put(
    mkSolid(
      { kind, dims: s.dims.map(x => Math.round(x * u)) as MeshDoc['dims'] },
      c,
      { in: t, start: t, out: until(c, t) },
      {
        ...LEAN,
        ...(kind === 'cone' || kind === 'cylinder' || kind === 'pyramid' ? { rotY: pr(-20) } : {}),
        fill: pr([1, 0.55, 0.36]),
      },
    ),
  )
}
/** A shape somebody drew, with a thickness or spun around. `wide` is its width against its height. */
export function addDrawn(kind: 'draw' | 'spin', paths: number[][][], wide: number, thick: number, name = 'My shape') {
  const c = comp(),
    t = get().time,
    u = Math.min(c.w, c.h) * 0.55,
    w = Math.round(wide >= 1 ? u : u * wide),
    h = Math.round(wide >= 1 ? u / wide : u)
  return put(
    mkSolid(
      { kind, paths, dims: [w, h, kind === 'spin' ? w : Math.max(4, Math.round(u * thick))] },
      c,
      { name, in: t, start: t, out: until(c, t) },
      {
        ...LEAN,
        fill: pr([0.45, 0.75, 1]),
      },
    ),
  )
}
/** A flat shape on the edit becomes a solid one, in the same place, size and color. */
export function makeSolid(l: Layer) {
  const lt = get().time - l.start,
    f = fitPaths(
      shapePaths(l, lt)
        .filter(p => p.closed)
        .map(p => p.pts),
    )
  if (!f) return toast('Only closed shapes can be made solid')
  const c = comp(),
    dims: MeshDoc['dims'] = [Math.round(f.w), Math.round(f.h), Math.max(4, Math.round(Math.min(f.w, f.h) * 0.25))],
    n = mkSolid(
      { kind: 'draw', paths: f.paths, dims },
      c,
      { name: l.name, in: l.in, start: l.start, out: l.out },
      {
        ...LEAN,
        ...Object.fromEntries(['pos', 'scale', 'rot', 'opacity', 'fill'].filter(k => l.p[k]).map(k => [k, structuredClone(l.p[k])])),
      },
    )
  editComp('Make it solid', k => {
    k.layers[k.layers.findIndex(x => x.id === l.id)] = n
  })
  set({ sel: [n.id], keys: [], tab: 'fx' })
  return n
}
export async function addModel(files?: File[]) {
  const ids = (await importMedia(files, false, isPhone ? '*/*' : MODEL_FILES)) ?? [],
    all = get().project.assets,
    good = ids.map(i => all[i]).filter(a => a?.kind === 'model')
  if (ids.length && !good.length) toast('That isn’t a 3D model. Pick a .glb, .gltf, .obj or .stl file.', true)
  const c = comp(),
    t = get().time
  let last: Layer | undefined
  for (const a of good) {
    const k = (Math.min(c.w, c.h) * 0.6) / Math.max(a.w, a.h, a.deep ?? 0, 1)
    last = put(
      mkSolid(
        { kind: 'file', file: a.id, dims: [a.w * k, a.h * k, (a.deep ?? a.w) * k].map(x => Math.max(1, Math.round(x))) as MeshDoc['dims'] },
        c,
        { name: a.name.replace(/\.[^.]+$/, ''), in: t, start: t, out: until(c, t) },
        { rotY: pr(-25) },
      ),
    )
  }
  return last
}
/** Puts a picture or a video on one side of a solid, or on all of them. Nothing takes it off. */
export const putPic = (id: string, slot: string, asset?: string) =>
  editLayers(asset ? 'Put a picture on it' : 'Take the picture off', [id], l => {
    const p = { ...l.mesh!.pics }
    if (asset) p[slot] = asset
    else delete p[slot]
    if (Object.keys(p).length) l.mesh!.pics = p
    else delete l.mesh!.pics
  })
export async function pickPics(): Promise<string[]> {
  const ids = (await importMedia(undefined, false, 'image/*,video/*')) ?? [],
    all = get().project.assets
  return ids.filter(i => ['image', 'video'].includes(all[i]?.kind))
}
export const setDims = (id: string, dims: MeshDoc['dims'], merge = 'dims') =>
  editLayers(
    'Size',
    [id],
    l => {
      l.mesh!.dims = dims
      l.size = [dims[0], dims[1]]
      l.p.anchor = pr([dims[0] / 2, dims[1] / 2, 0])
    },
    merge,
  )
/** How many times around per ten seconds, and which way. 0 stands still. */
export const SPINS: [number, string][] = [
  [0, 'Still'],
  [1, 'Slow'],
  [3, 'Fast'],
]
export const spinOf = (l: Layer) => {
  const k = l.p.rotY.k
  if (!k || k.length !== 2) return 0
  return (((k[1].v as number) - (k[0].v as number)) / 360 / (k[1].t - k[0].t)) * 10
}
export const setSpin = (id: string, v: number) =>
  editLayers('Spin', [id], l => {
    const a = l.in - l.start,
      b = l.out - l.start,
      from = (l.p.rotY.k?.[0].v ?? l.p.rotY.v) as number
    l.p.rotY = v ? { v: from, k: [mkKey(a, from), mkKey(b, from + (v / 10) * 360 * (b - a))] } : { v: from }
  })
/** An empty place for a picture, which the button over the preview fills in later. */
const empty = (c: Comp, i: number): Asset => ({
  id: uid('spot'),
  name: `Photo ${i + 1}`,
  kind: 'image',
  w: c.w,
  h: c.w,
  dur: 0,
  fps: 0,
  hasAudio: false,
  bytes: 0,
})
/** A whole scene with its camera, starting at the playhead. */
export function addScene(id: string, pics: string[]) {
  const s = SCENES.find(x => x.id === id)!,
    c0 = comp(),
    t = c0.dur - get().time < 0.5 && c0.layers.length && !c0.auto ? 0 : get().time,
    spots = pics.length ? [] : Array.from({ length: s.pics }, (_, i) => empty(c0, i)),
    made = s.make(c0, pics.length ? pics : spots.map(a => a.id), t, s.dur)
  editComp(`Add ${s.name.toLowerCase()}`, (c, p) => {
    for (const a of spots) p.assets[a.id] = a
    c.layers.unshift(...made.layers)
    if (!c.auto && t + s.dur > c.dur) {
      if (c.work[1] > c.dur - 0.01) c.work = [c.work[0], t + s.dur]
      c.dur = t + s.dur
    }
    putMove(c, made.cam, t, s.dur)
  })
  set({ sel: [], keys: [] })
  seek(t)
  toast(pics.length ? `${s.name} added. Press play.` : `${s.name} added. Tap “empty spots” to put your pictures in.`)
}
