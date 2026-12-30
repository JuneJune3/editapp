import { useEffect, useRef, useState } from 'react'
import { FileAudio, Flag, Pause, Play, Search, Trash2, Upload } from 'lucide-react'
import { openSignIn, Sheet } from '../cloud/Cloud'
import { report } from '../cloud/friends'
import { useNet } from '../cloud/net'
import { useAcc } from '../cloud/supa'
import { cx } from '../ui/bits'
import { pickFiles } from '../ui/platform'
import { edit, fail, get, importMedia, placeAssets, toast } from '../ui/store'
import { builtIn, drop, fileOf, find, KINDS, MAX_SEC, share, type Kind, type Sound } from './api'
import { closeSounds, openSounds, useSounds, type Ready } from './open'
import './sounds.css'

const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** One sound plays at a time, and it stops when the page closes. */
function usePlayer() {
  const el = useRef<HTMLAudioElement | null>(null),
    url = useRef(''),
    [on, setOn] = useState(''),
    [at, setAt] = useState(0)
  const stop = () => {
    el.current?.pause()
    el.current = null
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = ''
    setOn('')
    setAt(0)
  }
  useEffect(() => stop, [])
  const play = async (s: Sound) => {
    const same = on === s.id
    stop()
    if (same) return
    setOn(s.id)
    try {
      let src = s.file
      if (!src) src = url.current = URL.createObjectURL((await fileOf(s.id)).blob)
      const a = new Audio(src)
      el.current = a
      a.ontimeupdate = () => el.current === a && setAt(a.currentTime / (a.duration || s.dur))
      a.onended = () => el.current === a && stop()
      await a.play()
    } catch (e) {
      // starting another one while this one loads isn't a problem worth telling
      if ((e as Error).name === 'AbortError') return
      stop()
      fail(new Error('That sound couldn’t be played. Try again.'))
    }
  }
  return { on, at, play, stop }
}
const Wave = ({ s, at }: { s: Sound; at: number }) => (
  <svg className="sd-wave" viewBox={`0 0 ${Math.max(1, s.peaks.length) * 3} 24`} preserveAspectRatio="none" aria-hidden="true">
    {s.peaks.map((v, i) => (
      <rect key={i} x={i * 3} y={12 - v * 0.115} width="2" height={Math.max(1, v * 0.23)} className={i / s.peaks.length < at ? 'on' : ''} />
    ))}
  </svg>
)

/** Bring the picked sound to where the page was opened from. */
async function take(s: Sound) {
  const { to, slot } = useSounds.getState(),
    { blob, name } = await fileOf(s.id, true),
    f = new File([blob], name, { type: blob.type })
  if (to === 'slot') await (await import('../templates/api')).fillSlot(slot!, f, undefined, s.id)
  else if (to === 'studio') await (await import('../studio/store')).addFiles([f])
  else if (to === 'new') {
    const [{ takeSound }, { keepSound, openSong, songOf }] = await Promise.all([import('../studio/extract'), import('../studio/store')])
    openSong(songOf([keepSound(await takeSound(f, s.name))], s.name), 'remix')
  } else {
    const [id] = await importMedia([f])
    if (!id) return
    edit('Import', p => {
      p.assets[id].sound = s.id
      p.assets[id].name = s.name
    })
    if (get().mode === 'mobile') (await import('../mobile/ops')).addSound(id)
    else placeAssets([id])
  }
  closeSounds()
}

function List() {
  const who = useAcc(s => s.me),
    net = useNet(s => s.on),
    to = useSounds(s => s.to),
    [q, setQ] = useState(''),
    [kind, setKind] = useState<Kind | '' | 'mine'>(''),
    [sort, setSort] = useState<'top' | 'new'>('top'),
    [own, setOwn] = useState<Sound[]>([]),
    [l, setL] = useState<Sound[] | null>(null),
    [more, setMore] = useState(false),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(''),
    [sure, setSure] = useState(''),
    [flag, setFlag] = useState<Sound | null>(null),
    [why, setWhy] = useState(''),
    player = usePlayer()
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean),
    args = { q: q.trim(), kind: kind === 'mine' ? '' : kind, sort, mine: kind === 'mine' }
  useEffect(() => {
    void builtIn().then(setOwn)
  }, [])
  useEffect(() => {
    if (!net) return setL([])
    let live = true
    setErr('')
    const h = setTimeout(
      () => {
        find(args)
          .then(r => {
            if (!live) return
            setL(r)
            setMore(r.length === 40)
          })
          .catch(e => {
            if (!live) return
            setL([])
            setMore(false)
            setErr((e as Error).message)
          })
      },
      q ? 250 : 0,
    )
    return () => {
      live = false
      clearTimeout(h)
    }
  }, [q, kind, sort, net, who?.id])
  const ours =
      kind === 'mine' || (kind && kind !== 'beat')
        ? []
        : own.filter(s => words.every(w => `${s.name} ${s.tags.join(' ')} beat editapp`.toLowerCase().includes(w))),
    all = [...(l ?? []), ...(more ? [] : ours)]
  const use = async (s: Sound) => {
    player.stop()
    setBusy(s.id)
    try {
      await take(s)
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }
  if (flag)
    return (
      <form
        className="sd-form"
        onSubmit={e => {
          e.preventDefault()
          void report('sound', flag.id, why)
            .then(() => {
              setL(x => x?.filter(s => s.id !== flag.id) ?? null)
              setFlag(null)
              setWhy('')
              toast('Thanks. It will be looked at.')
            })
            .catch(fail)
        }}
      >
        <h3>Report “{flag.name}”</h3>
        <label>
          What’s wrong with it?
          <textarea
            className="c-in"
            rows={3}
            maxLength={500}
            autoFocus
            value={why}
            placeholder="For example: it’s my song, and I didn’t say yes"
            onChange={e => setWhy(e.target.value)}
          />
        </label>
        <div className="ac-btns">
          <button type="button" className="c-b" onClick={() => setFlag(null)}>
            Cancel
          </button>
          <button className="c-b pri">Report it</button>
        </div>
      </form>
    )
  return (
    <>
      <div className="sd-top">
        <label className="sd-find">
          <Search size={16} />
          <input value={q} placeholder="Search songs, beats and sounds" aria-label="Search sounds" onChange={e => setQ(e.target.value)} />
        </label>
        <button className="c-b pri" onClick={() => (who ? useSounds.setState({ share: true }) : openSignIn())}>
          <Upload size={15} />
          Share a sound
        </button>
      </div>
      <div className="sd-kinds" role="group" aria-label="Kind">
        {([['', 'All'], ...KINDS, ...(who ? [['mine', 'Yours']] : [])] as [typeof kind, string][]).map(([k, n]) => (
          <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {n}
          </button>
        ))}
        {kind !== 'mine' && (
          <button className="sd-sort" onClick={() => setSort(sort === 'top' ? 'new' : 'top')}>
            {sort === 'top' ? 'Most used first' : 'Newest first'}
          </button>
        )}
      </div>
      {!net && <p className="c-note">You’re offline. These beats are made on your device.</p>}
      {err && <p className="c-note">{err}</p>}
      {l === null && net ? (
        <div className="ai-prog">
          <div className="ai-spin" />
        </div>
      ) : (
        <ul className="sd-list">
          {all.map(s => (
            <li key={s.id} className={cx(player.on === s.id && 'on')}>
              <button
                className="sd-play"
                aria-label={`${player.on === s.id ? 'Stop' : 'Play'} ${s.name}`}
                onClick={() => void player.play(s)}
              >
                {player.on === s.id ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <div>
                <b>{s.name}</b>
                <Wave s={s} at={player.on === s.id ? player.at : 0} />
                <small>
                  {s.by} · {secs(s.dur)}
                  {s.uses > 0 && ` · used ${s.uses} ${s.uses === 1 ? 'time' : 'times'}`}
                  {s.hidden && (s.flag === 'down' ? ' · taken down' : ' · waiting for a check')}
                </small>
              </div>
              {s.person && s.person === who?.id ? (
                <button className="x" aria-label={`Delete ${s.name}`} onClick={() => setSure(sure === s.id ? '' : s.id)}>
                  <Trash2 size={16} />
                </button>
              ) : (
                s.person &&
                who && (
                  <button className="x" aria-label={`Report ${s.name}`} onClick={() => setFlag(s)}>
                    <Flag size={15} />
                  </button>
                )
              )}
              {sure === s.id ? (
                <button
                  className="c-b pri bad"
                  onClick={() =>
                    void drop(s)
                      .then(() => {
                        setL(x => x?.filter(y => y.id !== s.id) ?? null)
                        toast('Deleted. Edits that already use it keep it.')
                      })
                      .catch(fail)
                  }
                >
                  Delete
                </button>
              ) : (
                <button className="c-b" disabled={!!busy || s.flag === 'down'} onClick={() => void use(s)}>
                  {busy === s.id ? 'Adding…' : to === 'new' ? 'Open' : 'Use'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {l !== null && !all.length && !err && (
        <p className="c-note">
          {kind === 'mine' ? 'You haven’t shared any sounds yet.' : 'Nothing found. Try another word, or share the first one.'}
        </p>
      )}
      {more && (
        <button
          className="c-b sd-more"
          onClick={() =>
            void find({ ...args, skip: l!.length })
              .then(r => {
                setL(x => [...(x ?? []), ...r.filter(s => !x?.some(y => y.id === s.id))])
                setMore(r.length === 40)
              })
              .catch(fail)
          }
        >
          Show more
        </button>
      )}
    </>
  )
}

function Share({ first }: { first?: Ready }) {
  const [s, setS] = useState<Ready | null>(first ?? null),
    [name, setName] = useState(first?.name.slice(0, 60) ?? ''),
    [kind, setKind] = useState<Kind>('song'),
    [tags, setTags] = useState(''),
    [mine, setMine] = useState(false),
    [busy, setBusy] = useState(''),
    [err, setErr] = useState(''),
    long = !!s && s.sound.duration > MAX_SEC + 0.5
  const back = () => useSounds.setState({ share: false, ready: undefined })
  const pick = async () => {
    const [f] = await pickFiles('audio/*,video/*', false)
    if (!f) return
    setErr('')
    setBusy('Taking the sound out…')
    try {
      const t = await (await import('../studio/extract')).takeSound(f, f.name)
      setS({ name: t.name, sound: t.sound })
      if (!name) setName(t.name.replace(/\.[^.]+$/, '').slice(0, 60))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  const go = async () => {
    setErr('')
    setBusy('Getting it ready…')
    try {
      const r = await share(
        s!,
        {
          name: name.trim(),
          kind,
          tags: tags
            .split(/[,#]/)
            .map(x => x.trim())
            .filter(Boolean)
            .slice(0, 6),
          mine,
        },
        setBusy,
      )
      toast(r.hidden ? 'It’s uploaded. It will show up once it’s been checked.' : 'It’s up. Anyone can find and use it now.')
      back()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  return (
    <form
      className="sd-form"
      onSubmit={e => {
        e.preventDefault()
        void go()
      }}
    >
      <button type="button" className={cx('sd-file', s && 'got')} disabled={!!busy} onClick={() => void pick()}>
        <FileAudio size={20} />
        <span>
          <b>{s ? s.name : 'Pick a song, a recording or a video'}</b>
          <small>{s ? `${secs(s.sound.duration)} · tap to pick another` : 'Up to 4 minutes'}</small>
        </span>
      </button>
      {long && <p className="ac-err">That’s longer than 4 minutes. Cut it in the audio studio first, then share it from Export.</p>}
      <label>
        Name
        <input className="c-in" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
      </label>
      <div className="sd-kinds" role="group" aria-label="What is it?">
        {KINDS.map(([k, n]) => (
          <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {{ song: 'Song', beat: 'Beat', effect: 'Sound effect', voice: 'Voice' }[k] ?? n}
          </button>
        ))}
      </div>
      <label>
        Words to find it by
        <input
          className="c-in"
          value={tags}
          maxLength={120}
          placeholder="phonk, slowed, car edit"
          onChange={e => setTags(e.target.value)}
        />
      </label>
      <label className="sd-mine">
        <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />
        <span>I made this, or I have permission to share it. Other people can use it in their edits and post them.</span>
      </label>
      {err && (
        <p className="ac-err" role="alert">
          {err}
        </p>
      )}
      <div className="ac-btns">
        <button type="button" className="c-b" disabled={!!busy} onClick={back}>
          Cancel
        </button>
        <button className="c-b pri" disabled={!!busy || !s || long || !name.trim() || !mine}>
          {busy || 'Share it'}
        </button>
      </div>
    </form>
  )
}

export function Sounds() {
  const { open, share, ready } = useSounds(),
    who = useAcc(s => s.me)
  if (!open) return null
  return (
    <Sheet title={share && who ? 'Share a sound' : 'Sounds'} onClose={closeSounds} wide>
      {share && who ? (
        <Share first={ready} />
      ) : share ? (
        <div className="sd-form">
          <p className="c-note">Sign in to share sounds. Finding and using them works without an account.</p>
          <div className="ac-btns">
            <button className="c-b" onClick={() => openSounds('project')}>
              Look around
            </button>
            <button className="c-b pri" onClick={openSignIn}>
              Sign in
            </button>
          </div>
        </div>
      ) : (
        <List />
      )}
    </Sheet>
  )
}
