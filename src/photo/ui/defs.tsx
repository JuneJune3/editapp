import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Bandage,
  BoxSelect,
  Brush as BrushI,
  Circle,
  CircleDashed,
  Crop,
  Diamond,
  Droplet,
  Droplets,
  Eraser,
  Feather,
  Flame,
  FlipHorizontal2,
  Grab,
  Hand,
  History as HistoryI,
  Lasso,
  LassoSelect,
  MousePointer,
  MousePointer2,
  Move,
  MoveHorizontal,
  PaintBucket,
  PenTool,
  Pencil,
  Pipette,
  Plus,
  Minus,
  Rainbow,
  Replace,
  RotateCw,
  Ruler,
  Scan,
  Search,
  Shapes,
  Sparkles,
  Spline,
  Square,
  SquareDashed,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Stamp,
  Star,
  Sunset,
  Target,
  Triangle,
  Type,
  Wand,
  WandSparkles,
  Waves,
  ZoomIn,
  ZoomOut,
  Crosshair,
  Hexagon,
  Slash,
  Blend as BlendI,
  Focus,
  Grid3x3,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { act, brushOf, doc, opt, ps, pset, setBrush, setOpt, type ToolId } from '../store'
import { align, layerBox } from '../ops'
import { actual, fillView, fit, turnTo } from '../engine'
import { fitRatio, cropEnd, cropStart, ov } from '../tools'
import type { Blend } from '../types'

/** Every tool: its name, key and picture. The pictures are EditApp's own set. */
const V =
  (d: string, o: { fill?: boolean } = {}) =>
  ({ size = 18 }: { size?: number }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={o.fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  )
const Row1 = V('M3 12h18M3 9v6M21 9v6'),
  Col1 = V('M12 3v18M9 3h6M9 21h6'),
  Poly = V('M4 19 6 6l8 5 6-6-2 14z'),
  Mag = V('M5 20C3 12 6 4 13 5M13 5l5 5-3 3-2-2-2 2 2 2-3 3-5-5M17 17l3 3'),
  Dodge = V('M10 14a5 5 0 1 0-5-5 5 5 0 0 0 5 5zM13.5 13.5 20 20'),
  Burn = V('M6 13c0-3 2-4 4-5 1-1 3-1 4 0l5 4c1 1 0 3-1 3l-3-1M6 13v4c0 2 2 3 4 3h4c3 0 4-2 4-5'),
  Persp = V('M7 5h10l4 15H3zM5 12.500h14M12 5v15'),
  Smudge = V(
    'M9 21c-3-1-4-4-4-7l1-8a1.500 1.500 0 0 1 3 0v5M9 11c1-1 3-1 3 0v1M12 12c1-1 3-1 3 0v1M15 13c1-1 3-1 3 1v2c0 3-2 5-5 5H9M13 4c2 0 2 2 4 2s2-2 4-2',
  ),
  VType = V('M6 4h8M10 4v9M17 10v10M14.500 17.500 17 20l2.500-2.500'),
  Convert = V('M4 20 12 5l8 15M12 5l-3 3M12 5l3 3'),
  Sponge = V('M4 10c0-3 3-4 8-4s8 1 8 4v4c0 3-3 4-8 4s-8-1-8-4zM8 11h.01M12 13h.01M16 11h.01M10 15h.01M14 9h.01'),
  Mixer = V(
    'M14 4c3-2 6 1 4 4l-6 7-3-3zM9 12l3 3c0 3-2 5-5 5H4c2-1 1-3 2-5 .5-1.500 1.500-3 3-3zM17 15c0 0 3 3 3 4.500a2 2 0 0 1-4 0C16 18 17 15 17 15z',
  ),
  RedEye = V('M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 12h.01')
export const TOOLS: Record<ToolId, { name: string; key: string; I: any; tip?: string }> = {
  move: { name: 'Move Tool', key: 'V', I: Move, tip: 'Drag layers, or the selected part of a layer.' },
  marquee: { name: 'Rectangular Marquee Tool', key: 'M', I: SquareDashed },
  ellipse: { name: 'Elliptical Marquee Tool', key: 'M', I: CircleDashed },
  row: { name: 'Single Row Marquee Tool', key: '', I: Row1 },
  column: { name: 'Single Column Marquee Tool', key: '', I: Col1 },
  lasso: { name: 'Lasso Tool', key: 'L', I: Lasso },
  polylasso: { name: 'Polygonal Lasso Tool', key: 'L', I: Poly },
  maglasso: { name: 'Magnetic Lasso Tool', key: 'L', I: Mag },
  object: { name: 'Object Selection Tool', key: 'W', I: BoxSelect, tip: 'Drag a box around something to select it.' },
  quick: { name: 'Quick Selection Tool', key: 'W', I: LassoSelect, tip: 'Brush over something and the selection finds its edges.' },
  wand: { name: 'Magic Wand Tool', key: 'W', I: Wand },
  crop: { name: 'Crop Tool', key: 'C', I: Crop },
  pcrop: { name: 'Perspective Crop Tool', key: 'C', I: Persp },
  eyedrop: { name: 'Eyedropper Tool', key: 'I', I: Pipette },
  sampler: { name: 'Color Sampler Tool', key: 'I', I: Target },
  ruler: { name: 'Ruler Tool', key: 'I', I: Ruler },
  spot: { name: 'Spot Healing Brush Tool', key: 'J', I: Bandage, tip: 'Paint over a blemish and it’s gone.' },
  heal: { name: 'Healing Brush Tool', key: 'J', I: Sparkles },
  patch: { name: 'Patch Tool', key: 'J', I: Replace },
  camove: { name: 'Content-Aware Move Tool', key: 'J', I: Grab },
  redeye: { name: 'Red Eye Tool', key: 'J', I: RedEye },
  brush: { name: 'Brush Tool', key: 'B', I: BrushI },
  pencil: { name: 'Pencil Tool', key: 'B', I: Pencil },
  recolor: { name: 'Color Replacement Tool', key: 'B', I: BlendI },
  mixer: { name: 'Mixer Brush Tool', key: 'B', I: Mixer },
  clone: { name: 'Clone Stamp Tool', key: 'S', I: Stamp },
  patstamp: { name: 'Pattern Stamp Tool', key: 'S', I: Grid3x3 },
  histbrush: { name: 'History Brush Tool', key: 'Y', I: HistoryI },
  eraser: { name: 'Eraser Tool', key: 'E', I: Eraser },
  bgeraser: { name: 'Background Eraser Tool', key: 'E', I: Scan },
  mageraser: { name: 'Magic Eraser Tool', key: 'E', I: WandSparkles },
  gradient: { name: 'Gradient Tool', key: 'G', I: Rainbow },
  bucket: { name: 'Paint Bucket Tool', key: 'G', I: PaintBucket },
  blur: { name: 'Blur Tool', key: '', I: Droplet },
  sharpen: { name: 'Sharpen Tool', key: '', I: Triangle },
  smudge: { name: 'Smudge Tool', key: '', I: Smudge },
  dodge: { name: 'Dodge Tool', key: 'O', I: Dodge },
  burn: { name: 'Burn Tool', key: 'O', I: Burn },
  sponge: { name: 'Sponge Tool', key: 'O', I: Sponge },
  pen: { name: 'Pen Tool', key: 'P', I: PenTool },
  freepen: { name: 'Freeform Pen Tool', key: 'P', I: Spline },
  addpt: { name: 'Add Anchor Point Tool', key: '', I: Plus },
  delpt: { name: 'Delete Anchor Point Tool', key: '', I: Minus },
  convert: { name: 'Convert Point Tool', key: '', I: Convert },
  type: { name: 'Horizontal Type Tool', key: 'T', I: Type },
  vtype: { name: 'Vertical Type Tool', key: 'T', I: VType },
  pathsel: { name: 'Path Selection Tool', key: 'A', I: MousePointer2 },
  direct: { name: 'Direct Selection Tool', key: 'A', I: MousePointer },
  rect: { name: 'Rectangle Tool', key: 'U', I: Square },
  oval: { name: 'Ellipse Tool', key: 'U', I: Circle },
  polygon: { name: 'Polygon Tool', key: 'U', I: Hexagon },
  star: { name: 'Star Tool', key: 'U', I: Star },
  line: { name: 'Line Tool', key: 'U', I: Slash },
  custom: { name: 'Custom Shape Tool', key: 'U', I: Shapes },
  hand: { name: 'Hand Tool', key: 'H', I: Hand },
  rotate: { name: 'Rotate View Tool', key: 'R', I: RotateCw },
  zoom: { name: 'Zoom Tool', key: 'Z', I: Search },
}
/** A setting in the options bar. Both layouts build their controls from these. */
export type Field =
  | {
      t: 'num'
      name: string
      v: number
      set: (v: number) => void
      min: number
      max: number
      step?: number
      unit?: string
      curve?: boolean
      main?: boolean
    }
  | { t: 'pick'; name: string; v: any; set: (v: any) => void; opts: [any, string][]; w?: number }
  | { t: 'bool'; name: string; v: boolean; set: (v: boolean) => void }
  | { t: 'seg'; name: string; v: string; set: (v: any) => void; opts: [string, ReactNode, string][] }
  | { t: 'btn'; name: string; run: () => void; I?: any; pri?: boolean; on?: boolean; off?: boolean }
  | { t: 'brush' | 'grad' | 'pattern' | 'shape' | 'fill' | 'stroke' | 'font' | 'fg' | 'sep' }
const o = (ns: string) => ({
  num: (k: string, name: string, d: number, min: number, max: number, x: Partial<Extract<Field, { t: 'num' }>> = {}): Field => ({
    t: 'num',
    name,
    v: opt(ns, k, d),
    set: v => setOpt(ns, k, v),
    min,
    max,
    ...x,
  }),
  pick: (k: string, name: string, d: any, opts: [any, string][], then?: () => void): Field => ({
    t: 'pick',
    name,
    v: opt(ns, k, d),
    set: v => {
      setOpt(ns, k, v)
      then?.()
    },
    opts,
  }),
  bool: (k: string, name: string, d = false): Field => ({ t: 'bool', name, v: opt(ns, k, d), set: v => setOpt(ns, k, v) }),
  seg: (k: string, name: string, d: string, opts: [string, ReactNode, string][]): Field => ({
    t: 'seg',
    name,
    v: opt(ns, k, d),
    set: v => setOpt(ns, k, v),
    opts,
  }),
})
const SEP: Field = { t: 'sep' },
  i = 14
const MODES = (ns = 'sel') =>
  o(ns).seg('mode', 'Mode', 'new', [
    ['new', <Square size={i} />, 'New selection'],
    ['add', <SquaresUnite size={i} />, 'Add to selection'],
    ['sub', <SquaresSubtract size={i} />, 'Subtract from selection'],
    ['int', <SquaresIntersect size={i} />, 'Intersect with selection'],
  ])
const b = (k: 'size' | 'op' | 'flow' | 'hard' | 'smoothing', name: string, x: Partial<Extract<Field, { t: 'num' }>> = {}): Field => ({
  t: 'num',
  name,
  v: brushOf()?.[k] ?? 0,
  set: v => setBrush({ [k]: v }),
  min: k === 'size' || k === 'op' || k === 'flow' ? 1 : 0,
  max: k === 'size' ? 3000 : 100,
  unit: k === 'size' ? 'px' : '%',
  curve: k === 'size',
  ...x,
})
const SIZE = () => b('size', 'Size', { main: true }),
  HARD = () => b('hard', 'Hardness'),
  OP = (n = 'Opacity') => b('op', n, { main: true }),
  FLOW = () => b('flow', 'Flow'),
  SMOOTH = () => b('smoothing', 'Smoothing')
const blendF = (): Field => ({
  t: 'pick',
  name: 'Mode',
  v: brushOf()?.blend ?? 'normal',
  set: (v: Blend) => setBrush({ blend: v }),
  opts: 'blend' as any,
})
const press = (k: 'size' | 'op', name: string): Field => {
  const b = brushOf()!,
    on = k === 'size' ? b.shape.on && b.shape.size.ctl === 'pressure' : b.xfer.on && b.xfer.op.ctl === 'pressure'
  return {
    t: 'btn',
    name,
    on,
    I: k === 'size' ? CircleDashed : Droplets,
    run: () =>
      setBrush(
        k === 'size'
          ? { shape: { ...b.shape, on: true, size: { ...b.shape.size, ctl: on ? 'off' : 'pressure' } } }
          : { xfer: { ...b.xfer, on: true, op: { ...b.xfer.op, ctl: on ? 'off' : 'pressure' } } },
      ),
  }
}
const SAMPLE: [string, string][] = [
    ['1', 'Point Sample'],
    ['3', '3 by 3 Average'],
    ['5', '5 by 5 Average'],
    ['11', '11 by 11 Average'],
    ['31', '31 by 31 Average'],
    ['51', '51 by 51 Average'],
    ['101', '101 by 101 Average'],
  ],
  LAYERS: [string, string][] = [
    ['layer', 'Current Layer'],
    ['below', 'Current & Below'],
    ['all', 'All Layers'],
  ]
const symF = (): Field => ({
  t: 'pick',
  name: 'Symmetry',
  v: opt('sym', 'k', ''),
  set: v => setOpt('sym', 'k', v),
  opts: [
    ['', 'Symmetry Off'],
    ['v', 'Vertical'],
    ['h', 'Horizontal'],
    ['both', 'Dual Axis'],
    ['radial', 'Radial'],
    ['mandala', 'Mandala'],
  ],
})
export function fields(t: ToolId): Field[] {
  const s = o('sel'),
    sh = o('shape')
  switch (t) {
    case 'move': {
      const al = (k: any, I: any, name: string): Field => ({ t: 'btn', name, I, run: () => align(k) })
      return [
        o('move').bool('auto', 'Auto-Select', matchMedia('(pointer:coarse)').matches),
        o('move').pick('group', 'Auto-select what', false, [
          [false, 'Layer'],
          [true, 'Group'],
        ]),
        o('move').bool('controls', 'Show Transform Controls'),
        SEP,
        al('l', AlignStartVertical, 'Align left edges'),
        al('c', AlignCenterVertical, 'Align horizontal centers'),
        al('r', AlignEndVertical, 'Align right edges'),
        al('t', AlignStartHorizontal, 'Align top edges'),
        al('m', AlignCenterHorizontal, 'Align vertical centers'),
        al('b', AlignEndHorizontal, 'Align bottom edges'),
        al('dh', AlignHorizontalDistributeCenter, 'Distribute horizontally'),
        al('dv', AlignVerticalDistributeCenter, 'Distribute vertically'),
      ]
    }
    case 'marquee':
    case 'ellipse': {
      const st = opt('sel', 'style', 'normal')
      return [
        MODES(),
        s.num('feather', 'Feather', 0, 0, 1000, { unit: 'px', curve: true, main: true }),
        ...(t === 'ellipse' ? [s.bool('aa', 'Anti-alias', true)] : []),
        s.pick('style', 'Style', 'normal', [
          ['normal', 'Normal'],
          ['ratio', 'Fixed Ratio'],
          ['size', 'Fixed Size'],
        ]),
        ...(st !== 'normal'
          ? [
              s.num('rw', 'Width', 1, 0.1, 10000, { step: st === 'ratio' ? 0.1 : 1 }),
              s.num('rh', 'Height', 1, 0.1, 10000, { step: st === 'ratio' ? 0.1 : 1 }),
            ]
          : []),
        SEP,
        MASKBTN,
      ]
    }
    case 'row':
    case 'column':
      return [MODES(), s.num('feather', 'Feather', 0, 0, 1000, { unit: 'px', curve: true })]
    case 'lasso':
    case 'polylasso':
    case 'maglasso':
      return [
        MODES(),
        s.num('feather', 'Feather', 0, 0, 1000, { unit: 'px', curve: true, main: true }),
        s.bool('aa', 'Anti-alias', true),
        SEP,
        MASKBTN,
      ]
    case 'object':
      return [MODES(), SEP, SUBJ, MASKBTN]
    case 'quick':
      return [MODES(), SIZE(), o('quick').bool('all', 'Sample All Layers'), SEP, SUBJ, MASKBTN]
    case 'wand':
      return [
        MODES(),
        o('wand').pick('sample', 'Sample Size', '1', SAMPLE),
        o('wand').num('tol', 'Tolerance', 32, 0, 255, { main: true }),
        o('wand').bool('aa', 'Anti-alias', true),
        o('wand').bool('contig', 'Contiguous', true),
        o('wand').bool('all', 'Sample All Layers'),
        SEP,
        SUBJ,
        MASKBTN,
      ]
    case 'crop': {
      const r = opt('crop', 'ratio', 'free'),
        c = o('crop')
      return [
        c.pick(
          'ratio',
          'Ratio',
          'free',
          [
            ['free', 'Free'],
            ['orig', 'Original Ratio'],
            ['1:1', '1 : 1 (Square)'],
            ['4:5', '4 : 5'],
            ['5:4', '5 : 4'],
            ['3:4', '3 : 4'],
            ['4:3', '4 : 3'],
            ['2:3', '2 : 3'],
            ['3:2', '3 : 2'],
            ['9:16', '9 : 16'],
            ['16:9', '16 : 9'],
            ['custom', 'Custom Ratio'],
            ['size', 'W × H in pixels'],
          ],
          fitRatio,
        ),
        ...(r === 'custom' || r === 'size'
          ? [
              {
                ...c.num('w', 'Width', r === 'size' ? 1080 : 1, 1, 20000),
                set: (v: number) => {
                  setOpt('crop', 'w', v)
                  fitRatio()
                },
              } as Field,
              {
                ...c.num('h', 'Height', r === 'size' ? 1080 : 1, 1, 20000),
                set: (v: number) => {
                  setOpt('crop', 'h', v)
                  fitRatio()
                },
              } as Field,
            ]
          : []),
        {
          t: 'num',
          name: 'Straighten',
          v: Math.round(((ov.crop?.a ?? 0) * 1800) / Math.PI) / 10,
          set: v => {
            if (!ov.crop) cropStart()
            ov.crop!.a = (v * Math.PI) / 180
            pset(s => ({ tick: s.tick + 1 }))
          },
          min: -45,
          max: 45,
          step: 0.1,
          unit: '°',
          main: true,
        },
        c.pick('over', 'Overlay', 'thirds', [
          ['thirds', 'Rule of Thirds'],
          ['grid', 'Grid'],
          ['diagonal', 'Diagonal'],
          ['golden', 'Golden Ratio'],
          ['none', 'No Overlay'],
        ]),
        c.bool('del', 'Delete Cropped Pixels', true),
        SEP,
        {
          t: 'btn',
          name: 'Cancel',
          run: () => {
            cropEnd(false)
            cropStart()
          },
        },
        { t: 'btn', name: 'Crop', pri: true, run: () => cropEnd(true) },
      ]
    }
    case 'pcrop':
      return [
        { t: 'btn', name: 'Cancel', run: () => cropEnd(false) },
        { t: 'btn', name: 'Crop', pri: true, off: !ov.quad, run: () => cropEnd(true) },
      ]
    case 'eyedrop':
      return [
        o('eyedrop').pick('sample', 'Sample Size', '1', SAMPLE),
        o('eyedrop').pick('from', 'Sample', 'all', [
          ['all', 'All Layers'],
          ['layer', 'Current Layer'],
        ]),
        o('eyedrop').pick('to', 'Sets', 'fg', [
          ['fg', 'Foreground color'],
          ['bg', 'Background color'],
        ]),
      ]
    case 'sampler':
      return [
        o('eyedrop').pick('sample', 'Sample Size', '1', SAMPLE),
        { t: 'btn', name: 'Clear All', off: !ps().samples.length, run: () => pset({ samples: [] }) },
      ]
    case 'ruler': {
      const r = ps().ruler,
        a = r ? (Math.atan2(r[1] - r[3], r[2] - r[0]) * 180) / Math.PI : 0
      return [
        ...(r
          ? [
              {
                t: 'btn',
                name: `L ${Math.hypot(r[2] - r[0], r[3] - r[1]).toFixed(1)} px   A ${a.toFixed(1)}°   W ${Math.abs(r[2] - r[0]).toFixed(0)}   H ${Math.abs(r[3] - r[1]).toFixed(0)}`,
                run: () => {},
                off: true,
              } as Field,
            ]
          : []),
        {
          t: 'btn',
          name: 'Straighten Layer',
          off: !r,
          run: () =>
            void import('../ops').then(O =>
              import('../bend').then(B => {
                const l = act(),
                  b = l && layerBox(l)
                if (!l || !b) return
                let k = a
                while (k > 45) k -= 90
                while (k < -45) k += 90
                const t = (k * Math.PI) / 180,
                  x = (b[0] + b[2]) / 2,
                  y = (b[1] + b[3]) / 2
                O.setLayer('Straighten Layer', q =>
                  O.transformed(
                    q,
                    {
                      m: B.about(x, y, Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)),
                      from: [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]],
                    },
                    doc(),
                  ),
                )
                pset({ ruler: null })
              }),
            ),
        },
        { t: 'btn', name: 'Clear', off: !r, run: () => pset({ ruler: null }) },
      ]
    }
    case 'spot':
      return [
        { t: 'brush' },
        SIZE(),
        HARD(),
        o('spot').seg('type', 'Type', 'aware', [
          ['aware', 'Content-Aware', 'Fill from what’s around'],
          ['match', 'Proximity Match', 'Copy a clean spot nearby'],
        ]),
        o('spot').pick('sample', 'Sample', 'layer', [
          ['layer', 'Current Layer'],
          ['all', 'All Layers'],
        ]),
      ]
    case 'heal':
      return [
        { t: 'brush' },
        SIZE(),
        HARD(),
        SRC,
        o('heal').pick('sample', 'Sample', 'layer', LAYERS),
        o('heal').bool('aligned', 'Aligned', true),
        o('heal').num('diffuse', 'Diffusion', 5, 1, 7),
      ]
    case 'patch':
      return [
        MODES(),
        o('patch').seg('mode', 'Patch', 'source', [
          ['source', 'Source', 'Drag the bad part onto a good part'],
          ['dest', 'Destination', 'Drag a good part over the bad part'],
        ]),
      ]
    case 'camove':
      return [
        MODES(),
        o('camove').seg('mode', 'Mode', 'move', [
          ['move', 'Move', 'Move it and fill the hole'],
          ['extend', 'Extend', 'Make a copy that blends in'],
        ]),
      ]
    case 'redeye':
      return [
        o('redeye').num('size', 'Pupil Size', 50, 1, 100, { unit: '%', main: true }),
        o('redeye').num('dark', 'Darken Amount', 50, 1, 100, { unit: '%' }),
      ]
    case 'brush':
      return [
        { t: 'brush' },
        blendF(),
        SIZE(),
        OP(),
        press('op', 'Pressure changes opacity'),
        FLOW(),
        { t: 'btn', name: 'Airbrush', I: Flame, on: brushOf()?.build, run: () => setBrush({ build: !brushOf()!.build }) },
        SMOOTH(),
        press('size', 'Pressure changes size'),
        symF(),
      ]
    case 'pencil':
      return [{ t: 'brush' }, blendF(), SIZE(), OP(), SMOOTH(), press('size', 'Pressure changes size'), symF()]
    case 'recolor':
      return [
        { t: 'brush' },
        SIZE(),
        HARD(),
        o('recolor').pick('how', 'Mode', 'color', [
          ['hue', 'Hue'],
          ['saturation', 'Saturation'],
          ['color', 'Color'],
          ['luminosity', 'Luminosity'],
        ]),
        o('recolor').num('tol', 'Tolerance', 30, 1, 100, { unit: '%', main: true }),
      ]
    case 'mixer':
      return [
        { t: 'brush' },
        SIZE(),
        o('mixer').num('wet', 'Wet', 50, 0, 100, { unit: '%', main: true }),
        o('mixer').num('load', 'Load', 50, 1, 100, { unit: '%' }),
        o('mixer').num('mix', 'Mix', 50, 0, 100, { unit: '%' }),
        FLOW(),
        SMOOTH(),
      ]
    case 'clone':
      return [
        { t: 'brush' },
        blendF(),
        SIZE(),
        HARD(),
        OP(),
        FLOW(),
        SRC,
        o('clone').bool('aligned', 'Aligned', true),
        o('clone').pick('sample', 'Sample', 'layer', LAYERS),
      ]
    case 'patstamp':
      return [{ t: 'brush' }, blendF(), SIZE(), OP(), FLOW(), { t: 'pattern' }]
    case 'histbrush':
      return [{ t: 'brush' }, blendF(), SIZE(), OP(), FLOW()]
    case 'eraser':
      return [
        { t: 'brush' },
        o('eraser').pick('mode', 'Mode', 'brush', [
          ['brush', 'Brush'],
          ['pencil', 'Pencil'],
        ]),
        SIZE(),
        HARD(),
        OP(),
        FLOW(),
        SMOOTH(),
        symF(),
      ]
    case 'bgeraser':
      return [
        SIZE(),
        HARD(),
        o('bgeraser').num('tol', 'Tolerance', 35, 1, 100, { unit: '%', main: true }),
        o('bgeraser').pick('once', 'Sampling', false, [
          [false, 'Continuous'],
          [true, 'Once'],
        ]),
      ]
    case 'mageraser':
      return [
        o('mageraser').num('tol', 'Tolerance', 32, 0, 255, { main: true }),
        o('mageraser').bool('aa', 'Anti-alias', true),
        o('mageraser').bool('contig', 'Contiguous', true),
        o('mageraser').bool('all', 'Sample All Layers'),
        o('mageraser').num('op', 'Opacity', 100, 1, 100, { unit: '%' }),
      ]
    case 'gradient':
      return [
        { t: 'grad' },
        o('gradient').seg('kind', 'Type', 'linear', [
          ['linear', <MoveHorizontal size={i} />, 'Linear'],
          ['radial', <Circle size={i} />, 'Radial'],
          ['angle', <Sunset size={i} />, 'Angle'],
          ['reflected', <FlipHorizontal2 size={i} />, 'Reflected'],
          ['diamond', <Diamond size={i} />, 'Diamond'],
        ]),
        o('gradient').pick('blend', 'Mode', 'normal', 'blend' as any),
        o('gradient').num('op', 'Opacity', 100, 1, 100, { unit: '%', main: true }),
        o('gradient').bool('reverse', 'Reverse'),
        o('gradient').bool('dither', 'Dither', true),
      ]
    case 'bucket':
      return [
        o('bucket').pick('with', 'Fill with', 'fg', [
          ['fg', 'Foreground'],
          ['pattern', 'Pattern'],
        ]),
        ...(opt('bucket', 'with', 'fg') === 'pattern' ? [{ t: 'pattern' } as Field] : []),
        o('bucket').pick('blend', 'Mode', 'normal', 'blend' as any),
        o('bucket').num('op', 'Opacity', 100, 1, 100, { unit: '%' }),
        o('bucket').num('tol', 'Tolerance', 32, 0, 255, { main: true }),
        o('bucket').bool('aa', 'Anti-alias', true),
        o('bucket').bool('contig', 'Contiguous', true),
        o('bucket').bool('all', 'All Layers'),
      ]
    case 'blur':
    case 'sharpen':
      return [{ t: 'brush' }, SIZE(), HARD(), OP('Strength')]
    case 'smudge':
      return [{ t: 'brush' }, SIZE(), HARD(), OP('Strength'), o('smudge').bool('finger', 'Finger Painting')]
    case 'dodge':
    case 'burn':
      return [
        { t: 'brush' },
        SIZE(),
        HARD(),
        o(t).pick('range', 'Range', 'mid', [
          ['sh', 'Shadows'],
          ['mid', 'Midtones'],
          ['hi', 'Highlights'],
        ]),
        OP('Exposure'),
        o(t).bool('protect', 'Protect Tones', true),
      ]
    case 'sponge':
      return [
        { t: 'brush' },
        SIZE(),
        HARD(),
        o('sponge').pick('mode', 'Mode', 'desat', [
          ['desat', 'Desaturate'],
          ['sat', 'Saturate'],
        ]),
        OP('Flow'),
        o('sponge').bool('vib', 'Vibrance', true),
      ]
    case 'pen':
    case 'freepen':
      return [
        o('pen').pick('mode', 'Makes a', 'path', [
          ['shape', 'Shape'],
          ['path', 'Path'],
        ]),
        ...(opt('pen', 'mode', 'path') === 'shape' ? [{ t: 'fill' } as Field, { t: 'stroke' } as Field] : PATHBTNS),
        o('pen').pick('op', 'Path operation', 'add', [
          ['add', 'Combine Shapes'],
          ['sub', 'Subtract Front Shape'],
          ['int', 'Intersect Shape Areas'],
          ['xor', 'Exclude Overlapping'],
        ]),
        o('pen').bool('auto', 'Auto Add/Delete', true),
      ]
    case 'addpt':
    case 'delpt':
    case 'convert':
    case 'pathsel':
    case 'direct':
      return [...PATHBTNS]
    case 'type':
    case 'vtype':
      return [
        { t: 'font' },
        o('type').seg('align', 'Align', 'left', [
          ['left', <AlignLeft size={i} />, 'Left align text'],
          ['center', <AlignCenter size={i} />, 'Center text'],
          ['right', <AlignRight size={i} />, 'Right align text'],
          ['justify', <AlignJustify size={i} />, 'Justify text'],
        ]),
        { t: 'fg' },
        { t: 'btn', name: 'Warp Text', I: Waves, off: act()?.kind !== 'text', run: () => pset({ dlg: { k: 'textwarp' } }) },
        { t: 'btn', name: 'Character and Paragraph', I: Type, run: () => pset(s => ({ panels: { ...s.panels, char: !s.panels.char } })) },
      ]
    case 'rect':
    case 'oval':
    case 'polygon':
    case 'star':
    case 'line':
    case 'custom':
      return [
        sh.pick('mode', 'Draw a', 'shape', [
          ['shape', 'Shape'],
          ['path', 'Path'],
          ['pixels', 'Pixels'],
        ]),
        { t: 'fill' },
        { t: 'stroke' },
        sh.num('sw', 'Stroke width', 3, 0, 500, { unit: 'px', curve: true }),
        ...(t === 'custom' ? [{ t: 'shape' } as Field] : []),
        ...(t === 'polygon' ? [sh.num('sides', 'Sides', 6, 3, 100)] : []),
        ...(t === 'star' ? [sh.num('points', 'Points', 5, 3, 100), sh.num('inset', 'Star Ratio', 50, 1, 99, { unit: '%' })] : []),
        ...(t === 'line'
          ? [
              sh.num('weight', 'Weight', 6, 1, 1000, { unit: 'px', curve: true }),
              sh.bool('as', 'Arrow at start'),
              sh.bool('ae', 'Arrow at end'),
            ]
          : []),
        ...(t === 'rect' || t === 'polygon' || t === 'star'
          ? [sh.num('radius', 'Corner Radius', 0, 0, 2000, { unit: 'px', curve: true, main: true })]
          : []),
      ]
    case 'hand':
      return [
        { t: 'btn', name: '100%', run: () => actual() },
        { t: 'btn', name: 'Fit Screen', run: () => fit() },
        { t: 'btn', name: 'Fill Screen', run: () => fillView() },
      ]
    case 'rotate':
      return [{ t: 'btn', name: 'Reset View', run: () => turnTo(0) }]
    case 'zoom':
      return [
        o('zoom').seg('dir', 'Zoom', 'in', [
          ['in', <ZoomIn size={i} />, 'Zoom in'],
          ['out', <ZoomOut size={i} />, 'Zoom out'],
        ]),
        o('zoom').bool('wheel', 'Zoom With Scroll Wheel'),
        { t: 'btn', name: '100%', run: () => actual() },
        { t: 'btn', name: 'Fit Screen', run: () => fit() },
        { t: 'btn', name: 'Fill Screen', run: () => fillView() },
      ]
  }
}
const MASKBTN: Field = { t: 'btn', name: 'Select and Mask…', I: Feather, run: () => void import('../refine').then(r => r.start()) },
  SUBJ: Field = { t: 'btn', name: 'Select Subject', I: Focus, run: () => void import('../tools').then(t => t.selectSubject()) }
const SRC: Field = {
  t: 'btn',
  name: 'Set source',
  I: Crosshair,
  get on() {
    return opt('clone', 'setting', false)
  },
  run: () => setOpt('clone', 'setting', !opt('clone', 'setting', false)),
} as any
const PATHBTNS: Field[] = [
  { t: 'btn', name: 'Selection…', run: () => pset({ dlg: { k: 'pathsel' } }) },
  { t: 'btn', name: 'Mask', run: () => void import('../ops').then(o => o.vmaskFromPath()) },
  {
    t: 'btn',
    name: 'Shape',
    run: () =>
      void import('../tools').then(t => {
        const w = t.workPath()
        if (w) t.addShape(w.subs, 'Shape')
      }),
  },
  { t: 'btn', name: 'Stroke…', run: () => pset({ dlg: { k: 'pathstroke' } }) },
]
