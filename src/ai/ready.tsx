import { useEffect } from 'react'
import { Sparkles } from 'lucide-react'
import { usePlus } from '../account/plus'
import { openPanel, Sheet } from '../cloud/Cloud'
import { useAcc } from '../cloud/supa'
import { askPlus } from '../plus/gate'
import { usePlusState } from '../plus/pack'
import { refreshCredits, useCredits } from './builtin'

/** Once Plus is for sale the AI comes with it. Credits someone earned still work without Plus. */
const useNeedsPlus = () => { const { offer, plan } = usePlus(), on = usePlusState(s => s.s) === 'on', c = useCredits(s => s.c); return !!offer?.sale && !on && plan?.status !== 'active' && !plan?.gift && !!c && c.daily + c.earned < 1 }
/** Whether the AI can be used right now: signed in, and with Plus or credits. */
export function useAIReady() {
  const who = useAcc(s => s.me?.id), no = useNeedsPlus()
  useEffect(() => { if (who) void refreshCredits().catch(() => {}) }, [who])
  return !!who && !no
}
/** Stands in for an AI tool until it can be used. */
export function AIGate({ name, onClose }: { name: string; onClose: () => void }) {
  const who = useAcc(s => s.me), no = useNeedsPlus(), offer = usePlus(s => s.offer)
  useEffect(() => { if (who && no) { onClose(); askPlus({ what: 'AI', name }) } }, [who, no])
  if (who) return null
  return <Sheet title={name} onClose={onClose} foot={<button className="c-b pri" onClick={() => openPanel('signin')}>Sign in</button>}>
    <p className="c-lead">{offer?.sale ? `Sign in to use the AI. It comes with EditApp Plus, with ${offer.credits} credits every day.` : 'Sign in to use the AI. You get 30 free credits every day.'}</p>
    <p className="c-note">A minute of video costs 1 credit to listen to, and picking clips costs 1. Credits you earn from your templates and challenges never run out.</p>
  </Sheet>
}
/** One line saying how many AI credits are left. */
export function CreditsLine() {
  const c = useCredits(s => s.c), who = useAcc(s => s.me), offer = usePlus(s => s.offer), on = usePlusState(s => s.s) === 'on'
  useEffect(() => { if (who) void refreshCredits().catch(() => {}) }, [who?.id])
  if (!who) return <p className="ai-credits">{offer?.sale ? 'Sign in to use the AI.' : 'Sign in to get free AI credits every day.'}</p>
  if (!c) return null
  return <p className="ai-credits"><Sparkles size={13} /><span><b>{c.daily + c.earned}</b> AI credits left{c.per_day ? ` · ${c.daily} of ${c.per_day} today` : ''}{c.earned ? ` · ${c.earned} earned` : ''}{offer?.sale && !on && !c.per_day && <> · <button className="c-link" onClick={() => askPlus({ what: 'look', name: '' })}>Get {offer.credits} a day with Plus</button></>}</span></p>
}
