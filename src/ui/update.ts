import { create } from 'zustand'
import { change, setting } from '../account/settings'
import { usePlusState, plusKnown } from '../plus/pack'
import { betaOn, hop } from './beta'
import { useNet } from '../cloud/net'
import { flush } from './library'
import { desktop, getData, isNative, setData } from './platform'
import { toast } from './store'

declare const __VERSION__: string
export const VERSION = desktop?.version || __VERSION__
/** New versions. The web app is always the newest one; Windows points to the download; Android installs it by itself. */
interface U {
  state: 'idle' | 'look' | 'ok' | 'new' | 'get' | 'ready'
  version: string
  done: number
  /** Android: the one-time permission to install updates */ allowed: boolean
  /** Android 11 and older need a tap */ tap: boolean
  asked: boolean
}
export const useUpdate = create<U>(() => ({ state: 'idle', version: '', done: 0, allowed: true, tap: false, asked: true }))

interface Up {
  updateState(o: { auto: boolean; beta?: boolean }): Promise<any>
  updateCheck(o: { now: boolean }): Promise<any>
  updateInstall(): Promise<any>
  updateAllow(): Promise<any>
  addListener(n: 'update', f: (s: any) => void): Promise<unknown>
}
let plug: { p: Up } | null = null
const native = async () => (plug ??= { p: (await import('@capacitor/core')).registerPlugin<Up>('EditAppNative') })
const got = (s: any) =>
  useUpdate.setState({ state: s.state ?? 'idle', version: s.version ?? '', done: s.done ?? 0, allowed: s.allowed !== false, tap: !!s.tap })

export async function checkUpdate(byHand = false) {
  if (desktop) {
    useUpdate.setState({ state: 'look' })
    const v = await desktop.update(betaOn())
    return useUpdate.setState(v ? { state: 'new', version: v } : { state: 'ok' })
  }
  if (isNative) got(await (await native()).p.updateCheck({ now: byHand }))
}
export async function installUpdate() {
  if (desktop) return desktop.link('releases', useUpdate.getState().version)
  if (!isNative) return
  const { p } = await native()
  if (!useUpdate.getState().allowed) return allowUpdates()
  if (useUpdate.getState().state === 'new') got(await p.updateCheck({ now: true })) // seen, but not downloaded yet
  if (useUpdate.getState().state !== 'ready') return
  if (!useUpdate.getState().tap) {
    toast('EditApp closes to finish updating. Open it again in a moment.')
    await flush()
    await new Promise(r => setTimeout(r, 1800))
  }
  got(await p.updateInstall())
}
/** Opens Android's own switch for "may install apps". It only has to be done once. */
export async function allowUpdates() {
  got(await (await native()).p.updateAllow())
}
export const skipAsk = () => {
  useUpdate.setState({ asked: true })
  void setData('update-asked', true)
}

/** Say so once after the app has been updated. */
async function fresh() {
  const was = await getData<string | null>('version', null)
  if (was === VERSION) return
  await setData('version', VERSION)
  if (was)
    toast(`EditApp was updated to version ${VERSION}.`, false, {
      label: 'What’s new',
      run: () =>
        desktop
          ? desktop.link('releases', VERSION)
          : window.open(`https://github.com/JuneJune3/editapp/releases/tag/v${VERSION}`, '_blank'),
    })
}
export async function startUpdates() {
  if (desktop || isNative) void fresh()
  if (desktop) {
    if (setting('beta')) await plusKnown()
    return void checkUpdate().catch(() => useUpdate.setState({ state: 'idle' }))
  }
  if (!isNative) return void hop(VERSION).catch(console.warn)
  const { p } = await native()
  await p.addListener('update', got)
  got(await p.updateState({ auto: setting('updates') }))
  useUpdate.setState({ asked: await getData('update-asked', false) })
  // the phone also looks for updates with the app closed, so it's told whenever the answer changes
  const tell = async () => {
    await plusKnown()
    const s = usePlusState.getState().s
    if (s === 'on' || s === 'no') got(await p.updateState({ auto: setting('updates'), beta: betaOn() }))
  }
  usePlusState.subscribe((a, b) => {
    if (a.s !== b.s) void tell()
  })
  if (setting('beta')) await tell()
  const look = () => {
    if (setting('updates') && useNet.getState().on)
      void p
        .updateCheck({ now: false })
        .then(got)
        .catch(() => {})
  }
  look()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void p.updateState({ auto: setting('updates') }).then(got)
      look()
    }
  })
}
/** The switch in Settings. Turning it on looks right away; turning it off means waiting for the next version everyone gets. */
export async function setBeta(on: boolean) {
  change({ beta: on })
  if (isNative) {
    got(await (await native()).p.updateState({ auto: setting('updates'), beta: betaOn() }))
    if (on) await checkUpdate(true)
  } else if (desktop) await checkUpdate()
  else {
    await flush()
    if (!(await hop(VERSION, true)))
      toast(on ? 'You’ll get the next beta as soon as there is one.' : 'You’ll get new versions when everyone does.')
  }
}
export async function autoUpdates(on: boolean) {
  if (isNative) got(await (await native()).p.updateState({ auto: on }))
}
