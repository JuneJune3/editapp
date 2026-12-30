import { uid } from '../core/anim'
import type { Fx } from './song'
import type { Knob } from './synth'

/** An effect as connected sound nodes. `set` moves its knobs while it plays, `beat` lines it up with the song. */
export interface Unit {
  in: AudioNode
  out: AudioNode
  set(p: Record<string, number>, bpm: number): void
  beat?(at: number, beat: number, bpm: number): void
  end?(): void
}
export interface FxDef {
  name: string
  group: 'Tone' | 'Loudness' | 'Space' | 'Movement' | 'Dirt'
  about: string
  knobs: (Knob & { opts?: string[] })[]
  make(c: BaseAudioContext): Unit
}
const k = (id: string, name: string, min: number, max: number, d: number, unit = '', log = false, opts?: string[]) => ({
  id,
  name,
  min,
  max,
  d,
  unit,
  log,
  opts,
})
const db = (v: number) => 10 ** (v / 20)
/** Short moves instead of jumps, so turning a knob doesn't click. */
const to = (a: AudioParam, v: number) => {
  if (Math.abs(a.value - v) > 1e-6) {
    if (settling) a.value = v
    else a.setTargetAtTime(v, 0, 0.012)
  }
}
/** While a chain is being built its knobs go straight to their places, so an export never starts with a slide. */
let settling = false
export const settle = (f: () => void) => {
  const was = settling
  settling = true
  try {
    f()
  } finally {
    settling = was
  }
}
const gain = (c: BaseAudioContext, v = 1) => {
  const g = c.createGain()
  g.gain.value = v
  return g
}
const biq = (c: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.707, g = 0) => {
  const b = c.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  b.gain.value = g
  return b
}
const line = (...n: AudioNode[]) => {
  for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i])
}
const lfo = (c: BaseAudioContext, f: number, into: AudioParam, depth: number, type: OscillatorType = 'sine') => {
  const o = c.createOscillator(),
    g = gain(c, depth)
  o.type = type
  o.frequency.value = f
  o.connect(g)
  g.connect(into)
  o.start()
  return { o, g }
}
/** The browser's compressor turns everything up by itself; this takes that back out, so what goes in at one level comes out at it. */
const squash = (c: BaseAudioContext) => {
  const n = c.createDynamicsCompressor(),
    back = gain(c)
  n.connect(back)
  return {
    n,
    back,
    set(th: number, ratio: number, knee: number, at: number, rel: number, up = 0) {
      to(n.threshold, th)
      to(n.ratio, ratio)
      to(n.knee, knee)
      to(n.attack, at)
      to(n.release, rel)
      const over = -th - knee / 2,
        full = over > 0 ? th + knee / 2 + over / ratio - (knee / 4) * (1 - 1 / ratio) : th
      to(back.gain, db(0.6 * Math.min(0, full) + up))
    },
  }
}
const curve = (f: (x: number) => number) => {
  const a = new Float32Array(2049)
  for (let i = 0; i < 2049; i++) a[i] = f(i / 1024 - 1)
  return a
}
const shape = (c: BaseAudioContext, f: (x: number) => number, over: OverSampleType = '2x') => {
  const s = c.createWaveShaper()
  s.curve = curve(f)
  s.oversample = over
  return s
}
/** Straight up to a point, then rounded towards 1. */
const soft = (from: number) => (x: number) => {
  const a = Math.abs(x)
  return a < from ? x : Math.sign(x) * (from + (1 - from) * Math.tanh((a - from) / (1 - from)))
}
/** Lows and the rest, cut so that adding them up again gives the same sound. */
const halves = (c: BaseAudioContext, f: number) => {
  const i = gain(c),
    b = (t: BiquadFilterType) => biq(c, t, f, -3.0103),
    l1 = b('lowpass'),
    l2 = b('lowpass'),
    h1 = b('highpass'),
    h2 = b('highpass')
  line(i, l1, l2)
  line(i, h1, h2)
  return {
    in: i,
    low: l2,
    high: h2,
    at(v: number) {
      for (const n of [l1, l2, h1, h2]) to(n.frequency, v)
    },
  }
}
/** The browser's compressor looks 6 ms ahead, so whatever goes past it has to wait as long. */
const late = (c: BaseAudioContext) => {
  const d = c.createDelay(0.05)
  d.delayTime.value = 0.006
  return d
}
const wet = (c: BaseAudioContext) => {
  const i = gain(c),
    o = gain(c),
    dry = gain(c),
    w = gain(c)
  i.connect(dry)
  dry.connect(o)
  w.connect(o)
  return {
    i,
    o,
    w,
    set(m: number) {
      to(dry.gain, Math.cos((m * Math.PI) / 2))
      to(w.gain, Math.sin((m * Math.PI) / 2))
    },
  }
}

const rooms = new Map<string, AudioBuffer>()
/** The sound of a room: noise that fades, darker as it goes, after a few first bounces. */
function room(len: number, dark: number): AudioBuffer {
  const id = `${len.toFixed(1)}|${dark.toFixed(2)}`,
    was = rooms.get(id)
  if (was) return was
  const sr = 48000,
    n = Math.round(sr * Math.min(8, len * 1.1 + 0.1)),
    b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr })
  for (let ch = 0; ch < 2; ch++) {
    const o = b.getChannelData(ch)
    let s = 12345 + ch * 777,
      y = 0
    for (let i = 0; i < n; i++) {
      s = (s * 16807) % 2147483647
      const t = i / sr,
        x = s / 1073741823.5 - 1,
        a = 0.06 + (1 - dark) * 0.85 * Math.exp((-t / len) * 2.2 * (1 + dark))
      y += (x - y) * a
      o[i] = y * Math.exp((-6.9 * t) / len) * Math.min(1, t / 0.012)
    }
    for (const [t, g] of [
      [0.007, 0.5],
      [0.0131, 0.42],
      [0.0197, 0.35],
      [0.0293, 0.28],
      [0.0419, 0.2],
    ])
      o[Math.round((t + ch * 0.0017) * sr)] += g * (ch ? -1 : 1) * 0.5
    let e = 0
    for (const v of o) e += v * v
    const q = 0.9 / Math.sqrt(e)
    for (let i = 0; i < n; i++) o[i] *= q
  }
  rooms.set(id, b)
  if (rooms.size > 24) rooms.delete(rooms.keys().next().value!)
  return b
}
const SPLITS: [string, number][] = [
  ['1/16', 0.25],
  ['1/8', 0.5],
  ['1/8 dotted', 0.75],
  ['1/4', 1],
  ['1/4 dotted', 1.5],
  ['1/2', 2],
]

export const FXS: Record<string, FxDef> = {
  // The lows get a path of their own: they're lifted, evened out and rounded off there, so a big bass never pulls the voice down with it.
  bass: {
    name: 'Bass booster',
    group: 'Tone',
    about: 'Deep, clean lows. The voice and the rest stay where they are',
    knobs: [
      k('amt', 'Boost', 0, 100, 50, '%'),
      k('f', 'Depth', 35, 120, 60, 'Hz', true),
      k('harm', 'Small speakers', 0, 100, 35, '%'),
      k('tight', 'Tighten', 0, 100, 50, '%'),
    ],
    make: c => {
      const i = gain(c),
        x = halves(c, 130),
        sub = biq(c, 'highpass', 24, -3),
        up = gain(c),
        bell = biq(c, 'peaking', 60, 0.8),
        s = squash(c),
        round = shape(c, soft(0.72), 'none'),
        lo = gain(c),
        mud = biq(c, 'peaking', 230, 0.8),
        rest = gain(c),
        sum = gain(c),
        dr = gain(c, 2.6),
        sat = shape(c, v => Math.tanh(v + 0.22) - Math.tanh(0.22), 'none'),
        hp = biq(c, 'highpass', 120, -3),
        hp2 = biq(c, 'highpass', 120, -3),
        top = biq(c, 'lowpass', 420, -3),
        h = gain(c, 0),
        l = squash(c),
        safe = shape(c, soft(0.86)),
        o = gain(c)
      line(i, x.in)
      line(x.low, sub, up, bell, s.n)
      line(s.back, round, lo, sum)
      line(s.back, dr, sat, hp, hp2, top, h, sum)
      line(x.high, late(c), mud, rest, sum)
      line(sum, l.n)
      line(l.back, safe, o)
      return {
        in: i,
        out: o,
        set(p) {
          const a = p.amt / 100,
            t = p.tight / 100
          x.at(Math.max(105, p.f * 2.1))
          to(sub.frequency, 22 + t * 8)
          to(up.gain, db(a * 8.5))
          to(bell.frequency, p.f)
          to(bell.gain, a * 5)
          s.set(-9 + (1 - a) * 6, 1 + Math.min(1, a * 3) * 2.6, 8, 0.012, 0.22 - t * 0.13, 1.8 * (1 - Math.min(1, a * 3)))
          to(mud.gain, -(a * 1.5 + a * t * 2.5))
          to(rest.gain, db(-a * 2.2))
          to(h.gain, ((a * p.harm) / 100) * 0.5)
          l.set(-1.5, 20, 1, 0.003, 0.08, 0)
        },
      }
    },
  },
  eq: {
    name: 'Equalizer',
    group: 'Tone',
    about: 'Turn five parts of the sound up or down',
    knobs: [
      k('b1', 'Low', -15, 15, 0, 'dB'),
      k('b2', 'Low mid', -15, 15, 0, 'dB'),
      k('b3', 'Mid', -15, 15, 0, 'dB'),
      k('b4', 'High mid', -15, 15, 0, 'dB'),
      k('b5', 'High', -15, 15, 0, 'dB'),
    ],
    make: c => {
      const b = [
        biq(c, 'lowshelf', 95),
        biq(c, 'peaking', 260, 0.9),
        biq(c, 'peaking', 1000, 0.9),
        biq(c, 'peaking', 3400, 0.9),
        biq(c, 'highshelf', 8500),
      ]
      line(...b)
      return {
        in: b[0],
        out: b[4],
        set(p) {
          b.forEach((x, i) => to(x.gain, p['b' + (i + 1)]))
        },
      }
    },
  },
  filter: {
    name: 'Filter',
    group: 'Tone',
    about: 'Muffle the sound, thin it out, or sweep it',
    knobs: [
      k('type', 'Kind', 0, 2, 0, '', false, ['Muffle', 'Thin', 'Band']),
      k('f', 'Point', 40, 18000, 1200, 'Hz', true),
      k('q', 'Edge', 0, 18, 1),
      k('dep', 'Sweep', 0, 4, 0, 'oct'),
      k(
        'rate',
        'Every',
        0,
        5,
        3,
        '',
        false,
        SPLITS.map(x => x[0]),
      ),
    ],
    make: c => {
      const a = biq(c, 'lowpass', 1200),
        b = biq(c, 'lowpass', 1200),
        l = lfo(c, 1, a.detune, 0)
      l.g.connect(b.detune)
      line(a, b)
      return {
        in: a,
        out: b,
        set(p, bpm) {
          const t = (['lowpass', 'highpass', 'bandpass'] as const)[Math.round(p.type)]
          if (a.type !== t) a.type = b.type = t
          to(a.frequency, p.f)
          to(b.frequency, p.f)
          to(a.Q, p.q)
          to(b.Q, p.type === 2 ? p.q : 0.5)
          to(l.g.gain, p.dep * 600)
          to(l.o.frequency, bpm / 60 / SPLITS[Math.round(p.rate)][1] / 2)
        },
        end: () => l.o.stop(),
      }
    },
  },
  voice: {
    name: 'Clear voice',
    group: 'Tone',
    about: 'Takes rumble out, brings words forward and evens the level',
    knobs: [k('amt', 'Amount', 0, 100, 60, '%'), k('air', 'Air', 0, 100, 40, '%'), k('low', 'Keep the bass', 0, 100, 40, '%')],
    make: c => {
      const i = gain(c),
        x = halves(c, 150),
        keep = gain(c, 0),
        m = biq(c, 'peaking', 270, 0.9),
        p1 = biq(c, 'peaking', 3300, 0.8),
        s = squash(c),
        e = biq(c, 'highshelf', 9500),
        o = gain(c)
      line(i, x.in)
      line(x.high, m, p1, s.n)
      line(s.back, e, o)
      line(x.low, late(c), keep, o)
      return {
        in: i,
        out: o,
        set(p) {
          const q = p.amt / 100
          to(keep.gain, Math.max(1 - q * 2, p.low / 100, 0))
          to(m.gain, -q * 5)
          to(p1.gain, q * 5)
          s.set(-12 - q * 14, 1.5 + q * 3, 10, 0.006, 0.12, q * 5)
          to(e.gain, (p.air / 100) * 7 * Math.min(1, q * 2))
        },
      }
    },
  },
  comp: {
    name: 'Compressor',
    group: 'Loudness',
    about: 'Evens out quiet and loud',
    knobs: [
      k('th', 'From', -50, 0, -20, 'dB'),
      k('ratio', 'Strength', 1, 20, 4, ':1'),
      k('at', 'Attack', 0.001, 0.2, 0.01, 's', true),
      k('rel', 'Release', 0.02, 1, 0.15, 's', true),
      k('up', 'Make up', 0, 24, 4, 'dB'),
    ],
    make: c => {
      const s = squash(c)
      return {
        in: s.n,
        out: s.back,
        set(p) {
          s.set(p.th, p.ratio, 6, p.at, p.rel, p.up)
        },
      }
    },
  },
  limit: {
    name: 'Loudness',
    group: 'Loudness',
    about: 'As loud as you like without crackling',
    knobs: [k('push', 'Push', 0, 18, 6, 'dB'), k('top', 'Ceiling', -6, 0, -1, 'dB')],
    make: c => {
      const g = gain(c),
        s = squash(c),
        clip = shape(c, x => {
          const a = Math.abs(x)
          return a < 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) * 5))
        }),
        o = gain(c)
      line(g, s.n)
      line(s.back, clip, o)
      return {
        in: g,
        out: o,
        set(p) {
          to(g.gain, db(p.push))
          s.set(-3, 20, 0, 0.001, 0.08)
          to(o.gain, db(p.top))
        },
      }
    },
  },
  pump: {
    name: 'Pump',
    group: 'Loudness',
    about: 'Ducks on every beat, like it makes room for a kick',
    knobs: [
      k('amt', 'Amount', 0, 100, 70, '%'),
      k(
        'every',
        'Every',
        0,
        5,
        3,
        '',
        false,
        SPLITS.map(x => x[0]),
      ),
      k('shape', 'Recovery', 0.1, 1, 0.55),
    ],
    make: c => {
      const g = gain(c),
        base = gain(c)
      let src: AudioBufferSourceNode | null = null,
        key = '',
        last: [number, number, number] | null = null,
        q: Record<string, number> = {}
      const run = (at: number, beat: number, bpm: number) => {
        last = [at, beat, bpm]
        src?.stop()
        const len = SPLITS[Math.round(q.every ?? 3)][1],
          n = Math.max(64, Math.round((48000 * len * 60) / bpm)),
          b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: 48000 }),
          d = b.getChannelData(0),
          a = (q.amt ?? 70) / 100
        for (let i = 0; i < n; i++) {
          const u = i / n,
            x = Math.min(1, u / Math.max(0.05, q.shape ?? 0.55))
          d[i] = -a * (1 - x * x * (3 - 2 * x)) * Math.min(1, (u * n) / 200)
        }
        src = c.createBufferSource()
        src.buffer = b
        src.loop = true
        src.connect(g.gain)
        src.start(Math.max(0, at), ((((beat % len) + len) % len) * 60) / bpm)
      }
      line(g, base)
      return {
        in: g,
        out: base,
        set(p, bpm) {
          const id = `${p.amt}|${p.every}|${p.shape}|${bpm}`
          q = p
          if (id !== key) {
            key = id
            if (last) run(c.currentTime, last[1] + ((c.currentTime - last[0]) * last[2]) / 60, bpm)
          }
        },
        beat: run,
        end: () => src?.stop(),
      }
    },
  },
  reverb: {
    name: 'Reverb',
    group: 'Space',
    about: 'Puts the sound in a room, small or huge',
    knobs: [
      k('mix', 'Amount', 0, 100, 28, '%'),
      k('len', 'Size', 0.3, 7, 2.2, 's', true),
      k('dark', 'Warmth', 0, 1, 0.5),
      k('pre', 'Distance', 0, 120, 15, 'ms'),
      k('low', 'Keep lows dry', 20, 600, 180, 'Hz', true),
    ],
    make: c => {
      const w = wet(c),
        d = c.createDelay(0.3),
        hp = biq(c, 'highpass', 180),
        v = c.createConvolver()
      v.normalize = false
      line(w.i, d, hp, v, w.w)
      let key = ''
      return {
        in: w.i,
        out: w.o,
        set(p) {
          w.set((p.mix / 100) * 0.8)
          to(d.delayTime, p.pre / 1000)
          to(hp.frequency, p.low)
          const id = p.len.toFixed(1) + '|' + p.dark.toFixed(1)
          if (id !== key) {
            key = id
            v.buffer = room(+p.len.toFixed(1), +p.dark.toFixed(1))
          }
        },
      }
    },
  },
  delay: {
    name: 'Echo',
    group: 'Space',
    about: 'Repeats in time with the song',
    knobs: [
      k('mix', 'Amount', 0, 100, 30, '%'),
      k(
        'time',
        'Every',
        0,
        5,
        2,
        '',
        false,
        SPLITS.map(x => x[0]),
      ),
      k('fb', 'Repeats', 0, 90, 40, '%'),
      k('tone', 'Tone', 400, 12000, 4500, 'Hz', true),
      k('wide', 'Side to side', 0, 1, 1, '', false, ['Off', 'On']),
    ],
    make: c => {
      const w = wet(c),
        a = c.createDelay(4),
        b = c.createDelay(4),
        f = biq(c, 'lowpass', 4500),
        hp = biq(c, 'highpass', 140),
        fa = gain(c),
        fb = gain(c),
        pa = c.createStereoPanner(),
        pb = c.createStereoPanner()
      line(w.i, hp, a, f, pa, w.w)
      line(f, fa, b, pb, w.w)
      line(b, fb, a)
      return {
        in: w.i,
        out: w.o,
        set(p, bpm) {
          const t = Math.min(3.9, (SPLITS[Math.round(p.time)][1] * 60) / bpm)
          w.set((p.mix / 100) * 0.8)
          to(a.delayTime, t)
          to(b.delayTime, t)
          to(f.frequency, p.tone)
          to(fa.gain, p.fb / 100)
          to(fb.gain, p.fb / 100)
          const s = p.wide ? 0.75 : 0
          to(pa.pan, -s)
          to(pb.pan, s)
        },
      }
    },
  },
  wide: {
    name: 'Width',
    group: 'Space',
    about: 'Spreads a sound out, or pulls it to the middle',
    knobs: [k('w', 'Width', 0, 200, 140, '%'), k('low', 'Keep bass centered', 20, 400, 140, 'Hz', true)],
    make: c => {
      const i = gain(c),
        sp = c.createChannelSplitter(2),
        m = c.createChannelMerger(2),
        mid = gain(c, 0.5),
        side = gain(c, 0.5),
        neg = gain(c, -1),
        hp = biq(c, 'highpass', 140),
        sg = gain(c),
        sn = gain(c, -1)
      i.channelCount = 2
      i.channelCountMode = 'explicit'
      i.connect(sp)
      sp.connect(mid, 0)
      sp.connect(mid, 1)
      sp.connect(side, 0)
      sp.connect(neg, 1)
      neg.connect(side)
      line(side, hp, sg)
      mid.connect(m, 0, 0)
      mid.connect(m, 0, 1)
      sg.connect(m, 0, 0)
      sg.connect(sn)
      sn.connect(m, 0, 1)
      return {
        in: i,
        out: m,
        set(p) {
          to(sg.gain, p.w / 100)
          to(hp.frequency, p.low)
        },
      }
    },
  },
  spin: {
    name: 'Around your head',
    group: 'Movement',
    about: 'Moves slowly from ear to ear. Made for headphones',
    knobs: [k('rate', 'One turn', 2, 20, 8, 's'), k('amt', 'Amount', 0, 100, 85, '%')],
    make: c => {
      const i = gain(c),
        p = c.createStereoPanner(),
        f = biq(c, 'highshelf', 4000),
        v = gain(c),
        l = lfo(c, 0.125, p.pan, 0.85),
        l2 = lfo(c, 0.25, v.gain, 0.08)
      line(i, p, f, v)
      return {
        in: i,
        out: v,
        set(q) {
          to(l.o.frequency, 1 / q.rate)
          to(l2.o.frequency, 2 / q.rate)
          to(l.g.gain, (q.amt / 100) * 0.92)
          to(f.gain, (-q.amt / 100) * 2)
        },
        end: () => {
          l.o.stop()
          l2.o.stop()
        },
      }
    },
  },
  chorus: {
    name: 'Chorus',
    group: 'Movement',
    about: 'Thickens a sound with drifting copies',
    knobs: [k('mix', 'Amount', 0, 100, 45, '%'), k('rate', 'Speed', 0.05, 6, 0.7, 'Hz', true), k('dep', 'Depth', 0, 100, 40, '%')],
    make: c => {
      const w = wet(c),
        all = [
          [0.013, -0.8, 1],
          [0.019, 0.8, 1.13],
          [0.027, 0, 0.87],
        ].map(([d, pan, r]) => {
          const n = c.createDelay(0.1),
            sp = c.createStereoPanner()
          n.delayTime.value = d
          sp.pan.value = pan
          line(w.i, n, sp, w.w)
          return { l: lfo(c, 0.7 * r, n.delayTime, 0.002), r }
        })
      return {
        in: w.i,
        out: w.o,
        set(p) {
          w.set((p.mix / 100) * 0.75)
          for (const a of all) {
            to(a.l.o.frequency, p.rate * a.r)
            to(a.l.g.gain, (p.dep / 100) * 0.0055)
          }
        },
        end: () => all.forEach(a => a.l.o.stop()),
      }
    },
  },
  phaser: {
    name: 'Phaser',
    group: 'Movement',
    about: 'A slow swirl through the sound',
    knobs: [k('mix', 'Amount', 0, 100, 50, '%'), k('rate', 'Speed', 0.03, 5, 0.3, 'Hz', true), k('fb', 'Resonance', 0, 85, 40, '%')],
    make: c => {
      const w = wet(c),
        a = Array.from({ length: 6 }, (_, i) => biq(c, 'allpass', 350 * 1.7 ** i, 0.6)),
        fb = gain(c),
        dl = c.createDelay(0.01),
        o = lfo(c, 0.3, a[0].detune, 1300)
      a.slice(1).forEach(x => o.g.connect(x.detune))
      line(w.i, ...a, w.w)
      line(a[5], fb, dl, a[0])
      return {
        in: w.i,
        out: w.o,
        set(p) {
          w.set((p.mix / 100) * 0.5)
          to(o.o.frequency, p.rate)
          to(fb.gain, p.fb / 100)
        },
        end: () => o.o.stop(),
      }
    },
  },
  trem: {
    name: 'Chop',
    group: 'Movement',
    about: 'Turns the sound on and off in time',
    knobs: [
      k('amt', 'Amount', 0, 100, 80, '%'),
      k(
        'every',
        'Every',
        0,
        5,
        1,
        '',
        false,
        SPLITS.map(x => x[0]),
      ),
      k('gate', 'Open for', 0.1, 0.9, 0.5),
    ],
    make: c => {
      const g = gain(c)
      let src: AudioBufferSourceNode | null = null,
        key = '',
        last: [number, number, number] | null = null,
        q: Record<string, number> = {}
      const run = (at: number, beat: number, bpm: number) => {
        last = [at, beat, bpm]
        src?.stop()
        const len = SPLITS[Math.round(q.every ?? 1)][1],
          n = Math.max(64, Math.round((48000 * len * 60) / bpm)),
          b = new AudioBuffer({ length: n, numberOfChannels: 1, sampleRate: 48000 }),
          d = b.getChannelData(0),
          a = (q.amt ?? 80) / 100,
          e = 160,
          o = n * (q.gate ?? 0.5)
        for (let i = 0; i < n; i++) d[i] = -a * (1 - Math.min(1, i / e) * Math.min(1, Math.max(0, (o - i) / e)))
        src = c.createBufferSource()
        src.buffer = b
        src.loop = true
        src.connect(g.gain)
        src.start(Math.max(0, at), ((((beat % len) + len) % len) * 60) / bpm)
      }
      return {
        in: g,
        out: g,
        set(p, bpm) {
          const id = `${p.amt}|${p.every}|${p.gate}|${bpm}`
          q = p
          if (id !== key) {
            key = id
            if (last) run(c.currentTime, last[1] + ((c.currentTime - last[0]) * last[2]) / 60, bpm)
          }
        },
        beat: run,
        end: () => src?.stop(),
      }
    },
  },
  drive: {
    name: 'Drive',
    group: 'Dirt',
    about: 'Warmth, up to full distortion',
    knobs: [k('amt', 'Amount', 0, 100, 35, '%'), k('tone', 'Tone', 800, 16000, 7000, 'Hz', true), k('mix', 'Mix', 0, 100, 100, '%')],
    make: c => {
      const w = wet(c),
        g = gain(c),
        s = shape(c, x => Math.tanh(x * 3) / Math.tanh(3)),
        f = biq(c, 'lowpass', 7000),
        o = gain(c)
      line(w.i, g, s, f, o, w.w)
      return {
        in: w.i,
        out: w.o,
        set(p) {
          const a = p.amt / 100
          to(g.gain, db(-9 + a * 36))
          to(o.gain, db(-a * 9))
          to(f.frequency, p.tone)
          w.set(p.mix / 100)
        },
      }
    },
  },
  crush: {
    name: 'Crush',
    group: 'Dirt',
    about: 'Old game console crunch',
    knobs: [k('bits', 'Bits', 2, 12, 6), k('tone', 'Tone', 800, 16000, 6500, 'Hz', true), k('mix', 'Mix', 0, 100, 100, '%')],
    make: c => {
      const w = wet(c),
        s = c.createWaveShaper(),
        f = biq(c, 'lowpass', 6500)
      line(w.i, s, f, w.w)
      let was = 0
      return {
        in: w.i,
        out: w.o,
        set(p) {
          const b = Math.round(p.bits)
          if (b !== was) {
            was = b
            const n = 2 ** (b - 1),
              a = new Float32Array(8193)
            for (let i = 0; i < 8193; i++) a[i] = Math.round((i / 4096 - 1) * n) / n
            s.curve = a
          }
          to(f.frequency, p.tone)
          w.set(p.mix / 100)
        },
      }
    },
  },
  tape: {
    name: 'Worn tape',
    group: 'Dirt',
    about: 'Soft top, gentle wobble, a little grit',
    knobs: [k('amt', 'Wear', 0, 100, 50, '%'), k('wob', 'Wobble', 0, 100, 35, '%')],
    make: c => {
      const hp = biq(c, 'highpass', 40),
        g = gain(c, 1.2),
        s = shape(c, x => Math.tanh(x * 1.4) / 1.4),
        d = c.createDelay(0.1),
        f = biq(c, 'lowpass', 9000),
        bump = biq(c, 'peaking', 95, 1, 2),
        a = lfo(c, 0.6, d.delayTime, 0),
        b = lfo(c, 6.2, d.delayTime, 0)
      d.delayTime.value = 0.02
      line(hp, g, s, d, f, bump)
      return {
        in: hp,
        out: bump,
        set(p) {
          const w = p.amt / 100
          to(f.frequency, 15000 * 0.2 ** w)
          to(hp.frequency, 30 + w * 90)
          to(a.g.gain, (p.wob / 100) * 0.0028)
          to(b.g.gain, (p.wob / 100) * 0.00016)
        },
        end: () => {
          a.o.stop()
          b.o.stop()
        },
      }
    },
  },
}
export const fxVal = (f: Fx, id: string) => f.p[id] ?? FXS[f.type]?.knobs.find(q => q.id === id)?.d ?? 0
export const fxAll = (f: Fx) => Object.fromEntries((FXS[f.type]?.knobs ?? []).map(q => [q.id, f.p[q.id] ?? q.d]))
export const mkFx = (type: string, p: Record<string, number> = {}): Fx => ({ id: uid('f'), type, on: true, p })
/** The order effects work best in, whatever order they're picked in. */
const ORDER = [
  'filter',
  'tape',
  'crush',
  'voice',
  'eq',
  'comp',
  'bass',
  'drive',
  'chorus',
  'phaser',
  'trem',
  'pump',
  'wide',
  'spin',
  'delay',
  'reverb',
  'limit',
]
/** Puts effects in order and lets them work together: a clear voice keeps the bass when the bass is boosted, and the room stays out of the lows. */
export function tidy(l: Fx[]): Fx[] {
  const has = (t: string) => l.some(f => f.type === t && f.on),
    bass = has('bass')
  for (const f of l) {
    if (f.type === 'voice') {
      if (bass) f.p.low = 100
      else delete f.p.low
    }
    if (f.type === 'reverb') {
      if (bass) f.p.low = 260
      else if (f.p.low === 260) delete f.p.low
    }
  }
  return [...l].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))
}
/** Ready-made chains. People save their own next to these. */
export interface Chain {
  name: string
  fx: [string, Record<string, number>][]
}
export const CHAINS: Chain[] = [
  {
    name: 'Bass boosted',
    fx: [
      ['bass', { amt: 75 }],
      ['limit', { push: 3 }],
    ],
  },
  {
    name: 'Big and deep',
    fx: [
      ['bass', { amt: 45, f: 65 }],
      ['reverb', { mix: 30, len: 3.4, dark: 0.6 }],
      ['limit', { push: 2 }],
    ],
  },
  {
    name: 'Radio voice',
    fx: [
      ['voice', { amt: 80 }],
      ['limit', { push: 4 }],
    ],
  },
  {
    name: 'From next door',
    fx: [
      ['filter', { f: 420, q: 1 }],
      ['reverb', { mix: 20, len: 1.2, dark: 0.8 }],
    ],
  },
  {
    name: 'Lo-fi',
    fx: [
      ['tape', { amt: 65, wob: 45 }],
      ['crush', { bits: 9, mix: 25 }],
      ['reverb', { mix: 14, len: 1.4 }],
    ],
  },
  {
    name: 'Stadium',
    fx: [
      ['eq', { b1: 2, b4: 2 }],
      ['delay', { mix: 14, time: 1, fb: 25 }],
      ['reverb', { mix: 42, len: 5 }],
    ],
  },
  {
    name: 'Wide and shiny',
    fx: [
      ['wide', { w: 165 }],
      ['chorus', { mix: 25 }],
      ['eq', { b5: 4 }],
    ],
  },
  {
    name: 'Club pump',
    fx: [
      ['pump', { amt: 80 }],
      ['bass', { amt: 30 }],
    ],
  },
  {
    name: 'Ready to share',
    fx: [
      ['eq', { b2: -1.5, b5: 1.5 }],
      ['comp', { th: -16, ratio: 2, up: 2 }],
      ['limit', { push: 4, top: -1 }],
    ],
  },
]
