import { Renderer } from '../engine/renderer'
import { desktop, download, isIOS, native, safeName } from './platform'
import { usedFonts } from './persist'
import { askPlus, listed, plusHere, plusIn } from '../plus/gate'
import { plusKnown } from '../plus/pack'
import { comp, fail, get, set, toast } from './store'

export type StillKind = 'png' | 'jpeg'

/** Render the frame at the playhead at full size. */
async function renderStill(kind: StillKind, quality = 0.92): Promise<Blob> {
  await usedFonts()
  const s = get(),
    c = comp(),
    cv = new OffscreenCanvas(16, 16),
    r = new Renderer(cv, 4096)
  try {
    await r.render(s.project, s.comp, (c.photo ? 0 : s.time) + 1e-6, { scale: 1, samples: 16 })
    const o = new OffscreenCanvas(c.w, c.h),
      x = o.getContext('2d')!
    if (kind === 'jpeg') {
      x.fillStyle = '#000'
      x.fillRect(0, 0, c.w, c.h)
    }
    x.drawImage(cv, 0, 0, c.w, c.h)
    return await o.convertToBlob({ type: kind === 'png' ? 'image/png' : 'image/jpeg', quality })
  } finally {
    r.dispose()
  }
}

/** Save a picture the way each platform expects: a file dialog, the phone's gallery, or a download. */
export async function saveImage(b: Blob, base: string, kind: StillKind | 'webp' | 'gif'): Promise<string | null> {
  const ext = kind === 'jpeg' ? 'jpg' : kind,
    name = `${safeName(base)}.${ext}`,
    mime = 'image/' + kind
  if (desktop) return desktop.saveFile(name, ext, new Uint8Array(await b.arrayBuffer()))
  if (native) {
    const { id } = await native.save({ name, mime })
    const bytes = new Uint8Array(await b.arrayBuffer()),
      S = 3 << 19
    try {
      for (let i = 0; i < bytes.length; i += S) {
        const part = bytes.subarray(i, i + S)
        let t = ''
        for (let j = 0; j < part.length; j += 8192) t += String.fromCharCode(...part.subarray(j, j + 8192))
        await native.write({ id, data: btoa(t) })
      }
      await native.finish({ id, ok: true })
    } catch (e) {
      await native.finish({ id, ok: false })
      throw e
    }
    return 'Pictures/EditApp'
  }
  // iPhone: the share sheet has "Save Image", which puts it in Photos
  const file = new File([b], name, { type: mime })
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return name
    } catch {
      /* cancelled */ return null
    }
  }
  download(name, b)
  return name
}

/** One call for the export buttons: render, save, say where it went. */
export async function exportStill(kind: StillKind, anyway = false): Promise<void> {
  if (!anyway) {
    const n = plusIn(get().project, get().comp)
    if (n.length) {
      await plusKnown()
      const m = plusIn(get().project, get().comp)
      if (!plusHere() && m.length) return askPlus({ what: 'export', name: listed(m), go: () => void exportStill(kind, true) })
    }
  }
  set({ busy: 'Saving photo…' })
  try {
    const b = await renderStill(kind)
    const where = await saveImage(b, get().project.name + (comp().photo ? '' : ' frame'), kind)
    if (where) toast(native ? 'Saved to your gallery (Pictures › EditApp).' : `Saved ${where.split(/[\\/]/).pop()}`)
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
