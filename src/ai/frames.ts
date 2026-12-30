import { ALL_FORMATS, BlobSource, CustomSource, Input, VideoSampleSink } from 'mediabunny'
import type { Asset } from '../core/types'
import { assetBlob, io } from '../engine/media'

const TURN = (x: OffscreenCanvasRenderingContext2D, src: CanvasImageSource, turn: number, w: number, h: number) => {
  x.save()
  x.clearRect(0, 0, w, h)
  if (turn === 1) {
    x.translate(w, 0)
    x.rotate(Math.PI / 2)
    x.drawImage(src, 0, 0, h, w)
  } else if (turn === 2) {
    x.translate(w, h)
    x.rotate(Math.PI)
    x.drawImage(src, 0, 0, w, h)
  } else if (turn === 3) {
    x.translate(0, h)
    x.rotate(-Math.PI / 2)
    x.drawImage(src, 0, 0, h, w)
  } else x.drawImage(src, 0, 0, w, h)
  x.restore()
}
/** Look at a clip at the given moments, small: the picture's long side is `side`. One frame is in memory at a time, so long clips are fine on a phone. */
export async function lookAt(
  a: Asset,
  times: number[],
  side: number,
  see: (x: OffscreenCanvasRenderingContext2D, w: number, h: number, i: number) => void | boolean | Promise<void | boolean>,
) {
  const k = Math.min(1, side / Math.max(a.w, a.h)),
    w = Math.max(2, Math.round(a.w * k)),
    h = Math.max(2, Math.round(a.h * k)),
    x = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  if (a.kind === 'image') {
    const b = await createImageBitmap(await assetBlob(a))
    x.drawImage(b, 0, 0, w, h)
    b.close()
    for (let i = 0; i < times.length; i++) if ((await see(x, w, h, i)) === false) return
    return
  }
  const blob = io.blobs.get(a.id),
    input = new Input({
      formats: ALL_FORMATS,
      source: blob
        ? new BlobSource(blob)
        : new CustomSource({
            getSize: () => io.files!.size(a.path!),
            read: (s, e) => io.files!.read(a.path!, s, e),
            maxCacheSize: 32 << 20,
          }),
    })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error('That clip has no picture.')
    let i = 0
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times)) {
      if (s) {
        const turn = Math.round(((s as any).rotation ?? 0) / 90) % 4,
          f = s.toVideoFrame()
        s.close()
        TURN(x, f, turn, w, h)
        f.close()
      }
      if ((await see(x, w, h, i++)) === false) return
      if (i % 3 === 0) await new Promise(r => setTimeout(r))
    }
  } finally {
    input.dispose()
  }
}
