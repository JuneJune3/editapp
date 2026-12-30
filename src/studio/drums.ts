/** Every drum is a formula, so there's nothing to download and nothing to license. */
export const SR = 48000
type F = (t: number, i: number) => number
const TAU = Math.PI * 2
/** The same noise every time, so a song always sounds the same. */
function noise(seed: number) {
  let s = seed * 7919 + 1
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) | 0
    return ((s ^ (s >>> 14)) >>> 0) / 2147483648 - 1
  }
}
const env = (t: number, a: number, d: number) => (t < a ? t / a : Math.exp(-(t - a) / d))
/** Phase of a tone that slides from f0 to f1. */
const slide = (t: number, f0: number, f1: number, k: number) => TAU * (f1 * t + (f0 - f1) * k * (1 - Math.exp(-t / k)))
/** Simple filters that keep their own memory. */
function band(f: number, q: number) {
  const g = Math.tan((Math.PI * Math.min(f, SR * 0.45)) / SR),
    k = 1 / q
  let a = 0,
    b = 0
  return (x: number) => {
    const h = (x - (k + g) * a - b) / (1 + g * (g + k)),
      bp = g * h + a,
      lp = g * bp + b
    a = g * h + bp
    b = g * bp + lp
    return { h, b: bp, l: lp }
  }
}
const make = (len: number, f: () => F, drive = 1): Float32Array<ArrayBuffer> => {
  const n = Math.round(len * SR),
    o = new Float32Array(n),
    g = f()
  let m = 0
  for (let i = 0; i < n; i++) {
    o[i] = Math.tanh(g(i / SR, i) * drive)
    m = Math.max(m, Math.abs(o[i]))
  }
  const k = 0.92 / (m || 1),
    e = Math.min(n, 400)
  for (let i = 0; i < n; i++) o[i] *= k * Math.min(1, (n - i) / e)
  return o
}
const metal = [2.0, 3.01, 4.16, 5.43, 6.79, 8.21]
const hats = (len: number, d: number, tone = 320, seed = 3) =>
  make(
    len,
    () => {
      const n = noise(seed),
        hp = band(7600, 0.8)
      return t => {
        let s = 0
        for (const m of metal) s += Math.sin(TAU * tone * m * t * 2.1) > 0 ? 1 : -1
        return hp(s * 0.16 + n() * 0.7).h * env(t, 0.0005, d)
      }
    },
    1.3,
  )
interface Drum {
  name: string
  group: 'Kicks' | 'Snares and claps' | 'Hats and cymbals' | 'Percussion' | 'Effects'
  make(): Float32Array<ArrayBuffer>
  /** notes play it higher or lower */ keys?: boolean
}
export const DRUMS: Record<string, Drum> = {
  kick: {
    name: 'Kick',
    group: 'Kicks',
    make: () =>
      make(
        0.45,
        () => {
          const n = noise(1)
          return t => Math.sin(slide(t, 190, 48, 0.035)) * env(t, 0.001, 0.16) + n() * env(t, 0.0004, 0.004) * 0.5
        },
        1.7,
      ),
  },
  kickhard: {
    name: 'Hard kick',
    group: 'Kicks',
    make: () =>
      make(
        0.5,
        () => {
          const n = noise(2)
          return t => Math.tanh(Math.sin(slide(t, 340, 52, 0.022)) * 3) * env(t, 0.0005, 0.17) + n() * env(t, 0.0004, 0.006)
        },
        2.2,
      ),
  },
  kicksoft: {
    name: 'Soft kick',
    group: 'Kicks',
    make: () => make(0.4, () => t => Math.sin(slide(t, 120, 50, 0.03)) * env(t, 0.004, 0.13)),
  },
  kicklofi: {
    name: 'Dusty kick',
    group: 'Kicks',
    make: () =>
      make(
        0.38,
        () => {
          const n = noise(5),
            lp = band(1700, 0.7)
          return t => lp(Math.sin(slide(t, 150, 58, 0.03)) * env(t, 0.002, 0.11) + n() * 0.05 * env(t, 0.001, 0.14)).l
        },
        2.4,
      ),
  },
  '808': {
    name: '808 bass',
    group: 'Kicks',
    keys: true,
    make: () => make(2.4, () => t => Math.sin(slide(t, 180, 65.41, 0.028)) * env(t, 0.002, 0.85), 1.9),
  },
  snare: {
    name: 'Snare',
    group: 'Snares and claps',
    make: () =>
      make(
        0.4,
        () => {
          const n = noise(7),
            bp = band(1900, 0.6)
          return t => Math.sin(slide(t, 260, 182, 0.02)) * env(t, 0.0006, 0.06) * 0.9 + bp(n()).h * env(t, 0.0006, 0.1) * 0.75
        },
        1.6,
      ),
  },
  snaretrap: {
    name: 'Sharp snare',
    group: 'Snares and claps',
    make: () =>
      make(
        0.42,
        () => {
          const n = noise(9),
            bp = band(3300, 0.8)
          return t => Math.sin(slide(t, 420, 230, 0.012)) * env(t, 0.0004, 0.035) + bp(n()).h * env(t, 0.0004, 0.12) * 0.8
        },
        1.9,
      ),
  },
  snarelofi: {
    name: 'Dusty snare',
    group: 'Snares and claps',
    make: () =>
      make(
        0.36,
        () => {
          const n = noise(10),
            lp = band(4200, 0.7)
          return t => lp(Math.sin(slide(t, 230, 175, 0.02)) * env(t, 0.001, 0.07) + n() * env(t, 0.001, 0.09) * 0.8).l
        },
        1.7,
      ),
  },
  clap: {
    name: 'Clap',
    group: 'Snares and claps',
    make: () =>
      make(
        0.42,
        () => {
          const n = noise(11),
            bp = band(1500, 1.4)
          return t => {
            const c = [0, 0.011, 0.022, 0.031].reduce((s, d, i) => s + (t >= d ? Math.exp(-(t - d) / (i === 3 ? 0.085 : 0.0045)) : 0), 0)
            return bp(n()).b * c
          }
        },
        2,
      ),
  },
  snap: {
    name: 'Finger snap',
    group: 'Snares and claps',
    make: () =>
      make(
        0.22,
        () => {
          const n = noise(12),
            bp = band(2300, 4)
          return t => bp(n()).b * (env(t, 0.0004, 0.02) + (t > 0.012 ? Math.exp(-(t - 0.012) / 0.03) : 0))
        },
        2,
      ),
  },
  rim: {
    name: 'Rim',
    group: 'Snares and claps',
    make: () => make(0.12, () => t => (Math.sin(TAU * 1720 * t) + Math.sin(TAU * 820 * t) * 0.8) * env(t, 0.0003, 0.014), 1.4),
  },
  hat: { name: 'Closed hat', group: 'Hats and cymbals', make: () => hats(0.12, 0.022) },
  hattight: { name: 'Tight hat', group: 'Hats and cymbals', make: () => hats(0.07, 0.011, 410, 4) },
  open: { name: 'Open hat', group: 'Hats and cymbals', make: () => hats(0.6, 0.16) },
  ride: {
    name: 'Ride',
    group: 'Hats and cymbals',
    make: () =>
      make(1.6, () => {
        const n = noise(14),
          hp = band(5200, 0.8)
        return t => {
          let s = 0
          for (const m of metal) s += Math.sin(TAU * 430 * m * t)
          return s * 0.12 * env(t, 0.001, 0.5) + hp(n()).h * env(t, 0.001, 0.3) * 0.3
        }
      }),
  },
  crash: {
    name: 'Crash',
    group: 'Hats and cymbals',
    make: () =>
      make(2.4, () => {
        const n = noise(15),
          hp = band(3800, 0.7)
        return t => {
          let s = 0
          for (const m of metal) s += Math.sin(TAU * 517 * m * t) > 0 ? 1 : -1
          return hp(s * 0.1 + n()).h * env(t, 0.002, 0.55)
        }
      }),
  },
  shaker: {
    name: 'Shaker',
    group: 'Hats and cymbals',
    make: () =>
      make(
        0.16,
        () => {
          const n = noise(16),
            bp = band(6800, 1.1)
          return t => bp(n()).b * Math.sin(Math.min(1, t / 0.13) * Math.PI)
        },
        1.5,
      ),
  },
  tomlow: {
    name: 'Low tom',
    group: 'Percussion',
    make: () => make(0.6, () => t => Math.sin(slide(t, 150, 88, 0.06)) * env(t, 0.001, 0.2), 1.4),
  },
  tomhigh: {
    name: 'High tom',
    group: 'Percussion',
    make: () => make(0.45, () => t => Math.sin(slide(t, 260, 165, 0.05)) * env(t, 0.001, 0.14), 1.4),
  },
  conga: {
    name: 'Conga',
    group: 'Percussion',
    make: () =>
      make(0.4, () => {
        const n = noise(17)
        return t =>
          (Math.sin(slide(t, 340, 292, 0.015)) + Math.sin(TAU * 610 * t) * 0.25) * env(t, 0.0008, 0.1) + n() * env(t, 0.0004, 0.004) * 0.4
      }),
  },
  cowbell: {
    name: 'Cowbell',
    group: 'Percussion',
    keys: true,
    make: () =>
      make(
        0.5,
        () => {
          const bp = band(1500, 1.1)
          return t =>
            bp((Math.sin(TAU * 540 * t) > 0 ? 1 : -1) + (Math.sin(TAU * 800 * t) > 0 ? 1 : -1)).b *
            (env(t, 0.0005, 0.035) * 0.7 + env(t, 0.0005, 0.14) * 0.5)
        },
        1.5,
      ),
  },
  wood: {
    name: 'Wood block',
    group: 'Percussion',
    make: () => make(0.16, () => t => Math.sin(slide(t, 1250, 1020, 0.008)) * env(t, 0.0004, 0.03)),
  },
  tamb: {
    name: 'Tambourine',
    group: 'Percussion',
    make: () =>
      make(0.3, () => {
        const n = noise(18),
          hp = band(8200, 1)
        return t =>
          hp(n()).h * (env(t, 0.001, 0.03) + env(Math.max(0, t - 0.025), 0.001, 0.07) * 0.5) +
          Math.sin(TAU * 9300 * t) * env(t, 0.001, 0.05) * 0.2
      }),
  },
  zap: { name: 'Zap', group: 'Effects', make: () => make(0.4, () => t => Math.sin(slide(t, 3600, 60, 0.05)) * env(t, 0.001, 0.11), 1.5) },
  riser: {
    name: 'Riser',
    group: 'Effects',
    make: () =>
      make(3.6, () => {
        const n = noise(20),
          a = noise(21)
        let ph = 0,
          y = 0
        return t => {
          const u = t / 3.6
          ph += (180 + 2400 * u * u) / SR
          y += (n() - y) * (0.02 + u * u * 0.6)
          return (y * 1.6 + Math.sin(TAU * ph) * 0.25 + a() * 0.02) * u * u
        }
      }),
  },
  impact: {
    name: 'Impact',
    group: 'Effects',
    make: () =>
      make(
        3,
        () => {
          const n = noise(22)
          let y = 0
          return t => {
            y += (n() - y) * (0.03 + 0.4 * Math.exp(-t / 0.12))
            return Math.sin(slide(t, 130, 31, 0.1)) * env(t, 0.002, 0.6) + y * env(t, 0.001, 0.5) * 1.3
          }
        },
        2,
      ),
  },
  crackle: {
    name: 'Vinyl crackle',
    group: 'Effects',
    make: () =>
      make(4, () => {
        const n = noise(23),
          m = noise(24)
        let y = 0
        return () => {
          const p = m() > 0.9994 ? n() * 6 : 0
          y = y * 0.72 + p
          return y + n() * 0.035
        }
      }),
  },
}
const done = new Map<string, AudioBuffer>()
export function drumBuffer(id: string): AudioBuffer {
  let b = done.get(id)
  if (!b) {
    const d = (DRUMS[id] ?? DRUMS.kick).make()
    b = new AudioBuffer({ length: d.length, numberOfChannels: 1, sampleRate: SR })
    b.copyToChannel(d, 0)
    done.set(id, b)
  }
  return b
}
/** Drums that play notes are tuned to this key. */
export const DRUM_ROOT = 36
