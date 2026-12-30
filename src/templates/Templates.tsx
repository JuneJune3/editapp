import { create } from 'zustand'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  CloudOff,
  Film,
  Image as ImageIcon,
  Images,
  LayoutTemplate,
  Link2,
  Music2,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { openSounds } from '../sounds/open'
import { cx, Fan } from '../ui/bits'
import { edit, fail, get, set, toast, useS } from '../ui/store'
import { pickFiles } from '../ui/platform'
import { useAcc } from '../cloud/supa'
import { Face, openPanel, shareLink } from '../cloud/Cloud'
import { linkTo } from '../cloud/linkparse'
import { doors } from '../cloud/links'
import { useNet } from '../cloud/net'
import { creatorPage, type CreatorPage } from '../community/api'
import { CreditsLine } from '../ai/ready'
import { moveMarks } from '../core/textmarks'
import { season } from '../core/season'
import { preview } from '../ui/playback'
import {
  applyCreator,
  emptySlots,
  feed,
  fillAll,
  fillSlot,
  isReady,
  myCreator,
  oneTemplate,
  readyMade,
  useFill,
  useTemplates,
  MOST,
  type Creator,
  type Sort,
  type Template,
} from './api'
import { isOwn, savedTemplates } from './saved'
import { Make } from './Make'
import { Watch } from './Watch'
import { go, leave, makeTemplate, n, need, openCreator, openTemplate, openTemplates, secs, Shell, ui } from './shell'
import { allWords } from './doc'
import './templates.css'

export { makeTemplate, openTemplates }
doors.template = id =>
  void oneTemplate(id)
    .then(t => (t ? (openTemplate(t), ui.setState({ page: true })) : toast('That template isn’t there any more.', true)))
    .catch(fail)
doors.creator = openCreator

/** Only a few previews move at once, so a long page stays light on a phone. */
const moving: HTMLVideoElement[] = []
const calm = () =>
  matchMedia('(prefers-reduced-motion:reduce)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
function move(v: HTMLVideoElement, on: boolean) {
  const i = moving.indexOf(v)
  if (i >= 0) moving.splice(i, 1)
  if (!on) return v.pause()
  moving.push(v)
  while (moving.length > (innerWidth < 700 ? 4 : 10)) moving.shift()!.pause()
  void v.play().catch(() => {})
}
function Clip({ t }: { t: Template }) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = v.current
    if (!el || calm()) return
    const io = new IntersectionObserver(([e]) => move(el, e.isIntersecting), { threshold: 0.6 })
    io.observe(el)
    return () => {
      io.disconnect()
      move(el, false)
    }
  }, [])
  return (
    <div className={cx('tg-clip', t.w > t.h && 'tg-wide')}>
      {t.preview ? (
        <video ref={v} src={t.preview} poster={t.thumb ?? undefined} muted loop playsInline preload="none" />
      ) : t.thumb ? (
        <img src={t.thumb} alt="" loading="lazy" />
      ) : (
        <LayoutTemplate size={28} />
      )}
    </div>
  )
}
/** Picking several to use together, in the order they're tapped. */
const usePick = create<{ on: boolean; l: Template[] }>(() => ({ on: false, l: [] }))
const tick = (t: Template) =>
  usePick.setState(s =>
    s.l.some(x => x.id === t.id)
      ? { l: s.l.filter(x => x.id !== t.id) }
      : s.l.length >= MOST
        ? (toast(`Up to ${MOST} at a time.`), s)
        : { l: [...s.l, t] },
  )
const Card = ({ t, tag, all }: { t: Template; tag?: string; all?: Template[] }) => {
  const many = usePick(s => s.on),
    n_ = usePick(s => s.l.findIndex(x => x.id === t.id))
  return (
    <button
      className={cx('tg-card', many && 'tg-pk', n_ >= 0 && many && 'on')}
      aria-pressed={many ? n_ >= 0 : undefined}
      onClick={() => (many ? tick(t) : openTemplate(t, all))}
      aria-label={`${t.name}, ${need(t)}`}
    >
      <Clip t={t} />
      {many && <em className="tg-num">{n_ >= 0 ? n_ + 1 : ''}</em>}
      {tag && <i className="tg-tag">{tag}</i>}
      <b>{t.name}</b>
      <small>
        {isReady(t.id) || isOwn(t.id) ? (
          need(t)
        ) : (
          <>
            {t.creator_name} · <Users size={11} />
            {n(t.uses)}
          </>
        )}
      </small>
      {t.remix_name && (
        <small>
          <Shuffle size={10} />
          Remix of {t.remix_name}
        </small>
      )}
    </button>
  )
}
const Grid = ({
  list,
  tag,
  all,
}: {
  list: Template[] | null
  tag?: (t: Template) => string | undefined
  /** what scrolling goes through once one is open */ all?: Template[]
}) => (
  <div className="tg-grid">
    {list
      ? list.map(t => <Card key={t.id} t={t} tag={tag?.(t)} all={all ?? list} />)
      : Array.from({ length: 6 }, (_, i) => <div key={i} className="tg-card tg-ghost" />)}
  </div>
)

type Ready = Awaited<ReturnType<typeof readyMade>>
/** What comes with the app, with anything for this time of year first. */
function useReady(): Ready | null {
  const [l, setL] = useState<Ready | null>(null)
  useEffect(() => {
    let live = true
    const now = season()
    void readyMade()
      .then(r => {
        if (live) setL([...r].sort((a, b) => Number(!!b.season && b.season === now) - Number(!!a.season && a.season === now)))
      })
      .catch(fail)
    return () => {
      live = false
    }
  }, [])
  return l
}
const inSeason = (t: { season?: string }) => (t.season && t.season === season() ? 'In season' : undefined)

const state = (t: Template) => (t.hidden ? (t.flag === 'down' ? 'Taken down' : 'Waiting for a look') : undefined)

/** The templates page: ready-made ones that work right away, then the ones people share. */
function Browse() {
  const many = usePick(),
    [busy, setBusy] = useState(false)
  useEffect(() => () => usePick.setState({ on: false, l: [] }), [])
  const useAll = async () => {
    setBusy(true)
    try {
      if (await useTemplates(many.l)) leave()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const who = useAcc(s => s.me),
    on = useNet(s => s.on),
    ready = useReady(),
    top = ui(s => s.view) !== 'feed',
    rev = ui(s => s.rev),
    find = useRef<HTMLInputElement>(null)
  const [cat, setCat] = useState('All'),
    [q, setQ] = useState(''),
    [sort, setSort] = useState<Sort>('trending'),
    [shared, setShared] = useState<Template[] | null>(null),
    [kept, setKept] = useState<Template[]>([]),
    [err, setErr] = useState(''),
    [cr, setCr] = useState<Creator | null>(null)
  const w = q.trim().toLowerCase(),
    special = cat === 'Saved' || cat === 'Yours',
    yours = cat === 'Yours' && !w,
    own = kept.filter(t => isOwn(t.id))
  useEffect(() => {
    if (who && on)
      void myCreator()
        .then(setCr)
        .catch(() => {})
    else setCr(null)
  }, [who?.id, on])
  useEffect(() => {
    if (!top) void savedTemplates().then(l => setKept(l.map(s => s.t)))
  }, [top, rev])
  useEffect(() => {
    if (yours && !who && !own.length) setCat('All')
  }, [yours, who?.id, own.length])
  useEffect(() => {
    if (!on || cat === 'Saved' || (yours && !who)) return
    let live = true
    setErr('')
    const h = setTimeout(
      () => {
        feed(yours ? 'new' : sort, q, yours)
          .then(r => {
            if (live) setShared(r)
          })
          .catch(e => {
            if (live) {
              setErr(e.message)
              setShared([])
            }
          })
      },
      q ? 250 : 0,
    )
    return () => {
      live = false
      clearTimeout(h)
    }
  }, [sort, q, yours, cat === 'Saved', on, rev, who?.id])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ui.getState().view === 'feed') {
        e.stopPropagation()
        if (usePick.getState().on) usePick.setState({ on: false, l: [] })
        else if (q) setQ('')
        else leave()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [q])
  const has = (t: Template & { cat?: string }) =>
    !w || `${t.name} ${t.creator_name} ${t.about} ${t.cat ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(w)
  const mine = useMemo(() => ready?.filter(t => (cat === 'All' || t.cat === cat || !!w) && has(t)) ?? null, [ready, cat, w]),
    creator = cr?.status === 'approved',
    cats = [
      'All',
      ...(kept.length > own.length ? ['Saved'] : []),
      ...(who || own.length ? ['Yours'] : []),
      ...new Set(ready?.map(t => t.cat) ?? []),
    ]
  const others =
      shared?.filter(t => cat === 'All' || yours || !!w || (t.tags ?? []).some(x => cat.toLowerCase().split(/\W+/).includes(x))) ?? null,
    saved = kept.filter(t => !isOwn(t.id) && has(t))
  return (
    <div
      className="tg"
      role="dialog"
      aria-modal="true"
      aria-label="Templates"
      aria-hidden={top || undefined}
      onKeyDown={e => e.stopPropagation()}
    >
      <header className="tg-top">
        <button className="tg-back" aria-label="Close templates" onClick={leave}>
          <ChevronLeft size={21} />
        </button>
        <h1>Templates</h1>
        <label className="tg-find">
          <Search size={16} />
          <input ref={find} type="search" placeholder="Search templates" value={q} onChange={e => setQ(e.target.value)} />
        </label>
        <button className="tg-make" onClick={() => go('publish', null)}>
          <Plus size={17} />
          <span>Make a template</span>
        </button>
      </header>
      <div className="tg-body">
        <nav className="tg-cats" aria-label="Kinds">
          <button className="tg-sev" aria-pressed={many.on} onClick={() => usePick.setState({ on: !many.on, l: [] })}>
            <Check size={14} />
            Pick several
          </button>
          {cats.map(c => (
            <button
              key={c}
              aria-pressed={cat === c && !w}
              onClick={() => {
                setCat(c)
                setQ('')
              }}
            >
              {c}
            </button>
          ))}
        </nav>
        {cat === 'Saved' && !w ? (
          <Grid list={saved} />
        ) : (
          <>
            {!yours &&
              (mine?.length !== 0 ? (
                <>
                  <h2>{w ? 'Ready-made' : cat === 'All' ? 'Pick one, add your clips, done' : cat}</h2>
                  <Grid list={mine} all={[...(mine ?? []), ...(others ?? [])]} tag={t => inSeason(t as Ready[number])} />
                </>
              ) : w && !others?.length ? (
                <div className="tg-none">
                  <LayoutTemplate size={30} />
                  <p>Nothing matches “{q}”.</p>
                  <button
                    className="c-b"
                    onClick={() => {
                      setQ('')
                      find.current?.focus()
                    }}
                  >
                    Clear the search
                  </button>
                </div>
              ) : null)}
            {yours && own.length > 0 && (
              <>
                <h2>Only on this device</h2>
                <Grid list={own} />
              </>
            )}
            {!on ? (
              <p className="c-off">
                <CloudOff size={15} />
                You’re offline. These still work{kept.length ? ', and so do the ones you saved' : ''}.
              </p>
            ) : others?.length || (yours && who) || (cat === 'All' && !w) ? (
              <section className="tg-by">
                <div className="tg-h">
                  <h2>{yours ? 'Shared by you' : 'Made by people like you'}</h2>
                  {!yours && !!shared?.length && (
                    <div className="tp-tabs" role="tablist">
                      {(
                        [
                          ['trending', 'Trending'],
                          ['new', 'New'],
                        ] as const
                      ).map(([k, t]) => (
                        <button
                          key={k}
                          role="tab"
                          aria-selected={sort === k}
                          className={cx(sort === k && 'on')}
                          onClick={() => {
                            if (k !== sort) {
                              setShared(null)
                              setSort(k)
                            }
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {err ? (
                  <p className="ai-err">{err}</p>
                ) : others && !others.length ? (
                  <button className="tg-first" onClick={() => go('publish', null)}>
                    <span>
                      <b>{yours ? 'You haven’t shared any yet' : 'Yours could be the first one here'}</b>Turn any edit into a template. It’s
                      up right away, and anyone can use it.
                    </span>
                    <Plus size={20} />
                  </button>
                ) : (
                  <Grid list={others} all={yours ? undefined : [...(mine ?? []), ...(others ?? [])]} tag={yours ? state : undefined} />
                )}
              </section>
            ) : null}
            {yours && who && on && (
              <p className="tg-end">
                {creator ? (
                  'You’re a creator: you get 2 AI credits for every person who uses one of yours.'
                ) : (
                  <>
                    Want AI credits when people use yours?{' '}
                    <button className="c-link" onClick={() => go('creator')}>
                      {cr?.status === 'pending' ? 'See your application' : 'Become a creator'}
                    </button>
                  </>
                )}
              </p>
            )}
          </>
        )}
        {special ? null : <p className="tg-end">Every template can be changed as much as you like once it’s open.</p>}
      </div>
      {many.on && (
        <footer className="tg-many">
          <span>
            {many.l.length ? (
              <>
                <b>{many.l.map(t => t.name).join(', then ')}</b>
                {secs(many.l.reduce((s, t) => s + t.dur, 0))} in all. They play in the order you tapped them.
              </>
            ) : (
              'Tap the templates you want, in the order they should play.'
            )}
          </span>
          {many.l.some(t => !isReady(t.id) && !isOwn(t.id) && !kept.some(k => k.id === t.id)) && !who ? (
            <button className="c-b pri" onClick={() => openPanel('signin')}>
              Sign in to use them
            </button>
          ) : (
            <button className="c-b pri" disabled={!many.l.length || busy} onClick={() => void useAll()}>
              <LayoutTemplate size={16} />
              {busy ? 'Opening…' : many.l.length > 1 ? `Use ${many.l.length} together` : 'Use template'}
            </button>
          )}
        </footer>
      )}
    </div>
  )
}

/** A few of them on the home screen. */
export function TemplateRow() {
  const ready = useReady()
  if (!ready) return <div className="tg-row tg-wait" />
  return (
    <section className="tg-home" aria-label="Templates">
      <div className="tg-h">
        <h2>Start with a template</h2>
        <button className="c-link" onClick={() => openTemplates()}>
          See all {ready.length}
        </button>
      </div>
      <div className="tg-row">
        {ready.slice(0, 10).map(t => (
          <button key={t.id} className="tg-card" onClick={() => openTemplate(t, ready)} aria-label={`${t.name}, ${need(t)}`}>
            <Clip t={t} />
            {inSeason(t) && <i className="tg-tag">In season</i>}
            <b>{t.name}</b>
          </button>
        ))}
      </div>
    </section>
  )
}

function Page() {
  const who = ui(s => s.who),
    by = ui(s => s.by),
    [p, setP] = useState<CreatorPage | null | undefined>(undefined)
  useEffect(() => {
    setP(undefined)
    void creatorPage(who, by)
      .then(setP)
      .catch(e => {
        fail(e)
        setP(null)
      })
  }, [who, by])
  return (
    <Shell
      title={p?.name ?? 'Creator'}
      back="feed"
      wide
      foot={
        p ? (
          <button className="c-b pri" onClick={() => void shareLink(`${p.name} on EditApp`, linkTo('creator', p.username))}>
            <Link2 size={15} />
            Send this page
          </button>
        ) : undefined
      }
    >
      {p === undefined ? (
        <div className="ai-prog">
          <div className="ai-spin" />
        </div>
      ) : !p ? (
        <div className="tp-empty">
          <BadgeCheck size={30} />
          <p>There’s nothing here. The name may have changed, or their templates are gone.</p>
        </div>
      ) : (
        <>
          <div className="cr-head">
            <Face id={p.person} name={p.name} size={56} />
            <div>
              <h3>
                {p.name}
                {p.creator !== false && <BadgeCheck size={17} aria-label="Creator" />}
                {p.supporter && <Fan s={15} />}
              </h3>
              <span>
                @{p.username} · {n(p.uses)} {p.uses === 1 ? 'person has' : 'people have'} used their templates
              </span>
            </div>
          </div>
          {p.about && <p className="c-lead">{p.about}</p>}
          {p.links && <p className="c-note">{p.links}</p>}
          {p.templates.length ? (
            <Grid list={p.templates} />
          ) : (
            <div className="tp-empty">
              <LayoutTemplate size={30} />
              <p>No templates yet.</p>
            </div>
          )}
        </>
      )}
    </Shell>
  )
}

function CreatorForm() {
  const who = useAcc(s => s.me),
    [cr, setCr] = useState<Creator | null | undefined>(undefined)
  const [name, setName] = useState(''),
    [about, setAbout] = useState(''),
    [links, setLinks] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    if (who)
      void myCreator()
        .then(c => {
          setCr(c)
          if (c) {
            setName(c.name)
            setAbout(c.about)
            setLinks(c.links)
          } else setName(who.name)
        })
        .catch(e => fail(e))
  }, [who?.id])
  if (!who)
    return (
      <Shell
        title="Become a creator"
        back="feed"
        foot={
          <button className="c-b pri" onClick={() => openPanel('signin')}>
            Sign in
          </button>
        }
      >
        <p className="c-lead">Sign in first. Anyone can share templates; creators also earn AI credits from theirs.</p>
      </Shell>
    )
  const send = async () => {
    setBusy(true)
    try {
      await applyCreator(name, about, links)
      toast('Application sent. You can keep sharing templates while you wait.')
      setCr(await myCreator())
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  if (cr?.status === 'approved')
    return (
      <Shell
        title="You're a creator"
        back="feed"
        foot={
          <button className="c-b pri" onClick={() => go('publish')}>
            <Plus size={15} />
            Make a template
          </button>
        }
      >
        <p className="c-lead">Every person who uses one of your templates earns you 2 AI credits, and earned credits never run out.</p>
        <CreditsLine />
        <button className="c-b" onClick={() => openCreator(who.id)}>
          <BadgeCheck size={15} />
          See my page
        </button>
      </Shell>
    )
  return (
    <Shell
      title="Become a creator"
      back="feed"
      foot={
        <button className="c-b pri" disabled={busy || !name.trim() || about.trim().length < 10} onClick={send}>
          {cr?.status === 'pending' ? 'Update application' : 'Apply'}
        </button>
      }
    >
      <p className="c-lead">Anyone can share templates. Creators also earn from theirs.</p>
      <ul className="tp-perks">
        <li>
          <Users size={15} />2 AI credits each time someone new uses one of yours
        </li>
        <li>
          <Sparkles size={15} />
          Earned credits never run out
        </li>
        <li>
          <BadgeCheck size={15} />A badge on your page
        </li>
      </ul>
      {cr?.status === 'pending' && <p className="tp-status">Your application is waiting for review.</p>}
      {cr?.status === 'rejected' && <p className="tp-status bad">Your last application wasn't approved. You can apply again.</p>}
      <div className="ai-field">
        <label htmlFor="cr-name">Creator name</label>
        <input id="cr-name" className="c-in" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="ai-field">
        <label htmlFor="cr-about">What kind of edits do you make?</label>
        <textarea
          id="cr-about"
          className="c-in"
          rows={3}
          maxLength={600}
          value={about}
          onChange={e => setAbout(e.target.value)}
          placeholder="e.g. anime AMVs, velocity edits, football edits"
        />
      </div>
      <div className="ai-field">
        <label htmlFor="cr-links">
          Your TikTok, YouTube or Instagram <span style={{ fontWeight: 400 }}>(optional)</span>
        </label>
        <input
          id="cr-links"
          className="c-in"
          maxLength={300}
          value={links}
          onChange={e => setLinks(e.target.value)}
          placeholder="@yourname"
        />
      </div>
    </Shell>
  )
}

/** Over the picture while a template still has empty spots: one tap opens the list again. */
export function SpotsLeft({ className }: { className?: string }) {
  const n = useS(s => emptySlots(s.project).filter(id => s.project.assets[id].kind !== 'audio').length),
    open = useFill(s => s.open)
  if (!n || open) return null
  return (
    <button
      className={cx('tg-left', className)}
      onPointerDown={e => e.stopPropagation()}
      onClick={() => useFill.setState({ open: true, slots: emptySlots(get().project) })}
    >
      <Images size={15} />
      {n} empty {n === 1 ? 'spot' : 'spots'}. Add your clips
    </button>
  )
}
/** After opening a template: your clips into the spots, and your own words in place of the ones that came with it. */
export function FillSlots() {
  const { open, slots } = useFill(),
    assets = useS(s => s.project.assets),
    all = useS(s => s.project.comps),
    c = all[useS(s => s.project.order[0])],
    [busy, setBusy] = useState<string | null>(null)
  if (!open || !c) return null
  const left = slots.filter(id => assets[id]),
    looks = left.filter(id => assets[id].kind !== 'audio')
  const words = allWords(get().project)
  const close = () => {
    useFill.setState({ open: false })
    if (!looks.length) {
      set({ time: 0 })
      if (!get().playing) preview.toggle()
    }
  }
  const pick = async (id: string) => {
    const a = assets[id]
    const [f] = await pickFiles(a.kind === 'audio' ? 'audio/*,video/*' : 'video/*,image/*,.mov,.mkv,.heic', false)
    if (!f) return
    setBusy(id)
    try {
      await fillSlot(id, f)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  const many = async () => {
    const f = await pickFiles('video/*,image/*,audio/*,.mov,.mkv,.heic', true)
    if (!f.length) return
    setBusy('all')
    try {
      await fillAll(f, (n, all) => setBusy(`Adding ${n + 1} of ${all}…`))
      if (f.length < looks.length)
        toast(`${f.length} ${f.length === 1 ? 'file fills' : 'files fill'} ${looks.length} spots, so some show up more than once.`)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  const I = (k: string) => (k === 'audio' ? Music2 : k === 'image' ? ImageIcon : Film)
  return (
    <div
      className="c-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="c-sheet tp-sheet" role="dialog" aria-modal="true" aria-label="Add your clips" onKeyDown={e => e.stopPropagation()}>
        <header>
          <h2>Add your clips</h2>
          <button className="x" aria-label="Close" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="c-body">
          <p className="c-lead">
            {looks.length
              ? `Fill ${looks.length === 1 ? 'the last spot' : `the ${looks.length} spots`} with your own videos and photos. Each one takes the place, size and timing of the original.`
              : left.length
                ? 'Your clips are in. A song is up to you.'
                : 'All done. Everything else in the edit can still be changed.'}
          </p>
          {looks.length > 1 && (
            <button className="tg-all" disabled={!!busy} onClick={many}>
              <Images size={19} />
              <span>
                <b>{busy && busy !== 'all' && !assets[busy] ? busy : 'Pick them all at once'}</b>They go in the order you pick them
              </span>
            </button>
          )}
          <ul className={cx('tp-slots', slots.length > 4 && 'tg-two')}>
            {slots.map((id, i) => {
              const a = assets[id],
                done = !a,
                song = a?.kind === 'audio',
                Ic = I(a?.kind ?? 'video')
              return (
                <li key={id}>
                  <button className={cx(done && 'done')} disabled={done || !!busy} onClick={() => pick(id)}>
                    <span className="n">{done ? <Check size={14} /> : i + 1}</span>
                    <Ic size={16} />
                    <span className="nm">
                      {done ? 'Added' : a.name}
                      {song && ' (if you like)'}
                    </span>
                    {!done && a.kind === 'video' && <span className="dur">{secs(a.dur)}</span>}
                    <span className="go">{busy === id ? 'Adding…' : done ? '' : 'Pick'}</span>
                  </button>
                  {song && !done && (
                    <button className="tp-hunt" disabled={!!busy} onClick={() => openSounds('slot', { slot: id })}>
                      <Search size={15} />
                      Find
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {words.length > 0 && (
            <div className="tg-words">
              <h3>Change the words</h3>
              {words.map(l => (
                <textarea
                  key={l.id}
                  className="c-in"
                  rows={l.text!.text.split('\n').length}
                  aria-label={`Text at ${secs(l.in)}`}
                  value={l.text!.text}
                  onChange={e => {
                    const v = e.target.value
                    edit(
                      'Template words',
                      q => {
                        const x = Object.values(q.comps)
                          .flatMap(k => k.layers)
                          .find(k => k.id === l.id)
                        if (!x) return
                        if (x.text!.marks) x.text!.marks = moveMarks(x.text!.marks, x.text!.text, v)
                        x.text!.text = v
                        x.name = v.split('\n')[0].slice(0, 30) || 'Text'
                      },
                      'tw' + l.id,
                    )
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <footer>
          <button className={cx('c-b', !looks.length && 'pri')} onClick={close}>
            {looks.length ? 'Later' : 'Watch it'}
          </button>
        </footer>
      </div>
    </div>
  )
}

export function Templates() {
  const { open, page, view, t } = ui()
  useAcc(s => s.me)
  if (!open) return null
  return (
    <>
      {page && <Browse />}
      {view === 'one' && t ? (
        <Watch key={ui.getState().from + ui.getState().list.length + (ui.getState().list[0]?.id ?? '')} />
      ) : view === 'creator' ? (
        <CreatorForm />
      ) : view === 'publish' ? (
        <Make />
      ) : view === 'page' ? (
        <Page />
      ) : null}
    </>
  )
}
