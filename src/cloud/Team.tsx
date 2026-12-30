import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Check, MapPin, MessageSquare, Plus, Send, SquareDashedBottom, Trash2, X } from 'lucide-react'
import { uid } from '../core/anim'
import type { Comp, Part, Talk } from '../core/types'
import { cx } from '../ui/bits'
import { comp, editComp, get, seek, set, toast, useS } from '../ui/store'
import { useTime } from '../ui/playback'
import { Face, openPanel } from './Cloud'
import { colorOf, here, nameOf, openChat, say, useRoom } from './room'
import { me, useAcc } from './supa'

/** The side panel for working together: chat, notes pinned to a moment, and who does which part. */
export type TeamTab = 'chat' | 'notes' | 'parts'
export const useTeam = create<{ tab: TeamTab | null; pick: string | null }>(() => ({ tab: null, pick: null }))
export const openTeam = (tab: TeamTab, pick: string | null = null) => useTeam.setState({ tab, pick })
const shut = () => useTeam.setState({ tab: null, pick: null })
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const self = () => ({ who: me()?.id ?? here, name: me()?.name ?? 'You' })

function Chat() {
  const r = useRoom(),
    [text, setText] = useState(''),
    list = useRef<HTMLDivElement>(null),
    who = me()
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [r.notes.length])
  useEffect(() => {
    openChat(true)
    return () => openChat(false)
  }, [])
  if (!r.id)
    return (
      <div className="c-none">
        <MessageSquare size={24} />
        <p>Chat is for people editing together.</p>
        <button className="c-b pri" onClick={() => openPanel('share')}>
          Create a lobby
        </button>
      </div>
    )
  const send = () => {
    const t = text.trim()
    if (!t) return
    setText('')
    void say(t)
  }
  return (
    <>
      <div className="c-msgs" ref={list}>
        {r.notes.length === 0 && <p className="c-note">Nothing here yet. Say hello.</p>}
        {r.notes.map(n => (
          <p key={n.id} className={cx('c-msg', n.person === who?.id && 'mine')}>
            <Face id={n.person} name={nameOf(n.person)} size={20} />
            <span>
              <b style={{ color: colorOf(n.person) }}>{nameOf(n.person)}</b>
              {n.body}
            </span>
          </p>
        ))}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault()
          send()
        }}
      >
        <input
          className="c-in"
          value={text}
          maxLength={2000}
          placeholder={r.state === 'on' ? 'Message' : 'You’re offline'}
          disabled={r.state !== 'on'}
          aria-label="Message"
          onChange={e => setText(e.target.value)}
        />
        <button className="x" aria-label="Send" disabled={!text.trim()}>
          <Send size={16} />
        </button>
      </form>
    </>
  )
}

// ---- notes pinned to a moment -------------------------------------------------------------------
function addTalk(text: string, t = get().time) {
  const v = text.trim().slice(0, 500)
  if (v)
    editComp('Note', c => {
      ;(c.talk ??= []).push({ id: uid('n'), t, ...self(), text: v, at: Date.now() })
    })
}
function Notes() {
  const c = useS(s => s.project.comps[s.comp]),
    pick = useTeam(s => s.pick),
    t = useTime(),
    [text, setText] = useState(''),
    [all, setAll] = useState(false)
  const list = [...(c.talk ?? [])].sort((a, b) => a.t - b.t),
    shown = all ? list : list.filter(n => !n.done),
    done = list.length - list.filter(n => !n.done).length
  const send = () => {
    addTalk(text)
    setText('')
  }
  return (
    <>
      <div className="c-msgs">
        {!shown.length && (
          <div className="c-none">
            <MapPin size={24} />
            <p>
              {done && !all
                ? 'Everything here is done.'
                : 'Notes stick to a moment in the edit. Move the playhead, then write what should change there.'}
            </p>
          </div>
        )}
        {shown.map(n => (
          <div key={n.id} className={cx('c-pin', n.done && 'done', n.id === pick && 'pick')}>
            <button
              className="tm"
              onClick={() => {
                seek(n.t)
                useTeam.setState({ pick: n.id })
              }}
              title="Go there"
            >
              {clock(n.t)}
            </button>
            <div>
              <b style={{ color: colorOf(n.who) }}>{n.who === self().who ? 'You' : n.name}</b>
              <p>{n.text}</p>
            </div>
            <button
              className="x"
              aria-label={n.done ? 'Not done' : 'Done'}
              title={n.done ? 'Not done after all' : 'Mark as done'}
              aria-pressed={!!n.done}
              onClick={() =>
                editComp('Note done', k => {
                  const x = k.talk?.find(y => y.id === n.id)
                  if (x) x.done = !x.done
                })
              }
            >
              <Check size={15} />
            </button>
            <button
              className="x"
              aria-label="Delete note"
              title="Delete"
              onClick={() =>
                editComp('Delete note', k => {
                  k.talk = k.talk?.filter(y => y.id !== n.id)
                })
              }
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {done > 0 && (
          <button className="c-link" onClick={() => setAll(!all)}>
            {all ? 'Hide the ones that are done' : `Show ${done} done`}
          </button>
        )}
      </div>
      <form
        onSubmit={e => {
          e.preventDefault()
          send()
        }}
      >
        <span className="tm">{clock(t)}</span>
        <input
          className="c-in"
          value={text}
          maxLength={500}
          placeholder="Note at this moment"
          aria-label="Note at this moment"
          onChange={e => setText(e.target.value)}
        />
        <button className="x" aria-label="Add note" disabled={!text.trim()}>
          <Send size={16} />
        </button>
      </form>
    </>
  )
}

// ---- who does which part ------------------------------------------------------------------------
function Parts() {
  const c = useS(s => s.project.comps[s.comp]),
    pick = useTeam(s => s.pick),
    r = useRoom(),
    who = useAcc(s => s.me),
    t = useTime()
  const people = [
    { id: self().who, name: self().name },
    ...[...new Map(r.mates.map(m => [m.person, m.name])).entries()].filter(([id]) => id !== who?.id).map(([id, name]) => ({ id, name })),
    ...Object.entries(r.names)
      .filter(([id]) => id !== who?.id && !r.mates.some(m => m.person === id))
      .map(([id, n]) => ({ id, name: n.name })),
  ]
  const parts = [...(c.parts ?? [])].sort((a, b) => a.from - b.from),
    cur = parts.find(p => p.id === pick)
  const change = (id: string, v: Partial<Part>, merge = '') =>
    editComp(
      'Change part',
      k => {
        const x = k.parts?.find(y => y.id === id)
        if (x) {
          Object.assign(x, v)
          if (x.to < x.from + 0.1) x.to = Math.min(k.dur, x.from + 0.1)
        }
      },
      merge,
    )
  const add = () => {
    const [a, b] = c.work[0] > 0 || c.work[1] < c.dur - 0.01 ? c.work : [t, Math.min(c.dur, t + Math.max(1, c.dur / 4))],
      id = uid('q')
    editComp('New part', k => {
      ;(k.parts ??= []).push({ id, from: a, to: Math.max(a + 0.1, b), who: people[0].id, name: people[0].name, what: '' })
    })
    useTeam.setState({ pick: id })
  }
  return (
    <>
      <div className="c-msgs">
        {!parts.length && (
          <div className="c-none">
            <SquareDashedBottom size={24} />
            <p>
              Split the edit between you: one person takes the intro, another takes the drop. Each part shows on the timeline in that
              person's color.
            </p>
          </div>
        )}
        {parts.map(p => (
          <div key={p.id} className={cx('c-part', p.id === pick && 'pick')} style={{ '--c': colorOf(p.who) } as React.CSSProperties}>
            <button
              className="hd"
              onClick={() => {
                seek(p.from)
                useTeam.setState({ pick: p.id === pick ? null : p.id })
              }}
            >
              <i />
              <b>{p.what || 'Untitled part'}</b>
              <span>{p.who === self().who ? 'You' : p.name}</span>
              <em>
                {clock(p.from)} – {clock(p.to)}
              </em>
            </button>
            {cur?.id === p.id && (
              <div className="ed">
                <input
                  className="c-in"
                  value={p.what}
                  maxLength={60}
                  placeholder="What is it? Intro, drop, outro…"
                  aria-label="Name of this part"
                  onChange={e => change(p.id, { what: e.target.value }, 'part' + p.id)}
                />
                <div className="who" role="radiogroup" aria-label="Who does it">
                  {people.map(x => (
                    <button key={x.id} role="radio" aria-checked={p.who === x.id} onClick={() => change(p.id, { who: x.id, name: x.name })}>
                      <Face id={x.id} name={x.name} size={20} />
                      {x.id === self().who ? 'You' : x.name}
                    </button>
                  ))}
                </div>
                <div className="row2">
                  <button className="c-b" onClick={() => change(p.id, { from: Math.min(t, p.to - 0.1) })}>
                    Starts at {clock(t)}
                  </button>
                  <button className="c-b" onClick={() => change(p.id, { to: Math.max(t, p.from + 0.1) })}>
                    Ends at {clock(t)}
                  </button>
                  <button
                    className="x"
                    aria-label="Delete part"
                    title="Delete"
                    onClick={() =>
                      editComp('Delete part', k => {
                        k.parts = k.parts?.filter(y => y.id !== p.id)
                      })
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <footer>
        <button className="c-b pri" onClick={add}>
          <Plus size={15} />
          Add a part
        </button>
      </footer>
    </>
  )
}

export function Team() {
  const { tab } = useTeam(),
    view = useS(s => s.view),
    un = useRoom(s => s.unread),
    left = useS(s => s.project.comps[s.comp]?.talk?.filter(n => !n.done).length ?? 0)
  if (!tab || view !== 'edit') return null
  return (
    <aside className="c-chat" aria-label="Working together" onKeyDown={e => e.stopPropagation()}>
      <header>
        <div className="tb" role="tablist">
          {(
            [
              ['chat', 'Chat', un],
              ['notes', 'Notes', left],
              ['parts', 'Parts', 0],
            ] as [TeamTab, string, number][]
          ).map(([k, n, x]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => openTeam(k)}>
              {n}
              {x > 0 && tab !== k && <em>{x}</em>}
            </button>
          ))}
        </div>
        <button className="x" aria-label="Close" onClick={shut}>
          <X size={16} />
        </button>
      </header>
      {tab === 'chat' ? <Chat /> : tab === 'notes' ? <Notes /> : <Parts />}
    </aside>
  )
}

/** Notes and parts drawn along a timeline ruler. `x` turns seconds into pixels. */
export function TeamMarks({ c, x, w }: { c: Comp; x: (t: number) => number; w: number }) {
  const pick = useTeam(s => s.pick)
  return (
    <>
      {c.parts?.map(p => {
        const a = x(p.from),
          b = x(p.to)
        return (
          b > 0 &&
          a < w && (
            <button
              key={p.id}
              className={cx('c-stretch', p.id === pick && 'on')}
              title={`${p.what || 'Part'}: ${p.name}`}
              style={{ left: a, width: Math.max(4, b - a), '--c': colorOf(p.who) } as React.CSSProperties}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation()
                openTeam('parts', p.id)
              }}
            >
              <span>{p.what || p.name}</span>
            </button>
          )
        )
      })}
      {c.talk
        ?.filter((n: Talk) => !n.done)
        .map(n => {
          const a = x(n.t)
          return (
            a > -10 &&
            a < w + 10 && (
              <button
                key={n.id}
                className={cx('c-flag', n.id === pick && 'on')}
                title={`${n.name}: ${n.text}`}
                aria-label={`Note: ${n.text}`}
                style={{ left: a, '--c': colorOf(n.who) } as React.CSSProperties}
                onPointerDown={e => e.stopPropagation()}
                onClick={e => {
                  e.stopPropagation()
                  seek(n.t)
                  openTeam('notes', n.id)
                }}
              />
            )
          )
        })}
    </>
  )
}
void comp
void set
void toast
