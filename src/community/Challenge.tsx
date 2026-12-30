import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Clock, Ellipsis, Heart, Medal, Play, Trash2, Trophy, Upload } from 'lucide-react'
import { refreshCredits } from '../ai/builtin'
import { Face, openSignIn, Sheet } from '../cloud/Cloud'
import { report } from '../cloud/friends'
import { useNet } from '../cloud/net'
import { useAcc } from '../cloud/supa'
import { cx, popup } from '../ui/bits'
import { fail, get, toast, useS } from '../ui/store'
import { challenge, ends, enter, entries, leaveChallenge, LONGEST, PRIZES, vote, winners, type Entry, type Theme } from './api'
import { Battles, TopList } from './Battles'
import './community.css'

type Tab = 'week' | 'battles' | 'top'
const ui = create<{ open: boolean; tab: Tab; friend: string }>(() => ({ open: false, tab: 'week', friend: '' }))
export const openChallenge = () => ui.setState({ open: true, tab: 'week', friend: '' })
/** Straight to the battles, with a friend already picked if there is one. */
export const openBattles = (friend = '') => ui.setState({ open: true, tab: 'battles', friend })
const shut = () => ui.setState({ open: false })
const left = (ms: number) =>
  ms <= 0
    ? 'ending now'
    : ms > 48 * 36e5
      ? `${Math.ceil(ms / 864e5)} days left`
      : ms > 2 * 36e5
        ? `${Math.round(ms / 36e5)} hours left`
        : `${Math.max(1, Math.round(ms / 6e4))} minutes left`

/** A video that plays only when asked, so opening the page doesn't download every entry. */
function Clip({ e }: { e: Entry }) {
  const [on, setOn] = useState(false),
    v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!on) return
    const stop = (x: Event) => {
      if (x.target !== v.current) v.current?.pause()
    }
    document.addEventListener('play', stop, true)
    return () => document.removeEventListener('play', stop, true)
  }, [on])
  return (
    <div className="ch-clip" style={{ aspectRatio: `${e.w || 9} / ${e.h || 16}` }}>
      {on ? (
        <video ref={v} src={e.video} poster={e.thumb ?? undefined} controls autoPlay loop playsInline />
      ) : (
        <button aria-label={`Play ${e.title || 'this edit'} by ${e.person_name}`} onClick={() => setOn(true)}>
          {e.thumb && <img src={e.thumb} alt="" loading="lazy" />}
          <i>
            <Play size={20} fill="currentColor" />
          </i>
        </button>
      )}
      {e.place && (
        <b className={'p' + e.place}>
          <Medal size={13} />
          {['1st', '2nd', '3rd'][e.place - 1]}
        </b>
      )}
    </div>
  )
}

function Enter({ t, done }: { t: Theme; done: () => void }) {
  const c = useS(s => s.project.comps[s.comp]),
    view = useS(s => s.view),
    [title, setTitle] = useState(''),
    [busy, setBusy] = useState(''),
    open = view === 'edit' && !!c?.layers.length
  if (busy)
    return (
      <div className="ai-prog">
        <div className="ai-spin" />
        <p>{busy}</p>
      </div>
    )
  if (!open) return <p className="ch-tip">Make an edit for this theme, then open this page again from the editor to enter it.</p>
  const long = c.dur > LONGEST + 0.5
  return (
    <div className="ch-enter">
      <h3>Enter with “{get().project.name}”</h3>
      <input
        className="c-in"
        value={title}
        maxLength={60}
        placeholder="Give it a title"
        aria-label="Title"
        onChange={e => setTitle(e.target.value)}
      />
      <p className="c-note">
        {long ? `Entries can be up to ${LONGEST} seconds. Yours will stop there. ` : ''}Everyone will be able to watch it once it’s been
        checked. Only enter things you made and are allowed to share.
      </p>
      <button
        className="c-b pri"
        onClick={async () => {
          try {
            setBusy('Getting ready…')
            const e = await enter(t, get().project, c.id, title, setBusy)
            toast(e.status === 'live' ? 'You’re in!' : 'Sent. It shows up once it’s been checked.')
            done()
          } catch (e) {
            fail(e)
          } finally {
            setBusy('')
          }
        }}
      >
        <Upload size={15} />
        Enter
      </button>
    </div>
  )
}

function Page() {
  const who = useAcc(s => s.me),
    on = useNet(s => s.on),
    [t, setT] = useState<Theme | null>(null),
    [list, setList] = useState<Entry[] | null>(null),
    [votes, setVotes] = useState<string[]>([]),
    [last, setLast] = useState<Awaited<ReturnType<typeof winners>>>(null),
    [err, setErr] = useState('')
  const load = async () => {
    try {
      setErr('')
      const x = await challenge()
      setT(x)
      const e = await entries(x.id)
      setList(e.list)
      setVotes(e.votes)
      setLast(await winners(x.week))
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [who?.id])
  const mine = list?.find(e => e.person === who?.id),
    live = (list ?? []).filter(e => e.status === 'live')
  const like = async (e: Entry) => {
    if (!who) return openSignIn()
    try {
      const r = await vote(e.id)
      setList(l => l!.map(x => (x.id === e.id ? { ...x, votes: r.votes } : x)))
      setVotes(v => (r.mine ? [...v, e.id] : v.filter(x => x !== e.id)))
    } catch (x) {
      fail(x)
    }
  }
  const more = (ev: React.MouseEvent, e: Entry) =>
    popup(
      [
        {
          label: 'Report this video',
          run: () => {
            if (!who) return openSignIn()
            void report('entry', e.id, 'Reported from the challenge')
              .then(() => toast('Thanks. It’ll be looked at.'))
              .catch(fail)
          },
        },
      ],
      ev.clientX,
      ev.clientY,
    )
  const card = (e: Entry) => (
    <li key={e.id}>
      <Clip e={e} />
      <div>
        <Face id={e.person} name={e.person_name} size={24} />
        <span>
          <b>{e.title || 'Untitled'}</b>
          <small>{e.person_name}</small>
        </span>
        {e.person !== who?.id && (
          <button className="x" aria-label="More" onClick={ev => more(ev, e)}>
            <Ellipsis size={16} />
          </button>
        )}
        <button
          className={cx('ch-like', votes.includes(e.id) && 'on')}
          disabled={e.person === who?.id || e.challenge !== t?.id}
          aria-pressed={votes.includes(e.id)}
          aria-label={`${votes.includes(e.id) ? 'Take back your vote' : 'Vote'}, ${e.votes} so far`}
          onClick={() => void like(e)}
        >
          <Heart size={16} fill={votes.includes(e.id) ? 'currentColor' : 'none'} />
          {e.votes}
        </button>
      </div>
    </li>
  )
  return (
    <>
      {err ? (
        <p className="ai-err">
          {on ? err : 'You’re offline. The challenge needs a connection.'}{' '}
          <button className="c-link" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : !t ? (
        <div className="ai-prog">
          <div className="ai-spin" />
        </div>
      ) : (
        <>
          <section className="ch-top">
            <Trophy size={26} />
            <div>
              <h3>{t.title}</h3>
              <p>{t.about}</p>
              <span>
                <Clock size={13} />
                {left(ends(t) - Date.now())}
              </span>
            </div>
            <ol>
              {PRIZES.map((n, i) => (
                <li key={n}>
                  <b>{['1st', '2nd', '3rd'][i]}</b>
                  {n} credits
                </li>
              ))}
            </ol>
          </section>
          {!who ? (
            <p className="ch-tip">
              <button className="c-b pri" onClick={openSignIn}>
                Sign in to enter or vote
              </button>
            </p>
          ) : mine ? (
            <div className="ch-mine">
              <span>
                <b>{mine.title || 'Your entry'}</b>
                {mine.status === 'waiting'
                  ? 'Waiting to be checked. Others can’t see it yet.'
                  : mine.status === 'hidden'
                    ? 'This one wasn’t shown.'
                    : `${mine.votes} ${mine.votes === 1 ? 'vote' : 'votes'} so far.`}
              </span>
              <button
                className="c-b bad"
                onClick={async () => {
                  try {
                    await leaveChallenge(mine)
                    toast('Your entry is gone. You can enter again this week.')
                    void load()
                  } catch (e) {
                    fail(e)
                  }
                }}
              >
                <Trash2 size={15} />
                Take it back
              </button>
            </div>
          ) : (
            <Enter
              t={t}
              done={() => {
                void load()
                void refreshCredits().catch(() => {})
              }}
            />
          )}
          {!list ? (
            <div className="ai-prog">
              <div className="ai-spin" />
            </div>
          ) : live.length ? (
            <ul className="ch-list">{live.map(card)}</ul>
          ) : (
            <p className="ch-tip">Nobody has entered yet. The first one always gets noticed.</p>
          )}
          {!!last?.list.length && (
            <>
              <h3 className="c-h">
                Last week’s winners <span>{last.theme.title}</span>
              </h3>
              <ul className="ch-list">{last.list.map(card)}</ul>
            </>
          )}
        </>
      )}
    </>
  )
}
const TABS: [Tab, string][] = [
  ['week', 'This week'],
  ['battles', 'Battles'],
  ['top', 'Top creators'],
]
export function Challenge() {
  const { open, tab, friend } = ui()
  if (!open) return null
  return (
    <Sheet title="Challenges" onClose={shut} wide>
      <div className="tp-tabs" role="tablist" aria-label="Challenges">
        {TABS.map(([k, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={cx(tab === k && 'on')}
            onClick={() => ui.setState({ tab: k, friend: '' })}
          >
            {n}
          </button>
        ))}
      </div>
      {tab === 'week' ? <Page /> : tab === 'battles' ? <Battles friend={friend} /> : <TopList leave={shut} />}
    </Sheet>
  )
}
