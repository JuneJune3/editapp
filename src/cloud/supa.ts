import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js'
import { create } from 'zustand'
import { desktop, getData, isNative, setData } from '../ui/platform'
import { fail } from '../ui/store'

/** The EditApp project on Supabase. The key below is the public one: it is meant to ship in the app, and on its own it opens nothing. */
export const SUPA_URL = 'https://dkvcuzqrjramglugridj.supabase.co'
const SUPA_KEY = 'sb_publishable_7ZzMmbkmlpEc9bes5-CpvA_6w9Zyl6d'
/** Desktop and Android come back through this, which the system hands to the app. */
export const BACK = 'editapp://auth'
export const MAX_PEOPLE = 5

export type Provider = 'google' | 'discord'
export interface Person { id: string; name: string; avatar?: string | null }

/** The signed-in person, or null. `ready` turns true once we know which. */
interface A { me: Person | null; ready: boolean; busy: boolean }
export const useAcc = create<A>(() => ({ me: null, ready: false, busy: false }))
export const me = () => useAcc.getState().me

// The session lives wherever the rest of the app keeps its settings, so it
// survives a restart on the desktop as well as in a browser.
const store = {
  getItem: async (k: string) => await getData<string | null>('auth-' + k, null),
  setItem: async (k: string, v: string) => { await setData('auth-' + k, v) },
  removeItem: async (k: string) => { await setData('auth-' + k, null) },
}
const own = !!desktop || isNative       // the app catches its own sign-in reply

let client: SupabaseClient | undefined
export function supa(): SupabaseClient {
  return client ??= createClient(SUPA_URL, SUPA_KEY, {
    auth: { storage: store, storageKey: 'session', persistSession: true, autoRefreshToken: true, detectSessionInUrl: !own, flowType: 'pkce' },
    realtime: { params: { eventsPerSecond: 20 } },
  })
}

const person = (u: User | null): Person | null => u && {
  id: u.id,
  name: String(u.user_metadata?.full_name || u.user_metadata?.name || u.user_metadata?.user_name || u.email?.split('@')[0] || 'Editor'),
  avatar: (u.user_metadata?.avatar_url as string) || null,
}

let started = false
/** Watch who is signed in. Safe to call more than once. */
export async function startAccounts() {
  if (started) return; started = true
  const s = supa()
  s.auth.onAuthStateChange((e, sess: Session | null) => {
    useAcc.setState({ me: person(sess?.user ?? null), ready: true, ...(e === 'SIGNED_IN' ? { busy: false } : {}) })
    // Google hands its own access token only once, right after sign-in: keep it on this device for YouTube uploads
    const pt = (sess as unknown as { provider_token?: string } | null)?.provider_token
    if (pt && sess?.user?.app_metadata?.provider === 'google' || pt && sess?.user?.identities?.some(i => i.provider === 'google')) void setData('google-token', { t: pt, at: Date.now(), user: sess!.user.id })
    if (e === 'SIGNED_OUT') void setData('google-token', null)
    // In a browser the sign-in comes back in the address; tidy it away once read.
    if (!own && e === 'SIGNED_IN' && (location.search.includes('code=') || location.hash.includes('access_token'))) clean()
  })
  try { const { data } = await s.auth.getSession(); useAcc.setState({ me: person(data.session?.user ?? null), ready: true }) }
  catch { useAcc.setState({ ready: true }) }
  if (desktop) desktop.onAuth(u => void finish(u))
  else if (isNative) { const { App } = await import('@capacitor/app'); void App.addListener('appUrlOpen', e => void finish(e.url)) }
  else if (location.hash.includes('error') || location.search.includes('error')) clean()
}

/** Where the provider sends the person back to. */
const backTo = () => own ? BACK : location.origin + location.pathname

export async function signIn(provider: Provider) {
  useAcc.setState({ busy: true })
  try {
    const { data, error } = await supa().auth.signInWithOAuth({ provider, options: { redirectTo: backTo(), skipBrowserRedirect: own } })
    if (error) throw error
    if (own && data?.url) { if (desktop) desktop.signin(data.url); else open(data.url, '_system') }
  } finally { if (!own) useAcc.setState({ busy: false }) }
}

/** Finish a sign-in that came back through editapp://auth. */
export async function finish(url: string) {
  if (!url?.startsWith('editapp://')) return
  const q = new URLSearchParams(url.split('?')[1] ?? ''), code = q.get('code')
  try {
    if (q.get('error_description') || q.get('error')) throw new Error(q.get('error_description') || 'Sign-in didn’t finish.')
    if (!code) return
    const { error } = await supa().auth.exchangeCodeForSession(code)
    if (error) throw error
  } catch (e) { fail(e) }
  finally { useAcc.setState({ busy: false }) }
}

/** Ask Google for an extra permission (e.g. uploading to YouTube) on top of sign-in. */
export async function grantScope(scopes: string) {
  const { data, error } = await supa().auth.signInWithOAuth({ provider: 'google', options: { scopes, queryParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' }, redirectTo: backTo(), skipBrowserRedirect: own } })
  if (error) throw error
  if (own && data?.url) { if (desktop) desktop.signin(data.url); else open(data.url, '_system') }
}
/** The Google access token for calling Google APIs directly, if the session has one. */
export async function providerToken(): Promise<string | null> {
  const { data } = await supa().auth.getSession()
  const live = (data.session as unknown as { provider_token?: string })?.provider_token
  if (live) return live
  // Google's tokens last an hour; after that the person reconnects with one tap
  const kept = await getData<{ t: string; at: number; user: string } | null>('google-token', null)
  return kept && kept.user === data.session?.user.id && Date.now() - kept.at < 55 * 60e3 ? kept.t : null
}

export async function signOut() {
  useAcc.setState({ busy: true })
  try { await supa().auth.signOut() } finally { useAcc.setState({ busy: false, me: null }) }
}

/** Drop the sign-in bits from the address bar once the web app has read them. */
export const clean = () => history.replaceState(null, '', location.origin + location.pathname)
