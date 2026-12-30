/** Little sounds for edits, made on the device from nothing but maths: no downloads, no licences. */
const RATE = 44100
type Gen = (t: number, d: number, s: { n(): number; lp(v: number, f: number, k: number): number }) => number
const sin = (x: number) => Math.sin(2 * Math.PI * x),
  env = (t: number, d: number, a: number, r: number) => Math.min(1, t / a) * Math.min(1, Math.max(0, d - t) / r)
/** `at` is the moment that should land on the cut. */
export const SOUNDS: Record<string, { name: string; dur: number; at: number; vol: number; make: Gen }> = {
  whoosh: {
    name: 'Whoosh',
    dur: 0.7,
    at: 0.36,
    vol: 0.85,
    make: (t, d, s) => {
      const u = t / d,
        k = Math.exp(-Math.pow((u - 0.52) / 0.2, 2))
      return (s.lp(s.n(), 500 + 5200 * k, 0) - s.lp(s.n(), 260, 1)) * k * 1.5
    },
  },
  swish: {
    name: 'Fast swish',
    dur: 0.32,
    at: 0.15,
    vol: 0.7,
    make: (t, d, s) => {
      const k = Math.exp(-Math.pow((t / d - 0.48) / 0.19, 2)),
        v = s.n()
      return (s.lp(v, 2600 + 6400 * k, 0) - s.lp(v, 1500, 1)) * k * 1.7
    },
  },
  hit: {
    name: 'Hit',
    dur: 0.55,
    at: 0.004,
    vol: 1,
    make: (t, _d, s) =>
      sin(48 * t + (26 * (1 - Math.exp(-t * 26))) / 6.5) * Math.exp(-t * 8) * 0.95 + s.lp(s.n(), 3400, 0) * Math.exp(-t * 55) * 0.8,
  },
  boom: {
    name: 'Deep boom',
    dur: 1.8,
    at: 0.01,
    vol: 1,
    make: (t, d, s) =>
      (sin(36 * t + 2.4 * (1 - Math.exp(-t * 9))) * Math.exp(-t * 2.4) + s.lp(s.n(), 240, 0) * Math.exp(-t * 5) * 1.6) *
      env(t, d, 0.003, 0.3),
  },
  riser: {
    name: 'Riser',
    dur: 2,
    at: 1.97,
    vol: 0.7,
    make: (t, d, s) => {
      const u = t / d,
        k = u * u
      return (
        (s.lp(s.n(), 300 + 8200 * k, 0) * 0.75 + (sin(110 * t + 165 * t * u * u) + sin(110.9 * t + 166 * t * u * u)) * 0.16) *
        k *
        Math.min(1, (d - t) / 0.02)
      )
    },
  },
  pop: { name: 'Pop', dur: 0.12, at: 0.008, vol: 0.8, make: t => sin(420 * t + 5200 * t * t) * Math.exp(-t * 42) * Math.min(1, t / 0.002) },
  click: { name: 'Click', dur: 0.05, at: 0.002, vol: 0.7, make: (t, _d, s) => (sin(2100 * t) * 0.5 + s.n() * 0.5) * Math.exp(-t * 170) },
  ding: {
    name: 'Ding',
    dur: 1.2,
    at: 0.004,
    vol: 0.55,
    make: t =>
      (sin(1318.5 * t) * Math.exp(-t * 4) + sin(2637 * t) * 0.45 * Math.exp(-t * 6.5) + sin(3951 * t) * 0.2 * Math.exp(-t * 11)) *
      0.55 *
      Math.min(1, t / 0.002),
  },
  glitch: {
    name: 'Glitch',
    dur: 0.3,
    at: 0.02,
    vol: 0.6,
    make: (t, d, s) => {
      const i = Math.floor(t / 0.028),
        r = Math.abs(Math.sin(i * 91.7) * 4371.3) % 1
      return r < 0.28 ? 0 : (r > 0.62 ? Math.sign(sin((180 + r * 1900) * t)) * 0.55 : s.n() * 0.7) * env(t, d, 0.002, 0.02)
    },
  },
  tape: {
    name: 'Tape stop',
    dur: 0.8,
    at: 0.02,
    vol: 0.7,
    make: (t, d) => {
      const p = 230 * (t - (t * t) / (2 * d))
      return (sin(p) + sin(p * 1.5) * 0.5 + sin(p * 2.01) * 0.35) * 0.42 * env(t, d, 0.01, 0.12)
    },
  },
}
export function render(id: string): Float32Array {
  const q = SOUNDS[id],
    n = Math.round(q.dur * RATE),
    o = new Float32Array(n),
    st = [0, 0, 0]
  let seed = 1234567
  const s = {
    n: () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2147483648 - 1
    },
    lp: (v: number, f: number, k: number) => (st[k] += (v - st[k]) * (1 - Math.exp((-2 * Math.PI * Math.min(f, 18000)) / RATE))),
  }
  let top = 0
  for (let i = 0; i < n; i++) {
    o[i] = q.make(i / RATE, q.dur, s)
    top = Math.max(top, Math.abs(o[i]))
  }
  for (let i = 0; i < n; i++) o[i] *= ((q.vol * 0.92) / (top || 1)) * Math.min(1, (n - i) / 200)
  return o
}
export function soundFile(id: string): File {
  const x = render(id),
    b = new DataView(new ArrayBuffer(44 + x.length * 2)),
    w = (o: number, s: string) => {
      for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i))
    }
  w(0, 'RIFF')
  b.setUint32(4, 36 + x.length * 2, true)
  w(8, 'WAVEfmt ')
  b.setUint32(16, 16, true)
  b.setUint16(20, 1, true)
  b.setUint16(22, 1, true)
  b.setUint32(24, RATE, true)
  b.setUint32(28, RATE * 2, true)
  b.setUint16(32, 2, true)
  b.setUint16(34, 16, true)
  w(36, 'data')
  b.setUint32(40, x.length * 2, true)
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true)
  return new File([b.buffer], SOUNDS[id].name + '.wav', { type: 'audio/wav' })
}
