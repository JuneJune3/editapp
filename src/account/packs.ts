import { create } from 'zustand'
import { desktop, isNative } from '../ui/platform'

/**
 * Extra downloads the web app can keep for when there's no connection. The Windows and Android apps
 * carry them already. The service worker looks in the same cache (see vite.config.ts).
 */
declare const __PACK__: { cache: string; files: [string, number][] }
/** The beta of the web app keeps its own copy, so the two never tidy each other's away (see vite.config.ts). */
export const PACK_BOX = (location.pathname.startsWith('/beta/') ? 'beta-' : '') + __PACK__.cache
const total = __PACK__.files.reduce((n, f) => n + f[1], 0)
export const PACK_MB = Math.round(total / 1e6)
export const usePack = create<{ state: 'none' | 'get' | 'have'; done: number }>(() => ({ state: 'none', done: 0 }))
const inside = !!desktop || isNative,
  url = (f: string) => new URL('./ai/' + f, location.href).href

export async function packReady(): Promise<boolean> {
  if (usePack.getState().state === 'get') return false
  let have = inside
  if (!have && 'caches' in globalThis)
    try {
      const c = await caches.open(PACK_BOX)
      have = (await Promise.all(__PACK__.files.map(f => c.match(url(f[0]))))).every(Boolean)
    } catch {
      /* private windows */
    }
  usePack.setState({ state: have ? 'have' : 'none' })
  return have
}
let running: Promise<void> | null = null
export const getPack = () =>
  (running ??= (async () => {
    if (!('caches' in globalThis)) throw new Error('This browser can’t keep downloads.')
    usePack.setState({ state: 'get', done: 0 })
    let got = 0
    try {
      const c = await caches.open(PACK_BOX)
      for (const [f] of __PACK__.files) {
        const r = await fetch(url(f), { cache: 'reload' })
        if (!r.ok || !r.body) throw new Error('The download stopped. Try again.')
        const parts: Uint8Array<ArrayBuffer>[] = [],
          rd = r.body.getReader()
        for (;;) {
          const { done, value } = await rd.read()
          if (done) break
          parts.push(value)
          got += value.length
          usePack.setState({ done: Math.min(1, got / total) })
        }
        await c.put(
          url(f),
          new Response(new Blob(parts), { headers: { 'Content-Type': r.headers.get('Content-Type') ?? 'application/octet-stream' } }),
        )
      }
      usePack.setState({ state: 'have', done: 1 })
      void navigator.storage?.persist?.().catch(() => {})
    } catch (e) {
      usePack.setState({ state: 'none', done: 0 })
      throw e instanceof TypeError ? new Error('The download stopped. Check your connection and try again.') : e
    }
  })().finally(() => {
    running = null
  }))
export async function dropPack() {
  await caches.delete(PACK_BOX)
  usePack.setState({ state: 'none', done: 0 })
}
