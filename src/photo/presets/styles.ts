/** One-click layer styles. */
import type { BevelFx, Blend, Contour, GlowFx, Gradient, GradFx, RGB, ShadowFx, StrokeFx, Styles } from '../types'

const c = (s: string): RGB => [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16) / 255) as RGB
const g = (list: string, alpha?: number[]): Gradient => {
  const s = list.split(' ').map(x => x.split('@'))
  return {
    stops: s.map(([h, at], i) => ({ at: at ? +at : i / (s.length - 1), c: c(h) })),
    alpha: (alpha ?? [1, 1]).map((a, i, all) => ({ at: i / (all.length - 1), a })),
  }
}
const WHITE = 'ffffff',
  BLACK = '000000'
const shadow = (dist: number, size: number, op = 50, o: Partial<ShadowFx> & { col?: string } = {}): ShadowFx => ({
  on: true,
  blend: 'multiply',
  op,
  c: c(o.col ?? BLACK),
  angle: 120,
  global: true,
  dist,
  size,
  spread: 0,
  noise: 0,
  knock: true,
  ...o,
})
/** a shadow with its own direction, used for offsets and extrusions */
const offset = (dist: number, col: string, op = 100, angle = 135): ShadowFx =>
  shadow(dist, 0, op, { col, angle, global: false, blend: 'normal' })
const glow = (col: string, size: number, op = 75, o: Partial<GlowFx> = {}): GlowFx => ({
  on: true,
  blend: 'screen',
  op,
  c: c(col),
  tech: 'softer',
  src: 'edge',
  spread: 0,
  size,
  range: 50,
  jitter: 0,
  noise: 0,
  ...o,
})
const bevel = (size: number, depth: number, o: Partial<BevelFx> & { hic?: string; loc?: string } = {}): BevelFx => ({
  on: true,
  style: 'inner',
  tech: 'smooth',
  depth,
  up: true,
  size,
  soften: 0,
  angle: 120,
  global: true,
  alt: 30,
  hiBlend: 'screen',
  hi: c(o.hic ?? WHITE),
  hiOp: 75,
  loBlend: 'multiply',
  lo: c(o.loc ?? BLACK),
  loOp: 60,
  ...o,
})
const stroke = (size: number, col: string, o: Partial<StrokeFx> = {}): StrokeFx => ({
  on: true,
  blend: 'normal',
  op: 100,
  size,
  pos: 'outside',
  fill: 'color',
  c: c(col),
  ...o,
})
const gstroke = (size: number, list: string, angle = 90, o: Partial<StrokeFx> = {}) =>
  stroke(size, WHITE, { fill: 'gradient', grad: g(list), kind: 'linear', angle, scale: 100, ...o })
const fill = (col: string, op = 100, blend: Blend = 'normal') => [{ on: true, blend, op, c: c(col) }]
const grad = (list: string, o: Partial<GradFx> = {}): GradFx[] => [
  { on: true, blend: 'normal', op: 100, grad: g(list), kind: 'linear', angle: 90, scale: 100, reverse: false, align: true, ...o },
]
const pattern = (id: string, scale = 100, blend: Blend = 'normal', op = 100) => ({ on: true, blend, op, pat: { id, scale }, link: true })
const satin = (col: string, dist: number, size: number, op = 40, blend: Blend = 'multiply', invert = true, contour?: Contour) => ({
  on: true,
  blend,
  op,
  c: c(col),
  angle: 20,
  dist,
  size,
  invert,
  contour,
})
const tex = (id: string, depth: number, scale = 100) => ({ id, scale, depth, invert: false })
const RING: Contour = [
  [0, 0],
  [0.25, 0.65],
  [0.5, 0.25],
  [0.75, 1],
  [1, 0.75],
]
const SOFT: Contour = [
  [0, 0],
  [0.3, 0.12],
  [0.7, 0.88],
  [1, 1],
]

export const STYLES: { id: string; name: string; group: string; fx: Styles }[] = []
function add(group: string, name: string, fx: Omit<Styles, 'on'>) {
  STYLES.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, group, fx: { on: true, ...fx } })
}

// metals
const metal = (name: string, list: string, edge: string, dark: string, mapping = RING) =>
  add('Metal', name, {
    gradient: grad(list),
    bevel: bevel(9, 220, { gloss: mapping, hic: edge, loc: dark, hiOp: 85, loOp: 65, soften: 1 }),
    stroke: [gstroke(2, `${dark} ${edge} ${dark}`)],
    innerGlow: glow(edge, 6, 30),
    shadow: [shadow(6, 9, 60)],
  })
metal('Chrome', '6b4a2c f1d9ac@.3 3a2a1c@.49 3d5a78@.5 a9c8e2@.72 ffffff', WHITE, '1c2430')
metal('Gold', '8a5a00 f5ce4e@.3 b97e0a@.5 fff3a8@.75 c8920f', 'fff8c8', '5a3600')
metal('Rose Gold', '9d5a55 f2b9ab@.3 c97f74@.5 ffe1d6@.75 d99a8c', 'fff0ea', '5e2c2c')
metal('Silver', '7d838a e9ecef@.3 9aa0a7@.5 ffffff@.75 b8bec5', WHITE, '3c4148', SOFT)
add('Metal', 'Metal Plate', {
  pattern: pattern('brushed-metal'),
  gradient: grad('777777 ffffff', { blend: 'multiply', op: 55 }),
  bevel: bevel(5, 180, { tech: 'hard' }),
  innerShadow: [shadow(0, 8, 35)],
  stroke: [stroke(1, '3f444a')],
  shadow: [shadow(4, 5, 55)],
})
add('Metal', 'Gold Leaf', {
  pattern: pattern('gold-foil'),
  bevel: bevel(7, 160, { hic: 'fff6c0', loc: '4a2c00' }),
  stroke: [stroke(1, '6b4300')],
  shadow: [shadow(5, 8, 55)],
})

// glassy and glossy
add('Glass and gloss', 'Glass', {
  bevel: bevel(12, 130, { soften: 3, hiOp: 90, loOp: 25, loc: '24506e', gloss: SOFT }),
  innerShadow: [shadow(3, 10, 30, { col: '1d4d70' })],
  innerGlow: glow(WHITE, 8, 55),
  color: fill('d8f0ff', 18),
  satin: satin(WHITE, 9, 12, 35, 'screen', false),
  stroke: [stroke(1, WHITE, { op: 70 })],
  shadow: [shadow(7, 12, 30)],
})
add('Glass and gloss', 'Clear Gel', {
  color: fill('35a8ff'),
  bevel: bevel(14, 100, { soften: 4, hiOp: 100, loBlend: 'colorburn', loOp: 25, loc: '00347a', gloss: SOFT }),
  innerShadow: [shadow(5, 12, 45, { col: '004c99' })],
  innerGlow: glow('b8ecff', 14, 80),
  satin: satin(WHITE, 11, 14, 45, 'screen', false, RING),
  shadow: [shadow(8, 12, 45, { col: '0a4a80' })],
})
add('Glass and gloss', 'Plastic', {
  color: fill('e5352c'),
  bevel: bevel(7, 100, { soften: 1, hiOp: 90, loOp: 40, alt: 45 }),
  innerGlow: glow('ff9a8c', 5, 35),
  shadow: [shadow(5, 7, 45)],
})
add('Glass and gloss', 'Candy', {
  gradient: grad('ff2e7e ff8fc0'),
  bevel: bevel(11, 120, { soften: 3, hiOp: 100, loc: '8a0040', loOp: 45 }),
  innerGlow: glow('ffd0e6', 7, 60),
  stroke: [stroke(3, WHITE)],
  shadow: [shadow(6, 8, 40, { col: '70103c' })],
})
add('Glass and gloss', 'Jelly', {
  color: fill('7a3cff', 88),
  bevel: bevel(16, 90, { soften: 6, hiOp: 100, loOp: 30, loc: '2a007a' }),
  innerGlow: glow('d9b8ff', 16, 75),
  satin: satin('2c0080', 8, 14, 35),
  shadow: [shadow(9, 16, 40, { col: '3a118c' })],
})

// light
const neon = (name: string, hot: string, col: string) =>
  add('Neon', `Neon ${name}`, {
    color: fill(hot),
    stroke: [stroke(2, col)],
    innerGlow: glow(col, 6, 80, { blend: 'normal' }),
    outerGlow: glow(col, 22, 90, { spread: 4 }),
    shadow: [shadow(0, 8, 100, { col, blend: 'screen', spread: 20 }), shadow(0, 48, 75, { col, blend: 'screen' })],
  })
neon('Pink', 'fff0fa', 'ff1fa8')
neon('Blue', 'eef6ff', '1f7bff')
neon('Green', 'f0fff2', '1cff5e')
neon('Yellow', 'fffdea', 'ffd400')
neon('Purple', 'f7eeff', '9b2cff')
neon('Red', 'fff0ee', 'ff2a1f')
add('Light', 'Fire Glow', {
  gradient: grad('b3170a ff6a00@.45 ffd21f@.8 fff6c0'),
  innerGlow: glow('fff0a0', 7, 70),
  outerGlow: glow('ff7a00', 24, 90, { jitter: 0, noise: 8, grad: g('fff3a0 ff7a00@.35 c11500', [1, 0.8, 0]) }),
  shadow: [shadow(6, 30, 70, { col: 'ff2a00', blend: 'screen', angle: 90, global: false })],
})
add('Light', 'Long Glow', {
  color: fill(WHITE),
  outerGlow: glow('8fd8ff', 90, 80, { range: 75 }),
  shadow: [shadow(0, 14, 80, { col: '4ab8ff', blend: 'screen' })],
})
add('Light', 'Hologram', {
  gradient: grad('7cf6ff c59bff@.25 ff9fd8@.45 fff3a8@.65 8dffc9@.85 7cf6ff', { angle: 35 }),
  satin: satin(WHITE, 12, 16, 40, 'overlay', false, RING),
  bevel: bevel(4, 90, { loOp: 25 }),
  stroke: [stroke(1, WHITE, { op: 80 })],
  outerGlow: glow('a8d8ff', 14, 55),
})

// matter
add('Materials', 'Ice', {
  gradient: grad('5fb6e8 bfe9ff@.55 f4fdff'),
  bevel: bevel(10, 260, { tech: 'hard', hiOp: 95, loc: '1c5a8c', loOp: 55, texture: tex('stone', 35, 80) }),
  innerGlow: glow(WHITE, 9, 80, { noise: 12 }),
  satin: satin('3a8cc4', 10, 9, 30),
  outerGlow: glow('c8ecff', 12, 60),
  shadow: [shadow(5, 9, 40, { col: '1a4566' })],
})
add('Materials', 'Stone', {
  pattern: pattern('stone'),
  bevel: bevel(8, 200, { tech: 'hard', soften: 1, texture: tex('stone', 70), hiOp: 55, loOp: 75 }),
  innerShadow: [shadow(0, 6, 30)],
  shadow: [shadow(7, 8, 65)],
})
add('Materials', 'Marble', {
  pattern: pattern('marble'),
  bevel: bevel(6, 110, { soften: 2, loOp: 45 }),
  stroke: [stroke(1, '8a8d94')],
  shadow: [shadow(6, 12, 45)],
})
add('Materials', 'Wood', {
  pattern: pattern('wood'),
  bevel: bevel(8, 150, { soften: 2, loc: '2a1200', loOp: 70, hic: 'ffe0b0' }),
  innerShadow: [shadow(0, 5, 35, { col: '3a1a00' })],
  stroke: [stroke(2, '4a2408')],
  shadow: [shadow(6, 8, 55)],
})
add('Materials', 'Brick Wall', {
  pattern: pattern('brick', 60),
  bevel: bevel(5, 140, { tech: 'hard' }),
  stroke: [stroke(3, '3b1a10')],
  shadow: [shadow(6, 6, 55)],
})
add('Materials', 'Leather', {
  pattern: pattern('leather'),
  bevel: bevel(9, 120, { soften: 3, loOp: 70, hiOp: 50 }),
  innerShadow: [shadow(0, 9, 45)],
  shadow: [shadow(5, 7, 55)],
})
add('Materials', 'Stitched Fabric', {
  pattern: pattern('denim', 70),
  stroke: [stroke(3, 'f0d9a0', { pos: 'inside', fill: 'pattern', pat: { id: 'diagonal-stripes', scale: 25 } }), stroke(3, '1c2c48')],
  bevel: bevel(4, 90, { soften: 2 }),
  innerShadow: [shadow(0, 7, 45)],
  shadow: [shadow(4, 6, 50)],
})
add('Materials', 'Knitted', {
  pattern: pattern('knit', 60),
  bevel: bevel(9, 100, { soften: 5, loOp: 55 }),
  innerShadow: [shadow(0, 8, 40, { col: '40060c' })],
  shadow: [shadow(4, 8, 45)],
})
add('Materials', 'Blood Red', {
  color: fill('8f0610'),
  bevel: bevel(10, 160, { soften: 3, hiOp: 85, hic: 'ffb0a8', loc: '2a0000', loOp: 70 }),
  satin: satin('350000', 9, 12, 55),
  innerShadow: [shadow(3, 7, 55, { col: '2a0000' })],
  shadow: [shadow(4, 5, 45, { col: '3a0000' })],
})
add('Materials', 'Slime', {
  gradient: grad('3f9b00 a6e820@.7 e4ff7a'),
  bevel: bevel(15, 180, { soften: 4, hiOp: 100, hic: 'f8ffd0', loc: '144a00', loOp: 65, texture: tex('water', 25, 70) }),
  innerGlow: glow('d8ff4a', 10, 60),
  satin: satin('1f6a00', 10, 14, 45),
  shadow: [shadow(7, 10, 45, { col: '123800' })],
})

// cut and pressed
add('Paper and press', 'Embossed Paper', {
  pattern: pattern('rough-paper', 100, 'multiply', 60),
  bevel: bevel(5, 90, { style: 'emboss', soften: 3, hiOp: 90, loOp: 30, loc: '5a5040' }),
  shadow: [shadow(2, 6, 18)],
})
add('Paper and press', 'Letterpress', {
  color: fill('000000', 28, 'multiply'),
  innerShadow: [shadow(2, 3, 55)],
  shadow: [shadow(1, 0, 85, { col: WHITE, blend: 'screen', angle: -90, global: false })],
  bevel: bevel(2, 60, { up: false, hiOp: 25, loOp: 30 }),
})
add('Paper and press', 'Inner Cut Out', {
  color: fill('6c6f76'),
  innerShadow: [shadow(7, 9, 65), shadow(2, 2, 40)],
  shadow: [shadow(1, 1, 75, { col: WHITE, blend: 'screen', angle: -60, global: false })],
})
add('Paper and press', 'Paper Cutout', {
  pattern: pattern('fine-paper'),
  bevel: bevel(1, 100, { hiOp: 60, loOp: 25 }),
  shadow: [shadow(3, 3, 35), shadow(12, 18, 25)],
})
add('Paper and press', 'Chalk', {
  color: fill('f4f2ea'),
  pattern: pattern('coarse-noise', 100, 'multiply', 55),
  stroke: [stroke(1, 'f4f2ea', { blend: 'dissolve', op: 55 })],
  innerGlow: glow('6a6a66', 4, 45, { blend: 'multiply', noise: 60 }),
  outerGlow: glow(WHITE, 4, 40, { noise: 70 }),
})
add('Paper and press', 'Blueprint', {
  color: fill('1d5ea8'),
  pattern: pattern('grid', 100, 'screen', 25),
  stroke: [stroke(2, 'e8f4ff', { pos: 'inside' }), stroke(4, '1d5ea8')],
  shadow: [shadow(0, 14, 35, { col: '0a2a55' })],
})

// outlines and shadows
add('Outlines', 'Sticker', { stroke: [stroke(10, WHITE)], shadow: [shadow(5, 10, 45)] })
add('Outlines', 'Comic', { stroke: [stroke(5, BLACK)], shadow: [offset(12, BLACK)], color: fill('ffd21f') })
add('Outlines', 'Double Outline', { stroke: [stroke(4, WHITE), stroke(9, '1a1a2e')], shadow: [shadow(6, 6, 40)] })
add('Outlines', 'Triple Pop', {
  color: fill(WHITE),
  stroke: [stroke(4, 'ff3d7f'), stroke(8, 'ffd23f'), stroke(12, '2ec4f1')],
  shadow: [shadow(9, 8, 40)],
})
add('Outlines', 'Gradient Outline', {
  color: fill(WHITE),
  stroke: [gstroke(6, 'ff5f6d ffc371@.5 7b5cff', 45)],
  shadow: [shadow(5, 10, 35)],
})
add('Shadows', 'Soft Shadow', { shadow: [shadow(10, 24, 40)] })
add('Shadows', 'Hard Shadow', { shadow: [offset(10, '111111', 100, 135)] })
add('Shadows', 'Floating', { shadow: [shadow(4, 6, 25), shadow(28, 40, 30, { angle: 90, global: false })] })
add('Shadows', 'Block 3D', {
  bevel: bevel(2, 100, { tech: 'hard' }),
  shadow: [1, 2, 3, 4, 5, 6, 7].map(i => offset(i * 2, i > 6 ? '24102f' : '5b2a78', 100, -45)),
})

// retro and fun
add('Retro', 'Rainbow', {
  gradient: grad('ff3b30 ff9500 ffcc00 34c759 00a2ff 5856d6 af52de', { angle: 0 }),
  stroke: [stroke(4, WHITE)],
  shadow: [shadow(6, 8, 40)],
})
add('Retro', 'Retro Sunset', {
  gradient: grad('3b1466 c2247a@.4 ff6b3d@.6 ffd23f@.82 fff2a8'),
  pattern: pattern('lines', 50, 'softlight', 60),
  stroke: [stroke(3, 'fff2d0'), stroke(7, '2a0f4a')],
  shadow: [offset(12, '12062a', 80, -60)],
})
add('Retro', 'Chrome Eighties', {
  gradient: grad('1a0b4e 2f6bd8@.3 e8f8ff@.49 3a0a3a@.5 ff4fa0@.75 ffd8f0'),
  bevel: bevel(4, 150, { tech: 'hard' }),
  stroke: [gstroke(3, 'ffffff 8a7bd8 ffffff')],
  outerGlow: glow('ff3fb0', 20, 70),
  shadow: [offset(6, '14082e', 100, -90)],
})
add('Retro', 'Pop Dots', {
  color: fill('ff4f81'),
  pattern: pattern('polka-dots', 35, 'screen', 55),
  stroke: [stroke(4, '1c1c1c')],
  shadow: [offset(9, '24c6dc')],
})
