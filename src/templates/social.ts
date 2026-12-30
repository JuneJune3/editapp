import { create } from 'zustand'
import { me, supa } from '../cloud/supa'
import { online, plain } from '../cloud/net'

/** Likes and comments on templates. The numbers and who may do what are decided on the server. */
export interface Soc {
  likes: number
  comments: number
  liked: boolean
}
export interface Remark {
  id: string
  reply_to: string | null
  person: string
  name: string
  username: string
  body: string
  at: string
  hidden: boolean
  maker: boolean | null
  likes: number
  liked: boolean
  replies?: Remark[]
}
/** `off`: the server has no likes and comments (yet), so nothing offers them. */
export const useSoc = create<{ who: string; of: Record<string, Soc>; off: boolean }>(() => ({ who: '', of: {}, off: false }))
const rpc = async <T>(f: string, a: object): Promise<T> => {
  const { data, error } = await supa().rpc(f, a)
  if (error) throw plain(error)
  return data as T
}
const put = (id: string, f: (s: Soc) => Partial<Soc>) =>
  useSoc.setState(s => (s.of[id] ? { of: { ...s.of, [id]: { ...s.of[id], ...f(s.of[id]) } } } : s))

/** Whether a template can be liked and talked about: not the ones that only exist on this device. */
export const social = (id: string) => !id.startsWith('m-')
let asked = new Set<string>()
export async function loadSoc(ids: string[]) {
  if (!online()) return
  const who = me()?.id ?? ''
  if (who !== useSoc.getState().who) {
    asked = new Set()
    useSoc.setState({ who, of: {} })
  }
  const need = ids.filter(i => social(i) && !asked.has(i)).slice(0, 40)
  if (!need.length) return
  need.forEach(i => asked.add(i))
  const { data, error } = await supa().rpc('template_social', { ids: need })
  if (me()?.id !== (who || undefined)) return
  if (error) {
    need.forEach(i => asked.delete(i))
    if (/PGRST202|could not find the function/i.test(`${error.code} ${error.message}`)) useSoc.setState({ off: true })
    return
  }
  useSoc.setState(s => ({ off: false, of: { ...s.of, ...(data as Record<string, Soc>) } }))
}
/** Shows right away; goes back if the server says no. */
export async function like(id: string, yes: boolean) {
  const was = useSoc.getState().of[id]
  if (!was || was.liked === yes) return
  put(id, s => ({ liked: yes, likes: Math.max(0, s.likes + (yes ? 1 : -1)) }))
  try {
    const n = await rpc<number>('like_template', { t: id, yes })
    put(id, s => (s.liked === yes ? { likes: n } : {}))
  } catch (e) {
    put(id, () => was)
    throw e
  }
}
export const talk = (id: string, before?: string) => rpc<Remark[]>('template_talk', { t: id, before: before ?? null })
export async function say(id: string, body: string, answer?: string) {
  const r = await rpc<Remark>('say_on_template', { t: id, body, answer: answer ?? null })
  put(id, s => ({ comments: s.comments + 1 }))
  return r
}
export async function drop(id: string, c: Remark) {
  await rpc('drop_comment', { c: c.id })
  put(id, s => ({ comments: Math.max(0, s.comments - 1 - (c.replies?.length ?? 0)) }))
}
export const likeRemark = (c: string, yes: boolean) => rpc<number>('like_comment', { c, yes })
