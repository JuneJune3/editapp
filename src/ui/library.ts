import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { io } from '../engine/media'
import { preview } from './playback'
import { desktop, getData, idb, setData } from './platform'
import { fail, get, loadProject, set, toast, useS } from './store'
import { forgetVersions, readVersion, versions } from './history'

/** Projects kept inside the app and saved as you work. Both layouts share them. */
export interface Item {
  id: string
  name: string
  at: number
  dur: number
  w: number
  h: number
  thumb?: string
  /** a picture from the photo editor, kept by photo/io/keep */
  photo?: boolean
  /** a song from the audio studio, kept by studio/keep */
  song?: boolean
  /** set while the project is shared: the lobby it belongs to */
  room?: { id: string; name: string; code: string; owner: string }
  /** the copy in the person's account this one matches: which version, and what it looked like */
  sync?: { who: string; rev: number; mark: string }
}
const changed = new Set<() => void>()
export const onLibrary = (f: () => void) => {
  changed.add(f)
  return () => {
    changed.delete(f)
  }
}
const ping = () => changed.forEach(f => f())
export const list = async () => (await getData<Item[]>('library', [])).sort((a, b) => b.at - a.at)
let chain: Promise<unknown> = Promise.resolve()
/** Index changes run one after another so two saves can't overwrite each other. */
const index = (f: (l: Item[]) => Item[]) => {
  const r = chain.then(async () => {
    await setData('library', f(await getData<Item[]>('library', [])))
    ping()
  })
  chain = r.catch(() => {})
  return r
}

/** Load the clips this device keeps for a project. The desktop reads files where they are, and only keeps the ones the app made itself, like cut-outs and sounds. */
export async function getMedia(p: Project) {
  for (const [id, a] of Object.entries(p.assets))
    if (!io.blobs.has(id) && !(desktop && a.path)) {
      const b = await idb<Blob | undefined>('media', 'readonly', s => s.get(id)).catch(() => undefined)
      if (b) io.blobs.set(id, b)
    }
}

export async function shot(size = 240): Promise<string | undefined> {
  const v = preview.view
  if (!v || v.width < 2) return
  const k = size / Math.max(v.width, v.height),
    c = document.createElement('canvas')
  c.width = Math.max(1, v.width * k)
  c.height = Math.max(1, v.height * k)
  const x = c.getContext('2d')!
  x.fillStyle = '#000'
  x.fillRect(0, 0, c.width, c.height)
  x.drawImage(v, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.7)
}
export async function saveLib(p = get().project) {
  const id = get().lib
  if (!id) return
  const c = p.comps[p.order[0]],
    thumb = c.cover?.pic ?? (await shot().catch(() => undefined))
  await setData('proj-' + id, p)
  await index(l => {
    const old = l.find(x => x.id === id)
    return [
      { ...old, id, name: p.name, at: Date.now(), dur: c.dur, w: c.w, h: c.h, thumb: thumb ?? old?.thumb },
      ...l.filter(x => x.id !== id),
    ]
  })
  if (get().lib === id && get().project === p) set({ saved: p })
  hooks.saved?.(id)
}
export const patchItem = (id: string, v: Partial<Item>) => index(l => l.map(x => (x.id === id ? { ...x, ...v } : x)))
/** Store a project that came from somewhere else, without opening it. */
export async function putItem(p: Project, v: Partial<Item>) {
  await setData('proj-' + p.id, p)
  const c = p.comps[p.order[0]]
  await index(l => [
    { id: p.id, name: p.name, at: Date.now(), dur: c.dur, w: c.w, h: c.h, ...l.find(x => x.id === p.id), ...v },
    ...l.filter(x => x.id !== p.id),
  ])
}
/** Put a photo at the front of the list. */
export const note = (i: Item) =>
  index(l => {
    const o = l.find(x => x.id === i.id)
    return [{ ...o, ...i, thumb: i.thumb ?? o?.thumb }, ...l.filter(x => x.id !== i.id)]
  })
/** Photos and songs are kept their own way. */
const keeper = (
  i?: Item,
): Promise<{
  forget(id: string): Promise<void>
  twin(id: string, to: string, name: string): Promise<void>
  rename(id: string, name: string): Promise<void>
}> | null => (i?.photo ? import('../photo/io/keep') : i?.song ? import('../studio/keep') : null)
const isPhoto = async (id: string) => keeper((await list()).find(x => x.id === id))
/** Told about every save and delete, so the account copy can follow. */
export const hooks: { saved: ((id: string) => void) | null; gone: ((i: Item) => void) | null } = { saved: null, gone: null }
/** Remember (or forget) that a project is shared. */
export const linkLib = (id: string, room: Item['room'] | null) =>
  index(l => l.map(x => (x.id === id ? { ...x, room: room ?? undefined } : x)))
/** Start keeping a project in the library. */
export function openNew(p: Project) {
  loadProject(p, null)
  set({ lib: p.id })
  void saveLib(p)
  if (!desktop) void navigator.storage?.persist?.().catch(() => {})
}
export async function openLib(id: string) {
  const old = (await bin()).find(x => x.id === id)
  if (old && !(await list()).some(x => x.id === id)) {
    await bringBack(id)
    toast(`“${old.name}” was deleted, so it’s back in your projects.`)
  }
  const it = (await list()).find(x => x.id === id)
  if (it?.photo) {
    await (await import('../photo/start')).openPhoto(id)
    return true
  }
  if (it?.song) {
    await (await import('../studio/keep')).openKept(id)
    return true
  }
  const p = await getData<Project | null>('proj-' + id, null)
  if (!p?.comps) return toast('That project can’t be opened', true)
  await getMedia(p)
  loadProject(p, null)
  set({ lib: id })
  if (it?.room) void import('../cloud/room').then(r => r.resume(it.room!)).catch(console.warn)
  return true
}
export const rename = async (id: string, name: string) => {
  const k = await isPhoto(id)
  if (k) {
    await k.rename(id, name)
    return void (await index(l => l.map(x => (x.id === id ? { ...x, name } : x))))
  }
  const p = await getData<Project | null>('proj-' + id, null)
  if (p) {
    p.name = name
    await setData('proj-' + id, p)
    await index(l => l.map(x => (x.id === id ? { ...x, name } : x)))
    hooks.saved?.(id)
  }
}
export async function duplicate(id: string) {
  const k = await isPhoto(id)
  if (k) {
    const it = (await list()).find(x => x.id === id)!
    return void (await k.twin(id, uid(it.song ? 's' : 'f'), it.name + ' copy'))
  }
  const p = await getData<Project | null>('proj-' + id, null)
  if (!p) return
  const n = uid('p')
  p.id = n
  p.name += ' copy'
  await setData('proj-' + n, p)
  await index(l => {
    const o = l.find(x => x.id === id)!
    return [{ ...o, id: n, name: p.name, at: Date.now(), room: undefined, sync: undefined }, ...l]
  })
  hooks.saved?.(n)
}
/** How long a deleted project can still be brought back on this device. */
export const KEEP_DAYS = 30
export type Gone = Item & { gone: number }
export const bin = async () => (await getData<Gone[]>('bin', [])).sort((a, b) => b.gone - a.gone)
/** Deleting moves a project out of sight. Nothing is erased until the time is up or someone empties it. */
export async function remove(id: string, everywhere = true) {
  const it = (await list()).find(x => x.id === id)
  if (!it) return
  await setData('bin', [{ ...it, room: undefined, sync: undefined, gone: Date.now() }, ...(await bin()).filter(x => x.id !== id)])
  await index(l => l.filter(x => x.id !== id))
  if (everywhere && !it.photo && !it.song) hooks.gone?.(it)
}
export async function bringBack(id: string) {
  const g = (await bin()).find(x => x.id === id)
  if (!g) return
  const { gone, ...it } = g
  void gone
  await index(l => [{ ...it, at: Date.now() }, ...l.filter(x => x.id !== id)])
  await setData(
    'bin',
    (await bin()).filter(x => x.id !== id),
  )
  hooks.saved?.(id)
  ping()
}
/** Erase deleted projects for good: the ones given, or all whose time is up. */
export async function erase(ids?: string[]) {
  const all = await bin(),
    out = all.filter(g => (ids ? ids.includes(g.id) : Date.now() - g.gone > KEEP_DAYS * 864e5))
  if (!out.length) return
  await setData(
    'bin',
    all.filter(g => !out.includes(g)),
  )
  const near = new Set((await list()).map(i => i.id))
  for (const g of out) {
    if (near.has(g.id)) continue
    const k = keeper(g)
    if (k) await (await k).forget(g.id)
    else {
      await setData('proj-' + g.id, null)
      await forgetVersions(g.id)
    }
  }
  ping()
  await sweep()
}
/** Clips no project needs any more. */
async function sweep() {
  if (desktop) return
  const used = new Set<string>()
  for (const i of [...(await list()), ...(await bin())]) {
    const p = await getData<Project | null>('proj-' + i.id, null)
    for (const a of Object.keys(p?.assets ?? {})) used.add(a)
  }
  for (const i of [...(await list()), ...(await bin())])
    for (const v of await versions(i.id)) {
      const p = await readVersion(i.id, v.id)
      for (const a of Object.keys(p?.assets ?? {})) used.add(a)
    }
  const rec = await getData<{ project: Project } | null>('recovery', null)
  for (const a of Object.keys(rec?.project?.assets ?? {})) used.add(a)
  for (const k of await idb<IDBValidKey[]>('media', 'readonly', s => s.getAllKeys()))
    if (!used.has(String(k)) && !/^(study|later|ph|snd)-/.test(String(k))) {
      await idb('media', 'readwrite', s => s.delete(k))
      io.blobs.delete(String(k))
    }
}
let timer: ReturnType<typeof setTimeout> | undefined
export const flush = async () => {
  clearTimeout(timer)
  const s = get()
  if (s.lib && s.project !== s.saved) await saveLib().catch(fail)
}
export function startLibrary() {
  setTimeout(() => void erase().catch(console.warn), 20_000)
  useS.subscribe((s, p) => {
    if (s.project !== p.project && s.view === 'edit' && s.lib) {
      clearTimeout(timer)
      timer = setTimeout(() => void flush(), 900)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      preview.pause()
      void flush()
    }
  })
  addEventListener('pagehide', () => void flush())
}
