import { useEffect, useState } from 'react'
import { CloudDownload, Cpu, Sparkles } from 'lucide-react'
import { usePlus } from '../account/plus'
import { openPanel, Sheet } from '../cloud/Cloud'
import { useAcc } from '../cloud/supa'
import { askPlus } from '../plus/gate'
import { usePlusState } from '../plus/pack'
import { refreshCredits, useCredits } from './builtin'
import { allow, loadAllowed, useAllowed, useOnDevice } from './local/use'
import { getSpeech, speechReady, SPEECH_MB, useSpeech } from './local/speech'
import { useNet } from '../cloud/net'

/** Once Plus is for sale the AI comes with it. Credits someone earned still work without Plus. */
const useNeedsPlus = () => {
  const { offer, plan } = usePlus(),
    on = usePlusState(s => s.s) === 'on',
    c = useCredits(s => s.c)
  return !!offer?.sale && !on && plan?.status !== 'active' && !plan?.gift && !!c && c.daily + c.earned < 1
}
/** Remembers what the server said about this person, for when there's no connection to ask it. */
export function startReady() {
  void loadAllowed()
  void speechReady()
  let asked = ''
  const look = () => {
    const { me, ready } = useAcc.getState(),
      { offer, plan } = usePlus.getState(),
      c = useCredits.getState().c
    if (!ready || !useNet.getState().on) return
    if (!me) {
      if (useAllowed.getState().yes !== null) allow(false)
      return
    }
    if (asked !== me.id) {
      asked = me.id
      void refreshCredits().catch(() => {
        asked = ''
      })
    }
    if (offer && c)
      allow(!offer.sale || usePlusState.getState().s === 'on' || plan?.status === 'active' || !!plan?.gift || c.daily + c.earned >= 1)
  }
  for (const s of [useAcc, usePlus, useCredits, usePlusState, useNet]) (s as typeof useNet).subscribe(look)
  look()
}
/** Whether the AI can be used right now: signed in, and with Plus or credits. Without a connection, what was true last time counts. */
export function useAIReady() {
  const who = useAcc(s => s.me?.id),
    no = useNeedsPlus()
  useEffect(() => {
    if (who) void refreshCredits().catch(() => {})
  }, [who])
  const on = useNet(s => s.on),
    yes = useAllowed(s => s.yes)
  return on ? !!who && !no : !!yes
}
/** Stands in for an AI tool until it can be used. */
export function AIGate({ name, onClose }: { name: string; onClose: () => void }) {
  const who = useAcc(s => s.me),
    no = useNeedsPlus(),
    offer = usePlus(s => s.offer)
  const on = useNet(s => s.on)
  useEffect(() => {
    if (on && who && no) {
      onClose()
      askPlus({ what: 'AI', name })
    }
  }, [who, no])
  if (!on)
    return (
      <Sheet title={name} onClose={onClose}>
        <p className="c-lead">
          You’re offline. The AI also works on this device by itself, once you’ve signed in{offer?.sale ? ' with Plus' : ''} while you had a
          connection.
        </p>
      </Sheet>
    )
  if (who) return null
  return (
    <Sheet
      title={name}
      onClose={onClose}
      foot={
        <button className="c-b pri" onClick={() => openPanel('signin')}>
          Sign in
        </button>
      }
    >
      <p className="c-lead">
        {offer?.sale
          ? `Sign in to use the AI. It comes with EditApp Plus, with ${offer.credits} credits every day.`
          : 'Sign in to use the AI. You get 30 free credits every day.'}
      </p>
      <p className="c-note">
        A minute of video costs 1 credit to listen to, and picking clips costs 1. Credits you earn from your templates and challenges never
        run out.
      </p>
    </Sheet>
  )
}
/** One line saying how many AI credits are left. */
export function CreditsLine() {
  const here = useOnDevice()
  return here ? <HereLine /> : <Credits />
}
function HereLine() {
  const { state, done } = useSpeech(),
    on = useNet(s => s.on)
  return (
    <p className="ai-credits">
      <Cpu size={13} />
      <span>
        {state === 'have' ? (
          <>Working on this device. No credits used{on ? '' : ', and simpler than online'}.</>
        ) : (
          <>
            Working on this device. To hear what’s said it needs the offline AI
            {on ? (
              <>
                {' '}
                · <GetSpeech state={state} done={done} />
              </>
            ) : (
              ', which you can get in Settings when you have a connection'
            )}
            .
          </>
        )}
      </span>
    </p>
  )
}
function GetSpeech({ state, done }: { state: string; done: number }) {
  const [err, setErr] = useState('')
  return state === 'get' ? (
    <>downloading, {Math.round(done * 100)}%</>
  ) : (
    <>
      <button
        className="c-link"
        onClick={() => {
          setErr('')
          void getSpeech().catch(e => setErr((e as Error).message))
        }}
      >
        <CloudDownload size={12} /> Get it, {SPEECH_MB} MB
      </button>
      {err && ` ${err}`}
    </>
  )
}
function Credits() {
  const c = useCredits(s => s.c),
    who = useAcc(s => s.me),
    offer = usePlus(s => s.offer),
    on = usePlusState(s => s.s) === 'on'
  useEffect(() => {
    if (who) void refreshCredits().catch(() => {})
  }, [who?.id])
  if (!who) return <p className="ai-credits">{offer?.sale ? 'Sign in to use the AI.' : 'Sign in to get free AI credits every day.'}</p>
  if (!c) return null
  return (
    <p className="ai-credits">
      <Sparkles size={13} />
      <span>
        <b>{c.daily + c.earned}</b> AI credits left{c.per_day ? ` · ${c.daily} of ${c.per_day} today` : ''}
        {c.earned ? ` · ${c.earned} earned` : ''}
        {offer?.sale && !on && !c.per_day && (
          <>
            {' '}
            ·{' '}
            <button className="c-link" onClick={() => askPlus({ what: 'look', name: '' })}>
              Get {offer.credits} a day with Plus
            </button>
          </>
        )}
      </span>
    </p>
  )
}
