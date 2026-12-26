import type { Ease, Val } from '../core/types'
import type { Preset, Transition } from '../core/presets'
import type { TextPreset } from '../core/textPresets'

/** Ready-made moves, transitions and text looks built from the Plus effects. Without Plus the effects in them draw nothing. */
const OUT: Ease = [0.05, 0.9, 0.1, 1], IN: Ease = [0.7, 0, 0.9, 0.35], IO: Ease = [0.45, 0, 0.45, 1], SOFT: Ease = [0.3, 0, 0.3, 1]
type K = [number, Val, Ease?]
const k = (...x: K[]) => x

export const PLUS_PRESETS: Preset[] = [
  { id: 'pp-flip', name: 'Flip in', cat: 'Plus', mb: true, fx: [{ type: 'x-turn', p: { view: 130 }, k: { ang: k([0, -112, [0.1, 0.9, 0.2, 1.08]], [0.7, 0]) } }] },
  { id: 'pp-build', name: 'Build from glass', cat: 'Plus', fx: [{ type: 'x-shatter', p: { grav: 0, spin: 120 }, k: { p: k([0, 88, [0.1, 0.7, 0.2, 1]], [1, 0]) } }] },
  { id: 'pp-break', name: 'Break apart', cat: 'Plus', fx: [{ type: 'x-shatter', from: 'out', k: { p: k([1, 0, [0.3, 0, 0.7, 0.9]], [0, 100]) } }] },
  { id: 'pp-form', name: 'Form from dust', cat: 'Plus', fx: [{ type: 'x-dust', p: { ember: 0 }, k: { p: k([0, 100, [0.2, 0.4, 0.4, 1]], [1.3, 0]) } }] },
  { id: 'pp-gone', name: 'Blow away', cat: 'Plus', fx: [{ type: 'x-dust', from: 'out', k: { p: k([1.5, 0, [0.3, 0, 0.7, 0.8]], [0, 100]) } }] },
  { id: 'pp-strike', name: 'Lightning strike', cat: 'Plus', mb: true, fx: [{ type: 'x-bolt', p: { rate: 1.6 }, k: { int: k([0, 220, SOFT], [0.75, 0]), light: k([0, 130, SOFT], [0.75, 0]) } }, { type: 'shake', p: { amp: 60, freq: 13, zoom: 8, rot: 2, decay: 7 } }] },
  { id: 'pp-impact', name: 'Impact hit', cat: 'Plus', mb: true, fx: [{ type: 'x-impact', p: { flip: 12 }, k: { amt: k([0, 100, [0, 0, 1, 1]], [0.33, 100], [0.334, 0]) } }, { type: 'shake', p: { amp: 90, freq: 14, zoom: 16, rot: 3, decay: 7 } }] },
  { id: 'pp-speed', name: 'Out of light speed', cat: 'Plus', fx: [{ type: 'x-warp', k: { amt: k([0, 180, OUT], [0.8, 0]) } }] },
  { id: 'pp-flare', name: 'Flare in', cat: 'Plus', fx: [{ type: 'x-flare', k: { int: k([0, 8, OUT], [0.9, 0.9]), thr: k([0, 10, OUT], [0.9, 62]) } }] },
  { id: 'pp-fire', name: 'Catch fire', cat: 'Plus', fx: [{ type: 'x-aura', k: { h: k([0, 30, OUT], [0.8, 230]), int: k([0, 0, OUT], [0.5, 1]) } }] },
  { id: 'pp-metal', name: 'Turn to metal', cat: 'Plus', fx: [{ type: 'x-chrome', k: { amt: k([0, 0, SOFT], [0.8, 100]), relief: k([0, 0, SOFT], [0.9, 100]) } }] },
  { id: 'pp-holo', name: 'Hologram on', cat: 'Plus', fx: [{ type: 'x-holo', k: { glitch: k([0, 200, SOFT], [0.7, 25]), int: k([0, 0.2, SOFT], [0.35, 1.3], [0.7, 1]) } }] },
  { id: 'pp-draw', name: 'Draw round it', cat: 'Plus', fx: [{ type: 'x-scrib', k: { draw: k([0, 0, SOFT], [0.9, 100]) } }] },
  { id: 'pp-tvon', name: 'TV on', cat: 'Plus', fx: [{ type: 'x-tv', k: { p: k([0, 96, [0.2, 0, 0.3, 1]], [0.6, 0]) } }] },
  { id: 'pp-tvoff', name: 'TV off', cat: 'Plus', fx: [{ type: 'x-tv', from: 'out', k: { p: k([0.6, 0, SOFT], [0, 100]) } }] },
  { id: 'pp-cinema', name: 'Cinema', cat: 'Plus', fx: [{ type: 'x-film', p: { dust: 12, grain: 40 } }, { type: 'x-flare', p: { int: 0.7, ghost: 25, halo: 0 } }] },
]
/** `under` shows the next clip behind this one while it goes; `next` is what the next clip does meanwhile. */
export const PLUS_TRANSITIONS: Transition[] = [
  { id: 'tp-shatter', name: 'Shatter', dur: 0.9, plus: true, under: true, out: [{ type: 'x-shatter', p: { force: 130 }, k: { p: k([1, 0, [0.3, 0, 0.7, 0.9]], [0, 100]) } }], in: [] },
  { id: 'tp-dust', name: 'Blown away', dur: 1.1, plus: true, under: true, out: [{ type: 'x-dust', k: { p: k([1, 0, [0.35, 0, 0.7, 0.9]], [0, 100]) } }], in: [] },
  { id: 'tp-page', name: 'Page turn', dur: 0.8, plus: true, under: true, out: [{ type: 'x-curl', k: { p: k([1, 0, IO], [0, 100]) } }], in: [] },
  { id: 'tp-ring', name: 'Spark ring', dur: 0.9, plus: true, under: true, out: [{ type: 'x-ring', k: { p: k([1, 0, [0.5, 0, 0.75, 0.8]], [0, 100]) } }], in: [] },
  { id: 'tp-ink', name: 'Ink bleed', dur: 0.9, plus: true, under: true, out: [{ type: 'x-ink', k: { p: k([1, 0, [0.35, 0.1, 0.6, 1]], [0, 100]) } }], in: [] },
  { id: 'tp-cube', name: 'Cube', dur: 0.7, plus: true, under: true, out: [{ type: 'x-turn', p: { hinge: 3 }, k: { ang: k([1, 0, IO], [0, -90]) } }], next: [{ type: 'x-turn', p: { hinge: 3 }, k: { ang: k([1, 90, IO], [0, 0]) } }], in: [] },
  { id: 'tp-door', name: 'Swing open', dur: 0.7, plus: true, under: true, out: [{ type: 'x-turn', p: { hinge: 1, view: 120 }, k: { ang: k([1, 0, IO], [0, 124]) } }], in: [] },
  { id: 'tp-flip', name: 'Card flip', dur: 0.35, plus: true, out: [{ type: 'x-turn', k: { ang: k([1, 0, IN], [0, 90]) } }], in: [{ type: 'x-turn', k: { ang: k([0, -90, OUT], [1, 0]) } }] },
  { id: 'tp-speed', name: 'Light speed', dur: 0.4, plus: true, out: [{ type: 'x-warp', k: { amt: k([1, 0, IN], [0, 200]) } }, { type: 'exposure', k: { e: k([0.35, 0, IN], [0, 2.4]) } }], in: [{ type: 'x-warp', k: { amt: k([0, 200, OUT], [1, 0]) } }, { type: 'exposure', k: { e: k([0, 2.4, OUT], [0.5, 0]) } }] },
  { id: 'tp-melt', name: 'Pixel melt', dur: 0.5, plus: true, out: [{ type: 'x-sort', p: { thr: 22 }, k: { amt: k([1, 0, IN], [0, 100]), len: k([1, 20, IN], [0, 900]) } }], in: [{ type: 'x-sort', p: { thr: 22 }, k: { amt: k([0, 100, OUT], [1, 0]), len: k([0, 900, OUT], [1, 20]) } }] },
  { id: 'tp-flare', name: 'Flare burn', dur: 0.4, plus: true, out: [{ type: 'x-flare', k: { int: k([1, 0, IN], [0, 8]), thr: k([1, 70, IN], [0, 4]) } }, { type: 'exposure', k: { e: k([0.6, 0, IN], [0, 4]) } }], in: [{ type: 'x-flare', k: { int: k([0, 8, OUT], [1, 0]), thr: k([0, 4, OUT], [1, 70]) } }, { type: 'exposure', k: { e: k([0, 4, OUT], [0.6, 0]) } }] },
  { id: 'tp-smoke', name: 'Smoke screen', dur: 0.7, plus: true, out: [{ type: 'x-smoke', p: { speed: 2 }, k: { amt: k([1, 0, SOFT], [0, 150]), rise: k([1, 30, SOFT], [0, 150]) } }], in: [{ type: 'x-smoke', p: { speed: 2 }, k: { amt: k([0, 150, SOFT], [1, 0]), rise: k([0, 150, SOFT], [1, 60]) } }] },
  { id: 'tp-tv', name: 'Channel change', dur: 0.4, plus: true, out: [{ type: 'x-tv', k: { p: k([1, 0, SOFT], [0, 88]) } }], in: [{ type: 'x-tv', k: { p: k([0, 88, SOFT], [1, 0]) } }] },
]
const W = [1, 1, 1]
export const PLUS_LOOKS: TextPreset[] = [
  { id: 'x-liquid', name: 'Liquid Chrome', cat: 'Plus', plus: true, font: 'Archivo Black', weight: 400, caps: true, fill: W, x: [{ type: 'x-chrome', p: { soft: 9, relief: 120 } }], animIn: 'Liquid', animInDur: 0.9, animBy: 'char', bg: 'linear-gradient(180deg,#fff,#8ea2c0 48%,#1b2030 52%,#8f8a88)' },
  { id: 'x-gold', name: 'Molten Gold', cat: 'Plus', plus: true, font: 'Cinzel', weight: 800, caps: true, fill: W, x: [{ type: 'x-chrome', p: { soft: 8, tint: [1, 0.72, 0.25] } }], animIn: 'Swirl', animInDur: 1, animBy: 'char', bg: 'linear-gradient(180deg,#ffe9a8,#e0a02a 48%,#4a2c05 52%,#d79b2e)' },
  { id: 'x-fire', name: 'On Fire', cat: 'Plus', plus: true, font: 'Anton', weight: 400, caps: true, fill: [1, 0.93, 0.7], fillB: [1, 0.55, 0.12], x: [{ type: 'x-aura', p: { h: 210 } }], animIn: 'Slam', animInDur: 0.6, animBy: 'word', bg: 'linear-gradient(0deg,#ffd257,#ff5a0a 60%,#5c0f00)' },
  { id: 'x-blue', name: 'Blue Flame', cat: 'Plus', plus: true, font: 'Anton', weight: 400, caps: true, fill: [0.9, 0.98, 1], fillB: [0.35, 0.72, 1], x: [{ type: 'x-aura', p: { h: 190, a: [0.05, 0.25, 1], b: [0.45, 0.92, 1] } }], animIn: 'Slam', animInDur: 0.6, animBy: 'word', bg: 'linear-gradient(0deg,#9be8ff,#1f6dff 60%,#06104a)' },
  { id: 'x-volt', name: 'Electric', cat: 'Plus', plus: true, font: 'Bebas Neue', weight: 400, caps: true, fill: W, x: [{ type: 'x-scrib', p: { color: [0.45, 0.7, 1], w: 2.5, off: 14, n: 4, wob: 170, rate: 18, glow: 130 } }], animIn: 'Scatter', animInDur: 0.8, animBy: 'char', bg: 'linear-gradient(135deg,#0b1030,#2946ff)' },
  { id: 'x-hologram', name: 'Hologram', cat: 'Plus', plus: true, font: 'Bebas Neue', weight: 400, caps: true, fill: W, x: [{ type: 'x-holo', p: { beam: 20 } }], animIn: 'Decode', animInDur: 1.1, animBy: 'char', bg: 'linear-gradient(180deg,#05323c,#0e7d8f)' },
  { id: 'x-doodle', name: 'Doodle', cat: 'Plus', plus: true, font: 'Archivo Black', weight: 400, caps: true, fill: [1, 0.86, 0.2], x: [{ type: 'x-scrib', p: { w: 6, off: 26, n: 3 } }], animIn: 'Flip 3D', animInDur: 0.8, animBy: 'char', bg: 'linear-gradient(135deg,#ff5f8a,#7a4dff)' },
  { id: 'x-melting', name: 'Melting', cat: 'Plus', plus: true, font: 'Anton', weight: 400, caps: true, fill: [1, 0.45, 0.75], fillB: [0.55, 0.3, 1], x: [{ type: 'x-sort', p: { len: 210, thr: 12, vary: 90 } }], animIn: 'Liquid', animInDur: 0.9, animBy: 'char', bg: 'linear-gradient(180deg,#ff74c0,#8c4dff)' },
]
