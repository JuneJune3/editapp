import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  VideoSample,
  VideoSampleSource,
  type StreamTargetChunk,
} from 'mediabunny'
import type { Project } from '../core/types'
import { mix, voices } from './audio'
import { limits, RATE } from './media'
import { breathe, four, Renderer } from './renderer'

/** Frames being fetched at once. More doesn't get faster, it only takes memory. */
const AHEAD = 3

export interface ExportOpts {
  comp: string
  height: number
  fps: number
  mbps: number
  range: [number, number]
  samples: number
}
export interface ExportJob {
  cancel(): void
  done: Promise<{ ok: boolean; blob?: Blob }>
}
export interface Writer {
  write(data: Uint8Array, pos: number): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

/** Render a comp to MP4. With a writer the file streams to disk; otherwise a Blob comes back. */
export function exportMp4(
  p: Project,
  o: ExportOpts,
  onProgress: (done: number, total: number, fps: number, canvas: OffscreenCanvas) => void,
  writer?: Writer,
): ExportJob {
  let stop = false
  const done = (async () => {
    const c = p.comps[o.comp]
    // "1080p" means the short side, as in every phone editor
    const k = o.height / Math.min(c.w, c.h),
      W = four(c.w * k),
      H = four(c.h * k),
      buf = new Uint8Array(W * H * 1.5)
    const cv = new OffscreenCanvas(W, H),
      r = new Renderer(cv, 4096, Math.min(700 << 20, limits.frames * 2))
    const total = Math.max(1, Math.round((o.range[1] - o.range[0]) * o.fps))
    const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'av1', 'vp9'], { width: W, height: H, bitrate: o.mbps * 1e6 })
    if (!codec) {
      r.dispose()
      throw new Error('No video encoder was found on this computer.')
    }
    const target = writer
      ? new StreamTarget(new WritableStream<StreamTargetChunk>({ write: x => writer.write(x.data, x.position) }), {
          chunked: true,
          chunkSize: 4 << 20,
        })
      : new BufferTarget()
    const file = new Output({ format: new Mp4OutputFormat({ fastStart: writer ? false : 'in-memory' }), target })
    const v = new VideoSampleSource({ codec, bitrate: o.mbps * 1e6, keyFrameInterval: 2, latencyMode: 'quality' })
    file.addVideoTrack(v, { frameRate: o.fps })
    const vs = voices(p, c)
    let a: AudioBufferSource | null = null
    try {
      if (vs.length) {
        if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 256000 })))
          (await import('@mediabunny/aac-encoder')).registerAacEncoder()
        a = new AudioBufferSource({ codec: 'aac', bitrate: 256000 })
        file.addAudioTrack(a)
      }
      await file.start()
      const began = performance.now(),
        ab = async (s: number) => {
          const n = Math.round(Math.min(1, total / o.fps - s) * RATE)
          if (!a || n <= 0) return
          const [l, q] = await mix(vs, o.range[0] + s, n),
            b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE })
          b.copyToChannel(l as Float32Array<ArrayBuffer>, 0)
          b.copyToChannel(q as Float32Array<ArrayBuffer>, 1)
          await a.add(b)
        }
      let sec = 0,
        seen = 0,
        slept = began,
        sent = 0
      /** Hands the oldest finished picture to the encoder, which works at the same time. */
      const next = async () => {
        await r.take(buf)
        const i = sent++,
          at = Math.round((i / o.fps) * 1e6)
        const s = new VideoSample(
          new VideoFrame(buf, {
            format: 'NV12',
            codedWidth: W,
            codedHeight: H,
            timestamp: at,
            duration: Math.round(1e6 / o.fps),
            colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false },
          }),
          { timestamp: i / o.fps, duration: 1 / o.fps },
        )
        await v.add(s)
        s.close()
        onProgress(sent, total, sent / ((performance.now() - began) / 1000), cv)
      }
      for (let i = 0; i < total; i++) {
        if (stop) throw new Error('cancelled')
        while (sec <= i / o.fps) await ab(sec++)
        // the small picture next to the progress bar only needs a few frames a second
        const look = performance.now() - seen > 120 || i === total - 1
        if (look) seen = performance.now()
        await r.render(p, o.comp, Math.min(o.range[0] + i / o.fps + 1e-6, c.dur - 1e-4), {
          scale: k,
          samples: o.samples,
          nv12: true,
          dark: !look,
        })
        if (r.g.gl.isContextLost()) throw new Error('The graphics driver restarted. Close other heavy apps and try a lower resolution.')
        if (r.grabs.length >= AHEAD) await next()
        if (performance.now() - slept > 24) {
          await breathe()
          slept = performance.now()
        }
      }
      while (r.grabs.length) await next()
      await file.finalize()
      await writer?.close()
      return writer ? { ok: true } : { ok: true, blob: new Blob([(target as BufferTarget).buffer!], { type: 'video/mp4' }) }
    } catch (e) {
      await file.cancel().catch(() => {})
      await writer?.abort()
      if (stop) return { ok: false }
      throw e
    } finally {
      r.dispose()
    }
  })()
  return {
    cancel: () => {
      stop = true
    },
    done,
  }
}
