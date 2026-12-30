import { create } from 'zustand'

/** Whether this device has a connection. The editor itself never needs one. */
export const useNet = create<{ on: boolean }>(() => ({ on: navigator.onLine }))
export const online = () => useNet.getState().on
addEventListener('online', () => useNet.setState({ on: true }))
addEventListener('offline', () => useNet.setState({ on: false }))
/** Run something each time the connection comes back. */
export const whenBack = (f: () => void) =>
  useNet.subscribe((a, b) => {
    if (a.on && !b.on) f()
  })
/** Turns "Failed to fetch" and friends into something a person can act on. */
export const plain = (e: unknown): Error => {
  const m = e instanceof Error ? e.message : typeof (e as any)?.message === 'string' ? (e as any).message : String(e)
  return new Error(
    /fetch|network|load failed|timed? ?out/i.test(m) ? 'You’re offline, or the connection dropped. Try again in a moment.' : m,
  )
}
