import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Check, CloudOff, Copy, Link2, LogOut, MessageSquare, Phone, PhoneOff, Share2, Trash2, UserPlus, Users, X } from 'lucide-react'
import { cx } from '../ui/bits'
import { fail, toast, useS } from '../ui/store'
import { openAccount } from '../account/Account'
import { joinLobbyVoice, leaveLobbyVoice } from './call'
import { isOn, sendDm, unread, usePals } from './friends'
import { linkTo } from './linkparse'
import { doors, follow, forgetAfter, useAfter } from './links'
import { useNet } from './net'
import { QR } from './QR'
import { initials } from './initials'
import { me, signIn, useAcc, type Provider, signInPassword } from './supa'
import {
  codeIn,
  colorOf,
  DEVICE,
  dropRoom,
  joinByCode,
  leaveRoom,
  listRooms,
  openRoom,
  quitRoom,
  shareThis,
  useRoom,
  type Shared,
} from './room'
import { openTeam } from './Team'
import { useVoice } from './voice'
import './cloud.css'

/** Which cloud panel is open, if any. Both layouts use the same ones. */
type Panel = null | 'signin' | 'share' | 'join' | 'rooms'
const useUI = create<{ panel: Panel; after: Panel; code: string }>(() => ({ panel: null, after: null, code: '' }))
const shut = () => {
  useUI.setState({ panel: null, after: null, code: '' })
  if (useAfter.getState().go && !me()) forgetAfter()
}
/** Open a panel, asking the person to sign in first if they haven't. */
export const openPanel = (p: Panel) =>
  useUI.setState(me() || p === 'signin' || p === 'join' ? { panel: p, after: null } : { panel: 'signin', after: p })
export const openSignIn = () => openPanel('signin')
doors.join = code => useUI.setState({ panel: 'join', after: null, code })

export function Face({
  id,
  name,
  size = 26,
  ring,
  on,
  talking,
}: {
  id: string
  name: string
  size?: number
  ring?: boolean
  on?: boolean
  talking?: boolean
}) {
  // your own photo, from Google or Discord. The letters are under it, so they show if it can't load
  const mine = useAcc(s => (s.me?.id === id ? s.me.avatar : null)),
    [bad, setBad] = useState(''),
    pic = mine && /^https:\/\/(lh3\.googleusercontent\.com|cdn\.discordapp\.com)\//.test(mine) && bad !== mine ? mine : null
  return (
    <i
      className={cx('c-face', ring && 'ring', talking && 'talk')}
      title={name}
      aria-hidden="true"
      style={{ width: size, height: size, background: colorOf(id), fontSize: size * 0.42 }}
    >
      {initials(name)}
      {pic && <img src={pic} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setBad(pic)} />}
      {on !== undefined && <u className={cx(on && 'on')} />}
    </i>
  )
}

// ---- sheet shell --------------------------------------------------------
export function Sheet({
  title,
  children,
  foot,
  onClose,
  wide,
}: {
  title: string
  children: React.ReactNode
  foot?: React.ReactNode
  onClose?: () => void
  wide?: boolean
}) {
  const close = onClose ?? shut,
    box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ;(box.current?.querySelector<HTMLElement>('input,button.pri') ?? box.current)?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [])
  return (
    <div
      className="c-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className={cx('c-sheet', wide && 'wide')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={box}
        tabIndex={-1}
        onKeyDown={e => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button className="x" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="c-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

// ---- sign in ------------------------------------------------------------
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M45 24c0-1.6-.1-2.7-.4-4H24v7.5h12c-.2 2-1.5 5-4.4 7l6.7 5.2C42.2 36 45 30.6 45 24z" />
    <path
      fill="#34A853"
      d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.5-9.1l-7.1 5.5C8.1 41 15.4 46 24 46z"
    />
    <path fill="#FBBC05" d="M11.5 28.4c-.5-1.4-.7-2.9-.7-4.4s.3-3 .7-4.4l-7.1-5.5C2.9 17 2 20.4 2 24s.9 7 2.4 9.9l7.1-5.5z" />
    <path
      fill="#EA4335"
      d="M24 10.6c3.2 0 6 1.1 8.2 3.2l6.1-6.1C34.9 4.2 29.9 2 24 2 15.4 2 8.1 7 4.4 14.1l7.1 5.5c1.8-5.3 6.7-9 12.5-9z"
    />
  </svg>
)
const DiscordMark = () => (
  <svg viewBox="0 0 24 18" width="19" height="19" aria-hidden="true" fill="#5865F2">
    <path d="M20.3 1.6A19.8 19.8 0 0 0 15.4.1l-.3.5c1.6.4 3 1 4.4 1.8a16.9 16.9 0 0 0-14.9 0A16 16 0 0 1 9 .6L8.7.1A19.7 19.7 0 0 0 3.7 1.6C.6 6.2-.3 10.8.2 15.3a19.9 19.9 0 0 0 6 3l1.2-2c-.7-.2-1.3-.5-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.3 0l.4.3c-.6.4-1.3.7-2 .9l1.3 2a19.8 19.8 0 0 0 6-3c.6-5.2-.8-9.8-3.6-13.7zM8 12.6c-1.2 0-2.1-1.1-2.1-2.4S6.8 7.8 8 7.8s2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4z" />
  </svg>
)

function WithPassword() {
  const [email, setEmail] = useState(''),
    [pw, setPw] = useState(''),
    [err, setErr] = useState(''),
    busy = useAcc(s => s.busy),
    on = useNet(s => s.on)
  const go = async () => {
    setErr('')
    try {
      await signInPassword(email, pw)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <form
      className="c-pw"
      onSubmit={e => {
        e.preventDefault()
        void go()
      }}
    >
      <input
        className="c-in"
        type="email"
        name="email"
        autoComplete="username"
        placeholder="Email"
        aria-label="Email"
        autoCapitalize="none"
        value={email}
        onChange={e => setEmail(e.target.value)}
      />
      <input
        className="c-in"
        type="password"
        name="password"
        autoComplete="current-password"
        placeholder="Password"
        aria-label="Password"
        value={pw}
        onChange={e => setPw(e.target.value)}
      />
      {err && (
        <p className="ac-err" role="alert">
          {err}
        </p>
      )}
      <button className="c-b pri" disabled={busy || !on || !email.includes('@') || !pw}>
        Sign in
      </button>
      <p className="c-note">Forgot it? Sign in with Google or Discord above, then change it under your account.</p>
    </form>
  )
}

function SignIn() {
  const [typed, setTyped] = useState(false)
  const busy = useAcc(s => s.busy),
    on = useNet(s => s.on),
    go = useAfter(s => s.go)
  const start = async (p: Provider) => {
    try {
      await signIn(p)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Sheet title="Sign in">
      <p className="c-lead">
        {go?.to === 'join' ? (
          <>
            Sign in once, and you'll go straight into the project with code <b>{go.id}</b>.
          </>
        ) : go?.to === 'invite' ? (
          'Sign in to claim your free AI credits.'
        ) : (
          'An account lets you edit with friends, call and text them, and find your projects on every device. Editing on your own never needs one.'
        )}
      </p>
      <div className="c-ways">
        <button disabled={busy || !on} onClick={() => start('google')}>
          <GoogleMark />
          Continue with Google
        </button>
        <button disabled={busy || !on} onClick={() => start('discord')}>
          <DiscordMark />
          Continue with Discord
        </button>
      </div>
      {typed ? (
        <WithPassword />
      ) : (
        <button className="c-link c-alt" onClick={() => setTyped(true)}>
          Use your email and password
        </button>
      )}
      {!on && <p className="c-note">You're offline. Signing in needs a connection.</p>}
      {busy && !typed && (
        <p className="c-note">
          Finishing in your browser. Come back here when it's done.{' '}
          <button className="c-link" onClick={() => useAcc.setState({ busy: false })}>
            Start over
          </button>
        </p>
      )}
      <p className="c-note">
        We get your name and email from them. Your projects are kept in your account so you can open them anywhere; your clips stay on your
        device.{' '}
        <a href="https://editapp.pages.dev/privacy.html" target="_blank" rel="noreferrer">
          What we keep
        </a>
      </p>
    </Sheet>
  )
}

// ---- share and invite ---------------------------------------------------
export function CopyBtn({ text, label, className = 'c-b' }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setDone(true)
      setTimeout(() => setDone(false), 1800)
    } catch {
      toast('Copy this: ' + text)
    }
  }
  return (
    <button className={className} onClick={copy}>
      {done ? <Check size={15} /> : <Copy size={15} />}
      {done ? 'Copied' : label}
    </button>
  )
}
export async function shareLink(title: string, url: string) {
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title, url })
    else {
      await navigator.clipboard.writeText(url)
      toast('Link copied.')
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') toast('Copy this: ' + url)
  }
}

function Share() {
  const r = useRoom(),
    who = useAcc(s => s.me),
    voice = useVoice(),
    pals = usePals(s => s.pals).filter(p => p.status === 'friends'),
    [busy, setBusy] = useState(false),
    [asked, setAsked] = useState<string[]>([])
  const mine = r.owner === who?.id
  const start = async () => {
    setBusy(true)
    try {
      await shareThis()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  if (!r.id)
    return (
      <Sheet
        title="Edit together"
        foot={
          <>
            <button className="c-b" onClick={() => openPanel('join')}>
              Join with a code
            </button>
            <button className="c-b pri" disabled={busy} onClick={start}>
              {busy ? 'Creating…' : 'Create a lobby'}
            </button>
          </>
        }
      >
        <p className="c-lead">
          A lobby puts this project online so up to 5 people can edit it at the same time, on any mix of computers and phones. You get a
          code, a link and a QR code to share.
        </p>
        <p className="c-note">Clips stay on each person's own device, so everyone adds their own copy of the footage.</p>
      </Sheet>
    )
  const url = linkTo('join', r.code),
    inCall = voice.topic === 'voice:' + r.id
  const invite = async (id: string) => {
    setAsked(a => [...a, id])
    try {
      await sendDm(id, url)
    } catch (e) {
      setAsked(a => a.filter(x => x !== id))
      fail(e)
    }
  }
  return (
    <Sheet
      title="Edit together"
      foot={
        <>
          {mine ? (
            <button
              className="c-b bad"
              onClick={async () => {
                try {
                  await dropRoom(r.id!)
                  toast('Sharing stopped. Your copy stays on this device.')
                } catch (e) {
                  fail(e)
                }
                shut()
              }}
            >
              <Trash2 size={15} />
              Stop sharing
            </button>
          ) : (
            <button
              className="c-b"
              onClick={() => {
                void leaveRoom()
                shut()
              }}
            >
              <LogOut size={15} />
              Leave
            </button>
          )}
          <button className="c-b" onClick={() => (inCall ? leaveLobbyVoice() : void joinLobbyVoice())}>
            {inCall ? <PhoneOff size={15} /> : <Phone size={15} />}
            {inCall ? 'Leave call' : 'Voice call'}
          </button>
          <button className="c-b pri" onClick={shut}>
            Done
          </button>
        </>
      }
    >
      <div className="c-invite">
        <QR text={url} />
        <div>
          <button
            className="c-code"
            title="Copy the code"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(r.code)
                toast('Code copied.')
              } catch {
                /* it's right there to read */
              }
            }}
          >
            {r.code}
          </button>
          <p className="c-note">
            Scan it with a phone, send the link, or type the code after pressing <b>Join</b>.
          </p>
          <button className="c-b" onClick={() => void shareLink('Edit with me on EditApp', url)}>
            <Link2 size={15} />
            Send the link
          </button>
        </div>
      </div>
      {pals.length > 0 && (
        <>
          <h3 className="c-h">Invite a friend</h3>
          <div className="c-pals">
            {pals.slice(0, 12).map(p => (
              <button key={p.id} disabled={asked.includes(p.id)} onClick={() => void invite(p.id)}>
                <Face id={p.id} name={p.name} size={34} on={isOn(p)} />
                <span>{asked.includes(p.id) ? 'Sent' : p.name.split(' ')[0]}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <h3 className="c-h">
        Here now <span>{r.mates.length + 1}</span>
      </h3>
      <ul className="c-people">
        <li>
          <Face id={who!.id} name={who!.name} />
          <b>You</b>
          <em>
            {DEVICE}
            {mine ? ', owner' : ''}
          </em>
        </li>
        {r.mates.map(m => (
          <li key={m.id}>
            <Face id={m.person} name={m.name} />
            <b>{m.person === who?.id ? 'You, on another device' : m.name}</b>
            <em>
              {m.device}
              {m.person === r.owner && m.person !== who?.id ? ', owner' : ''}
              {m.voice ? ', in the call' : ''}
            </em>
          </li>
        ))}
      </ul>
      {r.state === 'offline' && (
        <p className="c-off">
          <CloudOff size={15} />
          You're not connected right now. Your changes are kept and sent when you're back.
        </p>
      )}
    </Sheet>
  )
}
function Join() {
  const preset = useUI(s => s.code),
    who = useAcc(s => s.me),
    on = useNet(s => s.on),
    [code, setCode] = useState(preset),
    [busy, setBusy] = useState(false),
    ran = useRef(false)
  const go = async (raw = code) => {
    const c = codeIn(raw)
    if (c.length < 4 || busy) return
    if (!who) return void follow({ to: 'join', id: c }, () => useUI.setState({ panel: 'signin', after: null }))
    setBusy(true)
    try {
      await joinByCode(c)
      toast('You’re in.')
      shut()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (preset && who && !ran.current) {
      ran.current = true
      void go(preset)
    }
  }, [preset, who?.id])
  return (
    <Sheet
      title="Join a project"
      foot={
        <button className="c-b pri" disabled={busy || !on || codeIn(code).length < 4} onClick={() => void go()}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      }
    >
      <p className="c-lead">Type the code the other person gave you, or paste their link. It works from any computer or phone.</p>
      <input
        className="c-in big"
        autoFocus
        value={code}
        maxLength={80}
        placeholder="ABC123"
        aria-label="Project code"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        onChange={e => setCode(/[/:.]/.test(e.target.value) ? codeIn(e.target.value) : e.target.value.toUpperCase())}
        onKeyDown={e => {
          if (e.key === 'Enter') void go()
        }}
      />
      {!on && (
        <p className="c-off">
          <CloudOff size={15} />
          You're offline. Joining needs a connection.
        </p>
      )}
      <p className="c-note">Their project opens here. Your own projects are not touched.</p>
    </Sheet>
  )
}

// ---- your shared projects ----------------------------------------------
function Rooms() {
  const [list, setList] = useState<Shared[] | null>(null),
    who = me(),
    load = () =>
      void listRooms()
        .then(setList)
        .catch(e => {
          fail(e)
          setList([])
        })
  useEffect(load, [])
  return (
    <Sheet
      title="Lobbies"
      foot={
        <>
          <button className="c-b" onClick={() => openPanel('join')}>
            <UserPlus size={15} />
            Join with a code
          </button>
          <button className="c-b pri" onClick={shut}>
            Close
          </button>
        </>
      }
    >
      {!list ? (
        <p className="c-lead">Looking…</p>
      ) : list.length === 0 ? (
        <p className="c-lead">
          Nothing shared yet. Open a project and press <b>Share</b> to start one, or join with a code.
        </p>
      ) : (
        <ul className="c-rooms">
          {list.map(r => (
            <li key={r.id}>
              <button
                onClick={async () => {
                  try {
                    await openRoom(r.id)
                    shut()
                  } catch (e) {
                    fail(e)
                  }
                }}
              >
                <b>{r.name}</b>
                <span>
                  {r.people} {r.people === 1 ? 'person' : 'people'} · code {r.code}
                  {r.owner === who?.id ? ' · yours' : ''}
                </span>
              </button>
              <button
                className="x"
                aria-label={r.owner === who?.id ? `Close ${r.name} for everyone` : `Leave ${r.name}`}
                title={r.owner === who?.id ? 'Stop sharing' : 'Leave'}
                onClick={async () => {
                  try {
                    await (r.owner === who?.id ? dropRoom(r.id) : quitRoom(r.id))
                    load()
                  } catch (e) {
                    fail(e)
                  }
                }}
              >
                {r.owner === who?.id ? <Trash2 size={15} /> : <LogOut size={15} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

// ---- the bits that sit in the editor ------------------------------------
/** Shown only when there's something to say about the connection. */
export function NetBadge({ small }: { small?: boolean }) {
  const on = useNet(s => s.on),
    state = useRoom(s => s.state),
    kept = useRoom(s => s.kept)
  if (state === 'offline')
    return (
      <span className="c-net" title="You can keep editing. Your changes are kept on this device and sent when you're back.">
        {<CloudOff size={13} />}
        {small
          ? kept
            ? kept
            : 'Offline'
          : kept
            ? `Offline, ${kept} ${kept === 1 ? 'change' : 'changes'} kept`
            : on
              ? 'Reconnecting'
              : 'Offline'}
      </span>
    )
  return on ? null : (
    <span className="c-net" title="The editor works without a connection. Things that need one are paused.">
      <CloudOff size={13} />
      Offline
    </span>
  )
}
/** Who else is here, with a way to share, talk and chat. */
export function MatesBar({ small }: { small?: boolean }) {
  const r = useRoom(),
    ready = useAcc(s => s.ready),
    who = useAcc(s => s.me),
    voice = useVoice()
  if (!ready) return <NetBadge small={small} />
  if (!r.id)
    return (
      <>
        <NetBadge small={small} />
        <button className={cx('c-share', small && 'sm')} onClick={() => openPanel('share')} title="Edit this project with other people">
          <Share2 size={small ? 17 : 15} />
          {!small && 'Share'}
        </button>
      </>
    )
  const inCall = voice.topic === 'voice:' + r.id,
    calling = r.mates.filter(m => m.voice).length
  return (
    <span className="c-mates">
      <NetBadge small={small} />
      <button className="c-faces" onClick={() => openPanel('share')} title="Who is here">
        {who && <Face id={who.id} name={who.name} size={small ? 24 : 22} ring />}
        {r.mates.slice(0, small ? 2 : 4).map(m => (
          <Face key={m.id} id={m.person} name={`${m.name} (${m.device})`} size={small ? 24 : 22} ring />
        ))}
        {r.mates.length > (small ? 2 : 4) && (
          <i className="c-face more" style={{ width: small ? 24 : 22, height: small ? 24 : 22 }}>
            +{r.mates.length - (small ? 2 : 4)}
          </i>
        )}
      </button>
      {!inCall && r.state === 'on' && (
        <button
          className={cx('c-chatbtn', calling > 0 && 'new')}
          onClick={() => void joinLobbyVoice()}
          title={calling ? `Join the call (${calling} in it)` : 'Start a voice call'}
          aria-label={calling ? 'Join the call' : 'Start a voice call'}
        >
          <Phone size={small ? 17 : 15} />
          {calling > 0 && <em>{calling}</em>}
        </button>
      )}
      <button
        className={cx('c-chatbtn', r.unread > 0 && 'new')}
        onClick={() => openTeam('chat')}
        title="Chat, notes and parts"
        aria-label={r.unread ? `Chat, ${r.unread} new` : 'Chat'}
      >
        <MessageSquare size={small ? 17 : 15} />
        {r.unread > 0 && <em>{r.unread > 9 ? '9+' : r.unread}</em>}
      </button>
    </span>
  )
}

/** The account button. Opens the account page, or the sign-in sheet. */
export function AccountBtn({ big }: { big?: boolean }) {
  const who = useAcc(s => s.me),
    ready = useAcc(s => s.ready),
    news = usePals(unread)
  if (!ready) return null
  if (!who)
    return (
      <button className="c-signin" onClick={openSignIn}>
        Sign in
      </button>
    )
  return (
    <button
      className={cx('c-acc', big && 'big')}
      onClick={() => openAccount()}
      title={`${who.name}: account, friends and settings`}
      aria-label={news ? `Your account, ${news} new` : 'Your account'}
    >
      <Face id={who.id} name={who.name} size={big ? 34 : 22} />
      {news > 0 && <em>{news > 9 ? '9+' : news}</em>}
    </button>
  )
}

/** Other people's pointers, drawn over the picture. */
export function Cursors({ z, ox, oy, comp }: { z: number; ox: number; oy: number; comp: string }) {
  const mates = useRoom(s => s.mates)
  return (
    <>
      {mates
        .filter(m => m.comp === comp && m.x !== undefined && m.y !== undefined)
        .map(m => (
          <g key={m.id} className="c-cur" transform={`translate(${m.x! * z + ox} ${m.y! * z + oy})`}>
            <path d="M0 0L0 14L3.6 10.6L6 16L9 14.6L6.6 9.4L11 9Z" fill={m.color} stroke="#000" strokeWidth=".8" strokeLinejoin="round" />
            <text x="13" y="16" fill={m.color}>
              {m.name}
            </text>
          </g>
        ))}
    </>
  )
}
/** Where other people's playheads are. */
export function MateHeads({ xOf }: { xOf: (t: number) => number }) {
  const mates = useRoom(s => s.mates),
    c = useS(s => s.comp)
  return (
    <>
      {mates
        .filter(m => m.comp === c && typeof m.t === 'number')
        .map(m => (
          <i key={m.id} className="c-head" title={m.name} style={{ left: xOf(m.t!), background: m.color }} />
        ))}
    </>
  )
}

/** One mount point for every cloud panel. */
export function CloudUI() {
  const panel = useUI(s => s.panel),
    after = useUI(s => s.after),
    who = useAcc(s => s.me)
  useEffect(() => {
    if (who && panel === 'signin') useUI.setState({ panel: after, after: null })
  }, [who, panel, after])
  if (panel === 'signin') return <SignIn />
  if (panel === 'share') return <Share />
  if (panel === 'join') return <Join />
  if (panel === 'rooms') return <Rooms />
  return null
}

/** The row for a home screen: get into someone's project, or start sharing your own. */
export function SharedHome({ mobile }: { mobile?: boolean }) {
  const who = useAcc(s => s.me),
    on = useNet(s => s.on)
  return (
    <div className={cx('c-home', mobile && 'm')}>
      <button className="join" disabled={!on} onClick={() => openPanel('join')}>
        <UserPlus size={mobile ? 18 : 16} />
        Join a project
      </button>
      <button disabled={!on} onClick={() => openPanel('rooms')}>
        <Users size={mobile ? 18 : 16} />
        {who ? 'My lobbies' : 'Edit with friends'}
      </button>
    </div>
  )
}
