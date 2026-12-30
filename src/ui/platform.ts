import { io } from '../engine/media'
/** What the desktop shell exposes (see shell/src/bridge.js). Undefined in a plain browser. */
export interface Desktop {
  version: string
  size(path: string): Promise<number>
  read(path: string, start: number, end: number): Promise<Uint8Array>
  pickMedia(): Promise<string[]>
  relink(name: string): Promise<string | null>
  pathFor(f: File): Promise<string>
  openProject(path?: string): Promise<{ path: string; text: string } | null>
  saveProject(text: string, path: string | null, name: string): Promise<string | null>
  saveFile(name: string, kind: string, data: Uint8Array): Promise<string | null>
  openText(kind: string): Promise<string | null>
  writer(name: string): Promise<{ id: number; path: string } | null>
  write(id: number, data: Uint8Array, pos: number): Promise<void>
  close(id: number, ok: boolean): Promise<void>
  reveal(path: string): void
  getData(key: string): Promise<string | null>
  setData(key: string, text: string | null): Promise<void>
  link(which: string, version?: string): void
  /** Open a sign-in page in the real browser. */
  signin(url: string): void
  win(a: 'min' | 'max' | 'close' | 'full'): void
  onClose(f: () => void): void
  onOpen(f: (path: string) => void): void
  /** The browser handed the sign-in back through editapp://auth. */
  onAuth(f: (url: string) => void): void
  reallyClose(): void
  update(beta?: boolean): Promise<string | null>
}
export const desktop: Desktop | undefined = (globalThis as any).desktop
if (desktop) io.files = { size: p => desktop.size(p), read: (p, s, e) => desktop.read(p, s, e) }

/** Running inside the Android app. */
interface Native {
  save(o: { name: string; mime: string }): Promise<{ id: number }>
  write(o: { id: number; data: string }): Promise<void>
  finish(o: { id: number; ok: boolean }): Promise<{ uri?: string }>
  share(o: { uri: string; mime: string }): Promise<void>
  awake(o: { on: boolean }): Promise<void>
  remindState(): Promise<{ on: boolean }>
  remindAsk(): Promise<{ on: boolean }>
  remind(o: { list: { id: string; title: string; at: number }[] }): Promise<void>
}
export let native: Native | undefined
export const isNative = !!(globalThis as any).Capacitor?.isNativePlatform?.()
export const loadNative = async () => {
  if (isNative && !native) native = wrap((await import('@capacitor/core')).registerPlugin<Native>('EditAppNative'))
}
// a Capacitor plugin proxy answers to every name, including then(), so it must never be awaited itself
const wrap = (p: Native): Native => ({
  save: o => p.save(o),
  write: o => p.write(o),
  finish: o => p.finish(o),
  share: o => p.share(o),
  awake: o => p.awake(o),
  remindState: () => p.remindState(),
  remindAsk: () => p.remindAsk(),
  remind: o => p.remind(o),
})
/** Phone or small tablet: tighter memory limits and touch-first defaults. */
export const isPhone = isNative || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900)
export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// ---- browser storage: settings, projects and copies of imported media ---
let dbp: Promise<IDBDatabase> | undefined
const db = () =>
  (dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open('editapp', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv')
      r.result.createObjectStore('media')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => {
      dbp = undefined
      no(r.error)
    }
  }))
export async function idb<T>(store: 'kv' | 'media', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db()
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode),
      r = f(t.objectStore(store))
    t.oncomplete = () => ok(r.result as T)
    t.onabort = t.onerror = () =>
      no(
        t.error?.name === 'QuotaExceededError'
          ? new Error(
              'This device is out of space. Erase a deleted project in Recover projects, or delete one you don’t need, and try again.',
            )
          : t.error,
      )
  })
}
export async function getData<T>(key: string, d: T): Promise<T> {
  try {
    const s = desktop ? await desktop.getData(key) : await idb<string | undefined>('kv', 'readonly', s => s.get(key))
    return s ? JSON.parse(s) : d
  } catch {
    return d
  }
}
export async function setData(key: string, v: unknown) {
  const s = v == null ? null : JSON.stringify(v)
  try {
    if (desktop) await desktop.setData(key, s)
    else await idb('kv', 'readwrite', k => (s == null ? k.delete(key) : k.put(s, key)))
  } catch (e) {
    console.warn(e)
  }
}
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise(res => {
    const i = document.createElement('input')
    i.type = 'file'
    i.accept = accept
    i.multiple = multiple
    i.onchange = () => res([...(i.files ?? [])])
    i.oncancel = () => res([])
    i.style.display = 'none'
    document.body.append(i)
    i.click()
    setTimeout(() => i.remove(), 600000)
  })
}
export function download(name: string, b: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Untitled'
