import { create } from 'zustand'
import { callAI, refreshCredits } from '../ai/builtin'
import { me, supa } from '../cloud/supa'
import { desktop, isNative } from '../ui/platform'

/** EditApp Plus. Paying happens on our own page in the browser; the app only opens it and shows how the plan stands. */
export interface Offer { sale: boolean; cents: number; credits: number }
export interface Plan { status: 'none' | 'active' | 'late' | 'ended'; until: string | null; ending: boolean; gift: boolean }
export interface Shop { key: boolean; on: boolean; cents: number; credits: number; pk: string; live: boolean; ready: boolean | null }
export const usePlus = create<{ offer: Offer | null; plan: Plan | null }>(() => ({ offer: null, plan: null }))
export const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export async function loadPlus() {
  const who = me(); if (!who) return usePlus.setState({ plan: null })
  const [o, p] = await Promise.all([supa().rpc('plus_offer'), supa().from('plus').select('status, until, ending, gift').maybeSingle()])
  usePlus.setState({ ...(Array.isArray(o.data) && o.data[0] ? { offer: o.data[0] as Offer } : {}), ...(p.error ? {} : { plan: (p.data as Plan | null) ?? null }) })
}
const post = <T,>(path: string, body: object = {}) => callAI<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Opens the payment page. The tab has to be opened straight from the tap, or browsers block it. */
export async function getPlus() {
  const app = !!desktop || isNative
  const tab = app ? null : window.open('', '_blank')
  try { const { url } = await post<{ url: string }>('/plus/start'), to = `${url}.${app ? 'app' : 'web'}`; if (tab) { tab.opener = null; tab.location.href = to } else window.open(to, '_blank') } catch (e) { tab?.close(); throw e }
  // they come back to this window when they're done
  const back = () => { if (document.hidden) return; void loadPlus().then(() => { if (usePlus.getState().plan?.status === 'active') { stop(); void refreshCredits() } }) }
  const stop = () => { removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  addEventListener('focus', back); document.addEventListener('visibilitychange', back); setTimeout(stop, 30 * 60e3)
}
export const stopPlus = (stop: boolean) => post(stop ? '/plus/cancel' : '/plus/keep').then(loadPlus)
/** Used when an account is deleted: nobody should pay for an account that's gone. */
export async function endPlus() { await loadPlus(); const s = usePlus.getState().plan?.status; if (s === 'active' || s === 'late') await post('/plus/end') }
export const shop = (change?: { on: boolean; cents?: number; credits?: number; pk?: string }) => change ? post<Shop>('/plus/setup', change) : callAI<Shop>('/plus/setup', { method: 'GET' })
