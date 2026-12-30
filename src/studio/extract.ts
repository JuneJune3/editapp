import { ALL_FORMATS, AudioBufferSink, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny'
import { unzip } from '../bring/zip'
import { SR } from './drums'

/** Takes the sound out of nearly any file: videos, music, old formats, packages, even files that only have a sound hidden inside. */
export interface Taken {
  name: string
  sound: AudioBuffer
  /** what to keep on the device: the smallest thing that still has all of the sound */ keep: Blob
  /** names of the sound tracks in the file, when there's more than one */ tracks: string[]
}
let w: Worker | null = null,
  n = 0
const waiting = new Map<number, { ok(v: any): void; no(e: Error): void; on?: (at: number) => void }>()
export function job<T>(m: object, on?: (at: number) => void, t: Transferable[] = []): Promise<T> {
  if (!w) {
    w = new Worker(new URL('./sound.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = e => {
      const { id, at, ok, err } = e.data,
        q = waiting.get(id)
      if (!q) return
      if (at !== undefined) return q.on?.(at)
      waiting.delete(id)
      if (err) q.no(new Error(err))
      else q.ok(ok)
    }
    w.onerror = () => {
      for (const q of waiting.values()) q.no(new Error('failed'))
      waiting.clear()
      w?.terminate()
      w = null
    }
  }
  const id = ++n
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no, on })
    w!.postMessage({ id, ...m }, t)
  })
}
export const bufferOf = (L: Float32Array, R: Float32Array) => {
  const b = new AudioBuffer({ length: Math.max(1, L.length), numberOfChannels: 2, sampleRate: SR })
  b.copyToChannel(L as Float32Array<ArrayBuffer>, 0)
  b.copyToChannel(R as Float32Array<ArrayBuffer>, 1)
  return b
}
const even = async (b: AudioBuffer) => {
  if (b.sampleRate === SR && b.numberOfChannels === 2) return b
  const c = new OfflineAudioContext(2, Math.max(1, Math.ceil(b.duration * SR)), SR),
    s = c.createBufferSource()
  s.buffer = b
  s.connect(c.destination)
  s.start()
  return c.startRendering()
}

/** The browser's own way, for when the decoder can't be fetched. */
async function plain(b: Blob, track: number, on?: (at: number) => void): Promise<{ sound: AudioBuffer; names: string[] }> {
  try {
    const input = new Input({ source: new BlobSource(b), formats: ALL_FORMATS }),
      all = await input.getAudioTracks(),
      t = all[Math.min(track, all.length - 1)]
    if (!t) throw new Error('silent')
    if (!(await t.canDecode())) throw new Error('codec')
    const parts: { b: AudioBuffer; t: number }[] = [],
      len = await t.computeDuration()
    let end = 0
    for await (const p of new AudioBufferSink(t).buffers()) {
      parts.push({ b: p.buffer, t: p.timestamp })
      end = p.timestamp + p.duration
      on?.(Math.min(1, end / len))
    }
    if (!parts.length) throw new Error('silent')
    const sr = parts[0].b.sampleRate,
      o = new AudioBuffer({ length: Math.ceil(end * sr) + 1, numberOfChannels: 2, sampleRate: sr })
    for (const p of parts)
      for (let c = 0; c < 2; c++)
        o.getChannelData(c).set(
          p.b.getChannelData(Math.min(c, p.b.numberOfChannels - 1)).subarray(0, Math.max(0, o.length - Math.max(0, Math.round(p.t * sr)))),
          Math.max(0, Math.round(p.t * sr)),
        )
    return { sound: await even(o), names: await Promise.all(all.map(async a => (await a.getName()) ?? '')) }
  } catch (e) {
    if ((e as Error).message === 'silent') throw e
    const c = new OfflineAudioContext(2, 1, SR)
    return { sound: await even(await c.decodeAudioData(await b.arrayBuffer())), names: [''] }
  }
}
async function decode(b: Blob, track = 0, on?: (at: number) => void): Promise<{ sound: AudioBuffer; names: string[] }> {
  let why = ''
  try {
    const r = await job<{ L: Float32Array; R: Float32Array; names: string[] }>(
      { job: 'open', blob: b, url: new URL('./ai/anysound.mjs', location.href).href, track },
      on,
    )
    return { sound: bufferOf(r.L, r.R), names: r.names }
  } catch (e) {
    why = (e as Error).message
    if (why === 'long') throw new Error('That’s over an hour and a half. Trim it first.')
  }
  try {
    return await plain(b, track, on)
  } catch {
    throw new Error(why === 'silent' ? 'silent' : 'unreadable')
  }
}
/** Sound that's already decoded, when a project opens again. */
export const reopen = async (b: Blob) => (await decode(b)).sound

const MUSIC = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|flac|wav|wma|aif|aiff|amr|ac3|dts|ape|wv|mka|caf|au)$/i,
  ANY =
    /\.(mp4|mov|m4v|mkv|webm|avi|wmv|flv|3gp|3g2|mts|m2ts|ts|mpg|mpeg|vob|ogv|rm|rmvb|asf|divx|mxf|mp3|m4a|m4b|m4r|aac|ogg|oga|opus|flac|wav|w64|wma|aif|aiff|aifc|amr|awb|ac3|eac3|dts|ape|wv|tta|mka|caf|au|snd|voc|gsm|mp2|spx|ra|qcp|dsf|dff|mid)$/i
/** Where a sound may start inside a file that isn't one itself. */
const SIGNS: [number[], number][] = [
  [[0x49, 0x44, 0x33], 0],
  [[0x4f, 0x67, 0x67, 0x53], 0],
  [[0x66, 0x4c, 0x61, 0x43], 0],
  [[0x52, 0x49, 0x46, 0x46], 0],
  [[0x66, 0x74, 0x79, 0x70], -4],
  [[0x1a, 0x45, 0xdf, 0xa3], 0],
  [[0x30, 0x26, 0xb2, 0x75], 0],
  [[0x46, 0x4f, 0x52, 0x4d], 0],
]
async function hidden(b: Blob): Promise<Blob[]> {
  const a = new Uint8Array(await b.slice(0, 96 << 20).arrayBuffer()),
    out: Blob[] = []
  for (let i = 0; i < a.length - 8 && out.length < 6; i++)
    for (const [s, d] of SIGNS)
      if (a[i] === s[0] && a[i + 1] === s[1] && a[i + 2] === s[2] && (s.length < 4 || a[i + 3] === s[3]) && i + d > 0) {
        out.push(b.slice(i + d))
        i += 2000
      }
  return out
}

/** A finished sound as a plain WAV. */
export function wav(b: AudioBuffer, bits: 16 | 24 = 16): Blob {
  const ch = b.numberOfChannels,
    by = bits / 8,
    len = b.length,
    o = new DataView(new ArrayBuffer(44 + len * ch * by)),
    s = (p: number, t: string) => {
      for (let i = 0; i < 4; i++) o.setUint8(p + i, t.charCodeAt(i))
    },
    size = len * ch * by
  s(0, 'RIFF')
  o.setUint32(4, 36 + size, true)
  s(8, 'WAVE')
  s(12, 'fmt ')
  o.setUint32(16, 16, true)
  o.setUint16(20, 1, true)
  o.setUint16(22, ch, true)
  o.setUint32(24, b.sampleRate, true)
  o.setUint32(28, b.sampleRate * ch * by, true)
  o.setUint16(32, ch * by, true)
  o.setUint16(34, bits, true)
  s(36, 'data')
  o.setUint32(40, size, true)
  const d = Array.from({ length: ch }, (_, c) => b.getChannelData(c))
  let p = 44
  for (let i = 0; i < len; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, d[c][i]))
      if (bits === 16) {
        o.setInt16(p, Math.round(v * 32767), true)
        p += 2
      } else {
        const q = Math.round(v * 8388607)
        o.setUint8(p, q & 255)
        o.setUint8(p + 1, (q >> 8) & 255)
        o.setUint8(p + 2, (q >> 16) & 255)
        p += 3
      }
    }
  return new Blob([o.buffer], { type: 'audio/wav' })
}
/** Copy the sound out of a video untouched when that's possible, so nothing is lost and it stays small. */
async function slim(b: Blob, sound: AudioBuffer, name: string, track: number): Promise<Blob> {
  if (track === 0 && (MUSIC.test(name) || b.type.startsWith('audio/')) && b.size < Math.max(4e6, sound.duration * 200000)) return b
  if (track === 0)
    try {
      const input = new Input({ source: new BlobSource(b), formats: ALL_FORMATS }),
        target = new BufferTarget(),
        output = new Output({ format: new Mp4OutputFormat(), target }),
        c = await Conversion.init({ input, output, video: { discard: true }, showWarnings: false } as any)
      if (c.isValid && (await input.getPrimaryAudioTrack())) {
        await c.execute()
        const o = target.buffer && new Blob([target.buffer], { type: 'audio/mp4' })
        if (o && Math.abs((await new Input({ source: new BlobSource(o), formats: ALL_FORMATS }).computeDuration()) - sound.duration) < 0.15)
          return o
      }
    } catch {
      /* it's kept as WAV instead */
    }
  return wav(sound)
}
const tidy = (n: string) =>
  n
    .split(/[\\/]/)
    .pop()!
    .replace(/\.[^.]+$/, '') || 'Sound'
export async function takeSound(f: Blob, name: string, o: { track?: number; on?(at: number): void } = {}): Promise<Taken> {
  const go = async (b: Blob, n: string): Promise<Taken> => {
    const r = await decode(b, o.track ?? 0, o.on)
    return {
      name: tidy(n),
      sound: r.sound,
      keep: await slim(b, r.sound, n, o.track ?? 0),
      tracks: r.names.length > 1 ? r.names.map((x, i) => (x && x !== 'und' ? x : `Track ${i + 1}`)) : [],
    }
  }
  let why = 'unreadable'
  try {
    return await go(f, name)
  } catch (e) {
    why = (e as Error).message
    if (!['silent', 'unreadable'].includes(why)) throw e
  }
  if (why !== 'silent')
    for (const b of await hidden(f)) {
      try {
        const r = await go(b, name)
        if (r.sound.duration > 0.25) return { ...r, keep: r.keep === b ? wav(r.sound) : r.keep }
      } catch {
        /* the next one */
      }
    }
  throw new Error(
    why === 'silent'
      ? `“${name}” has no sound in it.`
      : `No sound could be found in “${name}”. It may be damaged, or locked by the app or shop it came from.`,
  )
}
/** Everything with sound in what someone picked. Packages are opened up. */
export async function takeAll(files: File[], on: (what: string) => void): Promise<{ got: Taken[]; bad: string[] }> {
  const got: Taken[] = [],
    bad: string[] = [],
    one = async (b: Blob, n: string) => {
      on(`Taking the sound out of ${n}`)
      try {
        got.push(await takeSound(b, n, { on: at => on(`Taking the sound out of ${n}, ${Math.round(at * 100)}%`) }))
      } catch (e) {
        bad.push((e as Error).message)
      }
    }
  for (const f of files) {
    const s = new Uint8Array(await f.slice(0, 4).arrayBuffer())
    if (s[0] === 0x50 && s[1] === 0x4b && s[2] === 3 && !ANY.test(f.name)) {
      const list = (await unzip(f).catch(() => [])).filter(e => ANY.test(e.name))
      if (!list.length) bad.push(`There’s no sound inside “${f.name}”.`)
      for (const e of list.slice(0, 40)) await one(await e.blob(), e.name)
    } else await one(f, f.name)
  }
  return { got, bad }
}
/** Loudest points, 60 pairs a second, for drawing. */
export function peaksOf(b: AudioBuffer): Int8Array {
  const st = b.sampleRate / 60,
    n = Math.max(1, Math.ceil(b.length / st)),
    o = new Int8Array(n * 2),
    l = b.getChannelData(0),
    r = b.getChannelData(b.numberOfChannels - 1)
  for (let i = 0; i < n; i++) {
    let lo = 0,
      hi = 0
    for (let j = Math.floor(i * st), e = Math.min(b.length, Math.floor((i + 1) * st)); j < e; j += 3) {
      const v = (l[j] + r[j]) / 2
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    o[i * 2] = Math.max(-127, Math.round(lo * 127))
    o[i * 2 + 1] = Math.min(127, Math.round(hi * 127))
  }
  return o
}
