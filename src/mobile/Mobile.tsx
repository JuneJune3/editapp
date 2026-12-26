import { create as create$ } from 'zustand'
import { useEffect, useRef, useState } from 'react'
import { Activity, Blend, Box, ChevronsLeft, Contrast, Copy, Crop, Diamond, Ellipsis, Expand, Film, FolderOpen, Frame, FlipHorizontal2, Image as ImageIcon, Layers, Layers2, Monitor, Move, Music2, Palette, Pause, Pencil, Play, Plus, Redo2, Replace, RotateCw, Scissors, Shapes, Smartphone, Snowflake, Sparkles, SquareDashed, Trash2, Type, Undo2, Video, Volume2, Captions, WandSparkles, X, Gauge, SlidersHorizontal, Rewind, Magnet, LayoutTemplate, Trophy, GraduationCap } from 'lucide-react'
import { mkProject } from '../core/factory'
import type { Layer } from '../core/types'
import { cx, popup } from '../ui/bits'
import { Mark } from '../ui/Dialogs'
import { flush, openNew } from '../ui/library'
import { copyShown, openShown, removeShown, renameShown, styleFrom, Thumb, useProjects, Where } from '../ui/Projects'
import { openVersions } from '../ui/Versions'
import { UpdateCard } from './UpdateCard'
import { openProject, saveProject, usedFonts } from '../ui/persist'
import { desktop, getData, isNative, setData } from '../ui/platform'
import { preview, useTime } from '../ui/playback'
import { openSample } from '../ui/example'
import { closeGaps, comp, deleteSel, editLayers, edit, fail, get, redo, selected, set, split, toast, undo, useS } from '../ui/store'
import { addLayerFor, close, detach, dup, freezeHere, keyHere, kindOf, mains, open, pick, replaceClip, reverse, toggleKey, toTrack, useM } from './ops'
import { FormatForm, Panel, Sheets } from './Sheets'
import { Stage } from './Stage'
import { Track } from './Track'
import './mobile.css'
import { AccountBtn, MatesBar, NetBadge, openPanel, SharedHome } from '../cloud/Cloud'
import { useNet } from '../cloud/net'
import { openTeam, useTeam } from '../cloud/Team'
import { openTalk, usePals } from '../cloud/friends'
import type { Shown } from '../cloud/sync'
import { closeAccount, openAccount, useAccount } from '../account/Account'
import { openChallenge } from '../community/Challenge'
import { openAIClips, startClipping } from '../ai/AI'
import { startPhoto } from '../ui/photo'
import { ClipsView, HomeTabs, openClips, openSchedule, useHomeTab } from '../ai/ClipsTab'
import { saveOpenEdit } from '../ai/posting'
import { openTools } from '../ai/Tools'
import { openLook, useLook } from '../ideas/Look'
import { makeTemplate, openTemplates, TemplateRow } from '../templates/Templates'

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
export const setMode = async (mode: 'mobile' | 'pro') => { preview.pause(); await flush(); useM.setState({ sheet: null, menu: '' }); set({ mode, sel: get().sel.slice(0, 1), keys: [], fx: null, mask: null, tool: 'select', scroll: 0 }); await setData('mode', mode) }

/** First run: which editor do you want? */
export function Chooser() {
  return <main className="m-choose"><Mark s={48} /><h1>How do you want to edit?</h1><div className="opts">
    <button onClick={() => setMode('mobile')}><svg viewBox="0 0 120 150" aria-hidden="true"><rect x="28" y="4" width="64" height="142" rx="11" /><rect className="f" x="36" y="16" width="48" height="58" rx="4" /><path d="M36 88H64M68 88H84" className="a" /><path d="M36 99H58" className="b" /><path d="M50 109H80" className="c" /><path d="M60 80V116" className="p" /><path d="M39 131H45M52 131H58M65 131H71M78 131H84" /></svg><b>Mobile style</b><span>Big buttons and simple panels. Good for phones and quick edits.</span></button>
    <button onClick={() => setMode('pro')}><svg viewBox="0 0 190 150" aria-hidden="true"><rect x="6" y="18" width="178" height="116" rx="7" /><path d="M54 18V82M140 18V82M6 82H184" /><rect className="f" x="72" y="30" width="50" height="40" rx="3" /><path d="M66 95H120M100 95H100" className="a" /><path d="M84 107H160" className="b" /><path d="M66 119H110" className="c" /><path d="M96 86V130" className="p" /><path d="M14 95H44M14 107H40M14 119H46M14 32H40M14 44H46M148 32H176M148 44H170" /></svg><b>Pro style</b><span>Layers, panels, a graph editor and keyboard shortcuts. Best on a computer or tablet.</span></button>
  </div><p>Both open the same projects, and you can switch any time from the menu.</p></main>
}

/** Rename and delete questions, drawn by the app because the desktop shell has no built-in prompt box. */
const useAsk = create$<{ q: { title: string; text?: string; value?: string; ok: string; run(v: string): void } | null }>(() => ({ q: null }))
function Ask() {
  const q = useAsk(s => s.q), [v, setV] = useState(''), shut = () => useAsk.setState({ q: null })
  useEffect(() => setV(q?.value ?? ''), [q])
  if (!q) return null
  const done = () => { const n = v.trim().slice(0, 80); if (q.value !== undefined && !n) return; shut(); q.run(n) }
  return <div className="m-veil mid" onClick={e => { if (e.target === e.currentTarget) shut() }}><form className="m-ask" role="dialog" aria-label={q.title} onSubmit={e => { e.preventDefault(); done() }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') shut() }}><h2>{q.title}</h2>{q.text && <p>{q.text}</p>}{q.value !== undefined && <input autoFocus aria-label="Project name" value={v} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} />}<div className="m-btns lg"><button type="button" onClick={shut}>Cancel</button><button className="pri" autoFocus={q.value === undefined}>{q.ok}</button></div></form></div>
}
function Home() {
  const items = useProjects(), tab = useHomeTab(), on = useNet(s => s.on), [fresh, setFresh] = useState(false), [v, setV] = useState<any>({ w: 1080, h: 1920, fps: 30, bg: [0, 0, 0] })
  useEffect(() => { void getData('mnew', v).then(setV) }, [])
  const create = () => { void setData('mnew', v); openNew(mkProject(new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' edit', { name: 'Main', ...v, dur: .5, work: [0, .5], auto: true })); set({ pps: 60 }); setFresh(false) }
  const menu = (e: React.MouseEvent, i: Shown) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); popup([{ label: 'Rename', run: () => { useAsk.setState({ q: { title: 'Rename project', value: i.name, ok: 'Rename', run: n => void renameShown(i, n) } }) } }, i.where !== 'account' && { label: 'Duplicate', run: () => void copyShown(i) }, { label: 'Same style, new clips', run: () => void styleFrom(i) }, i.where !== 'account' && { label: 'Make a template', run: () => void openShown(i).then(ok => { if (ok) makeTemplate() }) }, '-', { label: 'Delete', run: () => { useAsk.setState({ q: { title: `Delete “${i.name}”?`, text: i.where === 'here' ? 'This can’t be undone.' : 'It goes from all your devices. You can bring the edit back for 30 days from Settings.', ok: 'Delete', run: () => void removeShown(i) } }) } }], b.left, b.bottom, 170) }
  return <main className="m-home"><header><Mark s={28} /><h1>EditApp</h1><NetBadge /><AccountBtn big /><button aria-label="Menu" onClick={e => { const b = e.currentTarget.getBoundingClientRect(); popup([{ label: 'Open project file…', run: () => openProject() }, { label: 'Explore the example', run: () => { void openSample().then(() => { set({ pps: 60 }); void usedFonts() }) } }, { label: 'Settings', run: () => openAccount('settings') }, '-', { label: 'Switch to Pro style', run: () => setMode('pro') }], b.right - 210, b.bottom, 210) }}><Ellipsis size={20} /></button></header>
    <button className="m-new" onClick={() => setFresh(true)}><Plus size={26} />New project</button>
    <div className="m-ctas"><button className="m-cta" disabled={!on} onClick={startClipping}><Scissors size={20} />Find clips with AI<em>New</em></button><button className="m-photo" onClick={() => openTemplates()}><LayoutTemplate size={20} />Templates</button><button className="m-photo" onClick={() => void startPhoto()}><ImageIcon size={20} />Edit a photo</button></div>
    {items && items.length < 4 && <TemplateRow />}
    <SharedHome mobile />
    <button className="m-chal" onClick={openLook}><GraduationCap size={19} /><span><b>Learn from an edit</b>Put in an edit you like and see how it was made</span></button>
    <button className="m-chal" disabled={!on} onClick={openChallenge}><Trophy size={19} /><span><b>Challenges</b>This week's theme, battles with friends, top creators</span></button>
    <UpdateCard />
    <HomeTabs projects={items?.length ?? 0} />
    {tab === 'clips' ? <ClipsView onFind={startClipping} /> : items && (items.length ? <><div className="m-projs">{items.map(i => <div key={i.id} className="m-proj"><button className="t" onClick={() => void openShown(i)} aria-label={`Open ${i.name}`}><Thumb i={i} /><i>{clock(i.dur).replace(/\.\d$/, '')}</i></button><div><button className="n" onClick={() => void openShown(i)}><b>{i.name}</b><span>{new Date(i.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} <Where i={i} /></span></button><button aria-label={`Options for ${i.name}`} onClick={e => menu(e, i)}><Ellipsis size={18} /></button></div></div>)}</div></> : <div className="m-none"><p>Your projects show up here and save by themselves.</p><button onClick={() => { void openSample().then(() => { set({ pps: 60 }); void usedFonts() }) }}><Sparkles size={16} />Explore the example</button></div>)}
    {fresh && <div className="m-veil" onClick={e => { if (e.target === e.currentTarget) setFresh(false) }}><section className="m-sheet m-newp" role="dialog" aria-label="New project"><header><button aria-label="Close" onClick={() => setFresh(false)}><X size={20} /></button><h2>New project</h2><span className="w" /></header><div className="m-sb"><FormatForm v={v} on={o => setV({ ...v, ...o })} /><div className="m-btns lg"><button className="pri" onClick={create}>Create</button></div></div></section></div>}
  </main>
}

type T = [string, any, () => void, boolean?]
function tools(l: Layer | undefined, menu: string): T[] {
  const S = (n: string) => () => open(n)
  if (!l) return [['Edit', Scissors, () => { const c = comp(), t = get().time, m = mains(c).find(x => t >= x.in && t < x.out) ?? c.layers.find(x => x.type !== 'camera' && t >= x.in && t < x.out); m ? set({ sel: [m.id] }) : toast('Add a clip first') }], ['Sound', Music2, S('sound')], ['Text', Type, S('newtext')], ['Captions', Captions, () => openTools('captions')], ['AI tools', WandSparkles, () => openTools()], ['Learn', GraduationCap, openLook], ['Effects', Sparkles, S('effects')], ['Overlay', Layers2, () => pick('overlay')], ['Shapes', Shapes, S('shapes')], ['Filters', Palette, S('filters')], ['Adjust', SlidersHorizontal, S('adjust')], ['Camera', Video, () => { const c = comp(), k = c.layers.find(x => x.type === 'camera'); if (k) set({ sel: [k.id] }); else { addLayerFor('camera'); if (!c.layers.some(x => x.threeD)) toast('Turn on 3D for the clips the camera should move around') } open('transform') }], ['Format', Frame, S('format')]]
  const vis = !['audio', 'camera', 'adjust'].includes(l.type), clip = l.type === 'video' || l.type === 'comp', del: T = ['Delete', Trash2, () => { set({ keys: [], fx: null, mask: null }); deleteSel() }], cut: T = ['Split', Scissors, () => { if (!split()) toast('Move the playhead inside the clip') }], cp: T = ['Copy', Copy, dup]
  if (l.type === 'audio') return [cut, ['Volume', Volume2, S('volume')], ['Speed', Gauge, S('speed')], ['Beats', Activity, () => open('speed', { a: 'beat' })], cp, del]
  if (l.type === 'camera') return [['Move', Move, S('transform')], ['Curve', Activity, S('curve')], del]
  if (l.type === 'adjust') return [['Edit effect', SlidersHorizontal, S('fxlist')], ['Add effect', Sparkles, S('effects')], cut, ['Strength', Blend, S('blend')], cp, del]
  void menu
  return [cut, ...(l.type === 'text' ? [['Edit text', Pencil, S('text')] as T] : l.type === 'shape' ? [['Edit shape', Pencil, S('shape')] as T] : []), ...(clip ? [['Speed', Gauge, S('speed')], ['Volume', Volume2, S('volume')]] as T[] : []), ['Move', Move, S('transform')], ['Effects', WandSparkles, S('effects')], ['Filters', Palette, S('filters')], ['Adjust', SlidersHorizontal, S('adjust')], ['Mask', SquareDashed, S('mask')], ['Curve', Activity, S('curve')],
    ['Blend', Blend, S('blend')], ...(clip || l.type === 'image' ? [['Cut out', WandSparkles, () => openTools('cutout')], ['Green screen', Contrast, S('chroma')], ['Replace', Replace, replaceClip]] as T[] : []), ...(clip ? [['Reverse', Rewind, reverse], ['Freeze', Snowflake, () => freezeHere()], ['Get sound', Music2, detach]] as T[] : []),
    ['3D', Box, () => { editLayers('3D', [l.id], x => { x.threeD = !x.threeD }); toast(l.threeD ? '3D off' : '3D on. Use Move to tilt it.') }, l.threeD], ...(l.main ? [['To overlay', Layers2, () => toTrack(false)] as T] : [['Order', Layers, S('order')] as T, ...(clip || l.type === 'image' ? [['To main', Film, () => toTrack(true)] as T] : [])]), ...(vis ? [] : []), cp, del]
}
function Toolbar() {
  const l = useS(s => s.project.comps[s.comp].layers.find(l => l.id === s.sel[0])), menu = useM(m => m.menu), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollTo({ left: 0 }) }, [l?.id, l?.type])
  return <nav className="m-tools" aria-label="Tools">{l && <button className="bk" aria-label="Back" onClick={() => set({ sel: [], keys: [] })}><ChevronsLeft size={18} /></button>}<div ref={ref}>{tools(l, menu).map(([n, I, f, on]) => <button key={n} className={cx(on && 'on', n === 'Delete' && 'del')} onClick={f}><I size={20} /><span>{n}</span></button>)}</div></nav>
}
function Transport() {
  const t = useTime(), c = useS(s => s.project.comps[s.comp]), playing = useS(s => s.playing), past = useS(s => s.past.length), fut = useS(s => s.future.length), l = useS(s => s.project.comps[s.comp].layers.find(l => l.id === s.sel[0])), full = useM(m => m.full), on = !!l && keyHere(l, t)
  return <div className="m-tr"><button aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => useM.setState({ full: !full })}><Expand size={18} /></button><span className="tm">{clock(t)}<i>/ {clock(c.dur)}</i></span><button className="play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (!playing && t >= c.dur - 1.6 / c.fps) set({ time: 0 }); preview.toggle() }}>{playing ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}</button>
    <span className="rt"><button className={cx(on && 'on')} disabled={!l} aria-label={on ? 'Remove keyframe' : 'Add keyframe'} onClick={toggleKey}><Diamond size={18} fill={on ? 'currentColor' : 'none'} /></button><button aria-label="Undo" disabled={!past} onClick={undo}><Undo2 size={19} /></button><button aria-label="Redo" disabled={!fut} onClick={redo}><Redo2 size={19} /></button></span></div>
}
function Editor() {
  const sheet = useM(m => m.sheet), full = useM(m => m.full), name = useS(s => s.project.name), snap = useS(s => s.snap), quality = useS(s => s.quality), blur = useS(s => s.blur), on = useNet(s => s.on), solo = !!sheet && ['transform', 'curve', 'fx', 'volume', 'mask', 'blend', 'speed', 'shape', 'chroma'].includes(sheet.n)
  const more = (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); popup([{ label: 'Rename', run: () => { useAsk.setState({ q: { title: 'Rename project', value: name, ok: 'Rename', run: n => edit('Rename', p => { p.name = n }) } }) } }, { label: 'Format', run: () => open('format') }, '-', { label: 'AI tools…', run: () => openTools() }, { label: 'Learn from an edit…', run: openLook }, { label: 'Templates…', run: () => openTemplates() }, { label: 'Make a template…', run: makeTemplate }, { label: 'Find clips with AI…', off: !on, run: openAIClips }, { label: 'Save to my clips', off: !comp().layers.length, run: () => { if (saveOpenEdit()) openClips() } }, { label: 'My clips…', run: () => openClips() }, { label: 'Posting schedule…', run: openSchedule }, '-', { label: 'Share this project…', off: !on, run: () => openPanel('share') }, { label: 'Join a project…', off: !on, run: () => openPanel('join') }, { label: 'Notes and parts…', run: () => openTeam('notes') }, { label: 'Version history…', run: openVersions }, '-', { label: 'Snap to beats and edges', check: snap, run: () => set({ snap: !snap }) }, { label: 'Motion blur in preview', check: blur, run: () => set({ blur: !blur }) }, { label: 'Preview quality', sub: ([[.5, 'High'], [.33, 'Medium'], [.25, 'Fast']] as [number, string][]).map(([q, n]) => ({ label: n, check: quality === q, run: () => set({ quality: q }) })) }, '-', !isNative && { label: 'Save project file…', run: () => saveProject(true) }, { label: 'Settings…', run: () => openAccount('settings') }, { label: 'Switch to Pro style', run: () => setMode('pro') }], b.right - 220, b.bottom + 2, 220) }
  const home = async () => { preview.pause(); close(); await flush(); set({ view: 'home', sel: [] }); useM.setState({ full: false }) }
  return <div className={cx('m-ed', full && 'full', !!sheet && 'has', solo && 'one')}>
    <header className="m-top"><button aria-label="Close project" onClick={home}><X size={21} /></button><span className="nm">{name}</span><MatesBar small /><button aria-label="More" onClick={more}><Ellipsis size={20} /></button><button className="ex" onClick={() => { preview.pause(); open('export') }}>Export</button></header>
    <Stage />{sheet?.n !== 'export' && <Transport />}
    {!full && <div className="m-low">{sheet?.n !== 'export' && (!sheet || solo || sheet.n === 'transition') && <Track solo={solo} />}{sheet ? <Sheets /> : <Toolbar />}</div>}
  </div>
}
export function Mobile() {
  const view = useS(s => s.view)
  useEffect(() => {
    // the phone's back button steps out one level at a time
    let off: (() => void) | undefined
    if (isNative) void import('@capacitor/app').then(({ App }) => App.addListener('backButton', () => { if (useAsk.getState().q) return useAsk.setState({ q: null }); if (document.querySelector('.menu')) return void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (useAccount.getState().open) { if (usePals.getState().open && useAccount.getState().tab === 'friends') return void openTalk(null); return closeAccount() } if (document.querySelector('.c-veil,.veil,.tg')) return void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); if (useLook.getState().open && !useLook.getState().mini) return useLook.setState(useLook.getState().s ? { mini: true } : { open: false }); if (useTeam.getState().tab) return useTeam.setState({ tab: null, pick: null }); if (useM.getState().full) return useM.setState({ full: false }); if (useM.getState().sheet) return close(); if (get().view === 'edit') { if (get().sel.length) return set({ sel: [] }); return (document.querySelector('.m-top button') as HTMLElement)?.click() } void App.exitApp() })).then(h => { off = () => void h.remove() })
    return () => off?.()
  }, [])
  return <>{view === 'home' ? <Home /> : <Editor />}<Ask /></>
}
void closeGaps; void Crop; void FlipHorizontal2; void ImageIcon; void Monitor; void Smartphone; void RotateCw; void Magnet; void selected; void desktop; void kindOf; void Panel
