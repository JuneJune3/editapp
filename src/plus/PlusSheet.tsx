import { useEffect, useState } from 'react'
import { Check, Lock, Sparkles, Type, WandSparkles, Zap } from 'lucide-react'
import { getPlus, hasPlus, loadPlus, money, plansOf, usePlus, type Every } from '../account/plus'
import { useProfile } from '../account/profile'
import { openSignIn, Sheet } from '../cloud/Cloud'
import { useNet } from '../cloud/net'
import { useAcc } from '../cloud/supa'
import { cx } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { usePlusAsk, type Ask } from './gate'
import { PLUS_ANIMS, PLUS_EFFECTS } from './list'
import { syncPlus, usePlusState } from './pack'
import { PLUS_LOOKS, PLUS_PRESETS, PLUS_TRANSITIONS } from './ready'
import './plus.css'

const shut = () => usePlusAsk.setState({ ask: null })
/** Marks what comes with Plus. Gone once you have it. */
export const PlusTag = () => usePlusState(s => s.s) === 'on' ? null : <i className="plus-tag" role="img" aria-label="Comes with Plus" title="Comes with EditApp Plus"><Zap size={9} fill="currentColor" /></i>
/** In the settings of a Plus effect that can't be drawn here. */
export function NotShown() {
  const s = usePlusState(x => x.s); if (s === 'on' || s === 'wait') return null
  return <p className="plus-off"><Lock size={13} />This comes with EditApp Plus, so it isn’t showing. <button className="c-link" onClick={() => usePlusAsk.setState({ ask: { what: 'look', name: '' } })}>See Plus</button></p>
}
/** On a template made with Plus effects. */
export function UsesPlus() {
  const s = usePlusState(x => x.s); if (s === 'on') return null
  return <p className="plus-off" style={{ padding: 0 }}><Lock size={13} />It uses Plus effects. They don’t show without EditApp Plus. <button className="c-link" onClick={() => usePlusAsk.setState({ ask: { what: 'look', name: '' } })}>See Plus</button></p>
}
/** Someone who tipped enough pays less for Plus. */
export const useLess = () => { const tips = usePlus(s => s.tips), given = useProfile(s => s.p?.tipped ?? 0); return tips && given >= tips.off_from ? tips.off : 0 }

/** Weekly, monthly or yearly. */
export function PlanPick({ v, on }: { v: Every; on: (e: Every) => void }) {
  const offer = usePlus(s => s.offer), less = useLess(); if (!offer) return null; const all = plansOf(offer), cut = (c: number) => Math.round(c * (1 - less / 100))
  return <div className="plus-plans" role="radiogroup" aria-label="How often you pay">{all.map(p => <button key={p.every} role="radio" aria-checked={v === p.every} className={cx(v === p.every && 'on')} onClick={() => on(p.every)}>
    <span>{p.name}{p.save > 4 && <em>Save {p.save}%</em>}</span><b>{less > 0 && <s>{money(p.cents)}</s>}{money(cut(p.cents))}</b><small>{p.every === 'year' ? `${money(Math.round(cut(p.cents) / 12))} a month, paid yearly` : `every ${p.every}`}</small></button>)}</div>
}
export function Gets() {
  const o = usePlus(s => s.offer)
  return <ul className="plus-gets">
    <li><WandSparkles size={16} /><span>{PLUS_EFFECTS.length} Plus effects, like Shatter, Fire Aura and Liquid Metal</span></li>
    <li><Sparkles size={16} /><span>{PLUS_TRANSITIONS.length} transitions and {PLUS_PRESETS.length} animations made with them</span></li>
    <li><Type size={16} /><span>{PLUS_LOOKS.length} text looks and {PLUS_ANIMS.length} text animations</span></li>
    <li><Zap size={16} /><span>{o?.sale ? `The AI, with ${o.credits} credits every day` : `${o?.credits ?? 100} AI credits every day`}</span></li>
    <li className="free"><Check size={16} /><span>All the other effects and tools stay free</span></li>
  </ul>
}

const TITLE: Record<Ask['what'], (n: string) => string> = { effect: n => `${n} needs Plus`, transition: n => `${n} needs Plus`, animation: n => `${n} needs Plus`, 'text look': n => `${n} needs Plus`, 'text animation': n => `${n} needs Plus`, AI: n => `${n} needs Plus`, export: () => 'Some effects won’t be in the video', look: () => 'EditApp Plus' }
/** What someone sees the moment they reach for a Plus effect without having Plus. */
function Page({ ask }: { ask: Ask }) {
  const who = useAcc(s => s.me), { offer, plan } = usePlus(), s = usePlusState(x => x.s), on = useNet(x => x.on), [every, setEvery] = useState<Every>('month'), [busy, setBusy] = useState(false), [asked, setAsked] = useState(false)
  useEffect(() => { void loadPlus().catch(() => {}).finally(() => setAsked(true)) }, [who?.id])
  // it arrived: get out of the way
  useEffect(() => { if (s === 'on' && ask.what !== 'export') { shut(); if (ask.what !== 'look') toast('Plus is on. Tap it again to use it.') } }, [s])
  const have = plan?.status === 'active' || !!plan?.gift, late = plan?.status === 'late', sale = !!offer?.sale
  const buy = async () => { setBusy(true); try { await getPlus({ every, done: async () => { await loadPlus(); if (!hasPlus()) return false; await syncPlus(true); return true } }) } catch (e) { fail(e) } finally { setBusy(false) } }
  const retry = async () => { setBusy(true); await syncPlus(true); setBusy(false); if (usePlusState.getState().s !== 'on') toast('Still couldn’t get them. Check your internet and try again.', true) }
  const no = <button className="c-b" onClick={() => { const g = ask.go; shut(); g?.() }}>{ask.go ? 'Export without them' : sale || !asked ? 'Not now' : 'OK'}</button>
  return <Sheet title={TITLE[ask.what](ask.name)} onClose={shut} foot={<>{no}{have ? <button className="c-b pri" disabled={busy} onClick={() => void retry()}>{busy ? 'Trying…' : 'Try again'}</button> : late ? <button className="c-b pri" disabled={busy} onClick={() => void buy()}>Update card</button> : !who ? <button className="c-b pri" onClick={() => { shut(); openSignIn() }}>Sign in</button> : sale && <button className="c-b pri" disabled={busy} onClick={() => void buy()}><Zap size={15} />{busy ? 'Opening…' : 'Get Plus'}</button>}</>}>
    {ask.img && <div className="plus-pic"><img src={`./fx/${ask.img}.jpg`} alt="" /><Lock size={18} /></div>}
    {ask.what === 'export' ? <p className="plus-err" role="alert"><Lock size={15} /><span>This project uses {ask.name}. Without EditApp Plus {ask.name.includes(' and ') ? 'they’re' : 'it’s'} left out.</span></p>
      : ask.what !== 'look' && <p className="plus-err" role="alert"><Lock size={15} /><span>{have ? 'You have Plus, but its effects couldn’t be loaded.' : late ? 'Your last payment didn’t go through, so Plus is paused.' : `You can’t use this ${ask.what === 'AI' ? 'yet' : ask.what} without EditApp Plus.`.replace('this yet without', 'this without')}</span></p>}
    {!have && !late && <><Gets />
      {sale ? <PlanPick v={every} on={setEvery} /> : asked && <p className="c-note">{!on ? 'You’re offline. Connect to see the plans.' : who ? 'Plus isn’t on sale yet. You’ll be able to get it right here.' : 'Plus isn’t on sale yet. Already have it? Sign in.'}</p>}
      {sale && <p className="c-note">It renews by itself until you cancel. Cancel any time from your account.</p>}</>}
  </Sheet>
}
export function PlusSheet() { const ask = usePlusAsk(s => s.ask); return ask ? <Page key={ask.what + ask.name} ask={ask} /> : null }
