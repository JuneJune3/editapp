import { create } from 'zustand'
import { uid } from '../core/anim'
import { layerFromAsset, pr } from '../core/factory'
import type { Asset, Comp, Layer, Project } from '../core/types'
import { getData, idb, setData } from '../ui/platform'

/** Your look, set once: colors, a caption style and a logo. New clips and captions use it by themselves. */
export interface Brand {
  colors: number[][]
  look: string
  logo: { name: string; w: number; h: number } | null
  corner: 'tl' | 'tr' | 'bl' | 'br'
  size: number
}
const NONE: Brand = { colors: [], look: '', logo: null, corner: 'tr', size: 14 },
  FILE = 'later-brand-logo'
export const useBrand = create<{ b: Brand; ready: boolean }>(() => ({ b: NONE, ready: false }))
export async function loadBrand(): Promise<Brand> {
  if (!useBrand.getState().ready) useBrand.setState({ b: { ...NONE, ...(await getData<Partial<Brand>>('brand', {})) }, ready: true })
  return useBrand.getState().b
}
export function setBrand(v: Partial<Brand>) {
  const b = { ...useBrand.getState().b, ...v }
  useBrand.setState({ b })
  void setData('brand', b)
}
export const logoFile = () => idb<Blob | undefined>('media', 'readonly', s => s.get(FILE)).catch(() => undefined)
/** Keep the logo small: it's never shown big, and every project carries a copy. */
export async function setLogo(f: File | null) {
  if (!f) {
    await idb('media', 'readwrite', s => s.delete(FILE))
    return setBrand({ logo: null })
  }
  const p = await createImageBitmap(f).catch(() => {
      throw new Error('That isn’t a picture this device can open.')
    }),
    k = Math.min(1, 512 / Math.max(p.width, p.height)),
    w = Math.max(1, Math.round(p.width * k)),
    h = Math.max(1, Math.round(p.height * k)),
    c = new OffscreenCanvas(w, h)
  c.getContext('2d')!.drawImage(p, 0, 0, w, h)
  p.close()
  const b = await c.convertToBlob({ type: 'image/png' })
  await idb('media', 'readwrite', s => s.put(b, FILE))
  setBrand({ logo: { name: f.name, w, h } })
}
/** What to put on a new clip. The logo joins the project once, however many clips use it. */
export async function brandLayers(b: Brand): Promise<((p: Project, c: Comp) => Layer[]) | null> {
  if (!b.logo) return null
  const f = await logoFile()
  if (!f) return null
  const { importFile } = await import('../ui/addfile'),
    id = await importFile(new File([f], 'Logo.png', { type: 'image/png' }))
  if (!id) return null
  return (p, c) => {
    const a = p.assets[id] as Asset | undefined
    if (!a) return []
    const l = layerFromAsset(a, c, 0),
      w = (Math.min(c.w, c.h) * b.size) / 100,
      k = (w / a.w) * 100,
      m = Math.min(c.w, c.h) * 0.05,
      H = (w * a.h) / a.w
    l.id = uid('l')
    l.name = 'Logo'
    l.out = c.dur
    l.p.scale = pr([k, k, 100])
    l.p.opacity = pr(90)
    l.p.pos = pr([b.corner[1] === 'l' ? m + w / 2 : c.w - m - w / 2, b.corner[0] === 't' ? m + H / 2 : c.h - m - H / 2, 0])
    return [l]
  }
}
