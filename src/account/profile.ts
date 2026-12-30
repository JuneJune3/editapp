import { endPlus, loadPlus } from './plus'
import { create } from 'zustand'
import { refreshCredits } from '../ai/builtin'
import { plain } from '../cloud/net'
import { me, setNick, setPhoto, signOut, supa, useAcc } from '../cloud/supa'
import { doors } from '../cloud/links'
import { leaveRoom } from '../cloud/room'
import { getData, setData } from '../ui/platform'
import { fail, toast } from '../ui/store'

export interface Profile {
  id: string
  name: string
  username: string
  bio: string
  reach: 'friends' | 'nobody'
  invite: string
  mine: string
  joined: number
  invited: boolean
  made_at: string
  email: string | null
  password: boolean
  supporter: string | null
  thanks: 'no' | 'yes' | 'hidden'
  tipped: number
}
export const useProfile = create<{ p: Profile | null; admin: boolean }>(() => ({ p: null, admin: false }))
export async function loadProfile() {
  if (!me()) return useProfile.setState({ p: null, admin: false })
  const [{ data, error }, a] = await Promise.all([supa().rpc('my_profile'), supa().rpc('is_admin')])
  if (error) throw plain(error)
  if (data) {
    useProfile.setState({ p: data as Profile, admin: !!a.data })
    setNick((data as Profile).id, (data as Profile).name)
  }
}
export async function saveProfile(v: Partial<Pick<Profile, 'name' | 'username' | 'bio' | 'reach'>>) {
  const who = me()
  if (!who) return
  const { error } = await supa().from('people').update(v).eq('id', who.id)
  if (error) throw said(error)
  if (useMine.getState().l?.length) void loadMine()
  await loadProfile()
}
// ---- several profiles under one sign-in
export interface Mine {
  id: string
  name: string
  username: string
  bio: string
  on: boolean
  first: boolean
  templates: number
}
export const MOST_PROFILES = 5
/** Null until the server says it has profiles at all. An empty list means there's only the one everyone starts with. */
export const useMine = create<{ l: Mine[] | null }>(() => ({ l: null }))
export async function loadMine() {
  const who = me()
  if (!who) return useMine.setState({ l: null })
  const { data, error } = await supa().rpc('my_profiles')
  if (error || me()?.id !== who.id) return
  const l = (data ?? []) as Mine[]
  useMine.setState({ l })
  await setPhoto(who.id, !l.length || !!l.find(x => x.on)?.first)
}
const said = (error: { message: string }) =>
  /people_username_ok/.test(error.message)
    ? new Error('Usernames are 3 to 20 letters, numbers or underscores.')
    : /people_username|duplicate/.test(error.message)
      ? new Error('That username is taken.')
      : plain(error)
const profileCall = async (f: string, a: object) => {
  const { error } = await supa().rpc(f, a)
  if (error) throw said(error)
  await Promise.all([loadProfile(), loadMine()])
}
export const addProfile = (name: string, username: string) => profileCall('add_profile', { name, username })
export const switchProfile = (id: string) => profileCall('use_profile', { p: id })
export const dropProfile = (id: string) => profileCall('drop_profile', { p: id })

/** Take everything out of the account and close it. Projects on this device stay. */
export async function deleteAccount() {
  const who = me()
  if (!who) return
  await endPlus()
  await leaveRoom(false)
  for (const b of ['templates', 'entries']) {
    // files have to be removed one by one, before the account that owns them is gone
    const { data } = await supa()
      .from(b)
      .select('id' + (b === 'entries' ? ', challenge' : ''))
      .eq(b === 'entries' ? 'person' : 'creator', who.id)
    const names = ((data ?? []) as unknown as { id: string; challenge?: number }[]).flatMap(x =>
      ['mp4', 'jpg'].map(e => `${who.id}/${b === 'entries' ? x.challenge : x.id}.${e}`),
    )
    if (names.length) await supa().storage.from(b).remove(names)
  }
  for (const skip of [0, 40]) {
    const { data } = await supa().rpc('find_sounds', { mine: true, skip })
    const names = ((data ?? []) as { id: string }[]).map(s => `${who.id}/${s.id}.m4a`)
    if (names.length) await supa().storage.from('sounds').remove(names)
  }
  const { data: clips } = await supa().rpc('old_battle_files', { everything: true })
  if (clips?.length)
    await supa()
      .storage.from('battles')
      .remove(clips as string[])
  const { error } = await supa().rpc('delete_me')
  if (error) throw plain(error)
  await signOut()
}
doors.invite = async code => {
  try {
    const { data, error } = await supa().rpc('use_invite', { c: code })
    if (error) throw plain(error)
    toast(`Welcome! You both got ${data} AI credits.`)
    void refreshCredits()
    void loadProfile()
  } catch (e) {
    fail(e)
  }
}
/** The privacy page promises this: people who already had an account hear about it when what we keep changes. */
const POLICY = '2026-12-30'
async function tellChanges() {
  const p = useProfile.getState().p
  if (!p || (await getData('policy', '')) === POLICY) return
  await setData('policy', POLICY)
  if (Date.parse(p.made_at) < Date.parse('2026-12-30T00:00:00Z'))
    toast('The privacy page and terms are updated: they now cover sounds, comments, several profiles and the Plus free trial.', false, {
      label: 'Read it',
      run: () => window.open('https://editapp.pages.dev/privacy.html', '_blank'),
    })
}
/** Right after someone signs up, once: they can have a password as well as Google or Discord. */
async function offerPassword() {
  const p = useProfile.getState().p
  if (!p?.email || p.password || Date.now() - +new Date(p.made_at) > 15 * 60e3 || (await getData('pw-asked', '')) === p.id) return
  await setData('pw-asked', p.id)
  toast('You’re in! You can also add a password, to sign in without Google or Discord.', false, {
    label: 'Add one',
    run: () => doors.password?.(''),
  })
}
export function startProfile() {
  useProfile.subscribe((a, b) => {
    if (a.p && !b.p) {
      void tellChanges()
      void offerPassword()
      void loadPlus().catch(() => {})
    }
  })
  void loadProfile().catch(() => {})
  void loadMine().catch(() => {})
  useAcc.subscribe((a, b) => {
    if (a.me?.id === b.me?.id) return
    useMine.setState({ l: null })
    void loadProfile().catch(() => {})
    void loadMine().catch(() => {})
  })
}
