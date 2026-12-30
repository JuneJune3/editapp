/** What a voice can sound like. Every effect works on a piece of sound at a time, in the preview and the export alike. */
export interface VoiceFx {
  name: string
  /** seconds it has to hear from before */ pre: number
  /** higher than 1 is a higher voice, at the same speed */ pitch?: number
  run(x: Float32Array, rate: number, t: number): void
}
/** Length of the pieces a voice is cut into to change its pitch, in seconds. */
export const GRAIN = 0.07

/** One round of filtering (the usual two-pole kind). */
function filter(x: Float32Array, rate: number, kind: 'low' | 'high' | 'peak', f: number, q = 0.707, gain = 0) {
  const w = (2 * Math.PI * f) / rate,
    c = Math.cos(w),
    al = Math.sin(w) / (2 * q),
    A = Math.pow(10, gain / 40)
  let b0, b1, b2, a0, a1, a2
  if (kind === 'low') {
    b1 = 1 - c
    b0 = b2 = b1 / 2
    a0 = 1 + al
    a1 = -2 * c
    a2 = 1 - al
  } else if (kind === 'high') {
    b1 = -(1 + c)
    b0 = b2 = -b1 / 2
    a0 = 1 + al
    a1 = -2 * c
    a2 = 1 - al
  } else {
    b0 = 1 + al * A
    b1 = -2 * c
    b2 = 1 - al * A
    a0 = 1 + al / A
    a1 = -2 * c
    a2 = 1 - al / A
  }
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i],
      y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = v
    y2 = y1
    y1 = y
    x[i] = y
  }
}
const none = () => {}
/** Copies of the sound that come later and softer. Works backward through the piece, so a copy is never copied again. */
const later = (x: Float32Array, rate: number, taps: [number, number][]) => {
  for (let i = x.length - 1; i >= 0; i--) {
    let s = x[i]
    for (const [d, g] of taps) {
      const j = i - Math.round(d * rate)
      if (j >= 0) s += x[j] * g
    }
    x[i] = s
  }
}
/** Turn the quiet bits between words down, and even out the loud ones. */
function tidy(x: Float32Array, rate: number) {
  const up = Math.exp(-1 / (rate * 0.004)),
    down = Math.exp(-1 / (rate * 0.11))
  let e = 0,
    g = 1
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i])
    e = a > e ? a + (e - a) * up : a + (e - a) * down
    const want = (e < 0.012 ? Math.max(0.12, e / 0.012) : 1) * (e > 0.2 ? Math.pow(e / 0.2, -0.45) : 1) * 1.25
    g += (want - g) * 0.004
    x[i] *= g
  }
}
export const VOICES: Record<string, VoiceFx> = {
  clean: {
    name: 'Clean up',
    pre: 0.35,
    run: (x, r) => {
      filter(x, r, 'high', 85)
      filter(x, r, 'peak', 260, 0.9, -2.5)
      filter(x, r, 'peak', 3600, 0.8, 3)
      tidy(x, r)
    },
  },
  deep: { name: 'Deep', pre: 0.05, pitch: 0.74, run: (x, r) => filter(x, r, 'peak', 140, 0.8, 3) },
  monster: {
    name: 'Monster',
    pre: 0.1,
    pitch: 0.56,
    run: (x, r) => {
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * 2.4) * 0.62
      filter(x, r, 'low', 3800)
    },
  },
  high: { name: 'High', pre: 0.02, pitch: 1.5, run: none },
  robot: {
    name: 'Robot',
    pre: 0.06,
    run: (x, r, t) => {
      for (let i = 0; i < x.length; i++) x[i] *= Math.sin(2 * Math.PI * 58 * (t + i / r)) * 1.5
      later(x, r, [
        [0.011, 0.55],
        [0.023, 0.35],
      ])
      filter(x, r, 'high', 120)
    },
  },
  radio: {
    name: 'Old radio',
    pre: 0.06,
    run: (x, r) => {
      filter(x, r, 'high', 420)
      filter(x, r, 'high', 420)
      filter(x, r, 'low', 2900)
      filter(x, r, 'low', 2900)
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * 4) * 0.5
    },
  },
  echo: {
    name: 'Echo',
    pre: 1.05,
    run: (x, r) =>
      later(x, r, [
        [0.26, 0.42],
        [0.52, 0.24],
        [0.78, 0.13],
        [1.04, 0.07],
      ]),
  },
  room: {
    name: 'Big room',
    pre: 0.75,
    run: (x, r) =>
      later(x, r, [
        [0.017, 0.3],
        [0.031, 0.27],
        [0.053, 0.24],
        [0.083, 0.21],
        [0.127, 0.18],
        [0.181, 0.15],
        [0.251, 0.12],
        [0.337, 0.095],
        [0.449, 0.07],
        [0.571, 0.05],
        [0.709, 0.03],
      ]),
  },
}
