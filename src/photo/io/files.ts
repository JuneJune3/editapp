import { desktop, download, isPhone, pickFiles, safeName } from '../../ui/platform'
import { saveImage } from '../../ui/photo'
import type { Doc, RGB } from '../types'
import { act, doc, edit, fail, open, openDoc, ps, pset, say, watch } from '../store'
import { mkDoc, mkLayer, nextName, put, solidPix } from '../doc'
import { Surface } from '../surface'
import { gpu, picture } from '../engine'
import { fromFile, load, toFile } from './keep'
import { cut } from '../gpu'

/** Big pictures are shrunk to what the device can work with. */
export const MAXSIDE = () => Math.min(gpu().g.maxTex, isPhone ? 4096 : 8192),
  MAXAREA = isPhone ? 14e6 : 50e6
export const roomFor = (w: number, h: number) => Math.min(1, MAXSIDE() / Math.max(w, h), Math.sqrt(MAXAREA / (w * h)))
export async function pixels(b: Blob, max = 0): Promise<{ px: Uint8ClampedArray; w: number; h: number; was: [number, number] }> {
  let i: ImageBitmap | HTMLImageElement
  try {
    i = await createImageBitmap(b, { imageOrientation: 'from-image' })
  } catch {
    i = await new Promise<HTMLImageElement>((ok, no) => {
      const m = new Image()
      m.onload = () => ok(m)
      m.onerror = () => no(new Error('That picture can’t be opened. Try a JPG, PNG or WebP.'))
      m.src = URL.createObjectURL(b)
    })
  }
  const W = i.width || 1024,
    H = i.height || 1024,
    k = Math.min(roomFor(W, H), max ? max / Math.max(W, H) : 1),
    w = Math.max(1, Math.round(W * k)),
    h = Math.max(1, Math.round(H * k)),
    c = new OffscreenCanvas(w, h),
    x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(i, 0, 0, w, h)
  if ('close' in i) i.close()
  return { px: x.getImageData(0, 0, w, h).data, w, h, was: [W, H] }
}
const base = (n: string) => n.replace(/\.[^.]+$/, '') || 'Photo'
/** A picture file as a document with one locked background layer. */
export async function docFrom(f: File | Blob, name = 'name' in f ? base(f.name) : 'Photo'): Promise<Doc> {
  const own = await fromFile(f).catch(() => null)
  if (own) return { ...own, id: mkDoc('', 1, 1).id, name }
  if (/\.psd$/i.test((f as File).name ?? '')) {
    const { readLayered } = await import('./layered')
    return readLayered(await f.arrayBuffer(), name)
  }
  const p = await pixels(f)
  if (p.w < p.was[0]) say(`Opened at ${p.w} × ${p.h}, the biggest size this device can edit smoothly.`)
  let solid = true
  for (let i = 3; i < p.px.length; i += 4)
    if (p.px[i] < 255) {
      solid = false
      break
    }
  return mkDoc(name, p.w, p.h, [
    mkLayer({
      name: solid ? 'Background' : 'Layer 1',
      pix: Surface.from(p.px, p.w, p.h),
      lock: solid ? { trans: true, pos: true } : undefined,
    }),
  ])
}
export const TYPES = 'image/*,.heic,.avif,.webp,.editphoto,.psd'
export async function openFiles(fs: File[]) {
  for (const f of fs) {
    pset({ busy: 'Opening' })
    try {
      openDoc(await docFrom(f))
    } catch (e) {
      fail(e)
    } finally {
      pset({ busy: null })
    }
  }
}
export const openPick = async () => openFiles(await pickFiles(TYPES))
export async function openSaved(id: string) {
  if (ps().docs.some(o => o.id === id)) return pset({ cur: id })
  const d = await load(id)
  openDoc(d)
  pset(s => ({ docs: s.docs.map(o => (o.id === d.id ? { ...o, saved: d } : o)) }))
  watch.dirty(null)
}
/** Bring pictures into the open document, each as its own layer, fitted if they're bigger than the page. */
export async function placeFiles(fs: File[], smart = true) {
  for (const f of fs) {
    pset({ busy: 'Placing' })
    try {
      const p = await pixels(f),
        d = doc(),
        k = Math.min(1, d.w / p.w, d.h / p.h),
        w = p.w * k,
        h = p.h * k,
        x = Math.round((d.w - w) / 2),
        y = Math.round((d.h - h) / 2),
        n = base(f.name)
      if (smart) {
        const { redo } = await import('../smart'),
          inside = mkDoc(n, p.w, p.h, [mkLayer({ name: n, pix: Surface.from(p.px, p.w, p.h) })])
        edit('Place', d => {
          const e = { ...d, inner: { ...d.inner, [inside.id]: inside } }
          return put(e, [
            redo(
              mkLayer({
                name: n,
                kind: 'smart',
                smart: { doc: inside.id, quad: [x, y, x + w, y, x + w, y + h, x, y + h], filters: [], fon: true },
              }),
              e,
            ),
          ])
        })
      } else {
        const q = k < 1 ? await pixels(f, Math.max(w, h)) : p
        edit('Place', d => put(d, [mkLayer({ name: n, pix: Surface.from(q.px, q.w, q.h), x, y })]))
      }
    } catch (e) {
      fail(e)
    } finally {
      pset({ busy: null })
    }
  }
}
export const placePick = async (smart = true) => placeFiles(await pickFiles('image/*,.heic,.avif,.webp'), smart)
export function newDoc(name: string, w: number, h: number, bg: RGB | null, dpi = 72) {
  const k = roomFor(w, h)
  w = Math.max(1, Math.round(w * k))
  h = Math.max(1, Math.round(h * k))
  openDoc(
    mkDoc(
      name,
      w,
      h,
      [bg ? mkLayer({ name: 'Background', pix: solidPix(w, h, bg), lock: { trans: true, pos: true } }) : mkLayer({ name: 'Layer 1' })],
      dpi,
    ),
  )
}
export type Kind = 'png' | 'jpeg' | 'webp'
export async function render(kind: Kind, o: { q?: number; scale?: number; bg?: string; d?: Doc } = {}): Promise<Blob> {
  const d = o.d ?? doc(),
    c = picture(d),
    k = o.scale ?? 1,
    w = Math.max(1, Math.round(d.w * k)),
    h = Math.max(1, Math.round(d.h * k))
  let out = c
  if (k !== 1 || kind === 'jpeg') {
    out = new OffscreenCanvas(w, h)
    const x = out.getContext('2d')!
    if (kind === 'jpeg') {
      x.fillStyle = o.bg ?? '#fff'
      x.fillRect(0, 0, w, h)
    }
    x.imageSmoothingQuality = 'high'
    let s = c
    while (s.width > w * 2) {
      const m = new OffscreenCanvas(Math.ceil(s.width / 2), Math.ceil(s.height / 2))
      m.getContext('2d')!.drawImage(s, 0, 0, m.width, m.height)
      s = m
    }
    x.drawImage(s, 0, 0, w, h)
  }
  return out.convertToBlob({ type: 'image/' + kind, quality: o.q ?? 0.92 })
}
export async function exportAs(kind: Kind, o: Parameters<typeof render>[1] = {}) {
  pset({ busy: 'Saving' })
  try {
    const b = await render(kind, o),
      w = await saveImage(b, doc().name, kind)
    if (w) say(w.startsWith('Pictures/') ? 'Saved to your gallery.' : 'Saved ' + w.split(/[\\/]/).pop())
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
export async function saveFile() {
  const d = open()!.of ? doc() : doc()
  pset({ busy: 'Saving' })
  try {
    const b = await toFile(d),
      n = safeName(d.name) + '.editphoto'
    if (desktop) {
      const p = await desktop.saveFile(n, 'editphoto', new Uint8Array(await b.arrayBuffer()))
      if (p) say('Saved ' + p.split(/[\\/]/).pop())
    } else download(n, b)
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
/** Hand the finished picture to the video editor as a new project. */
export async function toVideo() {
  pset({ busy: 'Getting it ready' })
  try {
    const d = doc(),
      b = await render('png'),
      f = new File([b], safeName(d.name) + '.png', { type: 'image/png' }),
      [{ mkProject }, lib, S, K] = await Promise.all([
        import('../../core/factory'),
        import('../../ui/library'),
        import('../../ui/store'),
        import('./keep'),
      ])
    await K.flush()
    const e = (x: number) => Math.max(2, Math.round(x / 2) * 2),
      k = Math.min(1, 1920 / Math.max(d.w, d.h))
    lib.openNew(mkProject(d.name, { name: d.name, w: e(d.w * k), h: e(d.h * k), fps: 30, dur: 5, work: [0, 5] }))
    await S.importMedia([f], true)
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
  }
}
export { act, cut, nextName }
