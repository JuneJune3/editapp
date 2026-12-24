import { endPlus } from './plus'
import { create } from 'zustand'
import { refreshCredits } from '../ai/builtin'
import { plain } from '../cloud/net'
import { me, setNick, signOut, supa, useAcc } from '../cloud/supa'
import { doors } from '../cloud/links'
import { leaveRoom } from '../cloud/room'
import { getData, setData } from '../ui/platform'
import { fail, toast } from '../ui/store'

export interface Profile { id: string; name: string; username: string; bio: string; reach: 'friends' | 'nobody'; invite: string; mine: string; joined: number; invited: boolean; made_at: string }
export const useProfile = create<{ p: Profile | null; admin: boolean }>(() => ({ p: null, admin: false }))
export async function loadProfile() {
  if (!me()) return useProfile.setState({ p: null, admin: false })
  const [{ data, error }, a] = await Promise.all([supa().rpc('my_profile'), supa().rpc('is_admin')])
  if (error) throw plain(error)
  if (data) { useProfile.setState({ p: data as Profile, admin: !!a.data }); setNick((data as Profile).id, (data as Profile).name) }
}
export async function saveProfile(v: Partial<Pick<Profile, 'name' | 'username' | 'bio' | 'reach'>>) {
  const who = me(); if (!who) return
  const { error } = await supa().from('people').update(v).eq('id', who.id)
  if (error) throw /people_username_ok/.test(error.message) ? new Error('Usernames are 3 to 20 letters, numbers or underscores.') : /people_username|duplicate/.test(error.message) ? new Error('That username is taken.') : plain(error)
  await loadProfile()
}
/** Take everything out of the account and close it. Projects on this device stay. */
export async function deleteAccount() {
  const who = me(); if (!who) return
  await endPlus()
  await leaveRoom(false)
  for (const b of ['templates', 'entries']) {
    // files have to be removed one by one, before the account that owns them is gone
    const { data } = await supa().from(b).select('id' + (b === 'entries' ? ', challenge' : '')).eq(b === 'entries' ? 'person' : 'creator', who.id)
    const names = ((data ?? []) as unknown as { id: string; challenge?: number }[]).flatMap(x => ['mp4', 'jpg'].map(e => `${who.id}/${b === 'entries' ? x.challenge : x.id}.${e}`)); if (names.length) await supa().storage.from(b).remove(names)
  }
  const { error } = await supa().rpc('delete_me'); if (error) throw plain(error)
  await signOut()
}
doors.invite = async code => {
  try { const { data, error } = await supa().rpc('use_invite', { c: code }); if (error) throw plain(error); toast(`Welcome! You both got ${data} AI credits.`); void refreshCredits(); void loadProfile() } catch (e) { fail(e) }
}
/** The privacy page promises this: people who already had an account hear about it when what we keep changes. */
const POLICY = '2026-12-24'
async function tellChanges() {
  const p = useProfile.getState().p; if (!p || await getData('policy', '') === POLICY) return
  await setData('policy', POLICY)
  if (p.made_at < POLICY) toast('New: projects are kept in your account now, so you can open them anywhere. Settings turns that off, and the privacy page says what we keep.', false, { label: 'Read it', run: () => window.open('https://editapp.pages.dev/privacy.html', '_blank') })
}
export function startProfile() { useProfile.subscribe((a, b) => { if (a.p && !b.p) void tellChanges() }); void loadProfile().catch(() => {}); useAcc.subscribe((a, b) => { if (a.me?.id !== b.me?.id) void loadProfile().catch(() => {}) }) }
