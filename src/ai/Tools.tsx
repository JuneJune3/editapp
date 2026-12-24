import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { AudioLines, Calendar, Link2, ChevronLeft, Music2, Scissors, Sparkles, Type, UserRoundX, Wand2, X } from 'lucide-react'
import { cx } from '../ui/bits'
import { comp, edit, editComp, fail, get, importMedia, openComp, set, toast, useS } from '../ui/store'
import { uid } from '../core/anim'
import { mkLayer, pr } from '../core/factory'
import { previewStyle, stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Asset, Layer } from '../core/types'
import { detectBeats, monoOf } from '../engine/audio'
import { aiReady, currentKey, useAI } from './key'
import { CreditsLine, KeySetup, openAIClips } from './AI'
import { openSchedule } from './Schedule'
import { transcribeAsset } from './transcribe'
import { buildCaptions, chunkCaptions } from './captions'
import { buildBeatEdit } from './beatcut'
import { attachMask, makeMask, subjectInFront } from './cutout'
import { linkSupported } from './link'
import { loadFont, usedFonts } from '../ui/persist'
import './ai.css'

export type ToolPanel = 'home' | 'captions' | 'beat' | 'cutout' | 'settings'
const ui = create<{ open: boolean; panel: ToolPanel }>(() => ({ open: false, panel: 'home' }))
export const openTools = (panel: ToolPanel = 'home') => ui.setState({ open: true, panel })
const shut = () => ui.setState({ open: false })
const go = (panel: ToolPanel) => ui.setState({ panel })

function Sheet({ title, children, foot, back }: { title: string; children: React.ReactNode; foot?: React.ReactNode; back?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [])
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) shut() }}>
    <div className="c-sheet ai-tools" role="dialog" aria-modal="true" aria-label={title} onKeyDown={e => e.stopPropagation()}>
      <header>{back && <button className="x" aria-label="Back" onClick={() => go('home')}><ChevronLeft size={18} /></button>}<h2>{title}</h2><button className="x" aria-label="Close" onClick={shut}><X size={18} /></button></header>
      <div className="c-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div></div>
}

function Home() {
  const card = (I: any, name: string, what: string, run: () => void, tag?: string) => <button className="ai-card" onClick={run}><I size={20} /><span><b>{name}{tag && <em>{tag}</em>}</b><small>{what}</small></span></button>
  return <Sheet title="AI tools">
    <CreditsLine />
    <div className="ai-cards">
      {card(Scissors, 'Find clips', 'Pick the best short moments from a long video', () => { shut(); openAIClips() })}
      {linkSupported() && card(Link2, 'Clips from a link', 'Paste a YouTube or Twitch link, get the best clips', () => { shut(); openAIClips() })}
      {card(AudioLines, 'Auto captions', 'Word-by-word captions in any text look', () => go('captions'), 'Uses AI')}
      {card(Music2, 'Cut to the beat', 'Your clips, cut on the beats of a song', () => go('beat'), 'Free')}
      {card(UserRoundX, 'Remove background', 'Cut out the person or subject', () => go('cutout'), 'On device')}
      {card(Type, 'Text behind subject', 'Words that sit behind the person', () => go('cutout'), 'On device')}
      {card(Calendar, 'Posting schedule', 'Line clips up to post over the week', () => { shut(); openSchedule() })}
    </div>
    <p className="c-note"><a href="#" style={{ color: 'var(--ac2)' }} onClick={e => { e.preventDefault(); go('settings') }}>Choose which AI is used</a></p>
  </Sheet>
}

const CAPTION_LOOKS = ['caption', 'punch', 'title', 'clean', 'neon', 'kinetic', 'chrome', 'comic']
const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
const clock = (s: number) => `${Math.floor(s / 60)}:${two(s % 60)}`

/** Layers in the open comp that have speech to caption. */
const talkers = () => { const s = get(), c = comp(); return c.layers.filter(l => l.asset && s.project.assets[l.asset]?.hasAudio && (l.type === 'video' || l.type === 'audio')) }

function Captions() {
  useS(s => s.project); useS(s => s.comp); const sel = useS(s => s.sel), layers = talkers()
  const [src, setSrc] = useState<string>(layers.find(l => sel.includes(l.id))?.id ?? layers[0]?.id ?? '')
  const [look, setLook] = useState('caption'), [words, setWords] = useState(3), [pos, setPos] = useState<'bottom' | 'middle' | 'top'>('bottom')
  const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState('')
  const run = async () => {
    const s = get(), c = comp(), l = c.layers.find(x => x.id === src), a = l?.asset ? s.project.assets[l.asset] : undefined
    if (!l || !a) return
    setErr(''); setBusy('Getting ready…')
    try {
      const sv = l.p.speed, sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
      const range: [number, number] = [Math.max(0, (l.in - l.start) * sp), Math.min(a.dur, (l.out - l.start) * sp)]
      const segs = await transcribeAsset(currentKey(), a, t => setBusy(t), range)
      if (!segs.length) throw new Error('No speech was found in that clip.')
      const p = TEXT_PRESETS.find(x => x.id === look)!
      await loadFont(p.font, p.weight, false)
      let made = 0
      editComp('Auto captions', k => { const src2 = k.layers.find(x => x.id === src)!; const ls = buildCaptions(k, src2, chunkCaptions(segs, words), p, { pos, size: Math.round(Math.min(k.w, k.h) / 11) }); made = ls.length; k.layers.unshift(...ls) })
      toast(`Added ${made} captions. Tap one to edit its words.`); shut()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }
  if (!aiReady()) return <KeySetup onDone={() => go('captions')} onClose={shut} />
  if (busy) return <Sheet title="Auto captions" back><div className="ai-prog"><div className="ai-spin" /><p>{busy}</p><p className="c-note">A minute of speech takes a few seconds.</p></div></Sheet>
  return <Sheet title="Auto captions" back foot={<button className="c-b pri" disabled={!src} onClick={run}><Wand2 size={15} />Add captions</button>}>
    {!layers.length ? <p className="c-lead">Add a clip with talking in it first. Captions follow what's said.</p> : <>
      <div className="ai-field"><label>Clip</label><ul className="ai-src">{layers.map(l => <li key={l.id}><button className={cx(src === l.id && 'on')} onClick={() => setSrc(l.id)}><AudioLines size={15} /><span>{l.name}</span><span className="dur">{clock(l.in)}–{clock(l.out)}</span></button></li>)}</ul></div>
      <div className="ai-field"><label>Look</label><div className="ai-looks">{CAPTION_LOOKS.map(id => { const p = TEXT_PRESETS.find(x => x.id === id)!; return <button key={id} className={cx(look === id && 'on')} onClick={() => setLook(id)} title={p.name}><b style={previewStyle(p)}>Aa</b><span>{p.name}</span></button> })}</div></div>
      <div className="ai-row">
        <div className="ai-field" style={{ flex: 1 }}><label>Words at a time</label><div className="ai-seg">{[1, 2, 3, 4].map(n => <button key={n} className={cx(words === n && 'on')} onClick={() => setWords(n)}>{n}</button>)}</div></div>
        <div className="ai-field" style={{ flex: 1.3 }}><label>Where</label><div className="ai-seg">{(['top', 'middle', 'bottom'] as const).map(p => <button key={p} className={cx(pos === p && 'on')} onClick={() => setPos(p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}</div></div>
      </div>
    </>}
    {err && <p className="ai-err">{err}</p>}
    <CreditsLine />
  </Sheet>
}

function Beat() {
  const assets = useS(s => s.project.assets), list = Object.values(assets) as Asset[]
  const songs = list.filter(a => a.kind === 'audio' || (a.kind === 'video' && a.hasAudio)), clips = list.filter(a => a.kind === 'video' || a.kind === 'image')
  const [song, setSong] = useState(songs.find(a => a.kind === 'audio')?.id ?? songs[0]?.id ?? '')
  const [pick, setPick] = useState<string[]>(clips.map(a => a.id)), [every, setEvery] = useState(2), [busy, setBusy] = useState(false)
  useEffect(() => { setPick(p => [...new Set([...p, ...clips.map(a => a.id)])].filter(id => assets[id])) }, [clips.length])
  const add = async (accept: string) => { try { const ids = await importMedia(undefined, false, accept); const a = ids.map(i => get().project.assets[i]).find(Boolean); if (a?.kind === 'audio') setSong(a.id) } catch (e) { fail(e) } }
  const run = async () => {
    const s = assets[song], cs = pick.map(id => assets[id]).filter(a => a && a.id !== song)
    if (!s) return
    setBusy(true)
    try {
      set({ busy: 'Finding the beats…' })
      const mono = await monoOf(s, 0, Math.min(s.dur, 180)), b = detectBeats(mono)
      const c = comp(), k = buildBeatEdit(s, cs, b.beats, { every, w: c.w, h: c.h, fps: c.fps })
      edit('Cut to the beat', p => { p.comps[k.id] = k; p.order.push(k.id) })
      openComp(k.id); toast(`Cut to ${Math.round(b.bpm)} BPM: ${k.layers.length - 1} cuts.`); shut()
    } catch (e) { fail(e) } finally { setBusy(false); set({ busy: null }) }
  }
  return <Sheet title="Cut to the beat" back foot={<button className="c-b pri" disabled={!song || busy || !pick.some(id => id !== song)} onClick={run}><Music2 size={15} />Make the edit</button>}>
    <p className="c-lead">Pick a song and the clips to use. A new cut lands on the beat, and the edit opens as a new comp. Runs on your device, no credits.</p>
    <div className="ai-field"><label>Song</label>
      {songs.length ? <ul className="ai-src">{songs.map(a => <li key={a.id}><button className={cx(song === a.id && 'on')} onClick={() => setSong(a.id)}><Music2 size={15} /><span>{a.name}</span><span className="dur">{clock(a.dur)}</span></button></li>)}</ul> : null}
      <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => add('audio/*,.mp3,.m4a,.wav,.ogg,.flac')}><Music2 size={14} />Add a song</button></div>
    <div className="ai-field"><label>Clips <span style={{ fontWeight: 400 }}>({pick.filter(id => id !== song).length} picked)</span></label>
      <div className="ai-chips">{clips.filter(a => a.id !== song).map(a => <button key={a.id} className={cx(pick.includes(a.id) && 'on')} onClick={() => setPick(p => p.includes(a.id) ? p.filter(x => x !== a.id) : [...p, a.id])}>{a.name}</button>)}</div>
      <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => add('video/*,image/*,.mkv,.mov')}><Scissors size={14} />Add clips</button></div>
    <div className="ai-field"><label>Cut every</label><div className="ai-seg">{[[1, 'Beat'], [2, '2 beats'], [4, 'Bar']].map(([n, t]) => <button key={n} className={cx(every === n && 'on')} onClick={() => setEvery(n as number)}>{t}</button>)}</div></div>
  </Sheet>
}

/** The selected photo or video layer, if it can be cut out. */
const cuttable = (): { l: Layer; a: Asset } | null => { const s = get(), l = comp().layers.find(x => s.sel.includes(x.id) && (x.type === 'video' || x.type === 'image') && x.asset); const a = l?.asset ? s.project.assets[l.asset] : undefined; return l && a ? { l, a } : null }

function Cutout() {
  useS(s => s.project); useS(s => s.sel); const target = cuttable()
  const [prog, setProg] = useState<[number, number] | null>(null), stop = useRef(false), [err, setErr] = useState('')
  const has = !!target?.l.matte
  const remove = async (): Promise<boolean> => {
    const t = cuttable(); if (!t) return false
    setErr(''); stop.current = false; setProg([0, 1])
    try {
      const f = await makeMask(t.a, (d, n) => setProg([d, n]), () => stop.current)
      const [id] = await importMedia([f], false)
      const m = id && get().project.assets[id]
      if (!m) throw new Error('The cutout couldn’t be added.')
      editComp('Remove background', c => { const l = c.layers.find(x => x.id === t.l.id); if (l) attachMask(c, l, t.a, m) })
      return true
    } catch (e) { if ((e as Error).message !== 'cancelled') setErr(e instanceof Error ? e.message : String(e)); return false } finally { setProg(null) }
  }
  const behind = async () => {
    let t = cuttable(); if (!t) return
    if (!t.l.matte && !(await remove())) return
    t = cuttable(); if (!t) return
    const look = TEXT_PRESETS.find(p => p.id === 'title')!
    await loadFont(look.font, look.weight, false)
    let textId = ''
    editComp('Text behind subject', c => {
      const l = c.layers.find(x => x.id === t!.l.id)!, top = subjectInFront(c, l, uid('l')); if (!top) return
      const txt = mkLayer('text', c, { name: 'Text behind', in: l.in, start: l.in, out: l.out })
      txt.text!.text = 'TEXT'; stylize(txt, look); txt.text!.animIn = 'Rise'; txt.p.size = pr(Math.round(Math.min(c.w, c.h) / 3.2))
      c.layers.splice(c.layers.findIndex(x => x.id === l.id), 0, txt)   // between the cut-out copy and the full clip
      textId = txt.id
    })
    if (textId) { set({ sel: [textId] }); toast('Change “TEXT” to your words. It sits behind the subject.'); shut(); void usedFonts() }
  }
  const undo = () => editComp('Remove cutout', c => { const l = c.layers.find(x => x.id === target!.l.id); if (!l?.matte) return; const mid = l.matte.layer; l.matte = undefined; if (!c.layers.some(x => x.id !== l.id && x.matte?.layer === mid)) c.layers = c.layers.filter(x => x.id !== mid) })
  if (prog) return <Sheet title="Removing background" back foot={<button className="c-b" onClick={() => { stop.current = true }}>Cancel</button>}>
    <div className="ai-prog"><div className="ai-spin" /><p>{prog[1] > 1 ? `Frame ${prog[0]} of ${prog[1]}` : 'Working…'}</p><div className="pbar" style={{ width: '100%' }}><i style={{ width: `${prog[0] / prog[1] * 100}%` }} /></div><p className="c-note">This runs on your device, so it's free and private. Long clips take a while.</p></div></Sheet>
  return <Sheet title="Remove background" back>
    {!target ? <p className="c-lead">Select a video or photo on the timeline first, then come back here.</p> : <>
      <p className="c-lead">Cut out the main subject of <b>{target.l.name}</b>. It runs on your device: free, private, no credits.</p>
      <div className="ai-cards">
        <button className="ai-card" onClick={() => void remove().then(ok => { if (ok) { toast('Background removed.'); shut() } })} disabled={has}><UserRoundX size={20} /><span><b>{has ? 'Background removed' : 'Remove background'}</b><small>Everything except the subject becomes see-through</small></span></button>
        <button className="ai-card" onClick={() => void behind()}><Type size={20} /><span><b>Text behind subject</b><small>Big words that sit behind the person</small></span></button>
        {has && <button className="ai-card" onClick={undo}><Sparkles size={20} /><span><b>Bring the background back</b><small>Undo the cutout on this clip</small></span></button>}
      </div>
      <p className="c-note">Works best on one clear subject: a person, a character, a product. Busy scenes cut out less cleanly.</p>
    </>}
    {err && <p className="ai-err">{err}</p>}
  </Sheet>
}

export function Tools() {
  const open = ui(s => s.open), panel = ui(s => s.panel), ready = useAI(s => s.ready)
  if (!open || !ready) return null
  if (panel === 'settings') return <KeySetup onDone={() => go('home')} onClose={shut} />
  if (panel === 'captions') return <Captions />
  if (panel === 'beat') return <Beat />
  if (panel === 'cutout') return <Cutout />
  return <Home />
}
