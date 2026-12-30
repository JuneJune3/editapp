import type { Surface } from './surface'

/** Colors are red, green, blue from 0 to 1. */
export type RGB = [number, number, number]
type Kind = 'pixel' | 'text' | 'shape' | 'fill' | 'adjust' | 'group' | 'smart'
export const BLENDS = [
  'normal',
  'dissolve',
  '-',
  'darken',
  'multiply',
  'colorburn',
  'linearburn',
  'darkercolor',
  '-',
  'lighten',
  'screen',
  'colordodge',
  'lineardodge',
  'lightercolor',
  '-',
  'overlay',
  'softlight',
  'hardlight',
  'vividlight',
  'linearlight',
  'pinlight',
  'hardmix',
  '-',
  'difference',
  'exclusion',
  'subtract',
  'divide',
  '-',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const
export type Blend = Exclude<(typeof BLENDS)[number], '-'> | 'pass'
export const BLEND_NAMES: Record<Blend, string> = {
  pass: 'Pass Through',
  normal: 'Normal',
  dissolve: 'Dissolve',
  darken: 'Darken',
  multiply: 'Multiply',
  colorburn: 'Color Burn',
  linearburn: 'Linear Burn',
  darkercolor: 'Darker Color',
  lighten: 'Lighten',
  screen: 'Screen',
  colordodge: 'Color Dodge',
  lineardodge: 'Linear Dodge (Add)',
  lightercolor: 'Lighter Color',
  overlay: 'Overlay',
  softlight: 'Soft Light',
  hardlight: 'Hard Light',
  vividlight: 'Vivid Light',
  linearlight: 'Linear Light',
  pinlight: 'Pin Light',
  hardmix: 'Hard Mix',
  difference: 'Difference',
  exclusion: 'Exclusion',
  subtract: 'Subtract',
  divide: 'Divide',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
}

/** A gradient: colors and opacities along 0 to 1. `mid` (0 to 1) is where the blend to the next stop is half way. */
export interface Gradient {
  name?: string
  stops: { at: number; c: RGB; mid?: number }[]
  alpha: { at: number; a: number; mid?: number }[]
  noise?: { rough: number; seed: number }
}
export type GradKind = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond'
/** A tile that repeats. The picture is found by id in the pattern list (ones that came with a document are stored in it). */
export interface PatternRef {
  id: string
  scale: number
  x?: number
  y?: number
  angle?: number
}

/** Points of a path in document pixels: the point, the handle coming in and the one going out (both absolute). */
export interface Knot {
  x: number
  y: number
  ix: number
  iy: number
  ox: number
  oy: number
  smooth?: boolean
}
export interface SubPath {
  pts: Knot[]
  closed: boolean
  op?: 'add' | 'sub' | 'int' | 'xor'
}
export interface PathItem {
  id: string
  name: string
  subs: SubPath[]
}

// ---- layer styles. Sizes in pixels, opacities 0 to 100, angles in degrees (light comes from there, counterclockwise from the right)
interface FxBase {
  on: boolean
  blend: Blend
  op: number
}
export interface ShadowFx extends FxBase {
  c: RGB
  angle: number
  global: boolean
  dist: number
  spread: number
  size: number
  contour?: Contour
  noise: number
  knock?: boolean
}
export interface GlowFx extends FxBase {
  c: RGB
  grad?: Gradient
  tech: 'softer' | 'precise'
  src?: 'edge' | 'center'
  spread: number
  size: number
  contour?: Contour
  range: number
  jitter: number
  noise: number
}
export interface BevelFx {
  on: boolean
  style: 'outer' | 'inner' | 'emboss' | 'pillow' | 'stroke'
  tech: 'smooth' | 'hard' | 'soft'
  depth: number
  up: boolean
  size: number
  soften: number
  angle: number
  global: boolean
  alt: number
  gloss?: Contour
  hiBlend: Blend
  hi: RGB
  hiOp: number
  loBlend: Blend
  lo: RGB
  loOp: number
  contour?: Contour
  texture?: PatternRef & { depth: number; invert: boolean }
}
interface SatinFx extends FxBase {
  c: RGB
  angle: number
  dist: number
  size: number
  contour?: Contour
  invert: boolean
}
interface ColorFx extends FxBase {
  c: RGB
}
export interface GradFx extends FxBase {
  grad: Gradient
  kind: GradKind
  angle: number
  scale: number
  reverse: boolean
  align: boolean
  x?: number
  y?: number
}
interface PatternFx extends FxBase {
  pat: PatternRef
  link: boolean
}
export interface StrokeFx extends FxBase {
  size: number
  pos: 'outside' | 'inside' | 'center'
  fill: 'color' | 'gradient' | 'pattern'
  c: RGB
  grad?: Gradient
  kind?: GradKind
  angle?: number
  scale?: number
  reverse?: boolean
  pat?: PatternRef
}
/** A curve from 0 to 1 that reshapes a falloff. Points [in, out]. */
export type Contour = [number, number][]
export interface Styles {
  /** the eye next to "Effects" */ on: boolean
  bevel?: BevelFx
  stroke?: StrokeFx[]
  innerShadow?: ShadowFx[]
  innerGlow?: GlowFx
  satin?: SatinFx
  color?: ColorFx[]
  gradient?: GradFx[]
  pattern?: PatternFx
  outerGlow?: GlowFx
  shadow?: ShadowFx[]
}
/** "Blend if": [low, low split, high split, high], 0 to 255, for this layer and for what's underneath, per channel. */
export type If4 = [number, number, number, number]
export interface BlendIf {
  gray?: { self: If4; under: If4 }
  r?: { self: If4; under: If4 }
  g?: { self: If4; under: If4 }
  b?: { self: If4; under: If4 }
}

// ---- adjustments
export type Curve = [number, number][] // 0 to 255
export type AdjustKind =
  | 'brightness'
  | 'levels'
  | 'curves'
  | 'exposure'
  | 'vibrance'
  | 'huesat'
  | 'balance'
  | 'bw'
  | 'photofilter'
  | 'mixer'
  | 'lookup'
  | 'invert'
  | 'posterize'
  | 'threshold'
  | 'gradmap'
  | 'selective'
export interface Adjust {
  k: AdjustKind
  v: Record<string, any>
}

// ---- filters
export interface FilterUse {
  id: string
  /** which filter */ f: string
  p: Record<string, any>
  on: boolean
  op: number
  blend: Blend
}

export interface TextStyle {
  font: string
  weight: number
  italic: boolean
  size: number
  c: RGB
  track: number
  /** 0 is automatic */ lead: number
  base: number
  sx: number
  sy: number
  caps: '' | 'all' | 'small'
  under: boolean
  strike: boolean
  fauxBold?: boolean
  fauxItalic?: boolean
}
/** Runs of characters that share a look. Their lengths add up to the text's length. */
export interface TextRun {
  n: number
  s: TextStyle
}
export interface TextData {
  text: string
  runs: TextRun[]
  align: 'left' | 'center' | 'right' | 'justify'
  /** where the first line's baseline starts (point text), or the corner of the box */ x: number
  y: number
  box?: { w: number; h: number }
  /** turned and stretched by Free Transform: a, b, c, d, e, f as in canvas setTransform */ m: [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  warp?: { style: string; bend: number; h: number; v: number; vert?: boolean }
  aa: 'smooth' | 'crisp' | 'none'
  vertical?: boolean
}
export type Paint =
  | { k: 'none' }
  | { k: 'color'; c: RGB }
  | { k: 'gradient'; grad: Gradient; kind: GradKind; angle: number; scale: number; reverse?: boolean }
  | { k: 'pattern'; pat: PatternRef }
export interface ShapeData {
  subs: SubPath[]
  fill: Paint
  stroke: Paint
  sw: number
  align: 'center' | 'inside' | 'outside'
  cap: 'butt' | 'round' | 'square'
  join: 'miter' | 'round' | 'bevel'
  dash?: number[]
  /** what it was drawn as, so its corners and points can still be changed */ live?: {
    k: 'rect' | 'ellipse' | 'polygon' | 'star' | 'line' | 'custom'
    x: number
    y: number
    w: number
    h: number
    r?: number[]
    sides?: number
    inset?: number
    id?: string
  }
}

export interface Mask {
  s: Surface
  /** where its own 0,0 sits in the document */ x: number
  y: number
  on: boolean
  linked: boolean
  density: number
  feather: number
}
export interface Layer {
  id: string
  name: string
  kind: Kind
  vis: boolean
  /** 0 to 100 */ op: number
  fill: number
  blend: Blend
  clip?: boolean
  /** where the layer's own pixel 0,0 sits in the document. Whole numbers. */ x: number
  y: number
  lock?: { trans?: boolean; paint?: boolean; pos?: boolean; all?: boolean }
  color?: number
  /** which one-tap look made this layer */ preset?: string
  /** the picture: painted for pixel layers, drawn from the data below for text, shapes and smart objects */ pix?: Surface
  mask?: Mask
  vmask?: { subs: SubPath[]; on: boolean }
  fx?: Styles
  blendIf?: BlendIf
  /** channels switched off for this layer */ off?: { r?: boolean; g?: boolean; b?: boolean }
  /** groups: top layer first */ kids?: Layer[]
  open?: boolean
  text?: TextData
  shape?: ShapeData
  paint?: Exclude<Paint, { k: 'none' }>
  adj?: Adjust
  /** smart objects: the document inside, and how it's placed */ smart?: {
    doc: string
    /** corners in the document: tl, tr, br, bl */ quad: number[]
    warp?: number[]
    filters: FilterUse[]
    fmask?: Mask
    fon: boolean
  }
}
/** What's selected: one byte per pixel, 0 to 255, the size of the document. */
export interface Sel {
  w: number
  h: number
  a: Uint8Array
  /** x0, y0, x1, y1 around everything above 0 */ box: [number, number, number, number]
}
export interface Doc {
  id: string
  name: string
  w: number
  h: number
  dpi: number
  /** top layer first */ layers: Layer[]
  act: string[]
  /** paint on the layer or its mask */ on: 'pix' | 'mask' | 'fmask'
  sel: Sel | null
  /** quick mask: the selection while it's being painted */ quick?: Surface
  chans: { id: string; name: string; sel: Sel; vis?: boolean }[]
  paths: PathItem[]
  path: string | null
  guides: { v: number[]; h: number[] }
  light: { angle: number; alt: number }
  /** documents inside smart objects, by id */ inner: Record<string, Doc>
  /** patterns this document brought along */ pats: Record<string, { name: string; w: number; h: number; s: Surface }>
  frames?: { cur: number; loop: number; list: Frame[] }
}
export interface Frame {
  id: string
  delay: number
  /** what each layer looks like in this frame */ st: Record<string, { vis: boolean; op: number; x: number; y: number }>
}
export interface HistoryState {
  label: string
  doc: Doc
  snap?: boolean
}

// ---- brushes
export type Control = 'off' | 'fade' | 'pressure' | 'tilt' | 'dir' | 'init'
export interface Dyn {
  jit: number
  ctl: Control
  fade: number
  min: number
}
export interface Brush {
  id: string
  name: string
  group: string
  /** a round tip, or a picture tip found by id */ tip?: string
  size: number
  hard: number
  space: number
  /** spacing on */ spaceOn: boolean
  angle: number
  round: number
  flipX: boolean
  flipY: boolean
  shape: { on: boolean; size: Dyn; angle: Dyn; round: Dyn; flipX: boolean; flipY: boolean }
  scatter: { on: boolean; both: boolean; amt: Dyn; count: number; cjit: Dyn }
  tex: {
    on: boolean
    pat: string
    scale: number
    depth: number
    mode: 'multiply' | 'subtract' | 'darken' | 'overlay' | 'height'
    invert: boolean
    each: boolean
  }
  dual: {
    on: boolean
    tip?: string
    size: number
    space: number
    scatter: number
    count: number
    mode: 'multiply' | 'darken' | 'overlay' | 'colordodge' | 'linearburn'
  }
  color: { on: boolean; each: boolean; fb: Dyn; hue: number; sat: number; bri: number; pure: number }
  xfer: { on: boolean; op: Dyn; flow: Dyn }
  noise: boolean
  wet: boolean
  build: boolean
  smooth: boolean
  /** options bar */ op: number
  flow: number
  blend: Blend
  smoothing: number
}
/** A brush tip picture: one byte per pixel, 255 paints fully. */
export interface Tip {
  id: string
  name: string
  w: number
  h: number
  a: Uint8Array
}

/** Settings a filter or tool shows. */
export type Param =
  | {
      k: string
      name: string
      t: 'num'
      min: number
      max: number
      step?: number
      d: number
      unit?: string
      /** small numbers get more of the slider */ curve?: boolean
    }
  | { k: string; name: string; t: 'pick'; d: string; opts: [string, string][] }
  | { k: string; name: string; t: 'bool'; d: boolean }
  | { k: string; name: string; t: 'angle'; d: number }
  | { k: string; name: string; t: 'color'; d: RGB }
  | { k: string; name: string; t: 'point'; d: [number, number] }
  | { k: string; name: string; t: 'seed'; d: number }
  | { k: string; name: string; t: 'head' }
