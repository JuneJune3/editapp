import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  BadgeCheck,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CloudOff,
  Ellipsis,
  Heart,
  LayoutTemplate,
  Link2,
  MessageCircle,
  Play,
  Send,
  Share2,
  Shuffle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { ago, cx, popup } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { useAcc } from '../cloud/supa'
import { Face, openPanel, shareLink } from '../cloud/Cloud'
import { isOn, refreshPals, report, sendDm, usePals } from '../cloud/friends'
import { linkTo } from '../cloud/linkparse'
import { doors } from '../cloud/links'
import { useNet } from '../cloud/net'
import { UsesPlus } from '../plus/PlusSheet'
import { feed, isReady, readyMade, removeTemplate, saveForLater, useTemplate, type Template } from './api'
import { forgetTemplate, isOwn, savedTemplates } from './saved'
import { again, back, leave, n, need, openCreator, ui } from './shell'
import { drop, like, likeRemark, loadSoc, say, social, talk, useSoc, type Remark } from './social'

/** One template fills the screen; scroll for the next. Its likes, comments, sharing and everything you can do with it are on top. */
const still = () =>
  matchMedia('(prefers-reduced-motion:reduce)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
const typing = (e: Event) => /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)
/** Why one of your own is hidden from everyone else. */
const WHY = {
  words: 'Some of the words in it need a look first. Until then, only you can see it.',
  link: 'It has a link in its name or description, so it needs a look first. Until then, only you can see it.',
  before: 'One of yours was taken down before, so this one needs a look first. Until then, only you can see it.',
  reported: 'Someone reported it. It’s hidden until it’s been looked at.',
  down: 'It was taken down. Only you can see it.',
}

export function Watch() {
  const first = ui.getState(),
    [list, setList] = useState<Template[]>(() => (first.list.some(t => t.id === first.t!.id) ? first.list : [first.t!])),
    [at, setAt] = useState(() =>
      Math.max(
        0,
        list.findIndex(t => t.id === first.t!.id),
      ),
    )
  const box = useRef<HTMLDivElement>(null),
    who = useAcc(s => s.me),
    on = useNet(s => s.on),
    [side, setSide] = useState<'' | 'talk' | 'share'>(''),
    [sound, setSound] = useState(true),
    t = list[at],
    now = useRef(at),
    page = useRef(0),
    busy = useRef(false)
  now.current = at
  const to = useCallback((i: number) => {
    const b = box.current
    if (b && i >= 0 && i < b.children.length) b.scrollTo({ top: i * b.clientHeight, behavior: still() ? 'auto' : 'smooth' })
  }, [])
  useLayoutEffect(() => {
    const b = box.current!
    b.scrollTop = now.current * b.clientHeight
    let h = b.clientHeight
    const ro = new ResizeObserver(() => {
      if (b.clientHeight !== h) {
        h = b.clientHeight
        b.scrollTop = now.current * h
      }
    })
    ro.observe(b)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    void loadSoc(list.slice(Math.max(0, at - 2), at + 8).map(t => t.id))
  }, [at, list, who?.id, on])
  useEffect(() => {
    ui.setState({ t })
  }, [t])
  // near the end the next ones are added: first what comes with the app, then what people shared
  useEffect(() => {
    if (at < list.length - 4 || busy.current || page.current < 0) return
    busy.current = true
    let live = true
    const add = (l: Template[]) => {
      if (live)
        setList(s => {
          const had = new Set(s.map(t => t.id)),
            more = l.filter(t => !had.has(t.id))
          return more.length ? [...s, ...more] : s
        })
    }
    void (async () => {
      if (!page.current) add(await readyMade())
      if (!on) return
      const l = await feed('trending', '', false, page.current * 60)
      page.current = l.length < 60 ? -1 : page.current + 1
      add(l)
    })()
      .catch(() => {})
      .finally(() => {
        busy.current = false
      })
    return () => {
      live = false
      busy.current = false
    }
  }, [at, list.length, on])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (document.querySelector('.menu') || document.querySelector('.c-veil')) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        return side ? setSide('') : back()
      }
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const d = { ArrowDown: 1, PageDown: 1, j: 1, ArrowUp: -1, PageUp: -1, k: -1 }[e.key]
      if (d) {
        e.preventDefault()
        e.stopPropagation()
        to(now.current + d)
      } else if (e.key === 'm') {
        e.stopPropagation()
        setSound(s => !s)
      } else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) {
        e.preventDefault()
        e.stopPropagation()
        box.current?.querySelector<HTMLElement>('.tv-on .tv-tap')?.click()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [side, to])
  // the list loses one that was deleted or reported
  const gone = (out = false) => {
    again()
    if (out) return back()
    const l = list.filter(x => x.id !== t.id)
    if (!l.length) return back()
    setList(l)
    setAt(Math.min(at, l.length - 1))
  }
  return (
    <div
      className={cx('tv', side === 'talk' && 'tv-side')}
      role="dialog"
      aria-modal="true"
      aria-label={t.name}
      onKeyDown={e => e.stopPropagation()}
    >
      <div className="tv-main">
        <div
          className="tv-list"
          ref={box}
          onScroll={e => {
            const b = e.currentTarget,
              i = Math.max(0, Math.min(list.length - 1, Math.round(b.scrollTop / b.clientHeight)))
            if (i !== now.current) setAt(i)
          }}
        >
          {list.map((x, i) => (
            <section
              key={x.id}
              className={cx('tv-one', i === at && 'tv-on')}
              style={{ '--ar': x.w / x.h } as React.CSSProperties}
              aria-hidden={i !== at || undefined}
            >
              {Math.abs(i - at) < 3 && (
                <Slide
                  t={x}
                  on={i === at}
                  near={i === at + 1 || i === at - 1}
                  sound={sound}
                  mute={() => setSound(false)}
                  open={setSide}
                  gone={gone}
                />
              )}
            </section>
          ))}
        </div>
        <button className="tv-x" aria-label="Back" onClick={back}>
          <ChevronLeft size={22} />
        </button>
        {!isReady(t.id) && t.preview && (
          <button className="tv-snd" aria-label={sound ? 'Turn sound off' : 'Turn sound on'} onClick={() => setSound(!sound)}>
            {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
          </button>
        )}
        <div className="tv-nav">
          <button aria-label="Previous template" disabled={!at} onClick={() => to(at - 1)}>
            <ChevronUp size={21} />
          </button>
          <button aria-label="Next template" disabled={at >= list.length - 1} onClick={() => to(at + 1)}>
            <ChevronDown size={21} />
          </button>
        </div>
      </div>
      {side === 'talk' && <Talk key={t.id} t={t} close={() => setSide('')} />}
      {side === 'share' && <ShareTo t={t} close={() => setSide('')} />}
    </div>
  )
}

function Slide({
  t,
  on: here,
  near,
  sound,
  mute,
  open,
  gone,
}: {
  t: Template
  on: boolean
  near: boolean
  sound: boolean
  mute: () => void
  open: (s: 'talk' | 'share') => void
  gone: (out?: boolean) => void
}) {
  const v = useRef<HTMLVideoElement>(null),
    who = useAcc(s => s.me),
    net = useNet(s => s.on),
    soc = useSoc(s => s.of[t.id]),
    off = useSoc(s => s.off),
    [paused, setPaused] = useState(still()),
    [busy, setBusy] = useState(false),
    [kept, setKept] = useState(false),
    [all, setAll] = useState(false),
    [pop, setPop] = useState(0),
    tap = useRef(0)
  const ready = isReady(t.id),
    local = isOwn(t.id),
    mine = !ready && !local && who?.id === t.creator,
    can = !!who || kept || ready || local,
    quiet = !sound || ready
  useEffect(() => {
    void savedTemplates().then(l => setKept(l.some(s => s.t.id === t.id)))
  }, [t.id])
  useEffect(() => {
    const el = v.current
    if (!el) return
    el.muted = quiet
    if (!here || paused) {
      el.pause()
      if (!here) {
        el.currentTime = 0
      }
      return
    }
    // without a tap first, some browsers only play it silent
    void el.play().catch(e => {
      if ((e as Error).name !== 'NotAllowedError' || !v.current) return
      mute()
      v.current.muted = true
      void v.current.play().catch(() => setPaused(true))
    })
  }, [here, paused, quiet])
  useEffect(() => {
    if (!here) {
      setPaused(still())
      setAll(false)
    }
  }, [here])
  const run = (f: () => Promise<unknown>) => async () => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const heart = (yes: boolean) => (who ? void like(t.id, yes).catch(fail) : openPanel('signin'))
  const press = () => {
    const now = Date.now(),
      two = now - tap.current < 280
    tap.current = two ? 0 : now
    if (two && soc && !off) {
      setPaused(p => !p)
      setPop(now)
      if (!soc.liked) heart(true)
    } else setPaused(p => !p)
  }
  const edit = run(async () => {
    if (await useTemplate(t, true)) {
      leave()
      toast(
        ready || local || mine
          ? 'Change anything you like. Empty spots are waiting for your clips.'
          : `Change anything you like. If you share it, it says it’s a remix of “${t.name}”.`,
      )
    }
  })
  const tell = (why: string) => () =>
    void report('template', t.id, why)
      .then(() => {
        toast('Thanks. It’s hidden until it’s been looked at.')
        gone()
      })
      .catch(fail)
  const more = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      local
        ? [
            {
              label: 'Delete',
              run: () =>
                void forgetTemplate(t.id)
                  .then(() => {
                    toast('Template deleted.')
                    gone(true)
                  })
                  .catch(fail),
            },
          ]
        : mine
          ? [
              { label: 'Open in the editor', run: () => void edit() },
              {
                label: 'Take it down',
                run: () =>
                  void removeTemplate(t)
                    .then(() => {
                      toast('Your template is gone.')
                      gone(true)
                    })
                    .catch(fail),
              },
            ]
          : [
              { label: 'Report: not okay to show', off: !who, run: tell('Not okay to show') },
              { label: 'Report: someone else’s work', off: !who, run: tell('Someone else’s work') },
              { label: 'Report: spam or a scam', off: !who, run: tell('Spam or a scam') },
            ],
      Math.max(8, b.right - 190),
      b.top - (local ? 46 : mine ? 78 : 112),
      190,
    )
  }
  const Foot = here ? 'footer' : 'div',
    talks = social(t.id) && !t.hidden && !off && net
  return (
    <div className={cx('tv-box', t.w > t.h ? 'wide' : t.w / t.h > 0.7 && 'sq')}>
      <div className="tv-clip">
        {t.preview && (here || near) ? (
          <video ref={v} src={t.preview} poster={t.thumb ?? undefined} loop playsInline muted preload={here ? 'auto' : 'metadata'} />
        ) : t.thumb ? (
          <img src={t.thumb} alt="" />
        ) : (
          <LayoutTemplate size={40} />
        )}
      </div>
      <button className="tv-tap" tabIndex={-1} aria-label={paused ? 'Play' : 'Pause'} onClick={press}>
        {paused && t.preview && here && <Play size={58} fill="currentColor" strokeWidth={0} />}
      </button>
      {pop > 0 && <Heart key={pop} className="tv-pop" size={96} fill="currentColor" strokeWidth={0} />}
      <div className="tv-info">
        {mine && t.hidden && <p className={cx('tp-status', t.flag === 'down' && 'bad')}>{WHY[t.flag ?? 'reported']}</p>}
        <h2>{t.name}</h2>
        {ready ? (
          <p className="tp-by">{need(t)} · Made by EditApp</p>
        ) : local ? (
          <p className="tp-by">{need(t)} · Only on this device</p>
        ) : (
          <p className="tp-by">
            <button disabled={!net} onClick={() => openCreator(t.creator, t.id)}>
              {t.creator_name}
            </button>{' '}
            · {n(t.uses)} {t.uses === 1 ? 'use' : 'uses'} · {need(t)}
          </p>
        )}
        {t.remix_name && (
          <p className="tv-rx">
            <Shuffle size={13} />
            Remix of{' '}
            <button disabled={!t.remix_of || !net} onClick={() => doors.template?.(t.remix_of!)}>
              {t.remix_name}
            </button>{' '}
            by {t.remix_by}
          </p>
        )}
        {(t.about || !!t.tags?.length) && (
          <button className={cx('tv-about', all && 'all')} aria-expanded={all} onClick={() => setAll(!all)}>
            {t.about}{' '}
            {t.tags
              ?.filter(x => x !== 'plus')
              .map(x => (
                <i key={x}>#{x} </i>
              ))}
          </button>
        )}
        {t.tags?.includes('plus') && <UsesPlus />}
        <Foot className="tv-foot">
          {can && !mine && (
            <button className="c-b" disabled={busy} title="Open it in the editor and make it your own" onClick={edit}>
              <Shuffle size={15} />
              {ready || local ? 'Open in the editor' : 'Remix'}
            </button>
          )}
          {can ? (
            <button
              className="c-b pri"
              disabled={busy}
              onClick={run(async () => {
                if (await useTemplate(t)) leave()
              })}
            >
              <LayoutTemplate size={16} />
              {busy ? 'Opening…' : 'Use template'}
            </button>
          ) : (
            <button className="c-b pri" onClick={() => openPanel('signin')}>
              Sign in to use it
            </button>
          )}
        </Foot>
      </div>
      <div className="tv-rail">
        {talks && (
          <>
            <button
              className={cx('lk', soc?.liked && 'on')}
              aria-label={soc?.liked ? 'Take the like back' : 'Like'}
              aria-pressed={!!soc?.liked}
              disabled={!soc}
              onClick={() => heart(!soc!.liked)}
            >
              <Heart size={27} fill={soc?.liked ? 'currentColor' : 'none'} />
              <span>{n(soc?.likes ?? 0)}</span>
            </button>
            <button aria-label="Comments" disabled={!soc} onClick={() => open('talk')}>
              <MessageCircle size={27} />
              <span>{n(soc?.comments ?? 0)}</span>
            </button>
          </>
        )}
        {can && !ready && !local && !mine && (
          <button
            aria-label={kept ? 'Saved' : 'Save'}
            aria-pressed={kept}
            disabled={busy}
            onClick={run(async () => {
              if (kept) {
                await forgetTemplate(t.id)
                setKept(false)
              } else {
                await saveForLater(t)
                setKept(true)
                toast('Saved. It works without a connection now.')
              }
            })}
          >
            {kept ? <BookmarkCheck size={26} /> : <Bookmark size={26} />}
            <span>{kept ? 'Saved' : 'Save'}</span>
          </button>
        )}
        {!local && !t.hidden && (
          <button aria-label="Share" onClick={() => open('share')}>
            <Share2 size={25} />
            <span>Share</span>
          </button>
        )}
        {!ready && (net || local) && (
          <button aria-label="More" onClick={more}>
            <Ellipsis size={26} />
          </button>
        )}
      </div>
    </div>
  )
}

// ---- comments ------------------------------------------------------------------------------------
const letters = 300
function Talk({ t, close }: { t: Template; close: () => void }) {
  const who = useAcc(s => s.me),
    on = useNet(s => s.on),
    count = useSoc(s => s.of[t.id]?.comments ?? 0),
    [list, setList] = useState<Remark[] | null>(null),
    [end, setEnd] = useState(false),
    [err, setErr] = useState(''),
    [text, setText] = useState(''),
    [to, setTo] = useState<Remark | null>(null),
    [busy, setBusy] = useState(false),
    [shown, setShown] = useState<string[]>([]),
    field = useRef<HTMLTextAreaElement>(null),
    more = useRef(false)
  useEffect(() => {
    let live = true
    setErr('')
    talk(t.id)
      .then(l => {
        if (live) {
          setList(l)
          setEnd(l.length < 30)
        }
      })
      .catch(e => {
        if (live) {
          setErr((e as Error).message)
          setList(l => l ?? [])
        }
      })
    return () => {
      live = false
    }
  }, [t.id, who?.id, on])
  const next = async () => {
    if (end || more.current || !list?.length) return
    more.current = true
    try {
      const l = await talk(t.id, list.at(-1)!.at)
      setList(s => [...(s ?? []), ...l.filter(x => !s?.some(y => y.id === x.id))])
      setEnd(l.length < 30)
    } catch (e) {
      fail(e)
    } finally {
      more.current = false
    }
  }
  const change = (id: string, f: (r: Remark) => Remark | null) =>
    setList(
      l =>
        l?.flatMap(r => {
          if (r.id === id) {
            const x = f(r)
            return x ? [x] : []
          }
          return [
            {
              ...r,
              replies: r.replies?.flatMap(q => {
                if (q.id !== id) return [q]
                const x = f(q)
                return x ? [x] : []
              }),
            },
          ]
        }) ?? null,
    )
  const send = async () => {
    const b = text.trim()
    if (!b || busy) return
    setBusy(true)
    try {
      const r = await say(t.id, b, to?.id)
      setList(l =>
        r.reply_to ? (l?.map(x => (x.id === r.reply_to ? { ...x, replies: [...(x.replies ?? []), r] } : x)) ?? null) : [r, ...(l ?? [])],
      )
      if (r.reply_to) setShown(s => [...s, r.reply_to!])
      setText('')
      setTo(null)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const answer = (r: Remark) => {
    if (!who) return openPanel('signin')
    setTo(r)
    field.current?.focus()
  }
  const heart = async (r: Remark) => {
    if (!who) return openPanel('signin')
    const yes = !r.liked
    change(r.id, x => ({ ...x, liked: yes, likes: Math.max(0, x.likes + (yes ? 1 : -1)) }))
    try {
      const k = await likeRemark(r.id, yes)
      change(r.id, x => ({ ...x, likes: k }))
    } catch (e) {
      change(r.id, x => ({ ...x, liked: r.liked, likes: r.likes }))
      fail(e)
    }
  }
  const menu = (r: Remark) => (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect(),
      mine = who?.id === r.person
    popup(
      [
        (mine || who?.id === t.creator) && {
          label: 'Delete',
          run: () =>
            void drop(t.id, r)
              .then(() => change(r.id, () => null))
              .catch(fail),
        },
        !mine && {
          label: 'Report',
          off: !who,
          run: () =>
            void report('comment', r.id, '')
              .then(() => {
                change(r.id, () => null)
                toast('Thanks. It’s hidden until it’s been looked at.')
              })
              .catch(fail),
        },
      ],
      Math.max(8, b.right - 130),
      b.bottom + 2,
      130,
    )
  }
  const Line = ({ r, small }: { r: Remark; small?: boolean }) => (
    <div className={cx('tv-c', small && 'sm')}>
      <Face id={r.person} name={r.name} size={small ? 24 : 32} />
      <div>
        <b>
          {r.name}
          {r.maker && (
            <em>
              <BadgeCheck size={12} />
              Maker
            </em>
          )}
          <i>{ago(r.at)}</i>
        </b>
        <p>{r.body}</p>
        {r.hidden && <small>Reported. Only you can see it until it’s been looked at.</small>}
        <span>
          <button onClick={() => answer(r)}>Reply</button>
          <button aria-label="More" onClick={menu(r)}>
            <Ellipsis size={15} />
          </button>
        </span>
      </div>
      <button
        className={cx('h', r.liked && 'on')}
        aria-label={r.liked ? 'Take the like back' : 'Like this comment'}
        aria-pressed={r.liked}
        onClick={() => void heart(r)}
      >
        <Heart size={16} fill={r.liked ? 'currentColor' : 'none'} />
        {r.likes > 0 && n(r.likes)}
      </button>
    </div>
  )
  return (
    <>
      <div className="tv-veil" onPointerDown={close} />
      <aside className="tv-talk" aria-label="Comments">
        <header>
          <h3>{count ? `${n(count)} ${count === 1 ? 'comment' : 'comments'}` : 'Comments'}</h3>
          <button className="x" aria-label="Close comments" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div
          className="tv-cs"
          onScroll={e => {
            const b = e.currentTarget
            if (b.scrollHeight - b.scrollTop - b.clientHeight < 300) void next()
          }}
        >
          {!list ? (
            <div className="ai-prog">
              <div className="ai-spin" />
            </div>
          ) : !on ? (
            <p className="c-off">
              <CloudOff size={15} />
              Comments need a connection.
            </p>
          ) : err ? (
            <p className="ai-err">{err}</p>
          ) : !list.length ? (
            <p className="tv-no">
              <MessageCircle size={26} />
              No comments yet. Say what you think.
            </p>
          ) : (
            list.map(r => (
              <div key={r.id}>
                {Line({ r })}
                {!!r.replies?.length &&
                  (shown.includes(r.id) ? (
                    <div className="tv-rs">
                      {r.replies.map(q => (
                        <div key={q.id}>{Line({ r: q, small: true })}</div>
                      ))}
                    </div>
                  ) : (
                    <button className="tv-open" onClick={() => setShown(s => [...s, r.id])}>
                      See {r.replies.length === 1 ? 'the reply' : `${r.replies.length} replies`}
                    </button>
                  ))}
              </div>
            ))
          )}
        </div>
        {who ? (
          <form
            onSubmit={e => {
              e.preventDefault()
              void send()
            }}
          >
            {to && (
              <p>
                Replying to {to.name}
                <button type="button" aria-label="Don’t reply to this one" onClick={() => setTo(null)}>
                  <X size={14} />
                </button>
              </p>
            )}
            <Face id={who.id} name={who.name} size={30} />
            <textarea
              ref={field}
              rows={1}
              value={text}
              maxLength={letters}
              placeholder={to ? 'Write a reply' : 'Add a comment'}
              aria-label={to ? 'Write a reply' : 'Add a comment'}
              onChange={e => {
                setText(e.target.value)
                e.target.style.height = 'auto'
                e.target.style.height = Math.min(96, e.target.scrollHeight) + 'px'
              }}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) {
                  e.preventDefault()
                  void send()
                }
              }}
            />
            {text.length > letters - 40 && <small>{letters - text.length}</small>}
            <button className="go" aria-label="Send" disabled={busy || !text.trim()}>
              <ArrowUp size={18} />
            </button>
          </form>
        ) : (
          <button className="c-b pri tv-in" onClick={() => openPanel('signin')}>
            Sign in to comment
          </button>
        )}
      </aside>
    </>
  )
}

// ---- sharing -------------------------------------------------------------------------------------
function ShareTo({ t, close }: { t: Template; close: () => void }) {
  const who = useAcc(s => s.me),
    on = useNet(s => s.on),
    pals = usePals(s => s.pals).filter(p => p.status === 'friends'),
    [sent, setSent] = useState<string[]>([]),
    url = linkTo('template', t.id)
  useEffect(() => {
    if (who && on) void refreshPals()?.catch?.(() => {})
  }, [who?.id, on])
  const give = async (id: string) => {
    setSent(s => [...s, id])
    try {
      await sendDm(id, url)
    } catch (e) {
      setSent(s => s.filter(x => x !== id))
      fail(e)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast('Link copied.')
    } catch {
      toast('Copy this: ' + url)
    }
  }
  return (
    <>
      <div className="tv-veil on" onPointerDown={close} />
      <aside className="tv-share" role="dialog" aria-label="Share">
        <header>
          <h3>Share “{t.name}”</h3>
          <button className="x" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {pals.length > 0 && on ? (
          <div className="c-pals">
            {pals.map(p => (
              <button key={p.id} disabled={sent.includes(p.id)} onClick={() => void give(p.id)}>
                <Face id={p.id} name={p.name} size={46} on={isOn(p)} />
                <span>{sent.includes(p.id) ? 'Sent' : p.name.split(' ')[0]}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="c-note">
            {who ? 'Friends you add show up here, so you can send it in one tap.' : 'Sign in to send it to friends in EditApp.'}
          </p>
        )}
        <div className="tv-ways">
          <button className="c-b" onClick={() => void copy()}>
            <Link2 size={16} />
            Copy link
          </button>
          {!!navigator.share && (
            <button className="c-b" onClick={() => void shareLink(t.name, url)}>
              <Send size={16} />
              Other apps
            </button>
          )}
        </div>
      </aside>
    </>
  )
}
