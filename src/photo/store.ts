import { create } from 'zustand'
import type { Brush, Doc, Gradient, HistoryState, Layer, RGB } from './types'
import type { Rect } from './gpu'
import { active, find, weigh } from './doc'
import { isPhone } from '../ui/platform'
import { BRUSHES } from './presets/brushes'
import { GRADIENTS } from './presets/gradients'

export interface View {
  z: number
  x: number
  y: number
  r: number
}
/** An open document, everything done to it, and how it's being looked at. */
export interface Open {
  id: string
  doc: Doc
  hist: HistoryState[]
  at: number
  view: View | null
  saved: Doc | null
  /** the step the history brush paints from */ src: number
  file?: string
  /** a document inside a smart object: who it belongs to */ of?: { id: string; layer: string; inner: string }
}
export type ToolId =
  | 'move'
  | 'marquee'
  | 'ellipse'
  | 'row'
  | 'column'
  | 'lasso'
  | 'polylasso'
  | 'maglasso'
  | 'object'
  | 'quick'
  | 'wand'
  | 'crop'
  | 'pcrop'
  | 'eyedrop'
  | 'sampler'
  | 'ruler'
  | 'spot'
  | 'heal'
  | 'patch'
  | 'camove'
  | 'redeye'
  | 'brush'
  | 'pencil'
  | 'recolor'
  | 'mixer'
  | 'clone'
  | 'patstamp'
  | 'histbrush'
  | 'eraser'
  | 'bgeraser'
  | 'mageraser'
  | 'gradient'
  | 'bucket'
  | 'blur'
  | 'sharpen'
  | 'smudge'
  | 'dodge'
  | 'burn'
  | 'sponge'
  | 'pen'
  | 'freepen'
  | 'addpt'
  | 'delpt'
  | 'convert'
  | 'type'
  | 'vtype'
  | 'pathsel'
  | 'direct'
  | 'rect'
  | 'oval'
  | 'polygon'
  | 'star'
  | 'line'
  | 'custom'
  | 'hand'
  | 'rotate'
  | 'zoom'
export type PanelId =
  | 'color'
  | 'swatches'
  | 'gradients'
  | 'patterns'
  | 'shapes'
  | 'navigator'
  | 'histogram'
  | 'info'
  | 'properties'
  | 'adjustments'
  | 'styles'
  | 'layers'
  | 'channels'
  | 'paths'
  | 'history'
  | 'actions'
  | 'brushes'
  | 'brushset'
  | 'char'
  | 'para'
  | 'source'
  | 'frames'
  | 'presets'
export interface Dlg {
  k: string
  [x: string]: any
}
export interface PS {
  docs: Open[]
  cur: string | null
  tool: ToolId
  /** which tool of each group shows */ face: Record<string, ToolId>
  fg: RGB
  bg: RGB
  swatches: RGB[]
  grad: Gradient
  pattern: string
  shape: string
  /** options of every tool */ opt: Record<string, any>
  brush: Record<string, Brush>
  ownBrushes: Brush[]
  dlg: Dlg | null
  /** something in progress that has to be confirmed or cancelled */ mode:
    null | 'transform' | 'crop' | 'type' | 'liquify' | 'refine' | 'pcrop'
  panels: Record<PanelId, boolean>
  show: {
    rulers: boolean
    grid: boolean
    guides: boolean
    snap: boolean
    edges: boolean
    pixels: boolean
    bars: boolean
    screen: 0 | 1 | 2
  }
  /** look at a single channel: r, g, b, a mask, or an id of a saved selection */ chan: string | null
  busy: string | null
  tick: number
  clone: { doc: string; x: number; y: number; dx: number; dy: number; set: boolean }
  pathPts: number[]
  pathSub: number
  ruler: number[] | null
  samples: [number, number][]
}
const BASE = (id: string, v: Partial<Brush> = {}): Brush => ({ ...(BRUSHES.find(b => b.name === id) ?? BRUSHES[0]), ...v })
const soft = 'Soft Round',
  hard = 'Hard Round'
export const usePhoto = create<PS>(() => ({
  docs: [],
  cur: null,
  tool: 'move',
  face: {},
  fg: [0, 0, 0],
  bg: [1, 1, 1],
  swatches: [],
  grad: GRADIENTS[0].items[0],
  pattern: '',
  shape: '',
  opt: {},
  brush: {
    brush: BASE(soft, { size: 60 }),
    pencil: BASE(hard, { size: 5 }),
    recolor: BASE(soft, { size: 60 }),
    mixer: BASE(soft, { size: 70 }),
    clone: BASE(soft, { size: 80 }),
    patstamp: BASE(soft, { size: 80 }),
    histbrush: BASE(soft, { size: 80 }),
    eraser: BASE(soft, { size: 80 }),
    bgeraser: BASE(hard, { size: 100 }),
    spot: BASE(hard, { size: 40, hard: 80 }),
    heal: BASE(hard, { size: 40, hard: 70 }),
    blur: BASE(soft, { size: 60, op: 50 }),
    sharpen: BASE(soft, { size: 60, op: 50 }),
    smudge: BASE(soft, { size: 60, op: 50, space: 8 }),
    dodge: BASE(soft, { size: 90, op: 50 }),
    burn: BASE(soft, { size: 90, op: 50 }),
    sponge: BASE(soft, { size: 90, op: 50 }),
    quick: BASE(hard, { size: 40 }),
  },
  ownBrushes: [],
  dlg: null,
  mode: null,
  panels: {
    color: true,
    swatches: false,
    gradients: false,
    patterns: false,
    shapes: false,
    navigator: false,
    histogram: false,
    info: false,
    properties: false,
    adjustments: true,
    styles: false,
    layers: true,
    channels: false,
    paths: false,
    history: false,
    actions: false,
    brushes: false,
    brushset: false,
    char: false,
    para: false,
    source: false,
    frames: false,
    presets: false,
  },
  show: { rulers: false, grid: false, guides: true, snap: true, edges: true, pixels: true, bars: true, screen: 0 },
  chan: null,
  busy: null,
  tick: 0,
  clone: { doc: '', x: 0, y: 0, dx: 0, dy: 0, set: false },
  pathPts: [],
  pathSub: -1,
  ruler: null,
  samples: [],
}))
export const ps = usePhoto.getState,
  pset = usePhoto.setState
export const open = (s = ps()) => s.docs.find(o => o.id === s.cur) ?? null
export const doc = (s = ps()): Doc => open(s)!.doc
export const act = (s = ps()): Layer | undefined => {
  const o = open(s)
  return o ? active(o.doc) : undefined
}
export const useDoc = <T>(f: (d: Doc, s: PS) => T): T => usePhoto(s => f(open(s)!.doc, s))
/** Told what part of the picture changed. The screen listens. */
export const watch: { dirty: (r: Rect | null) => void; saved: () => void; toast: (t: string, bad?: boolean) => void } = {
  dirty: () => {},
  saved: () => {},
  toast: () => {},
}
export const say = (t: string, bad = false) => watch.toast(t, bad)
export const fail = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  if (m !== 'cancelled') {
    console.warn(e)
    say(m, true)
  }
}
let merge: string | null = null
/** Slider drags and typing count as one step until this is called. */
export const seal = () => {
  merge = null
}
const setOpen = (f: (o: Open) => Open) => pset(s => ({ docs: s.docs.map(o => (o.id === s.cur ? f(o) : o)), tick: s.tick + 1 }))
const LIMIT = isPhone ? 180e6 : 900e6
/** While healing is worked out, the brushed spot shows as a layer of its own. It's never part of the picture. */
export const HEAL = '~heal'
export const settled = (d: Doc): Doc => (d.layers.some(l => l.id === HEAL) ? { ...d, layers: d.layers.filter(l => l.id !== HEAL) } : d)
/** Change the document as one step in the history. */
export function edit(label: string, f: (d: Doc) => Doc, o: { merge?: string; dirty?: Rect | null } = {}) {
  const c = open()
  if (!c) return
  const d = f(settled(c.doc)),
    base = c.hist[c.at]?.doc
  if (d === c.doc && d === base) return
  const again = !!o.merge && o.merge === merge && c.at === c.hist.length - 1 && c.at > 0
  let hist = again ? [...c.hist.slice(0, -1), { label, doc: d }] : [...c.hist.slice(0, c.at + 1), { label, doc: d }],
    at = hist.length - 1,
    src = c.src
  if (!again && at > 6 && (at > (isPhone ? 40 : 100) || (at % 4 === 0 && weigh(hist.map(h => h.doc)) > LIMIT))) {
    hist = hist.slice(Math.max(1, Math.floor(at / 4)))
    src = Math.max(0, src - (at - hist.length + 1))
    at = hist.length - 1
  }
  merge = o.merge ?? null
  setOpen(x => ({ ...x, doc: d, hist, at, src }))
  watch.dirty(o.dirty === undefined ? null : o.dirty)
  watch.saved()
}
/** Show something without making it a step yet (while painting or dragging). */
export function show(d: Doc, dirty: Rect | null = null) {
  setOpen(o => ({ ...o, doc: d }))
  watch.dirty(dirty)
}
/** Back to the last finished step. */
export const revert = (dirty: Rect | null = null) => {
  const o = open()
  if (o) show(o.hist[o.at].doc, dirty)
}
/** Selecting layers and similar things that aren't worth a step. */
export const quiet = (f: (d: Doc) => Doc) => {
  setOpen(o => {
    const d = f(o.doc),
      b = o.hist[o.at].doc
    return { ...o, doc: d, hist: o.hist.map((h, i) => (i === o.at ? { ...h, doc: b === o.doc ? d : f(b) } : h)) }
  })
}
export function go(i: number) {
  const o = open()
  if (!o || i < 0 || i >= o.hist.length) return
  merge = null
  setOpen(x => ({ ...x, at: i, doc: { ...x.hist[i].doc } }))
  setOpen(x => ({ ...x, hist: x.hist.map((h, k) => (k === i ? { ...h, doc: x.doc } : h)) }))
  watch.dirty(null)
  watch.saved()
}
export const undo = () => {
    const o = open()
    if (o) go(o.at - 1)
  },
  redo = () => {
    const o = open()
    if (o) go(o.at + 1)
  }
export const pick = (ids: string[], on: Doc['on'] = 'pix') => {
  quiet(d => ({ ...d, act: ids, on }))
  pset({ chan: null })
}
export function openDoc(d: Doc, o: Partial<Open> = {}) {
  pset(s => ({
    docs: [
      ...s.docs.filter(x => x.id !== (o.id ?? d.id)),
      {
        id: o.id ?? d.id,
        doc: d,
        hist: [{ label: o.of ? 'Open Contents' : 'Open', doc: d }],
        at: 0,
        view: null,
        saved: null,
        src: 0,
        ...o,
      },
    ],
    cur: o.id ?? d.id,
    tick: s.tick + 1,
    mode: null,
    chan: null,
  }))
  merge = null
  watch.dirty(null)
  if (!o.of) watch.saved()
}
export const switchTo = (id: string) => {
  pset(s => ({ cur: id, mode: null, chan: null, pathPts: [], pathSub: -1, tick: s.tick + 1 }))
  merge = null
  watch.dirty(null)
}
export const dropDoc = (id: string) =>
  pset(s => {
    const i = s.docs.findIndex(o => o.id === id),
      docs = s.docs.filter(o => o.id !== id && o.of?.id !== id)
    return {
      docs,
      cur: s.cur === id || !docs.some(o => o.id === s.cur) ? (docs[Math.min(i, docs.length - 1)]?.id ?? null) : s.cur,
      tick: s.tick + 1,
      mode: null,
      chan: null,
    }
  })
export const setView = (v: Partial<View>) =>
  pset(s => ({ docs: s.docs.map(o => (o.id === s.cur && o.view ? { ...o, view: { ...o.view, ...v } } : o)) }))
export const lay = (id: string) => find(doc().layers, id)
/** Settings of a tool, with what it starts with. */
type Wide<T> = T extends string ? string : T extends number ? number : T extends boolean ? boolean : T
export const opt = <T>(t: string, k: string, d: T, s = ps()): Wide<T> => s.opt[t + '.' + k] ?? d
export const setOpt = (t: string, k: string, v: any) => pset(s => ({ opt: { ...s.opt, [t + '.' + k]: v } }))
export const brushOf = (t: string = ps().tool, s = ps()): Brush | undefined => s.brush[t]
export const setBrush = (v: Partial<Brush>, t: string = ps().tool) =>
  pset(s => (s.brush[t] ? { brush: { ...s.brush, [t]: { ...s.brush[t], ...v } } } : {}))
