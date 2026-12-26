import { create } from 'zustand'
import { callAI, refreshCredits } from '../ai/builtin'
import { plain } from '../cloud/net'
import { me, supa } from '../cloud/supa'
import { askPlus, plusHere } from '../plus/gate'
import { syncPlus } from '../plus/pack'
import { desktop, getData, isNative, setData } from '../ui/platform'

/** EditApp Plus. Paying happens on our own page in the browser; the app only opens it and shows how the plan stands. */
export interface Offer { sale: boolean; /** a month */ cents: number; credits: number; week: number; year: number }
export type Every = 'week' | 'month' | 'year'
export interface Plan { status: 'none' | 'active' | 'late' | 'ended'; until: string | null; ending: boolean; gift: boolean; every: Every | null }
/** One-time tips and what they get you. `off` is the discount on Plus, for people who gave `off_from` cents or more. */
export interface Tips { open: boolean; credits: number; off: number; off_from: number }
export interface Shop { key: boolean; on: boolean; tips: boolean; cents: number; week: number; year: number; credits: number; pk: string; live: boolean; ready: boolean | null }
export const usePlus = create<{ offer: Offer | null; plan: Plan | null; tips: Tips | null }>(() => ({ offer: null, plan: null, tips: null }))
export const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

/** The ways to pay that are open, with what each costs and what the longer one saves. */
export const plansOf = (o: Offer) => ([['week', o.week, 'Weekly'], ['month', o.cents, 'Monthly'], ['year', o.year, 'Yearly']] as [Every, number, string][]).filter(p => p[1] > 0).map(([every, cents, name]) => ({ every, cents, name, save: every === 'year' && o.cents ? Math.max(0, Math.floor((1 - cents / (o.cents * 12)) * 100)) : 0 }))
export const hasPlus = () => { const p = usePlus.getState().plan; return plusHere() || p?.status === 'active' || !!p?.gift }
/** What's for sale. Kept, so the answer is the same without a connection. */
export async function loadOffer(): Promise<Offer | null> {
  const { data } = await supa().rpc('plus_offer'), o = Array.isArray(data) && data[0] ? data[0] as Offer : null
  if (o) { usePlus.setState({ offer: o }); void setData('plus-offer', o) } else if (!usePlus.getState().offer) usePlus.setState({ offer: await getData<Offer | null>('plus-offer', null) })
  return usePlus.getState().offer
}
/** For the AI tools that run on this device. They come with Plus once Plus is for sale; until then they're for everyone. */
export async function needsPlus(name: string): Promise<boolean> {
  if (hasPlus()) return false
  const o = usePlus.getState().offer ?? await loadOffer().catch(() => null); if (!o?.sale || hasPlus()) return false
  askPlus({ what: 'AI', name }); return true
}
export async function loadPlus() {
  const who = me(); if (!who) { usePlus.setState({ plan: null }); await loadOffer(); return }
  const [, t, p] = await Promise.all([loadOffer(), supa().rpc('tips_offer'), supa().from('plus').select('status, until, ending, gift, every').maybeSingle()]), had = hasPlus()
  usePlus.setState({ ...(Array.isArray(t.data) && t.data[0] ? { tips: t.data[0] as Tips } : {}), ...(p.error ? {} : { plan: (p.data as Plan | null) ?? null }) })
  if (!p.error && (had !== hasPlus() || (p.data?.status === 'active' || !!p.data?.gift) !== plusHere())) void syncPlus(true)
}
const post = <T,>(path: string, body: object = {}) => callAI<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Opens the payment page, for a Plus plan or for a tip in cents. The tab has to be opened straight from the tap, or browsers block it. */
export async function getPlus({ tip = 0, every = 'month', done }: { tip?: number; every?: Every; done?: () => Promise<boolean> } = {}) {
  const app = !!desktop || isNative
  const tab = app ? null : window.open('', '_blank')
  try { const { url } = await post<{ url: string }>('/plus/start', tip ? { tip: true } : {}), to = `${url}.${app ? 'app' : 'web'}${tip ? '.' + tip : '.' + every}`; if (tab) { tab.opener = null; tab.location.href = to } else window.open(to, '_blank') } catch (e) { tab?.close(); throw e }
  // they come back to this window when they're done
  const back = () => { if (document.hidden) return; void (done ?? (() => loadPlus().then(() => usePlus.getState().plan?.status === 'active')))().then(ok => { if (ok) { stop(); void refreshCredits() } }).catch(() => {}) }
  const stop = () => { removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  addEventListener('focus', back); document.addEventListener('visibilitychange', back); setTimeout(stop, 30 * 60e3)
}
export const stopPlus = (stop: boolean) => post(stop ? '/plus/cancel' : '/plus/keep').then(loadPlus)
/** Used when an account is deleted: nobody should pay for an account that's gone. */
export async function endPlus() { await loadPlus(); const s = usePlus.getState().plan?.status; if (s === 'active' || s === 'late') await post('/plus/end') }
/** People who gave something and want to be named. */
export interface Fan { id: string; name: string; since: string }
export const fans = async (): Promise<Fan[]> => { const { data, error } = await supa().rpc('supporters'); if (error) throw plain(error); return (data ?? []) as Fan[] }
export const sayThanks = async (yes: boolean) => { const { error } = await supa().rpc('say_thanks', { yes }); if (error) throw plain(error) }
/** The owner's side: how much came in, and taking a name off the list. */
export const tipsSeen = async () => { const { data } = await supa().rpc('tips_seen'); return data as { people: number; cents: number } | null }
export const hideFan = async (p: string) => { const { error } = await supa().rpc('hide_thanks', { p }); if (error) throw plain(error) }
export const shop = (change?: { on?: boolean; tips?: boolean; cents?: number; week?: number; year?: number; credits?: number; pk?: string }) => change ? post<Shop>('/plus/setup', change) : callAI<Shop>('/plus/setup', { method: 'GET' })
