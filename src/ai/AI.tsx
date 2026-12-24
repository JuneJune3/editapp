import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Check, Clock, Download, Film, Key, Link2, Scissors, Sparkles, X } from 'lucide-react'
import { cx } from '../ui/bits'
import { edit, fail, get, importMedia, loadProject, openComp, set, toast, useS } from '../ui/store'
import { mkProject } from '../core/factory'
import { openNew } from '../ui/library'
import { desktop } from '../ui/platform'
import type { Asset } from '../core/types'
import { currentKey, DEFAULT_MODEL, forgetAIKey, hasKey, KEY_PAGE, PROVIDER_NAME, saveAIKey, useAI, type AIProvider } from './key'
import { MAX_AUDIO_SEC } from './wav'
import { refreshCredits, useCredits } from './builtin'
import { useAcc } from '../cloud/supa'
import { openPanel } from '../cloud/Cloud'
import { findHighlights, testKey, type Highlight } from './providers'
import { Score } from './score'
import { buildClips } from './clips'
import { brandLayers, loadBrand } from './brand'
import { facesIn } from './follow'
import type { Spot } from './track'
import { TEXT_PRESETS } from '../core/textPresets'
import { loadFont } from '../ui/persist'
import { addClips } from './myclips'
import { openClips, Planner } from './ClipsTab'
import { makeFiles } from './posting'
import { cancelLink, fetchLink, linkSupported, looksLikeLink, parseTime, type LinkProgress } from './link'
import './ai.css'

const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openAIClips = () => ui.setState({ open: true })
const shut = () => ui.setState({ open: false })

/** From the home screen: start a fresh vertical project and open the clip finder. */
export function startClipping() {
  const cur = get().project
  const empty = get().view === 'home' && Object.keys(cur.assets).length === 0
  if (!empty) {
    const p = mkProject('AI clips', { name: 'Main', w: 1080, h: 1920, fps: 30, dur: 0.5, work: [0, 0.5], auto: true })
    openNew(p)
  }
  set({ pps: 60 })
  openAIClips()
}

function Sheet({ title, children, foot, close = shut }: { title: string; children: React.ReactNode; foot?: React.ReactNode; close?: () => void }) {
  const box = useRef<HTMLDivElement>(null), shut = close
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [])
  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) shut() }}>
    <div className="c-sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} onKeyDown={e => e.stopPropagation()}>
      <header><h2>{title}</h2><button className="x" aria-label="Close" onClick={shut}><X size={18} /></button></header>
      <div className="c-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </div></div>
}

/** One line saying how many free AI credits are left, when the built-in AI is in use. */
export function CreditsLine() {
  const prov = useAI(s => s.provider), c = useCredits(s => s.c), who = useAcc(s => s.me)
  useEffect(() => { if (prov === 'builtin' && who) void refreshCredits() }, [prov, who])
  if (prov !== 'builtin') return <p className="ai-credits">Using your own {PROVIDER_NAME[prov]} key.</p>
  if (!who) return <p className="ai-credits">Sign in to get free AI credits every day.</p>
  if (!c) return null
  return <p className="ai-credits"><Sparkles size={13} /><b>{c.daily + c.earned}</b> AI credits left · {c.daily} of {c.per_day} free today{c.earned ? ` · ${c.earned} earned` : ''}</p>
}

/** Pick which AI does the work: EditApp's own (free credits) or your own key. */
export function KeySetup({ onDone, onClose }: { onDone: () => void; onClose?: () => void }) {
  const cur = useAI(), who = useAcc(s => s.me)
  const [provider, setProvider] = useState<AIProvider>(cur.provider)
  const [key, setKey] = useState(cur.key)
  const [model, setModel] = useState(cur.provider === 'builtin' ? DEFAULT_MODEL.gemini : cur.model)
  const [busy, setBusy] = useState(false)
  const own = provider !== 'builtin'
  const save = async (test: boolean) => {
    setBusy(true)
    try {
      await saveAIKey(provider, key, model)
      if (test) { await testKey(currentKey()); toast(own ? 'Key works.' : 'EditApp AI is ready.') }
      onDone()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <Sheet title="Choose your AI" close={onClose} foot={<>
    {own && cur.key && <button className="c-b bad" onClick={async () => { await forgetAIKey(); setKey(''); setProvider('builtin'); toast('Key removed from this device.') }}>Remove key</button>}
    {own && <button className="c-b" disabled={busy || !key.trim()} onClick={() => save(true)}>Test</button>}
    {!own && !who ? <button className="c-b pri" onClick={() => openPanel('signin')}>Sign in for free credits</button>
      : <button className="c-b pri" disabled={busy || (own && !key.trim())} onClick={() => save(false)}>Use {PROVIDER_NAME[provider]}</button>}</>}>
    <div className="ai-choose" role="radiogroup" aria-label="Which AI">
      <button role="radio" aria-checked={provider === 'builtin'} className={cx(provider === 'builtin' && 'on')} onClick={() => setProvider('builtin')}>
        <b><Sparkles size={15} />EditApp AI</b><span>Free credits every day. Just sign in, no key needed.</span></button>
      <button role="radio" aria-checked={provider === 'gemini'} className={cx(provider === 'gemini' && 'on')} onClick={() => { setProvider('gemini'); setModel(DEFAULT_MODEL.gemini) }}>
        <b><Key size={15} />Your Gemini key</b><span>No limits from us. Gemini has a free tier, no card.</span></button>
      <button role="radio" aria-checked={provider === 'openai'} className={cx(provider === 'openai' && 'on')} onClick={() => { setProvider('openai'); setModel(DEFAULT_MODEL.openai) }}>
        <b><Key size={15} />Your OpenAI key</b><span>Charged to your OpenAI account.</span></button>
    </div>
    {!own ? <><p className="c-note">You get {30} credits a day. A minute of video costs 1 credit to listen to, and picking clips costs 1. Credits you earn from your templates never run out.</p>{who && <CreditsLine />}</> : <>
      <div className="ai-field">
        <label htmlFor="ai-key">{PROVIDER_NAME[provider]} API key</label>
        <input id="ai-key" className="c-in" type="password" autoComplete="off" spellCheck={false} placeholder="Paste your key" value={key} onChange={e => setKey(e.target.value)} />
      </div>
      <div className="ai-field">
        <label htmlFor="ai-model">Model <span style={{ fontWeight: 400 }}>(change only if you know the name)</span></label>
        <input id="ai-model" className="c-in" spellCheck={false} value={model} onChange={e => setModel(e.target.value)} />
      </div>
      <p className="ai-key-note"><Key size={15} />The key stays on this device. It's never saved in a project, shared with co-editors, or sent anywhere but to {PROVIDER_NAME[provider]}. <a href={KEY_PAGE[provider as 'gemini' | 'openai']} target="_blank" rel="noreferrer">Get a key</a></p>
    </>}
  </Sheet>
}

type Stage = { kind: 'idle' } | { kind: 'run'; text: string } | { kind: 'done'; clips: Highlight[]; pick: boolean[] }

function Finder() {
  const assets = useS(s => s.project.assets)
  const vids = Object.values(assets).filter(a => a.kind === 'video') as Asset[]
  const sel = useS(s => s.sel)
  const firstFromSel = () => { const l = get().project.comps[get().comp]?.layers.find(x => sel.includes(x.id)); return l?.asset && assets[l.asset]?.kind === 'video' ? l.asset : null }
  const [src, setSrc] = useState<string | null>(firstFromSel() ?? vids[0]?.id ?? null)
  const [count, setCount] = useState(5)
  const [len, setLen] = useState<[number, number]>([15, 45])
  const [want, setWant] = useState('')
  const [vertical, setVertical] = useState(true)
  const [captions, setCaptions] = useState(true), [follow, setFollow] = useState(true)
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [err, setErr] = useState('')
  const [schedule, setSchedule] = useState(true)
  const [keep, setKeep] = useState(true), [times, setTimes] = useState<string[]>([])

  const [link, setLink] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [quality, setQuality] = useState(1080)
  const [dl, setDl] = useState<LinkProgress | null>(null)
  const a = src ? (assets[src] as Asset) : null
  const tooLong = a && a.dur > MAX_AUDIO_SEC

  const add = async () => {
    try { const ids = await importMedia(undefined, false); const v = ids.map(i => get().project.assets[i]).find(x => x?.kind === 'video'); if (v) setSrc(v.id) } catch (e) { fail(e) }
  }
  const grab = async () => {
    const f = parseTime(from), t = parseTime(to)
    if (Number.isNaN(f) || Number.isNaN(t)) return setErr('Write times like 12:30 or 1:02:00.')
    if (f != null && t != null && t <= f) return setErr('The end time should come after the start.')
    setErr(''); setDl({ text: 'Starting…' })
    try { const id = await fetchLink(link, f != null || t != null ? [f ?? 0, t ?? 24 * 3600] : null, quality, setDl); setSrc(id); setLink(''); toast('Video downloaded. Now find the clips.') }
    catch (e) { if ((e as Error).message !== 'cancelled') setErr(e instanceof Error ? e.message : String(e)) } finally { setDl(null) }
  }
  const run = async () => {
    if (!a) return
    setErr(''); setStage({ kind: 'run', text: 'Reading the audio…' })
    try {
      const clips = await findHighlights(currentKey(), a, { count, minSec: len[0], maxSec: len[1], want: want.trim() }, t => setStage({ kind: 'run', text: t }))
      setStage({ kind: 'done', clips: clips.some(c => c.score) ? [...clips].sort((x, y) => (y.score ?? 0) - (x.score ?? 0)) : clips, pick: clips.map(() => true) })
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStage({ kind: 'idle' }) }
  }
  const make = async () => {
    if (stage.kind !== 'done' || !src || !a) return
    const back = stage
    const chosen = stage.clips.filter((_, i) => stage.pick[i])
    if (!chosen.length) return toast('Pick at least one clip.')
    try {
      let ids: string[] = []; const spots: (Spot[] | null)[] = [], brand = await loadBrand()
      if (vertical && follow && a.w / a.h > .6) for (const [i, h] of chosen.entries()) {
        setStage({ kind: 'run', text: `Following the speaker${chosen.length > 1 ? `, clip ${i + 1} of ${chosen.length}` : ''}…` })
        // no face, or a device that can't look for one: the clip stays centered, as before
        spots.push(await facesIn(a, h.start, Math.min(h.end, h.start + 90)).then(p => p[0]?.seen > .3 ? p[0].spots : null).catch(() => null))
      }
      const look = brand.look ? TEXT_PRESETS.find(p => p.id === brand.look) : undefined; if (look) await loadFont(look.font, look.weight, false); const extra = await brandLayers(brand)
      edit('Add AI clips', p => { ids = buildClips(p, src, chosen, { vertical, captions, follow: spots, lit: { mode: 'pop', color: brand.colors[0] ?? [1, .85, .15] }, look, extra: extra ? c => extra(p, c) : undefined, fps: a?.fps && a.fps <= 60 ? Math.round(a.fps) : 30 }) })
      if (ids[0]) openComp(ids[0])
      shut()
      if (!keep || !ids.length) return toast(`Added ${ids.length} clip${ids.length === 1 ? '' : 's'} as new comps.`)
      const p = get().project
      const saved = addClips(ids.map((id, i) => ({ comp: id, project: get().lib ?? undefined, from: p.name, score: chosen[i].score, why: chosen[i].reason, title: chosen[i].title.slice(0, 100), caption: chosen[i].caption || chosen[i].title, w: p.comps[id].w, h: p.comps[id].h, dur: p.comps[id].dur, at: schedule ? times[i] : undefined })))
      void makeFiles(saved); setTimeout(() => openClips(schedule ? 'plan' : 'all'), 300)
    } catch (e) { fail(e); setStage(back) }
  }

  if (dl) return <Sheet title="Getting the video" foot={<button className="c-b" onClick={() => void cancelLink()}>Cancel</button>}><div className="ai-prog"><div className="ai-spin" /><p>{dl.text}{dl.pct != null && dl.pct > 0 ? ` ${Math.round(dl.pct)}%` : ''}</p>
    {(dl.pct != null || dl.total) && <div className="pbar" style={{ width: '100%' }}><i style={{ width: `${dl.total ? (dl.done ?? 0) / dl.total * 100 : dl.pct ?? 0}%` }} /></div>}
    <p className="c-note">{dl.eta ? `About ${typeof dl.eta === 'number' ? fmtDur(dl.eta) : dl.eta} left. ` : ''}Long streams take a while. It downloads straight to this device.</p></div></Sheet>

  if (stage.kind === 'run') return <Sheet title="Finding clips"><div className="ai-prog"><div className="ai-spin" /><p>{stage.text}</p><p className="c-note">This can take a minute on a long video.</p></div></Sheet>

  if (stage.kind === 'done') return <Sheet title="Clips found" foot={<><button className="c-b" onClick={() => setStage({ kind: 'idle' })}>Back</button><button className="c-b pri" onClick={() => void make()}><Scissors size={15} />Create selected</button></>}>
    <p className="c-lead">Each becomes its own vertical comp you can tweak and export. Untick any you don't want.</p>
    <ul className="ai-clips">{stage.clips.map((c, i) => <li key={i} className={cx(!stage.pick[i] && 'off')} onClick={() => setStage(s => s.kind === 'done' ? { ...s, pick: s.pick.map((p, j) => j === i ? !p : p) } : s)}>
      <input type="checkbox" checked={stage.pick[i]} readOnly aria-label={c.title} />
      {c.score ? <Score n={c.score} /> : null}<div><b>{c.title}</b>{c.reason && c.score ? <span>{c.reason}</span> : c.caption ? <span>{c.caption}</span> : c.reason ? <span>{c.reason}</span> : null}</div>
      <span className="tm">{fmtRange(c.start, c.end)}</span>
    </li>)}</ul>
    <div className="ai-mini" style={{ marginTop: 4 }}><label><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /><Film size={14} />Save them to My clips</label>
      {keep && <label><input type="checkbox" checked={schedule} onChange={e => setSchedule(e.target.checked)} /><Clock size={14} />Plan when they post</label>}</div>
    {keep && schedule && <Planner titles={stage.clips.filter((_, i) => stage.pick[i]).map(c => c.title)} onTimes={setTimes} />}
  </Sheet>

  return <Sheet title="Find clips with AI" foot={<button className="c-b pri" disabled={!a || !!tooLong} onClick={run}><Sparkles size={15} />Find clips</button>}>
    {!vids.length ? <>
      <p className="c-lead">Pick a long video and the AI will suggest the best short moments to cut.</p>
      <button className="c-b" onClick={add}><Film size={15} />Add a video</button>
      {linkSupported() && <div className="ai-field ai-link"><label htmlFor="ai-url"><Link2 size={14} />Or paste a YouTube or Twitch link</label>
      <div className="ai-row"><input id="ai-url" className="c-in" style={{ flex: 1 }} placeholder="https://youtube.com/watch?v=…" value={link} onChange={e => setLink(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && looksLikeLink(link)) void grab() }} />
        <button className="c-b pri" disabled={!looksLikeLink(link)} onClick={() => void grab()}><Download size={15} />Get it</button></div>
      {looksLikeLink(link) && <div className="ai-row ai-range"><span>Only part of it?</span><input className="c-in" placeholder="from 0:00" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" /><input className="c-in" placeholder="to end" value={to} onChange={e => setTo(e.target.value)} aria-label="To" />
        <select className="c-in" value={quality} onChange={e => setQuality(+e.target.value)} aria-label="Quality">{[480, 720, 1080].map(q => <option key={q} value={q}>{q}p</option>)}</select></div>}
    </div>}
    </> : <>
      <div className="ai-field"><label>Video</label>
        <ul className="ai-src">{vids.map(v => <li key={v.id}><button className={cx(src === v.id && 'on')} onClick={() => setSrc(v.id)}><Film size={15} /><span>{v.name}</span><span className="dur">{fmtDur(v.dur)}</span></button></li>)}</ul>
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={add}><Film size={14} />Add another</button>
      </div>
      {linkSupported() && <div className="ai-field ai-link"><label htmlFor="ai-url"><Link2 size={14} />Or paste a YouTube or Twitch link</label>
      <div className="ai-row"><input id="ai-url" className="c-in" style={{ flex: 1 }} placeholder="https://youtube.com/watch?v=…" value={link} onChange={e => setLink(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && looksLikeLink(link)) void grab() }} />
        <button className="c-b pri" disabled={!looksLikeLink(link)} onClick={() => void grab()}><Download size={15} />Get it</button></div>
      {looksLikeLink(link) && <div className="ai-row ai-range"><span>Only part of it?</span><input className="c-in" placeholder="from 0:00" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" /><input className="c-in" placeholder="to end" value={to} onChange={e => setTo(e.target.value)} aria-label="To" />
        <select className="c-in" value={quality} onChange={e => setQuality(+e.target.value)} aria-label="Quality">{[480, 720, 1080].map(q => <option key={q} value={q}>{q}p</option>)}</select></div>}
    </div>}
      {tooLong && <p className="ai-err">That video is over {Math.round(MAX_AUDIO_SEC / 3600)} hours — too long to send at once. Trim it first.</p>}
      <div className="ai-field"><label>What are you after? <span style={{ fontWeight: 400 }}>(optional)</span></label>
        <input className="c-in" placeholder="e.g. funny bits, strong advice, big reveals" value={want} onChange={e => setWant(e.target.value)} />
      </div>
      <div className="ai-row">
        <div className="ai-field" style={{ flex: 1 }}><label>How many</label>
          <select className="c-in" value={count} onChange={e => setCount(+e.target.value)}>{[3, 5, 8, 10].map(n => <option key={n} value={n}>{n} clips</option>)}</select></div>
        <div className="ai-field" style={{ flex: 1 }}><label>Length</label>
          <select className="c-in" value={len.join('-')} onChange={e => setLen(e.target.value.split('-').map(Number) as [number, number])}>
            <option value="10-30">10–30s</option><option value="15-45">15–45s</option><option value="30-60">30–60s</option></select></div>
      </div>
      <div className="ai-mini">
        <label><input type="checkbox" checked={vertical} onChange={e => setVertical(e.target.checked)} />Vertical 9:16</label>
        {vertical && <label title="The picture slides so the person talking stays in the middle"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} />Follow the speaker</label>}
        <label><input type="checkbox" checked={captions} onChange={e => setCaptions(e.target.checked)} />Auto captions</label>
      </div>
    </>}
    {err && <p className="ai-err">{err}</p>}
    <CreditsLine />
    <p className="c-note"><a href="#" style={{ color: 'var(--ac2)' }} onClick={e => { e.preventDefault(); keyGate.setState({ edit: true }) }}>Change AI</a></p>
  </Sheet>
}

/** Small flag so "Change key" can force the key screen even when a key exists. */
const keyGate = create<{ edit: boolean }>(() => ({ edit: false }))

export function AIClips() {
  const open = ui(s => s.open)
  const ready = useAI(s => s.ready)
  const editKey = keyGate(s => s.edit)
  useEffect(() => { if (!open) keyGate.setState({ edit: false }) }, [open])
  if (!open || !ready) return null
  if (!hasKey() || editKey) return <KeySetup onDone={() => keyGate.setState({ edit: false })} />
  return <Finder />
}

const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
const clock = (s: number) => `${Math.floor(s / 60)}:${two(s % 60)}`
const fmtRange = (a: number, b: number) => `${clock(a)}–${clock(b)}`
const fmtDur = (s: number) => s >= 60 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.round(s)}s`
void Check
