/** What a voice can sound like. Every effect works on a piece of sound at a time, in the preview and the export alike. */
export interface VoiceFx { name: string; /** seconds it has to hear from before */ pre: number; /** higher than 1 is a higher voice, at the same speed */ pitch?: number; run(x: Float32Array, rate: number, t: number): void }
/** Length of the pieces a voice is cut into to change its pitch, in seconds. */
export const GRAIN = .07

/** One round of filtering (the usual two-pole kind). */
function filter(x: Float32Array, rate: number, kind: 'low' | 'high' | 'peak', f: number, q = .707, gain = 0) {
  const w = 2 * Math.PI * f / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gain / 40); let b0, b1, b2, a0, a1, a2
  if (kind === 'low') { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al } else if (kind === 'high') { b1 = -(1 + c); b0 = b2 = -b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al } else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y }
}
const none = () => {}
/** Copies of the sound that come later and softer. Works backward through the piece, so a copy is never copied again. */
const later = (x: Float32Array, rate: number, taps: [number, number][]) => { for (let i = x.length - 1; i >= 0; i--) { let s = x[i]; for (const [d, g] of taps) { const j = i - Math.round(d * rate); if (j >= 0) s += x[j] * g } x[i] = s } }
/** Turn the quiet bits between words down, and even out the loud ones. */
function tidy(x: Float32Array, rate: number) {
  const up = Math.exp(-1 / (rate * .004)), down = Math.exp(-1 / (rate * .11)); let e = 0, g = 1
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); e = a > e ? a + (e - a) * up : a + (e - a) * down; const want = (e < .012 ? Math.max(.12, e / .012) : 1) * (e > .2 ? Math.pow(e / .2, -.45) : 1) * 1.25; g += (want - g) * .004; x[i] *= g }
}
export const VOICES: Record<string, VoiceFx> = {
  clean: { name: 'Clean up', pre: .35, run: (x, r) => { filter(x, r, 'high', 85); filter(x, r, 'peak', 260, .9, -2.5); filter(x, r, 'peak', 3600, .8, 3); tidy(x, r) } },
  deep: { name: 'Deep', pre: .05, pitch: .74, run: (x, r) => filter(x, r, 'peak', 140, .8, 3) },
  monster: { name: 'Monster', pre: .1, pitch: .56, run: (x, r) => { for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * 2.4) * .62; filter(x, r, 'low', 3800) } },
  high: { name: 'High', pre: .02, pitch: 1.5, run: none },
  robot: { name: 'Robot', pre: .06, run: (x, r, t) => { for (let i = 0; i < x.length; i++) x[i] *= Math.sin(2 * Math.PI * 58 * (t + i / r)) * 1.5; later(x, r, [[.011, .55], [.023, .35]]); filter(x, r, 'high', 120) } },
  radio: { name: 'Old radio', pre: .06, run: (x, r) => { filter(x, r, 'high', 420); filter(x, r, 'high', 420); filter(x, r, 'low', 2900); filter(x, r, 'low', 2900); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * 4) * .5 } },
  echo: { name: 'Echo', pre: 1.05, run: (x, r) => later(x, r, [[.26, .42], [.52, .24], [.78, .13], [1.04, .07]]) },
  room: { name: 'Big room', pre: .75, run: (x, r) => later(x, r, [[.017, .3], [.031, .27], [.053, .24], [.083, .21], [.127, .18], [.181, .15], [.251, .12], [.337, .095], [.449, .07], [.571, .05], [.709, .03]]) },
}
