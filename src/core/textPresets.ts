import type { TextDoc } from './types'

/** A ready-made text look: a style and an in/out animation in one, like CapCut's text menu. */
export interface TextPreset {
  id: string
  name: string
  cat: 'Clean' | 'Bold' | 'Social' | 'Neon' | 'Fun' | 'Cinematic'
  sample?: string
  font: string
  weight: number
  caps?: boolean
  italic?: boolean
  /** 0–1 rgb */
  fill: number[]
  stroke?: number[]
  strokeW?: number
  fx?: 'dglow' | 'shadow'
  /** glow/tint colour when fx is a glow; defaults to the fill */
  glow?: number[]
  animIn: string
  animInDur: number
  animOut?: string
  animOutDur?: number
  animBy: TextDoc['animBy']
}

export const TEXT_PRESETS: TextPreset[] = [
  // Clean
  { id: 'clean', name: 'Clean', cat: 'Clean', font: 'Montserrat', weight: 800, fill: [1, 1, 1], animIn: 'Fade', animInDur: 0.5, animBy: 'word' },
  { id: 'bebas', name: 'Headline', cat: 'Clean', font: 'Bebas Neue', weight: 400, caps: true, fill: [1, 1, 1], animIn: 'Rise', animInDur: 0.6, animBy: 'line' },
  { id: 'elegant', name: 'Elegant', cat: 'Cinematic', font: 'Playfair Display', weight: 700, fill: [1, 1, 1], animIn: 'Fade', animInDur: 0.8, animBy: 'word' },
  { id: 'gold', name: 'Gold Serif', cat: 'Cinematic', font: 'Cinzel', weight: 700, caps: true, fill: [1, 0.82, 0.42], fx: 'shadow', animIn: 'Rise', animInDur: 0.7, animBy: 'line' },
  // Bold
  { id: 'impact', name: 'Impact', cat: 'Bold', font: 'Anton', weight: 400, caps: true, fill: [1, 1, 1], stroke: [0, 0, 0], strokeW: 5, animIn: 'Bounce', animInDur: 0.7, animBy: 'word' },
  { id: 'pop', name: 'Pop', cat: 'Bold', font: 'Archivo Black', weight: 400, fill: [1, 0.85, 0.2], stroke: [0, 0, 0], strokeW: 8, animIn: 'Pop', animInDur: 0.5, animBy: 'char' },
  { id: 'stretch', name: 'Stretch', cat: 'Bold', font: 'Archivo Black', weight: 400, caps: true, fill: [1, 1, 1], animIn: 'Stretch', animInDur: 0.5, animBy: 'char' },
  // Social / captions
  { id: 'caption', name: 'Caption', cat: 'Social', font: 'Montserrat', weight: 900, caps: true, fill: [1, 1, 1], stroke: [0, 0, 0], strokeW: 7, animIn: 'Bounce', animInDur: 0.45, animBy: 'word' },
  { id: 'punch', name: 'Punch', cat: 'Social', font: 'Montserrat', weight: 900, caps: true, fill: [1, 0.86, 0.15], stroke: [0, 0, 0], strokeW: 8, animIn: 'Elastic', animInDur: 0.6, animBy: 'word' },
  { id: 'slide', name: 'Slide', cat: 'Social', font: 'Oswald', weight: 700, caps: true, fill: [1, 1, 1], animIn: 'Slide', animInDur: 0.5, animBy: 'word' },
  { id: 'roll', name: 'Roll', cat: 'Social', font: 'Barlow Condensed', weight: 700, caps: true, fill: [1, 1, 1], stroke: [0, 0, 0], strokeW: 4, animIn: 'Roll', animInDur: 0.6, animBy: 'char' },
  // Neon / glow
  { id: 'neon', name: 'Neon', cat: 'Neon', font: 'Bebas Neue', weight: 400, caps: true, fill: [0.45, 1, 0.95], fx: 'dglow', animIn: 'Elastic', animInDur: 0.7, animBy: 'char' },
  { id: 'hot', name: 'Hot', cat: 'Neon', font: 'Anton', weight: 400, caps: true, fill: [1, 0.42, 0.27], fx: 'dglow', animIn: 'Zoom out', animInDur: 0.5, animBy: 'char' },
  { id: 'pink', name: 'Pink Glow', cat: 'Neon', font: 'Poppins', weight: 800, fill: [1, 0.4, 0.8], fx: 'dglow', animIn: 'Pop', animInDur: 0.5, animBy: 'char' },
  { id: 'arcade', name: 'Arcade', cat: 'Neon', font: 'Press Start 2P', weight: 400, fill: [0.6, 1, 0.6], fx: 'dglow', glow: [0.3, 1, 0.4], animIn: 'Flicker', animInDur: 0.7, animBy: 'char' },
  // Fun
  { id: 'type', name: 'Typewriter', cat: 'Fun', font: 'Space Mono', weight: 700, fill: [1, 1, 1], animIn: 'Typewriter', animInDur: 1.1, animBy: 'char' },
  { id: 'wave', name: 'Wave', cat: 'Fun', font: 'Pacifico', weight: 400, fill: [1, 1, 1], animIn: 'Wave', animInDur: 0.9, animBy: 'char' },
  { id: 'comic', name: 'Comic', cat: 'Fun', font: 'Bangers', weight: 400, fill: [1, 0.85, 0.2], stroke: [0, 0, 0], strokeW: 8, animIn: 'Elastic', animInDur: 0.6, animBy: 'char' },
  { id: 'marker', name: 'Marker', cat: 'Fun', font: 'Permanent Marker', weight: 400, fill: [1, 1, 1], animIn: 'Drop', animInDur: 0.5, animBy: 'word' },
  { id: 'glitch', name: 'Glitch', cat: 'Fun', font: 'Rubik Glitch', weight: 400, fill: [1, 1, 1], animIn: 'Flicker', animInDur: 0.6, animBy: 'char' },
  { id: 'spin', name: 'Spin Pop', cat: 'Fun', font: 'Montserrat', weight: 900, fill: [1, 0.85, 0.2], animIn: 'Spin', animInDur: 0.6, animBy: 'char' },
]

export const TEXT_CATS = ['Clean', 'Bold', 'Social', 'Neon', 'Fun', 'Cinematic'] as const

export const rgb = (c: number[]) => `rgb(${c.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255)).join(',')})`

/** CSS to make a preview tile resemble a preset. */
export function previewStyle(p: TextPreset): Record<string, string> {
  const s: Record<string, string> = { color: rgb(p.fill), fontFamily: `"${p.font}", sans-serif`, fontWeight: String(p.weight), fontStyle: p.italic ? 'italic' : 'normal', textTransform: p.caps ? 'uppercase' : 'none' }
  const shadows: string[] = []
  if (p.strokeW) s.WebkitTextStroke = `${Math.max(1, p.strokeW / 4)}px ${rgb(p.stroke ?? [0, 0, 0])}`
  if (p.fx === 'dglow') { const g = rgb(p.glow ?? p.fill); shadows.push(`0 0 6px ${g}`, `0 0 14px ${g}`) }
  if (p.fx === 'shadow') shadows.push('2px 3px 4px rgba(0,0,0,.6)')
  if (shadows.length) s.textShadow = shadows.join(',')
  return s
}
