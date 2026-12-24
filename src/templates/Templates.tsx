import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { BadgeCheck, Bookmark, BookmarkCheck, Check, ChevronLeft, CloudOff, Ellipsis, Film, Image as ImageIcon, LayoutTemplate, Link2, Music2, Search, Share2, Shuffle, Trash2, Upload, Users, X } from 'lucide-react'
import { cx, Fan, popup } from '../ui/bits'
import { fail, get, toast, useS } from '../ui/store'
import { pickFiles } from '../ui/platform'
import { useAcc } from '../cloud/supa'
import { Face, openPanel, shareLink } from '../cloud/Cloud'
import { report } from '../cloud/friends'
import { linkTo } from '../cloud/linkparse'
import { doors } from '../cloud/links'
import { useNet } from '../cloud/net'
import { creatorPage, type CreatorPage } from '../community/api'
import { CreditsLine } from '../ai/AI'
import { applyCreator, feed, fillSlot, myCreator, oneTemplate, publish, removeTemplate, saveForLater, useFill, useTemplate, type Creator, type Sort, type Template } from './api'
import { forgetTemplate, savedTemplates } from './saved'
import './templates.css'

type View = 'feed' | 'one' | 'creator' | 'publish' | 'page'
const ui = create<{ open: boolean; view: View; t: Template | null; who: string }>(() => ({ open: false, view: 'feed', t: null, who: '' }))
export const openTemplates = (view: View = 'feed') => ui.setState({ open: true, view, t: null })
export const openCreator = (who: string) => ui.setState({ open: true, view: 'page', who })
doors.template = id => void oneTemplate(id).then(t => t ? ui.setState({ open: true, view: 'one', t }) : toast('That template isn’t there any more.', true)).catch(fail)
doors.creator = openCreator
export const shareAsTemplate = () => openTemplates('publish')
const shut = () => ui.setState({ open: false })
const go = (view: View, t: Template | null = ui.getState().t) => ui.setState({ view, t })

function Shell({ title, back, children, foot, wide }: { title: string; back?: View; children: React.ReactNode; foot?: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [])
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) shut() }}>
    <div className={cx('c-sheet tp-sheet', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title} onKeyDown={e => e.stopPropagation()}>
      <header>{back && <button className="x" aria-label="Back" onClick={() => go(back)}><ChevronLeft size={18} /></button>}<h2>{title}</h2><button className="x" aria-label="Close" onClick={shut}><X size={18} /></button></header>
      <div className="c-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div></div>
}

const n = (x: number) => x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : String(x)
const secs = (d: number) => d < 60 ? `${Math.round(d)}s` : `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`

/** A preview that only plays while it's on screen, so a long feed stays light. */
function Clip({ t, big }: { t: Template; big?: boolean }) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = v.current; if (!el || big) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) void el.play().catch(() => {}); else el.pause() }, { threshold: 0.6 })
    io.observe(el); return () => io.disconnect()
  }, [big])
  return <div className="tp-clip" style={{ aspectRatio: `${t.w} / ${t.h}` }}>
    {t.preview ? <video ref={v} src={t.preview} poster={t.thumb ?? undefined} muted={!big} controls={big} autoPlay={big} loop playsInline preload={big ? 'auto' : 'metadata'} /> : t.thumb ? <img src={t.thumb} alt="" /> : <LayoutTemplate size={28} />}
  </div>
}

const Card = ({ t }: { t: Template }) => <button className="tp-card" onClick={() => go('one', t)}>
  <Clip t={t} />
  <span className="tp-meta"><b>{t.name}</b><small>{t.creator_name} · <Users size={11} />{n(t.uses)}</small><em>{t.remix_name ? <><Shuffle size={10} /> Remix of {t.remix_name}</> : <>{t.slots} {t.slots === 1 ? 'clip' : 'clips'} · {secs(t.dur)}</>}</em></span>
</button>

function Feed() {
  const who = useAcc(s => s.me), on = useNet(s => s.on)
  const [sort, setSort] = useState<Sort | 'mine' | 'saved'>(on ? 'trending' : 'saved'), [q, setQ] = useState(''), [list, setList] = useState<Template[] | null>(null), [err, setErr] = useState('')
  const [cr, setCr] = useState<Creator | null>(null)
  useEffect(() => { if (who && on) void myCreator().then(setCr).catch(() => {}) }, [who?.id, on])
  useEffect(() => {
    let live = true; setErr('')
    const h = setTimeout(() => {
      const w = q.trim().toLowerCase()
      const r = sort === 'saved' ? savedTemplates().then(l => l.map(s => s.t).filter(t => !w || `${t.name} ${t.creator_name}`.toLowerCase().includes(w))) : feed(sort === 'mine' ? 'new' : sort, q, sort === 'mine')
      r.then(r => { if (live) setList(r) }).catch(e => { if (live) { setErr(e.message); setList([]) } })
    }, q ? 250 : 0)
    return () => { live = false; clearTimeout(h) }
  }, [sort, q])
  const creator = cr?.status === 'approved'
  return <Shell title="Templates" wide foot={!on ? undefined : <>
    {creator ? <button className="c-b pri" onClick={() => go('publish')}><Share2 size={15} />Share this edit</button> : <button className="c-b pri" onClick={() => go('creator')}><BadgeCheck size={15} />{cr?.status === 'pending' ? 'Application sent' : 'Become a creator'}</button>}</>}>
    <div className="tp-top">
      <div className="tp-tabs" role="tablist">{([['trending', 'Trending'], ['new', 'New'], ['saved', 'Saved'], ...(creator ? [['mine', 'Mine']] : [])] as [Sort | 'mine' | 'saved', string][]).map(([k, t]) => <button key={k} role="tab" disabled={!on && k !== 'saved'} aria-selected={sort === k} className={cx(sort === k && 'on')} onClick={() => { if (k !== sort) { setList(null); setSort(k) } }}>{t}</button>)}</div>
      <label className="tp-q"><Search size={14} /><input placeholder="Search templates" value={q} onChange={e => setQ(e.target.value)} /></label>
    </div>
    {!on && <p className="c-off"><CloudOff size={15} />You're offline, so only the ones you saved are here.</p>}
    {err && <p className="ai-err">{err}</p>}
    {list === null ? <div className="tp-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="tp-card ghost" />)}</div>
      : !list.length ? <div className="tp-empty"><LayoutTemplate size={30} /><p>{q ? 'No templates match.' : sort === 'mine' ? 'You haven’t shared any templates yet.' : sort === 'saved' ? 'Nothing saved yet. Open a template and press Save to use it without a connection.' : 'No templates yet. Creators are just getting started.'}</p></div>
      : <div className="tp-grid">{list.map(t => <Card key={t.id} t={t} />)}</div>}
  </Shell>
}

function One() {
  const t = ui(s => s.t)!, who = useAcc(s => s.me), on = useNet(s => s.on), [busy, setBusy] = useState(false), [kept, setKept] = useState(false)
  useEffect(() => { void savedTemplates().then(l => setKept(l.some(s => s.t.id === t.id))) }, [t.id])
  const run = (f: () => Promise<unknown>) => async () => { setBusy(true); try { await f() } catch (e) { fail(e) } finally { setBusy(false) } }
  const mine = who?.id === t.creator, can = who || kept
  const more = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); popup([{ label: 'Send a link', run: () => void shareLink(t.name, linkTo('template', t.id)) }, mine ? { label: 'Remove template', run: () => void removeTemplate(t).then(() => { toast('Template removed.'); go('feed', null) }).catch(fail) } : { label: 'Report', off: !who, run: () => void report('template', t.id, 'Reported from the feed').then(() => toast('Thanks. It’ll be looked at.')).catch(fail) }], b.left, b.top - 80, 170) }
  return <Shell title={t.name} back="feed" foot={<>
    {on && <button className="c-b sq" aria-label="More" onClick={more}><Ellipsis size={17} /></button>}
    {can && <button className="c-b" disabled={busy} aria-pressed={kept} onClick={run(async () => { if (kept) { await forgetTemplate(t.id); setKept(false) } else { await saveForLater(t); setKept(true); toast('Saved. It works without a connection now.') } })}>{kept ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{kept ? 'Saved' : 'Save'}</button>}
    {can && <button className="c-b" disabled={busy} title="Open it in the editor and make it your own" onClick={run(async () => { await useTemplate(t, true); shut(); toast(`Change anything you like. If you share it, it says it’s a remix of “${t.name}”.`) })}><Shuffle size={15} />Remix</button>}
    {can ? <button className="c-b pri" disabled={busy} onClick={run(async () => { await useTemplate(t); shut() })}><LayoutTemplate size={15} />{busy ? 'Opening…' : 'Use template'}</button> : <button className="c-b pri" onClick={() => openPanel('signin')}>Sign in to use it</button>}</>}>
    <Clip t={t} big />
    <p className="tp-by">by <button className="c-link" disabled={!on} onClick={() => openCreator(t.creator)}>{t.creator_name}</button> · {n(t.uses)} {t.uses === 1 ? 'use' : 'uses'} · {t.slots} {t.slots === 1 ? 'clip' : 'clips'} to add</p>
    {t.remix_name && <p className="tp-remix"><Shuffle size={14} />Remix of <button className="c-link" disabled={!t.remix_of || !on} onClick={() => doors.template?.(t.remix_of!)}>{t.remix_name}</button> by {t.remix_by}</p>}
    {t.about && <p className="c-lead">{t.about}</p>}
    {!!t.tags?.length && <div className="ai-chips">{t.tags.map(x => <span key={x} className="tp-tag">#{x}</span>)}</div>}
    <p className="c-note">You'll get the edit with empty spots. Fill them with your own clips and photos, then change anything you like. It's free, and the creator gets a thank-you in AI credits.</p>
  </Shell>
}

function Page() {
  const who = ui(s => s.who), [p, setP] = useState<CreatorPage | null | undefined>(undefined)
  useEffect(() => { setP(undefined); void creatorPage(who).then(setP).catch(e => { fail(e); setP(null) }) }, [who])
  return <Shell title={p?.name ?? 'Creator'} back="feed" wide foot={p ? <button className="c-b pri" onClick={() => void shareLink(`${p.name} on EditApp`, linkTo('creator', p.username))}><Link2 size={15} />Send this page</button> : undefined}>
    {p === undefined ? <div className="ai-prog"><div className="ai-spin" /></div> : !p ? <div className="tp-empty"><BadgeCheck size={30} /><p>There’s no creator page here.</p></div> : <>
      <div className="cr-head"><Face id={p.person} name={p.name} size={56} /><div><h3>{p.name}<BadgeCheck size={17} />{p.supporter && <Fan s={15} />}</h3><span>@{p.username} · {n(p.uses)} {p.uses === 1 ? 'person has' : 'people have'} used their templates</span></div></div>
      {p.about && <p className="c-lead">{p.about}</p>}{p.links && <p className="c-note">{p.links}</p>}
      {p.templates.length ? <div className="tp-grid">{p.templates.map(t => <Card key={t.id} t={t} />)}</div> : <div className="tp-empty"><LayoutTemplate size={30} /><p>No templates yet.</p></div>}</>}
  </Shell>
}

function CreatorForm() {
  const who = useAcc(s => s.me), [cr, setCr] = useState<Creator | null | undefined>(undefined)
  const [name, setName] = useState(''), [about, setAbout] = useState(''), [links, setLinks] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (who) void myCreator().then(c => { setCr(c); if (c) { setName(c.name); setAbout(c.about); setLinks(c.links) } else setName(who.name) }).catch(e => fail(e)) }, [who?.id])
  if (!who) return <Shell title="Become a creator" back="feed" foot={<button className="c-b pri" onClick={() => openPanel('signin')}>Sign in</button>}><p className="c-lead">Sign in first, then apply to share your edits as templates.</p></Shell>
  const send = async () => { setBusy(true); try { await applyCreator(name, about, links); toast('Application sent. You’ll be able to share once it’s approved.'); setCr(await myCreator()) } catch (e) { fail(e) } finally { setBusy(false) } }
  if (cr?.status === 'approved') return <Shell title="You're a creator" back="feed" foot={<button className="c-b pri" onClick={() => go('publish')}><Share2 size={15} />Share this edit</button>}><p className="c-lead">You can share any edit as a template. Every person who uses one of yours earns you 2 AI credits, and earned credits never run out.</p><CreditsLine /><button className="c-b" onClick={() => openCreator(who.id)}><BadgeCheck size={15} />See my creator page</button></Shell>
  return <Shell title="Become a creator" back="feed" foot={<button className="c-b pri" disabled={busy || !name.trim() || about.trim().length < 10} onClick={send}>{cr?.status === 'pending' ? 'Update application' : 'Apply'}</button>}>
    <ul className="tp-perks"><li><Share2 size={15} />Share your edits as templates anyone can use</li><li><Users size={15} />Get 2 AI credits each time someone new uses one</li><li><BadgeCheck size={15} />Earned credits never run out</li></ul>
    {cr?.status === 'pending' && <p className="tp-status">Your application is waiting for review.</p>}
    {cr?.status === 'rejected' && <p className="tp-status bad">Your last application wasn't approved. You can apply again.</p>}
    <div className="ai-field"><label htmlFor="cr-name">Creator name</label><input id="cr-name" className="c-in" maxLength={40} value={name} onChange={e => setName(e.target.value)} /></div>
    <div className="ai-field"><label htmlFor="cr-about">What kind of edits do you make?</label><textarea id="cr-about" className="c-in" rows={3} maxLength={600} value={about} onChange={e => setAbout(e.target.value)} placeholder="e.g. anime AMVs, velocity edits, football edits" /></div>
    <div className="ai-field"><label htmlFor="cr-links">Your TikTok, YouTube or Instagram <span style={{ fontWeight: 400 }}>(optional)</span></label><input id="cr-links" className="c-in" maxLength={300} value={links} onChange={e => setLinks(e.target.value)} placeholder="@yourname" /></div>
  </Shell>
}

function Publish() {
  const who = useAcc(s => s.me), c = useS(s => s.project.comps[s.comp]), view = useS(s => s.view)
  const [cr, setCr] = useState<Creator | null | undefined>(undefined)
  const [name, setName] = useState(c?.name ?? ''), [about, setAbout] = useState(''), [tags, setTags] = useState(''), [busy, setBusy] = useState<string | null>(null)
  useEffect(() => { if (who) void myCreator().then(setCr).catch(() => setCr(null)); else setCr(null) }, [who?.id])
  if (cr === undefined) return <Shell title="Share as template" back="feed"><div className="ai-prog"><div className="ai-spin" /></div></Shell>
  if (cr?.status !== 'approved') return <CreatorForm />
  const media = view === 'edit' ? Object.values(get().project.assets).filter(a => c.layers.some(l => l.asset === a.id)).length : 0
  const go2 = async () => {
    setBusy('Getting ready…')
    try { await publish(name, about, tags.split(/[\s,#]+/).filter(Boolean).map(x => x.toLowerCase()), setBusy); toast('Template shared. It’s in the feed now.'); go('feed', null) }
    catch (e) { fail(e) } finally { setBusy(null) }
  }
  if (busy) return <Shell title="Sharing" back="feed"><div className="ai-prog"><div className="ai-spin" /><p>{busy}</p></div></Shell>
  return <Shell title="Share as template" back="feed" foot={<button className="c-b pri" disabled={!media || !name.trim()} onClick={go2}><Upload size={15} />Share</button>}>
    {view !== 'edit' || !media ? <p className="c-lead">Open the edit you want to share. It needs at least one clip or photo: those become the spots people fill with their own.</p> : <>
      <p className="c-lead">Shares <b>{c.name}</b>: the text, effects, timing and transitions. Your {media} {media === 1 ? 'clip becomes a spot' : 'clips become spots'} people fill with their own. Your own media is only shown in the short preview.</p>
      <div className="ai-field"><label htmlFor="tp-name">Name</label><input id="tp-name" className="c-in" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></div>
      <div className="ai-field"><label htmlFor="tp-about">Description <span style={{ fontWeight: 400 }}>(optional)</span></label><textarea id="tp-about" className="c-in" rows={2} maxLength={300} value={about} onChange={e => setAbout(e.target.value)} /></div>
      <div className="ai-field"><label htmlFor="tp-tags">Tags <span style={{ fontWeight: 400 }}>(up to 6)</span></label><input id="tp-tags" className="c-in" value={tags} onChange={e => setTags(e.target.value)} placeholder="velocity anime slowmo" /></div>
      {get().project.from && <p className="tp-remix"><Shuffle size={14} />It will say it’s a remix of “{get().project.from!.name}” by {get().project.from!.by}.</p>}
      <p className="c-note">Only share edits that use your own work. Songs become a spot too, so people add their own.</p>
    </>}
  </Shell>
}

/** After opening a template: fill each spot with your own file. */
export function FillSlots() {
  const { open, slots } = useFill(), assets = useS(s => s.project.assets), [busy, setBusy] = useState<string | null>(null)
  if (!open) return null
  const left = slots.filter(id => assets[id])
  const close = () => useFill.setState({ open: false })
  const pick = async (id: string) => {
    const a = assets[id]; const [f] = await pickFiles(a.kind === 'audio' ? 'audio/*,video/*' : 'video/*,image/*,.mov,.mkv,.heic', false); if (!f) return
    setBusy(id); try { await fillSlot(id, f) } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const I = (k: string) => k === 'audio' ? Music2 : k === 'image' ? ImageIcon : Film
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
    <div className="c-sheet tp-sheet" role="dialog" aria-modal="true" aria-label="Add your clips">
      <header><h2>Add your clips</h2><button className="x" aria-label="Close" onClick={close}><X size={18} /></button></header>
      <div className="c-body">
        <p className="c-lead">{left.length ? `Fill ${left.length === 1 ? 'the last spot' : `the ${left.length} spots`} with your own media. Each one takes the place, size and timing of the original.` : 'All done. Everything else in the edit can still be changed.'}</p>
        <ul className="tp-slots">{slots.map((id, i) => { const a = assets[id], done = !a, Ic = I(a?.kind ?? 'video'); return <li key={id}><button className={cx(done && 'done')} disabled={done || !!busy} onClick={() => pick(id)}>
          <span className="n">{done ? <Check size={14} /> : i + 1}</span><Ic size={16} /><span className="nm">{done ? 'Added' : a.name}</span>{!done && a.kind !== 'image' && <span className="dur">{secs(a.dur)}</span>}<span className="go">{busy === id ? 'Adding…' : done ? '' : 'Pick'}</span></button></li> })}</ul>
      </div>
      <footer><button className={cx('c-b', !left.length && 'pri')} onClick={close}>{left.length ? 'Later' : 'Done'}</button></footer>
    </div></div>
}

export function Templates() {
  const open = ui(s => s.open), view = ui(s => s.view), t = ui(s => s.t)
  useAcc(s => s.me)
  if (!open) return null
  if (view === 'one' && t) return <One />
  if (view === 'creator') return <CreatorForm />
  if (view === 'publish') return <Publish />
  if (view === 'page') return <Page />
  return <Feed />
}
