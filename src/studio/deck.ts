import { SR } from './drums'
import { hit, Mixer, prepare, schedule, type Mode, type Run } from './engine'
import { songLen, type Clip, type Song } from './song'
import type { Playing } from './synth'

/** Plays the song live. Notes are handed to the sound card a moment ahead, so edits are heard almost at once and nothing stutters. */
const AHEAD = 0.16,
  TICK = 30
class Deck {
  ctx: AudioContext | null = null
  mix: Mixer | null = null
  playing = false
  mode: Mode = 'song'
  private runs: Run[] = []
  private next = 0
  private fresh = true
  private timer: ReturnType<typeof setInterval> | undefined
  private sounds = new Set<{ h: { stop(at: number): void; end: number }; c: Clip }>()
  private notes = new Set<{ stop(at: number): void; end: number }>()
  private keys = new Map<number, Playing>()
  private id = 0
  /** Set by the store. */
  get: () => Song = () => {
    throw new Error('no song')
  }
  onStop: () => void = () => {}
  /** Phones only let sound start from inside a tap. */
  wake(): AudioContext {
    const c = (this.ctx ??= new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }))
    if (c.state !== 'running') void c.resume().catch(() => {})
    try {
      ;(navigator as any).audioSession.type = 'playback'
    } catch {
      /* only on iPhone */
    }
    if (!this.mix) {
      this.mix = new Mixer(c, true)
      this.mix.update(this.get())
    }
    return c
  }
  private bounds(): [number, number] {
    const s = this.get()
    if (this.mode !== 'song') return [0, Infinity]
    return s.loop && s.loop[1] > s.loop[0] ? s.loop : [0, Math.max(4, Math.ceil(songLen(s) / 4 - 1e-6) * 4)]
  }
  async play(from: number, mode: Mode, on?: (at: number) => void): Promise<void> {
    this.stop(true)
    const c = this.wake(),
      id = ++this.id
    this.mode = mode
    if (mode === 'song') await prepare(this.get(), on)
    if (id !== this.id) return
    if (c.state !== 'running') await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 500))])
    if (id !== this.id) return
    const [a, b] = this.bounds(),
      beat = mode === 'song' ? (from >= b || (this.get().loop && from < a) ? a : from) : 0,
      at = c.currentTime + 0.06
    this.mix!.update(this.get())
    this.mix!.start(at, beat, this.get().bpm)
    this.runs = [{ at, beat }]
    this.next = beat
    this.fresh = true
    this.playing = true
    this.pump()
    this.timer = setInterval(() => this.pump(), TICK)
  }
  private pump() {
    if (!this.playing || !this.ctx) return
    const s = this.get(),
      now = this.ctx.currentTime,
      [a, b] = this.bounds(),
      loops = this.mode !== 'song' || !!s.loop
    for (let guard = 0; guard < 8; guard++) {
      const r = this.runs.at(-1)!,
        want = r.beat + ((now + AHEAD - r.at) * s.bpm) / 60,
        end = Math.min(want, b)
      if (end <= this.next) break
      schedule(
        this.mix!,
        s,
        this.mode,
        r,
        this.next,
        end,
        this.fresh,
        b,
        (h, c) => {
          const q = { h, c }
          this.sounds.add(q)
        },
        h => {
          this.notes.add(h)
        },
      )
      this.fresh = false
      this.next = end
      if (end >= b - 1e-9) {
        if (!loops) {
          if (now >= r.at + ((b - r.beat) * 60) / s.bpm) {
            this.stop()
            this.onStop()
          }
          break
        }
        this.runs.push({ at: r.at + ((b - r.beat) * 60) / s.bpm, beat: a })
        this.next = a
        this.fresh = true
      } else break
    }
    for (const q of this.sounds) if (q.h.end < now) this.sounds.delete(q)
    for (const n of this.notes) if (n.end < now) this.notes.delete(n)
  }
  /** Where the song is now, in beats. */
  time(): number {
    if (!this.playing || !this.ctx) return this.next
    const now = this.ctx.currentTime - (this.ctx.outputLatency || 0)
    while (this.runs.length > 1 && this.runs[1].at <= now) this.runs.shift()
    const r = this.runs[0]
    return Math.max(r.beat, r.beat + ((now - r.at) * this.get().bpm) / 60)
  }
  stop(quiet = false) {
    this.id++
    clearInterval(this.timer)
    const at = this.playing ? this.time() : this.next
    this.playing = false
    const t = this.ctx?.currentTime ?? 0
    for (const q of this.sounds) q.h.stop(t)
    for (const n of this.notes) n.stop(t)
    this.sounds.clear()
    this.notes.clear()
    this.next = at
    if (!quiet) this.runs = []
  }
  /** The song changed while it plays. Knobs move by themselves; a new tempo or moved sounds start again from this moment. */
  async changed(was: Song, now: Song) {
    if (!this.mix) return
    this.mix.update(now)
    if (!this.playing) return
    const tempo = was.bpm !== now.bpm || was.loop !== now.loop,
      clips = this.mode === 'song' && (was.clips !== now.clips || was.tracks !== now.tracks)
    if (!tempo && !clips) return
    if (clips) {
      const id = this.id
      await prepare(now)
      if (id !== this.id || !this.playing) return
    }
    if (!tempo && !this.moved(was, now)) return
    const c = this.ctx!,
      t = c.currentTime,
      r0 = this.runs[0],
      beat = Math.max(r0.beat, r0.beat + ((t - r0.at) * was.bpm) / 60)
    for (const q of this.sounds) q.h.stop(t)
    for (const n of this.notes) n.stop(t)
    this.sounds.clear()
    this.notes.clear()
    this.runs = [{ at: t + 0.01, beat }]
    this.next = beat
    this.fresh = true
    if (tempo) this.mix.start(t, beat, now.bpm)
    this.pump()
  }
  private moved(a: Song, b: Song) {
    const f = (s: Song) => JSON.stringify([s.clips.map(c => ({ ...c, name: 0 })), s.tracks])
    return f(a) !== f(b)
  }
  /** A key held down on the keyboard or a pad being tried. */
  press(chan: string, k: number, vel = 0.85) {
    const c = this.wake(),
      s = this.get(),
      ch = s.chans.find(x => x.id === chan)
    if (!ch) return
    this.mix!.update(s)
    this.keys.get(k)?.stop(c.currentTime)
    const h = hit(this.mix!, s, ch, ch.kind === 'drum' && ch.inst !== '808' && ch.inst !== 'cowbell' ? null : k, vel, c.currentTime + 0.003)
    if (h) this.keys.set(k, h)
  }
  release(k: number) {
    const h = this.keys.get(k)
    if (h && this.ctx) {
      this.keys.delete(k)
      if (h.end === Infinity || true) h.stop(this.ctx.currentTime)
    }
  }
  tap(chan: string) {
    const c = this.wake(),
      s = this.get(),
      ch = s.chans.find(x => x.id === chan)
    if (!ch) return
    this.mix!.update(s)
    hit(
      this.mix!,
      s,
      ch,
      ch.kind === 'synth' ? 60 : null,
      0.85,
      c.currentTime + 0.003,
      ch.kind === 'synth' ? c.currentTime + 0.3 : undefined,
    )
  }
  level(id: string): [number, number] {
    const a = this.mix?.strips.get(id)?.tap
    if (!a) return [0, 0]
    const d = new Float32Array(a.fftSize)
    a.getFloatTimeDomainData(d)
    let p = 0,
      r = 0
    for (const v of d) {
      p = Math.max(p, Math.abs(v))
      r += v * v
    }
    return [p, Math.sqrt(r / d.length)]
  }
  spectrum(id: string, to: Uint8Array<ArrayBuffer>) {
    const a = this.mix?.strips.get(id)?.tap
    if (a) a.getByteFrequencyData(to)
    else to.fill(0)
  }
  close() {
    this.stop()
    this.mix?.close()
    this.mix = null
    void this.ctx?.close()
    this.ctx = null
  }
}
export const deck = new Deck()
