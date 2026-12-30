import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js'
import { create } from 'zustand'
import { desktop, getData, isNative, setData } from '../ui/platform'
import { fail } from '../ui/store'
import { googleDirect, googleUrl, readAnswer } from './google'

/** The EditApp project on Supabase. The key below is the public one: it is meant to ship in the app, and on its own it opens nothing. */
const SUPA_URL: string = import.meta.env.VITE_SUPA_URL ?? 'https://dkvcuzqrjramglugridj.supabase.co'
const SUPA_KEY = 'sb_publishable_7ZzMmbkmlpEc9bes5-CpvA_6w9Zyl6d'
/** Desktop and Android come back through this, which the system hands to the app. */
const BACK = 'editapp://auth'

export type Provider = 'google' | 'discord'
export interface Person {
  id: string
  name: string
  avatar?: string | null
}

/** The signed-in person, or null. `ready` turns true once we know which. */
interface A {
  me: Person | null
  ready: boolean
  busy: boolean
}
export const useAcc = create<A>(() => ({ me: null, ready: false, busy: false }))
export const me = () => useAcc.getState().me

// The session lives wherever the rest of the app keeps its settings, so it
// survives a restart on the desktop as well as in a browser.
const store = {
  getItem: async (k: string) => await getData<string | null>('auth-' + k, null),
  setItem: async (k: string, v: string) => {
    await setData('auth-' + k, v)
  },
  removeItem: async (k: string) => {
    await setData('auth-' + k, null)
  },
}
const own = !!desktop || isNative // the app catches its own sign-in reply

let client: SupabaseClient | undefined
export function supa(): SupabaseClient {
  return (client ??= createClient(SUPA_URL, SUPA_KEY, {
    auth: {
      storage: store,
      storageKey: 'session',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !own,
      flowType: 'pkce',
    },
    realtime: { params: { eventsPerSecond: 20 } },
  }))
}

type Channel = ReturnType<SupabaseClient['channel']>
/** Leave a live channel. Over a connection that just died the usual goodbye takes ten seconds; one is enough. */
export const hangUp = (c: Channel) =>
  c.unsubscribe(1000).then(
    () => {
      c.teardown()
    },
    () => {},
  )
/** True while the last channel with this name is still on its way out. Until then the name can't be used again. */
export const leaving = (name: string) =>
  supa()
    .getChannels()
    .some(c => c.topic === 'realtime:' + name)

/** The name chosen on the account page, which wins over the one Google or Discord sent. */
let nick: { id: string; name: string } | null = null
export const setNick = (id: string, name: string) => {
  nick = { id, name }
  const m = useAcc.getState().me
  if (m?.id === id && m.name !== name) useAcc.setState({ me: { ...m, name } })
}
/** Google's or Discord's photo belongs to the first profile. The others have their letters. */
let bare = ''
export const setPhoto = async (id: string, on: boolean) => {
  if ((bare === id) === !on) return
  bare = on ? '' : id
  const u = (await supa().auth.getSession()).data.session?.user
  if (u?.id === id) useAcc.setState({ me: person(u) })
}
const person = (u: User | null): Person | null =>
  u && {
    id: u.id,
    name:
      nick?.id === u.id
        ? nick.name
        : String(u.user_metadata?.full_name || u.user_metadata?.name || u.user_metadata?.user_name || u.email?.split('@')[0] || 'Editor'),
    avatar: bare === u.id ? null : (u.user_metadata?.avatar_url as string) || null,
  }

let started = false
/** Watch who is signed in. Safe to call more than once. */
export async function startAccounts() {
  if (started) return
  started = true
  const s = supa()
  s.auth.onAuthStateChange((e, sess: Session | null) => {
    useAcc.setState({ me: person(sess?.user ?? null), ready: true, ...(e === 'SIGNED_IN' ? { busy: false } : {}) })
    // Google hands its own access token only once, right after sign-in: keep it on this device for YouTube uploads
    const pt = (sess as unknown as { provider_token?: string } | null)?.provider_token
    if ((pt && sess?.user?.app_metadata?.provider === 'google') || (pt && sess?.user?.identities?.some(i => i.provider === 'google')))
      void setData('google-token', { t: pt, at: Date.now(), user: sess!.user.id })
    if (e === 'SIGNED_OUT') void setData('google-token', null)
    // In a browser the sign-in comes back in the address; tidy it away once read.
    if (!own && e === 'SIGNED_IN' && (location.search.includes('code=') || location.hash.includes('access_token'))) clean()
  })
  // back from Google, on the web app
  if (!own && /[#&]state=web\./.test(location.hash)) {
    const h = location.hash
    clean()
    await answer(h)
  }
  try {
    const { data } = await s.auth.getSession()
    useAcc.setState({ me: person(data.session?.user ?? null), ready: true })
  } catch {
    useAcc.setState({ ready: true })
  }
  if (!own) {
    const q = new URLSearchParams(location.search + '&' + location.hash.slice(1)),
      bad = q.get('error_description') || q.get('error')
    if (bad) {
      clean()
      if (await wasLinking()) fail(cantLink(q.get('error_code') ?? '', bad))
    } else if (useAcc.getState().me && !location.search.includes('code=')) await wasLinking()
  }
}

/** Where the provider sends the person back to. */
const backTo = () => (own ? BACK : location.origin + location.pathname)

/** Open a sign-in page: in the real browser from the apps, in this tab on the web. */
const goTo = (url: string) => {
  if (desktop) desktop.signin(url)
  else if (isNative) open(url, '_system')
  else location.href = url
}
/** Google's answer, once it has come back through our site. */
async function answer(hash: string) {
  try {
    const a = await readAnswer(hash)
    if (!a) return
    if (a.what === 'id') {
      const { error } = await supa().auth.signInWithIdToken({ provider: 'google', token: a.token, nonce: a.nonce })
      if (error) throw error
    } else if (a.what === 'link') {
      const { error } = await supa().auth.linkIdentity({ provider: 'google', token: a.token, nonce: a.nonce })
      if (error) throw cantLink(error.code ?? '', error.message)
      linked()
    } else {
      const { data } = await supa().auth.getSession()
      await setData('google-token', { t: a.token, at: Date.now() - Math.max(0, 3600 - a.secs) * 1000, user: data.session?.user.id })
    }
  } catch (e) {
    fail(e)
  } finally {
    useAcc.setState({ busy: false })
  }
}

export async function signIn(provider: Provider) {
  useAcc.setState({ busy: true })
  if (provider === 'google' && googleDirect()) {
    try {
      goTo(await googleUrl('id'))
    } catch (e) {
      useAcc.setState({ busy: false })
      throw e
    }
    return
  }
  try {
    const { data, error } = await supa().auth.signInWithOAuth({ provider, options: { redirectTo: backTo(), skipBrowserRedirect: own } })
    if (error) throw error
    if (own && data?.url) {
      if (desktop) desktop.signin(data.url)
      else open(data.url, '_system')
    }
  } finally {
    if (!own) useAcc.setState({ busy: false })
  }
}

/** Finish a sign-in that came back through editapp://auth. */
export async function finish(url: string) {
  if (!url?.startsWith('editapp://auth')) return
  if (url.includes('#g=')) return answer(url.slice(url.indexOf('#')))
  const q = new URLSearchParams(url.split('?')[1] ?? ''),
    code = q.get('code')
  try {
    const bad = q.get('error_description') || q.get('error'),
      linking = await wasLinking()
    if (bad) throw linking ? cantLink(q.get('error_code') ?? '', bad) : new Error(bad)
    if (!code) return
    const { error } = await supa().auth.exchangeCodeForSession(code)
    if (error) throw error
    if (linking) linked()
  } catch (e) {
    fail(e)
  } finally {
    useAcc.setState({ busy: false })
  }
}

// ---- Google and Discord on one account, also when they use different email addresses ----
export interface Way {
  provider: Provider
  email: string
  drop: () => Promise<void>
}
const NAMES = { google: 'Google', discord: 'Discord' }
/** Goes up when a way to sign in was added, so the account page looks again. */
export const useLinked = create<{ n: number }>(() => ({ n: 0 }))
const linked = () => useLinked.setState(s => ({ n: s.n + 1 }))
const cantLink = (code: string, m: string) =>
  new Error(
    code === 'identity_already_exists' || /already linked|already exists/i.test(m)
      ? 'That one already belongs to another EditApp account. Sign in with it and delete that account first, or connect a different one.'
      : code === 'manual_linking_disabled' || /manual linking/i.test(m)
        ? 'Connecting a second sign-in isn’t open yet.'
        : /access_denied|denied/i.test(code + m)
          ? 'You closed the page before finishing.'
          : /fetch|network/i.test(m)
            ? 'You’re offline, or the connection dropped. Try again in a moment.'
            : m,
  )
/** Whether the page that just came back was asked to connect a sign-in. Asking forgets it. */
async function wasLinking() {
  const at = await getData<number>('linking', 0)
  if (at) await setData('linking', null)
  return Date.now() - at < 20 * 60e3
}
/** How this account can be signed in to, besides a password. */
export async function ways(): Promise<Way[]> {
  const { data, error } = await supa().auth.getUserIdentities()
  if (error) throw error
  const l = data.identities.filter(i => i.provider === 'google' || i.provider === 'discord')
  return l.map(i => ({
    provider: i.provider as Provider,
    email: String(i.identity_data?.email ?? ''),
    drop: async () => {
      if (l.length < 2) throw new Error('Connect another one first, so you can still sign in.')
      const { error } = await supa().auth.unlinkIdentity(i)
      if (error) throw cantLink(error.code ?? '', error.message)
      if (i.provider === 'google') await setData('google-token', null)
      linked()
    },
  }))
}
export async function connect(provider: Provider) {
  if (provider === 'google' && googleDirect()) return goTo(await googleUrl('link'))
  await setData('linking', Date.now())
  const { data, error } = await supa().auth.linkIdentity({ provider, options: { redirectTo: backTo(), skipBrowserRedirect: true } })
  if (error || !data?.url) {
    await setData('linking', null)
    throw cantLink(error?.code ?? '', error?.message ?? `${NAMES[provider]} didn’t answer. Try again.`)
  }
  goTo(data.url)
}

// ---- a password next to Google or Discord. Accounts still start with one of those, so nobody has to confirm an address or get reset emails.
export const MIN_PASSWORD = 8
const saysPassword = (e: { message: string; code?: string }) =>
  e.code === 'invalid_credentials' || /invalid login/i.test(e.message)
    ? 'That email and password don’t match. If you never added a password, sign in with Google or Discord.'
    : e.code === 'weak_password' || /weak|at least|should contain/i.test(e.message)
      ? 'That password is too easy to guess. Try a longer one.'
      : e.code === 'same_password' || /different from the old/i.test(e.message)
        ? 'That’s the password you already have.'
        : /rate|too many/i.test(e.message)
          ? 'Too many tries. Wait a few minutes.'
          : /fetch|network/i.test(e.message)
            ? 'You’re offline, or the connection dropped. Try again in a moment.'
            : e.message
export async function signInPassword(email: string, password: string) {
  useAcc.setState({ busy: true })
  try {
    const { error } = await supa().auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw new Error(saysPassword(error))
  } finally {
    useAcc.setState({ busy: false })
  }
}
/** True for a while after coming in through Google or Discord: proof enough to replace a forgotten password. */
export async function justProved(): Promise<boolean> {
  try {
    const t = (await supa().auth.getSession()).data.session?.access_token,
      c = JSON.parse(atob(t!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { amr?: { method: string; timestamp: number }[] }
    return !!c.amr?.some(m => m.method === 'oauth' && Date.now() / 1000 - m.timestamp < 15 * 60)
  } catch {
    return false
  }
}
/** Add a password, or change it. `old` is checked first, without touching the session that's open. */
export async function setPassword(next: string, email: string, old?: string) {
  if (old !== undefined) {
    const side = createClient(SUPA_URL, SUPA_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'check' },
    })
    const { error } = await side.auth.signInWithPassword({ email, password: old })
    if (error)
      throw new Error(
        error.code === 'invalid_credentials' || /invalid login/i.test(error.message)
          ? 'That’s not your current password.'
          : saysPassword(error),
      )
    await side.auth.signOut({ scope: 'local' }).catch(() => {})
  }
  const { error } = await supa().auth.updateUser({ password: next })
  if (error) throw new Error(saysPassword(error))
}

/** Ask Google for an extra permission (e.g. uploading to YouTube) on top of sign-in. */
export async function grantScope(scopes: string) {
  if (googleDirect()) return goTo(await googleUrl('yt'))
  const { data, error } = await supa().auth.signInWithOAuth({
    provider: 'google',
    options: {
      scopes,
      queryParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
      redirectTo: backTo(),
      skipBrowserRedirect: own,
    },
  })
  if (error) throw error
  if (own && data?.url) {
    if (desktop) desktop.signin(data.url)
    else open(data.url, '_system')
  }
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
  try {
    await supa().auth.signOut()
  } finally {
    useAcc.setState({ busy: false, me: null })
  }
}

/** Drop the sign-in bits from the address bar once the web app has read them. */
const clean = () => history.replaceState(null, '', location.origin + location.pathname)
