import { create } from 'zustand'
import { ping } from '../account/sounds'
import { fail, toast, untoast } from '../ui/store'
import { plain, whenBack } from './net'
import { hangUp, leaving, me, supa, useAcc } from './supa'

/** People you know: friends, and requests in either direction. */
export interface Pal {
  id: string
  name: string
  username: string
  bio: string
  status: 'friends' | 'sent' | 'asked'
  seen_at: string | null
  last_body: string | null
  last_at: string | null
  last_mine: boolean | null
  unread: number
  supporter?: boolean
}
export interface Dm {
  id: number
  sender: string
  receiver: string
  body: string
  at: string
  seen: boolean
}
interface P {
  pals: Pal[]
  ready: boolean
  talk: Record<string, Dm[]>
  open: string | null
}
export const usePals = create<P>(() => ({ pals: [], ready: false, talk: {}, open: null }))
export const pal = (id: string) => usePals.getState().pals.find(p => p.id === id)
export const isOn = (p: Pick<Pal, 'seen_at'>) => !!p.seen_at && Date.now() - +new Date(p.seen_at) < 130_000
export const unread = (s: P) => s.pals.reduce((n, p) => n + p.unread + (p.status === 'asked' ? 1 : 0), 0)

const rpc = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supa().rpc(name, args)
  if (error) throw plain(error)
  return data as T
}
export async function refreshPals() {
  if (!me()) return usePals.setState({ pals: [], ready: false, talk: {}, open: null })
  const pals = await rpc<Pal[]>('my_people')
  usePals.setState({ pals: pals ?? [], ready: true })
}
let soon: ReturnType<typeof setTimeout> | undefined
const later = () => {
  clearTimeout(soon)
  soon = setTimeout(() => void refreshPals().catch(() => {}), 250)
}

export async function addFriend(username: string): Promise<string> {
  const [r] = await rpc<{ id: string; name: string; status: string }[]>('add_friend', { who: username })
  await refreshPals()
  return r.status === 'friends' ? `You and ${r.name} are friends now.` : `Asked ${r.name}. You’ll see them here once they say yes.`
}
export const answerFriend = async (id: string, yes: boolean) => {
  untoast('asked')
  await rpc('answer_friend', { p: id, yes })
  await refreshPals()
}
export const dropFriend = async (id: string) => {
  await rpc('drop_friend', { p: id })
  usePals.setState(s => ({ open: s.open === id ? null : s.open }))
  await refreshPals()
}
export const blockPerson = async (id: string, yes = true) => {
  await rpc('block_person', { p: id, yes })
  usePals.setState(s => ({ open: s.open === id ? null : s.open }))
  await refreshPals()
}
export const blocked = () => rpc<{ id: string; name: string; username: string }[]>('my_blocks')
export async function report(kind: 'template' | 'entry' | 'person' | 'battle' | 'comment' | 'sound', target: string, why: string) {
  const { error } = await supa()
    .from('reports')
    .insert({ kind, target, why: why.trim().slice(0, 500) })
  if (error && !/duplicate/i.test(error.message)) throw plain(error)
}

// ---- messages -----------------------------------------------------------------------------------
const add = (id: string, m: Dm) =>
  usePals.setState(s => {
    const t = s.talk[id] ?? []
    return t.some(x => x.id === m.id) ? s : { talk: { ...s.talk, [id]: [...t, m].sort((a, b) => a.id - b.id).slice(-400) } }
  })
export async function openTalk(id: string | null) {
  usePals.setState({ open: id })
  if (!id) return
  untoast('dm' + id)
  const who = me()!.id,
    { data, error } = await supa()
      .from('dms')
      .select('*')
      .or(`and(sender.eq.${who},receiver.eq.${id}),and(sender.eq.${id},receiver.eq.${who})`)
      .order('id', { ascending: false })
      .limit(80)
  if (error) return fail(plain(error))
  usePals.setState(s => ({ talk: { ...s.talk, [id]: (data as Dm[]).reverse() } }))
  void markSeen(id)
}
async function markSeen(id: string) {
  if (!pal(id)?.unread) return
  usePals.setState(s => ({ pals: s.pals.map(p => (p.id === id ? { ...p, unread: 0 } : p)) }))
  await rpc('seen_dms', { p: id }).catch(() => {})
}
export async function sendDm(id: string, body: string) {
  const text = body.trim().slice(0, 2000)
  if (!text) return
  const { data, error } = await supa().from('dms').insert({ receiver: id, body: text }).select('*').single()
  if (error) throw plain(/row-level/i.test(error.message) ? new Error('You can only message friends.') : error)
  add(id, data as Dm)
  top(id, data as Dm)
}
export async function unsend(id: string, m: Dm) {
  const { error } = await supa().from('dms').delete().eq('id', m.id)
  if (error) throw plain(error)
  usePals.setState(s => ({ talk: { ...s.talk, [id]: (s.talk[id] ?? []).filter(x => x.id !== m.id) } }))
}
const top = (id: string, m: Dm) =>
  usePals.setState(s => {
    const p = s.pals.find(x => x.id === id)
    if (!p) return s
    const mine = m.sender === me()?.id,
      seen = mine || (s.open === id && showing())
    return {
      pals: [
        { ...p, last_body: m.body, last_at: m.at, last_mine: mine, unread: seen ? 0 : p.unread + 1 },
        ...s.pals.filter(x => x.id !== id),
      ],
    }
  })
/** Set by the friends page while a conversation is on screen. */
export const watching = { on: false }
const showing = () => watching.on && document.visibilityState === 'visible'

/** Tell the person even when the window is behind others, if they allowed it. */
export function notify(title: string, body: string, click?: () => void) {
  if (document.visibilityState === 'visible' && document.hasFocus()) return
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body, icon: './icons/icon-192.png', tag: title })
      n.onclick = () => {
        window.focus()
        click?.()
        n.close()
      }
    }
  } catch {
    /* phones without it */
  }
}

// ---- live ----------------------------------------------------------------------------------------
type Chan = ReturnType<ReturnType<typeof supa>['channel']>
let chan: Chan | null = null,
  beat: ReturnType<typeof setInterval> | undefined,
  retry: ReturnType<typeof setTimeout> | undefined
export interface CallRow {
  id: string
  caller: string
  callee: string
  state: 'ringing' | 'on' | 'declined' | 'missed' | 'ended'
  at: string
}
let onCall: (r: CallRow, fresh: boolean) => void = () => {}
export const whenCalled = (f: typeof onCall) => {
  onCall = f
}

function listen(id: string) {
  if (leaving('me:' + id)) {
    clearTimeout(retry)
    retry = setTimeout(() => {
      if (me()?.id === id && !chan) listen(id)
    }, 200)
    return
  }
  const c = supa().channel('me:' + id)
  chan = c
  const at = (event: string, table: string, col: string) => ({ event, schema: 'public', table, filter: `${col}=eq.${id}` }) as any
  c.on('postgres_changes', at('INSERT', 'dms', 'receiver'), ({ new: m }: any) => {
    const p = pal(m.sender)
    add(m.sender, m)
    if (!p) later()
    else top(m.sender, m)
    if (usePals.getState().open === m.sender && showing()) void rpc('seen_dms', { p: m.sender }).catch(() => {})
    else {
      ping()
      const text = joinCode(m.body) ? 'Invited you to a lobby' : templateIn(m.body) ? 'Sent you a template' : m.body
      notify(p?.name ?? 'New message', text)
      toast(
        `${p?.name ?? 'New message'}: ${text.length > 70 ? text.slice(0, 70) + '…' : text}`,
        false,
        { label: 'Open', run: () => openFriends?.(m.sender) },
        'dm' + m.sender,
      )
    }
  })
  c.on('postgres_changes', at('INSERT', 'dms', 'sender'), ({ new: m }: any) => {
    add(m.receiver, m)
    top(m.receiver, m)
  })
  c.on('postgres_changes', at('INSERT', 'friends', 'b'), () => {
    later()
    ping()
    toast('Someone wants to be friends.', false, { label: 'See who', run: () => openFriends?.() }, 'asked')
  })
  c.on('postgres_changes', at('UPDATE', 'friends', 'a'), () => {
    later()
    toast('Your friend request was accepted.')
  })
  c.on('postgres_changes', at('UPDATE', 'friends', 'b'), later)
  c.on('postgres_changes', at('INSERT', 'calls', 'callee'), ({ new: r }: any) => onCall(r, true))
  c.on('postgres_changes', at('UPDATE', 'calls', 'callee'), ({ new: r }: any) => onCall(r, false))
  c.on('postgres_changes', at('UPDATE', 'calls', 'caller'), ({ new: r }: any) => onCall(r, false))
  c.subscribe(s => {
    if (chan !== c) return
    if (s === 'SUBSCRIBED') {
      void refreshPals().catch(() => {})
      void missedRing(id)
    } else if (s !== 'CLOSED') {
      chan = null
      void hangUp(c)
      clearTimeout(retry)
      retry = setTimeout(() => {
        if (me()?.id === id && !chan) listen(id)
      }, 8000)
    }
  })
}
/** A call that started just before the app was opened. */
async function missedRing(id: string) {
  const { data } = await supa()
    .from('calls')
    .select('*')
    .eq('callee', id)
    .eq('state', 'ringing')
    .gt('at', new Date(Date.now() - 30_000).toISOString())
    .limit(1)
  if (data?.[0]) onCall(data[0] as CallRow, true)
}
const pulse = () => {
  const w = me()
  if (w && document.visibilityState === 'visible' && navigator.onLine)
    void supa()
      .from('people')
      .update({ seen_at: new Date().toISOString() })
      .eq('id', w.id)
      .then(() => {})
}
let openFriends: ((id?: string) => void) | null = null
export function startFriends(open: (id?: string) => void) {
  openFriends = open
  const go = (id: string | undefined) => {
    const c = chan
    chan = null
    clearTimeout(retry)
    if (c) void hangUp(c)
    clearInterval(beat)
    if (!id) return void refreshPals()
    listen(id)
    pulse()
    beat = setInterval(pulse, 60_000)
  }
  if (me()) go(me()!.id)
  useAcc.subscribe((a, b) => {
    if (a.me?.id !== b.me?.id) go(a.me?.id)
  })
  whenBack(() => {
    if (me()) go(me()!.id)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      pulse()
      if (me()) later()
    }
  })
  // last seen moves on by itself
  setInterval(() => {
    if (watching.on) later()
  }, 45_000)
}
/** The lobby code inside a message, when that's all the message is. */
export const joinCode = (body: string) => /^https:\/\/editapp\.pages\.dev\/join\/([A-Z0-9]{4,8})$/.exec(body.trim())?.[1] ?? null
/** The template a message is about, when it's only its link. */
export const templateIn = (body: string) =>
  /^https:\/\/editapp\.pages\.dev\/t\/(s-[a-z0-9]{2,20}|[0-9a-f-]{36})$/.exec(body.trim())?.[1] ?? null
