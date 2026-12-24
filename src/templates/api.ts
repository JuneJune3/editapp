import { create } from 'zustand'
import type { Project } from '../core/types'
import { refit, toTemplateDoc } from './doc'
export { refit, toTemplateDoc }
import { exportMp4 } from '../engine/exporter'
import { Renderer } from '../engine/renderer'
import { online, plain } from '../cloud/net'
import { me, supa } from '../cloud/supa'
import { uid } from '../core/anim'
import { keepTemplate, savedDoc } from './saved'
import { refreshCredits } from '../ai/builtin'
import { openNew } from '../ui/library'
import { check, confirmLeave, usedFonts } from '../ui/persist'
import { desktop } from '../ui/platform'
import { comp, edit, get, importMedia, loadProject, set } from '../ui/store'

/**
 * Templates: an approved creator shares an edit (text, effects, timing, transitions) without the media.
 * Each photo, video or song becomes a slot that whoever uses the template fills with their own.
 * The creator earns 2 AI credits for every person who uses it (counted once per person, on the server).
 */
export interface Template {
  id: string; creator: string; creator_name: string; name: string; about: string; tags: string[]
  thumb: string | null; preview: string | null; slots: number; w: number; h: number; dur: number; uses: number; created_at: string
  /** set when it was made from someone else's template */
  /** every spot is for a photo; only known for the ready-made ones */
  photos?: boolean
  remix_of?: string | null; remix_name?: string | null; remix_by?: string | null; remixes?: number
}
export interface Creator { person: string; name: string; about: string; links: string; status: 'pending' | 'approved' | 'rejected'; created_at: string }
export type Sort = 'trending' | 'new'
const COLS = 'id,creator,creator_name,name,about,tags,thumb,preview,slots,w,h,dur,uses,created_at,remix_of,remix_name,remix_by,remixes'
const BUCKET = 'templates'

const err = (e: { message: string } | null) => { if (e) throw plain(e) }

export async function feed(sort: Sort, q = '', mine = false): Promise<Template[]> {
  let r = supa().from('templates').select(COLS).limit(60)
  if (mine) r = r.eq('creator', me()?.id ?? '')
  const s = q.trim().replace(/[%,()]/g, ' ').trim()
  if (s) r = r.or(`name.ilike.%${s}%,creator_name.ilike.%${s}%,about.ilike.%${s}%`)
  r = sort === 'new' ? r.order('created_at', { ascending: false }) : r.order('uses', { ascending: false }).order('created_at', { ascending: false })
  const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error('Templates couldn’t load. Check your connection and try again.')), 15000))
  const { data, error } = await Promise.race([r, slow]); if (error) throw new Error(/fetch/i.test(error.message) ? 'Templates couldn’t load. Check your connection and try again.' : error.message)
  return (data ?? []) as Template[]
}

/** The ones that come with EditApp, as entries in the same list. */
export async function readyMade(): Promise<(Template & { cat: string; season?: string })[]> {
  const S = await import('./starters')
  return S.STARTERS.map(s => ({ s, p: S.starterDoc(s.id)! })).map(({ s, p }) => ({ id: s.id, creator: '', creator_name: 'EditApp', name: s.name, about: s.about, tags: s.tags, thumb: `tpl/${s.id}.jpg`, preview: `tpl/${s.id}.mp4`, slots: S.spots(p), photos: Object.values(p.assets).every(a => a.kind !== 'video'), w: s.w, h: s.h, dur: s.dur, uses: 0, created_at: '', cat: s.cat, season: s.season }))
}
export const isReady = (id: string) => id.startsWith('s-')
export async function oneTemplate(id: string): Promise<Template | null> {
  if (isReady(id)) return (await readyMade()).find(t => t.id === id) ?? null
  const { data, error } = await supa().from('templates').select(COLS).eq('id', id).maybeSingle(); err(error); return data as Template | null }

/** Your own creator application, if you sent one. */
export async function myCreator(): Promise<Creator | null> {
  const u = me(); if (!u) return null
  const { data, error } = await supa().from('creators').select('*').eq('person', u.id).maybeSingle(); err(error)
  return data as Creator | null
}
export async function applyCreator(name: string, about: string, links: string) {
  const u = me(); if (!u) throw new Error('Sign in first.')
  const row = { person: u.id, name: name.trim().slice(0, 40), about: about.trim().slice(0, 600), links: links.trim().slice(0, 300), status: 'pending' }
  const old = await myCreator()
  if (old?.status === 'rejected') { const { error } = await supa().from('creators').delete().eq('person', u.id); err(error) }
  const { error } = old?.status === 'pending' ? await supa().from('creators').update(row).eq('person', u.id) : await supa().from('creators').insert(row); err(error)
}
export async function review(person: string, approve: boolean) { const { error } = await supa().rpc('review_creator', { p: person, approve }); err(error) }

export async function removeTemplate(t: Template) {
  const { error } = await supa().from('templates').delete().eq('id', t.id); err(error)
  await supa().storage.from(BUCKET).remove([`${t.creator}/${t.id}.mp4`, `${t.creator}/${t.id}.jpg`]).catch(() => {})
}

/** Render the preview (short, small) and a cover picture, upload them, and list the template. */
export async function publish(name: string, about: string, tags: string[], on: (t: string) => void): Promise<string> {
  const u = me(); if (!u) throw new Error('Sign in first.')
  const s = get(), c = comp(), { doc, slots } = toTemplateDoc(s.project, c.id)
  if (!slots) throw new Error('Add at least one clip or photo: those become the slots people fill.')
  const id = crypto.randomUUID(), end = Math.min(c.dur, 20)
  await usedFonts()
  on('Making the preview…')
  const r = await exportMp4(s.project, { comp: c.id, height: Math.min(c.h, c.h > c.w ? 480 : 360), fps: 24, mbps: 0.9, range: [0, end], samples: 1 }, (d, n) => on(`Making the preview… ${Math.round(d / n * 100)}%`)).done
  if (!r.ok || !r.blob) throw new Error('The preview couldn’t be made.')
  if (r.blob.size > 6e6) throw new Error('The preview came out too big. Try a shorter edit.')
  on('Making the cover…')
  const cover = await still(s.project, c.id, Math.min(end / 2, 1.5))
  on('Uploading…')
  const st = supa().storage.from(BUCKET)
  { const { error } = await st.upload(`${u.id}/${id}.mp4`, r.blob, { contentType: 'video/mp4', upsert: false }); err(error) }
  { const { error } = await st.upload(`${u.id}/${id}.jpg`, cover, { contentType: 'image/jpeg', upsert: false }); err(error) }
  const url = (p: string) => st.getPublicUrl(p).data.publicUrl
  const { error } = await supa().from('templates').insert({ id, creator: u.id, creator_name: (await myCreator())?.name || u.name, name: name.trim().slice(0, 60) || c.name, about: about.trim().slice(0, 300), tags: tags.slice(0, 6), doc, thumb: url(`${u.id}/${id}.jpg`), preview: url(`${u.id}/${id}.mp4`), slots, w: c.w, h: c.h, dur: c.dur, uses: 0, remix_of: s.project.from?.id ?? null })
  if (error) { await st.remove([`${u.id}/${id}.mp4`, `${u.id}/${id}.jpg`]).catch(() => {}); err(error) }
  return id
}

export async function still(p: Project, compId: string, t: number): Promise<Blob> {
  const c = p.comps[compId], cv = new OffscreenCanvas(16, 16), r = new Renderer(cv, 1080)
  try {
    const k = Math.min(1, 540 / Math.max(c.w, c.h))
    await r.render(p, compId, t, { scale: k, samples: 1 })
    const o = new OffscreenCanvas(Math.round(c.w * k), Math.round(c.h * k)), x = o.getContext('2d')!
    x.fillStyle = '#000'; x.fillRect(0, 0, o.width, o.height); x.drawImage(cv, 0, 0, o.width, o.height)
    return await o.convertToBlob({ type: 'image/jpeg', quality: 0.82 })
  } finally { r.dispose() }
}

/** Slots of the open project still waiting for media (template media has no file behind it). */
export const useFill = create<{ open: boolean; slots: string[] }>(() => ({ open: false, slots: [] }))
export const emptySlots = (p: Project) => Object.values(p.assets).filter(a => !a.path && a.bytes === 0).map(a => a.id)

/** The edit inside a template. Getting it counts as a use, which pays the creator (once per person). */
async function docOf(t: Template): Promise<Project> {
  if (isReady(t.id)) { const p = (await import('./starters')).starterDoc(t.id); if (!p) throw new Error('That template isn’t there any more.'); return p }
  const kept = await savedDoc(t.id); if (kept) return check(kept)
  if (!online()) throw new Error('You’re offline. Save templates while you have a connection to use them any time.')
  if (!me()) throw new Error('Sign in to use templates. It’s free.')
  const { data, error } = await supa().rpc('use_template', { t: t.id }); err(error); void refreshCredits().catch(() => {})
  return check(JSON.parse(JSON.stringify(data)))
}
/** Open a copy, then ask for your media. A remix skips that step and goes straight to the editor. */
export async function useTemplate(t: Template, remix = false): Promise<boolean> {
  if (!(await confirmLeave())) return false
  const p = await docOf(t)
  p.id = uid('p'); p.name = remix && !isReady(t.id) ? `${t.name} remix` : t.name; if (!isReady(t.id)) p.from = { id: t.id, name: t.name, by: t.creator_name }
  openNew(p); set({ time: 0 }); void usedFonts()
  useFill.setState({ open: !remix, slots: Object.keys(p.assets) })
  return true
}
/** Start a new edit with the timing, effects, text and transitions of one of your own, and your new clips in it. */
export async function copyStyle(p: Project) {
  if (!(await confirmLeave())) return
  const { doc, slots } = toTemplateDoc(p, p.order[0]); if (!doc.comps[doc.order[0]].layers.length) throw new Error('That edit is empty.')
  openNew({ ...doc, id: uid('p'), name: `${p.name}, new clips` }); set({ time: 0, pps: 60 }); void usedFonts()
  useFill.setState({ open: slots > 0, slots: Object.keys(doc.assets) })
}
/** Keep a template on this device for when there's no connection. */
export const saveForLater = async (t: Template) => keepTemplate(t, await docOf(t))

/** Put several files in at once: each goes into the next empty spot of its kind. More spots than files start over with the first one. */
export async function fillAll(files: File[], on?: (n: number, all: number) => void): Promise<number> {
  const empty = () => useFill.getState().slots.filter(id => get().project.assets[id]?.bytes === 0), sound = (f: File) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f.name)
  const songs = files.filter(sound), seen = files.filter(f => !sound(f)), at = (audio: boolean) => empty().filter(id => (get().project.assets[id].kind === 'audio') === audio), looks = at(false), tunes = at(true)
  const todo: [string, File][] = [...(seen.length ? looks.map((id, i) => [id, seen[i % seen.length]] as [string, File]) : []), ...tunes.slice(0, songs.length).map((id, i) => [id, songs[i]] as [string, File])]
  // the same file twice is brought in once, and used in both places
  const had = new Map<File, string>(); let n = 0
  for (const [id, f] of todo) { on?.(n, todo.length); const a = await fillSlot(id, f, had.get(f)); if (a) had.set(f, a); n++ }
  return n
}

/** Put your file into a slot: the new media takes the slot's place, size and timing. */
export async function fillSlot(slot: string, f: File, again?: string): Promise<string | undefined> {
  const s0 = get().project.assets[slot]; if (!s0) return
  const [id] = again && get().project.assets[again] ? [again] : await importMedia([f], false)
  const a = id && get().project.assets[id]; if (!a) throw new Error('That file couldn’t be opened.')
  if ((s0.kind === 'audio') !== (a.kind === 'audio')) { edit('Remove file', p => { delete p.assets[id] }); throw new Error(s0.kind === 'audio' ? 'Pick a song or a video with sound.' : 'Pick a video or a photo.') }
  edit('Fill slot', p => {
    for (const c of Object.values(p.comps)) for (const l of c.layers) if (l.asset === slot) refit(l, s0, a)
    delete p.assets[slot]
  })
  return id
}

