import { create } from 'zustand'
import { getData, setData } from '../ui/platform'

/** Choices that apply to the whole app on this device. */
export interface Settings {
  /** keep projects in the account, so they show up on every device */
  sync: boolean
  /** add the short "Made with EditApp" ending to exports */
  ending: boolean
  /** draw the preview smaller while it plays, if this device can't keep up */
  ease: boolean
  /** short sounds for messages and calls */
  sounds: boolean
  /** microphone for calls; empty means the usual one */
  mic: string
  /** what the export window starts on: short side in pixels, 0 for the project's own size */
  res: number
  /** Android: install new versions in the background */
  updates: boolean
  /** new versions before everyone else, for people with Plus */
  beta: boolean
  /** the AI on this device: only without a connection, or always */
  here: 'offline' | 'always'
  /** the app's color, for people who support EditApp; empty is the usual orange */
  accent: string
  /** the export choices someone saved as their own */
  out: OutDef | null
}
export interface OutDef {
  fmt: Fmt
  h: number
  fps: number
  q: number
  gw: number
  gf: number
  pic: 'png' | 'jpeg'
  clear: boolean
}
export type Fmt = 'video' | 'gif' | 'frames' | 'frame' | 'bundle' | 'xml' | 'template'
const DEFAULTS: Settings = {
  sync: true,
  ending: false,
  ease: true,
  sounds: true,
  mic: '',
  res: 1080,
  updates: true,
  beta: false,
  here: 'offline',
  accent: '',
  out: null,
}
export const useSettings = create<Settings & { ready: boolean }>(() => ({ ...DEFAULTS, ready: false }))
export const setting = <K extends keyof Settings>(k: K) => useSettings.getState()[k]
export async function loadSettings() {
  useSettings.setState({ ...DEFAULTS, ...(await getData<Partial<Settings>>('settings', {})), ready: true })
}
export function change(v: Partial<Settings>) {
  useSettings.setState(v)
  const { ready, ...s } = useSettings.getState()
  void ready
  void setData('settings', s)
}
