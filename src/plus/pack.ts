import { create } from 'zustand'
import { supa, useAcc } from '../cloud/supa'
import { idb } from '../ui/platform'
import { preview } from '../ui/playback'
import { fail, get, toast } from '../ui/store'
import { askPlus, listed, opened, plusHere, plusIn } from './gate'
import { usePack, type Pack } from './run'

/**
 * Fetches how the Plus effects are drawn. The server gives it only to people who have Plus, so without it there is
 * nothing in the app to switch on. A copy stays on this device so the effects also work offline: locked with a key that
 * can't be taken out of here, tied to the account, and good for a week at most before the server is asked again.
 */
const FMT = 1,
  SLOT = 'plus-pack',
  KEY = 'plus-key',
  HOUR = 3600e3
interface Kept {
  who: string
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}
interface Copy {
  sha: string
  until: number
  /** the latest time we've seen here: a clock turned back doesn't make the week longer */ seen: number
  body: string
}
/** on: the effects work. no: no Plus. lost: there is Plus, but the effects couldn't be fetched. wait: still finding out. */
export const usePlusState = create<{ s: 'wait' | 'on' | 'no' | 'lost' }>(() => ({ s: 'wait' }))

const key = async (make: boolean) => {
  let k = await idb<CryptoKey | undefined>('kv', 'readonly', s => s.get(KEY)).catch(() => undefined)
  if (!k && make) {
    k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await idb('kv', 'readwrite', s => s.put(k, KEY))
  }
  return k
}
const sealTo = (who: string) => new TextEncoder().encode('editapp plus ' + who)
async function read(): Promise<{ who: string; c: Copy } | null> {
  try {
    const x = await idb<Kept | undefined>('kv', 'readonly', s => s.get(SLOT)),
      k = x && (await key(false))
    if (!x || !k) return null
    return {
      who: x.who,
      c: JSON.parse(
        new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.iv, additionalData: sealTo(x.who) }, k, x.data)),
      ),
    }
  } catch {
    return null
  }
}
async function write(who: string, c: Copy) {
  try {
    const k = await key(true),
      iv = crypto.getRandomValues(new Uint8Array(12))
    const x: Kept = {
      who,
      iv,
      data: await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: sealTo(who) },
        k!,
        new TextEncoder().encode(JSON.stringify(c)),
      ),
    }
    await idb('kv', 'readwrite', s => s.put(x, SLOT))
  } catch (e) {
    console.warn('Plus effects not kept for offline:', e)
  }
}
const good = (c: Copy) => Date.now() < c.until && Date.now() > c.seen - HOUR
const bytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const unpack = async (body: string): Promise<Pack> =>
  JSON.parse(await new Response(new Blob([bytes(body)]).stream().pipeThrough(new DecompressionStream('gzip'))).text())

let using = '',
  until = 0,
  asked = 0
async function turnOn(c: Copy) {
  until = c.until
  if (using !== c.sha) {
    usePack(await unpack(c.body))
    using = c.sha
    preview.invalidate()
  }
  usePlusState.setState({ s: 'on' })
}
async function turnOff(s: 'no' | 'lost' | 'wait', forget: boolean) {
  if (forget) await idb('kv', 'readwrite', k => k.delete(SLOT)).catch(() => {})
  if (using) {
    usePack(null)
    using = ''
    preview.invalidate()
  }
  usePlusState.setState({ s })
}

async function sync(force: boolean) {
  const { me, ready } = useAcc.getState(),
    k = await read()
  // opening the app: use the copy right away, and find out who's here after
  if (!ready) {
    if (k && good(k.c)) await turnOn(k.c)
    return
  }
  if (!me) return navigator.onLine === false && k && good(k.c) ? turnOn(k.c) : turnOff('no', true)
  const mine = k?.who === me.id ? k.c : null,
    ok = !!mine && good(mine)
  if (ok) {
    await turnOn(mine)
    if (!force && Date.now() - asked < 6 * HOUR) return void write(me.id, { ...mine, seen: Math.max(mine.seen, Date.now()) })
  } else if (using) await turnOff('wait', false)
  const { data, error } = await supa().rpc('plus_pack', { app_fmt: FMT, have: mine?.sha ?? null })
  if (useAcc.getState().me?.id !== me.id) return
  if (error) {
    if (error.code === '42501' || error.code === '28000') {
      asked = Date.now()
      return turnOff('no', true)
    }
    if (!ok) await turnOff('lost', false)
    return
  }
  const r = data as { sha: string; now: string; until: string; body?: string } | null,
    body = r?.body ?? mine?.body
  if (!r || !body || (await sha(body)) !== r.sha) {
    if (!ok) await turnOff('lost', false)
    return
  }
  // the server says how long, not until when, so a wrong clock here doesn't matter
  const c: Copy = { sha: r.sha, body, seen: Date.now(), until: Date.now() + (Date.parse(r.until) - Date.parse(r.now)) }
  await turnOn(c)
  asked = Date.now()
  await write(me.id, c)
}
let line: Promise<unknown> = Promise.resolve()
/** Check with the server, now or if it's been a while. One at a time, in order. */
export const syncPlus = (force = false) => {
  const p = line.then(() => sync(force))
  line = p.catch(e => {
    console.warn('Plus effects:', e)
    if (!using) usePlusState.setState({ s: 'lost' })
  })
  return line as Promise<void>
}
/** Resolves once we know whether this person has Plus, or after a while without an answer. */
export const plusKnown = () =>
  new Promise<void>(ok => {
    if (usePlusState.getState().s !== 'wait') return ok()
    const t = setTimeout(() => {
        off()
        ok()
      }, 9000),
      off = usePlusState.subscribe(s => {
        if (s.s !== 'wait') {
          off()
          clearTimeout(t)
          ok()
        }
      })
  })

let told = ''
/** A friend's project, a template or an old edit can use Plus effects: it opens fine, but say why some things don't show. */
async function tell(id: string) {
  const uses = () => (get().project.id === id ? plusIn(get().project) : [])
  if (told === id || !uses().length) return
  await plusKnown()
  const n = uses()
  if (plusHere() || !n.length || told === id) return
  told = id
  toast(`This project uses ${listed(n)}. ${n.length > 1 ? 'They don’t' : 'It doesn’t'} show without EditApp Plus.`, false, {
    label: 'See Plus',
    run: () => askPlus({ what: 'look', name: '' }),
  })
}
export function startPlus() {
  opened.tell = p => void tell(p.id).catch(fail)
  setTimeout(() => opened.tell?.(get().project), 1500)
  void syncPlus()
  useAcc.subscribe((a, b) => {
    if (a.ready !== b.ready || a.me?.id !== b.me?.id) void syncPlus()
  })
  addEventListener('online', () => void syncPlus())
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void syncPlus()
  })
  setInterval(() => {
    if (using && Date.now() > until) void turnOff('wait', true).then(() => syncPlus(true))
    else void syncPlus()
  }, 10 * 60e3)
}
