import { drumBuffer, DRUM_ROOT, SR } from './drums'
import { bufferOf, job, reopen } from './extract'
import { fxAll, FXS, settle, type Unit } from './fx'
import { turn } from './slow'
import { MASTER, secs, songLen, type Chan, type Clip, type Insert, type Song } from './song'
import { voice, type Playing } from './synth'

/** Sounds in memory, and the ones made longer or turned around for a clip. */
export const pcm = new Map<string, AudioBuffer>()
export const blobs = new Map<string, Blob>()
const made = new Map<string, AudioBuffer>(),
  making = new Map<string, Promise<void>>()
const need = (c: Clip) => {
  const t = turn(c.speed, c.tone, c.semi),
    k = Math.abs(t.stretch - 1) < 0.004 ? 1 : +t.stretch.toFixed(4)
  return { t, k, id: `${c.ref}|${k}|${c.rev ? 'r' : ''}` }
}
function flip(b: AudioBuffer) {
  const o = new AudioBuffer({ length: b.length, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate })
  for (let c = 0; c < b.numberOfChannels; c++) o.getChannelData(c).set(b.getChannelData(c).slice().reverse())
  return o
}
const readySound = (c: Clip) => {
  const q = need(c)
  return q.k === 1 && !c.rev ? pcm.get(c.ref) : made.get(q.id)
}
/** Get everything a song needs ready to play. Says which clip it's working on. */
export async function prepare(s: Song, on?: (at: number) => void): Promise<void> {
  for (const x of s.chans) if (x.kind === 'sound' && x.sound) await load(x.sound)
  const list = s.clips.filter(c => c.kind === 'sound' && !c.mute)
  let i = 0
  for (const c of list) {
    const b = await load(c.ref),
      q = need(c)
    if (b && !(q.k === 1 && !c.rev) && !made.has(q.id)) {
      let p = making.get(q.id)
      if (!p) {
        p = (async () => {
          let o = b
          if (q.k !== 1) {
            const L = b.getChannelData(0).slice(),
              R = b.getChannelData(b.numberOfChannels - 1).slice(),
              r = await job<{ L: Float32Array; R: Float32Array }>({ job: 'stretch', L, R, k: q.k }, at => on?.((i + at) / list.length), [
                L.buffer,
                R.buffer,
              ])
            o = bufferOf(r.L, r.R)
          }
          made.set(q.id, c.rev ? flip(o) : o)
          const used = new Set(list.map(c => need(c).id))
          for (const k of made.keys()) if (made.size > 10 && !used.has(k)) made.delete(k)
        })().finally(() => making.delete(q.id))
        making.set(q.id, p)
      }
      await p
    }
    i++
  }
}
async function load(id: string) {
  let b = pcm.get(id)
  if (!b) {
    const f = blobs.get(id)
    if (!f) return
    b = await reopen(f)
    pcm.set(id, b)
  }
  return b
}

const db = (v: number) => (v <= -60 ? 0 : 10 ** (v / 20))
interface Strip {
  in: GainNode
  units: { id: string; type: string; u: Unit }[]
  end: GainNode
  pan: StereoPannerNode
  tap: AnalyserNode | null
  key: string
}
/** Leaves everything up to nine tenths alone and rounds off what goes over, instead of letting it crackle. */
const SAFE = Float32Array.from({ length: 8193 }, (_, i) => {
  const x = (i / 4096 - 1) * 4,
    a = Math.abs(x)
  return a <= 0.9 ? x : Math.sign(x) * (0.9 + 0.095 * Math.tanh(((a - 0.9) / 0.095) * 0.5))
})
/** The mixer as sound nodes. One is made for playing and a fresh one for every export. */
export class Mixer {
  strips = new Map<string, Strip>()
  chans = new Map<string, { g: GainNode; pan: StereoPannerNode; out: string }>()
  out: GainNode
  private at: [number, number] | null = null
  constructor(
    public ctx: BaseAudioContext,
    private live: boolean,
  ) {
    this.out = ctx.createGain()
    const g = ctx.createGain(),
      s = ctx.createWaveShaper()
    g.gain.value = 0.25
    s.curve = SAFE
    s.oversample = '2x'
    this.out.connect(g)
    g.connect(s)
    s.connect(ctx.destination)
  }
  private strip(i: Insert, bpm: number): Strip {
    const key = i.fx.map(f => f.id + f.type + (f.on ? 1 : 0)).join(),
      was = this.strips.get(i.id)
    let s = was
    if (!s) {
      const c = this.ctx
      s = {
        in: c.createGain(),
        units: [],
        end: c.createGain(),
        pan: c.createStereoPanner(),
        tap: this.live ? c.createAnalyser() : null,
        key: '-',
      }
      s.in.channelCount = 2
      s.in.channelCountMode = 'explicit'
      s.end.connect(s.pan)
      if (s.tap) {
        s.tap.fftSize = 1024
        s.pan.connect(s.tap)
      }
      this.strips.set(i.id, s)
    }
    if (s.key !== key) {
      // the chain changed: connect it again, keeping the effects that are still there so their echoes ring on
      s.in.disconnect()
      for (const u of s.units) u.u.out.disconnect()
      const old = new Map(s.units.map(u => [u.id + u.type, u])),
        next: Strip['units'] = []
      let last: AudioNode = s.in
      for (const f of i.fx) {
        if (!f.on || !FXS[f.type]) continue
        const o = old.get(f.id + f.type)
        old.delete(f.id + f.type)
        const u = o ?? { id: f.id, type: f.type, u: FXS[f.type].make(this.ctx) }
        if (!o) {
          settle(() => u.u.set(fxAll(f), bpm))
          if (this.at) u.u.beat?.(this.at[0], this.at[1], bpm)
        }
        last.connect(u.u.in)
        last = u.u.out
        next.push(u)
      }
      for (const o of old.values()) {
        try {
          o.u.end?.()
        } catch {
          /* never started */
        }
      }
      last.connect(s.end)
      s.units = next
      s.key = key
    } else if (!was) {
      s.in.connect(s.end)
      s.key = key
    }
    return s
  }
  update(s: Song) {
    const f = () => {
      const solo = s.ins.some(i => i.solo && i.id !== MASTER),
        cs = s.chans.some(c => c.solo),
        now = this.ctx.currentTime,
        put = (a: AudioParam, v: number) => {
          if (Math.abs(a.value - v) > 1e-5) {
            if (this.live && this.at) a.setTargetAtTime(v, now, 0.01)
            else a.value = v
          }
        }
      for (const i of s.ins) {
        const q = this.strip(i, s.bpm)
        for (const x of i.fx) q.units.find(u => u.id === x.id)?.u.set(fxAll(x), s.bpm)
        put(q.end.gain, i.mute || (solo && !i.solo && i.id !== MASTER) ? 0 : db(i.vol))
        put(q.pan.pan, i.pan)
      }
      const m = this.strips.get(MASTER)!
      for (const i of s.ins) {
        const q = this.strips.get(i.id)!
        if (!(q as any).wired) {
          ;(q as any).wired = true
          q.pan.connect(i.id === MASTER ? this.out : m.in)
        }
      }
      for (const [id, q] of this.strips)
        if (!s.ins.some(i => i.id === id)) {
          q.pan.disconnect()
          q.in.disconnect()
          for (const u of q.units)
            try {
              u.u.end?.()
            } catch {
              /* never started */
            }
          this.strips.delete(id)
        }
      for (const c of s.chans) {
        let q = this.chans.get(c.id)
        if (!q) {
          q = { g: this.ctx.createGain(), pan: this.ctx.createStereoPanner(), out: '' }
          q.g.connect(q.pan)
          this.chans.set(c.id, q)
        }
        const to = this.strips.has(c.out) ? c.out : MASTER
        if (q.out !== to) {
          q.pan.disconnect()
          q.pan.connect(this.strips.get(to)!.in)
          q.out = to
        }
        put(q.g.gain, c.mute || (cs && !c.solo) ? 0 : c.vol * c.vol)
        put(q.pan.pan, c.pan)
      }
    }
    if (this.live && this.at) f()
    else settle(f)
  }
  /** Line up everything that moves with the beat. */
  start(at: number, beat: number, bpm: number) {
    this.at = [at, beat]
    for (const s of this.strips.values()) for (const u of s.units) u.u.beat?.(at, beat, bpm)
  }
  close() {
    for (const s of this.strips.values())
      for (const u of s.units)
        try {
          u.u.end?.()
        } catch {
          /* never started */
        }
    this.out.disconnect()
  }
}
/** One hit or note on a channel. */
export function hit(m: Mixer, s: Song, c: Chan, k: number | null, vel: number, at: number, off?: number, prev?: number): Playing | null {
  const to = m.chans.get(c.id)?.g
  if (!to) return null
  if (c.kind === 'synth') return voice(m.ctx, to, c.inst, c.p, (k ?? 60) + c.tune, vel, at, off, prev)
  const b = c.kind === 'drum' ? drumBuffer(c.inst) : c.sound ? pcm.get(c.sound) : undefined
  if (!b) return null
  const n = m.ctx.createBufferSource(),
    g = m.ctx.createGain(),
    root = c.kind === 'drum' ? DRUM_ROOT : (c.p.root ?? 60),
    from = c.kind === 'sound' ? (c.p.in ?? 0) * b.duration : 0,
    till = c.kind === 'sound' ? (c.p.out ?? 1) * b.duration : b.duration,
    rate = 2 ** (((k === null ? 0 : k - root) + c.tune) / 12)
  void s
  n.buffer = b
  n.playbackRate.value = rate
  g.gain.value = vel
  n.connect(g)
  g.connect(to)
  n.start(at, from, Math.max(0.01, till - from))
  const len = (till - from) / rate,
    p: Playing = {
      end: at + len,
      stop(t) {
        const x = Math.max(t, at + 0.003)
        if (x >= p.end) return
        g.gain.setTargetAtTime(0, x, 0.015)
        n.stop(x + 0.12)
        p.end = x + 0.12
      },
    }
  // a drum rings out; a sound played on the keys stops when the key does
  if (off !== undefined && k !== null && !(c.kind === 'drum' && c.inst !== '808')) p.stop(off)
  n.onended = () => g.disconnect()
  return p
}
/** Song time and the clock of the sound card, for one unbroken stretch. */
export interface Run {
  at: number
  beat: number
}
export type Mode = { pat: string } | 'song'
interface Held {
  stop(at: number): void
  end: number
}
/** Start everything that begins from `a` up to `b`, in beats. `first` also starts what's already underway at `a`; nothing goes past `lim`. */
export function schedule(
  m: Mixer,
  s: Song,
  mode: Mode,
  r: Run,
  a: number,
  b: number,
  first: boolean,
  lim: number,
  sound: (h: Held, c: Clip) => void,
  note?: (h: Held) => void,
) {
  const T = (x: number) => r.at + ((x - r.beat) * 60) / s.bpm,
    spb = 60 / s.bpm,
    swing = (step: number) => (step % 2 === 1 ? s.swing * 0.5 : 0)
  const pattern = (id: string, at: number, off: number, len: number, loop: boolean) => {
    const p = s.pats.find(x => x.id === id)
    if (!p) return
    const L = p.len / 4,
      stop = Math.min(at + len, lim)
    for (let n = Math.floor((Math.max(a, at) - at + off) / L); n < (loop ? Infinity : 1e9); n++) {
      const z = at - off + n * L
      if (z >= b || z >= stop) break
      for (const c of s.chans) {
        const row = p.steps[c.id],
          ns = p.notes[c.id]
        let last: number | undefined
        if (row)
          for (let i = 0; i < Math.min(row.length, p.len); i++)
            if (row[i]) {
              const e = z + (i + swing(i)) / 4
              if (e >= a - 1e-9 && e < b - 1e-9 && e >= at - 1e-9 && e < stop - 1e-9) {
                const h = hit(
                  m,
                  s,
                  c,
                  c.kind === 'synth' ? 60 : null,
                  row[i],
                  T(e),
                  c.kind === 'synth' ? T(e) + (spb / 4) * 0.9 : undefined,
                )
                if (h) note?.(h)
              }
            }
        if (ns)
          for (const q of [...ns].sort((x, y) => x.t - y.t)) {
            if (q.t >= p.len) continue
            const e = z + (q.t + (q.t % 1 === 0 ? swing(q.t) : 0)) / 4,
              end = Math.min(e + q.d / 4, stop)
            if (e >= a - 1e-9 && e < b - 1e-9 && e >= at - 1e-9 && e < stop - 1e-9) {
              const h = hit(m, s, c, q.k, q.v, T(e), T(end) - 0.003, last)
              if (h) note?.(h)
            }
            last = q.k
          }
      }
    }
  }
  if (mode !== 'song') {
    pattern(mode.pat, 0, 0, Infinity, true)
    return
  }
  const solo = s.tracks.some(t => t.solo),
    on = new Set(s.tracks.filter(t => (solo ? t.solo : !t.mute)).map(t => t.id))
  for (const c of s.clips) {
    if (c.mute || !on.has(c.track) || c.at >= b - 1e-9 || c.at + c.len <= a + 1e-9) continue
    if (c.kind === 'pat') {
      pattern(c.ref, c.at, c.off, c.len, true)
      continue
    }
    const late = c.at < a - 1e-9
    if (late && !first) continue
    const buf = readySound(c),
      to = m.strips.get(c.ins) ?? m.strips.get(MASTER)
    if (!buf || !to) continue
    const { t, k } = need(c),
      x = m.ctx,
      from = Math.max(a, c.at),
      at = T(from),
      stop = Math.min(T(Math.min(c.at + c.len, lim)), at + 7200),
      q = c.off + (from - c.at) * spb,
      src = c.rev ? pcm.get(c.ref)!.duration - c.out + q * c.speed : c.in + q * c.speed,
      n = x.createBufferSource(),
      g = x.createGain(),
      mud = x.createBiquadFilter(),
      air = x.createBiquadFilter(),
      low = x.createBiquadFilter()
    n.buffer = buf
    n.playbackRate.value =
      k === 1 && c.tone !== 'tape' && !c.semi && Math.abs(c.speed - 1) < 0.004 ? 1 : t.rate * (k === 1 ? 1 : k / t.stretch)
    mud.type = 'peaking'
    mud.frequency.value = 260
    mud.Q.value = 0.8
    mud.gain.value = t.mud
    air.type = 'highshelf'
    air.frequency.value = 5200
    air.gain.value = t.air
    low.type = 'lowshelf'
    low.frequency.value = 110
    low.gain.value = t.low
    let last: AudioNode = n
    for (const f of [mud, air, low])
      if (Math.abs(f.gain.value) > 0.05) {
        last.connect(f)
        last = f
      }
    last.connect(g)
    g.connect(to.in)
    // the edges are always softened a touch, so a cut never clicks
    const G = db(c.gain),
      full = c.len * spb,
      fi = Math.max(0.003, c.fadeIn ?? 0),
      fo = Math.max(0.005, c.fadeOut ?? 0),
      z = T(c.at),
      e = z + full,
      val = (w: number) => G * Math.min(1, Math.max(0, (w - z) / fi)) * Math.min(1, Math.max(0, (e - w) / fo))
    g.gain.setValueAtTime(late ? 0 : val(at), Math.max(0, at))
    if (late) g.gain.linearRampToValueAtTime(val(at + 0.004), at + 0.004)
    if (z + fi > at) g.gain.linearRampToValueAtTime(val(z + fi), z + fi)
    if (e - fo > at) g.gain.setValueAtTime(G * Math.min(1, (e - fo - z) / fi), Math.max(at, e - fo))
    g.gain.linearRampToValueAtTime(0, Math.max(at + 0.001, e))
    if (src * k >= buf.duration) continue
    n.start(Math.max(0, at), Math.max(0, src * k))
    n.stop(stop + 0.01)
    n.onended = () => g.disconnect()
    sound(
      {
        end: stop,
        stop: w => {
          g.gain.cancelScheduledValues(w)
          g.gain.setTargetAtTime(0, w, 0.006)
          n.stop(w + 0.05)
        },
      },
      c,
    )
  }
}
/** The whole song (or a part of it) as finished sound. */
export async function render(
  s: Song,
  o: { from?: number; to?: number; tail?: number; only?: string; on?(at: number): void; stopped?(): boolean } = {},
): Promise<AudioBuffer> {
  const from = o.from ?? 0,
    to = o.to ?? songLen(s),
    tail = o.tail ?? 0
  if (to <= from) throw new Error('There’s nothing on the timeline yet.')
  await prepare(s, at => o.on?.(at * 0.3))
  const len = Math.ceil((secs(s, to - from) + tail) * SR),
    c = new OfflineAudioContext(2, len, SR),
    m = new Mixer(c, false)
  m.update(s)
  m.start(0, from, s.bpm)
  const step = 2,
    go = (a: number, b: number) => schedule(m, s, 'song', { at: 0, beat: from }, a, b, a === from, to, () => {}),
    bps = s.bpm / 60
  if (typeof (c as any).suspend === 'function') {
    go(from, Math.min(to, from + step * 2 * bps))
    for (let t = step; t < len / SR; t += step)
      void c.suspend(t).then(() => {
        if (!o.stopped?.()) {
          const a = from + (t + step) * bps
          if (a < to) go(a, Math.min(to, a + step * bps))
          o.on?.(0.3 + (0.7 * t) / (len / SR))
        }
        void c.resume()
      })
  } else go(from, to)
  const b = await c.startRendering()
  if (o.stopped?.()) throw new Error('cancelled')
  return b
}
