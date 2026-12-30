import { create } from 'zustand'
import { uid } from '../core/anim'
import { getData, setData } from '../ui/platform'
import type { Fx } from './song'
import type { Chain } from './fx'
import type { Tone } from './song'

/** Things people saved to use again: effect chains, instrument sounds and remixes. Kept on this device. */
export interface OwnInst {
  id: string
  name: string
  inst: string
  p: Record<string, number>
}
export interface Remix {
  name: string
  speed: number
  tone: Tone
  semi: number
  fx: Chain['fx']
}
/** A rhythm someone made, by drum, so it works in any song. */
export interface OwnBeat {
  id: string
  name: string
  bpm: number
  swing: number
  len: number
  rows: { inst: string; steps: number[] }[]
}
export const useOwn = create<{
  beats: OwnBeat[]
  chains: (Chain & { id: string })[]
  insts: OwnInst[]
  remixes: (Remix & { id: string })[]
}>(() => ({ beats: [], chains: [], insts: [], remixes: [] }))
let ready = false
export async function loadOwn() {
  if (ready) return
  ready = true
  useOwn.setState(await getData<object>('studio-own', { chains: [], insts: [], remixes: [] }))
}
const keep = () => void setData('studio-own', useOwn.getState())
export const saveChain = (c: Chain) => {
  useOwn.setState(s => ({ chains: [{ ...structuredClone(c), id: uid('o') }, ...s.chains.filter(x => x.name !== c.name)] }))
  keep()
}
export const saveBeat = (b: Omit<OwnBeat, 'id'>) => {
  useOwn.setState(s => ({ beats: [{ ...structuredClone(b), id: uid('o') }, ...s.beats.filter(x => x.name !== b.name)] }))
  keep()
}
export const saveInst = (i: Omit<OwnInst, 'id'>) => {
  useOwn.setState(s => ({ insts: [{ ...structuredClone(i), id: uid('o') }, ...s.insts.filter(x => x.name !== i.name)] }))
  keep()
}
export const saveRemix = (r: Remix) => {
  useOwn.setState(s => ({ remixes: [{ ...structuredClone(r), id: uid('o') }, ...s.remixes.filter(x => x.name !== r.name)] }))
  keep()
}
export const forgetOwn = (id: string) => {
  useOwn.setState(s => ({
    beats: s.beats.filter(x => x.id !== id),
    chains: s.chains.filter(x => x.id !== id),
    insts: s.insts.filter(x => x.id !== id),
    remixes: s.remixes.filter(x => x.id !== id),
  }))
  keep()
}
/** Whether the studio shows every control, or only the ones people use all the time. Remembered on this device. */
export const useFull = create<{ on: boolean }>(() => ({ on: false }))
export const setFull = (on: boolean) => {
  useFull.setState({ on })
  void setData('studio-full', on)
}
export const loadFull = async () => useFull.setState({ on: await getData('studio-full', false) })

/** Things to tick, as many at once as you like. `knob` is what its slider moves. */
export interface Part {
  id: string
  name: string
  type: string
  knob: string
  p: Record<string, number>
  /** can't be on together with this one */ not?: string
}
export const PARTS: Part[] = [
  { id: 'bass', name: 'Bass boost', type: 'bass', knob: 'amt', p: { amt: 65 } },
  { id: 'reverb', name: 'Reverb', type: 'reverb', knob: 'mix', p: { mix: 32, len: 3.2, dark: 0.6 } },
  { id: 'voice', name: 'Clear voice', type: 'voice', knob: 'amt', p: { amt: 65 } },
  { id: 'echo', name: 'Echo', type: 'delay', knob: 'mix', p: { mix: 25 } },
  { id: 'spin', name: 'Around your head', type: 'spin', knob: 'amt', p: { amt: 85 } },
  { id: 'wide', name: 'Wide', type: 'wide', knob: 'w', p: { w: 150 } },
  { id: 'tape', name: 'Lo-fi', type: 'tape', knob: 'amt', p: { amt: 65, wob: 45 } },
  { id: 'door', name: 'From next door', type: 'filter', knob: 'f', p: { f: 420, q: 1 } },
  { id: 'loud', name: 'Louder', type: 'limit', knob: 'push', p: { push: 5 } },
]
export const partOf = (l: Fx[], p: Part) => l.find(f => f.type === p.type && f.on)

export const AS_IT_WAS: Remix = { name: 'As it was', speed: 1, tone: 'auto', semi: 0, fx: [] }
/** Whole mixes in one tap. Single effects aren't here: they're ticks, which add up. `Auto` keeps slowed voices sounding like voices. */
export const REMIXES: Remix[] = [
  AS_IT_WAS,
  { name: 'Slowed + reverb', speed: 0.82, tone: 'auto', semi: 0, fx: [['reverb', { mix: 34, len: 3.6, dark: 0.6 }]] },
  {
    name: 'Slowed + reverb + bass',
    speed: 0.85,
    tone: 'auto',
    semi: 0,
    fx: [
      ['bass', { amt: 65 }],
      ['reverb', { mix: 32, len: 3.2, dark: 0.6 }],
    ],
  },
  {
    name: 'Slowed, deep and clear',
    speed: 0.85,
    tone: 'auto',
    semi: 0,
    fx: [
      ['voice', { amt: 60 }],
      ['bass', { amt: 65 }],
      ['reverb', { mix: 28, len: 3.2, dark: 0.6 }],
    ],
  },
  {
    name: 'Slow and heavy',
    speed: 0.8,
    tone: 'auto',
    semi: 0,
    fx: [
      ['bass', { amt: 80, f: 50 }],
      ['reverb', { mix: 22, len: 2.8, dark: 0.6 }],
    ],
  },
  { name: 'Sped up + reverb', speed: 1.2, tone: 'auto', semi: 0, fx: [['reverb', { mix: 24, len: 2.4 }]] },
  { name: 'High and fast', speed: 1.25, tone: 'tape', semi: 0, fx: [] },
  {
    name: 'Around your head + reverb',
    speed: 1,
    tone: 'auto',
    semi: 0,
    fx: [
      ['spin', {}],
      ['reverb', { mix: 18, len: 2 }],
    ],
  },
  {
    name: 'Lo-fi night',
    speed: 0.92,
    tone: 'auto',
    semi: 0,
    fx: [
      ['tape', { amt: 65, wob: 45 }],
      ['reverb', { mix: 18, len: 2 }],
    ],
  },
  {
    name: 'Party next door',
    speed: 1,
    tone: 'auto',
    semi: 0,
    fx: [
      ['filter', { f: 420, q: 1 }],
      ['bass', { amt: 45 }],
      ['reverb', { mix: 20, len: 1.2, dark: 0.8 }],
    ],
  },
  {
    name: 'Clear and loud',
    speed: 1,
    tone: 'auto',
    semi: 0,
    fx: [
      ['voice', { amt: 75 }],
      ['limit', { push: 3 }],
    ],
  },
]
