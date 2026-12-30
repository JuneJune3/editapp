import { useEffect, useRef, useState } from 'react'
import { Check, Lock, X } from 'lucide-react'
import { getPlus, hasPlus, loadPlus, money, paidPlus, plansOf, startTrial, trialEnds, usePlus, type Every } from '../account/plus'
import { useProfile } from '../account/profile'
import { openSignIn } from '../cloud/Cloud'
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
export const PlusTag = () =>
  usePlusState(s => s.s) === 'on' ? null : (
    <i className="plus-tag" role="img" aria-label="Comes with Plus" title="Comes with EditApp Plus">
      Plus
    </i>
  )
/** In the settings of a Plus effect that can't be drawn here. */
export function NotShown() {
  const s = usePlusState(x => x.s)
  if (s === 'on' || s === 'wait') return null
  return (
    <p className="plus-off">
      <Lock size={13} />
      This comes with EditApp Plus, so it isn’t showing.{' '}
      <button className="c-link" onClick={() => usePlusAsk.setState({ ask: { what: 'look', name: '' } })}>
        See Plus
      </button>
    </p>
  )
}
/** On a template made with Plus effects. */
export function UsesPlus() {
  const s = usePlusState(x => x.s)
  if (s === 'on') return null
  return (
    <p className="plus-off" style={{ padding: 0 }}>
      <Lock size={13} />
      It uses Plus effects. They don’t show without EditApp Plus.{' '}
      <button className="c-link" onClick={() => usePlusAsk.setState({ ask: { what: 'look', name: '' } })}>
        See Plus
      </button>
    </p>
  )
}
/** Someone who tipped enough pays less for Plus. */
export const useLess = () => {
  const tips = usePlus(s => s.tips),
    given = useProfile(s => s.p?.tipped ?? 0)
  return tips && given >= tips.off_from ? tips.off : 0
}

/** Weekly, monthly or yearly, the longest first. */
export function PlanPick({ v, on }: { v: Every; on: (e: Every) => void }) {
  const offer = usePlus(s => s.offer),
    less = useLess()
  if (!offer) return null
  const all = plansOf(offer).reverse(),
    cut = (c: number) => Math.round(c * (1 - less / 100))
  return (
    <div className="plus-plans" role="radiogroup" aria-label="How often you pay">
      {all.map(p => (
        <button
          key={p.every}
          type="button"
          role="radio"
          aria-checked={v === p.every}
          className={cx(v === p.every && 'on')}
          onClick={() => on(p.every)}
        >
          <i />
          <span>
            <b>
              {p.name}
              {p.save > 4 && <em>Save {p.save}%</em>}
            </b>
            {p.every === 'year' && <small>{money(Math.round(cut(p.cents) / 12))} a month</small>}
          </span>
          <span className="pr">
            {less > 0 && <s>{money(p.cents)}</s>}
            <b>{money(cut(p.cents))}</b>
            <small>a {p.every}</small>
          </span>
        </button>
      ))}
    </div>
  )
}
export function Gets({ trial }: { trial?: boolean }) {
  const o = usePlus(s => s.offer),
    one = (b: string, t: string) => (
      <li>
        <Check size={15} />
        <span>
          <b>{b}</b> {t}
        </span>
      </li>
    )
  return (
    <ul className="plus-gets">
      {one(`${PLUS_EFFECTS.length} effects`, 'made for Plus')}
      {one(`${PLUS_TRANSITIONS.length} transitions`, `and ${PLUS_PRESETS.length} animations`)}
      {one(`${PLUS_LOOKS.length} text looks`, `and ${PLUS_ANIMS.length} text animations`)}
      {one(`${trial ? 30 : (o?.credits ?? 100)} AI credits`, o?.sale ? 'a day for the AI tools' : 'every day')}
      {one('Beta updates', 'before everyone else')}
    </ul>
  )
}
/** A Plus effect at work: the moving preview, over its picture until it has loaded. */
export function Moving({ id, className }: { id: string; className?: string }) {
  const v = useRef<HTMLVideoElement>(null),
    still = matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    void v.current?.play().catch(() => {})
  }, [id])
  return (
    <video
      ref={v}
      key={id}
      className={className}
      src={`./fx/${id}.mp4`}
      poster={`./fx/${id}.jpg`}
      muted
      loop
      playsInline
      autoPlay={!still}
      controls={false}
      preload="auto"
      aria-hidden="true"
    />
  )
}

const SHOW = [
  'x-shatter',
  'x-aura',
  'x-chrome',
  'tp-ring',
  'x-holo',
  'x-rain',
  'x-dust',
  'tp-page',
  'x-paint',
  'x-warp',
  'x-water',
  'tl-x-fire',
]
const NAME: Partial<Record<string, string>> = Object.fromEntries([
  ...PLUS_EFFECTS.map(e => [e.type, e.name]),
  ...PLUS_TRANSITIONS.map(t => [t.id, t.name]),
  ...PLUS_LOOKS.map(l => ['tl-' + l.id, l.name]),
])
/** What someone sees the moment they reach for a Plus effect without having Plus. */
function Page({ ask }: { ask: Ask }) {
  const who = useAcc(s => s.me),
    { offer, plan, trial } = usePlus(),
    less = useLess(),
    s = usePlusState(x => x.s),
    on = useNet(x => x.on),
    [every, setEvery] = useState<Every>('month'),
    [busy, setBusy] = useState(false),
    [asked, setAsked] = useState(false),
    [see, setSee] = useState(ask.img ?? ''),
    box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void loadPlus()
      .catch(() => {})
      .finally(() => setAsked(true))
  }, [who?.id])
  useEffect(() => {
    ;(box.current?.querySelector<HTMLElement>('button.go') ?? box.current)?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        shut()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [])
  // it arrived: get out of the way
  useEffect(() => {
    if (s === 'on' && ask.what !== 'export') {
      shut()
      if (ask.what !== 'look') toast('Plus is on. Tap it again to use it.')
    }
  }, [s])
  const have = paidPlus(plan) || !!trialEnds(plan),
    over = !have && !!plan?.trial,
    late = plan?.status === 'late',
    sale = !!offer?.sale,
    all = offer ? plansOf(offer) : [],
    pick = all.find(p => p.every === every) ?? all[0]
  const buy = async () => {
    setBusy(true)
    try {
      await getPlus({
        every: pick?.every,
        done: async () => {
          await loadPlus()
          if (!hasPlus()) return false
          await syncPlus(true)
          return true
        },
      })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const free = !have && !late && !!trial?.can && trial.days > 0,
    days = trial?.days ?? 7
  const tryIt = async () => {
    setBusy(true)
    try {
      await startTrial()
      if (ask.what === 'look' || ask.what === 'AI') {
        shut()
        toast(`Plus is on for ${days} days. Have fun.`)
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const retry = async () => {
    setBusy(true)
    await syncPlus(true)
    setBusy(false)
    if (usePlusState.getState().s !== 'on') toast('Still couldn’t get them. Check your internet and try again.', true)
  }
  const why =
    ask.what === 'export' ? (
      <>
        This project uses {ask.name}. Without EditApp Plus {ask.name.includes(' and ') ? 'they’re' : 'it’s'} left out of the video.
      </>
    ) : have ? (
      'You have Plus, but its effects couldn’t be loaded.'
    ) : late ? (
      'Your last payment didn’t go through, so Plus is paused.'
    ) : ask.what === 'look' ? null : ask.what === 'AI' ? (
      <>You can’t use {ask.name === 'The AI' ? 'the AI' : ask.name} without EditApp Plus.</>
    ) : (
      <>
        You can’t use the {ask.what} {ask.name} without EditApp Plus.
      </>
    )
  const go = have ? (
    <button className="go" disabled={busy} onClick={() => void retry()}>
      {busy ? 'Trying…' : 'Try again'}
    </button>
  ) : late ? (
    <button className="go" disabled={busy} onClick={() => void buy()}>
      Update card
    </button>
  ) : free ? (
    <button
      className="go"
      disabled={busy || !on}
      onClick={() => {
        if (who) return void tryIt()
        shut()
        openSignIn()
      }}
    >
      {busy ? 'Starting…' : who ? `Try Plus free for ${days} days` : `Sign in to try it free for ${days} days`}
    </button>
  ) : !who ? (
    <button
      className="go"
      onClick={() => {
        shut()
        openSignIn()
      }}
    >
      {sale ? 'Sign in to get Plus' : 'Sign in'}
    </button>
  ) : sale && pick ? (
    <button className="go" disabled={busy} onClick={() => void buy()}>
      {busy ? 'Opening…' : `Get Plus for ${money(Math.round(pick.cents * (1 - less / 100)))} a ${pick.every}`}
    </button>
  ) : null
  const title =
    ask.what === 'export' ? 'Some effects won’t be in the video' : ask.what === 'look' ? 'EditApp Plus' : `${ask.name} needs Plus`
  return (
    <div
      className="c-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) shut()
      }}
    >
      <div
        className="c-sheet plus-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={box}
        tabIndex={-1}
        onKeyDown={e => e.stopPropagation()}
      >
        <div className="plus-hero">
          <Moving id={see || 'plus'} />
          <button className="x" aria-label="Close" onClick={shut}>
            <X size={18} />
          </button>
          {see && see !== ask.img && NAME[see] && <span className="plus-cap">{NAME[see]}</span>}
        </div>
        <div className="plus-body">
          <h2>{title}</h2>
          {why && (
            <p className="plus-err" role="alert">
              <Lock size={15} />
              <span>{why}</span>
            </p>
          )}
          {!have && !late && (
            <>
              <Gets trial={free} />
              <div className="plus-strip" role="group" aria-label="Look at a Plus effect">
                {SHOW.map(id => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={see === id}
                    aria-label={NAME[id]}
                    title={NAME[id]}
                    onClick={() => setSee(id)}
                  >
                    <img src={`./fx/${id}.jpg`} alt="" draggable={false} />
                  </button>
                ))}
              </div>
              {over && (
                <p className="plus-note">
                  Your free trial is over. Your projects are safe, and the Plus effects in them come back if you get Plus.
                </p>
              )}
              {sale ? (
                <PlanPick v={pick?.every ?? every} on={setEvery} />
              ) : (
                asked &&
                !free && (
                  <p className="plus-note">
                    {!on
                      ? 'You’re offline. Connect to see the plans.'
                      : who
                        ? 'Plus isn’t on sale yet. You’ll be able to get it right here.'
                        : 'Plus isn’t on sale yet. Already have it? Sign in.'}
                  </p>
                )
              )}
            </>
          )}
        </div>
        <div className="plus-foot">
          {go}
          {free && who && sale && pick && (
            <button className="no" disabled={busy} onClick={() => void buy()}>
              Or get Plus now for {money(Math.round(pick.cents * (1 - less / 100)))} a {pick.every}
            </button>
          )}
          <button
            className="no"
            onClick={() => {
              const g = ask.go
              shut()
              g?.()
            }}
          >
            {ask.go ? 'Export without them' : sale || free || !asked ? 'Not now' : 'OK'}
          </button>
          {free && <p>No card needed. It ends by itself and never charges you.</p>}
          {sale && !have && !late && !free && <p>Renews by itself until you cancel. All the other effects stay free.</p>}
        </div>
      </div>
    </div>
  )
}
export function PlusSheet() {
  const ask = usePlusAsk(s => s.ask)
  return ask ? <Page key={ask.what + ask.name} ask={ask} /> : null
}
