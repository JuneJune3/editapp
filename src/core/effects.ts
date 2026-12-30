/** Effect catalogue: names, categories and parameters. No GPU code here, so every platform can share it. */
import { PLUS_EFFECTS } from '../plus/list'
import { adjustMore, effectsMore } from './effectsMore'
import { FILTERS } from './filters'
type ParamKind = 'num' | 'angle' | 'color' | 'bool' | 'select' | 'point'
export interface Param {
  id: string
  name: string
  kind: ParamKind
  def: number | number[] | boolean
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: string[]
}
export interface EffectDef {
  type: string
  name: string
  cat: string
  params: Param[]
  hint?: string
  moves?: boolean
  tags?: string
}

const n = (id: string, name: string, def: number, min: number, max: number, unit = '', step = 0): Param => ({
  id,
  name,
  kind: 'num',
  def,
  min,
  max,
  unit,
  step: step || (max - min > 20 ? 1 : 0.01),
})
const ang = (id: string, name: string, def = 0): Param => ({ id, name, kind: 'angle', def, min: -3600, max: 3600, unit: '°', step: 1 })
const col = (id: string, name: string, def: number[]): Param => ({ id, name, kind: 'color', def })
const chk = (id: string, name: string, def: boolean): Param => ({ id, name, kind: 'bool', def })
const sel = (id: string, name: string, options: string[], def = 0): Param => ({ id, name, kind: 'select', def, options })
const pt = (id = 'center', name = 'Center'): Param => ({ id, name, kind: 'point', def: [50, 50], unit: '%', step: 0.5 })
const EDGE = sel('edge', 'Edges', ['Transparent', 'Stretch', 'Mirror', 'Repeat'], 2)

export const LOOKS = FILTERS.map(f => f.name),
  MAKE = { n, ang, col, chk, sel, pt, EDGE }

export const EFFECTS: EffectDef[] = [
  // ---- motion
  {
    type: 'shake',
    name: 'Shake',
    cat: 'Motion',
    moves: true,
    tags: 'camera earthquake impact',
    hint: 'Turn on motion blur for the layer to blur the shake',
    params: [
      n('amp', 'Amplitude', 40, 0, 600, 'px'),
      n('freq', 'Frequency', 8, 0, 60, '/s', 0.1),
      n('x', 'Horizontal', 100, 0, 300, '%'),
      n('y', 'Vertical', 100, 0, 300, '%'),
      n('zoom', 'Zoom', 6, 0, 100, '%'),
      n('rot', 'Tilt', 2, 0, 90, '°', 0.1),
      sel('style', 'Style', ['Smooth', 'Jerky', 'Twitch']),
      n('decay', 'Decay from start', 0, 0, 20, '', 0.1),
      n('seed', 'Seed', 1, 0, 999),
      EDGE,
    ],
  },
  {
    type: 'transform',
    name: 'Transform',
    cat: 'Motion',
    moves: true,
    params: [
      n('x', 'Move X', 0, -4000, 4000, 'px'),
      n('y', 'Move Y', 0, -4000, 4000, 'px'),
      n('scale', 'Scale', 100, 0, 1000, '%'),
      ang('rot', 'Rotation'),
      n('skew', 'Skew', 0, -80, 80, '°'),
      n('opacity', 'Opacity', 100, 0, 100, '%'),
      pt('center', 'Pivot'),
      EDGE,
    ],
  },
  {
    type: 'tile',
    name: 'Motion Tile',
    cat: 'Motion',
    tags: 'mirror repeat extend',
    hint: 'Fills empty edges when a clip moves or spins',
    params: [
      pt('center', 'Tile center'),
      n('tw', 'Tile width', 100, 1, 400, '%'),
      n('th', 'Tile height', 100, 1, 400, '%'),
      n('ow', 'Output width', 300, 100, 1000, '%'),
      n('oh', 'Output height', 300, 100, 1000, '%'),
      chk('mirror', 'Mirror edges', true),
    ],
  },
  {
    type: 'pulse',
    name: 'Beat Pulse',
    cat: 'Motion',
    moves: true,
    tags: 'zoom bounce bpm',
    params: [
      n('amt', 'Amount', 12, 0, 200, '%'),
      n('bpm', 'BPM', 120, 1, 400),
      n('offset', 'Offset', 0, -5, 5, 's'),
      n('sharp', 'Snap', 5, 0.5, 20, '', 0.1),
      pt(),
      EDGE,
    ],
  },
  {
    type: 'swing',
    name: 'Swing',
    cat: 'Motion',
    moves: true,
    params: [
      ang('angle', 'Angle', 12),
      n('freq', 'Speed', 1, 0, 20, '/s'),
      n('decay', 'Decay from start', 0, 0, 20, '', 0.1),
      pt('center', 'Pivot'),
      EDGE,
    ],
  },
  {
    type: 'echo',
    name: 'Echo Trail',
    cat: 'Motion',
    tags: 'ghost trail',
    params: [n('count', 'Copies', 4, 1, 12, '', 1), n('delay', 'Delay', 0.05, 0.005, 1, 's', 0.005), n('fade', 'Fade', 0.6, 0, 1)],
  },
  {
    type: 'poster',
    name: 'Choppy Frames',
    cat: 'Motion',
    tags: 'posterize time low fps',
    params: [n('fps', 'Frame rate', 12, 1, 60, 'fps', 1)],
  },
  // ---- distort
  {
    type: 'wave',
    name: 'Wave',
    cat: 'Distort',
    params: [
      n('amp', 'Height', 20, 0, 400, 'px'),
      n('len', 'Length', 240, 4, 2000, 'px'),
      n('speed', 'Speed', 1, -20, 20),
      ang('dir', 'Direction', 90),
      EDGE,
    ],
  },
  {
    type: 'ripple',
    name: 'Ripple',
    cat: 'Distort',
    tags: 'shockwave',
    params: [
      n('amp', 'Height', 24, 0, 400, 'px'),
      n('len', 'Length', 160, 4, 2000, 'px'),
      n('speed', 'Speed', 2, -20, 20),
      n('fall', 'Falloff', 1, 0, 6),
      pt(),
      EDGE,
    ],
  },
  {
    type: 'twirl',
    name: 'Twirl',
    cat: 'Distort',
    params: [ang('angle', 'Angle', 120), n('radius', 'Radius', 60, 1, 200, '%'), pt(), EDGE],
  },
  {
    type: 'bulge',
    name: 'Bulge',
    cat: 'Distort',
    tags: 'pinch',
    params: [n('amt', 'Amount', 0.5, -2, 2), n('radius', 'Radius', 60, 1, 200, '%'), pt(), EDGE],
  },
  {
    type: 'lens',
    name: 'Lens Warp',
    cat: 'Distort',
    tags: 'fisheye barrel',
    params: [n('amt', 'Amount', 0.35, -2, 2), n('zoom', 'Zoom', 100, 10, 400, '%'), EDGE],
  },
  {
    type: 'turb',
    name: 'Turbulence',
    cat: 'Distort',
    tags: 'displace',
    params: [
      n('amp', 'Amount', 40, 0, 600, 'px'),
      n('size', 'Size', 160, 4, 2000, 'px'),
      n('speed', 'Speed', 0.6, 0, 20),
      n('seed', 'Seed', 1, 0, 999),
      EDGE,
    ],
  },
  { type: 'reflect', name: 'Mirror', cat: 'Distort', params: [ang('angle', 'Angle', 0), pt()] },
  {
    type: 'kaleido',
    name: 'Kaleidoscope',
    cat: 'Distort',
    params: [n('seg', 'Segments', 6, 2, 32, '', 1), ang('rot', 'Rotation'), n('zoom', 'Zoom', 100, 10, 400, '%'), pt()],
  },
  // ---- blur
  {
    type: 'gblur',
    name: 'Gaussian Blur',
    cat: 'Blur & Sharpen',
    params: [
      n('r', 'Radius', 20, 0, 500, 'px'),
      sel('dim', 'Direction', ['Both', 'Horizontal', 'Vertical']),
      chk('clamp', 'Keep edges solid', true),
    ],
  },
  {
    type: 'dblur',
    name: 'Directional Blur',
    cat: 'Blur & Sharpen',
    tags: 'motion whip',
    params: [ang('angle', 'Angle', 0), n('len', 'Length', 80, 0, 1500, 'px'), EDGE],
  },
  { type: 'zblur', name: 'Zoom Blur', cat: 'Blur & Sharpen', tags: 'radial', params: [n('amt', 'Amount', 25, -100, 200, '%'), pt(), EDGE] },
  { type: 'sblur', name: 'Spin Blur', cat: 'Blur & Sharpen', tags: 'radial', params: [ang('angle', 'Amount', 15), pt(), EDGE] },
  {
    type: 'bokeh',
    name: 'Camera Blur',
    cat: 'Blur & Sharpen',
    tags: 'bokeh lens defocus',
    params: [n('r', 'Radius', 24, 0, 200, 'px'), n('hi', 'Highlights', 2, 0, 10)],
  },
  {
    type: 'sharp',
    name: 'Sharpen',
    cat: 'Blur & Sharpen',
    tags: 'unsharp quality',
    params: [n('amt', 'Amount', 80, 0, 500, '%'), n('r', 'Radius', 2, 0.5, 60, 'px', 0.1)],
  },
  // ---- light
  {
    type: 'glow',
    name: 'Glow',
    cat: 'Light',
    params: [
      n('thr', 'Threshold', 55, 0, 100, '%'),
      n('r', 'Radius', 40, 0, 500, 'px'),
      n('int', 'Intensity', 1, 0, 10),
      col('tint', 'Tint', [1, 1, 1]),
    ],
  },
  {
    type: 'dglow',
    name: 'Bloom',
    cat: 'Light',
    tags: 'glow soft',
    params: [
      n('thr', 'Threshold', 20, 0, 100, '%'),
      n('r', 'Radius', 120, 1, 1000, 'px'),
      n('exp', 'Exposure', 0.8, 0, 10),
      col('tint', 'Tint', [1, 1, 1]),
      n('ca', 'Color fringe', 0, 0, 1),
    ],
  },
  {
    type: 'rays',
    name: 'Light Rays',
    cat: 'Light',
    tags: 'god shine',
    params: [
      n('len', 'Length', 60, 0, 200, '%'),
      n('int', 'Intensity', 1.2, 0, 10),
      n('thr', 'Threshold', 50, 0, 100, '%'),
      col('tint', 'Tint', [1, 0.95, 0.85]),
      pt(),
    ],
  },
  {
    type: 'flash',
    name: 'Flash',
    cat: 'Light',
    params: [
      n('amt', 'Amount', 100, 0, 400, '%'),
      n('decay', 'Decay from start', 6, 0, 40, '', 0.1),
      col('color', 'Color', [1, 1, 1]),
      sel('mode', 'Mode', ['Add', 'Solid']),
    ],
  },
  {
    type: 'strobe',
    name: 'Strobe',
    cat: 'Light',
    hint: 'Fast flashing can affect people with photosensitive epilepsy',
    params: [
      n('freq', 'Rate', 4, 0.1, 30, '/s', 0.1),
      n('duty', 'On time', 30, 1, 99, '%'),
      n('amt', 'Amount', 100, 0, 100, '%'),
      col('color', 'Color', [1, 1, 1]),
    ],
  },
  {
    type: 'neon',
    name: 'Neon Edges',
    cat: 'Light',
    tags: 'outline glow edge',
    params: [
      n('int', 'Intensity', 2, 0, 10),
      n('r', 'Glow', 12, 0, 200, 'px'),
      col('color', 'Color', [0.3, 0.9, 1]),
      n('src', 'Keep original', 30, 0, 100, '%'),
    ],
  },
  {
    type: 'leak',
    name: 'Light Leak',
    cat: 'Light',
    params: [
      n('int', 'Intensity', 0.8, 0, 4),
      n('speed', 'Speed', 0.4, 0, 10),
      col('a', 'Color 1', [1, 0.45, 0.1]),
      col('b', 'Color 2', [1, 0.1, 0.4]),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
  // ---- color
  {
    type: 'bc',
    name: 'Brightness & Contrast',
    cat: 'Color',
    params: [n('b', 'Brightness', 0, -100, 100), n('c', 'Contrast', 20, -100, 200)],
  },
  {
    type: 'exposure',
    name: 'Exposure',
    cat: 'Color',
    params: [n('e', 'Exposure', 0.5, -10, 10, 'EV'), n('off', 'Offset', 0, -1, 1), n('g', 'Gamma', 1, 0.1, 5)],
  },
  {
    type: 'hsl',
    name: 'Hue & Saturation',
    cat: 'Color',
    params: [ang('h', 'Hue'), n('s', 'Saturation', 20, -100, 200), n('l', 'Lightness', 0, -100, 100)],
  },
  {
    type: 'grade',
    name: 'Adjust',
    cat: 'Color',
    tags: 'color grade correction temperature exposure brightness clarity sharpen fade whites blacks',
    params: [
      n('temp', 'Temperature', 0, -100, 100),
      n('tint', 'Tint', 0, -100, 100),
      n('con', 'Contrast', 10, -100, 100),
      n('hi', 'Highlights', 0, -100, 100),
      n('sh', 'Shadows', 0, -100, 100),
      n('wh', 'Whites', 0, -100, 100),
      n('bl', 'Blacks', 0, -100, 100),
      n('vib', 'Vibrance', 15, -100, 200),
      n('sat', 'Saturation', 0, -100, 200),
      ...adjustMore(MAKE),
    ],
  },
  {
    type: 'wheels',
    name: 'Color Wheels',
    cat: 'Color',
    tags: 'lift gamma gain',
    params: [
      col('lift', 'Shadows', [0.5, 0.5, 0.5]),
      col('gamma', 'Midtones', [0.5, 0.5, 0.5]),
      col('gain', 'Highlights', [0.5, 0.5, 0.5]),
      n('amt', 'Amount', 100, 0, 200, '%'),
    ],
  },
  {
    type: 'look',
    name: 'Filter',
    cat: 'Color',
    tags: 'lut film look preset',
    params: [sel('look', 'Filter', LOOKS), n('amt', 'Amount', 100, 0, 150, '%')],
  },
  {
    type: 'tint',
    name: 'Tint',
    cat: 'Color',
    params: [col('a', 'Map black to', [0, 0, 0]), col('b', 'Map white to', [1, 1, 1]), n('amt', 'Amount', 100, 0, 100, '%')],
  },
  {
    type: 'tri',
    name: 'Gradient Map',
    cat: 'Color',
    tags: 'tritone duotone',
    params: [
      col('a', 'Shadows', [0.05, 0, 0.2]),
      col('b', 'Midtones', [0.9, 0.1, 0.4]),
      col('c', 'Highlights', [1, 0.95, 0.7]),
      n('amt', 'Amount', 100, 0, 100, '%'),
    ],
  },
  { type: 'bw', name: 'Black & White', cat: 'Color', params: [n('amt', 'Amount', 100, 0, 100, '%'), n('c', 'Contrast', 20, -100, 200)] },
  { type: 'invert', name: 'Invert', cat: 'Color', params: [n('amt', 'Amount', 100, 0, 100, '%')] },
  { type: 'levels', name: 'Posterize', cat: 'Color', params: [n('n', 'Levels', 5, 2, 32, '', 1)] },
  {
    type: 'vig',
    name: 'Vignette',
    cat: 'Color',
    params: [n('amt', 'Amount', 60, -100, 100, '%'), n('size', 'Size', 60, 0, 150, '%'), n('soft', 'Softness', 60, 1, 100, '%')],
  },
  // ---- stylize
  {
    type: 'rgb',
    name: 'RGB Split',
    cat: 'Stylize',
    tags: 'chromatic aberration',
    params: [n('amt', 'Amount', 12, 0, 400, 'px'), ang('angle', 'Angle', 0), chk('radial', 'From center', false)],
  },
  {
    type: 'glitch',
    name: 'Glitch',
    cat: 'Stylize',
    params: [
      n('amt', 'Amount', 50, 0, 200, '%'),
      n('size', 'Block size', 60, 4, 400, 'px'),
      n('speed', 'Speed', 12, 0, 60, '/s', 0.1),
      n('split', 'Color split', 10, 0, 100, 'px'),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    type: 'vhs',
    name: 'VHS',
    cat: 'Stylize',
    tags: 'retro tape',
    params: [
      n('bleed', 'Color bleed', 12, 0, 100, 'px'),
      n('lines', 'Scanlines', 30, 0, 100, '%'),
      n('noise', 'Noise', 25, 0, 100, '%'),
      n('warp', 'Wobble', 4, 0, 60, 'px'),
    ],
  },
  { type: 'pixel', name: 'Pixelate', cat: 'Stylize', tags: 'mosaic', params: [n('size', 'Size', 16, 1, 400, 'px')] },
  {
    type: 'half',
    name: 'Halftone',
    cat: 'Stylize',
    tags: 'manga dots comic',
    params: [
      n('size', 'Dot size', 10, 2, 100, 'px'),
      ang('angle', 'Angle', 30),
      n('amt', 'Amount', 100, 0, 100, '%'),
      chk('mono', 'Black and white', true),
    ],
  },
  {
    type: 'ink',
    name: 'Manga Ink',
    cat: 'Stylize',
    tags: 'cartoon sketch lines anime',
    params: [
      n('line', 'Line strength', 60, 0, 200, '%'),
      n('w', 'Line width', 1.5, 0.5, 10, 'px'),
      n('lv', 'Shading levels', 4, 2, 16, '', 1),
      n('amt', 'Amount', 100, 0, 100, '%'),
    ],
  },
  {
    type: 'grain',
    name: 'Film Grain',
    cat: 'Stylize',
    tags: 'noise',
    params: [n('amt', 'Amount', 25, 0, 100, '%'), n('size', 'Size', 1.5, 0.5, 10, 'px', 0.1), chk('color', 'Color', false)],
  },
  {
    type: 'shadow',
    name: 'Drop Shadow',
    cat: 'Stylize',
    params: [
      col('color', 'Color', [0, 0, 0]),
      n('op', 'Opacity', 70, 0, 100, '%'),
      ang('angle', 'Angle', 135),
      n('dist', 'Distance', 16, 0, 1000, 'px'),
      n('soft', 'Softness', 20, 0, 300, 'px'),
    ],
  },
  {
    type: 'stroke',
    name: 'Outline',
    cat: 'Stylize',
    tags: 'border stroke sticker',
    params: [
      col('color', 'Color', [1, 1, 1]),
      n('w', 'Width', 8, 0, 100, 'px'),
      n('op', 'Opacity', 100, 0, 100, '%'),
      chk('only', 'Outline only', false),
    ],
  },
  // ---- keying
  {
    type: 'chroma',
    name: 'Chroma Key',
    cat: 'Keying',
    tags: 'green screen',
    params: [
      col('key', 'Key color', [0, 0.85, 0.2]),
      n('tol', 'Tolerance', 28, 0, 100, '%'),
      n('soft', 'Softness', 12, 0, 100, '%'),
      n('spill', 'Remove spill', 70, 0, 100, '%'),
    ],
  },
  {
    type: 'lkey',
    name: 'Luma Key',
    cat: 'Keying',
    params: [n('thr', 'Threshold', 20, 0, 100, '%'), n('soft', 'Softness', 10, 0, 100, '%'), chk('inv', 'Remove bright areas', false)],
  },
  // ---- transition
  {
    type: 'wipe',
    name: 'Linear Wipe',
    cat: 'Transition',
    params: [n('p', 'Hidden', 0, 0, 100, '%'), ang('angle', 'Angle', 90), n('soft', 'Feather', 5, 0, 100, '%')],
  },
  {
    type: 'rwipe',
    name: 'Radial Wipe',
    cat: 'Transition',
    params: [n('p', 'Hidden', 0, 0, 100, '%'), ang('angle', 'Start angle', 0), n('soft', 'Feather', 2, 0, 100, '%'), pt()],
  },
  {
    type: 'iris',
    name: 'Iris',
    cat: 'Transition',
    tags: 'circle',
    params: [n('p', 'Hidden', 0, 0, 100, '%'), n('soft', 'Feather', 4, 0, 100, '%'), pt()],
  },
  {
    type: 'blocks',
    name: 'Block Dissolve',
    cat: 'Transition',
    params: [n('p', 'Hidden', 0, 0, 100, '%'), n('size', 'Block size', 40, 1, 400, 'px'), n('seed', 'Seed', 1, 0, 999)],
  },
  {
    type: 'slices',
    name: 'Slices',
    cat: 'Transition',
    tags: 'venetian blinds',
    params: [
      n('p', 'Hidden', 0, 0, 100, '%'),
      n('n', 'Slices', 12, 1, 100, '', 1),
      ang('angle', 'Angle', 0),
      n('soft', 'Feather', 5, 0, 100, '%'),
    ],
  },
  {
    type: 'burn',
    name: 'Burn Away',
    cat: 'Transition',
    tags: 'dissolve fire',
    params: [
      n('p', 'Hidden', 0, 0, 100, '%'),
      n('size', 'Detail', 160, 4, 1000, 'px'),
      col('color', 'Edge color', [1, 0.45, 0.1]),
      n('w', 'Edge width', 12, 0, 60, '%'),
    ],
  },
  // ---- party: drawn over the clip, and light enough for a phone
  {
    type: 'fireworks',
    name: 'Fireworks',
    cat: 'Party',
    tags: 'new year celebrate burst sparks 4th',
    params: [
      n('int', 'Brightness', 1, 0, 4),
      n('size', 'Size', 100, 20, 300, '%'),
      n('rate', 'How often', 1, 0.1, 4, '', 0.05),
      col('a', 'Color 1', [1, 0.78, 0.3]),
      col('b', 'Color 2', [1, 0.3, 0.45]),
      col('c', 'Color 3', [0.4, 0.7, 1]),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    type: 'confetti',
    name: 'Confetti',
    cat: 'Party',
    tags: 'new year birthday celebrate paper',
    params: [
      n('amt', 'How much', 55, 0, 100, '%'),
      n('size', 'Size', 100, 20, 400, '%'),
      n('speed', 'Speed', 1, 0, 5),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    type: 'snow',
    name: 'Snow',
    cat: 'Party',
    tags: 'winter christmas snowfall',
    params: [
      n('amt', 'How much', 60, 0, 100, '%'),
      n('size', 'Size', 100, 20, 400, '%'),
      n('speed', 'Speed', 1, 0, 5),
      n('wind', 'Wind', 0.15, -2, 2),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
  {
    type: 'hearts',
    name: 'Hearts',
    cat: 'Party',
    tags: 'valentine love',
    params: [
      n('amt', 'How much', 45, 0, 100, '%'),
      n('size', 'Size', 100, 20, 400, '%'),
      n('speed', 'Speed', 1, 0, 5),
      col('color', 'Color', [1, 0.25, 0.42]),
      n('seed', 'Seed', 1, 0, 999),
    ],
  },
]
EFFECTS.push(...effectsMore(MAKE), ...PLUS_EFFECTS)
export const FX = Object.fromEntries(EFFECTS.map(e => [e.type, e])) as Record<string, EffectDef>
export const CATS = ['Plus', ...new Set(EFFECTS.map(e => e.cat).filter(c => c !== 'Plus'))]
