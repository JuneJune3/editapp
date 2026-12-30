import type { Asset } from '../core/types'
import { block, RATE } from '../engine/media'

/** The rate we send audio at. Speech services downsample to about this anyway, so it keeps files small. */
const OUT_RATE = 16000
const STEP = Math.round(RATE / OUT_RATE) // 48000 → 16000 is exactly 3

/** Longest span we'll pull in one go, so a huge file can't eat all the memory. */
export const MAX_AUDIO_SEC = 3 * 60 * 60

export interface ClipAudio {
  wav: Blob
  seconds: number
  bytes: number
}

/**
 * Read an asset's sound between two times and return 16 kHz mono 16-bit WAV.
 * Done a second at a time and down-mixed on the way, so even a long video
 * never holds more than a second of 48 kHz audio at once.
 */
export async function extractWav(a: Asset, from = 0, to = a.dur): Promise<ClipAudio> {
  const start = Math.max(0, Math.floor(from)),
    end = Math.min(a.dur, to, from + MAX_AUDIO_SEC)
  const secs = Math.max(0, Math.ceil(end) - start)
  const out = new Int16Array(secs * OUT_RATE)
  let w = 0
  for (let s = start; s < end; s++) {
    const [l, r] = await block(a, s)
    for (let i = 0; i + STEP <= RATE && w < out.length; i += STEP) {
      let m = 0
      for (let k = 0; k < STEP; k++) m += (l[i + k] + r[i + k]) * 0.5
      m /= STEP
      out[w++] = Math.max(-32768, Math.min(32767, Math.round(m * 32767)))
    }
  }
  const pcm = out.subarray(0, w)
  return { wav: wavBlob(pcm, OUT_RATE), seconds: w / OUT_RATE, bytes: 44 + w * 2 }
}

/** Wrap 16-bit mono PCM in a WAV container. */
function wavBlob(pcm: Int16Array, rate: number): Blob {
  const bytes = pcm.length * 2,
    buf = new ArrayBuffer(44 + bytes),
    v = new DataView(buf)
  const put = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  put(0, 'RIFF')
  v.setUint32(4, 36 + bytes, true)
  put(8, 'WAVE')
  put(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  put(36, 'data')
  v.setUint32(40, bytes, true)
  new Int16Array(buf, 44).set(pcm)
  return new Blob([buf], { type: 'audio/wav' })
}

/** The sound between two exact times as plain numbers, 16,000 a second, for the model on this device. */
export async function extractPcm(a: Asset, from: number, to: number): Promise<Float32Array> {
  const out = new Float32Array(Math.max(0, Math.round((Math.min(a.dur, to) - from) * OUT_RATE)))
  for (let s = Math.floor(from); s < to; s++) {
    const [l, r] = await block(a, s),
      base = Math.round((s - from) * OUT_RATE)
    for (let i = 0; i < OUT_RATE; i++) {
      const w = base + i
      if (w < 0 || w >= out.length) continue
      const k = i * STEP
      let m = 0
      for (let j = 0; j < STEP; j++) m += (l[k + j] ?? 0) + (r[k + j] ?? 0)
      out[w] = m / (2 * STEP)
    }
  }
  return out
}
