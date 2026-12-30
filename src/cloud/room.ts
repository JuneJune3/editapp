import { create } from 'zustand'
import { produce } from 'immer'
import { produceWithPatches, type Patch } from 'immer'
import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { desktop, getData, isIOS, isNative, setData } from '../ui/platform'
import { get, loadProject, set as setS, takeEdit, takeOps, toast, useS, watchEdits, fail } from '../ui/store'
import { getMedia, linkLib, saveLib } from '../ui/library'
import { bare, bareOps, dress } from './bare'
import { keepVersion } from '../ui/history'
import { applyOps, Clock, diff, pathKey, pieces, print, squash, type Op } from './ops'
import { plain, useNet, whenBack } from './net'
import { hangUp, leaving, me, supa, useAcc } from './supa'

/** Someone else in the project. The same person on a phone and a computer counts as two. */
interface Mate {
  id: string
  person: string
  name: string
  device: string
  color: string
  v: number
  voice?: boolean
  t?: number
  comp?: string
  x?: number
  y?: number
  at: number
}
interface Note {
  id: number
  person: string
  body: string
  at: string
}
export interface Shared {
  id: string
  name: string
  code: string
  owner: string
  saved_at: string
  people: number
}
export interface Link {
  id: string
  name: string
  code: string
  owner: string
}

interface R {
  id: string | null
  name: string
  code: string
  owner: string
  /** offline: the project is open and your changes are being kept, but nobody else is getting them yet */
  state: 'off' | 'joining' | 'on' | 'offline'
  mates: Mate[]
  notes: Note[]
  unread: number
  chatOpen: boolean
  kept: number
  names: Record<string, { name: string }>
}
const EMPTY = {
  id: null,
  name: '',
  code: '',
  owner: '',
  state: 'off' as const,
  mates: [],
  notes: [],
  unread: 0,
  chatOpen: false,
  kept: 0,
  names: {},
}
export const useRoom = create<R>(() => ({ ...EMPTY }))

/** A steady colour per person, so the same editor is the same colour for everyone. */
export function colorOf(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return `hsl(${h % 360} 80% 62%)`
}
const inRoom = () => useRoom.getState().state === 'on'
/** This window. Being signed in on two devices at once is normal, so people aren't told apart by account. */
export const here = uid('d')
export const DEVICE = desktop
  ? 'Windows'
  : isNative
    ? 'Android'
    : isIOS
      ? 'iPhone'
      : /Android/i.test(navigator.userAgent)
        ? 'Android'
        : /Mac/i.test(navigator.userAgent)
          ? 'Mac'
          : /Windows/i.test(navigator.userAgent)
            ? 'Windows'
            : 'Linux'
const V = 2 // how changes are written; version 0.2 apps don't send this

type Chan = ReturnType<ReturnType<typeof supa>['channel']>
let link: Link | null = null,
  chan: Chan | null = null,
  ready = false
let clock = new Clock(here)
let pend: Op[] = [],
  flushTimer: ReturnType<typeof setTimeout> | undefined // changes from the last few moments
let out: Op[] = [] // changes the saved copy doesn't have yet
let rev = 0 // the saved copy we last saw
let away: { base: Project; from: number; at: number } | null = null // set while disconnected
let hold: { ops: Op[]; n: number; from: string }[] | null = null // others' changes that arrive while we're catching up
let saveTimer: ReturnType<typeof setTimeout> | undefined,
  saving: Promise<void> | null = null
let tries = 0,
  retry: ReturnType<typeof setTimeout> | undefined,
  lastEdit = 0

const cast = (event: string, payload: Record<string, unknown>) => {
  if (chan && ready) void chan.send({ type: 'broadcast', event, payload: { from: here, by: me()?.id, ...payload } })
}

// ---- sending ----------------------------------------------------------------------------------
/** Every change made here: kept until it's safely saved, and sent on right away if we're connected. */
function made(raw: Op[], was: Project) {
  const ops = bareOps(raw),
    before = bare(was)
  if (!link || !ops.length) return
  lastEdit = Date.now()
  out.push(...ops)
  if (out.length > 400) out = squash(out)
  const s = useRoom.getState().state
  if (s === 'on') {
    // someone on version 0.2 needs each change spelled out the old way, one at a time
    if (useRoom.getState().mates.some(m => m.v < 2)) {
      flush()
      const [, patches] = produceWithPatches(before, d => {
        applyOps(d as Project, ops)
      }) as unknown as [Project, Patch[]]
      const n = clock.mine(ops)
      cast('edit', { n, ops, patches, label: '' })
    } else {
      pend.push(...ops)
      flushTimer ??= setTimeout(flush, 70)
    }
    queueSave()
  } else {
    useRoom.setState({ kept: squash(out).length })
    keepOnDevice()
  }
}
function flush() {
  clearTimeout(flushTimer)
  flushTimer = undefined
  if (!pend.length) return
  const ops = squash(pend)
  pend = []
  if (!ready) return
  for (const p of pieces(ops)) {
    const n = clock.mine(p)
    if (JSON.stringify(p).length > 200_000)
      void saveNow().then(() => cast('saved', { rev, pull: true })) // too big for one message: they fetch it instead
    else cast('edit', { n, ops: p })
  }
}
function queueSave(ms = 1500) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void saveNow().catch(() => {}), ms)
}
/**
 * Write to the shared copy. If someone else saved since we last looked, our changes go on top of theirs,
 * so neither save takes away what the other one just added. Gives the new number, or null if it's gone.
 */
async function put(id: string, p: Project, ops: Op[], was: number): Promise<number | null> {
  for (let go = 0; go < 8; go++) {
    const { data, error } = await supa()
      .from('rooms')
      .update({ doc: p as unknown as object, name: p.name.slice(0, 200), saved_at: new Date().toISOString() })
      .eq('id', id)
      .eq('rev', was)
      .select('rev')
      .maybeSingle()
    if (error) throw error
    if (data) return Number(data.rev)
    const row = await fetchRoom(id)
    if (!row) return null
    p = produce(row.doc, d => {
      applyOps(d as Project, ops)
    })
    was = Number(row.rev)
  }
  throw new Error('Too many people are saving at once.')
}
/** Save what the shared copy doesn't have yet. */
function saveNow(): Promise<void> {
  if (saving) return saving.then(() => (out.length ? saveNow() : undefined))
  const l = link
  if (!l || !ready || !out.length) return Promise.resolve()
  clearTimeout(saveTimer)
  flush()
  if (saving) return saving
  const n = out.length,
    p = bare(get().project),
    ops = clock.still(squash(out))
  saving = (async () => {
    const now = await put(l.id, p, ops, rev)
    if (link !== l) return
    if (now === null) return closed()
    out = out.slice(n)
    rev = now
  })()
    .catch(e => {
      console.warn(e)
      queueSave(4000)
    })
    .finally(() => {
      saving = null
    })
  return saving
}

// ---- receiving --------------------------------------------------------------------------------
function got(ops: Op[], n: number, from: string) {
  if (hold) {
    hold.push({ ops, n, from })
    return
  }
  const ok = clock.theirs(ops, n, from)
  // someone clearing out a lot is worth being able to go back on
  if (ok.filter(q => q.o === 'del' && String(q.p[q.p.length - 1])[0] === '#').length >= 3)
    void keepVersion(`Before ${nameOf(useRoom.getState().mates.find(m => m.id === from)?.person ?? '')} deleted things`)
  // just back from being offline, and their newer change to the same thing hadn't been saved yet when we lined up
  if (fresh && Date.now() > fresh.until) fresh = null
  if (fresh && ok.some(q => q.o !== 'sort' && fresh!.keys.some(k => inside(pathKey(q), k)))) {
    const f = fresh
    fresh = null
    void keepVersion('Your version from while you were offline', f.p)
    toast('Someone changed the same things more recently, so theirs is showing. Yours is in Version history.')
  }
  takeOps(ok)
  lastEdit = Date.now()
}
let fresh: { keys: string[]; p: Project; until: number } | null = null
async function fetchRoom(id: string) {
  const { data, error } = await supa().from('rooms').select('id, name, code, owner, doc, rev, saved_at').eq('id', id).maybeSingle()
  if (error) throw plain(error)
  return data as { id: string; name: string; code: string; owner: string; doc: Project; rev: number; saved_at: string } | null
}
const inside = (a: string, b: string) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/')

/**
 * Bring this copy and the shared one together. Whatever was changed here while disconnected is put on
 * top of what the others did. When both changed the very same thing, the newer one is used and the
 * other is kept in version history, so nobody's work disappears.
 */
async function catchUp() {
  const l = link,
    c = chan
  if (!l) return
  const row = await fetchRoom(l.id)
  if (link !== l || chan !== c) return // the connection went away meanwhile: the next one starts over
  if (!row) return closed()
  let mine = squash(out),
    lost = false
  if (away) {
    const early = new Set(out.slice(0, away.from).map(pathKey)),
      theirs = diff(away.base, row.doc).filter(q => q.o !== 'sort' && !early.has(pathKey(q))),
      keys = theirs.map(pathKey)
    const clash = squash(out.slice(away.from)).filter(q => q.o !== 'sort' && keys.some(k => inside(pathKey(q), k)))
    if (clash.length) {
      lost = true
      const theirsNewer = +new Date(row.saved_at) > away.at,
        bad = new Set(clash.map(pathKey))
      await keepVersion(
        theirsNewer ? 'Your version from while you were offline' : 'What the others had while you were offline',
        theirsNewer ? get().project : dress(row.doc, get().project),
      )
      if (link !== l || chan !== c) return
      mine = squash(out) // with anything done while that was being put away
      if (theirsNewer) mine = mine.filter(q => !bad.has(pathKey(q)))
      toast(
        theirsNewer
          ? 'You’re back. Someone changed the same things more recently, so theirs is showing. Yours is in Version history.'
          : 'You’re back. Someone changed the same things, but yours is newer. Theirs is in Version history.',
      )
    }
  }
  const whole = mine.length
    ? produce(row.doc, d => {
        applyOps(d, mine)
      })
    : row.doc
  takeOps(diff(bare(get().project), bare(whole)))
  rev = Number(row.rev)
  out = mine
  useRoom.setState({ name: row.name, code: row.code, owner: row.owner })
  link = { ...l, name: row.name, code: row.code, owner: row.owner }
  fresh =
    away && mine.length && !lost
      ? { keys: mine.filter(q => q.o !== 'sort').map(pathKey), p: get().project, until: Date.now() + 15000 }
      : null
  if (away && mine.length && !lost) toast('You’re back online. Your changes were sent.')
  away = null
  useRoom.setState({ kept: 0 })
  void setData('room-' + l.id, null)
}
/** Two copies drifted apart (a message got lost): fetch the saved one and line up with it. */
async function pull() {
  const c = chan
  try {
    hold ??= []
    await catchUp()
  } catch (e) {
    console.warn(e)
  } finally {
    if (chan === c) letGo()
  }
}
function letGo() {
  const h = hold
  hold = null
  for (const x of h ?? []) got(x.ops, x.n, x.from)
}

// ---- the connection ---------------------------------------------------------------------------
let greeted: (() => void) | null = null
function card() {
  const w = me()
  return { person: w?.id, name: w?.name, avatar: null, device: DEVICE, v: V, voice: voice || undefined, t: get().time, comp: get().comp }
}
let voice = false
/** Show the others who is in the voice call. */
export function showVoice(on: boolean) {
  voice = on
  if (chan && ready) void chan.track(card())
}

function connect() {
  const l = link,
    who = me()
  clearTimeout(retry)
  if (!l || !who || chan) return
  if (!useNet.getState().on) return lost()
  if (leaving('room:' + l.id)) {
    retry = setTimeout(connect, 200)
    return
  }
  const c = supa().channel('room:' + l.id, { config: { presence: { key: here }, broadcast: { self: false } } })
  chan = c
  ready = false
  // changes can arrive before we've lined up with the saved copy; they wait until then, or they'd overwrite what was made offline before it's kept
  hold = []
  const mine =
    (f: (p: any) => void) =>
    ({ payload }: any) => {
      if (chan === c && payload?.from !== here) f(payload)
    }
  c.on(
    'broadcast',
    { event: 'edit' },
    mine(p => {
      if (p.ops) got(p.ops, p.n, p.from)
      else if (p.patches && !hold) takeEdit(p.patches as Patch[])
    }),
  )
  // someone arrived: make sure the saved copy has everything before they read it
  c.on(
    'broadcast',
    { event: 'hello' },
    mine(() => {
      flush()
      void saveNow().then(() => cast('saved', { rev }))
    }),
  )
  c.on(
    'broadcast',
    { event: 'saved' },
    mine(p => {
      greeted?.()
      if (p.pull && !hold) void pull()
    }),
  )
  c.on(
    'broadcast',
    { event: 'check' },
    mine(p => {
      if (!hold && !out.length && !pend.length && Date.now() - lastEdit > 2500 && p.print !== print(bare(get().project))) {
        console.warn('copies drifted apart, lining up again')
        cast('hello', {})
        setTimeout(() => {
          if (chan === c && !hold) {
            void pull()
            cast('saved', { rev, pull: true })
          }
        }, 700)
      }
    }),
  )
  c.on(
    'broadcast',
    { event: 'at' },
    mine(p =>
      useRoom.setState(s => ({
        mates: s.mates.map(m => (m.id === p.from ? { ...m, t: p.t, comp: p.comp, x: p.x, y: p.y, at: Date.now() } : m)),
      })),
    ),
  )
  c.on(
    'broadcast',
    { event: 'closed' },
    mine(() => closed()),
  )
  c.on('presence', { event: 'sync' }, () => {
    if (chan !== c) return
    const st = c.presenceState() as Record<string, any[]>,
      old = new Map(useRoom.getState().mates.map(m => [m.id, m])),
      mates: Mate[] = []
    for (const k of Object.keys(st)) {
      const v = st[k][st[k].length - 1]
      if (!v || k === here) continue
      const p = v.person ?? k,
        o = old.get(k),
        legacy = !v.v
      mates.push({
        id: k,
        person: p,
        name: v.name ?? 'Editor',
        device: v.device ?? '',
        color: colorOf(p),
        v: v.v ?? 1,
        voice: !!v.voice,
        t: legacy ? v.t : (o?.t ?? v.t),
        comp: legacy ? v.comp : (o?.comp ?? v.comp),
        x: legacy ? v.x : o?.x,
        y: legacy ? v.y : o?.y,
        at: Date.now(),
      })
    }
    const names = { ...useRoom.getState().names }
    for (const m of mates) names[m.person] = { name: m.name }
    useRoom.setState({ mates, names })
  })
  c.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notes', filter: 'room=eq.' + l.id }, ({ new: n }: any) => {
    useRoom.setState(s =>
      s.notes.some(x => x.id === n.id)
        ? s
        : { notes: [...s.notes, n as Note].slice(-300), unread: s.chatOpen || n.person === who.id ? s.unread : s.unread + 1 },
    )
  })
  c.subscribe(status => {
    if (chan !== c) return
    if (status === 'SUBSCRIBED') void up(c)
    else lost()
  })
}
async function up(c: Chan) {
  try {
    ready = true
    hold ??= []
    void c.track(card())
    const back = new Promise<void>(r => {
      greeted = r
    })
    cast('hello', {})
    await Promise.race([back, new Promise(r => setTimeout(r, 700))])
    greeted = null
    if (chan !== c) return
    const late = !!away,
      before = out.length
    await catchUp()
    if (chan !== c || !link) return
    tries = 0
    useRoom.setState({ state: 'on' })
    letGo()
    if (out.length && (late || before)) {
      pend = [...out, ...pend]
      flush()
      queueSave(200)
    }
    void loadNames(link.id)
    void loadNotes(link.id)
    note()
  } catch (e) {
    console.warn(e)
    if (chan === c) lost()
  }
}
/** The connection went away. Editing carries on, and we keep trying. */
function lost() {
  const c = chan
  chan = null
  ready = false
  hold = null
  greeted = null
  if (c) void hangUp(c)
  if (!link) return
  if (!away) {
    out.push(...pend.filter(q => !out.includes(q)))
    pend = []
    away = { base: bare(get().project), from: out.length, at: Date.now() }
  }
  useRoom.setState({ state: 'offline', mates: [], kept: squash(out).length })
  keepOnDevice()
  clearTimeout(retry)
  retry = setTimeout(connect, Math.min(20_000, 1500 * 2 ** tries++))
}
/** The owner stopped sharing, or removed us. */
function closed() {
  toast('This shared project was closed. Your copy stays on this device.')
  void leaveRoom(false)
}

let keepTimer: ReturnType<typeof setTimeout> | undefined
/** While disconnected, unsent changes also survive the app being closed. */
function keepOnDevice() {
  clearTimeout(keepTimer)
  const l = link
  if (l)
    keepTimer = setTimeout(() => {
      if (link === l) void keepNow(l)
    }, 400)
}
/** Put what hasn't been sent where the next start finds it. Without this, opening the project again would take the shared copy for the newer one. */
async function keepNow(l: Link) {
  if (!out.length) return
  const at = lastEdit || away?.at || Date.now()
  if (away) away.at = at
  await setData('room-' + l.id, { out: squash(out), from: 0, base: away?.base ?? bare(get().project), at, rev })
}
function note() {
  if (link) void linkLib(get().project.id, { id: link.id, name: link.name, code: link.code, owner: link.owner })
}

// ---- joining and leaving ----------------------------------------------------------------------
function begin(l: Link) {
  link = l
  clock = new Clock(here)
  pend = []
  out = []
  rev = 0
  away = null
  hold = null
  tries = 0
  lastEdit = 0
  useRoom.setState({ ...EMPTY, id: l.id, name: l.name, code: l.code, owner: l.owner, state: 'joining' })
  watchEdits(made)
}
/** Wait until we're in, or say why not. */
const settle = () =>
  new Promise<void>((ok, no) => {
    const h = setTimeout(() => {
      off()
      no(new Error('Couldn’t reach the shared project. Check your connection.'))
    }, 15_000)
    const off = useRoom.subscribe(s => {
      if (s.state === 'on') {
        clearTimeout(h)
        off()
        ok()
      } else if (s.state === 'off') {
        clearTimeout(h)
        off()
        no(new Error('That shared project isn’t there any more.'))
      }
    })
  })

/** Share the project that is open now. Everyone invited gets the same code. */
export async function shareThis(): Promise<string> {
  const who = me()
  if (!who) throw new Error('Sign in first.')
  await leaveRoom(false)
  const p = get().project
  const { data, error } = await supa()
    .from('rooms')
    .insert({ name: p.name.slice(0, 200), owner: who.id, doc: bare(p) as unknown as object })
    .select('id, name, code, owner')
    .single()
  if (error) throw plain(error)
  if (!get().lib) {
    setS({ lib: p.id })
    await saveLib(p)
  }
  begin(data as Link)
  connect()
  await settle()
  return data.code as string
}
/** The code in whatever was typed or pasted: ABC123, abc-123, or a whole invite link. */
export const codeIn = (s: string) =>
  (s.match(/join[/=]([a-z0-9]{4,8})/i)?.[1] ?? s)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)

/** Open a project someone shared with you, by its code. */
export async function joinByCode(code: string) {
  const who = me()
  if (!who) throw new Error('Sign in first.')
  const { data, error } = await supa().rpc('join_room', { invite: codeIn(code) })
  if (error) throw plain(error)
  const hit = (data as any[])?.[0]
  if (!hit) throw new Error('No project has that code.')
  await openRoom(hit.id)
}
/** Open one of your shared projects again. */
export async function openRoom(id: string) {
  if (link?.id === id && get().view === 'edit') return
  const row = await fetchRoom(id)
  if (!row?.doc?.comps) throw new Error('That shared project can’t be opened.')
  await leaveRoom(false)
  // if this device has had the project before, its clips are still here
  const p = dress(row.doc, await getData<Project | null>('proj-' + row.doc.id, null))
  await getMedia(p)
  loadProject(p, null)
  setS({ lib: p.id })
  await saveLib(p)
  begin(row)
  await unsent(row.id)
  connect()
  await settle()
}
/** A project from this device that is also shared: pick up where we left off, with or without a connection. */
export async function resume(l: Link) {
  if (link?.id === l.id) return
  await leaveRoom(false)
  begin(l)
  await unsent(l.id)
  if (!me()) {
    lost()
    return
  }
  connect()
}
async function unsent(id: string) {
  const k = await getData<{ out: Op[]; from: number; base: Project; at: number; rev: number } | null>('room-' + id, null)
  if (!k?.out?.length || link?.id !== id) return
  out = k.out
  away = { base: k.base, from: k.from, at: k.at }
  rev = k.rev
  useRoom.setState({ kept: k.out.length })
}

let going: Promise<void> | null = null // the goodbye to the last project, while it's still being said
/** `was` is the project as it was in there: by now another one may be open. */
export function leaveRoom(say = true, was = get().project): Promise<void> {
  const l = link
  if (!l) return going ?? Promise.resolve()
  flush()
  const c = chan,
    live = ready,
    left = squash(out),
    doc = bare(was),
    keep = { out: left, from: 0, base: away?.base ?? doc, at: lastEdit || away?.at || Date.now(), rev },
    busy = saving,
    ops = clock.still(left)
  // from here on nothing that happens in the editor belongs to this project any more
  link = null
  watchEdits(null)
  clearTimeout(saveTimer)
  clearTimeout(retry)
  clearTimeout(flushTimer)
  clearTimeout(keepTimer)
  flushTimer = undefined
  chan = null
  ready = false
  hold = null
  out = []
  pend = []
  away = null
  useRoom.setState({ ...EMPTY })
  if (say) {
    void linkLib(was.id, null)
    toast('You left the shared project. Your copy stays on this device.')
  }
  const bye = (going = (async () => {
    if (left.length) {
      // kept here first. If nobody gets it now, it goes out the next time the project is opened
      await setData('room-' + l.id, keep)
      const save = async () => {
        await busy
        await put(l.id, doc, ops, -1)
        await setData('room-' + l.id, null)
      }
      if (live) await Promise.race([save().catch(e => console.warn(e)), new Promise(r => setTimeout(r, 4000))])
    }
    if (c) {
      try {
        await Promise.race([c.untrack(), new Promise(r => setTimeout(r, 1000))])
      } catch {
        /* gone already */
      }
      await hangUp(c)
    }
  })().finally(() => {
    if (going === bye) going = null
  }))
  return bye
}

/** Stop sharing for everyone. Only the owner can. */
export async function dropRoom(id: string) {
  if (link?.id === id) cast('closed', {})
  const { error } = await supa().from('rooms').delete().eq('id', id)
  if (error) throw plain(error)
  if (link?.id === id) {
    await leaveRoom(false)
    void linkLib(get().project.id, null)
  }
}
/** Take yourself off a project someone shared with you. */
export async function quitRoom(id: string) {
  const who = me()
  if (!who) return
  if (link?.id === id) await leaveRoom()
  const { error } = await supa().from('members').delete().eq('room', id).eq('person', who.id)
  if (error) throw plain(error)
}

export async function listRooms(): Promise<Shared[]> {
  const { data, error } = await supa()
    .from('rooms')
    .select('id, name, code, owner, saved_at, members(count)')
    .order('saved_at', { ascending: false })
  if (error) throw plain(error)
  return (data ?? []).map((r: any) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    owner: r.owner,
    saved_at: r.saved_at,
    people: r.members?.[0]?.count ?? 1,
  }))
}

async function loadNames(id: string) {
  const { data } = await supa().from('members').select('person').eq('room', id),
    ids = (data ?? []).map(m => m.person)
  if (!ids.length) return
  const { data: ps } = await supa().from('people').select('id, name').in('id', ids),
    names = { ...useRoom.getState().names }
  for (const p of ps ?? []) names[p.id] ??= { name: p.name }
  if (link?.id === id) useRoom.setState({ names })
}
async function loadNotes(id: string) {
  const { data } = await supa().from('notes').select('*').eq('room', id).order('id', { ascending: false }).limit(60)
  if (link?.id === id) useRoom.setState({ notes: (data ?? []).reverse() as Note[] })
}

// ---- who is where -----------------------------------------------------------------------------
let beat: ReturnType<typeof setInterval> | undefined,
  last = 0,
  spot: { x?: number; y?: number } = {},
  told = '',
  slow = 0
/** Where this person's pointer is, in comp pixels. */
export const point = (x?: number, y?: number) => {
  spot = { x, y }
}
function tick() {
  if (!inRoom() || !useRoom.getState().mates.length) return
  const now = performance.now()
  if (now - last < 90) return
  last = now
  const s = get(),
    at = {
      t: Math.round(s.time * 1000) / 1000,
      comp: s.comp,
      x: spot.x === undefined ? undefined : Math.round(spot.x),
      y: spot.y === undefined ? undefined : Math.round(spot.y),
    },
    k = JSON.stringify(at)
  if (k === told) return
  told = k
  cast('at', at)
  if (useRoom.getState().mates.some(m => m.v < 2) && now - slow > 400) {
    slow = now
    void chan?.track({ ...card(), ...at })
  }
}
let checks: ReturnType<typeof setInterval> | undefined
/** Start the co-editing side of the app. Does nothing until a project is shared. */
export function startRooms() {
  clearInterval(beat)
  beat = setInterval(tick, 120)
  // every so often one of us says what their copy looks like, so a lost message gets noticed and fixed
  clearInterval(checks)
  checks = setInterval(() => {
    const r = useRoom.getState()
    if (
      inRoom() &&
      !out.length &&
      !pend.length &&
      Date.now() - lastEdit > 3000 &&
      r.mates.length &&
      r.mates.every(m => here < m.id || m.v < 2)
    )
      cast('check', { print: print(bare(get().project)) })
  }, 8000)
  useS.subscribe((a, b) => {
    if (a.time !== b.time || a.comp !== b.comp) tick()
    if (link && ((a.view !== 'edit' && b.view === 'edit') || a.project.id !== b.project.id)) void leaveRoom(false, b.project)
  })
  useAcc.subscribe((a, b) => {
    if (b.me && !a.me) void leaveRoom(false)
    if (a.me && !b.me && link && !chan) {
      tries = 0
      connect()
    }
  })
  whenBack(() => {
    if (link) {
      tries = 0
      if (chan) lost()
      clearTimeout(retry)
      connect()
    }
  })
  useNet.subscribe((a, b) => {
    if (!a.on && b.on && link) lost()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      flush()
      if (out.length) void saveNow()
    } else if (link && !chan) {
      tries = 0
      connect()
    }
  })
  addEventListener('pagehide', () => {
    flush()
    if (out.length) void saveNow()
  })
}

// ---- chat -------------------------------------------------------------------------------------
export async function say(body: string) {
  const r = useRoom.getState(),
    who = me()
  const text = body.trim()
  if (!text || !r.id || !who) return
  const { data, error } = await supa()
    .from('notes')
    .insert({ room: r.id, person: who.id, body: text.slice(0, 2000) })
    .select('*')
    .single()
  if (error) return fail(plain(error))
  useRoom.setState(st => (st.notes.some(x => x.id === (data as any).id) ? st : { notes: [...st.notes, data as Note].slice(-300) }))
}
export const openChat = (on: boolean) => useRoom.setState(on ? { chatOpen: true, unread: 0 } : { chatOpen: false })
/** The name to show for a person in chat or on a cursor. */
export const nameOf = (id: string) => {
  const r = useRoom.getState()
  return id === me()?.id ? 'You' : (r.mates.find(m => m.person === id)?.name ?? r.names[id]?.name ?? 'Editor')
}
