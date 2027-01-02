import { FX } from './effects'
import { uid } from './anim'
import { SOLIDS } from './mesh'
import type { MeshDoc, Asset, Comp, Effect, Layer, LayerType, Mask, MaskPoint, Project, Prop, Props, Val } from './types'

export const pr = (v: Val): Prop => ({ v })
export const mkEffect = (type: string, over: Record<string, Val> = {}): Effect => ({
  id: uid('e'),
  type,
  on: true,
  open: true,
  p: Object.fromEntries(FX[type].params.map(d => [d.id, pr(over[d.id] ?? structuredClone(d.def))])),
})
export const mkMask = (pts: MaskPoint[], n = 1): Mask => ({
  id: uid('m'),
  name: `Mask ${n}`,
  mode: 'add',
  inverted: false,
  closed: true,
  pts,
  p: { feather: pr(0), opacity: pr(100), expand: pr(0), offset: pr([0, 0]), scale: pr(100) },
})
export const mkComp = (o: Partial<Comp> = {}): Comp => ({
  id: uid('c'),
  name: 'Main',
  w: 1080,
  h: 1920,
  fps: 30,
  dur: 15,
  bg: [0, 0, 0],
  layers: [],
  markers: [],
  work: [0, o.dur ?? 15],
  shutter: 180,
  ...o,
})
export function mkProject(name = 'Untitled', c: Partial<Comp> = {}): Project {
  const k = mkComp(c)
  return { format: 1, id: uid('p'), name, assets: {}, comps: { [k.id]: k }, order: [k.id] }
}

const COLORS: Record<LayerType, number> = {
  video: 0,
  image: 1,
  audio: 2,
  text: 3,
  shape: 4,
  solid: 5,
  adjust: 6,
  null: 7,
  camera: 7,
  comp: 8,
  mesh: 4,
}
export const LABELS = ['#4f8fd9', '#8a6fd8', '#2fa58c', '#e0b33c', '#d9634f', '#c9508a', '#9a7be8', '#8b93a1', '#b58b5a', '#5aa84c']
export function mkLayer(type: LayerType, c: Comp, o: Partial<Layer> = {}, size?: [number, number], p: Props = {}): Layer {
  const [w, h] = size ?? [c.w, c.h],
    in0 = o.in ?? 0,
    cam = type === 'camera',
    av = type === 'video' || type === 'audio' || type === 'comp'
  const base: Props = cam
    ? {}
    : {
        anchor: pr([w / 2, h / 2, 0]),
        pos: pr([c.w / 2, c.h / 2, 0]),
        scale: pr([100, 100, 100]),
        rot: pr(0),
        rotX: pr(0),
        rotY: pr(0),
        opacity: pr(100),
      }
  if (av) Object.assign(base, { speed: pr(100) })
  if (type !== 'camera' && type !== 'null') if (av) Object.assign(base, { volume: pr(100), fadeIn: pr(0), fadeOut: pr(0) })
  const z = c.w * 1.3889
  if (cam)
    Object.assign(base, {
      pos: pr([c.w / 2, c.h / 2, -z]),
      poi: pr([c.w / 2, c.h / 2, 0]),
      zoom: pr(z),
      roll: pr(0),
      aperture: pr(0),
      focus: pr(z),
    })
  if (type === 'text')
    Object.assign(base, {
      size: pr(Math.round(c.w / 8)),
      fill: pr([1, 1, 1]),
      stroke: pr([0, 0, 0]),
      strokeW: pr(0),
      track: pr(0),
      lead: pr(110),
    })
  if (type === 'shape')
    Object.assign(base, {
      w: pr(Math.round(c.w / 3)),
      h: pr(Math.round(c.w / 3)),
      round: pr(0),
      points: pr(5),
      inner: pr(45),
      fill: pr([1, 1, 1]),
      fillOp: pr(100),
      stroke: pr([1, 1, 1]),
      strokeW: pr(0),
      trimA: pr(0),
      trimB: pr(100),
      trimO: pr(0),
    })
  if (type === 'solid') Object.assign(base, { fill: pr([1, 1, 1]) })
  return {
    id: uid('l'),
    type,
    name: type,
    start: in0,
    in: in0,
    out: c.dur,
    visible: true,
    solo: false,
    locked: false,
    audio: av,
    color: COLORS[type],
    blend: 'normal',
    threeD: false,
    motionBlur: false,
    fx: true,
    interp: 'none',
    remapOn: false,
    effects: [],
    masks: [],
    ...(type === 'text'
      ? {
          text: {
            text: 'Your text',
            font: 'Montserrat',
            weight: 800,
            italic: false,
            caps: false,
            align: 'center' as const,
            animIn: 'None',
            animInDur: 0.6,
            animOut: 'None',
            animOutDur: 0.4,
            animBy: 'char' as const,
          },
        }
      : {}),
    ...(type === 'shape' ? { shape: { kind: 'Rectangle' } } : {}),
    ...(type === 'solid' || type === 'null' ? { size: [w, h] as [number, number] } : {}),
    ...o,
    p: { ...base, ...p },
  }
}
/** A solid in 3D space, standing in the middle. Its sides are measured in pixels of the picture. */
export function mkSolid(mesh: MeshDoc, c: Comp, o: Partial<Layer> = {}, p: Props = {}): Layer {
  const [w, h] = mesh.dims
  return mkLayer(
    'mesh',
    c,
    { name: SOLIDS.find(s => s.kind === mesh.kind)?.name ?? 'Shape', threeD: true, size: [w, h], mesh, ...o },
    [w, h],
    { fill: pr([1, 1, 1]), shade: pr(60), shine: pr(20), ...p },
  )
}
/** Scale that makes media cover or fit the comp. */
export const fitScale = (c: Comp, w: number, h: number, cover: boolean) => {
  const a = c.w / w,
    b = c.h / h
  return Math.round((cover ? Math.max(a, b) : Math.min(a, b)) * 1000) / 10
}
export function layerFromAsset(a: Asset, c: Comp, t: number): Layer {
  if (a.kind === 'model') {
    const k = (Math.min(c.w, c.h) * 0.6) / Math.max(a.w, a.h, a.deep ?? 0, 1)
    return mkSolid(
      { kind: 'file', file: a.id, dims: [a.w * k, a.h * k, (a.deep ?? a.w) * k].map(x => Math.max(1, Math.round(x))) as MeshDoc['dims'] },
      c,
      { name: a.name.replace(/\.[^.]+$/, ''), in: t, start: t, out: Math.max(t + 0.5, Math.min(c.dur, t + 5)) },
    )
  }
  const type: LayerType = a.kind,
    l = mkLayer(
      type,
      c,
      {
        name: a.name.replace(/\.[^.]+$/, ''),
        asset: a.id,
        in: t,
        start: t,
        out: a.kind === 'image' ? Math.min(c.dur, t + 5) : t + a.dur,
        audio: a.hasAudio,
      },
      [a.w || c.w, a.h || c.h],
    )
  if (a.kind !== 'audio') {
    const s = fitScale(c, a.w, a.h, true)
    l.p.scale = pr([s, s, 100])
  } else for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
  return l
}
export const PROP_NAMES: Record<string, string> = {
  anchor: 'Anchor point',
  pos: 'Position',
  scale: 'Scale',
  rot: 'Rotation',
  rotX: 'X rotation',
  rotY: 'Y rotation',
  opacity: 'Opacity',
  speed: 'Speed',
  remap: 'Time remap',
  volume: 'Volume',
  fadeIn: 'Fade in',
  fadeOut: 'Fade out',
  poi: 'Look at',
  zoom: 'Zoom',
  roll: 'Roll',
  aperture: 'Blur amount',
  focus: 'Focus distance',
  size: 'Size',
  fill: 'Fill',
  stroke: 'Stroke',
  strokeW: 'Stroke width',
  track: 'Letter spacing',
  lead: 'Line spacing',
  w: 'Width',
  h: 'Height',
  round: 'Roundness',
  points: 'Points',
  inner: 'Inner radius',
  fillOp: 'Fill opacity',
  trimA: 'Trim start',
  trimB: 'Trim end',
  trimO: 'Trim offset',
  feather: 'Feather',
  expand: 'Expansion',
  offset: 'Offset',
  shade: 'Shading',
  shine: 'Shine',
}
export interface PropMeta {
  kind: 'num' | 'vec' | 'color' | 'angle'
  step: number
  min?: number
  max?: number
  unit: string
  dims?: number
  link?: boolean
}
const M: Record<string, Partial<PropMeta>> = {
  anchor: { kind: 'vec' },
  pos: { kind: 'vec' },
  poi: { kind: 'vec', dims: 3 },
  offset: { kind: 'vec', dims: 2 },
  scale: { kind: 'vec', unit: '%', step: 0.5, link: true },
  rot: { kind: 'angle' },
  rotX: { kind: 'angle' },
  rotY: { kind: 'angle' },
  roll: { kind: 'angle' },
  opacity: { min: 0, max: 100, unit: '%' },
  fillOp: { min: 0, max: 100, unit: '%' },
  shade: { min: 0, max: 100, unit: '%' },
  shine: { min: 0, max: 100, unit: '%' },
  volume: { min: 0, max: 400, unit: '%' },
  speed: { min: -1000, max: 2000, unit: '%' },
  remap: { step: 0.01, unit: 's' },
  fadeIn: { min: 0, step: 0.05, unit: 's' },
  fadeOut: { min: 0, step: 0.05, unit: 's' },
  fill: { kind: 'color' },
  stroke: { kind: 'color' },
  size: { min: 1 },
  strokeW: { min: 0 },
  points: { min: 3, max: 60 },
  inner: { min: 1, max: 100, unit: '%' },
  round: { min: 0 },
  trimA: { min: 0, max: 100, unit: '%' },
  trimB: { min: 0, max: 100, unit: '%' },
  trimO: { kind: 'angle' },
  zoom: { min: 10 },
  aperture: { min: 0 },
  focus: { min: 1 },
  feather: { min: 0 },
  w: { min: 0 },
  h: { min: 0 },
  lead: { unit: '%' },
}
export const meta = (n: string): PropMeta => ({ kind: 'num', step: 1, unit: '', ...M[n] })
/** Which properties make sense to show for a layer. */
export function shownProps(l: Layer): string[] {
  const all = Object.keys(l.p),
    hide = new Set<string>()
  if (!l.threeD) {
    hide.add('rotX')
    hide.add('rotY')
  }
  if (l.type === 'camera') hide.delete('rotX')
  if (l.remapOn) hide.add('speed')
  else hide.add('remap')
  if (l.type === 'adjust') for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY']) hide.add(k)
  if (l.type === 'null') hide.add('opacity')
  if (!l.audio && l.type !== 'audio') for (const k of ['volume', 'fadeIn', 'fadeOut']) hide.add(k)
  if (l.shape) {
    const k = l.shape.kind
    if (!['Star', 'Polygon'].includes(k)) hide.add('points')
    if (!['Star', 'Ring'].includes(k)) hide.add('inner')
    if (k !== 'Rectangle') hide.add('round')
    if (k === 'Path') {
      hide.add('w')
      hide.add('h')
    }
    if (k === 'Line') {
      hide.add('h')
      hide.add('fill')
      hide.add('fillOp')
    }
  }
  return all.filter(k => !hide.has(k))
}
