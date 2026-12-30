import { create } from 'zustand'
import { getData, idb, setData } from '../ui/platform'

/** Your clips: finished videos kept on this device, and when each one posts. The edit it came from stays in its project. */
export interface Clip {
  id: string
  /** the edit it was made from, and the project that's in */
  comp: string
  project?: string
  from: string
  title: string
  caption: string
  made: string
  /** the AI's guess at how strong it is, 1 to 99, and why */
  score?: number
  why?: string
  w: number
  h: number
  dur: number
  /** size of the finished video; 0 until it's made */
  bytes: number
  thumb?: string
  /** when it should post, in local time */
  at?: string
  posted?: 'youtube' | 'hand'
  /** the reminder was shown */
  told?: boolean
  /** goes to YouTube by itself when the connection is back */
  wait?: boolean
  privacy?: 'public' | 'unlisted' | 'private'
  kids?: boolean
}
export const useClips = create<{ clips: Clip[]; ready: boolean }>(() => ({ clips: [], ready: false }))
const SLOT = 'clips',
  file = (id: string) => 'later-' + id
const save = (clips: Clip[]) => {
  useClips.setState({ clips })
  void setData(SLOT, clips)
}
export const clip = (id: string) => useClips.getState().clips.find(c => c.id === id)

export async function loadClips() {
  let l = await getData<Clip[]>(SLOT, [])
  if (!Array.isArray(l)) l = []
  // the posting schedule used to be a list of its own
  const old = await getData<any[] | null>('post-queue', null)
  if (Array.isArray(old) && old.length) {
    l = [
      ...l,
      ...old
        .filter(p => p?.id && !l.some(c => c.id === p.id))
        .map((p): Clip => ({
          id: p.id,
          comp: p.comp,
          from: '',
          title: p.title ?? 'Clip',
          caption: p.caption ?? '',
          made: p.at,
          w: p.ready?.w ?? 1080,
          h: p.ready?.h ?? 1920,
          dur: p.ready?.dur ?? 0,
          bytes: p.ready?.bytes ?? 0,
          at: p.at || undefined,
          posted: p.status === 'posted' ? 'youtube' : undefined,
          wait: !!p.ready && p.status !== 'posted',
        })),
    ]
    await setData(SLOT, l)
  }
  if (old) await setData('post-queue', null)
  useClips.setState({ clips: l, ready: true })
}
let n = 0
export function addClips(items: Omit<Clip, 'id' | 'made' | 'bytes'>[]): string[] {
  const made = new Date().toISOString(),
    add = items.map(x => ({ ...x, id: `k${Date.now().toString(36)}${n++}`, made, bytes: 0 }))
  save([...add, ...useClips.getState().clips])
  return add.map(x => x.id)
}
export function patchClip(id: string, v: Partial<Clip>) {
  save(useClips.getState().clips.map(c => (c.id === id ? { ...c, ...v } : c)))
}
/** Give several clips their times at once. */
export function planClips(at: Record<string, string>) {
  save(useClips.getState().clips.map(c => (at[c.id] ? { ...c, at: at[c.id], told: false } : c)))
}
export async function keepFile(id: string, b: Blob, v: Partial<Clip>) {
  await idb('media', 'readwrite', s => s.put(b, file(id)))
  if (clip(id)) patchClip(id, { ...v, bytes: b.size })
  else await idb('media', 'readwrite', s => s.delete(file(id)))
}
export const clipFile = (id: string) => idb<Blob | undefined>('media', 'readonly', s => s.get(file(id))).catch(() => undefined)
export function dropClips(ids: string[]) {
  save(useClips.getState().clips.filter(c => !ids.includes(c.id)))
  for (const id of ids) void idb('media', 'readwrite', s => s.delete(file(id))).catch(() => {})
}
