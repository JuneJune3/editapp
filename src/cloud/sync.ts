import { create } from 'zustand'
import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { setting, useSettings } from '../account/settings'
import { getMedia, hooks, list, onLibrary, patchItem, putItem, remove, type Item } from '../ui/library'
import { getData } from '../ui/platform'
import { get, loadProject, set as setS, takeOps, toast, useS } from '../ui/store'
import { bare, dress } from './bare'
import { online, plain, whenBack } from './net'
import { diff, print } from './ops'
import { DEVICE } from './room'
import { me, supa, useAcc } from './supa'

/**
 * Your projects on every device you sign in on. The edit is kept in your account; the clips are not.
 * Nothing is ever thrown away: when two devices changed the same project, both versions are kept.
 */
interface Far {
  id: string
  name: string
  thumb: string | null
  w: number
  h: number
  dur: number
  device: string
  rev: number
  saved_at: string
  gone_at: string | null
}
interface Y {
  far: Far[]
  ready: boolean
  busy: boolean
  note: string
}
export const useSync = create<Y>(() => ({ far: [], ready: false, busy: false, note: '' }))
export const syncing = () => !!me() && setting('sync')

const marks = new WeakMap<Project, string>()
const mark = (p: Project) => {
  let m = marks.get(p)
  if (!m) {
    m = print(bare(p))
    marks.set(p, m)
  }
  return m
}
/** A project that belongs to someone else's account on this device is left alone. */
const ours = (i: Item) => !i.sync || i.sync.who === me()?.id
/** Open in the editor right now. On the home screen the last project is still in memory, but the saved copy is the one that counts. */
const live = (id: string) => get().view === 'edit' && get().lib === id
const latest = async (id: string) => (live(id) ? get().project : getData<Project | null>('proj-' + id, null))

let chain: Promise<unknown> = Promise.resolve()
const oneByOne = <T>(f: () => Promise<T>): Promise<T> => {
  const r = chain.then(f)
  chain = r.catch(() => {})
  return r
}

/** Put a project in the account. Gives back false when another device got there first. */
async function send(id: string, force = false): Promise<boolean> {
  const it = (await list()).find(x => x.id === id)
  if (!it || it.room || !ours(it)) return true
  const p = await latest(id)
  if (!p?.comps) return true
  const m = mark(p)
  if (!force && it.sync?.mark === m) return true
  const thumb = it.thumb && it.thumb.length < 80_000 ? it.thumb : null,
    c = p.comps[p.order[0]]
  const { data, error } = await supa().rpc('save_project', {
    pid: id,
    pname: p.name,
    pdoc: bare(p),
    pthumb: thumb,
    pw: c.w,
    ph: c.h,
    pdur: c.dur,
    pdevice: DEVICE,
    base: force ? null : (it.sync?.rev ?? 0),
  })
  if (error) throw plain(error)
  const r = (data as { rev: number; clash: boolean }[])[0]
  if (r.clash) return false
  await patchItem(id, { sync: { who: me()!.id, rev: Number(r.rev), mark: m } })
  return true
}
async function read(id: string): Promise<{ doc: Project; rev: number } | null> {
  const { data, error } = await supa().from('projects').select('doc, rev').eq('id', id).maybeSingle()
  if (error) throw plain(error)
  return data ? { doc: data.doc as Project, rev: Number(data.rev) } : null
}

export const farDoc = async (id: string) => (await read(id))?.doc ?? null

/** Compare this device with the account and bring both up to date. */
export function syncNow(): Promise<void> {
  return oneByOne(async () => {
    if (!syncing() || !online()) return
    useSync.setState({ busy: true })
    try {
      const { data, error } = await supa()
        .from('projects')
        .select('id, name, thumb, w, h, dur, device, rev, saved_at, gone_at')
        .order('saved_at', { ascending: false })
        .limit(300)
      if (error) throw plain(error)
      const far = (data ?? []) as Far[]
      useSync.setState({ far, ready: true, note: '' })
      const near = new Map((await list()).map(i => [i.id, i]))
      for (const f of far) {
        const it = near.get(f.id)
        if (!it || it.room || !ours(it) || Number(f.rev) === it.sync?.rev) continue
        const p = await latest(f.id)
        if (!p?.comps) continue
        const touched = !it.sync || it.sync.mark !== mark(p)
        if (f.gone_at) {
          if (touched) await send(f.id, true)
          else if (!live(f.id)) await remove(f.id, false)
          continue
        }
        const r = await read(f.id)
        if (!r?.doc?.comps) continue
        if (touched && mark(p) !== mark(r.doc)) {
          // both changed: the one here stays as it is, the other becomes a project of its own
          const n = uid('p'),
            other: Project = { ...r.doc, id: n, name: `${r.doc.name} (from ${f.device || 'another device'})` }
          await putItem(other, { thumb: f.thumb ?? undefined, at: +new Date(f.saved_at), sync: undefined, room: undefined })
          await patchItem(f.id, { sync: { who: me()!.id, rev: r.rev, mark: '' } })
          await send(f.id)
          toast(`“${f.name}” was also changed on your ${f.device || 'other device'}. Both versions are in your projects.`)
          continue
        }
        const next = dress(r.doc, p)
        if (live(f.id)) {
          takeOps(diff(bare(get().project), bare(next)))
          toast(`Updated with your changes from ${f.device || 'your other device'}.`)
        }
        await putItem(live(f.id) ? get().project : next, {
          name: next.name,
          thumb: f.thumb ?? undefined,
          at: +new Date(f.saved_at),
          sync: { who: me()!.id, rev: r.rev, mark: mark(next) },
        })
      }
      for (const it of near.values())
        if (!it.room && ours(it) && !far.some(f => f.id === it.id))
          await send(it.id, !it.sync).catch(e => useSync.setState({ note: (e as Error).message }))
      for (const it of await list())
        if (!it.room && it.sync && ours(it)) {
          const p = await latest(it.id)
          if (p?.comps && it.sync.mark !== mark(p) && far.some(f => f.id === it.id && !f.gone_at)) await send(it.id).catch(() => false)
        }
    } catch (e) {
      useSync.setState({ note: (e as Error).message })
    } finally {
      useSync.setState({ busy: false })
    }
  })
}

/** Open a project that so far only lives in the account. */
export async function openFar(id: string): Promise<void> {
  const r = await read(id)
  if (!r?.doc?.comps) throw new Error('That project can’t be opened.')
  const p = dress(r.doc, await latest(id)),
    f = useSync.getState().far.find(x => x.id === id)
  await getMedia(p)
  await putItem(p, { thumb: f?.thumb ?? undefined, sync: { who: me()!.id, rev: r.rev, mark: mark(p) } })
  loadProject(p, null)
  setS({ lib: p.id })
}
export async function dropFar(id: string, back = false) {
  const { error } = await supa().rpc('drop_project', { pid: id, back })
  if (error) throw plain(error)
  useSync.setState(s => ({ far: s.far.map(f => (f.id === id ? { ...f, gone_at: back ? null : new Date().toISOString() } : f)) }))
}

/** Everything there is to open: what's on this device, and what's only in the account. */
export interface Shown extends Item {
  where: 'here' | 'both' | 'account'
  device?: string
}
export async function everything(): Promise<Shown[]> {
  const near = await list(),
    far = syncing() ? useSync.getState().far.filter(f => !f.gone_at) : []
  return [
    ...near.map(i => ({ ...i, where: i.sync && ours(i) && syncing() ? ('both' as const) : ('here' as const) })),
    ...far
      .filter(f => !near.some(i => i.id === f.id))
      .map(f => ({
        id: f.id,
        name: f.name,
        at: +new Date(f.saved_at),
        dur: f.dur,
        w: f.w,
        h: f.h,
        thumb: f.thumb ?? undefined,
        where: 'account' as const,
        device: f.device,
      })),
  ].sort((a, b) => b.at - a.at)
}
export const onProjects = (f: () => void) => {
  const a = onLibrary(f),
    b = useSync.subscribe((x, y) => {
      if (x.far !== y.far) f()
    }),
    c = useAcc.subscribe((x, y) => {
      if (x.me?.id !== y.me?.id) f()
    })
  return () => {
    a()
    b()
    c()
  }
}

let timer: ReturnType<typeof setTimeout> | undefined,
  looked = 0
export function startSync() {
  const soon = new Set<string>()
  hooks.saved = id => {
    if (!syncing()) return
    soon.add(id)
    clearTimeout(timer)
    timer = setTimeout(() => {
      const ids = [...soon]
      soon.clear()
      if (online())
        void oneByOne(async () => {
          let clash = false
          for (const i of ids)
            if (
              !(await send(i).catch(e => {
                useSync.setState({ note: (e as Error).message })
                return true
              }))
            )
              clash = true
          return clash
        }).then(clash => {
          if (clash) void syncNow()
        })
    }, 3500)
  }
  hooks.gone = it => {
    if (syncing() && it.sync && ours(it)) void dropFar(it.id).catch(() => {})
  }
  const look = (force = false) => {
    if (!syncing() || (!force && Date.now() - looked < 15_000)) return
    looked = Date.now()
    void syncNow()
  }
  useAcc.subscribe((a, b) => {
    if (a.me?.id !== b.me?.id) {
      if (!a.me) useSync.setState({ far: [], ready: false, note: '' })
      else look(true)
    }
  })
  useSettings.subscribe((a, b) => {
    if (a.sync && !b.sync) look(true)
  })
  useS.subscribe((a, b) => {
    if (a.view === 'home' && b.view === 'edit') setTimeout(() => look(true), 1200)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') look()
  })
  addEventListener('focus', () => look())
  whenBack(() => look(true))
  setInterval(() => {
    if (document.visibilityState === 'visible') look()
  }, 90_000)
  if (me()) look(true)
}
