import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { io } from '../engine/media'
import { preview } from './playback'
import { desktop, getData, idb, setData } from './platform'
import { fail, get, loadProject, set, toast, useS } from './store'

/** Projects kept inside the app and saved as you work. Both layouts share them. */
export interface Item { id: string; name: string; at: number; dur: number; w: number; h: number; thumb?: string }
let changed = new Set<() => void>()
export const onLibrary = (f: () => void) => { changed.add(f); return () => { changed.delete(f) } }
const ping = () => changed.forEach(f => f())
export const list = async () => (await getData<Item[]>('library', [])).sort((a, b) => b.at - a.at)
let chain: Promise<unknown> = Promise.resolve()
/** Index changes run one after another so two saves can't overwrite each other. */
const index = (f: (l: Item[]) => Item[]) => { const r = chain.then(async () => { await setData('library', f(await getData<Item[]>('library', []))); ping() }); chain = r.catch(() => {}); return r }

export async function putMedia(id: string, b: Blob) { if (!desktop) await idb('media', 'readwrite', s => s.put(b, id)) }
async function pullMedia(p: Project) { if (desktop) return; for (const id of Object.keys(p.assets)) if (!io.blobs.has(id)) { const b = await idb<Blob | undefined>('media', 'readonly', s => s.get(id)).catch(() => undefined); if (b) io.blobs.set(id, b) } }

async function shot(): Promise<string | undefined> {
  const v = preview.view; if (!v || v.width < 2) return
  const k = 240 / Math.max(v.width, v.height), c = document.createElement('canvas'); c.width = Math.max(1, v.width * k); c.height = Math.max(1, v.height * k)
  const x = c.getContext('2d')!; x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(v, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7)
}
export async function saveLib(p = get().project) {
  const id = get().lib; if (!id) return
  const c = p.comps[p.order[0]], thumb = await shot().catch(() => undefined)
  await setData('proj-' + id, p)
  await index(l => { const old = l.find(x => x.id === id); return [{ id, name: p.name, at: Date.now(), dur: c.dur, w: c.w, h: c.h, thumb: thumb ?? old?.thumb }, ...l.filter(x => x.id !== id)] })
  if (get().lib === id && get().project === p) set({ saved: p })
}
/** Start keeping a project in the library. */
export function openNew(p: Project) { loadProject(p, null); set({ lib: p.id }); void saveLib(p); if (!desktop) void navigator.storage?.persist?.().catch(() => {}) }
export async function openLib(id: string) {
  const p = await getData<Project | null>('proj-' + id, null); if (!p?.comps) return toast('That project can’t be opened', true)
  await pullMedia(p); loadProject(p, null); set({ lib: id }); return true
}
export const rename = async (id: string, name: string) => { const p = await getData<Project | null>('proj-' + id, null); if (p) { p.name = name; await setData('proj-' + id, p); await index(l => l.map(x => x.id === id ? { ...x, name } : x)) } }
export async function duplicate(id: string) { const p = await getData<Project | null>('proj-' + id, null); if (!p) return; const n = uid('p'); p.id = n; p.name += ' copy'; await setData('proj-' + n, p); await index(l => { const o = l.find(x => x.id === id)!; return [{ ...o, id: n, name: p.name, at: Date.now() }, ...l] }) }
export async function remove(id: string) {
  await setData('proj-' + id, null); await index(l => l.filter(x => x.id !== id))
  if (desktop) return
  const used = new Set<string>(); for (const i of await list()) { const p = await getData<Project | null>('proj-' + i.id, null); for (const a of Object.keys(p?.assets ?? {})) used.add(a) }
  const rec = await getData<{ project: Project } | null>('recovery', null); for (const a of Object.keys(rec?.project?.assets ?? {})) used.add(a)
  for (const k of await idb<IDBValidKey[]>('media', 'readonly', s => s.getAllKeys())) if (!used.has(String(k))) { await idb('media', 'readwrite', s => s.delete(k)); io.blobs.delete(String(k)) }
}
let timer: ReturnType<typeof setTimeout> | undefined
export const flush = async () => { clearTimeout(timer); const s = get(); if (s.lib && s.project !== s.saved) await saveLib().catch(fail) }
export function startLibrary() {
  useS.subscribe((s, p) => { if (s.project !== p.project && s.view === 'edit' && s.lib) { clearTimeout(timer); timer = setTimeout(() => void flush(), 900) } })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { preview.pause(); void flush() } }); addEventListener('pagehide', () => void flush())
}
