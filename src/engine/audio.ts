import type { Asset, Comp, Layer, Project } from '../core/types'
import { num, sourceTime } from '../core/anim'
import { available, block, RATE } from './media'
import { GRAIN, VOICES } from './voicefx'

interface Voice {
  a: Asset
  src: (t: number) => number
  gain: (t: number) => number
  /** a voice effect */ fx?: string
}
/** Flatten nested comps into a list of audible sources, each a function of root time. */
export function voices(p: Project, c: Comp, map: (t: number) => number = t => t, g: (t: number) => number = () => 1, depth = 0): Voice[] {
  if (depth > 8) return []
  const solo = c.layers.some(l => l.solo),
    o: Voice[] = []
  for (const l of c.layers) {
    if (!l.audio || (solo && !l.solo)) continue
    const gain = (t: number) => {
      const k = map(t)
      return k >= l.in && k < l.out ? (g(t) * fade(l, k) * Math.max(0, num(l.p.volume, k - l.start, 100))) / 100 : 0
    }
    if (l.asset) {
      const a = p.assets[l.asset]
      if (a?.hasAudio && available(a)) o.push({ a, gain, src: t => sourceTime(l, map(t), a.dur), fx: l.voice || undefined })
    } else if (l.comp) {
      const k = p.comps[l.comp]
      if (k) o.push(...voices(p, k, t => sourceTime(l, map(t), k.dur), gain, depth + 1))
    }
  }
  return o
}
function fade(l: Layer, t: number) {
  const i = num(l.p.fadeIn, 0),
    o = num(l.p.fadeOut, 0)
  return (i > 0 ? Math.min(1, (t - l.in) / i) : 1) * (o > 0 ? Math.min(1, (l.out - t) / o) : 1)
}
const SEG = 240
/** Mix n samples starting at comp time t0. */
export async function mix(vs: Voice[], t0: number, n: number): Promise<[Float32Array, Float32Array]> {
  const L = new Float32Array(n),
    R = new Float32Array(n),
    plain = vs.filter(v => !v.fx || !VOICES[v.fx])
  await add(plain, t0, n, L, R)
  // a voice effect needs to hear a moment from before, so its filters and echoes don't click between two pieces of sound
  for (const v of vs) {
    const fx = v.fx ? VOICES[v.fx] : undefined
    if (!fx) continue
    const pre = Math.round(fx.pre * RATE),
      l = new Float32Array(n + pre),
      r = new Float32Array(n + pre)
    if (!(await add([v], t0 - pre / RATE, n + pre, l, r, fx.pitch))) continue
    for (const [b, o] of [
      [l, L],
      [r, R],
    ] as const) {
      fx.run(b, RATE, t0 - pre / RATE)
      for (let i = 0; i < n; i++) o[i] += b[i + pre]
    }
  }
  for (const b of [L, R])
    for (let i = 0; i < n; i++) {
      const x = b[i],
        a = Math.abs(x)
      if (a > 0.9) b[i] = Math.sign(x) * (0.9 + 0.1 * Math.tanh((a - 0.9) * 10))
    }
  return [L, R]
}
/** Add these sounds to L and R. Says whether there was anything to hear. */
async function add(vs: Voice[], t0: number, n: number, L: Float32Array, R: Float32Array, pitch = 1): Promise<boolean> {
  let heard = false
  for (const v of vs) {
    const segs = Math.ceil(n / SEG),
      pos = new Float64Array(segs + 1),
      gn = new Float32Array(segs + 1)
    let any = false
    for (let i = 0; i <= segs; i++) {
      const t = t0 + (i * SEG) / RATE
      gn[i] = v.gain(i === segs ? t - 1e-6 : t)
      any ||= gn[i] > 0
      pos[i] = v.src(t)
    }
    if (!any) continue
    heard = true
    const want = new Set<number>(),
      near = pitch === 1 ? 0 : GRAIN
    for (let i = 0; i < segs; i++)
      if (gn[i] > 0 || gn[i + 1] > 0)
        for (const x of near ? [pos[i], pos[i + 1], pos[i] - near, pos[i + 1] + near] : [pos[i], pos[i + 1]])
          if (x >= -0.1 && x <= v.a.dur + 0.1) want.add(Math.max(0, Math.floor(x)))
    const list = [...want].sort((a, b) => a - b),
      full = new Set<number>()
    for (let i = 0; i < list.length; i++) {
      full.add(list[i])
      if (list[i + 1] - list[i] <= 4) for (let k = list[i]; k < list[i + 1]; k++) full.add(k)
    }
    const bl = new Map<number, [Float32Array, Float32Array]>()
    for (const k of full) {
      full.size
      if (k <= v.a.dur) bl.set(k, await block(v.a, k))
    }
    for (let i = 0; i < segs; i++) {
      if (gn[i] <= 0 && gn[i + 1] <= 0) continue
      const d = (pos[i + 1] - pos[i]) / SEG
      if (Math.abs(d) < 1e-9) continue // freeze frame is silent
      for (let k = 0, j = i * SEG; k < SEG && j < n; k++, j++) {
        const s0 = pos[i] + d * k,
          g = gn[i] + ((gn[i + 1] - gn[i]) * k) / SEG
        // a higher or lower voice at the same speed: two short pieces of sound slide past each other, one fading in as the other fades out
        for (let tap = 0; tap < (near ? 2 : 1); tap++) {
          let s = s0,
            w = g
          if (near) {
            const u = ((t0 + j / RATE) * (pitch - 1)) / GRAIN + tap / 2,
              ph = u - Math.floor(u)
            s = s0 + (ph - 0.5) * GRAIN
            w = g * (0.5 - 0.5 * Math.cos(2 * Math.PI * ph))
          }
          if (s < 0 || s >= v.a.dur) continue
          const b = bl.get(Math.floor(s))
          if (!b) continue
          const x = (s - Math.floor(s)) * RATE,
            q = Math.floor(x),
            f = x - q,
            q2 = Math.min(RATE - 1, q + 1)
          L[j] += (b[0][q] + (b[0][q2] - b[0][q]) * f) * w
          R[j] += (b[1][q] + (b[1][q2] - b[1][q]) * f) * w
        }
      }
    }
  }
  return heard
}

/** Live playback. Its clock is the sound card, so picture follows sound. */
export class Player {
  ctx: AudioContext | null = null
  private nodes = new Set<AudioBufferSourceNode>()
  private t0 = 0
  private at = 0
  private next = 0
  private run = 0
  playing = false
  level: [number, number] = [0, 0]
  private an: AnalyserNode[] = []
  private mute = false
  private wall = 0
  private out: GainNode | null = null
  volume = 1
  /** Phones only let sound start from inside a tap. */
  unlock() {
    const ctx = (this.ctx ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }))
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    try {
      ;(navigator as any).audioSession.type = 'playback'
    } catch {
      /* only on iPhone */
    }
  }
  async start(get: () => { p: Project; c: Comp }, t: number) {
    this.stop()
    const ctx = (this.ctx ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }))
    if (!this.out) {
      this.out = ctx.createGain()
      const sp = ctx.createChannelSplitter(2)
      this.out.connect(ctx.destination)
      this.out.connect(sp)
      this.an = [0, 1].map(i => {
        const a = ctx.createAnalyser()
        a.fftSize = 1024
        sp.connect(a, i)
        return a
      })
    }
    this.out.gain.value = this.volume
    if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 400))])
    // when the device refuses sound (a call, or no tap yet) the picture still plays, on an ordinary clock
    this.mute = (ctx.state as string) !== 'running'
    if (this.mute) console.warn('Sound could not start')
    const id = ++this.run
    this.playing = true
    this.t0 = t
    this.next = t
    const first = await this.chunk(get, t)
    if (id !== this.run) return
    this.at = ctx.currentTime + 0.05
    this.wall = performance.now()
    this.push(first, t)
    this.next = t + CH
    const loop = async () => {
      while (id === this.run) {
        if (this.next - this.time() > 0.8) {
          await new Promise(r => setTimeout(r, 60))
          continue
        }
        const s = this.next,
          b = await this.chunk(get, s)
        if (id !== this.run) return
        this.push(b, s)
        this.next = s + CH
      }
    }
    loop().catch(e => console.warn('audio', e))
  }
  private async chunk(get: () => { p: Project; c: Comp }, t: number) {
    const { p, c } = get()
    try {
      return await mix(voices(p, c), t, Math.round(CH * RATE))
    } catch (e) {
      console.warn(e)
      return [new Float32Array(CH * RATE), new Float32Array(CH * RATE)] as [Float32Array, Float32Array]
    }
  }
  private push([l, r]: [Float32Array, Float32Array], t: number) {
    const ctx = this.ctx!,
      b = ctx.createBuffer(2, l.length, RATE)
    b.copyToChannel(l as Float32Array<ArrayBuffer>, 0)
    b.copyToChannel(r as Float32Array<ArrayBuffer>, 1)
    const n = ctx.createBufferSource()
    n.buffer = b
    n.connect(this.out!)
    const when = this.at + (t - this.t0),
      late = ctx.currentTime - when
    if (late < CH) n.start(Math.max(when, ctx.currentTime), Math.max(0, late))
    this.nodes.add(n)
    n.onended = () => this.nodes.delete(n)
  }
  /** Current comp time. */
  time() {
    if (this.mute && this.playing && this.at) return this.t0 + (performance.now() - this.wall) / 1000
    return this.ctx && this.at ? Math.max(this.t0, this.t0 + this.ctx.currentTime - this.at) : this.t0
  }
  meter(): [number, number] {
    if (!this.playing) return [0, 0]
    return this.an.map(a => {
      const b = new Float32Array(1024)
      a.getFloatTimeDomainData(b)
      let m = 0
      for (const x of b) m = Math.max(m, Math.abs(x))
      return m
    }) as [number, number]
  }
  stop() {
    this.run++
    this.playing = false
    this.at = 0
    for (const n of this.nodes)
      try {
        n.stop()
      } catch {
        /* already ended */
      }
    this.nodes.clear()
  }
}
const CH = 0.25

// ---- waveform and beat detection ---------------------------------------
export async function peaks(a: Asset, perSec = 50, max = 900): Promise<Float32Array> {
  const n = Math.min(max, Math.ceil(a.dur)),
    o = new Float32Array(Math.ceil(Math.min(max, a.dur) * perSec)),
    w = RATE / perSec
  for (let s = 0; s < n; s++) {
    const [l, r] = await block(a, s)
    for (let i = 0; i < perSec; i++) {
      let m = 0
      for (let k = 0; k < w; k += 4) m = Math.max(m, Math.abs(l[i * w + k]), Math.abs(r[i * w + k]))
      if (s * perSec + i < o.length) o[s * perSec + i] = m
    }
  }
  return o
}
export async function monoOf(a: Asset, from: number, to: number): Promise<Float32Array> {
  const o = new Float32Array(Math.max(0, Math.floor((to - from) * RATE)))
  for (let s = Math.floor(from); s < to; s++) {
    const [l, r] = await block(a, s)
    const at = Math.round((s - from) * RATE)
    for (let i = Math.max(0, -at); i < RATE && at + i < o.length; i++) o[at + i] = (l[i] + r[i]) / 2
  }
  return o
}
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len,
      h = len >> 1
    for (let k = 0; k < h; k++) {
      const c = Math.cos(a * k),
        s = Math.sin(a * k)
      for (let i = k; i < n; i += len) {
        const q = i + h,
          x = re[q] * c - im[q] * s,
          y = re[q] * s + im[q] * c
        re[q] = re[i] - x
        im[q] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  }
}
export interface Beats {
  bpm: number
  beats: number[]
  hits: number[]
}
/** Tempo and beats (Ellis-style dynamic programming) plus the strongest hits. Times are seconds into the buffer. */
export function detectBeats(x: Float32Array, rate = RATE): Beats {
  const N = 1024,
    H = 512,
    fps = rate / H,
    F = Math.floor((x.length - N) / H)
  if (F < 50) return { bpm: 0, beats: [], hits: [] }
  const env = new Float32Array(F),
    low = new Float32Array(F),
    win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)),
    prev = new Float32Array(40),
    was = new Float32Array(40),
    re = new Float32Array(N),
    im = new Float32Array(N)
  const edge = Array.from(
    { length: 41 },
    (_, i) => Math.round(1 + ((Math.pow(2, (i / 40) * 8.6) - 1) / (Math.pow(2, 8.6) - 1)) * (N / 2 - 41)) + i,
  )
  for (let f = 0; f < F; f++) {
    for (let i = 0; i < N; i++) {
      re[i] = x[f * H + i] * win[i]
      im[i] = 0
    }
    fft(re, im)
    let s = 0,
      lo = 0
    for (let b = 0; b < 40; b++) {
      let e = 0
      for (let k = edge[b]; k < edge[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k]
      const d = Math.log1p(e * 10)
      if (f) {
        const r = Math.max(0, d - prev[b])
        s += r * (b < 8 ? 1.6 : 1)
        if (b < 6) lo += Math.max(0, Math.sqrt(e) - Math.sqrt(was[b]))
      }
      prev[b] = d
      was[b] = e
    }
    env[f] = s
    low[f] = lo
  }
  const W = Math.round(fps * 0.5),
    on = new Float32Array(F)
  let sum = 0
  for (let i = 0; i < Math.min(W, F); i++) sum += env[i]
  for (let i = 0; i < F; i++) {
    if (i + W < F) sum += env[i + W]
    if (i - W > 0) sum -= env[i - W]
    on[i] = Math.max(0, env[i] - sum / Math.min(2 * W, i + W, F))
  }
  let sd = 0
  for (const v of on) sd += v * v
  sd = Math.sqrt(sd / F)
  if (sd < 1e-4) return { bpm: 0, beats: [], hits: [] }
  for (let i = 0; i < F; i++) on[i] /= sd
  let best = 0,
    per = 0
  const ac = (lag: number) => {
    let s = 0
    const a = Math.floor(lag),
      u = lag - a
    for (let i = 0; i + a + 1 < F; i++) s += on[i] * (on[i + a] * (1 - u) + on[i + a + 1] * u)
    return s / (F - a)
  }
  for (let bpm = 60; bpm <= 200; bpm += 0.5) {
    const lag = (fps * 60) / bpm,
      w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 125) / 0.9, 2)),
      s = (ac(lag) + 0.5 * ac(lag * 2) + 0.25 * ac(lag * 4)) * w
    if (s > best) {
      best = s
      per = lag
    }
  }
  // the kick counts as much as everything else together, so a loud hi-hat can't pull the beat off it halfway through a song
  let ls = 0
  for (const v of low) ls += v * v
  ls = Math.sqrt(ls / F) || 1
  const sm = on.map((_, i) => {
    let s = 0
    for (let k = -2; k <= 2; k++) s += ((on[i + k] ?? 0) + (low[i + k] ?? 0) / ls) * [0.4, 0.8, 1, 0.8, 0.4][k + 2]
    return s
  })
  const sc = new Float32Array(F),
    from = new Int32Array(F).fill(-1)
  for (let i = 0; i < F; i++) {
    let b = 0,
      bj = -1
    for (let j = Math.max(0, Math.round(i - 2 * per)); j <= i - per / 2; j++) {
      const v = sc[j] - 100 * Math.pow(Math.log((i - j) / per), 2)
      if (v > b) {
        b = v
        bj = j
      }
    }
    sc[i] = sm[i] + b
    from[i] = bj
  }
  let end = F - 1
  for (let i = Math.max(0, Math.floor(F - per * 1.5)); i < F; i++) if (sc[i] > sc[end]) end = i
  const idx: number[] = []
  for (let i = end; i >= 0; i = from[i]) idx.push(i)
  idx.reverse()
  const time = (i: number) => {
    const a = on[i - 1] ?? 0,
      b = on[i],
      c = on[i + 1] ?? 0,
      d = a - 2 * b + c
    return (i + (d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0)) / fps + (N * 0.72) / rate
  }
  // beats sit on the kick, not on the hi-hat between kicks
  const half = Math.round(per / 2),
    lowAt = (o: number) => idx.reduce((a, i) => a + Math.max(low[i + o - 1] ?? 0, low[i + o] ?? 0, low[i + o + 1] ?? 0), 0)
  if (idx.length > 3) {
    const a = lowAt(0),
      up = lowAt(half)
    if (up > a * 1.2) {
      for (let k = 0; k < idx.length; k++) idx[k] = Math.min(F - 1, idx[k] + half)
      if (idx[0] - per > 0) idx.unshift(Math.round(idx[0] - per))
    }
  }
  while (idx.length && sm[idx[0]] < 0.5) idx.shift()
  while (idx.length && sm[idx[idx.length - 1]] < 0.5) idx.pop()
  const hits: number[] = []
  for (let i = 2; i < F - 2; i++)
    if (on[i] > 1.8 && on[i] >= on[i - 1] && on[i] > on[i + 1] && on[i] >= on[i - 2] && on[i] > on[i + 2]) {
      const t = time(i)
      if (!hits.length || t - hits[hits.length - 1] > 0.09) hits.push(t)
    }
  const iv = idx
      .slice(1)
      .map((v, i) => v - idx[i])
      .sort((a, b) => a - b),
    med = idx.length > 8 ? (idx[idx.length - 1] - idx[0]) / (idx.length - 1) : iv[iv.length >> 1] || per
  return { bpm: Math.round(((fps * 60) / med) * 10) / 10, beats: idx.map(time), hits }
}
