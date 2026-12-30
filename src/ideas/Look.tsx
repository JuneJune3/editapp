import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  GraduationCap,
  Link2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { uid } from '../core/anim'
import type { Asset } from '../core/types'
import { cancelLink, grabLink, linkSupported, looksLikeLink, type LinkProgress } from '../ai/link'
import { assetBlob, closeMedia, io, probe } from '../engine/media'
import { cx, drag } from '../ui/bits'
import { showMe } from '../ui/hint'
import { desktop, getData, idb, pickFiles, setData } from '../ui/platform'
import { preview } from '../ui/playback'
import { fail, get, toast, useS } from '../ui/store'
import { study, type Kind, type Moment, type Study } from './analyze'
import './ideas.css'

/**
 * Learn from an edit: a clip plays beside your own project, slowed down, looped or frame by frame,
 * with a list of what happens in it and which tool here does the same. You do the editing.
 */
interface Kept {
  id: string
  name: string
  path?: string
  at: number
  s: Study
}
interface L {
  open: boolean
  mini: boolean
  id: string
  name: string
  url: string
  s: Study | null
  busy: number | null
  kept: Kept[]
}
export const useLook = create<L>(() => ({ open: false, mini: false, id: '', name: '', url: '', s: null, busy: null, kept: [] }))
export function openLook() {
  preview.pause()
  useLook.setState({ open: true, mini: false })
  void getData<Kept[]>('studies', []).then(kept => useLook.setState({ kept }))
}
let stop = false
const drop = () => {
  const { url } = useLook.getState()
  if (url) URL.revokeObjectURL(url)
}
const shut = () => {
  stop = true
  drop()
  useLook.setState({ open: false, id: '', url: '', s: null, busy: null })
}
const blobKey = (id: string) => 'study-' + id

async function take(src: File | string) {
  const name = typeof src === 'string' ? src.split(/[\\/]/).pop()! : src.name,
    id = uid('s'),
    path = typeof src === 'string' ? src : desktop ? (await desktop.pathFor(src)) || undefined : undefined
  stop = false
  drop()
  useLook.setState({ busy: 0, s: null, url: '', id, name })
  let a: Asset | null = null
  try {
    a = await probe(id, name, path ? { path } : { blob: src as File })
    const blob = await assetBlob(a)
    useLook.setState({ url: URL.createObjectURL(blob) })
    const s = await study(
      a,
      blob,
      busy => {
        if (useLook.getState().id === id) useLook.setState({ busy })
      },
      () => stop || useLook.getState().id !== id,
    )
    useLook.setState({ s, busy: null })
    // the last few are kept, so they can be opened again next time
    const old = await getData<Kept[]>('studies', []),
      kept = [{ id, name, path, at: Date.now(), s }, ...old].slice(0, 6)
    if (!path) await idb('media', 'readwrite', o => o.put(blob, blobKey(id))).catch(() => {})
    for (const k of old.filter(o => !kept.includes(o)))
      if (!k.path) void idb('media', 'readwrite', o => o.delete(blobKey(k.id))).catch(() => {})
    await setData('studies', kept)
    useLook.setState({ kept })
  } catch (e) {
    if ((e as Error).message !== 'cancelled') {
      fail(e)
      drop()
      useLook.setState({ id: '', url: '', s: null, busy: null })
    }
  } finally {
    if (a) {
      closeMedia(a.id)
      io.blobs.delete(a.id)
    }
  }
}
async function again(k: Kept) {
  try {
    const b = k.path
      ? await assetBlob({ id: k.id, path: k.path, name: k.name } as Asset)
      : await idb<Blob | undefined>('media', 'readonly', o => o.get(blobKey(k.id)))
    if (!b) throw new Error('That clip isn’t on this device any more.')
    drop()
    useLook.setState({ id: k.id, name: k.name, s: k.s, url: URL.createObjectURL(b), busy: null })
  } catch (e) {
    fail(e)
  }
}
async function forget(k: Kept) {
  const kept = useLook.getState().kept.filter(x => x.id !== k.id)
  useLook.setState({ kept })
  await setData('studies', kept)
  if (!k.path) await idb('media', 'readwrite', o => o.delete(blobKey(k.id))).catch(() => {})
}

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const HUE: Record<Kind, string> = {
  cut: '#fff',
  flash: '#ffe9a8',
  dark: '#8b93a1',
  negative: '#c9a2ff',
  zoom: '#ff8f70',
  push: '#ffb59f',
  shake: '#ff5c5c',
  whip: '#4be3c1',
  spin: '#5bb8ff',
  blur: '#9fb4d8',
  split: '#ff6bd0',
  slow: '#8bd46e',
  fast: '#8bd46e',
  freeze: '#7de0ff',
  bw: '#c3c8d0',
}
const WHERE = { preset: 'Presets', transition: 'Transitions', effect: 'Effects', velocity: 'Velocity' }

function Pick() {
  const kept = useLook(s => s.kept),
    [link, setLink] = useState(''),
    [dl, setDl] = useState<LinkProgress | null>(null)
  const file = async () => {
    const [f] = await pickFiles('video/*,.mov,.mkv', false)
    if (f) void take(f)
  }
  const go = async () => {
    setDl({ text: 'Starting' })
    try {
      void take(await grabLink(link, null, 720, setDl))
    } catch (e) {
      if ((e as Error).message !== 'cancelled') fail(e)
    } finally {
      setDl(null)
    }
  }
  if (dl)
    return (
      <div className="lrn-pick">
        <div className="ai-spin" />
        <p>
          {dl.text}
          {dl.pct ? `, ${Math.round(dl.pct)}%` : ''}
        </p>
        <button className="c-b" onClick={() => void cancelLink()}>
          Cancel
        </button>
      </div>
    )
  return (
    <div
      className="lrn-pick"
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault()
        e.stopPropagation()
        const f = e.dataTransfer.files[0]
        if (f) void take(f)
      }}
    >
      <GraduationCap size={30} />
      <p>
        Put in an edit you like. You’ll see every cut, beat and effect in it, and which tool here does the same, so you can make your own.
      </p>
      <button className="c-b pri" onClick={() => void file()}>
        <Upload size={15} />
        Choose a video
      </button>
      {linkSupported() && (
        <form
          onSubmit={e => {
            e.preventDefault()
            void go()
          }}
        >
          <input
            className="c-in"
            value={link}
            placeholder="or paste a YouTube or Twitch link"
            aria-label="Link to a video"
            onChange={e => setLink(e.target.value)}
          />
          {looksLikeLink(link) && (
            <button className="c-b">
              <Link2 size={15} />
              Get
            </button>
          )}
        </form>
      )}
      {kept.length > 0 && (
        <ul>
          {kept.map(k => (
            <li key={k.id}>
              <button className="o" onClick={() => void again(k)}>
                <Clapperboard size={15} />
                <b>{k.name.replace(/\.[^.]+$/, '')}</b>
                <span>{clock(k.s.dur).replace(/\.\d$/, '')}</span>
              </button>
              <button className="x" aria-label={`Forget ${k.name}`} onClick={() => void forget(k)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Summary({ s }: { s: Study }) {
  const shots = s.cuts.length + 1,
    avg = s.dur / shots
  return (
    <div className="lrn-sum">
      <dl>
        <div>
          <dt>Shots</dt>
          <dd>{shots}</dd>
        </div>
        <div>
          <dt>Each about</dt>
          <dd>{avg.toFixed(1)} s</dd>
        </div>
        {s.bpm > 0 && (
          <div>
            <dt>Tempo</dt>
            <dd>{s.bpm} BPM</dd>
          </div>
        )}
        {s.cuts.length > 1 && s.beats.length > 0 && (
          <div>
            <dt>Cuts on the beat</dt>
            <dd>{Math.round(s.onBeat * 100)}%</dd>
          </div>
        )}
        <div>
          <dt>Size</dt>
          <dd>
            {s.w} × {s.h}
          </dd>
        </div>
      </dl>
      <div className="lrn-look">
        <span className="sw">
          {s.look.colors.map(c => (
            <i key={c} style={{ background: c }} title={c} />
          ))}
        </span>
        <p>
          {s.look.say.join(', ')}
          {s.bars ? ', black bars' : ''}.
        </p>
      </div>
      <p className="lrn-uses">
        For that color, try{' '}
        {s.look.use.map((u, i) => (
          <span key={u.id + u.name}>
            {i > 0 && ' or '}
            <button className="c-link" onClick={() => showMe(u)}>
              {u.name}
            </button>
          </span>
        ))}
        .
      </p>
    </div>
  )
}

function Watch({ s, url }: { s: Study; url: string }) {
  const v = useRef<HTMLVideoElement>(null),
    bar = useRef<HTMLDivElement>(null),
    list = useRef<HTMLUListElement>(null),
    [t, setT] = useState(0),
    [on, setOn] = useState(false),
    [rate, setRate] = useState(1),
    [loop, setLoop] = useState<'all' | 'shot'>('all'),
    [quiet, setQuiet] = useState(false),
    mini = useLook(x => x.mini),
    follow = useRef(true)
  const edges = useMemo(() => [0, ...s.cuts, s.dur], [s]),
    shotAt = (x: number) => {
      let i = 0
      while (i + 2 < edges.length && x >= edges[i + 1] - 0.02) i++
      return i
    },
    f = 1 / Math.max(12, Math.min(60, s.fps || 30)),
    moments = useMemo(() => s.moments.filter(m => m.kind !== 'cut'), [s])
  useEffect(() => {
    const el = v.current!
    let id = 0
    const tick = () => {
      setT(el.currentTime)
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [])
  useEffect(() => {
    const el = v.current!
    el.playbackRate = rate
  }, [rate, url])
  // keep going round the shot that's playing
  const lock = useRef<[number, number] | null>(null)
  useEffect(() => {
    lock.current = null
  }, [loop])
  useEffect(() => {
    if (loop !== 'shot') return
    const el = v.current!
    if (!lock.current) {
      const i = shotAt(el.currentTime)
      lock.current = [edges[i], edges[i + 1]]
    }
    if (on && t >= lock.current[1] - f * 0.6) el.currentTime = lock.current[0] + 0.001
  }, [t, on, loop])
  useEffect(() => {
    const el = v.current!
    if (!on) return
    const q = useS.subscribe((a, b) => {
      if (a.playing && !b.playing) el.pause()
    })
    return q
  }, [on])
  const go = (x: number, hold = true) => {
    const el = v.current!
    if (hold) el.pause()
    el.currentTime = Math.max(0, Math.min(s.dur - f / 2, x))
    if (loop === 'shot') {
      const i = shotAt(x)
      lock.current = [edges[i], edges[i + 1]]
    }
  }
  const play = () => {
    const el = v.current!
    if (el.paused) {
      if (get().playing) preview.pause()
      void el.play().catch(() => toast('This video can’t be played here.', true))
    } else el.pause()
  }
  const step = (d: number) => go((Math.round(v.current!.currentTime / f) + d) * f + f * 0.3)
  const scrub = (e: React.PointerEvent) => {
    const b = bar.current!.getBoundingClientRect(),
      to = (x: number) => go(((x - b.left) / b.width) * s.dur)
    to(e.clientX)
    drag(e, (_x, _y, ev) => to(ev.clientX))
  }
  const now = moments.filter(m => t >= m.t - f && t < Math.max(m.end, m.t + 0.25)),
    cur = now[now.length - 1]
  useEffect(() => {
    if (cur && follow.current && on)
      list.current?.querySelector<HTMLElement>('.on')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [cur])
  const keys = (e: React.KeyboardEvent) => {
    if (/INPUT|TEXTAREA/.test((e.target as Element).tagName)) return
    const k = e.key
    if (k === ' ') {
      e.preventDefault()
      e.stopPropagation()
      play()
    } else if (k === 'ArrowLeft' || k === ',') {
      e.preventDefault()
      e.stopPropagation()
      step(-1)
    } else if (k === 'ArrowRight' || k === '.') {
      e.preventDefault()
      e.stopPropagation()
      step(1)
    }
  }
  return (
    <div
      className="lrn-watch"
      onKeyDown={keys}
      onKeyUp={e => {
        if (e.key === ' ') e.stopPropagation()
      }}
    >
      <div className="lrn-vid" style={{ aspectRatio: `${s.w} / ${s.h}` }}>
        <video
          ref={v}
          src={url}
          playsInline
          loop={loop === 'all'}
          muted={quiet}
          onPlay={() => setOn(true)}
          onPause={() => setOn(false)}
          onClick={play}
        />
        {cur && !mini && (
          <span className="lrn-now" style={{ '--c': HUE[cur.kind] } as React.CSSProperties}>
            {cur.say}
          </span>
        )}
      </div>
      {!mini && (
        <>
          <div
            className="lrn-bar"
            ref={bar}
            onPointerDown={scrub}
            role="slider"
            aria-label="Position"
            aria-valuemin={0}
            aria-valuemax={s.dur}
            aria-valuenow={t}
            tabIndex={0}
          >
            {edges.slice(0, -1).map((a, i) => (
              <i
                key={i}
                className={cx('sh', i % 2 > 0 && 'odd', loop === 'shot' && lock.current?.[0] === a && 'lock')}
                style={{ left: `${(a / s.dur) * 100}%`, width: `${((edges[i + 1] - a) / s.dur) * 100}%` }}
              />
            ))}
            {moments.map((m, i) => (
              <i
                key={'m' + i}
                className="mo"
                style={{
                  left: `${(m.t / s.dur) * 100}%`,
                  width: `max(4px, ${((m.end - m.t) / s.dur) * 100}%)`,
                  background: HUE[m.kind],
                  top: ['slow', 'fast', 'push', 'bw', 'freeze'].includes(m.kind) ? 23 : 12,
                }}
              />
            ))}
            {s.beats.map((b, i) => (
              <i key={'b' + i} className="bt" style={{ left: `${(b / s.dur) * 100}%` }} />
            ))}
            <b style={{ left: `${(t / s.dur) * 100}%` }} />
          </div>
          <div className="lrn-ctl">
            <button className="x" aria-label="Back one frame" title="Back one frame (left arrow)" onClick={() => step(-1)}>
              <ChevronLeft size={19} />
            </button>
            <button className="x play" aria-label={on ? 'Pause' : 'Play'} onClick={play}>
              {on ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <button className="x" aria-label="Forward one frame" title="Forward one frame (right arrow)" onClick={() => step(1)}>
              <ChevronRight size={19} />
            </button>
            <div className="m-seg" role="group" aria-label="Playback speed">
              {(
                [
                  [1, '1×'],
                  [0.5, '½'],
                  [0.25, '¼'],
                  [0.1, '⅒'],
                ] as [number, string][]
              ).map(([r, n]) => (
                <button key={r} aria-pressed={rate === r} onClick={() => setRate(r)}>
                  {n}
                </button>
              ))}
            </div>
            <button
              className={cx('x', loop === 'shot' && 'on')}
              aria-pressed={loop === 'shot'}
              aria-label="Repeat this shot"
              title="Repeat this shot"
              onClick={() => setLoop(loop === 'shot' ? 'all' : 'shot')}
            >
              {loop === 'shot' ? <Repeat1 size={17} /> : <Repeat size={17} />}
            </button>
            <button className="x" aria-label={quiet ? 'Sound on' : 'Sound off'} onClick={() => setQuiet(!quiet)}>
              {quiet ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <span className="tm">{clock(t)}</span>
          </div>
          <div className="lrn-list">
            <Summary s={s} />
            {moments.length ? (
              <ul
                ref={list}
                onPointerEnter={() => {
                  follow.current = false
                }}
                onPointerLeave={() => {
                  follow.current = true
                }}
              >
                {moments.map((m: Moment, i) => (
                  <li key={i} className={cx(now.includes(m) && 'on')} style={{ '--c': HUE[m.kind] } as React.CSSProperties}>
                    <button className="o" onClick={() => go(m.t)}>
                      <time>{clock(m.t)}</time>
                      <div>
                        <b>{m.say}</b>
                        <span>{m.how}</span>
                      </div>
                    </button>
                    {m.use && (
                      <button
                        className="use"
                        title={`Show “${m.use.name}” in ${WHERE[m.use.group]}`}
                        onClick={() => {
                          if (matchMedia('(max-width:720px)').matches) useLook.setState({ mini: true })
                          showMe(m.use!)
                        }}
                      >
                        {m.use.name}
                        <small>{WHERE[m.use.group]}</small>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="c-note">Only clean cuts in this one. Watch how long each shot lasts.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/** Floats over the editor so you can work while it plays. On a phone it shrinks to a small player. */
export function Look() {
  const { open, mini, s, url, busy, name } = useLook(),
    view = useS(x => x.view),
    mode = useS(x => x.mode),
    [pos, setPos] = useState<{ x: number; y: number; w: number } | null>(null),
    box = useRef<HTMLElement>(null)
  useEffect(() => {
    void getData('look-pos', null).then(p => p && setPos(p))
  }, [])
  if (!open) return null
  const phone = innerWidth < 720,
    at =
      pos && !phone
        ? {
            left: Math.max(0, Math.min(innerWidth - 120, pos.x)),
            top: Math.max(0, Math.min(innerHeight - 60, pos.y)),
            width: pos.w,
            right: 'auto',
          }
        : undefined
  const save = (p: typeof pos) => {
    setPos(p)
    void setData('look-pos', p)
  }
  const move = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button')) return
    const b = box.current!.getBoundingClientRect()
    if (phone && !mini) return
    drag(
      e,
      (dx, dy) => {
        const p = { x: b.left + dx, y: b.top + dy, w: pos?.w ?? b.width }
        if (phone) {
          box.current!.style.left = p.x + 'px'
          box.current!.style.top = p.y + 'px'
          box.current!.style.right = 'auto'
        } else setPos(p)
      },
      m => {
        if (m && !phone) {
          const r = box.current!.getBoundingClientRect()
          save({ x: r.left, y: r.top, w: r.width })
        }
      },
    )
  }
  const size = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect()
    e.stopPropagation()
    drag(
      e,
      dx => setPos({ x: b.left, y: b.top, w: Math.max(300, Math.min(760, b.width + dx)) }),
      () => {
        const r = box.current!.getBoundingClientRect()
        save({ x: r.left, y: r.top, w: r.width })
      },
      'nwse-resize',
    )
  }
  return (
    <aside
      ref={box}
      className={cx('lrn', mini && 'mini', phone && 'onphone', view === 'home' && 'home', mode === 'pro' && 'pro')}
      style={at}
      aria-label="Learn from an edit"
    >
      <header onPointerDown={move}>
        <GraduationCap size={16} />
        <b>{s || busy !== null ? name.replace(/\.[^.]+$/, '') : 'Learn from an edit'}</b>
        {s && !mini && (
          <button
            className="c-link"
            onClick={() => {
              drop()
              useLook.setState({ id: '', s: null, url: '' })
            }}
          >
            Change
          </button>
        )}
        {s && (
          <button className="x" aria-label={mini ? 'Make it bigger' : 'Make it small'} onClick={() => useLook.setState({ mini: !mini })}>
            {mini ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
          </button>
        )}
        <button className="x" aria-label="Close" onClick={shut}>
          <X size={16} />
        </button>
      </header>
      {s && url ? (
        <Watch key={url} s={s} url={url} />
      ) : busy !== null ? (
        <div className="lrn-pick">
          <div className="ai-spin" />
          <p>Watching it closely, {Math.round(busy * 100)}%</p>
          <button
            className="c-b"
            onClick={() => {
              stop = true
              drop()
              useLook.setState({ id: '', url: '', busy: null })
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <Pick />
      )}
      {!phone && !mini && s && <i className="lrn-size" onPointerDown={size} />}
    </aside>
  )
}
