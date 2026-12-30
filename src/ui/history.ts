import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { print } from '../cloud/ops'
import { getData, setData } from './platform'
import { edit, get, toast, useS } from './store'
import { shot } from './library'

/** Earlier copies of a project, kept on this device while you work, so nothing is ever lost for good. */
export interface Version {
  id: string
  at: number
  why: string
  layers: number
  mark: string
  thumb?: string
}
const list = (pid: string) => 'hist-' + pid,
  item = (pid: string, id: string) => `snap-${pid}-${id}`

export const versions = async (pid = get().project.id) => (await getData<Version[]>(list(pid), [])).sort((a, b) => b.at - a.at)

/** Which copies to keep: everything from the last hour, then one an hour for a day, then one a day for a month. */
function thin(all: Version[], now: number): Version[] {
  const out: Version[] = [],
    used = new Set<string>()
  for (const v of [...all].sort((a, b) => b.at - a.at)) {
    const age = (now - v.at) / 36e5,
      slot = age < 1 ? v.id : age < 24 ? 'h' + Math.floor(v.at / 36e5) : age < 24 * 31 ? 'd' + Math.floor(v.at / 864e5) : null
    if (!slot || used.has(slot)) continue
    used.add(slot)
    out.push(v)
  }
  return out.slice(0, 40)
}

let chain: Promise<unknown> = Promise.resolve()
/** Keep a copy. Does nothing when the project is the same as the last one kept. */
export function keepVersion(why: string, p = get().project): Promise<void> {
  const run = chain.then(async () => {
    const all = await getData<Version[]>(list(p.id), []),
      mark = print({ c: p.comps, a: Object.keys(p.assets), n: p.name })
    if (all.some(v => v.mark === mark)) return
    const v: Version = {
      id: uid('v'),
      at: Date.now(),
      why,
      layers: Object.values(p.comps).reduce((n, c) => n + c.layers.length, 0),
      mark,
      thumb: get().project === p && get().view === 'edit' ? await shot(120).catch(() => undefined) : undefined,
    }
    await setData(item(p.id, v.id), p)
    const keep = thin([v, ...all], Date.now()),
      gone = all.filter(x => !keep.some(k => k.id === x.id))
    await setData(list(p.id), keep)
    for (const g of gone) await setData(item(p.id, g.id), null)
  })
  chain = run.catch(() => {})
  return run
}
export const readVersion = (pid: string, id: string) => getData<Project | null>(item(pid, id), null)

/** Go back to an earlier copy. It's an ordinary edit: it can be undone, and co-editors get it too. */
export async function restoreVersion(v: Version): Promise<boolean> {
  const now = get().project,
    old = await readVersion(now.id, v.id)
  if (!old?.comps) {
    toast('That copy can’t be opened.', true)
    return false
  }
  await keepVersion('Before going back')
  edit('Go back to an earlier version', p => {
    p.name = old.name
    p.comps = JSON.parse(JSON.stringify(old.comps))
    p.order = [...old.order]
    // clips added since stay in the project, so nothing has to be found again
    p.assets = { ...JSON.parse(JSON.stringify(old.assets)), ...p.assets }
  })
  const s = get()
  if (!s.project.comps[s.comp]) useS.setState({ comp: s.project.order[0], open: [s.project.order[0]], sel: [] })
  return true
}
export async function forgetVersions(pid: string) {
  for (const v of await versions(pid)) await setData(item(pid, v.id), null)
  await setData(list(pid), null)
}

let timer: ReturnType<typeof setInterval> | undefined,
  last: Project | null = null
/** While a project is open and changing, keep a copy every few minutes. */
export function startVersions(every = 3 * 60e3) {
  clearInterval(timer)
  timer = setInterval(() => {
    const s = get()
    if (s.view === 'edit' && s.project !== last && Object.values(s.project.comps).some(c => c.layers.length)) {
      last = s.project
      void keepVersion('Saved while you worked').catch(() => {})
    }
  }, every)
  useS.subscribe((s, p) => {
    if (
      s.view === 'edit' &&
      (p.view !== 'edit' || s.project.id !== p.project.id) &&
      Object.values(s.project.comps).some(c => c.layers.length)
    ) {
      last = s.project
      void keepVersion('When you opened it', s.project).catch(() => {})
    }
  })
}
