import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { BadgeCheck, Check, EyeOff, Flag, Trophy } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { review } from '../templates/api'
import { cx } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { inbox, reviewEntry, setTheme, settle, type InboxT } from './api'
import './community.css'

/** Only the app owner sees this: people asking to be creators, challenge videos to check, and reports. */
const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openInbox = () => ui.setState({ open: true })

function Page() {
  const [box, setBox] = useState<InboxT | null>(null), [tab, setTab] = useState<'entries' | 'creators' | 'reports' | 'theme'>('entries'), [title, setTitle] = useState(''), [about, setAbout] = useState('')
  const load = () => inbox().then(setBox).catch(e => { fail(e); setBox({ creators: [], entries: [], reports: [] }) })
  useEffect(() => { void load() }, [])
  const act = (f: () => Promise<unknown>, say: string) => async () => { try { await f(); toast(say); void load() } catch (e) { fail(e) } }
  const n = { entries: box?.entries.length ?? 0, creators: box?.creators.length ?? 0, reports: box?.reports.length ?? 0, theme: 0 }
  return <Sheet title="Things to review" onClose={() => ui.setState({ open: false })} wide>
    <div className="tp-tabs" role="tablist">{([['entries', 'Challenge videos'], ['creators', 'Creators'], ['reports', 'Reports'], ['theme', 'Next theme']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} className={cx(tab === k && 'on')} onClick={() => setTab(k)}>{t}{n[k] > 0 && ` (${n[k]})`}</button>)}</div>
    {!box ? <div className="ai-prog"><div className="ai-spin" /></div>
      : tab === 'entries' ? box.entries.length ? <ul className="ch-list">{box.entries.map(e => <li key={e.id}><div className="ch-clip" style={{ aspectRatio: `${e.w || 9} / ${e.h || 16}` }}><video src={e.video} poster={e.thumb ?? undefined} controls playsInline preload="none" /></div><div><span><b>{e.title || 'Untitled'}</b><small>{e.person_name}</small></span></div><div className="ac-btns"><button className="c-b" onClick={act(() => reviewEntry(e.id, false), 'Kept out.')}><EyeOff size={15} />No</button><button className="c-b pri" onClick={act(() => reviewEntry(e.id, true), 'It’s in the challenge now.')}><Check size={15} />Show it</button></div></li>)}</ul> : <p className="ch-tip"><Trophy size={20} />No videos waiting. Nobody can see a new entry until you say yes here.</p>
      : tab === 'creators' ? box.creators.length ? <ul className="tp-apps">{box.creators.map(c => <li key={c.person}><b>{c.name}</b><p>{c.about}</p>{c.links && <small>{c.links}</small>}<div><button className="c-b" onClick={act(() => review(c.person, false), 'Turned down.')}>Turn down</button><button className="c-b pri" onClick={act(() => review(c.person, true), 'Approved.')}><Check size={15} />Approve</button></div></li>)}</ul> : <p className="ch-tip"><BadgeCheck size={20} />Nobody is waiting to become a creator.</p>
      : tab === 'reports' ? box.reports.length ? <ul className="tp-apps">{box.reports.map(r => <li key={r.kind + r.target}><b>{r.name}</b><p>{r.kind === 'template' ? 'Template' : r.kind === 'entry' ? 'Challenge video' : 'Person'}, reported by {r.n}{r.why ? `: ${r.why}` : ''}</p><div><button className="c-b" onClick={act(() => settle(r, false), 'Kept.')}>{r.kind === 'person' ? 'Dismiss' : 'Keep it up'}</button>{r.kind !== 'person' && <button className="c-b pri" onClick={act(() => settle(r, true), 'Hidden.')}><EyeOff size={15} />Hide it</button>}</div></li>)}</ul> : <p className="ch-tip"><Flag size={20} />No reports. Anything three people report is hidden until you look at it here.</p>
      : <div className="ch-enter"><p className="c-note">Themes change by themselves every Monday. To pick next week’s yourself, write it here.</p><input className="c-in" value={title} maxLength={60} placeholder="Theme" aria-label="Theme" onChange={e => setTitle(e.target.value)} /><input className="c-in" value={about} maxLength={300} placeholder="One line about it" aria-label="About the theme" onChange={e => setAbout(e.target.value)} /><button className="c-b pri" disabled={!title.trim()} onClick={act(() => setTheme(title, about, true).then(() => { setTitle(''); setAbout('') }), 'Next week’s theme is set.')}>Use for next week</button></div>}
  </Sheet>
}
export const Inbox = () => ui(s => s.open) ? <Page /> : null
