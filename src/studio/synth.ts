import { SR } from './drums'

/** What an instrument is made of. Everything is worked out while it plays; there are no recordings. */
export interface Inst {
  name: string
  group: 'Keys' | 'Bass' | 'Leads' | 'Pads and strings' | 'Plucks and bells'
  kind: 'osc' | 'fm' | 'string'
  p: Record<string, number>
  /** wave of the two oscillators */ w?: [OscillatorType, OscillatorType]
}
export interface Knob {
  id: string
  name: string
  min: number
  max: number
  d: number
  unit?: string
  /** moves in equal ratios rather than equal steps */ log?: boolean
}
export const KNOBS: Knob[] = [
  { id: 'a', name: 'Attack', min: 0.001, max: 2, d: 0.005, unit: 's', log: true },
  { id: 'd', name: 'Decay', min: 0.02, max: 4, d: 0.4, unit: 's', log: true },
  { id: 's', name: 'Sustain', min: 0, max: 1, d: 0.6 },
  { id: 'r', name: 'Release', min: 0.02, max: 4, d: 0.2, unit: 's', log: true },
  { id: 'cut', name: 'Brightness', min: 60, max: 18000, d: 6000, unit: 'Hz', log: true },
  { id: 'res', name: 'Edge', min: 0, max: 18, d: 0.7 },
  { id: 'fenv', name: 'Filter move', min: -4, max: 6, d: 0, unit: 'oct' },
  { id: 'mix', name: 'Second wave', min: 0, max: 1, d: 0.5 },
  { id: 'det', name: 'Detune', min: 0, max: 50, d: 7, unit: 'ct' },
  { id: 'sub', name: 'Sub', min: 0, max: 1, d: 0 },
  { id: 'uni', name: 'Width', min: 0, max: 1, d: 0 },
  { id: 'vib', name: 'Vibrato', min: 0, max: 60, d: 0, unit: 'ct' },
  { id: 'glide', name: 'Glide', min: 0, max: 0.5, d: 0, unit: 's' },
]
const K = Object.fromEntries(KNOBS.map(k => [k.id, k.d]))
export const INSTS: Record<string, Inst> = {
  piano: {
    name: 'Soft piano',
    group: 'Keys',
    kind: 'fm',
    p: { a: 0.002, d: 1.5, s: 0, r: 0.25, cut: 5200, idx: 1.1, ratio: 1, idxd: 0.5 },
  },
  epiano: {
    name: 'Electric piano',
    group: 'Keys',
    kind: 'fm',
    p: { a: 0.002, d: 1.9, s: 0.05, r: 0.3, cut: 7000, idx: 1.6, ratio: 14, idxd: 0.12, vib: 0 },
  },
  organ: {
    name: 'Organ',
    group: 'Keys',
    kind: 'osc',
    w: ['sine', 'triangle'],
    p: { a: 0.008, d: 0.1, s: 1, r: 0.08, cut: 7000, mix: 0.5, det: 0, sub: 0.5, vib: 5, oct: 1 },
  },
  clav: {
    name: 'Funky keys',
    group: 'Keys',
    kind: 'osc',
    w: ['square', 'sawtooth'],
    p: { a: 0.001, d: 0.28, s: 0.12, r: 0.08, cut: 1500, res: 5, fenv: 2.4, mix: 0.4, det: 4 },
  },
  bass: {
    name: 'Round bass',
    group: 'Bass',
    kind: 'osc',
    w: ['triangle', 'square'],
    p: { a: 0.004, d: 0.4, s: 0.55, r: 0.1, cut: 700, res: 2, fenv: 1.4, mix: 0.25, det: 3, sub: 0.6 },
  },
  sub: {
    name: 'Sub bass',
    group: 'Bass',
    kind: 'osc',
    w: ['sine', 'sine'],
    p: { a: 0.006, d: 0.3, s: 0.9, r: 0.12, cut: 900, mix: 0, det: 0, sub: 0.3, glide: 0.04 },
  },
  '808s': {
    name: '808 slide',
    group: 'Bass',
    kind: 'osc',
    w: ['sine', 'triangle'],
    p: { a: 0.002, d: 1.8, s: 0, r: 0.25, cut: 1400, mix: 0.15, det: 0, glide: 0.07, kickin: 1 },
  },
  reese: {
    name: 'Growl bass',
    group: 'Bass',
    kind: 'osc',
    w: ['sawtooth', 'sawtooth'],
    p: { a: 0.01, d: 0.5, s: 0.85, r: 0.12, cut: 900, res: 3, mix: 0.5, det: 24, sub: 0.5 },
  },
  acid: {
    name: 'Acid bass',
    group: 'Bass',
    kind: 'osc',
    w: ['sawtooth', 'square'],
    p: { a: 0.002, d: 0.22, s: 0.2, r: 0.06, cut: 420, res: 14, fenv: 3.2, mix: 0, det: 0, glide: 0.05 },
  },
  lead: {
    name: 'Bright lead',
    group: 'Leads',
    kind: 'osc',
    w: ['sawtooth', 'sawtooth'],
    p: { a: 0.005, d: 0.3, s: 0.75, r: 0.15, cut: 7500, res: 1, mix: 0.5, det: 12, uni: 0.4, vib: 6 },
  },
  super: {
    name: 'Wide lead',
    group: 'Leads',
    kind: 'osc',
    w: ['sawtooth', 'sawtooth'],
    p: { a: 0.006, d: 0.5, s: 0.8, r: 0.25, cut: 9500, mix: 0.5, det: 18, uni: 1 },
  },
  square: {
    name: 'Game lead',
    group: 'Leads',
    kind: 'osc',
    w: ['square', 'square'],
    p: { a: 0.001, d: 0.1, s: 0.6, r: 0.05, cut: 12000, mix: 0, det: 0 },
  },
  whistle: {
    name: 'Whistle',
    group: 'Leads',
    kind: 'osc',
    w: ['sine', 'triangle'],
    p: { a: 0.03, d: 0.2, s: 0.85, r: 0.12, cut: 5000, mix: 0.2, det: 0, vib: 18, glide: 0.06 },
  },
  pad: {
    name: 'Warm pad',
    group: 'Pads and strings',
    kind: 'osc',
    w: ['sawtooth', 'triangle'],
    p: { a: 0.5, d: 1, s: 0.85, r: 1.2, cut: 1700, res: 0.8, mix: 0.5, det: 11, uni: 0.8 },
  },
  air: {
    name: 'Airy pad',
    group: 'Pads and strings',
    kind: 'osc',
    w: ['triangle', 'sine'],
    p: { a: 0.8, d: 1, s: 0.9, r: 1.8, cut: 3800, mix: 0.5, det: 9, uni: 1, vib: 4, oct: 1 },
  },
  strings: {
    name: 'Strings',
    group: 'Pads and strings',
    kind: 'osc',
    w: ['sawtooth', 'sawtooth'],
    p: { a: 0.14, d: 0.5, s: 0.85, r: 0.4, cut: 3300, mix: 0.5, det: 9, uni: 0.6, vib: 7 },
  },
  choir: {
    name: 'Choir',
    group: 'Pads and strings',
    kind: 'osc',
    w: ['sawtooth', 'triangle'],
    p: { a: 0.22, d: 0.6, s: 0.9, r: 0.6, cut: 1150, res: 6, mix: 0.4, det: 10, uni: 0.7, vib: 11 },
  },
  pluck: {
    name: 'Pluck',
    group: 'Plucks and bells',
    kind: 'osc',
    w: ['sawtooth', 'square'],
    p: { a: 0.001, d: 0.22, s: 0, r: 0.15, cut: 900, res: 2, fenv: 3, mix: 0.35, det: 6, uni: 0.3 },
  },
  guitar: {
    name: 'Nylon guitar',
    group: 'Plucks and bells',
    kind: 'string',
    p: { a: 0.001, d: 3, s: 1, r: 0.18, cut: 9000, bright: 0.45 },
  },
  harp: { name: 'Harp', group: 'Plucks and bells', kind: 'string', p: { a: 0.001, d: 4, s: 1, r: 0.8, cut: 14000, bright: 0.8 } },
  bell: {
    name: 'Bell',
    group: 'Plucks and bells',
    kind: 'fm',
    p: { a: 0.001, d: 2.4, s: 0, r: 1.2, cut: 14000, idx: 2.6, ratio: 3.5, idxd: 1.1 },
  },
  kalimba: {
    name: 'Thumb piano',
    group: 'Plucks and bells',
    kind: 'fm',
    p: { a: 0.001, d: 0.7, s: 0, r: 0.4, cut: 6500, idx: 1.4, ratio: 5.4, idxd: 0.06 },
  },
  mallet: {
    name: 'Marimba',
    group: 'Plucks and bells',
    kind: 'fm',
    p: { a: 0.001, d: 0.4, s: 0, r: 0.25, cut: 4200, idx: 0.9, ratio: 4, idxd: 0.04 },
  },
}
export const instVal = (inst: string, p: Record<string, number>, k: string) => p[k] ?? INSTS[inst]?.p[k] ?? K[k] ?? 0
const hz = (k: number) => 440 * 2 ** ((k - 69) / 12)

/** A plucked string, worked out once per pitch and brightness. */
const strings = new Map<string, AudioBuffer>()
function string(k: number, bright: number) {
  const id = `${k}|${bright.toFixed(2)}`,
    was = strings.get(id)
  if (was) return was
  const f = hz(k),
    per = SR / f,
    N = Math.floor(per - 0.5),
    fr = per - 0.5 - N,
    len = Math.round(SR * Math.min(4, 1 + 260 / f)),
    o = new Float32Array(len),
    d = new Float32Array(N)
  let seed = 77 + k,
    lp = 0
  for (let i = 0; i < N; i++) {
    seed = (seed * 16807) % 2147483647
    const x = seed / 1073741823.5 - 1
    lp += (x - lp) * (0.15 + bright * 0.8)
    d[i] = lp
  }
  for (let i = N - 1, q = Math.max(1, Math.round(N * 0.22)); i >= q; i--) d[i] -= d[i - q] * 0.8 // where the string is plucked
  const keep = Math.pow(0.001, 1 / (f * Math.min(5, 0.8 + 500 / f)))
  let p = 0,
    a = 0,
    all = 0
  for (let i = 0; i < len; i++) {
    const x = d[p],
      y = (x + a) * 0.5
    a = x
    const z = y * keep
    all += (z - all) * (1 - fr * 0.5)
    d[p] = all
    o[i] = x
    p = (p + 1) % N
  }
  let m = 0
  for (const x of o) m = Math.max(m, Math.abs(x))
  for (let i = 0; i < len; i++) o[i] *= (0.8 / (m || 1)) * Math.min(1, (len - i) / 2000)
  const b = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: SR })
  b.copyToChannel(o, 0)
  strings.set(id, b)
  if (strings.size > 200) strings.delete(strings.keys().next().value!)
  return b
}
export interface Playing {
  stop(at: number): void
  end: number
}
/** Start a note. `off` is when the key is let go; leave it out for a key that's still down. `prev` is the note it glides from. */
export function voice(
  ctx: BaseAudioContext,
  to: AudioNode,
  inst: string,
  p: Record<string, number>,
  k: number,
  vel: number,
  at: number,
  off?: number,
  prev?: number,
): Playing {
  const I = INSTS[inst] ?? INSTS.piano,
    g = (n: string) => instVal(inst, p, n),
    a = g('a'),
    d = g('d'),
    s = g('s'),
    r = g('r'),
    amp = ctx.createGain(),
    fl = ctx.createBiquadFilter(),
    f = hz(k + 12 * g('oct')),
    srcs: AudioScheduledSourceNode[] = [],
    peak = vel * (I.kind === 'string' ? 0.7 : 0.34)
  fl.type = 'lowpass'
  const cut = Math.min(20000, g('cut') * (0.6 + 0.4 * vel) * Math.pow(2, (k - 60) / 36))
  fl.Q.value = g('res')
  fl.frequency.setValueAtTime(Math.max(30, Math.min(20000, cut * 2 ** g('fenv'))), at)
  if (g('fenv')) fl.frequency.setTargetAtTime(cut, at + a, d / 3)
  else fl.frequency.setValueAtTime(cut, at)
  amp.gain.setValueAtTime(0, at)
  amp.gain.linearRampToValueAtTime(peak, at + a)
  if (s < 1) amp.gain.setTargetAtTime(peak * s, at + a, d / 3)
  fl.connect(amp)
  amp.connect(to)
  let vib: GainNode | null = null
  if (g('vib')) {
    const o = ctx.createOscillator()
    vib = ctx.createGain()
    o.frequency.value = 5.3
    vib.gain.setValueAtTime(0, at)
    vib.gain.linearRampToValueAtTime(g('vib'), at + 0.35)
    o.connect(vib)
    srcs.push(o)
  }
  const osc = (type: OscillatorType, q: number, ct: number, gain: number, pan = 0, into: AudioNode = fl) => {
    if (gain <= 0) return null
    const o = ctx.createOscillator(),
      v = ctx.createGain()
    o.type = type
    o.detune.value = ct
    if (g('glide') && prev !== undefined && prev !== k) {
      o.frequency.setValueAtTime(q * 2 ** ((prev - k) / 12), at)
      o.frequency.exponentialRampToValueAtTime(q, at + g('glide'))
    } else if (g('kickin')) {
      o.frequency.setValueAtTime(q * 3, at)
      o.frequency.exponentialRampToValueAtTime(q, at + 0.05)
    } else o.frequency.setValueAtTime(q, at)
    vib?.connect(o.detune)
    v.gain.value = gain
    o.connect(v)
    if (pan) {
      const sp = ctx.createStereoPanner()
      sp.pan.value = pan
      v.connect(sp)
      sp.connect(into)
    } else v.connect(into)
    srcs.push(o)
    return { o, v }
  }
  if (I.kind === 'osc') {
    const mix = g('mix'),
      det = g('det'),
      uni = g('uni'),
      [w1, w2] = I.w!
    if (uni > 0.02)
      for (const [q, pan] of [
        [-1, -0.9],
        [-0.45, 0.5],
        [0, 0],
        [0.45, -0.5],
        [1, 0.9],
      ]) {
        osc(w1, f, q * det * 1.4, (1 - mix) * 0.42, pan * uni)
        if (mix) osc(w2, f, -q * det * 1.4 + 3, mix * 0.3, -pan * uni)
      }
    else {
      osc(w1, f, -det / 2, 1 - mix * 0.5)
      osc(w2, f, det / 2, mix * 0.8)
    }
    osc('sine', f / 2, 0, g('sub') * 0.9)
  } else if (I.kind === 'fm') {
    const car = osc('sine', f, 0, 1)!,
      m = ctx.createOscillator(),
      mg = ctx.createGain(),
      deep = f * g('ratio') * g('idx') * (0.35 + 0.65 * vel) * Math.min(1, 900 / (f * Math.sqrt(g('ratio'))))
    m.frequency.value = f * g('ratio')
    mg.gain.setValueAtTime(deep, at)
    mg.gain.setTargetAtTime(deep * 0.06, at, g('idxd'))
    m.connect(mg)
    mg.connect(car.o.frequency)
    srcs.push(m)
    osc('sine', f * 2, 3, 0.18)
    osc('triangle', f, 4, 0.16)
  } else {
    const b = ctx.createBufferSource()
    b.buffer = string(Math.round(k), g('bright'))
    b.playbackRate.value = 2 ** ((k - Math.round(k)) / 12)
    b.connect(fl)
    srcs.push(b)
  }
  for (const o of srcs) o.start(at)
  const v: Playing = {
    end: Infinity,
    stop(t) {
      if (v.end !== Infinity) return
      const now = Math.max(t, at + 0.004)
      amp.gain.cancelAndHoldAtTime ? amp.gain.cancelAndHoldAtTime(now) : amp.gain.cancelScheduledValues(now)
      amp.gain.setTargetAtTime(0, now, r / 4)
      v.end = now + r * 1.6 + 0.02
      for (const o of srcs) o.stop(v.end)
    },
  }
  if (off !== undefined) v.stop(off)
  srcs[0].onended = () => {
    amp.disconnect()
    fl.disconnect()
  }
  return v
}
