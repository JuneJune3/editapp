import { assetBlob, available } from '../engine/media'
import type { Asset } from '../core/types'

const urls = new Map<string, Promise<string>>()
/** A small picture of a photo or of a video's first moment, as a link an <img> can show. Empty when there is none. */
export function assetUrl(a: Asset): Promise<string> {
  if (!available(a)) return Promise.resolve('')
  let u = urls.get(a.id)
  if (!u) {
    u = make(a).catch(() => '')
    urls.set(a.id, u)
  }
  return u
}
async function make(a: Asset): Promise<string> {
  let b: ImageBitmap | HTMLVideoElement,
    link = ''
  if (a.kind === 'image') b = await createImageBitmap(await assetBlob(a))
  else {
    // a big file on a computer isn't read whole for a tiny picture
    if (a.bytes > 300 << 20) return ''
    link = URL.createObjectURL(await assetBlob(a))
    const v = document.createElement('video')
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    v.src = link
    await new Promise<void>((ok, no) => {
      v.onloadeddata = () => ok()
      v.onerror = () => no(new Error('video'))
      setTimeout(() => no(new Error('slow')), 6000)
    })
    b = v
  }
  const w = b instanceof HTMLVideoElement ? b.videoWidth : b.width,
    h = b instanceof HTMLVideoElement ? b.videoHeight : b.height,
    k = 96 / Math.min(w, h),
    c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k))
  c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height)
  if (link) URL.revokeObjectURL(link)
  if ('close' in b) b.close()
  return URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }))
}
