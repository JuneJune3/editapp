import { create } from 'zustand'

/** Where a picked sound goes: the open project, the song in the studio, a new song, or an empty spot of a template. */
export type To = 'project' | 'studio' | 'new' | 'slot'
export interface Ready {
  name: string
  sound: AudioBuffer
}
interface O {
  open: boolean
  to: To
  slot?: string
  /** the form for sharing is on */ share: boolean
  /** a finished mix, waiting to be shared */ ready?: Ready
}
export const useSounds = create<O>(() => ({ open: false, to: 'project', share: false }))
export const openSounds = (to: To, o: { slot?: string; share?: boolean; ready?: Ready } = {}) =>
  useSounds.setState({ open: true, to, slot: o.slot, share: !!o.share, ready: o.ready })
export const closeSounds = () => useSounds.setState({ open: false, share: false, ready: undefined, slot: undefined })
