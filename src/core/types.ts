/** Project model. Plain JSON with stable ids so it can be saved, diffed and synced live. */
import type { Mark } from './textmarks'
export type Val = number | number[] | string | boolean
/** Ease from this key to the next one as a CSS-style cubic bezier. */
export type Ease = [number, number, number, number]
export interface Key {
  id: string
  t: number
  v: Val
  e: Ease
  hold?: boolean
}
/** v is the static value; k (when present and non-empty) animates it. Key times are in layer time. */
export interface Prop {
  v: Val
  k?: Key[]
}
export type Props = Record<string, Prop>

export type LayerType = 'video' | 'image' | 'audio' | 'text' | 'shape' | 'solid' | 'adjust' | 'null' | 'camera' | 'comp' | 'mesh'
export type BlendMode =
  | 'normal'
  | 'add'
  | 'screen'
  | 'multiply'
  | 'overlay'
  | 'softLight'
  | 'hardLight'
  | 'lighten'
  | 'darken'
  | 'colorDodge'
  | 'colorBurn'
  | 'difference'
  | 'exclusion'
  | 'subtract'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
export type MatteMode = 'alpha' | 'alphaInv' | 'luma' | 'lumaInv'
type Interp = 'none' | 'blend' | 'flow'

export interface Effect {
  id: string
  type: string
  on: boolean
  p: Props
  open?: boolean
  /** set on effects that belong to a transition: which end, and which one */ tr?: 'in' | 'out'
  trId?: string
}
export interface MaskPoint {
  x: number
  y: number
  ix: number
  iy: number
  ox: number
  oy: number
}
export interface Mask {
  id: string
  name: string
  mode: 'add' | 'subtract' | 'intersect'
  inverted: boolean
  closed: boolean
  pts: MaskPoint[]
  p: Props
}

export interface TextDoc {
  /** letters with a color of their own; see core/textmarks.ts */
  marks?: Mark[]
  text: string
  font: string
  weight: number
  italic: boolean
  caps: boolean
  align: 'left' | 'center' | 'right'
  animIn: string
  animInDur: number
  animOut: string
  animOutDur: number
  animBy: 'char' | 'word' | 'line'
  /** optional vertical gradient fill: the layer's fill colour on top, fillB at the bottom */
  fillB?: number[] | null
  /** add a bright specular band across the gradient, for chrome / gloss looks */
  gloss?: boolean
  /** a colored box behind each line; `o` is how solid it is, 0 to 100 */
  plate?: { c: number[]; o: number } | null
  /** draw a faded upside-down reflection under each line, for slide-mirror looks */
  mirror?: boolean
  /** when each word is said, from the layer's start. With `lit`, words light up as they're said */
  words?: [number, number][]
  lit?: Lit | null
}
/** color: the word changes color. box: a colored box sits behind it. pop: it also jumps up a little. fill: words stay lit once said, like karaoke. */
export interface Lit {
  mode: 'color' | 'box' | 'pop' | 'fill'
  color: number[]
}
interface ShapeDoc {
  kind: string
  pts?: MaskPoint[]
  closed?: boolean
}

/** A solid thing in 3D space. */
export interface MeshDoc {
  kind: MeshKind
  /** how wide, tall and deep it is at 100% */
  dims: [number, number, number]
  /** draw: outlines between -0.5 and 0.5, holes included. spin: one side of a vase, from top to bottom */
  paths?: number[][][]
  /** file: the asset the model is in */
  file?: string
  /** pictures and videos on its sides: asset ids by side number, or `all` for the rest */
  pics?: Record<string, string>
}
export type MeshKind = 'cube' | 'ball' | 'cylinder' | 'cone' | 'pyramid' | 'ring' | 'draw' | 'spin' | 'file'

export interface Layer {
  id: string
  type: LayerType
  name: string
  /** comp time where layer time = 0 */
  start: number
  /** visible range, comp time */
  in: number
  out: number
  visible: boolean
  solo: boolean
  locked: boolean
  audio: boolean
  color: number
  blend: BlendMode
  threeD: boolean
  motionBlur: boolean
  fx: boolean
  parent?: string
  matte?: { layer: string; mode: MatteMode }
  asset?: string
  comp?: string
  interp: Interp
  remapOn: boolean
  p: Props
  effects: Effect[]
  masks: Mask[]
  text?: TextDoc
  shape?: ShapeDoc
  mesh?: MeshDoc
  /** a camera that swings around what it looks at between keyframes, instead of cutting straight across */
  arc?: boolean
  /** made by auto captions, so all of them can be changed together */
  cap?: boolean
  /** words in a template that stay as whoever made it wrote them */
  fixed?: boolean
  /** what the clip's voice sounds like; see engine/voicefx.ts */
  voice?: string
  size?: [number, number]
  /** on the mobile layout's main track, where clips stay end to end */
  main?: boolean
}

export interface Comp {
  id: string
  name: string
  w: number
  h: number
  fps: number
  dur: number
  bg: [number, number, number]
  layers: Layer[]
  /** beat / user markers, comp time */
  markers: { t: number; kind: 'beat' | 'user'; label?: string }[]
  work: [number, number]
  shutter: number
  /** length follows the content (projects started in the mobile layout) */
  auto?: boolean
  /** a photo project: exports a still picture instead of a video */
  photo?: boolean
  /** the frame someone picked to stand for the project */
  cover?: { t: number; pic: string }
  /** notes pinned to a moment, for whoever is editing */
  talk?: Talk[]
  /** stretches of the timeline someone has taken on */
  parts?: Part[]
}
export interface Talk {
  id: string
  t: number
  who: string
  name: string
  text: string
  at: number
  done?: boolean
}
export interface Part {
  id: string
  from: number
  to: number
  who: string
  name: string
  what: string
}
export interface Asset {
  id: string
  name: string
  kind: 'video' | 'image' | 'audio' | 'model'
  path?: string
  w: number
  h: number
  dur: number
  fps: number
  hasAudio: boolean
  bytes: number
  /** how deep a model is next to its width and height */
  deep?: number
  /** made in the audio studio: the song it came from, so it can be opened there again */
  song?: string
  /** from the sound library, so a template can bring the same sound along */
  sound?: string
}
export interface Project {
  format: 1
  id: string
  name: string
  assets: Record<string, Asset>
  comps: Record<string, Comp>
  order: string[]
  /** made from someone's template: credited when it's shared as a template again */
  from?: { id: string; name: string; by: string }
}
/** Address of a property inside a layer. */
export type PropRef = { layer: string; group: 'p' | 'fx' | 'mask'; item?: string; name: string }
