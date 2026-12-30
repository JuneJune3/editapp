import { useEffect, useMemo, useState } from 'react'
import { Check, Clock, Crown, Ellipsis, Film, Play, Swords, Upload } from 'lucide-react'
import { useClips } from '../ai/myclips'
import { source } from '../ai/posting'
import { openAccount } from '../account/Account'
import { Face, openSignIn } from '../cloud/Cloud'
import { doors } from '../cloud/links'
import { refreshPals, report, sendDm, usePals } from '../cloud/friends'
import { useNet } from '../cloud/net'
import { useAcc } from '../cloud/supa'
import type { Project } from '../core/types'
import { cx, popup } from '../ui/bits'
import { fail, get, toast, useS } from '../ui/store'
import {
  answerBattle,
  battleFile,
  BATTLE_LONGEST,
  battles,
  dropBattle,
  startBattle,
  topCreators,
  voteBattle,
  type Battle,
  type Side,
  type Top,
} from './api'

const left = (iso: string) => {
  const ms = +new Date(iso) - Date.now()
  return ms <= 0 ? 'over' : ms > 2 * 36e5 ? `${Math.round(ms / 36e5)} hours left` : `${Math.max(1, Math.round(ms / 6e4))} minutes left`
}
const THEMES = ['Best transition', 'Funniest', 'One clip only', 'Loop it', 'Slow, then fast', 'Black and white']

/** Pick what to send: the edit that's open, or a saved clip. */
function Pick({ go, say }: { go: (p: Project, comp: string) => Promise<void>; say: string }) {
  const s = useS(x => x.project),
    view = useS(x => x.view),
    at = useS(x => x.comp),
    clips = useClips(x => x.clips)
      .filter(c => c.comp)
      .slice(0, 30),
    open = view === 'edit' && s.comps[at]?.layers.length ? at : '',
    [id, setId] = useState(open ? 'open' : (clips[0]?.id ?? '')),
    [busy, setBusy] = useState(false)
  if (!open && !clips.length) return <p className="ch-tip">Make an edit first, or save one to My clips. Then come back and send it.</p>
  const run = async () => {
    setBusy(true)
    try {
      if (id === 'open') await go(get().project, at)
      else {
        const c = clips.find(x => x.id === id)!
        await go(await source(c), c.comp)
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="bt-pick" role="radiogroup" aria-label="Your clip">
        {open && (
          <button role="radio" aria-checked={id === 'open'} onClick={() => setId('open')}>
            <span>
              <Film size={18} />
            </span>
            <b>{s.name}</b>
            <small>Open now</small>
          </button>
        )}
        {clips.map(c => (
          <button key={c.id} role="radio" aria-checked={id === c.id} onClick={() => setId(c.id)}>
            <span>{c.thumb ? <img src={c.thumb} alt="" /> : <Film size={18} />}</span>
            <b>{c.title}</b>
          </button>
        ))}
      </div>
      <button className="c-b pri" style={{ justifySelf: 'start' }} disabled={busy || !id} onClick={() => void run()}>
        <Upload size={15} />
        {say}
      </button>
    </>
  )
}

function New({ friend, done, off }: { friend: string; done: () => void; off?: () => void }) {
  const pals = usePals(s => s.pals).filter(p => p.status === 'friends'),
    [who, setWho] = useState(friend),
    [theme, setTheme] = useState(''),
    [busy, setBusy] = useState(''),
    to = pals.find(p => p.id === who) ?? pals[0]
  useEffect(() => {
    void refreshPals().catch(() => {})
  }, [])
  if (busy)
    return (
      <div className="ai-prog">
        <div className="ai-spin" />
        <p>{busy}</p>
      </div>
    )
  if (!pals.length)
    return (
      <div className="ch-tip">
        <span>
          You need a friend on EditApp for this.{' '}
          <button className="c-link" onClick={() => openAccount('friends')}>
            Add one
          </button>
        </span>
      </div>
    )
  const go = async (p: Project, comp: string) => {
    setBusy('Getting ready…')
    try {
      await startBattle(to.id, theme, p, comp, setBusy)
      void sendDm(
        to.id,
        `I challenged you to a clip battle${theme.trim() ? `: “${theme.trim()}”` : ''}. Answer under Challenges, Battles.`,
      ).catch(() => {})
      toast(`${to.name} has a week to answer.`)
      done()
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="ch-enter bt-new">
      <h3>Challenge a friend</h3>
      <label className="ch-f">
        Who
        <select className="c-in" value={to.id} onChange={e => setWho(e.target.value)}>
          {pals.map(p => (
            <option key={p.id} value={p.id}>
              {p.name} (@{p.username})
            </option>
          ))}
        </select>
      </label>
      <label className="ch-f">
        Theme
        <input className="c-in" value={theme} maxLength={60} placeholder="Anything goes" onChange={e => setTheme(e.target.value)} />
      </label>
      <div className="ai-chips">
        {THEMES.map(t => (
          <button key={t} className={cx(theme === t && 'on')} onClick={() => setTheme(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="ch-f">Your clip, up to {BATTLE_LONGEST} seconds</div>
      <Pick go={go} say="Send the challenge" />
      <p className="c-note">
        Your friend can’t see your clip until theirs is in. Then friends of both of you can watch and vote for two days.{' '}
        {off && (
          <button className="c-link" onClick={off}>
            Not now
          </button>
        )}
      </p>
    </div>
  )
}

/** One side of a battle. The picture loads with the page, the video only when it's played. */
function Half({ b, s, side, won }: { b: Battle; s: Side; side: 'a' | 'b'; won?: boolean }) {
  const [pic, setPic] = useState(''),
    [vid, setVid] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    let off = false,
      u = ''
    void battleFile(b.id, s.id, 'jpg')
      .then(x => {
        if (!off) setPic((u = URL.createObjectURL(x)))
      })
      .catch(() => {})
    return () => {
      off = true
      if (u) URL.revokeObjectURL(u)
    }
  }, [b.id, s.id])
  useEffect(
    () => () => {
      if (vid) URL.revokeObjectURL(vid)
    },
    [vid],
  )
  const play = async () => {
    setBusy(true)
    try {
      setVid(URL.createObjectURL(await battleFile(b.id, s.id, 'mp4')))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cx('bt-half', won && 'won')} data-side={side}>
      <div className="ch-clip" style={{ aspectRatio: `${s.clip?.w || 9} / ${s.clip?.h || 16}` }}>
        {vid ? (
          <video src={vid} poster={pic || undefined} controls autoPlay loop playsInline />
        ) : (
          <button aria-label={`Play ${s.name}’s clip`} disabled={busy} onClick={() => void play()}>
            {pic && <img src={pic} alt="" />}
            <i>{busy ? <span className="ai-spin" /> : <Play size={20} fill="currentColor" />}</i>
          </button>
        )}
        {won && (
          <b className="p1">
            <Crown size={13} />
            Winner
          </b>
        )}
      </div>
      <p>
        <Face id={s.id} name={s.name} size={22} />
        <b>{s.name}</b>
      </p>
    </div>
  )
}
function One({ b, id, load }: { b: Battle; id: string; load: () => void }) {
  const [ans, setAns] = useState(false),
    [busy, setBusy] = useState(''),
    me = id === b.a.id ? 'a' : id === b.b.id ? 'b' : null,
    other = me === 'a' ? b.b : b.a,
    on = !!b.b.clip,
    over = !!b.ends && +new Date(b.ends) <= Date.now(),
    v = b.votes,
    win = over && v ? (v[0] > v[1] ? 'a' : v[1] > v[0] ? 'b' : '') : null
  const drop = async (say: string) => {
      try {
        await dropBattle(b.id)
        toast(say)
        load()
      } catch (e) {
        fail(e)
      }
    },
    pick = async (s: 'a' | 'b') => {
      try {
        await voteBattle(b.id, b.mine === s ? null : s)
        load()
      } catch (e) {
        fail(e)
      }
    }
  const more = (e: React.MouseEvent) =>
    popup(
      me
        ? [{ label: 'Take this battle down', run: () => void drop('It’s gone, for everyone.') }]
        : [
            {
              label: 'Report this battle',
              run: () =>
                void report('battle', b.id, 'Reported from battles')
                  .then(() => {
                    toast('Thanks. You won’t see it again.')
                    load()
                  })
                  .catch(fail),
            },
          ],
      e.clientX,
      e.clientY,
    )
  if (busy)
    return (
      <li className="bt">
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>{busy}</p>
        </div>
      </li>
    )
  if (!on)
    return (
      <li className="bt bt-wait">
        <Face id={other.id} name={other.name} size={38} />
        <div>
          <b>{me === 'a' ? `Waiting for ${other.name}` : `${b.a.name} challenged you`}</b>
          <span>{b.theme || 'Anything goes'}</span>
        </div>
        {me === 'a' ? (
          <button className="c-b" onClick={() => void drop('Called off.')}>
            Call it off
          </button>
        ) : (
          <>
            <button className="c-b" onClick={() => void drop('No battle, then.')}>
              No thanks
            </button>
            <button className="c-b pri" aria-expanded={ans} onClick={() => setAns(!ans)}>
              <Swords size={15} />
              Answer
            </button>
          </>
        )}
        {ans && (
          <div className="bt-ans">
            <Pick
              say="Send my clip"
              go={async (p, comp) => {
                setBusy('Getting ready…')
                try {
                  await answerBattle(b.id, p, comp, setBusy)
                  toast('It’s on! Your friends have two days to vote.')
                  load()
                } finally {
                  setBusy('')
                }
              }}
            />
            <p className="c-note">
              Up to {BATTLE_LONGEST} seconds. You’ll see {b.a.name}’s clip once yours is in, and friends of both of you can watch and vote.
            </p>
          </div>
        )}
      </li>
    )
  return (
    <li className="bt">
      <header>
        <Swords size={16} />
        <b>{b.theme || 'Anything goes'}</b>
        <span>
          <Clock size={13} />
          {over ? (win ? `${(win === 'a' ? b.a : b.b).name} won` : 'A draw') : left(b.ends!)}
        </span>
        <button className="x" aria-label="More" onClick={more}>
          <Ellipsis size={16} />
        </button>
      </header>
      {b.hidden && <p className="c-note">This battle is hidden from others until it’s been looked at.</p>}
      <div className="bt-two">
        <Half b={b} s={b.a} side="a" won={win === 'a'} />
        <Half b={b} s={b.b} side="b" won={win === 'b'} />
        {(['a', 'b'] as const).map((s, i) => (
          <button
            key={s}
            className={cx('bt-vote', b.mine === s && 'on')}
            disabled={!!me || over}
            aria-pressed={b.mine === s}
            aria-label={`Vote for ${b[s].name}`}
            onClick={() => void pick(s)}
          >
            {b.mine === s && <Check size={14} />}
            {v ? `${v[i]} ${v[i] === 1 ? 'vote' : 'votes'}` : 'Vote'}
          </button>
        ))}
      </div>
    </li>
  )
}
export function Battles({ friend }: { friend: string }) {
  const who = useAcc(s => s.me),
    net = useNet(s => s.on),
    [d, setD] = useState<{ wins: number; list: Battle[] } | null>(null),
    [err, setErr] = useState(''),
    [make, setMake] = useState(!!friend)
  const load = async () => {
    try {
      setErr('')
      setD(await battles())
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  useEffect(() => {
    if (!who) return
    void load()
    const back = () => {
      if (!document.hidden) void load()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [who?.id])
  useEffect(() => setMake(!!friend), [friend])
  const list = useMemo(() => {
    if (!d || !who) return []
    const rank = (b: Battle) => (!b.b.clip ? (b.b.id === who.id ? 0 : 2) : +new Date(b.ends!) > Date.now() ? 1 : 3)
    return [...d.list].sort((a, b) => rank(a) - rank(b) || b.made.localeCompare(a.made))
  }, [d, who?.id])
  if (!who)
    return (
      <p className="ch-tip">
        <button className="c-b pri" onClick={openSignIn}>
          Sign in to battle your friends
        </button>
      </p>
    )
  if (err)
    return (
      <p className="ai-err">
        {net ? err : 'You’re offline. Battles need a connection.'}{' '}
        <button className="c-link" onClick={() => void load()}>
          Try again
        </button>
      </p>
    )
  if (!d)
    return (
      <div className="ai-prog">
        <div className="ai-spin" />
      </div>
    )
  return (
    <>
      {make || !list.length ? (
        <New
          friend={friend}
          done={() => {
            setMake(false)
            void load()
          }}
          off={list.length ? () => setMake(false) : undefined}
        />
      ) : (
        <div className="bt-top">
          <button className="c-b pri" onClick={() => setMake(true)}>
            <Swords size={15} />
            Challenge a friend
          </button>
          {d.wins > 0 && (
            <span>
              <Crown size={15} />
              {d.wins} {d.wins === 1 ? 'win' : 'wins'}
            </span>
          )}
        </div>
      )}
      {list.length > 0 && (
        <ul className="bt-list">
          {list.map(b => (
            <One key={b.id} b={b} id={who.id} load={() => void load()} />
          ))}
        </ul>
      )}
    </>
  )
}

/** Whose templates people use most. */
export function TopList({ leave }: { leave: () => void }) {
  const net = useNet(s => s.on),
    [l, setL] = useState<Top[] | null>(null),
    [err, setErr] = useState(''),
    load = () => {
      setErr('')
      void topCreators().then(setL, e => setErr((e as Error).message))
    }
  useEffect(load, [])
  if (err)
    return (
      <p className="ai-err">
        {net ? err : 'You’re offline. This needs a connection.'}{' '}
        <button className="c-link" onClick={load}>
          Try again
        </button>
      </p>
    )
  if (!l)
    return (
      <div className="ai-prog">
        <div className="ai-spin" />
      </div>
    )
  if (!l.length) return <p className="ch-tip">Nobody’s templates have been used yet. Make one, and you could be first.</p>
  return (
    <>
      <ol className="tops">
        {l.map((t, i) => (
          <li key={t.username}>
            <button
              onClick={() => {
                leave()
                doors.creator?.(t.username)
              }}
            >
              <i className={cx(i < 3 && 'p' + (i + 1))}>{i + 1}</i>
              <Face id={t.person} name={t.name} size={36} />
              <span>
                <b>{t.name}</b>
                <small>@{t.username}</small>
              </span>
              <span className="tops-n">
                <b>{t.month}</b>
                <small>{t.month === 1 ? 'use' : 'uses'} this month</small>
              </span>
              {t.best.thumb && <img src={t.best.thumb} alt={`Most used: ${t.best.name}`} loading="lazy" />}
            </button>
          </li>
        ))}
      </ol>
      <p className="c-note">How often people used each creator’s templates in the last 30 days. Using your own doesn’t count.</p>
    </>
  )
}
