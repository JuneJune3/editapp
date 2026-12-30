import type { Project } from '../core/types'
import { Zip } from '../bring/zip'
import { GifOut, palette } from './gif'
import { limits } from './media'
import { breathe, Renderer } from './renderer'
import type { ExportJob, ExportOpts, Writer } from './exporter'

/** gif: one moving picture. png and jpeg: every frame as its own file, in one package. */
export type PicKind = 'gif' | 'png' | 'jpeg'

/** Render a comp to a GIF or a numbered set of pictures. Streams to the writer when there is one. */
export function exportPictures(
  p: Project,
  o: Omit<ExportOpts, 'mbps'>,
  kind: PicKind,
  clear: boolean,
  onProgress: (done: number, total: number, fps: number, canvas: OffscreenCanvas) => void,
  writer?: Writer,
): ExportJob {
  let stop = false
  const done = (async () => {
    const c = p.comps[o.comp],
      k = o.height / Math.min(c.w, c.h),
      W = Math.max(2, Math.round(c.w * k)),
      H = Math.max(2, Math.round(c.h * k)),
      cv = new OffscreenCanvas(W, H),
      r = new Renderer(cv, 4096, Math.min(700 << 20, limits.frames * 2)),
      total = Math.max(1, Math.round((o.range[1] - o.range[0]) * o.fps)),
      parts: Blob[] = []
    let at = 0
    const put = async (b: Uint8Array<ArrayBuffer>) => {
      if (writer) {
        await writer.write(b, at)
      } else parts.push(new Blob([b]))
      at += b.length
    }
    const pic = new OffscreenCanvas(W, H),
      x = pic.getContext('2d', { willReadFrequently: kind === 'gif' })!
    const shoot = async (i: number, samples = o.samples) => {
      if (stop) throw new Error('cancelled')
      await r.render(p, o.comp, Math.min(o.range[0] + i / o.fps + 1e-6, c.dur - 1e-4), { scale: k, samples, bg: !clear })
      if (r.g.gl.isContextLost()) throw new Error('The graphics driver restarted. Close other heavy apps and try a smaller size.')
      x.clearRect(0, 0, W, H)
      if (kind === 'jpeg') {
        x.fillStyle = '#000'
        x.fillRect(0, 0, W, H)
      }
      x.drawImage(cv, 0, 0, W, H)
    }
    const began = performance.now(),
      tell = (i: number) => onProgress(i, total, i / ((performance.now() - began) / 1000), pic)
    try {
      if (kind === 'gif') {
        // look at a spread of frames first, so one set of colors suits them all
        const looks = Math.min(16, total),
          smp: number[] = [],
          each = Math.max(1, Math.floor((W * H * looks) / 50000))
        for (let n = 0; n < looks; n++) {
          await shoot(Math.floor(((n + 0.5) * total) / looks), 1)
          const d = x.getImageData(0, 0, W, H).data
          for (let i = n % each; i < W * H; i += each)
            if (d[i * 4 + 3] > 127) smp.push((d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2])
          await breathe()
        }
        const pal = palette(new Uint32Array(smp.length ? smp : [0]), 255)
        while (pal.length < 2) pal.push([0, 0, 0])
        const g = new GifOut(W, H, pal, clear)
        await put(g.head())
        for (let i = 0; i < total; i++) {
          await shoot(i)
          const cs = (n: number) => Math.round((n * 100) / o.fps)
          for (const b of g.frame(x.getImageData(0, 0, W, H).data, Math.max(2, cs(i + 1) - cs(i)))) await put(b)
          tell(i + 1)
          await breathe()
        }
        await put(new Uint8Array([0x3b]))
      } else {
        const z = new Zip(put),
          ext = kind === 'png' ? 'png' : 'jpg',
          wide = Math.max(4, String(total).length)
        for (let i = 0; i < total; i++) {
          await shoot(i)
          await z.add(
            `frame_${String(i + 1).padStart(wide, '0')}.${ext}`,
            await pic.convertToBlob({ type: 'image/' + kind, quality: 0.94 }),
          )
          tell(i + 1)
        }
        await z.end()
      }
      await writer?.close()
      return writer ? { ok: true } : { ok: true, blob: new Blob(parts, { type: kind === 'gif' ? 'image/gif' : 'application/zip' }) }
    } catch (e) {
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
