import { create } from 'zustand'
import { getData, idb, setData } from '../ui/platform'

/** One clip lined up to post. Times are ISO strings; the clip itself is a comp in the project. */
export interface Post {
  id: string
  comp: string
  title: string
  caption: string
  at: string
  status: 'planned' | 'posted'
  /** already rendered and kept on this device, so it can go up as soon as there's a connection */
  ready?: { bytes: number; w: number; h: number; dur: number }
}

interface QState { posts: Post[]; ready: boolean }
export const useQueue = create<QState>(() => ({ posts: [], ready: false }))
const SLOT = 'post-queue'

const sorted = (p: Post[]) => [...p].sort((a, b) => a.at.localeCompare(b.at))
const save = (posts: Post[]) => { useQueue.setState({ posts: sorted(posts) }); void setData(SLOT, posts) }

export async function loadQueue() {
  const p = await getData<Post[]>(SLOT, [])
  useQueue.setState({ posts: sorted(Array.isArray(p) ? p : []), ready: true })
}

export function addPosts(items: Omit<Post, 'id' | 'status'>[]) {
  const now = useQueue.getState().posts
  save([...now, ...items.map((x, i) => ({ ...x, id: `q${Date.now()}-${i}`, status: 'planned' as const }))])
}
export function updatePost(id: string, patch: Partial<Post>) { save(useQueue.getState().posts.map(p => p.id === id ? { ...p, ...patch } : p)) }
const slot = (id: string) => 'later-' + id
export async function keepFile(id: string, b: Blob, o: { w: number; h: number; dur: number }) { await idb('media', 'readwrite', s => s.put(b, slot(id))); updatePost(id, { ready: { bytes: b.size, ...o } }) }
export const keptFile = (id: string) => idb<Blob | undefined>('media', 'readonly', s => s.get(slot(id))).catch(() => undefined)
export async function dropFile(id: string) { await idb('media', 'readwrite', s => s.delete(slot(id))).catch(() => {}); if (useQueue.getState().posts.some(p => p.id === id)) updatePost(id, { ready: undefined }) }
export function removePost(id: string) { void dropFile(id); save(useQueue.getState().posts.filter(p => p.id !== id)) }
export function clearPostedBefore(iso: string) { save(useQueue.getState().posts.filter(p => !(p.status === 'posted' && p.at < iso))) }

export { CADENCE, local, spread, whenLabel, type Cadence } from './schedtime'
