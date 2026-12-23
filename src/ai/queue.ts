import { create } from 'zustand'
import { getData, setData } from '../ui/platform'

/** One clip lined up to post. Times are ISO strings; the clip itself is a comp in the project. */
export interface Post {
  id: string
  comp: string
  title: string
  caption: string
  at: string
  status: 'planned' | 'posted'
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
export function removePost(id: string) { save(useQueue.getState().posts.filter(p => p.id !== id)) }
export function clearPostedBefore(iso: string) { save(useQueue.getState().posts.filter(p => !(p.status === 'posted' && p.at < iso))) }

export { CADENCE, local, spread, whenLabel, type Cadence } from './schedtime'
