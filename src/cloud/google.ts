import { desktop, getData, isNative, setData } from '../ui/platform'
import { SITE } from './linkparse'

/**
 * Signing in with Google goes through our own site, so Google shows editapp.pages.dev and not the
 * database's address. Google hands the answer to a page on the site, which passes it on to the app.
 *
 * On a computer or phone that last step is a link any other app could try to catch, so the page locks
 * the answer with a key that only this window can open. The sign-in answer is also tied to a random
 * number that never leaves the app, so on its own it can't be used to sign in anywhere.
 */
const CLIENT = '1045807064625-4muq8if32s1o79342sqjq8o6pog2c80t.apps.googleusercontent.com'
const PAGE = SITE + '/auth/'
const own = !!desktop || isNative
/** Works in the apps, and on the site itself. Anywhere else the older way is used. */
export const googleDirect = () => own || location.origin === SITE

const b64 = (b: Uint8Array) => {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const hex = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('')
const rnd = () => b64(crypto.getRandomValues(new Uint8Array(18)))
const EC = { name: 'ECDH', namedCurve: 'P-256' }

export type Ask = 'id' | 'link' | 'yt'
interface Wait {
  what: Ask
  state: string
  nonce: string
  key: JsonWebKey | null
  at: number
}
export type Answer =
  | { what: 'id'; token: string; nonce: string }
  | { what: 'link'; token: string; nonce: string }
  | { what: 'yt'; token: string; secs: number }

/** The Google page to open. Remembers what was asked, so only the matching answer is accepted. */
export async function googleUrl(what: Ask): Promise<string> {
  const state = rnd(),
    nonce = rnd()
  let key: JsonWebKey | null = null,
    pub = ''
  if (own) {
    const k = await crypto.subtle.generateKey(EC, true, ['deriveKey'])
    key = await crypto.subtle.exportKey('jwk', k.privateKey)
    pub = b64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)))
  }
  await setData('google-wait', { what, state, nonce, key, at: Date.now() } satisfies Wait)
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  u.search = new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: PAGE,
    state: [own ? 'app' : 'web', state, pub].join('.'),
    ...(what !== 'yt'
      ? { response_type: 'id_token', scope: 'openid email profile', nonce: await hex(nonce), prompt: 'select_account' }
      : {
          response_type: 'token',
          scope: 'https://www.googleapis.com/auth/youtube.upload',
          prompt: 'consent',
          include_granted_scopes: 'false',
        }),
  }).toString()
  return u.toString()
}

/** Read the answer from the site. Null when it isn't one of ours. */
export async function readAnswer(hash: string): Promise<Answer | null> {
  const q = new URLSearchParams(hash.replace(/^#/, '')),
    sealed = q.get('g'),
    st = sealed ? q.get('s') : q.get('state')?.split('.')[1]
  if (!st) return null
  const w = await getData<Wait | null>('google-wait', null)
  if (!w || w.state !== st || Date.now() - w.at > 20 * 60e3) throw new Error('That sign-in is out of date. Try again.')
  await setData('google-wait', null)
  let a: { e?: string; t?: string; x?: number } = {
    e: q.get('error') ?? undefined,
    t: q.get(w.what !== 'yt' ? 'id_token' : 'access_token') ?? undefined,
    x: Number(q.get('expires_in')) || 3600,
  }
  if (sealed) {
    if (!w.key) throw new Error('That sign-in is out of date. Try again.')
    const raw = un64(sealed),
      pub = await crypto.subtle.importKey('raw', raw.slice(0, 65), EC, false, []),
      mine = await crypto.subtle.importKey('jwk', w.key, EC, false, ['deriveKey'])
    const k = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, mine, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    const open = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(65, 77) }, k, raw.slice(77)))
    a = unpack(open)
  }
  if (a.e) throw new Error(a.e === 'access_denied' ? 'You closed Google’s page before finishing.' : `Google said: ${a.e}`)
  if (!a.t) throw new Error('Google didn’t send an answer. Try again.')
  return w.what !== 'yt' ? { what: w.what, token: a.t, nonce: w.nonce } : { what: 'yt', token: a.t, secs: a.x ?? 3600 }
}
/** The page packs a sign-in answer as raw bytes to keep the link short; this puts it back together. */
function unpack(b: Uint8Array): { e?: string; t?: string; x?: number } {
  const text = (x: Uint8Array) => new TextDecoder().decode(x)
  if (b[0] === 1) {
    const h = (b[1] << 8) | b[2],
      p = (b[3] << 8) | b[4],
      o = 5
    return { t: [b.slice(o, o + h), b.slice(o + h, o + h + p), b.slice(o + h + p)].map(b64).join('.') }
  }
  return JSON.parse(text(b.slice(1)))
}
