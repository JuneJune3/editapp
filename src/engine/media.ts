import { isModel, readModel } from '../core/model'
import {
  ALL_FORMATS,
  AudioBufferSink,
  BlobSource,
  BufferTarget,
  Conversion,
  CustomSource,
  Input,
  Mp4OutputFormat,
  Output,
  VideoSampleSink,
  type InputAudioTrack,
  type InputVideoTrack,
} from 'mediabunny'
import type { Asset } from '../core/types'
import type { GL, RT, Tex } from './gl'
import { COPY } from './fxrun'
import { interpolate } from './flow'

/** Where bytes come from. The desktop shell reads files by path; the browser build keeps Blobs. */
export interface FileIO {
  size(path: string): Promise<number>
  read(path: string, start: number, end: number): Promise<Uint8Array>
}
export const io: { blobs: Map<string, Blob>; files: FileIO | null } = { blobs: new Map(), files: null }
/** A place in a template that's waiting for a clip: there is no file yet, so nothing is lost. */
export const isSpot = (a: Asset) => a.bytes === 0 && !a.path && !io.blobs.has(a.id)
export const available = (a: Asset) => io.blobs.has(a.id) || (!!a.path && !!io.files)

function source(a: Asset) {
  const b = io.blobs.get(a.id)
  if (b) return new BlobSource(b)
  if (a.path && io.files) {
    const f = io.files,
      p = a.path
    return new CustomSource({
      getSize: () => f.size(p),
      read: (s, e) => f.read(p, s, e),
      maxCacheSize: 64 << 20,
      prefetchProfile: 'fileSystem',
    })
  }
  throw new Error(`“${a.name}” is missing. Relink it in the Project panel.`)
}
export async function assetBlob(a: Asset): Promise<Blob> {
  const b = io.blobs.get(a.id)
  if (b) return b
  if (a.path && io.files) return new Blob([(await io.files.read(a.path, 0, await io.files.size(a.path))) as BlobPart])
  throw new Error(`“${a.name}” is missing. Relink it in the Project panel.`)
}

interface Open {
  input: Input
  video: InputVideoTrack | null
  audio: InputAudioTrack | null
  start: number
}
const opened = new Map<string, Promise<Open>>()
export function openMedia(a: Asset): Promise<Open> {
  let o = opened.get(a.id)
  if (!o) {
    o = (async () => {
      const input = new Input({ source: source(a), formats: ALL_FORMATS })
      const video = await input.getPrimaryVideoTrack(),
        audio = await input.getPrimaryAudioTrack()
      return { input, video, audio, start: 0 }
    })()
    opened.set(a.id, o)
    o.catch(() => opened.delete(a.id))
  }
  return o
}
export function closeMedia(id: string) {
  opened
    .get(id)
    ?.then(o => o.input.dispose())
    .catch(() => {})
  opened.delete(id)
  pcm.delete(id)
  whole.delete(id)
}

/** Read size, duration, frame rate and so on from a file the user picked. */
export async function probe(id: string, name: string, src: { blob?: Blob; path?: string }): Promise<Asset> {
  const a: Asset = { id, name, kind: 'video', path: src.path, w: 0, h: 0, dur: 0, fps: 0, hasAudio: false, bytes: src.blob?.size ?? 0 }
  if (src.blob) io.blobs.set(id, src.blob)
  if (!a.bytes && src.path && io.files) a.bytes = await io.files.size(src.path)
  if (/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name) || src.blob?.type.startsWith('image/')) {
    const b = await createImageBitmap(await assetBlob(a))
    a.kind = 'image'
    a.w = b.width
    a.h = b.height
    b.close()
    return a
  }
  if (isModel(name)) {
    try {
      const { size, geo } = await readModel(await assetBlob(a), name)
      geo.pics?.forEach(p => p.close())
      a.kind = 'model'
      ;[a.w, a.h, a.deep] = size.map(x => Math.max(1, Math.round(x * 1000)))
      return a
    } catch (e) {
      io.blobs.delete(id)
      throw e
    }
  }
  try {
    const m = await openMedia(a)
    if (!m.video && !m.audio) throw new Error('no tracks')
    a.dur = await m.input.computeDuration()
    a.hasAudio = !!m.audio
    if (m.audio && typeof AudioDecoder !== 'undefined' && !(await m.audio.canDecode())) a.hasAudio = false
    if (m.video) {
      if (!(await m.video.canDecode())) throw new Error(`“${name}” uses a video format this computer can’t play.`)
      a.w = await m.video.getDisplayWidth()
      a.h = await m.video.getDisplayHeight()
      a.fps = Math.round((await m.video.computePacketStats(120)).averagePacketRate * 100) / 100
    } else {
      a.kind = 'audio'
      if (!a.hasAudio) throw new Error(`“${name}” uses an audio format this computer can’t play.`)
    }
    return a
  } catch (e) {
    closeMedia(id)
    io.blobs.delete(id)
    const m = e instanceof Error ? e.message : ''
    throw new Error(m.startsWith('“') ? m : `“${name}” isn’t a video, image or audio file that can be opened.`)
  }
}

// ---- frames -------------------------------------------------------------
interface Entry {
  asset: string
  ts: number
  dur: number
  rt: RT
  used: number
}
interface Cursor {
  asset: string
  it: AsyncGenerator<any, void, unknown>
  pos: number
  used: number
  last: Entry | null
}
export interface Frame {
  tex: Tex
  w: number
  h: number
  free?: RT
}

/** Clips whose hardware decoder failed or hung on this device. */
const soft = new Set<string>()
/** Some phone decoders accept a clip and then never return a picture, so the first one has a time limit. */
function decodeStep<T>(it: AsyncGenerator<T, void, unknown>, id: string, first: boolean): Promise<IteratorResult<T, void>> {
  const n = it.next()
  if (!first || soft.has(id)) return n
  return new Promise((yes, no) => {
    const k = setTimeout(() => no(new Error('The video decoder stalled')), 6000)
    n.then(
      r => {
        clearTimeout(k)
        yes(r)
      },
      e => {
        clearTimeout(k)
        no(e)
      },
    )
  })
}
const ROT = `uniform float r; void main(){ vec2 p=uv; if(r>2.5) p=vec2(1.-uv.y,uv.x); else if(r>1.5) p=1.-uv; else if(r>.5) p=vec2(uv.y,1.-uv.x); o=textureLod(tex,p,0.); }`
export class FrameProvider {
  entries = new Map<string, Entry[]>()
  cursors = new Map<string, Cursor>()
  sinks = new Map<string, VideoSampleSink>()
  images = new Map<string, Tex>()
  tmp: Tex | undefined
  clock = 0
  bytes = 0
  constructor(
    public g: GL,
    public maxDim: number,
    public budget = limits.frames,
  ) {}

  setMaxDim(d: number) {
    if (d !== this.maxDim) {
      this.maxDim = d
      this.flush()
    }
  }
  flush(asset?: string) {
    for (const [k, list] of this.entries)
      if (!asset || k === asset) {
        for (const e of list) this.drop(e)
        this.entries.delete(k)
      }
    for (const [k, c] of this.cursors)
      if (!asset || c.asset === asset) {
        c.it.return().catch(() => {})
        this.cursors.delete(k)
      }
    if (asset) {
      this.sinks.delete(asset)
      this.g.del(this.images.get(asset))
      this.images.delete(asset)
    }
  }
  private drop(e: Entry) {
    this.bytes -= e.rt.w * e.rt.h * 4
    this.g.free(e.rt)
  }
  private find(asset: string, t: number) {
    return this.entries.get(asset)?.find(e => t >= e.ts - 1e-4 && t < e.ts + e.dur - 1e-4)
  }

  private store(asset: string, s: any): Entry {
    const g = this.g,
      old = this.find(asset, s.timestamp + 1e-3)
    if (old) {
      s.close()
      return old
    }
    const vf: VideoFrame = s.toVideoFrame()
    const w = vf.displayWidth,
      h = vf.displayHeight,
      turn = Math.round((s.rotation ?? 0) / 90) % 4
    this.tmp = g.upload(vf, w, h, this.tmp)
    vf.close()
    const [ow, oh] = turn % 2 ? [h, w] : [w, h],
      k = Math.min(1, this.maxDim / Math.max(ow, oh))
    const rt = g.rt(ow * k, oh * k)
    g.pass(turn ? ROT : COPY, { tex: this.tmp, r: turn }, rt)
    const e: Entry = { asset, ts: s.timestamp, dur: Math.max(1e-3, s.duration || 1 / 30), rt, used: ++this.clock }
    s.close()
    this.bytes += rt.w * rt.h * 4
    const list = this.entries.get(asset) ?? []
    list.push(e)
    this.entries.set(asset, list)
    return e
  }
  trim(keep: number) {
    if (this.bytes < this.budget) return
    const all = [...this.entries.values()]
      .flat()
      .filter(e => e.used < keep)
      .sort((a, b) => a.used - b.used)
    for (const e of all) {
      if (this.bytes < this.budget * 0.8) break
      const l = this.entries.get(e.asset)!
      l.splice(l.indexOf(e), 1)
      this.drop(e)
    }
  }
  private async entry(a: Asset, t: number, client: string): Promise<Entry | null> {
    try {
      return await this.decode(a, t, client)
    } catch (e) {
      if (soft.has(a.id) || !(e instanceof Error) || !/decod|codec|stalled/i.test(e.name + e.message)) throw e
      console.warn('Hardware decoding failed, using software:', e.message)
      soft.add(a.id)
      for (const [k, c] of this.cursors)
        if (c.asset === a.id) {
          void c.it.return().catch(() => {})
          this.cursors.delete(k)
        }
      this.sinks.delete(a.id)
      return this.decode(a, t, client)
    }
  }
  private async decode(a: Asset, t: number, client: string): Promise<Entry | null> {
    t = Math.max(0, Math.min(t, Math.max(0, a.dur - 1e-3)))
    const hit = this.find(a.id, t)
    if (hit) {
      hit.used = ++this.clock
      return hit
    }
    let sink = this.sinks.get(a.id)
    if (!sink) {
      const m = await openMedia(a)
      if (!m.video) return null
      sink = new VideoSampleSink(m.video, soft.has(a.id) ? { hardwareAcceleration: 'prefer-software' } : undefined)
      this.sinks.set(a.id, sink)
    }
    let c = this.cursors.get(client)
    if (c && c.asset !== a.id) {
      c.it.return().catch(() => {})
      c = undefined
    }
    const back = !!c && t < c.pos - 1e-4
    if (!c || back || t > c.pos + 1.2) {
      c?.it.return().catch(() => {})
      if (this.cursors.size >= 10) {
        const o = [...this.cursors].sort((x, y) => x[1].used - y[1].used)[0]
        o[1].it.return().catch(() => {})
        this.cursors.delete(o[0])
      }
      const from = back ? Math.max(0, t - 0.5) : t
      c = { asset: a.id, it: sink.samples(from) as any, pos: from, used: 0, last: null }
      this.cursors.set(client, c)
    }
    c.used = ++this.clock
    for (;;) {
      const r = await decodeStep(c.it, a.id, !c.last)
      if (r.done) {
        this.cursors.delete(client)
        if (c.last) return c.last
        break
      }
      const s = r.value,
        end = s.timestamp + (s.duration || 1 / 30)
      c.pos = Math.max(c.pos, end)
      if (end <= t + 1e-4) {
        if (back || end > t - 0.05) c.last = this.store(a.id, s)
        else s.close()
        continue
      }
      return (c.last = this.store(a.id, s))
    }
    const s = await sink.getSample(t)
    return s ? this.store(a.id, s) : null
  }
  async image(a: Asset): Promise<Frame> {
    let t = this.images.get(a.id)
    if (!t) {
      const b = await assetBlob(a),
        full = await createImageBitmap(b, { premultiplyAlpha: 'premultiply' })
      const k = Math.min(1, 4096 / Math.max(full.width, full.height))
      const bm =
        k < 1
          ? await createImageBitmap(full, {
              resizeWidth: Math.round(full.width * k),
              resizeHeight: Math.round(full.height * k),
              resizeQuality: 'high',
              premultiplyAlpha: 'premultiply',
            })
          : full
      t = this.g.upload(bm, bm.width, bm.height)
      this.images.set(a.id, t)
      bm.close()
      if (bm !== full) full.close()
    }
    return { tex: t, w: a.w, h: a.h }
  }
  async video(a: Asset, t: number, mode: 'none' | 'blend' | 'flow', client: string): Promise<Frame | null> {
    const A = await this.entry(a, t, client)
    if (!A) return null
    const f = { tex: A.rt as Tex, w: a.w, h: a.h }
    if (mode === 'none') return f
    const u = (Math.max(0, Math.min(t, a.dur)) - A.ts) / A.dur
    if (u < 0.04 || u > 1 || A.ts + A.dur >= a.dur - 1e-3) return f
    const B = await this.entry(a, A.ts + A.dur + 2e-4, client)
    if (!B || B === A) return f
    if (u > 0.96) return { ...f, tex: B.rt }
    const free = interpolate(this.g, A.rt, B.rt, u, mode === 'flow')
    return { ...f, tex: free, free }
  }
  dispose() {
    this.flush()
    for (const t of this.images.values()) this.g.del(t)
    this.images.clear()
  }
}

// ---- audio samples ------------------------------------------------------
export const RATE = 48000
type Block = [Float32Array, Float32Array]
const pcm = new Map<string, Map<number, Block | Promise<Block>>>()
const order: [string, number][] = []
/** Memory ceilings; phones lower these at start. */
export const limits = { frames: 420 << 20, pcm: 900 }
/** Older iPhones have no audio decoder for web apps, so the whole track goes through the system decoder once. */
const whole = new Map<string, Promise<AudioBuffer>>()
function decodeWhole(a: Asset) {
  let p = whole.get(a.id)
  if (!p) {
    p = (async () => {
      const m = await openMedia(a),
        ctx = new OfflineAudioContext(2, 1, RATE)
      if (!m.video) return ctx.decodeAudioData(await (await assetBlob(a)).arrayBuffer())
      const out = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
      await (await Conversion.init({ input: m.input, output: out, video: { discard: true } })).execute()
      return ctx.decodeAudioData((out.target as BufferTarget).buffer!)
    })()
    whole.set(a.id, p)
    p.catch(() => whole.delete(a.id))
    if (whole.size > 3) whole.delete(whole.keys().next().value!)
  }
  return p
}
async function* buffers(
  a: Asset,
  track: InputAudioTrack,
  from: number,
  to: number,
): AsyncGenerator<{ buffer: AudioBuffer; timestamp: number }> {
  if (typeof AudioDecoder === 'undefined') yield { buffer: await decodeWhole(a), timestamp: 0 }
  else yield* new AudioBufferSink(track).buffers(from, to)
}
async function decodeBlock(a: Asset, n: number): Promise<Block> {
  const L = new Float32Array(RATE),
    R = new Float32Array(RATE),
    m = await openMedia(a)
  if (!m.audio) return [L, R]
  for await (const { buffer, timestamp } of buffers(a, m.audio, Math.max(0, n - 0.01), n + 1)) {
    const r = buffer.sampleRate / RATE,
      l = buffer.getChannelData(0),
      q = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : l
    // times are rounded to a millionth of a second, so two pieces can miss each other by one sample; reach one further and let the next piece write over it
    const from = Math.max(0, Math.ceil((timestamp - n) * RATE)),
      to = Math.min(RATE, Math.ceil((timestamp + buffer.duration - n) * RATE) + 1)
    for (let i = from; i < to; i++) {
      const p = Math.max(0, (i / RATE + n - timestamp) * RATE * r),
        k = Math.min(l.length - 1, Math.floor(p)),
        f = p - k,
        k2 = Math.min(l.length - 1, k + 1)
      L[i] = l[k] + (l[k2] - l[k]) * f
      R[i] = q[k] + (q[k2] - q[k]) * f
    }
  }
  return [L, R]
}
/** One second of 48 kHz stereo, cached. */
export function block(a: Asset, n: number): Block | Promise<Block> {
  let m = pcm.get(a.id)
  if (!m) pcm.set(a.id, (m = new Map()))
  const hit = m.get(n)
  if (hit) return hit
  const p = decodeBlock(a, n).then(b => {
    m!.set(n, b)
    return b
  })
  p.catch(() => m!.delete(n))
  m.set(n, p)
  order.push([a.id, n])
  if (order.length > limits.pcm) {
    const [id, k] = order.shift()!
    pcm.get(id)?.delete(k)
  }
  return p
}
