import { hasPlus, loadPlus, usePlus } from '../account/plus'
import { setting, useSettings } from '../account/settings'
import { plusKnown, usePlusState } from '../plus/pack'
import { get } from './store'

/**
 * New versions, before everyone gets them, for people with Plus who switched it on. A beta is an ordinary release that's
 * marked as not finished: when it's good the mark comes off, and it's the same file for everyone.
 * The web app has its beta next to it, at /beta/. It's the same website, so projects, settings and the sign-in are shared.
 */
export const inBeta = import.meta.env.MODE === 'web' && location.pathname.startsWith('/beta/')
export const betaOn = () => setting('beta') && hasPlus()
export const useBeta = () => {
  const on = useSettings(s => s.beta)
  usePlus(s => s.plan)
  usePlusState(s => s.s)
  return on && hasPlus()
}
/** Is version a newer than b? */
const newer = (a: string, b: string) => {
  const n = (s: string) =>
      s
        .replace(/^v/, '')
        .split('.')
        .map(x => parseInt(x) || 0),
    x = n(a),
    y = n(b)
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}
/** Which version is at the other address, if there is one. */
const there = async (at: string): Promise<string | null> => {
  try {
    const r = await fetch(at + 'version.json', { cache: 'no-store' }),
      v = r.ok ? (await r.json())?.version : null
    return typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) ? v : null
  } catch {
    return null
  }
}

/** Until it's clear whether this person has Plus. When the effects couldn't be fetched, the plan itself still says so. */
const known = async () => {
  await plusKnown()
  if (!hasPlus() && usePlusState.getState().s !== 'no') await loadPlus().catch(() => {})
}
/** Where the web app should be opened instead, or null when it's in the right place. */
async function betterPlace(mine: string): Promise<string | null> {
  if (import.meta.env.MODE !== 'web') return null
  if (inBeta) {
    const all = await there('/app/')
    if (!all) return null // no connection: stay
    await known()
    return !newer(mine, all) || !betaOn() ? '/app/' : null
  }
  if (!setting('beta')) return null
  await known()
  if (!betaOn()) return null
  const v = await there('/beta/')
  return v && newer(v, mine) ? '/beta/' : null
}
/** Moves there, unless someone is already working on something. */
export async function hop(mine: string, asked = false): Promise<boolean> {
  const to = await betterPlace(mine)
  if (!to || (!asked && get().view !== 'home')) return false
  // never back and forth, whatever the two answer
  const n = Number(sessionStorage.getItem('hops') ?? 0)
  if (!asked && n > 1) return false
  sessionStorage.setItem('hops', String(asked ? 0 : n + 1))
  if (inBeta) {
    for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? [])
      if (new URL(r.scope).pathname === '/beta/') await r.unregister()
    for (const k of await caches.keys()) if (k.startsWith('beta-')) await caches.delete(k)
  }
  location.replace(to + location.hash)
  return true
}
