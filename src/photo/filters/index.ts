import type { FilterDef, Group } from './kit'
import { ARTISTIC, BRUSHES } from './art'
import { BLUR } from './blur'
import { DISTORT } from './distort'
import { LIGHT, MIX } from './light'
import { NOISE, PIXELATE } from './noise'
import { RENDER } from './render'
import { OTHER, SHARPEN } from './sharpen'
import { SKETCH, TEXTURE } from './sketch'
import { STYLIZE } from './stylize'

/** Every filter, in the order the menus show them. */
export const FILTERS: FilterDef[] = [
  ...LIGHT,
  ...BLUR,
  ...DISTORT,
  ...NOISE,
  ...PIXELATE,
  ...RENDER,
  ...SHARPEN,
  ...STYLIZE,
  ...ARTISTIC,
  ...BRUSHES,
  ...SKETCH,
  ...TEXTURE,
  ...OTHER,
]
export const GROUPS: Group[] = [
  'Light',
  'Blur',
  'Blur Gallery',
  'Sharpen',
  'Noise',
  'Distort',
  'Pixelate',
  'Render',
  'Stylize',
  'Artistic',
  'Brush Strokes',
  'Sketch',
  'Texture',
  'Other',
]
const byId = new Map(FILTERS.map(f => [f.id, f]))
export const filter = (id: string): FilterDef | undefined => byId.get(id)
/** The eight colors of the mixer in `light`: key ending, name, degrees on the color wheel. Its settings are h_, s_ and l_ plus the key. */
export { MIX }
