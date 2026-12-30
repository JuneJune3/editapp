import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Ellipsis, Phone, Search, Send, Swords, UserPlus, Users } from 'lucide-react'
import { callFriend, useCall } from '../cloud/call'
import { Face } from '../cloud/Cloud'
import { doors } from '../cloud/links'
import {
  addFriend,
  answerFriend,
  blocked,
  blockPerson,
  dropFriend,
  isOn,
  joinCode,
  templateIn,
  openTalk,
  pal,
  refreshPals,
  report,
  sendDm,
  unsend,
  usePals,
  watching,
  type Dm,
  type Pal,
} from '../cloud/friends'
import { openBattles } from '../community/Challenge'
import { useNet } from '../cloud/net'
import { joinByCode } from '../cloud/room'
import { me } from '../cloud/supa'
import { ago, cx, Fan, popup } from '../ui/bits'
import { fail, toast, untoast } from '../ui/store'
import { closeAccount, openAccount, useAccount } from './Account'

doors.friend = name => openAccount('friends', name)
const lastSeen = (p: Pal) =>
  isOn(p)
    ? 'Online'
    : p.seen_at
      ? `Last here ${ago(p.seen_at) === 'now' ? 'just now' : /[mh]$/.test(ago(p.seen_at)) ? ago(p.seen_at) + ' ago' : ago(p.seen_at)}`
      : ''

function Add() {
  const preset = useAccount(s => s.add),
    [name, setName] = useState(preset),
    [busy, setBusy] = useState(false)
  useEffect(() => setName(preset), [preset])
  const go = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      toast(await addFriend(name))
      setName('')
      useAccount.setState({ add: '' })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="fr-add"
      onSubmit={e => {
        e.preventDefault()
        void go()
      }}
    >
      <Search size={15} />
      <input
        value={name}
        maxLength={21}
        placeholder="Add by username"
        aria-label="Add a friend by username"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        onChange={e => setName(e.target.value)}
      />
      {name.trim() && (
        <button className="c-b pri" disabled={busy}>
          Add
        </button>
      )}
    </form>
  )
}

function Row({ p, on }: { p: Pal; on: boolean }) {
  if (p.status === 'asked')
    return (
      <li className="fr-ask">
        <Face id={p.id} name={p.name} size={38} />
        <div>
          <b>{p.name}</b>
          <span>@{p.username} wants to be friends</span>
        </div>
        <button className="c-b" onClick={() => void answerFriend(p.id, false).catch(fail)}>
          No
        </button>
        <button className="c-b pri" onClick={() => void answerFriend(p.id, true).catch(fail)}>
          Accept
        </button>
      </li>
    )
  if (p.status === 'sent')
    return (
      <li className="fr-ask">
        <Face id={p.id} name={p.name} size={38} />
        <div>
          <b>{p.name}</b>
          <span>Waiting for an answer</span>
        </div>
        <button className="c-b" onClick={() => void dropFriend(p.id).catch(fail)}>
          Cancel
        </button>
      </li>
    )
  return (
    <li>
      <button className={cx('fr-row', on && 'on')} onClick={() => void openTalk(p.id)}>
        <Face id={p.id} name={p.name} size={38} on={isOn(p)} />
        <div>
          <b>
            {p.name}
            {p.supporter && <Fan />}
          </b>
          <span className={cx(p.unread > 0 && 'new')}>
            {p.last_body
              ? `${p.last_mine ? 'You: ' : ''}${joinCode(p.last_body) ? 'Lobby invite' : templateIn(p.last_body) ? 'A template' : p.last_body}`
              : lastSeen(p) || '@' + p.username}
          </span>
        </div>
        {p.unread > 0 ? <em>{p.unread}</em> : p.last_at && <i>{ago(p.last_at)}</i>}
      </button>
    </li>
  )
}

const day = (iso: string) => {
  const d = new Date(iso),
    t = new Date(),
    y = new Date(Date.now() - 864e5)
  return d.toDateString() === t.toDateString()
    ? 'Today'
    : d.toDateString() === y.toDateString()
      ? 'Yesterday'
      : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}
function Bubble({ m, id }: { m: Dm; id: string }) {
  const mine = m.sender === me()?.id,
    code = joinCode(m.body),
    tpl = templateIn(m.body),
    [busy, setBusy] = useState(false)
  const menu = (e: React.MouseEvent) => {
    if (!mine) return
    e.preventDefault()
    popup(
      [
        { label: 'Copy', run: () => void navigator.clipboard.writeText(m.body) },
        { label: 'Unsend', run: () => void unsend(id, m).catch(fail) },
      ],
      e.clientX,
      e.clientY,
    )
  }
  const join = async () => {
    setBusy(true)
    try {
      await joinByCode(code!)
      closeAccount()
      toast('You’re in.')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cx('fr-msg', mine && 'mine')} onContextMenu={menu}>
      {code ? (
        <div className="fr-lobby">
          <b>{mine ? 'You sent a lobby invite' : 'Come edit with me'}</b>
          <span>Code {code}</span>
          {!mine && (
            <button className="c-b pri" disabled={busy} onClick={() => void join()}>
              {busy ? 'Joining…' : 'Join'}
            </button>
          )}
        </div>
      ) : tpl ? (
        <div className="fr-lobby">
          <b>{mine ? 'You sent a template' : 'Look at this template'}</b>
          <button
            className="c-b pri"
            onClick={() => {
              closeAccount()
              doors.template?.(tpl)
            }}
          >
            Open it
          </button>
        </div>
      ) : (
        <p>{m.body}</p>
      )}
      <time>{new Date(m.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>
    </div>
  )
}
function Talk({ id }: { id: string }) {
  const p = usePals(s => s.pals.find(x => x.id === id)),
    msgs = usePals(s => s.talk[id]),
    call = useCall(),
    on = useNet(s => s.on),
    [text, setText] = useState(''),
    box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    watching.on = true
    return () => {
      watching.on = false
    }
  }, [])
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [msgs?.length, id])
  if (!p) return null
  const send = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    try {
      await sendDm(id, t)
    } catch (e) {
      setText(t)
      fail(e)
    }
  }
  const more = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      [
        {
          label: `Remove ${p.name}`,
          run: () =>
            void dropFriend(id)
              .then(() => toast('Removed from your friends.'))
              .catch(fail),
        },
        {
          label: `Block ${p.name}`,
          run: () =>
            void blockPerson(id)
              .then(() => toast('Blocked. They can’t find, text or call you.'))
              .catch(fail),
        },
        {
          label: 'Report and block',
          run: () =>
            void report('person', id, 'Reported from a conversation')
              .then(() => blockPerson(id))
              .then(() => toast('Reported and blocked. Thank you.'))
              .catch(fail),
        },
      ],
      b.right - 190,
      b.bottom + 4,
      190,
    )
  }
  let prev = ''
  return (
    <section className="fr-talk">
      <header>
        <button className="x back" aria-label="Back to friends" onClick={() => void openTalk(null)}>
          <ArrowLeft size={19} />
        </button>
        <Face id={p.id} name={p.name} size={32} on={isOn(p)} />
        <div>
          <b>
            {p.name}
            {p.supporter && <Fan />}
          </b>
          <span>{lastSeen(p) || '@' + p.username}</span>
        </div>
        <button
          className="x"
          aria-label={`Clip battle with ${p.name}`}
          title="Clip battle"
          disabled={!on || p.status !== 'friends'}
          onClick={() => {
            closeAccount()
            openBattles(p.id)
          }}
        >
          <Swords size={17} />
        </button>
        <button
          className="x call"
          aria-label={`Call ${p.name}`}
          title="Voice call"
          disabled={!on || call.state !== 'idle'}
          onClick={() => void callFriend({ id: p.id, name: p.name })}
        >
          <Phone size={17} />
        </button>
        <button className="x" aria-label="More" onClick={more}>
          <Ellipsis size={18} />
        </button>
      </header>
      <div className="fr-msgs" ref={box}>
        {!msgs ? (
          <p className="c-note">Loading…</p>
        ) : !msgs.length ? (
          <p className="c-note">This is the start of your conversation with {p.name}.</p>
        ) : (
          msgs.map(m => {
            const d = day(m.at),
              head = d !== prev
            prev = d
            return (
              <div key={m.id}>
                {head && <h5>{d}</h5>}
                <Bubble m={m} id={id} />
              </div>
            )
          })
        )}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault()
          void send()
        }}
      >
        <input
          className="c-in"
          value={text}
          maxLength={2000}
          disabled={!on}
          placeholder={on ? 'Message' : 'You’re offline'}
          aria-label={`Message ${p.name}`}
          onChange={e => setText(e.target.value)}
        />
        <button className="x" aria-label="Send" disabled={!text.trim() || !on}>
          <Send size={17} />
        </button>
      </form>
    </section>
  )
}

export function Friends() {
  const { pals, ready, open } = usePals(),
    asked = pals.filter(p => p.status === 'asked'),
    friends = pals.filter(p => p.status === 'friends'),
    sent = pals.filter(p => p.status === 'sent'),
    [bl, setBl] = useState<{ id: string; name: string }[] | null>(null)
  useEffect(() => {
    untoast('asked')
    void refreshPals().catch(fail)
  }, [])
  return (
    <div className="fr">
      <div className="fr-list">
        <Add />
        {!ready ? (
          <p className="c-note">Loading…</p>
        ) : !pals.length ? (
          <div className="c-none">
            <Users size={26} />
            <p>Add a friend by their username. Then you can text, call, and pull them into a project with one tap.</p>
          </div>
        ) : (
          <ul>
            {[...asked, ...friends, ...sent].map(p => (
              <Row key={p.id} p={p} on={p.id === open} />
            ))}
          </ul>
        )}
        <button
          className="c-link"
          onClick={async () => {
            try {
              setBl(bl ? null : await blocked())
            } catch (e) {
              fail(e)
            }
          }}
        >
          {bl ? 'Hide blocked people' : 'Blocked people'}
        </button>
        {bl &&
          (bl.length ? (
            <ul>
              {bl.map(b => (
                <li key={b.id} className="fr-ask">
                  <Face id={b.id} name={b.name} size={30} />
                  <div>
                    <b>{b.name}</b>
                  </div>
                  <button
                    className="c-b"
                    onClick={() =>
                      void blockPerson(b.id, false)
                        .then(async () => setBl(await blocked()))
                        .catch(fail)
                    }
                  >
                    Unblock
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="c-note">Nobody.</p>
          ))}
      </div>
      {open && pal(open) ? (
        <Talk key={open} id={open} />
      ) : (
        <div className="fr-empty">
          <UserPlus size={26} />
          <p>Pick a friend to text or call.</p>
        </div>
      )}
    </div>
  )
}
