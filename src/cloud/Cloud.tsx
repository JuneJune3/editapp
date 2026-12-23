import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Check, Copy, LogOut, MessageSquare, Send, Share2, Trash2, UserPlus, Users, X } from 'lucide-react'
import { cx, popup } from '../ui/bits'
import { fail, get, set as setS, toast, useS } from '../ui/store'
import { me, signIn, signOut, useAcc, type Provider } from './supa'
import { colorOf, dropRoom, inRoom, joinByCode, leaveRoom, listRooms, nameOf, openChat, openRoom, say, shareThis, useRoom, type Shared } from './room'
import './cloud.css'

/** Which cloud panel is open, if any. Both layouts use the same ones. */
type Panel = null | 'signin' | 'share' | 'join' | 'chat' | 'rooms'
const useUI = create<{ panel: Panel; after: Panel }>(() => ({ panel: null, after: null }))
export const shut = () => useUI.setState({ panel: null, after: null })
/** Open a panel, asking the person to sign in first if they haven't. */
export const openPanel = (p: Panel) => useUI.setState(me() || p === 'signin' ? { panel: p, after: null } : { panel: 'signin', after: p })
export const openSignIn = () => openPanel('signin')
export const openShare = () => openPanel(inRoom() ? 'share' : 'share')
export const openRooms = () => openPanel('rooms')
export const openJoin = () => openPanel('join')

const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || 'E'
export function Face({ id, name, size = 26, ring }: { id: string; name: string; size?: number; ring?: boolean }) {
  return <i className={cx('c-face', ring && 'ring')} title={name} aria-hidden="true" style={{ width: size, height: size, background: colorOf(id), fontSize: size * .42 }}>{initials(name)}</i>
}

// ---- sheet shell --------------------------------------------------------
function Sheet({ title, children, foot, onClose }: { title: string; children: React.ReactNode; foot?: React.ReactNode; onClose?: () => void }) {
  const close = onClose ?? shut, box = useRef<HTMLDivElement>(null)
  useEffect(() => { (box.current?.querySelector<HTMLElement>('input,button.pri') ?? box.current)?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [])
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
    <div className="c-sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1} onKeyDown={e => e.stopPropagation()}>
      <header><h2>{title}</h2><button className="x" aria-label="Close" onClick={close}><X size={18} /></button></header>
      <div className="c-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div></div>
}

// ---- sign in ------------------------------------------------------------
const GoogleMark = () => <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M45 24c0-1.6-.1-2.7-.4-4H24v7.5h12c-.2 2-1.5 5-4.4 7l6.7 5.2C42.2 36 45 30.6 45 24z" /><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.5-9.1l-7.1 5.5C8.1 41 15.4 46 24 46z" /><path fill="#FBBC05" d="M11.5 28.4c-.5-1.4-.7-2.9-.7-4.4s.3-3 .7-4.4l-7.1-5.5C2.9 17 2 20.4 2 24s.9 7 2.4 9.9l7.1-5.5z" /><path fill="#EA4335" d="M24 10.6c3.2 0 6 1.1 8.2 3.2l6.1-6.1C34.9 4.2 29.9 2 24 2 15.4 2 8.1 7 4.4 14.1l7.1 5.5c1.8-5.3 6.7-9 12.5-9z" /></svg>
const DiscordMark = () => <svg viewBox="0 0 24 18" width="19" height="19" aria-hidden="true" fill="#5865F2"><path d="M20.3 1.6A19.8 19.8 0 0 0 15.4.1l-.3.5c1.6.4 3 1 4.4 1.8a16.9 16.9 0 0 0-14.9 0A16 16 0 0 1 9 .6L8.7.1A19.7 19.7 0 0 0 3.7 1.6C.6 6.2-.3 10.8.2 15.3a19.9 19.9 0 0 0 6 3l1.2-2c-.7-.2-1.3-.5-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.3 0l.4.3c-.6.4-1.3.7-2 .9l1.3 2a19.8 19.8 0 0 0 6-3c.6-5.2-.8-9.8-3.6-13.7zM8 12.6c-1.2 0-2.1-1.1-2.1-2.4S6.8 7.8 8 7.8s2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4z" /></svg>

function SignIn() {
  const busy = useAcc(s => s.busy)
  const go = async (p: Provider) => { try { await signIn(p) } catch (e) { fail(e) } }
  return <Sheet title="Sign in">
    <p className="c-lead">You only need an account to edit with other people. Everything else works without one, and your clips stay on your device either way.</p>
    <div className="c-ways">
      <button disabled={busy} onClick={() => go('google')}><GoogleMark />Continue with Google</button>
      <button disabled={busy} onClick={() => go('discord')}><DiscordMark />Continue with Discord</button>
    </div>
    {busy && <p className="c-note">Finishing in your browser. Come back here when it's done.</p>}
    <p className="c-note">We get your name and picture from them, and nothing else. <a href="https://editapp.pages.dev/privacy.html" target="_blank" rel="noreferrer">What we keep</a></p>
  </Sheet>
}

// ---- share and invite ---------------------------------------------------
function Code({ code }: { code: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => { try { await navigator.clipboard.writeText(code); setDone(true); setTimeout(() => setDone(false), 1800) } catch { toast('Write the code down: ' + code) } }
  return <button className="c-code" onClick={copy} title="Copy the code">{code}{done ? <Check size={16} /> : <Copy size={16} />}</button>
}
function Share() {
  const r = useRoom(), who = me(), [busy, setBusy] = useState(false)
  const mine = r.owner === who?.id
  const start = async () => { setBusy(true); try { await shareThis(); toast('Lobby created. Give people the code.') } catch (e) { fail(e) } finally { setBusy(false) } }
  if (!r.id) return <Sheet title="Create a lobby" foot={<><button className="c-b" onClick={() => openPanel('join')}>I have a code</button><button className="c-b pri" disabled={busy} onClick={start}>{busy ? 'Creating…' : 'Create code'}</button></>}>
    <p className="c-lead">A lobby puts this project online so up to 5 people can edit it at the same time. Everyone sees the same timeline as it changes.</p>
    <p className="c-note">Clips stay on each person's own device, so everyone adds their own copy of the footage. Close the lobby whenever you like.</p>
  </Sheet>
  const people = [{ id: who!.id, name: 'You' }, ...r.mates.map(m => ({ id: m.id, name: m.name }))]
  return <Sheet title="Edit together" foot={<>
    {mine && <button className="c-b bad" onClick={async () => { try { await dropRoom(r.id!); toast('Sharing stopped. Your copy stays on this device.') } catch (e) { fail(e) } shut() }}><Trash2 size={15} />Stop sharing</button>}
    <button className="c-b" onClick={() => { void leaveRoom(); shut() }}><LogOut size={15} />Leave</button>
    <button className="c-b pri" onClick={shut}>Done</button></>}>
    <p className="c-lead">Give this code to the people you want in. They sign in, then pick <b>Join with a code</b>.</p>
    <Code code={r.code} />
    <h3 className="c-h">In this project <span>{people.length} of 5</span></h3>
    <ul className="c-people">{people.map(p => <li key={p.id}><Face id={p.id} name={p.name} /><b>{p.name}</b>{p.id === r.owner && <em>owner</em>}</li>)}</ul>
    <p className="c-note">Everyone here can change anything, and anyone can leave. Only the owner can stop sharing for all.</p>
  </Sheet>
}
function Join() {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => { const c = code.trim().toUpperCase(); if (c.length < 4) return; setBusy(true); try { await joinByCode(c); toast('You’re in. Add your own copies of the clips.'); shut() } catch (e) { fail(e) } finally { setBusy(false) } }
  return <Sheet title="Join with a code" foot={<><button className="c-b" onClick={() => openPanel('share')}>Back</button><button className="c-b pri" disabled={busy || code.trim().length < 4} onClick={go}>{busy ? 'Joining…' : 'Join'}</button></>}>
    <p className="c-lead">Type the 6-letter code the other person gave you.</p>
    <input className="c-in big" autoFocus value={code} maxLength={8} placeholder="ABC123" aria-label="Project code" onChange={e => setCode(e.target.value.toUpperCase())} onKeyDown={e => { if (e.key === 'Enter') void go() }} />
    <p className="c-note">Joining opens their project here. Your own projects are not touched.</p>
  </Sheet>
}

// ---- your shared projects ----------------------------------------------
export function Rooms() {
  const [list, setList] = useState<Shared[] | null>(null), who = me()
  useEffect(() => { void listRooms().then(setList).catch(e => { fail(e); setList([]) }) }, [])
  return <Sheet title="Shared projects" foot={<><button className="c-b" onClick={() => openPanel('join')}><UserPlus size={15} />Join with a code</button><button className="c-b pri" onClick={shut}>Close</button></>}>
    {!list ? <p className="c-lead">Looking…</p> : list.length === 0 ? <p className="c-lead">Nothing shared yet. Open a project and pick <b>Edit together</b> to start, or join one with a code.</p>
      : <ul className="c-rooms">{list.map(r => <li key={r.id}><button onClick={async () => { try { await openRoom(r.id); shut() } catch (e) { fail(e) } }}><b>{r.name}</b><span>{r.people} {r.people === 1 ? 'person' : 'people'} · code {r.code}{r.owner === who?.id ? ' · yours' : ''}</span></button></li>)}</ul>}
  </Sheet>
}

// ---- chat ---------------------------------------------------------------
export function Chat() {
  const r = useRoom(), [text, setText] = useState(''), list = useRef<HTMLDivElement>(null), who = me()
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [r.notes.length])
  useEffect(() => { openChat(true); return () => openChat(false) }, [])
  if (!r.id) return null
  const send = () => { const t = text.trim(); if (!t) return; setText(''); void say(t) }
  return <aside className="c-chat" aria-label="Project chat">
    <header><MessageSquare size={15} /><b>Chat</b><button className="x" aria-label="Close chat" onClick={shut}><X size={16} /></button></header>
    <div className="c-msgs" ref={list}>
      {r.notes.length === 0 && <p className="c-note">Nothing here yet. Say hello.</p>}
      {r.notes.map(n => <p key={n.id} className={cx('c-msg', n.person === who?.id && 'mine')}><Face id={n.person} name={nameOf(n.person)} size={20} /><span><b style={{ color: colorOf(n.person) }}>{nameOf(n.person)}</b>{n.body}</span></p>)}
    </div>
    <form onSubmit={e => { e.preventDefault(); send() }} onKeyDown={e => e.stopPropagation()}>
      <input className="c-in" value={text} maxLength={2000} placeholder="Message" aria-label="Message" onChange={e => setText(e.target.value)} />
      <button className="x" aria-label="Send" disabled={!text.trim()}><Send size={16} /></button>
    </form>
  </aside>
}

// ---- the bits that sit in the editor ------------------------------------
/** Who else is here, with a way to share and to chat. */
export function MatesBar({ small }: { small?: boolean }) {
  const r = useRoom(), ready = useAcc(s => s.ready), who = useAcc(s => s.me)
  if (!ready) return null
  if (!r.id) return <button className={cx('c-share', small && 'sm')} onClick={() => openPanel('share')} title="Edit this project with other people"><Share2 size={small ? 17 : 15} />{!small && 'Share'}</button>
  return <span className="c-mates">
    <button className="c-faces" onClick={() => openPanel('share')} title="Who is here">
      {who && <Face id={who.id} name="You" size={small ? 24 : 22} ring />}
      {r.mates.slice(0, 4).map(m => <Face key={m.id} id={m.id} name={m.name} size={small ? 24 : 22} ring />)}
      {r.mates.length > 4 && <i className="c-face more" style={{ width: small ? 24 : 22, height: small ? 24 : 22 }}>+{r.mates.length - 4}</i>}
    </button>
    <button className={cx('c-chatbtn', r.unread > 0 && 'new')} onClick={() => openPanel('chat')} title="Chat" aria-label={r.unread ? `Chat, ${r.unread} new` : 'Chat'}><MessageSquare size={small ? 17 : 15} />{r.unread > 0 && <em>{r.unread > 9 ? '9+' : r.unread}</em>}</button>
  </span>
}

/** The account button for the Pro menu bar. */
export function AccountBtn() {
  const who = useAcc(s => s.me), ready = useAcc(s => s.ready)
  if (!ready) return null
  if (!who) return <button className="c-signin" onClick={openSignIn}>Sign in</button>
  const menu = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup([{ label: who.name, off: true }, '-', { label: 'Shared projects…', run: () => openPanel('rooms') }, { label: 'Edit together…', run: () => openPanel('share') }, '-', { label: 'Sign out', run: () => { void leaveRoom(false); void signOut() } }], b.right - 210, b.bottom + 2, 210)
  }
  return <button className="c-acc" onClick={menu} title={who.name}><Face id={who.id} name={who.name} size={22} /></button>
}

/** Other people's pointers, drawn over the picture. */
export function Cursors({ z, ox, oy, comp }: { z: number; ox: number; oy: number; comp: string }) {
  const mates = useRoom(s => s.mates)
  return <>{mates.filter(m => m.comp === comp && m.x !== undefined && m.y !== undefined).map(m => <g key={m.id} className="c-cur" transform={`translate(${m.x! * z + ox} ${m.y! * z + oy})`}>
    <path d="M0 0L0 14L3.6 10.6L6 16L9 14.6L6.6 9.4L11 9Z" fill={m.color} stroke="#000" strokeWidth=".8" strokeLinejoin="round" />
    <text x="13" y="16" fill={m.color}>{m.name}</text>
  </g>)}</>
}
/** Where other people's playheads are. */
export function MateHeads({ xOf }: { xOf: (t: number) => number }) {
  const mates = useRoom(s => s.mates), c = useS(s => s.comp)
  return <>{mates.filter(m => m.comp === c && typeof m.t === 'number').map(m => <i key={m.id} className="c-head" title={m.name} style={{ left: xOf(m.t!), background: m.color }} />)}</>
}

/** One mount point for every cloud panel. */
export function CloudUI() {
  const panel = useUI(s => s.panel), after = useUI(s => s.after), who = useAcc(s => s.me), room = useRoom(s => s.id)
  useEffect(() => { if (who && panel === 'signin' && after) useUI.setState({ panel: after, after: null }) }, [who, panel, after])
  useEffect(() => { if (panel === 'chat' && !room) shut() }, [panel, room])
  if (panel === 'signin') return <SignIn />
  if (panel === 'share') return <Share />
  if (panel === 'join') return <Join />
  if (panel === 'rooms') return <Rooms />
  if (panel === 'chat') return <Chat />
  return null
}

/** The shared-projects row for a home screen. */
export function SharedHome({ mobile }: { mobile?: boolean }) {
  const who = useAcc(s => s.me), ready = useAcc(s => s.ready)
  if (!ready) return null
  return <div className={cx('c-home', mobile && 'm')}>
    <button className="pri" onClick={() => openPanel(who ? 'share' : 'signin')}><Users size={16} />{who ? 'Create a lobby' : 'Edit with friends'}</button>
    {who && <button onClick={() => openPanel('join')}><UserPlus size={16} />Join with a code</button>}
    {who && <button onClick={() => openPanel('rooms')}><Users size={16} />My lobbies</button>}
  </div>
}
export { useUI }
void get; void setS
