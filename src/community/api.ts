import { exportMp4 } from '../engine/exporter'
import type { Project } from '../core/types'
import { me, supa } from '../cloud/supa'
import { plain } from '../cloud/net'
import { usedFonts } from '../ui/persist'
import { still, type Creator, type Template } from '../templates/api'

/** The weekly challenge: one theme a week, one video per person, everyone votes. */
export interface Theme { id: number; week: string; title: string; about: string; closed: boolean }
export interface Entry { id: string; challenge: number; person: string; person_name: string; title: string; video: string; thumb: string | null; w: number; h: number; dur: number; votes: number; status: 'waiting' | 'live' | 'hidden'; place: number | null; at: string }
export const PRIZES = [50, 30, 15]
export const LONGEST = 60
const err = (e: { message: string } | null) => { if (e) throw plain(e) }

export async function challenge(): Promise<Theme> { const { data, error } = await supa().rpc('this_challenge'); err(error); return data as Theme }
export async function entries(id: number): Promise<{ list: Entry[]; votes: string[] }> {
  const who = me(), [a, b] = await Promise.all([supa().from('entries').select('*').eq('challenge', id).order('votes', { ascending: false }).order('at').limit(200), who ? supa().from('votes').select('entry').eq('person', who.id).limit(1000) : null])
  err(a.error); return { list: (a.data ?? []) as Entry[], votes: (b?.data ?? []).map((v: { entry: string }) => v.entry) }
}
/** The last finished week and its winners. */
export async function winners(before: string): Promise<{ theme: Theme; list: Entry[] } | null> {
  const { data } = await supa().from('challenges').select('*').lt('week', before).eq('closed', true).order('week', { ascending: false }).limit(1).maybeSingle(); if (!data) return null
  const r = await supa().from('entries').select('*').eq('challenge', data.id).not('place', 'is', null).order('place'); return { theme: data as Theme, list: (r.data ?? []) as Entry[] }
}
export async function vote(id: string): Promise<{ votes: number; mine: boolean }> { const { data, error } = await supa().rpc('vote_entry', { e: id }); err(error); return (data as { votes: number; mine: boolean }[])[0] }
/** When this week's voting ends: Monday 00:00 UTC. */
export const ends = (t: Theme) => +new Date(t.week + 'T00:00:00Z') + 7 * 864e5

export async function enter(t: Theme, p: Project, compId: string, title: string, on: (s: string) => void): Promise<Entry> {
  const u = me(); if (!u) throw new Error('Sign in first.')
  const c = p.comps[compId], len = Math.min(c.dur, LONGEST + .9); await usedFonts()
  // the file has to stay under 8 MB, so longer edits get a lower bitrate
  const mbps = Math.min(4, 7.2 * 8 / len - .27), short = mbps < 1.2 ? 480 : 720
  on('Making your video…')
  const r = await exportMp4(p, { comp: compId, height: Math.min(short, Math.min(c.w, c.h)), fps: Math.min(30, c.fps), mbps, range: [0, len], samples: 4 }, (d, n) => on(`Making your video… ${Math.round(d / n * 100)}%`)).done
  if (!r.ok || !r.blob) throw new Error('The video couldn’t be made.')
  if (r.blob.size > 8.3e6) throw new Error('The video came out too big. Try a shorter edit.')
  const cover = await still(p, compId, Math.min(len / 2, 1.5)), st = supa().storage.from('entries'), name = `${u.id}/${t.id}`
  on('Uploading…')
  for (const [e, b, type] of [['mp4', r.blob, 'video/mp4'], ['jpg', cover, 'image/jpeg']] as const) { const { error } = await st.upload(`${name}.${e}`, b, { contentType: type, upsert: false }); err(error) }
  const url = (e: string) => st.getPublicUrl(`${name}.${e}`).data.publicUrl
  const { data, error } = await supa().from('entries').insert({ challenge: t.id, title: title.trim().slice(0, 60), video: url('mp4'), thumb: url('jpg'), w: c.w, h: c.h, dur: len }).select('*').single()
  if (error) { await st.remove([`${name}.mp4`, `${name}.jpg`]).catch(() => {}); err(error) }
  return data as Entry
}
export async function leaveChallenge(e: Entry) { const { error } = await supa().from('entries').delete().eq('id', e.id); err(error); await supa().storage.from('entries').remove([`${e.person}/${e.challenge}.mp4`, `${e.person}/${e.challenge}.jpg`]).catch(() => {}) }

// ---- creators -------------------------------------------------------------------------------------
export interface CreatorPage { person: string; name: string; username: string; about: string; links: string; since: string; uses: number; supporter?: boolean; templates: Template[] }
export async function creatorPage(handle: string): Promise<CreatorPage | null> { const { data, error } = await supa().rpc('creator_page', { handle }); err(error); return data as CreatorPage | null }

// ---- the app owner's list of things to look at ------------------------------------------------------
export interface Reported { kind: 'template' | 'entry' | 'person'; target: string; n: number; why: string | null; name: string }
export interface InboxT { creators: Creator[]; entries: Entry[]; reports: Reported[] }
export async function inbox(): Promise<InboxT> { const { data, error } = await supa().rpc('owner_inbox'); err(error); if (!data) throw new Error('Only the app owner can see this.'); return data as InboxT }
export async function reviewEntry(id: string, ok: boolean) { const { error } = await supa().rpc('review_entry', { e: id, ok }); err(error) }
export async function settle(r: Reported, hide: boolean) { const { error } = await supa().rpc('settle_report', { k: r.kind, t: r.target, hide }); err(error) }
export async function setTheme(title: string, about: string, next: boolean) { const { error } = await supa().rpc('set_theme', { t: title, a: about, next }); err(error) }
