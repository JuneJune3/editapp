import type { Layer, TextDoc, Val } from './types'
import { mkEffect } from './factory'
import { PLUS_LOOKS } from '../plus/ready'
import { isPlusFx, PLUS_ANIMS } from '../plus/list'
import { FX } from './effects'

/** A ready-made text look: a style and an in/out animation in one. */
export interface TextPreset {
  id: string
  name: string
  cat: 'Trending' | 'Clean' | 'Bold' | 'Social' | 'Neon' | 'Fun' | 'Cinematic' | 'Seasonal' | 'Yours' | 'Plus'
  plus?: boolean
  /** effects that are part of the look */
  x?: { type: string; p: Record<string, Val> }[]
  sample?: string
  font: string
  weight: number
  caps?: boolean
  italic?: boolean
  /** 0–1 rgb */
  fill: number[]
  /** bottom colour of a vertical gradient fill (top is `fill`) */
  fillB?: number[]
  /** bright specular band across the gradient, for chrome / gloss looks */
  gloss?: boolean
  stroke?: number[]
  strokeW?: number
  fx?: 'dglow' | 'shadow'
  /** glow/tint colour when fx is a glow; defaults to the fill */
  glow?: number[]
  /** turn on the layer's motion blur (for fast kinetic looks) */
  motionBlur?: boolean
  /** how the text mixes with the video under it; 'difference' gives negative / invert text */
  blend?: 'normal' | 'difference' | 'exclusion' | 'screen' | 'overlay'
  /** a colored box behind each line */
  plate?: { c: number[]; o: number }
  /** faded reflection under the text */
  mirror?: boolean
  /** lay the text back in 3D by this many degrees (3D floor text) */
  tilt?: number
  /** preview tile background, so looks that react to the video (negative text) read in the menu */
  bg?: string
  animIn: string
  animInDur: number
  animOut?: string
  animOutDur?: number
  animBy: TextDoc['animBy']
}

export const TEXT_PRESETS: TextPreset[] = [
  // Clean
  {
    id: 'clean',
    name: 'Clean',
    cat: 'Clean',
    font: 'Montserrat',
    weight: 800,
    fill: [1, 1, 1],
    animIn: 'Fade',
    animInDur: 0.5,
    animBy: 'word',
  },
  {
    id: 'bebas',
    name: 'Headline',
    cat: 'Clean',
    font: 'Bebas Neue',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    animIn: 'Rise',
    animInDur: 0.6,
    animBy: 'line',
  },
  {
    id: 'elegant',
    name: 'Elegant',
    cat: 'Cinematic',
    font: 'Playfair Display',
    weight: 700,
    fill: [1, 1, 1],
    animIn: 'Fade',
    animInDur: 0.8,
    animBy: 'word',
  },
  {
    id: 'gold',
    name: 'Gold',
    cat: 'Cinematic',
    font: 'Cinzel',
    weight: 700,
    caps: true,
    fill: [1, 0.95, 0.72],
    fillB: [0.76, 0.52, 0.13],
    gloss: true,
    stroke: [0.22, 0.13, 0],
    strokeW: 3,
    animIn: 'Rise',
    animInDur: 0.7,
    animBy: 'line',
  },
  // Trending: looks from typography edits
  {
    id: 'negative',
    name: 'Negative',
    cat: 'Trending',
    sample: 'Aa',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    blend: 'difference',
    bg: 'linear-gradient(135deg,#ff5f6d,#2193b0 55%,#f9d423)',
    animIn: 'Slide',
    animInDur: 0.5,
    animBy: 'word',
  },
  {
    id: 'mirror',
    name: 'Slide Mirror',
    cat: 'Trending',
    font: 'Archivo Black',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    mirror: true,
    animIn: 'Slide',
    animInDur: 0.55,
    animBy: 'word',
  },
  {
    id: 'floor',
    name: '3D Floor',
    cat: 'Trending',
    font: 'Press Start 2P',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    tilt: 62,
    fx: 'shadow',
    animIn: 'Rise',
    animInDur: 0.6,
    animBy: 'char',
  },
  {
    id: 'title',
    name: 'Big Title',
    cat: 'Trending',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    fx: 'shadow',
    animIn: 'Bounce',
    animInDur: 0.6,
    animBy: 'word',
  },
  {
    id: 'chrome',
    name: 'Chrome',
    cat: 'Trending',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [0.93, 0.97, 1],
    fillB: [0.47, 0.66, 0.84],
    gloss: true,
    stroke: [0.05, 0.11, 0.24],
    strokeW: 4,
    animIn: 'Bounce',
    animInDur: 0.6,
    animBy: 'word',
  },
  {
    id: 'holo',
    name: 'Holo',
    cat: 'Trending',
    font: 'Bebas Neue',
    weight: 400,
    caps: true,
    fill: [0.6, 0.95, 1],
    fillB: [1, 0.55, 0.95],
    gloss: true,
    fx: 'dglow',
    glow: [0.7, 0.8, 1],
    animIn: 'Elastic',
    animInDur: 0.7,
    animBy: 'char',
  },
  {
    id: 'kinetic',
    name: 'Kinetic',
    cat: 'Trending',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    stroke: [0, 0, 0],
    strokeW: 4,
    motionBlur: true,
    animIn: 'Zoom out',
    animInDur: 0.45,
    animBy: 'word',
  },
  // Bold
  {
    id: 'impact',
    name: 'Impact',
    cat: 'Bold',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    stroke: [0, 0, 0],
    strokeW: 5,
    animIn: 'Bounce',
    animInDur: 0.7,
    animBy: 'word',
  },
  {
    id: 'pop',
    name: 'Pop',
    cat: 'Bold',
    font: 'Archivo Black',
    weight: 400,
    fill: [1, 0.85, 0.2],
    stroke: [0, 0, 0],
    strokeW: 8,
    animIn: 'Pop',
    animInDur: 0.5,
    animBy: 'char',
  },
  {
    id: 'stretch',
    name: 'Stretch',
    cat: 'Bold',
    font: 'Archivo Black',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    animIn: 'Stretch',
    animInDur: 0.5,
    animBy: 'char',
  },
  // Social / captions
  {
    id: 'caption',
    name: 'Caption',
    cat: 'Social',
    font: 'Montserrat',
    weight: 900,
    caps: true,
    fill: [1, 1, 1],
    stroke: [0, 0, 0],
    strokeW: 7,
    animIn: 'Bounce',
    animInDur: 0.45,
    animBy: 'word',
  },
  {
    id: 'punch',
    name: 'Punch',
    cat: 'Social',
    font: 'Montserrat',
    weight: 900,
    caps: true,
    fill: [1, 0.86, 0.15],
    stroke: [0, 0, 0],
    strokeW: 8,
    animIn: 'Elastic',
    animInDur: 0.6,
    animBy: 'word',
  },
  {
    id: 'slide',
    name: 'Slide',
    cat: 'Social',
    font: 'Oswald',
    weight: 700,
    caps: true,
    fill: [1, 1, 1],
    animIn: 'Slide',
    animInDur: 0.5,
    animBy: 'word',
  },
  {
    id: 'roll',
    name: 'Roll',
    cat: 'Social',
    font: 'Barlow Condensed',
    weight: 700,
    caps: true,
    fill: [1, 1, 1],
    stroke: [0, 0, 0],
    strokeW: 4,
    animIn: 'Roll',
    animInDur: 0.6,
    animBy: 'char',
  },
  {
    id: 'subtitle',
    name: 'Subtitle',
    cat: 'Social',
    font: 'Poppins',
    weight: 600,
    fill: [1, 1, 1],
    plate: { c: [0, 0, 0], o: 62 },
    animIn: 'Fade',
    animInDur: 0.2,
    animBy: 'line',
  },
  {
    id: 'label',
    name: 'Label',
    cat: 'Social',
    font: 'Poppins',
    weight: 800,
    fill: [0.06, 0.06, 0.08],
    plate: { c: [1, 1, 1], o: 100 },
    animIn: 'Pop',
    animInDur: 0.3,
    animBy: 'line',
  },
  {
    id: 'tape',
    name: 'Tape',
    cat: 'Social',
    font: 'Archivo Black',
    weight: 400,
    caps: true,
    fill: [0.06, 0.06, 0.08],
    plate: { c: [1, 0.851, 0.149], o: 100 },
    animIn: 'Stretch',
    animInDur: 0.3,
    animBy: 'line',
  },
  // Neon / glow
  {
    id: 'neon',
    name: 'Neon',
    cat: 'Neon',
    font: 'Bebas Neue',
    weight: 400,
    caps: true,
    fill: [0.45, 1, 0.95],
    fx: 'dglow',
    animIn: 'Elastic',
    animInDur: 0.7,
    animBy: 'char',
  },
  {
    id: 'hot',
    name: 'Hot',
    cat: 'Neon',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 0.42, 0.27],
    fx: 'dglow',
    animIn: 'Zoom out',
    animInDur: 0.5,
    animBy: 'char',
  },
  {
    id: 'pink',
    name: 'Pink Glow',
    cat: 'Neon',
    font: 'Poppins',
    weight: 800,
    fill: [1, 0.4, 0.8],
    fx: 'dglow',
    animIn: 'Pop',
    animInDur: 0.5,
    animBy: 'char',
  },
  {
    id: 'arcade',
    name: 'Arcade',
    cat: 'Neon',
    font: 'Press Start 2P',
    weight: 400,
    fill: [0.6, 1, 0.6],
    fx: 'dglow',
    glow: [0.3, 1, 0.4],
    animIn: 'Flicker',
    animInDur: 0.7,
    animBy: 'char',
  },
  // Fun
  {
    id: 'type',
    name: 'Typewriter',
    cat: 'Fun',
    font: 'Space Mono',
    weight: 700,
    fill: [1, 1, 1],
    animIn: 'Typewriter',
    animInDur: 1.1,
    animBy: 'char',
  },
  { id: 'wave', name: 'Wave', cat: 'Fun', font: 'Pacifico', weight: 400, fill: [1, 1, 1], animIn: 'Wave', animInDur: 0.9, animBy: 'char' },
  {
    id: 'comic',
    name: 'Comic',
    cat: 'Fun',
    font: 'Bangers',
    weight: 400,
    fill: [1, 0.85, 0.2],
    stroke: [0, 0, 0],
    strokeW: 8,
    animIn: 'Elastic',
    animInDur: 0.6,
    animBy: 'char',
  },
  {
    id: 'marker',
    name: 'Marker',
    cat: 'Fun',
    font: 'Permanent Marker',
    weight: 400,
    fill: [1, 1, 1],
    animIn: 'Drop',
    animInDur: 0.5,
    animBy: 'word',
  },
  {
    id: 'glitch',
    name: 'Glitch',
    cat: 'Fun',
    font: 'Rubik Glitch',
    weight: 400,
    fill: [1, 1, 1],
    animIn: 'Flicker',
    animInDur: 0.6,
    animBy: 'char',
  },
  {
    id: 'spin',
    name: 'Spin Pop',
    cat: 'Fun',
    font: 'Montserrat',
    weight: 900,
    fill: [1, 0.85, 0.2],
    animIn: 'Spin',
    animInDur: 0.6,
    animBy: 'char',
  },
  // Seasonal
  {
    id: 'nye',
    name: 'New Year Gold',
    cat: 'Seasonal',
    sample: '2027',
    font: 'Cinzel',
    weight: 800,
    caps: true,
    fill: [1, 0.96, 0.78],
    fillB: [0.86, 0.6, 0.18],
    gloss: true,
    fx: 'dglow',
    glow: [1, 0.72, 0.25],
    animIn: 'Zoom out',
    animInDur: 0.7,
    animBy: 'word',
  },
  {
    id: 'countdown',
    name: 'Countdown',
    cat: 'Seasonal',
    sample: '3 2 1',
    font: 'Anton',
    weight: 400,
    caps: true,
    fill: [1, 1, 1],
    fx: 'dglow',
    glow: [1, 0.62, 0.2],
    motionBlur: true,
    animIn: 'Zoom out',
    animInDur: 0.3,
    animOut: 'Fade',
    animOutDur: 0.2,
    animBy: 'line',
  },
  {
    id: 'sparkler',
    name: 'Sparkler',
    cat: 'Seasonal',
    font: 'Pacifico',
    weight: 400,
    fill: [1, 0.93, 0.75],
    fx: 'dglow',
    glow: [1, 0.7, 0.3],
    animIn: 'Typewriter',
    animInDur: 1.2,
    animBy: 'char',
  },
  {
    id: 'party',
    name: 'Party',
    cat: 'Seasonal',
    font: 'Bangers',
    weight: 400,
    caps: true,
    fill: [1, 0.36, 0.62],
    fillB: [1, 0.78, 0.2],
    stroke: [0.16, 0.05, 0.25],
    strokeW: 8,
    animIn: 'Elastic',
    animInDur: 0.6,
    animBy: 'char',
  },
  {
    id: 'frost',
    name: 'Frost',
    cat: 'Seasonal',
    font: 'Playfair Display',
    weight: 800,
    fill: [1, 1, 1],
    fillB: [0.62, 0.85, 1],
    fx: 'dglow',
    glow: [0.5, 0.8, 1],
    animIn: 'Blur',
    animInDur: 0.9,
    animBy: 'word',
  },
  {
    id: 'sweet',
    name: 'Sweetheart',
    cat: 'Seasonal',
    font: 'Pacifico',
    weight: 400,
    fill: [1, 0.45, 0.62],
    stroke: [1, 1, 1],
    strokeW: 7,
    animIn: 'Pop',
    animInDur: 0.5,
    animBy: 'word',
  },
]

TEXT_PRESETS.push(...PLUS_LOOKS)
export const TEXT_CATS = ['Trending', 'Plus', 'Clean', 'Bold', 'Social', 'Neon', 'Fun', 'Cinematic', 'Seasonal'] as const

export const rgb = (c: number[]) =>
  `rgb(${c
    .slice(0, 3)
    .map(x => Math.round(Math.max(0, Math.min(1, x)) * 255))
    .join(',')})`

/** CSS to make a preview tile resemble a preset. */
export function previewStyle(p: TextPreset): Record<string, string> {
  const s: Record<string, string> = {
    color: rgb(p.fill),
    fontFamily: `"${p.font}", sans-serif`,
    fontWeight: String(p.weight),
    fontStyle: p.italic ? 'italic' : 'normal',
    textTransform: p.caps ? 'uppercase' : 'none',
  }
  if (p.blend && p.blend !== 'normal') s.mixBlendMode = p.blend
  if (p.mirror) s.WebkitBoxReflect = 'below -2px linear-gradient(transparent 35%, rgba(255,255,255,.35))'
  if (p.tilt) s.transform = `perspective(160px) rotateX(${Math.min(70, p.tilt)}deg)` // CSS rotateX(+) already tips the top away
  if (p.fillB) {
    const stops = p.gloss ? `${rgb(p.fill)}, #fff 42%, ${rgb(p.fill)} 48%, ${rgb(p.fillB)}` : `${rgb(p.fill)}, ${rgb(p.fillB)}`
    s.background = `linear-gradient(180deg, ${stops})`
    s.WebkitBackgroundClip = 'text'
    s.backgroundClip = 'text'
    s.color = 'transparent'
    s.WebkitTextFillColor = 'transparent'
  }
  if (p.plate) {
    s.background = `rgba(${p.plate.c.map(x => Math.round(x * 255)).join(',')},${p.plate.o / 100})`
    s.padding = '.12em .32em .16em'
    s.borderRadius = '.2em'
  }
  const shadows: string[] = []
  if (p.strokeW) s.WebkitTextStroke = `${Math.max(1, p.strokeW / 4)}px ${rgb(p.stroke ?? [0, 0, 0])}`
  if (p.fx === 'dglow') {
    const g = rgb(p.glow ?? p.fill)
    shadows.push(`0 0 6px ${g}`, `0 0 14px ${g}`)
  }
  if (p.fx === 'shadow') shadows.push('2px 3px 4px rgba(0,0,0,.6)')
  if (shadows.length) s.textShadow = shadows.join(',')
  return s
}

/** The other way round: the look of a text layer, to keep or to send to someone. What was typed isn't part of it. */
export function lookOf(x: Layer, name: string): TextPreset | null {
  const t = x.text
  if (!t) return null
  const at = (p: { v: unknown; k?: { v: unknown }[] } | undefined, d: any) => (p ? (p.k?.length ? p.k[p.k.length - 1].v : p.v) : d) as any,
    g = x.effects.find(e => e.type === 'dglow'),
    sh = x.effects.some(e => e.type === 'shadow'),
    tilt = x.threeD ? -(at(x.p.rotX, 0) as number) : 0,
    r = (c: number[]) => c.slice(0, 3).map(v => Math.round(v * 1000) / 1000),
    w = at(x.p.strokeW, 0) as number
  const xs = x.effects
    .filter(e => isPlusFx(e.type) && !e.tr && FX[e.type])
    .slice(0, 2)
    .map(e => ({ type: e.type, p: Object.fromEntries(FX[e.type].params.map(q => [q.id, at(e.p[q.id], q.def)])) as Record<string, Val> }))
  return {
    id: '',
    name,
    cat: 'Yours',
    ...(xs.length ? { x: xs } : {}),
    ...(xs.length || PLUS_ANIMS.includes(t.animIn) || PLUS_ANIMS.includes(t.animOut) ? { plus: true } : {}),
    font: t.font,
    weight: t.weight,
    caps: !!t.caps,
    italic: !!t.italic,
    fill: r(at(x.p.fill, [1, 1, 1])),
    ...(t.fillB ? { fillB: r(t.fillB), gloss: !!t.gloss } : {}),
    ...(w ? { stroke: r(at(x.p.stroke, [0, 0, 0])), strokeW: Math.round(w * 10) / 10 } : {}),
    ...(g ? { fx: 'dglow' as const, glow: r(at(g.p.tint, [1, 1, 1])) } : sh ? { fx: 'shadow' as const } : {}),
    motionBlur: x.motionBlur,
    blend: x.blend as TextPreset['blend'],
    mirror: !!t.mirror,
    ...(t.plate ? { plate: { c: r(t.plate.c), o: Math.round(t.plate.o) } } : {}),
    ...(tilt > 1 ? { tilt: Math.round(Math.min(80, tilt)) } : {}),
    animIn: t.animIn,
    animInDur: t.animInDur,
    animOut: t.animOut,
    animOutDur: t.animOutDur,
    animBy: t.animBy,
  }
}

/** Give a text layer a whole look, style and animation, in place. Pure, so captions and the looks menu share it. */
export function stylize(x: Layer, p: TextPreset) {
  if (!x.text) return
  Object.assign(x.text, {
    font: p.font,
    weight: p.weight,
    caps: !!p.caps,
    italic: !!p.italic,
    animIn: p.animIn,
    animInDur: p.animInDur,
    animOut: p.animOut ?? 'None',
    animOutDur: p.animOutDur ?? 0.4,
    animBy: p.animBy,
    fillB: p.fillB ? [...p.fillB] : null,
    gloss: !!p.gloss,
    mirror: !!p.mirror,
    plate: p.plate ? { c: [...p.plate.c], o: p.plate.o } : null,
  })
  x.motionBlur = !!p.motionBlur
  x.blend = p.blend ?? 'normal'
  // 3D floor looks lay the text back (negative tips the top away); other looks leave a layer's own 3D alone
  if (p.tilt) {
    x.threeD = true
    x.p.rotX = { v: -p.tilt }
  }
  x.p.fill = { v: [...p.fill] }
  x.p.stroke = { v: [...(p.stroke ?? [0, 0, 0])] }
  x.p.strokeW = { v: p.strokeW ?? 0 }
  x.effects = x.effects.filter(e => !['dglow', 'shadow'].includes(e.type) && !isPlusFx(e.type))
  if (p.fx === 'dglow') x.effects.push(mkEffect('dglow', { tint: [...(p.glow ?? p.fill)], exp: 0.7, r: 80 }))
  else if (p.fx === 'shadow') x.effects.push(mkEffect('shadow'))
  for (const f of p.x ?? []) if (FX[f.type]) x.effects.push(mkEffect(f.type, f.p))
}
