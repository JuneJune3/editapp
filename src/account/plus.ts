import { create } from 'zustand'
import { callAI, refreshCredits } from '../ai/builtin'
import { plain } from '../cloud/net'
import { me, supa } from '../cloud/supa'
import { desktop, isNative } from '../ui/platform'

/** EditApp Plus. Paying happens on our own page in the browser; the app only opens it and shows how the plan stands. */
export interface Offer { sale: boolean; cents: number; credits: number }
export interface Plan { status: 'none' | 'active' | 'late' | 'ended'; until: string | null; ending: boolean; gift: boolean }
/** One-time tips and what they get you. `off` is the discount on Plus, for people who gave `off_from` cents or more. */
export interface Tips { open: boolean; credits: number; off: number; off_from: number }
export interface Shop { key: boolean; on: boolean; tips: boolean; cents: number; credits: number; pk: string; live: boolean; ready: boolean | null }
export const usePlus = create<{ offer: Offer | null; plan: Plan | null; tips: Tips | null }>(() => ({ offer: null, plan: null, tips: null }))
export const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export async function loadPlus() {
  const who = me(); if (!who) return usePlus.setState({ plan: null })
  const [o, t, p] = await Promise.all([supa().rpc('plus_offer'), supa().rpc('tips_offer'), supa().from('plus').select('status, until, ending, gift').maybeSingle()])
  usePlus.setState({ ...(Array.isArray(o.data) && o.data[0] ? { offer: o.data[0] as Offer } : {}), ...(Array.isArray(t.data) && t.data[0] ? { tips: t.data[0] as Tips } : {}), ...(p.error ? {} : { plan: (p.data as Plan | null) ?? null }) })
}
const post = <T,>(path: string, body: object = {}) => callAI<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Opens the payment page, for Plus or for a tip in cents. The tab has to be opened straight from the tap, or browsers block it. */
export async function getPlus(tip = 0, done?: () => Promise<boolean>) {
  const app = !!desktop || isNative
  const tab = app ? null : window.open('', '_blank')
  try { const { url } = await post<{ url: string }>('/plus/start', tip ? { tip: true } : {}), to = `${url}.${app ? 'app' : 'web'}${tip ? '.' + tip : ''}`; if (tab) { tab.opener = null; tab.location.href = to } else window.open(to, '_blank') } catch (e) { tab?.close(); throw e }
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
export const shop = (change?: { on?: boolean; tips?: boolean; cents?: number; credits?: number; pk?: string }) => change ? post<Shop>('/plus/setup', change) : callAI<Shop>('/plus/setup', { method: 'GET' })
