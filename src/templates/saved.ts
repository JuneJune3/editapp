import type { Project } from '../core/types'
import { getData, setData } from '../ui/platform'
import type { Template } from './api'

/** Templates kept on this device: ones saved to use without a connection, and your own that you didn't share (their id starts with `m-`). */
export const isOwn = (id: string) => id.startsWith('m-')
export interface Saved {
  t: Template
  at: number
}
export const savedTemplates = async () => (await getData<Saved[]>('templates-saved', [])).sort((a, b) => b.at - a.at)
export const savedDoc = (id: string) => getData<Project | null>('template-' + id, null)
const small = async (url: string | null): Promise<string | null> => {
  if (!url) return null
  try {
    const b = await (await fetch(url)).blob(),
      i = await createImageBitmap(b),
      k = Math.min(1, 320 / Math.max(i.width, i.height)),
      c = document.createElement('canvas')
    c.width = Math.max(1, i.width * k)
    c.height = Math.max(1, i.height * k)
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height)
    i.close()
    return c.toDataURL('image/jpeg', 0.75)
  } catch {
    return null
  }
}
const asUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as string)
    r.onerror = () => no(r.error)
    r.readAsDataURL(b)
  })
export async function keepTemplate(t: Template, doc: Project, cover?: Blob): Promise<Template> {
  const all = await savedTemplates()
  if (all.length >= 60 && !all.some(s => s.t.id === t.id)) throw new Error('You have 60 saved templates. Remove one first.')
  const thumb = cover ? await asUrl(cover) : await small(t.thumb)
  const kept = { ...t, thumb, preview: null }
  await setData('template-' + t.id, doc)
  await setData('templates-saved', [{ t: kept, at: Date.now() }, ...all.filter(s => s.t.id !== t.id)])
  return kept
}
export async function forgetTemplate(id: string) {
  await setData(
    'templates-saved',
    (await savedTemplates()).filter(s => s.t.id !== id),
  )
  await setData('template-' + id, null)
}
