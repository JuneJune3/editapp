import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { BadgeCheck, Bookmark, BookmarkCheck, Check, ChevronLeft, CloudOff, Ellipsis, Film, Image as ImageIcon, Images, LayoutTemplate, Link2, Music2, Search, Share2, Shuffle, Trash2, Upload, Users, X } from 'lucide-react'
import { cx, Fan, popup } from '../ui/bits'
import { editLayers, fail, get, set, toast, useS } from '../ui/store'
import { pickFiles } from '../ui/platform'
import { useAcc } from '../cloud/supa'
import { Face, openPanel, shareLink } from '../cloud/Cloud'
import { report } from '../cloud/friends'
import { linkTo } from '../cloud/linkparse'
import { doors } from '../cloud/links'
import { useNet } from '../cloud/net'
import { creatorPage, type CreatorPage } from '../community/api'
import { CreditsLine } from '../ai/AI'
import { moveMarks } from '../core/textmarks'
import { season } from '../core/season'
import { preview } from '../ui/playback'
import { applyCreator, emptySlots, feed, fillAll, fillSlot, isReady, myCreator, oneTemplate, publish, readyMade, removeTemplate, saveForLater, useFill, useTemplate, type Creator, type Sort, type Template } from './api'
import { forgetTemplate, savedTemplates } from './saved'
import './templates.css'

type View = 'feed' | 'one' | 'creator' | 'publish' | 'page'
/** `page`: the templates page is open underneath, so closing something on top goes back to it, still scrolled where it was. */
const ui = create<{ open: boolean; page: boolean; view: View; t: Template | null; who: string }>(() => ({ open: false, page: false, view: 'feed', t: null, who: '' }))
export const openTemplates = (view: View = 'feed') => ui.setState({ open: true, page: view === 'feed', view, t: null })
export const openTemplate = (t: Template) => ui.setState({ open: true, view: 'one', t })
export const openCreator = (who: string) => ui.setState({ open: true, view: 'page', who })
doors.template = id => void oneTemplate(id).then(t => t ? openTemplate(t) : toast('That template isn’t there any more.', true)).catch(fail)
doors.creator = openCreator
export const shareAsTemplate = () => openTemplates('publish')
const leave = () => ui.setState({ open: false, page: false, view: 'feed' })
const shut = () => ui.getState().page && ui.getState().view !== 'feed' ? ui.setState({ view: 'feed' }) : leave()
const go = (view: View, t: Template | null = ui.getState().t) => ui.setState(view === 'feed' ? { view, t, page: true } : { view, t })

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

/** Only a few previews move at once, so a long page stays light on a phone. */
const moving: HTMLVideoElement[] = []
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
function move(v: HTMLVideoElement, on: boolean) {
  const i = moving.indexOf(v); if (i >= 0) moving.splice(i, 1)
  if (!on) return v.pause()
  moving.push(v); while (moving.length > (innerWidth < 700 ? 4 : 10)) moving.shift()!.pause()
  void v.play().catch(() => {})
}
function Clip({ t, big }: { t: Template; big?: boolean }) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = v.current; if (!el || big || calm()) return
    const io = new IntersectionObserver(([e]) => move(el, e.isIntersecting), { threshold: 0.6 })
    io.observe(el); return () => { io.disconnect(); move(el, false) }
  }, [big])
  return <div className={cx('tg-clip', big && 'tg-big', t.w > t.h && 'tg-wide')} style={big ? { aspectRatio: `${t.w} / ${t.h}` } : undefined}>
    {t.preview ? <video ref={v} src={t.preview} poster={t.thumb ?? undefined} muted={!big || isReady(t.id)} controls={big && !isReady(t.id)} autoPlay={big} loop playsInline preload={big ? 'auto' : 'none'} /> : t.thumb ? <img src={t.thumb} alt="" loading="lazy" /> : <LayoutTemplate size={28} />}
  </div>
}
const need = (t: Template) => `${t.slots} ${t.photos ? 'photo' : 'clip'}${t.slots === 1 ? '' : 's'} · ${secs(t.dur)}`
const Card = ({ t, tag }: { t: Template; tag?: string }) => <button className="tg-card" onClick={() => go('one', t)} aria-label={`${t.name}, ${need(t)}`}>
  <Clip t={t} />{tag && <i className="tg-tag">{tag}</i>}
  <b>{t.name}</b><small>{isReady(t.id) ? need(t) : <>{t.creator_name} · <Users size={11} />{n(t.uses)}</>}</small>{t.remix_name && <small><Shuffle size={10} />Remix of {t.remix_name}</small>}
</button>
const Grid = ({ list, tag }: { list: Template[] | null; tag?: (t: Template) => string | undefined }) => <div className="tg-grid">{list ? list.map(t => <Card key={t.id} t={t} tag={tag?.(t)} />) : Array.from({ length: 6 }, (_, i) => <div key={i} className="tg-card tg-ghost" />)}</div>

type Ready = Awaited<ReturnType<typeof readyMade>>
/** What comes with the app, with anything for this time of year first. */
function useReady(): Ready | null {
  const [l, setL] = useState<Ready | null>(null)
  useEffect(() => { let live = true; const now = season(); void readyMade().then(r => { if (live) setL([...r].sort((a, b) => Number(!!b.season && b.season === now) - Number(!!a.season && a.season === now))) }).catch(fail); return () => { live = false } }, [])
  return l
}
const inSeason = (t: { season?: string }) => t.season && t.season === season() ? 'In season' : undefined

/** The templates page: ready-made ones that work right away, then the ones creators share. */
function Browse() {
  const who = useAcc(s => s.me), on = useNet(s => s.on), ready = useReady(), top = ui(s => s.view) !== 'feed', find = useRef<HTMLInputElement>(null)
  const [cat, setCat] = useState('All'), [q, setQ] = useState(''), [sort, setSort] = useState<Sort>('trending'), [shared, setShared] = useState<Template[] | null>(null), [kept, setKept] = useState<Template[]>([]), [err, setErr] = useState(''), [cr, setCr] = useState<Creator | null>(null)
  const w = q.trim().toLowerCase(), special = cat === 'Saved' || cat === 'Mine'
  useEffect(() => { if (who && on) void myCreator().then(setCr).catch(() => {}); else setCr(null) }, [who?.id, on])
  useEffect(() => { if (!top) void savedTemplates().then(l => setKept(l.map(s => s.t))) }, [top])
  useEffect(() => {
    if (!on || cat === 'Saved') return; let live = true; setErr('')
    const h = setTimeout(() => { feed(cat === 'Mine' ? 'new' : sort, q, cat === 'Mine').then(r => { if (live) setShared(r) }).catch(e => { if (live) { setErr(e.message); setShared([]) } }) }, q ? 250 : 0)
    return () => { live = false; clearTimeout(h) }
  }, [sort, q, cat === 'Mine', cat === 'Saved', on])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && ui.getState().view === 'feed') { e.stopPropagation(); if (q) setQ(''); else leave() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [q])
  const has = (t: Template & { cat?: string }) => !w || `${t.name} ${t.creator_name} ${t.about} ${t.cat ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(w)
  const mine = useMemo(() => ready?.filter(t => (cat === 'All' || t.cat === cat || !!w) && has(t)) ?? null, [ready, cat, w]), creator = cr?.status === 'approved', cats = ['All', ...(kept.length ? ['Saved'] : []), ...(creator ? ['Mine'] : []), ...new Set(ready?.map(t => t.cat) ?? [])]
  const others = shared?.filter(t => cat === 'All' || cat === 'Mine' || !!w || (t.tags ?? []).some(x => cat.toLowerCase().includes(x))) ?? null, saved = kept.filter(has)
  return <div className="tg" role="dialog" aria-modal="true" aria-label="Templates" aria-hidden={top || undefined} onKeyDown={e => e.stopPropagation()}>
    <header className="tg-top"><button className="tg-back" aria-label="Close templates" onClick={leave}><ChevronLeft size={21} /></button><h1>Templates</h1>
      <label className="tg-find"><Search size={16} /><input ref={find} type="search" placeholder="Search templates" value={q} onChange={e => setQ(e.target.value)} /></label>
      {on && <button className="tg-make" onClick={() => go(creator ? 'publish' : 'creator')}>{creator ? <Share2 size={16} /> : <BadgeCheck size={16} />}<span>{creator ? 'Share this edit' : cr?.status === 'pending' ? 'Application sent' : 'Become a creator'}</span></button>}</header>
    <div className="tg-body">
      <nav className="tg-cats" aria-label="Kinds">{cats.map(c => <button key={c} aria-pressed={cat === c && !w} onClick={() => { setCat(c); setQ('') }}>{c}</button>)}</nav>
      {cat === 'Saved' && !w ? <Grid list={saved} /> : <>
        {!(cat === 'Mine' && !w) && (mine?.length !== 0 ? <><h2>{w ? 'Ready-made' : cat === 'All' ? 'Pick one, add your clips, done' : cat}</h2><Grid list={mine} tag={t => inSeason(t as Ready[number])} /></> : w && !others?.length ? <div className="tg-none"><LayoutTemplate size={30} /><p>Nothing matches “{q}”.</p><button className="c-b" onClick={() => { setQ(''); find.current?.focus() }}>Clear the search</button></div> : null)}
        {!on ? <p className="c-off"><CloudOff size={15} />You’re offline. These still work{kept.length ? ', and so do the ones you saved' : ''}.</p> : (others?.length || cat === 'Mine' || (cat === 'All' && !w)) ? <section className="tg-by"><div className="tg-h"><h2>{cat === 'Mine' ? 'Shared by you' : 'From creators'}</h2>{cat !== 'Mine' && !!shared?.length && <div className="tp-tabs" role="tablist">{([['trending', 'Trending'], ['new', 'New']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={sort === k} className={cx(sort === k && 'on')} onClick={() => { if (k !== sort) { setShared(null); setSort(k) } }}>{t}</button>)}</div>}</div>
          {err ? <p className="ai-err">{err}</p> : others && !others.length ? <button className="tg-first" onClick={() => go(creator ? 'publish' : 'creator')}><span><b>{cat === 'Mine' ? 'You haven’t shared any yet' : 'Yours could be the first one here'}</b>Share an edit as a template. You get 2 AI credits for every person who uses it.</span><Share2 size={20} /></button> : <Grid list={others} />}</section> : null}
      </>}
      {special ? null : <p className="tg-end">Every template can be changed as much as you like once it’s open.</p>}
    </div>
  </div>
}

/** A few of them on the home screen. */
export function TemplateRow() {
  const ready = useReady(); if (!ready) return <div className="tg-row tg-wait" />
  return <section className="tg-home" aria-label="Templates"><div className="tg-h"><h2>Start with a template</h2><button className="c-link" onClick={() => openTemplates()}>See all {ready.length}</button></div>
    <div className="tg-row">{ready.slice(0, 10).map(t => <button key={t.id} className="tg-card" onClick={() => openTemplate(t)} aria-label={`${t.name}, ${need(t)}`}><Clip t={t} />{inSeason(t) && <i className="tg-tag">In season</i>}<b>{t.name}</b></button>)}</div></section>
}

function One() {
  const t = ui(s => s.t)!, who = useAcc(s => s.me), on = useNet(s => s.on), [busy, setBusy] = useState(false), [kept, setKept] = useState(false)
  useEffect(() => { void savedTemplates().then(l => setKept(l.some(s => s.t.id === t.id))) }, [t.id])
  const run = (f: () => Promise<unknown>) => async () => { setBusy(true); try { await f() } catch (e) { fail(e) } finally { setBusy(false) } }
  const own = isReady(t.id), mine = !own && who?.id === t.creator, can = who || kept || own
  const more = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); popup([{ label: 'Send a link', run: () => void shareLink(t.name, linkTo('template', t.id)) }, own ? false : mine ? { label: 'Remove template', run: () => void removeTemplate(t).then(() => { toast('Template removed.'); go('feed', null) }).catch(fail) } : { label: 'Report', off: !who, run: () => void report('template', t.id, 'Reported from the feed').then(() => toast('Thanks. It’ll be looked at.')).catch(fail) }], b.left, b.top - 80, 170) }
  return <Shell title={t.name} back="feed" foot={<>
    {on && <button className="c-b sq" aria-label="More" onClick={more}><Ellipsis size={17} /></button>}
    {can && !own && <button className="c-b" disabled={busy} aria-pressed={kept} onClick={run(async () => { if (kept) { await forgetTemplate(t.id); setKept(false) } else { await saveForLater(t); setKept(true); toast('Saved. It works without a connection now.') } })}>{kept ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{kept ? 'Saved' : 'Save'}</button>}
    {can && <button className="c-b" disabled={busy} title="Open it in the editor and make it your own" onClick={run(async () => { if (await useTemplate(t, true)) { leave(); toast(own ? 'Change anything you like. Empty spots are waiting for your clips.' : `Change anything you like. If you share it, it says it’s a remix of “${t.name}”.`) } })}><Shuffle size={15} />{own ? 'Open in the editor' : 'Remix'}</button>}
    {can ? <button className="c-b pri" disabled={busy} onClick={run(async () => { if (await useTemplate(t)) leave() })}><LayoutTemplate size={15} />{busy ? 'Opening…' : 'Use template'}</button> : <button className="c-b pri" onClick={() => openPanel('signin')}>Sign in to use it</button>}</>}>
    <Clip t={t} big />
    {own ? <p className="tp-by">{need(t)} · {t.w > t.h ? 'Wide' : t.w === t.h ? 'Square' : 'Tall'} · Made by EditApp</p> : <p className="tp-by">by <button className="c-link" disabled={!on} onClick={() => openCreator(t.creator)}>{t.creator_name}</button> · {n(t.uses)} {t.uses === 1 ? 'use' : 'uses'} · {t.slots} {t.slots === 1 ? 'clip' : 'clips'} to add</p>}
    {t.remix_name && <p className="tp-remix"><Shuffle size={14} />Remix of <button className="c-link" disabled={!t.remix_of || !on} onClick={() => doors.template?.(t.remix_of!)}>{t.remix_name}</button> by {t.remix_by}</p>}
    {t.about && <p className="c-lead">{t.about}</p>}
    {!!t.tags?.length && <div className="ai-chips">{t.tags.map(x => <span key={x} className="tp-tag">#{x}</span>)}</div>}
    <p className="c-note">You'll get the edit with empty spots. Fill them with your own clips and photos, then change anything you like. {own ? 'Free, no account needed.' : 'It’s free, and the creator gets a thank-you in AI credits.'}</p>
  </Shell>
}

function Page() {
  const who = ui(s => s.who), [p, setP] = useState<CreatorPage | null | undefined>(undefined)
  useEffect(() => { setP(undefined); void creatorPage(who).then(setP).catch(e => { fail(e); setP(null) }) }, [who])
  return <Shell title={p?.name ?? 'Creator'} back="feed" wide foot={p ? <button className="c-b pri" onClick={() => void shareLink(`${p.name} on EditApp`, linkTo('creator', p.username))}><Link2 size={15} />Send this page</button> : undefined}>
    {p === undefined ? <div className="ai-prog"><div className="ai-spin" /></div> : !p ? <div className="tp-empty"><BadgeCheck size={30} /><p>There’s no creator page here.</p></div> : <>
      <div className="cr-head"><Face id={p.person} name={p.name} size={56} /><div><h3>{p.name}<BadgeCheck size={17} />{p.supporter && <Fan s={15} />}</h3><span>@{p.username} · {n(p.uses)} {p.uses === 1 ? 'person has' : 'people have'} used their templates</span></div></div>
      {p.about && <p className="c-lead">{p.about}</p>}{p.links && <p className="c-note">{p.links}</p>}
      {p.templates.length ? <Grid list={p.templates} /> : <div className="tp-empty"><LayoutTemplate size={30} /><p>No templates yet.</p></div>}</>}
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

/** Over the picture while a template still has empty spots: one tap opens the list again. */
export function SpotsLeft({ className }: { className?: string }) {
  const n = useS(s => emptySlots(s.project).filter(id => s.project.assets[id].kind !== 'audio').length), open = useFill(s => s.open)
  if (!n || open) return null
  return <button className={cx('tg-left', className)} onPointerDown={e => e.stopPropagation()} onClick={() => useFill.setState({ open: true, slots: emptySlots(get().project) })}><Images size={15} />{n} empty {n === 1 ? 'spot' : 'spots'}. Add your clips</button>
}
/** After opening a template: your clips into the spots, and your own words in place of the ones that came with it. */
export function FillSlots() {
  const { open, slots } = useFill(), assets = useS(s => s.project.assets), c = useS(s => s.project.comps[s.project.order[0]]), [busy, setBusy] = useState<string | null>(null)
  if (!open || !c) return null
  const left = slots.filter(id => assets[id]), looks = left.filter(id => assets[id].kind !== 'audio')
  const words = c.layers.filter(l => l.type === 'text' && !l.locked).sort((a, b) => a.in - b.in || c.layers.indexOf(b) - c.layers.indexOf(a)).slice(0, 24)
  const close = () => { useFill.setState({ open: false }); if (!looks.length) { set({ time: 0 }); if (!get().playing) preview.toggle() } }
  const pick = async (id: string) => {
    const a = assets[id]; const [f] = await pickFiles(a.kind === 'audio' ? 'audio/*,video/*' : 'video/*,image/*,.mov,.mkv,.heic', false); if (!f) return
    setBusy(id); try { await fillSlot(id, f) } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const many = async () => {
    const f = await pickFiles('video/*,image/*,audio/*,.mov,.mkv,.heic', true); if (!f.length) return
    setBusy('all'); try { await fillAll(f, (n, all) => setBusy(`Adding ${n + 1} of ${all}…`)); if (f.length < looks.length) toast(`${f.length} ${f.length === 1 ? 'file fills' : 'files fill'} ${looks.length} spots, so some show up more than once.`) } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const I = (k: string) => k === 'audio' ? Music2 : k === 'image' ? ImageIcon : Film
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
    <div className="c-sheet tp-sheet" role="dialog" aria-modal="true" aria-label="Add your clips" onKeyDown={e => e.stopPropagation()}>
      <header><h2>Add your clips</h2><button className="x" aria-label="Close" onClick={close}><X size={18} /></button></header>
      <div className="c-body">
        <p className="c-lead">{looks.length ? `Fill ${looks.length === 1 ? 'the last spot' : `the ${looks.length} spots`} with your own videos and photos. Each one takes the place, size and timing of the original.` : left.length ? 'Your clips are in. A song is up to you.' : 'All done. Everything else in the edit can still be changed.'}</p>
        {looks.length > 1 && <button className="tg-all" disabled={!!busy} onClick={many}><Images size={19} /><span><b>{busy && busy !== 'all' && !assets[busy] ? busy : 'Pick them all at once'}</b>They go in the order you pick them</span></button>}
        <ul className={cx('tp-slots', slots.length > 4 && 'tg-two')}>{slots.map((id, i) => { const a = assets[id], done = !a, song = a?.kind === 'audio', Ic = I(a?.kind ?? 'video'); return <li key={id}><button className={cx(done && 'done')} disabled={done || !!busy} onClick={() => pick(id)}>
          <span className="n">{done ? <Check size={14} /> : i + 1}</span><Ic size={16} /><span className="nm">{done ? 'Added' : a.name}{song && ' (if you like)'}</span>{!done && a.kind === 'video' && <span className="dur">{secs(a.dur)}</span>}<span className="go">{busy === id ? 'Adding…' : done ? '' : 'Pick'}</span></button></li> })}</ul>
        {words.length > 0 && <div className="tg-words"><h3>Change the words</h3>{words.map(l => <textarea key={l.id} className="c-in" rows={l.text!.text.split('\n').length} aria-label={`Text at ${secs(l.in)}`} value={l.text!.text} onChange={e => { const v = e.target.value; editLayers('Template words', [l.id], x => { if (x.text!.marks) x.text!.marks = moveMarks(x.text!.marks, x.text!.text, v); x.text!.text = v; x.name = v.split('\n')[0].slice(0, 30) || 'Text' }, 'tw' + l.id) }} />)}</div>}
      </div>
      <footer><button className={cx('c-b', !looks.length && 'pri')} onClick={close}>{looks.length ? 'Later' : 'Watch it'}</button></footer>
    </div></div>
}

export function Templates() {
  const { open, page, view, t } = ui()
  useAcc(s => s.me)
  if (!open) return null
  return <>{page && <Browse />}{view === 'one' && t ? <One key={t.id} /> : view === 'creator' ? <CreatorForm /> : view === 'publish' ? <Publish /> : view === 'page' ? <Page /> : null}</>
}
