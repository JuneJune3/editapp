import { create } from 'zustand'
import { setting } from '../account/settings'
import { useNet } from '../cloud/net'
import { flush } from './library'
import { desktop, getData, isNative, setData } from './platform'
import { toast } from './store'

declare const __VERSION__: string
export const VERSION = desktop?.version || __VERSION__
/** New versions. The web app is always the newest one; Windows points to the download; Android installs it by itself. */
interface U { state: 'idle' | 'look' | 'ok' | 'new' | 'get' | 'ready'; version: string; done: number; /** Android: the one-time permission to install updates */ allowed: boolean; /** Android 11 and older need a tap */ tap: boolean; asked: boolean }
export const useUpdate = create<U>(() => ({ state: 'idle', version: '', done: 0, allowed: true, tap: false, asked: true }))

interface Up { updateState(o: { auto: boolean }): Promise<any>; updateCheck(o: { now: boolean }): Promise<any>; updateInstall(): Promise<any>; updateAllow(): Promise<any>; addListener(n: 'update', f: (s: any) => void): Promise<unknown> }
let plug: { p: Up } | null = null
const native = async () => plug ??= { p: (await import('@capacitor/core')).registerPlugin<Up>('EditAppNative') }
const got = (s: any) => useUpdate.setState({ state: s.state ?? 'idle', version: s.version ?? '', done: s.done ?? 0, allowed: s.allowed !== false, tap: !!s.tap })

export async function checkUpdate(byHand = false) {
  if (desktop) {
    useUpdate.setState({ state: 'look' })
    const v = await desktop.update(); return useUpdate.setState(v ? { state: 'new', version: v } : { state: 'ok' })
  }
  if (isNative) got(await (await native()).p.updateCheck({ now: byHand }))
}
export async function installUpdate() {
  if (desktop) return desktop.link('releases')
  if (!isNative) return
  const { p } = await native(); if (!useUpdate.getState().allowed) return allowUpdates()
  if (useUpdate.getState().state === 'new') got(await p.updateCheck({ now: true }))   // seen, but not downloaded yet
  if (useUpdate.getState().state !== 'ready') return
  if (!useUpdate.getState().tap) { toast('EditApp closes to finish updating. Open it again in a moment.'); await flush(); await new Promise(r => setTimeout(r, 1800)) }
  got(await p.updateInstall())
}
/** Opens Android's own switch for "may install apps". It only has to be done once. */
export async function allowUpdates() { got(await (await native()).p.updateAllow()) }
export const skipAsk = () => { useUpdate.setState({ asked: true }); void setData('update-asked', true) }

/** Say so once after the app has been updated. */
async function fresh() {
  const was = await getData<string | null>('version', null); if (was === VERSION) return
  await setData('version', VERSION); if (was) toast(`EditApp was updated to version ${VERSION}.`, false, { label: 'What’s new', run: () => desktop ? desktop.link('releases') : window.open('https://github.com/JuneJune3/editapp/releases', '_blank') })
}
export async function startUpdates() {
  if (desktop || isNative) void fresh()
  if (desktop) return void checkUpdate().catch(() => useUpdate.setState({ state: 'idle' }))
  if (!isNative) return
  const { p } = await native()
  await p.addListener('update', got); got(await p.updateState({ auto: setting('updates') }))
  useUpdate.setState({ asked: await getData('update-asked', false) })
  const look = () => { if (setting('updates') && useNet.getState().on) void p.updateCheck({ now: false }).then(got).catch(() => {}) }
  look(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { void p.updateState({ auto: setting('updates') }).then(got); look() } })
}
export async function autoUpdates(on: boolean) { if (isNative) got(await (await native()).p.updateState({ auto: on })) }
