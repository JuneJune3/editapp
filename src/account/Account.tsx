import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { ArrowLeft, BadgeCheck, ChevronRight, CircleUser, Gift, Inbox, LogOut, Settings as Gear, Sparkles, Trash2, Trophy, Users, X } from 'lucide-react'
import { refreshCredits, useCredits } from '../ai/builtin'
import { CopyBtn, Face, openSignIn, shareLink } from '../cloud/Cloud'
import { unread, usePals } from '../cloud/friends'
import { SITE } from '../cloud/linkparse'
import { leaveRoom } from '../cloud/room'
import { signOut, useAcc } from '../cloud/supa'
import { openChallenge } from '../community/Challenge'
import { openInbox } from '../community/Inbox'
import { openTemplates } from '../templates/Templates'
import { cx } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { Friends } from './Friends'
import { deleteAccount, loadProfile, saveProfile, useProfile, type Profile } from './profile'
import { change, useSettings } from './settings'
import { SettingsPage } from './SettingsPage'
import './account.css'

/** Your account: who you are, your friends, and how the app behaves. */
export type AccountTab = 'me' | 'friends' | 'settings'
export const useAccount = create<{ open: boolean; tab: AccountTab; add: string }>(() => ({ open: false, tab: 'me', add: '' }))
export const openAccount = (tab: AccountTab = 'me', add = '') => useAccount.setState({ open: true, tab, add })
export const closeAccount = () => useAccount.setState({ open: false, add: '' })

function EditProfile({ p, done }: { p: Profile; done: () => void }) {
  const [name, setName] = useState(p.name), [user, setUser] = useState(p.username), [bio, setBio] = useState(p.bio), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); setErr(''); try { await saveProfile({ name: name.trim(), username: user, bio: bio.trim() }); done() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  return <form className="ac-form" onSubmit={e => { e.preventDefault(); void save() }}>
    <label>Name<input className="c-in" value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
    <label>Username<span className="ac-at"><i>@</i><input className="c-in" value={user} maxLength={20} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => setUser(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /></span><small>Friends use this to find you.</small></label>
    <label>About you<textarea className="c-in" rows={2} value={bio} maxLength={160} placeholder="What do you edit?" onChange={e => setBio(e.target.value)} /><small>{160 - bio.length} left</small></label>
    {err && <p className="ac-err" role="alert">{err}</p>}
    <div className="ac-btns"><button type="button" className="c-b" onClick={done}>Cancel</button><button className="c-b pri" disabled={busy || !name.trim() || user.length < 3}>{busy ? 'Saving…' : 'Save'}</button></div></form>
}

function Me() {
  const who = useAcc(s => s.me), { p, admin } = useProfile(), credits = useCredits(s => s.c), ending = useSettings(s => s.ending), [edit, setEdit] = useState(false), [bye, setBye] = useState(false), [busy, setBusy] = useState(false)
  useEffect(() => { if (who) { void loadProfile().catch(() => {}); void refreshCredits().catch(() => {}) } }, [who?.id])
  if (!who) return <div className="ac-out"><CircleUser size={40} /><h3>You're not signed in</h3><p>Everything on this device works without an account. Sign in to edit with friends, call and text them, use templates and free AI credits, and open your projects anywhere.</p><button className="c-b pri" onClick={openSignIn}>Sign in</button></div>
  const invite = p ? `${SITE}/hi/${p.invite}` : ''
  return <>
    <section className="ac-who"><Face id={who.id} name={p?.name ?? who.name} size={64} /><div><h3>{p?.name ?? who.name}</h3><span>{p ? '@' + p.username : ' '}</span>{p?.bio && <p>{p.bio}</p>}</div>{!edit && p && <button className="c-b" onClick={() => setEdit(true)}>Edit</button>}</section>
    {edit && p && <EditProfile p={p} done={() => setEdit(false)} />}
    <section className="ac-card"><header><Sparkles size={17} /><h4>AI credits</h4><b>{credits ? credits.daily + credits.earned : '–'}</b></header>
      {credits && <p>{credits.daily} of today's {credits.per_day} free ones, and {credits.earned} earned. Earned credits never run out.</p>}
      <ul className="ac-ways">
        <li><Users size={15} /><span>Invite a friend</span><em>+20 each</em></li>
        <li><Trophy size={15} /><button className="c-link" onClick={() => { closeAccount(); openChallenge() }}>Win the weekly challenge</button><em>up to +50</em></li>
        <li><BadgeCheck size={15} /><button className="c-link" onClick={() => { closeAccount(); openTemplates('creator') }}>Share templates as a creator</button><em>+2 per person</em></li>
        <li><Gift size={15} /><label><input type="checkbox" checked={ending} onChange={e => change({ ending: e.target.checked })} />Add the “Made with EditApp” ending</label><em>+3 a day</em></li>
      </ul></section>
    {p && <section className="ac-card"><header><Users size={17} /><h4>Invite friends</h4></header>
      <p>You and a new friend both get 20 credits when they sign up with your link.{p.joined > 0 ? ` ${p.joined} ${p.joined === 1 ? 'person has' : 'people have'} joined with it.` : ''}</p>
      <div className="ac-link"><code>{invite.replace('https://', '')}</code><CopyBtn text={invite} label="Copy" /><button className="c-b pri" onClick={() => void shareLink('Edit videos with me on EditApp', invite)}>Share</button></div></section>}
    <section className="ac-list">
      {admin && <button onClick={() => { closeAccount(); openInbox() }}><Inbox size={17} />Things to review<ChevronRight size={16} /></button>}
      <button onClick={async () => { await leaveRoom(false); await signOut(); closeAccount(); toast('Signed out. Your projects are still on this device.') }}><LogOut size={17} />Sign out</button>
      <button className="bad" onClick={() => setBye(!bye)}><Trash2 size={17} />Delete my account</button>
    </section>
    {bye && <section className="ac-card bad"><h4>Delete your account?</h4><p>This removes your profile, friends, messages, lobbies you own, templates, challenge videos, credits and the projects kept in your account, for good. Projects on this device stay.</p><div className="ac-btns"><button className="c-b" onClick={() => setBye(false)}>Keep it</button><button className="c-b pri bad" disabled={busy} onClick={async () => { setBusy(true); try { await deleteAccount(); closeAccount(); toast('Your account is deleted.') } catch (e) { fail(e) } finally { setBusy(false) } }}>{busy ? 'Deleting…' : 'Delete everything'}</button></div></section>}
  </>
}

export function Account() {
  const { open, tab } = useAccount(), who = useAcc(s => s.me), news = usePals(unread), talking = usePals(s => s.open)
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeAccount() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [open])
  if (!open) return null
  const TABS: [AccountTab, string, any][] = [['me', 'You', CircleUser], ['friends', 'Friends', Users], ['settings', 'Settings', Gear]]
  return <div className="c-veil ac-veil" onPointerDown={e => { if (e.target === e.currentTarget) closeAccount() }}>
    <div className={cx('ac', tab === 'friends' && talking && 'chatting')} role="dialog" aria-modal="true" aria-label="Your account" onKeyDown={e => e.stopPropagation()}>
      <nav role="tablist" aria-label="Account">{TABS.map(([k, n, I]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => openAccount(k)}><I size={18} /><span>{n}</span>{k === 'friends' && news > 0 && <em>{news}</em>}</button>)}</nav>
      <header><button className="x back" aria-label="Close" onClick={closeAccount}><ArrowLeft size={20} /></button><h2>{TABS.find(t => t[0] === tab)![1]}</h2><button className="x" aria-label="Close" onClick={closeAccount}><X size={18} /></button></header>
      <div className={cx('ac-page', tab)}>{tab === 'me' ? <Me /> : tab === 'friends' ? who ? <Friends /> : <Me /> : <SettingsPage />}</div>
    </div></div>
}
