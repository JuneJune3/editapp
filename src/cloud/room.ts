import { create } from 'zustand'
import type { Patch } from 'immer'
import type { Project } from '../core/types'
import { fail, get, loadProject, set as setS, takeEdit, toast, useS, watchEdits } from '../ui/store'
import { me, MAX_PEOPLE, supa, useAcc } from './supa'

export interface Mate { id: string; name: string; avatar?: string | null; color: string; t?: number; comp?: string; x?: number; y?: number; at: number }
export interface Note { id: number; person: string; body: string; at: string }
export interface Shared { id: string; name: string; code: string; owner: string; saved_at: string; people: number }

interface R {
  id: string | null; name: string; code: string; owner: string
  state: 'off' | 'joining' | 'on' | 'lost'
  mates: Mate[]; notes: Note[]; unread: number; chatOpen: boolean
  names: Record<string, { name: string; avatar?: string | null }>
}
export const useRoom = create<R>(() => ({ id: null, name: '', code: '', owner: '', state: 'off', mates: [], notes: [], unread: 0, chatOpen: false, names: {} }))

/** A steady colour per person, so the same editor is the same colour for everyone. */
export function colorOf(id: string) {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 80% 62%)`
}
export const inRoom = () => useRoom.getState().state === 'on'

type Chan = ReturnType<ReturnType<typeof supa>['channel']>
let chan: Chan | null = null, saveTimer: ReturnType<typeof setTimeout> | undefined, sending = false, dirty = false

// ---- the project itself -------------------------------------------------
/** Changes go out as they happen; the copy on the server is written a moment later. */
function wire() {
  watchEdits((patches, label) => {
    if (!chan || !inRoom()) return
    void chan.send({ type: 'broadcast', event: 'edit', payload: { from: me()?.id, patches, label } })
    queueSave()
  })
}
function queueSave() {
  dirty = true
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void saveDoc(), 1500)
}
async function saveDoc() {
  const r = useRoom.getState(); if (!r.id || !dirty || sending) return
  sending = true; dirty = false
  try {
    const p = get().project
    const { error } = await supa().from('rooms').update({ doc: p as unknown as object, name: p.name, saved_at: new Date().toISOString() }).eq('id', r.id)
    if (error) throw error
  } catch (e) { dirty = true; console.warn(e) } finally { sending = false }
}

// ---- joining and leaving ------------------------------------------------
async function connect(id: string, row: { name: string; code: string; owner: string }) {
  await leaveRoom(false)
  useRoom.setState({ id, name: row.name, code: row.code, owner: row.owner, state: 'joining', mates: [], notes: [], unread: 0 })
  const s = supa(), who = me()
  if (!who) throw new Error('Sign in first.')
  const c = s.channel('room:' + id, { config: { presence: { key: who.id }, broadcast: { self: false } } })
  chan = c
  c.on('broadcast', { event: 'edit' }, ({ payload }) => { if (payload?.from !== who.id) takeEdit(payload.patches as Patch[]) })
  c.on('presence', { event: 'sync' }, () => {
    const st = c.presenceState() as Record<string, any[]>
    const mates: Mate[] = []
    for (const k of Object.keys(st)) { const v = st[k][0]; if (v && k !== who.id) mates.push({ id: k, name: v.name, avatar: v.avatar, color: colorOf(k), t: v.t, comp: v.comp, x: v.x, y: v.y, at: Date.now() }) }
    useRoom.setState({ mates })
  })
  c.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes', filter: 'room=eq.' + id }, ({ new: n }: any) => {
    useRoom.setState(st => st.notes.some(x => x.id === n.id) ? st : { notes: [...st.notes, n as Note].slice(-300), unread: st.chatOpen || n.person === who.id ? st.unread : st.unread + 1 })
  })
  await new Promise<void>((ok, no) => {
    c.subscribe(status => {
      if (status === 'SUBSCRIBED') { useRoom.setState({ state: 'on' }); void c.track({ name: who.name, avatar: who.avatar, t: get().time, comp: get().comp }); ok() }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { useRoom.setState({ state: 'lost' }); no(new Error('Couldn’t reach the shared project.')) }
    })
  })
  await Promise.all([loadNames(id), loadNotes(id)])
}

async function loadNames(id: string) {
  const { data } = await supa().from('members').select('person, people(name, avatar)').eq('room', id)
  const names: R['names'] = {}
  for (const m of data ?? []) { const p: any = (m as any).people; if (p) names[(m as any).person] = { name: p.name, avatar: p.avatar } }
  useRoom.setState({ names })
}
async function loadNotes(id: string) {
  const { data } = await supa().from('notes').select('*').eq('room', id).order('id', { ascending: false }).limit(60)
  useRoom.setState({ notes: (data ?? []).reverse() as Note[] })
}

/** Share the project that is open now. Everyone invited gets the same code. */
export async function shareThis(): Promise<string> {
  const who = me(); if (!who) throw new Error('Sign in first.')
  const p = get().project
  const { data, error } = await supa().from('rooms').insert({ name: p.name, owner: who.id, doc: p as unknown as object }).select('id, name, code, owner').single()
  if (error) throw error
  await connect(data.id, data)
  wire()
  return data.code as string
}

/** Open a project someone shared with you, by its code. */
export async function joinByCode(code: string) {
  const who = me(); if (!who) throw new Error('Sign in first.')
  const { data, error } = await supa().rpc('join_room', { invite: code })
  if (error) throw error
  const hit = (data as any[])?.[0]; if (!hit) throw new Error('No project has that code.')
  await openRoom(hit.id)
}

/** Open one of your shared projects again. */
export async function openRoom(id: string) {
  const { data, error } = await supa().from('rooms').select('id, name, code, owner, doc').eq('id', id).single()
  if (error) throw error
  const p = data.doc as unknown as Project
  if (!p?.comps) throw new Error('That shared project can’t be opened.')
  loadProject(p, null)
  setS({ lib: p.id })
  await connect(data.id, data)
  wire()
}

export async function leaveRoom(say = true) {
  clearTimeout(saveTimer)
  if (dirty) await saveDoc().catch(() => {})
  watchEdits(null)
  const c = chan; chan = null
  if (c) { try { await c.untrack() } catch {} try { await supa().removeChannel(c) } catch {} }
  const had = useRoom.getState().id
  useRoom.setState({ id: null, name: '', code: '', owner: '', state: 'off', mates: [], notes: [], unread: 0, chatOpen: false, names: {} })
  if (say && had) toast('You left the shared project. Your copy stays on this device.')
}

/** Stop sharing for everyone. Only the owner can. */
export async function dropRoom(id: string) {
  const { error } = await supa().from('rooms').delete().eq('id', id)
  if (error) throw error
  if (useRoom.getState().id === id) await leaveRoom(false)
}

export async function listRooms(): Promise<Shared[]> {
  const { data, error } = await supa().from('rooms').select('id, name, code, owner, saved_at, members(count)').order('saved_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((r: any) => ({ id: r.id, name: r.name, code: r.code, owner: r.owner, saved_at: r.saved_at, people: r.members?.[0]?.count ?? 1 }))
}
export const roomFull = (n: number) => n >= MAX_PEOPLE

// ---- who is where -------------------------------------------------------
let beat: ReturnType<typeof setInterval> | undefined, last = 0, spot: { x?: number; y?: number } = {}
/** Where this person's pointer is, in comp pixels. */
export const point = (x?: number, y?: number) => { spot = { x, y } }
function tick() {
  if (!chan || !inRoom()) return
  const now = performance.now(); if (now - last < 90) return; last = now
  const s = get(), who = me(); if (!who) return
  void chan.track({ name: who.name, avatar: who.avatar, t: s.time, comp: s.comp, ...spot })
}
/** Start the co-editing side of the app. Does nothing until a project is shared. */
export function startRooms() {
  clearInterval(beat); beat = setInterval(tick, 120)
  useS.subscribe((a, b) => { if (a.time !== b.time || a.comp !== b.comp) tick() })
  // Signing out ends the sharing.
  useAcc.subscribe((a, b) => { if (b.me && !a.me) void leaveRoom(false) })
  addEventListener('pagehide', () => { if (dirty) void saveDoc() })
}

// ---- chat ---------------------------------------------------------------
export async function say(body: string) {
  const r = useRoom.getState(), who = me()
  const text = body.trim(); if (!text || !r.id || !who) return
  const { data, error } = await supa().from('notes').insert({ room: r.id, person: who.id, body: text.slice(0, 2000) }).select('*').single()
  if (error) return fail(error)
  useRoom.setState(st => st.notes.some(x => x.id === (data as any).id) ? st : { notes: [...st.notes, data as Note].slice(-300) })
}
export const openChat = (on: boolean) => useRoom.setState(on ? { chatOpen: true, unread: 0 } : { chatOpen: false })
/** The name to show for a person in chat or on a cursor. */
export const nameOf = (id: string) => {
  const r = useRoom.getState()
  return id === me()?.id ? 'You' : r.mates.find(m => m.id === id)?.name ?? r.names[id]?.name ?? 'Editor'
}
