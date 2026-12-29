import { create } from 'zustand'
import { uid } from '../core/anim'
import { getData, setData } from '../ui/platform'
import type { Chain } from './fx'
import type { Tone } from './song'

/** Things people saved to use again: effect chains, instrument sounds and remixes. Kept on this device. */
export interface OwnInst { id: string; name: string; inst: string; p: Record<string, number> }
export interface Remix { name: string; speed: number; tone: Tone; semi: number; fx: Chain['fx'] }
export const useOwn = create<{ chains: (Chain & { id: string })[]; insts: OwnInst[]; remixes: (Remix & { id: string })[] }>(() => ({ chains: [], insts: [], remixes: [] }))
let ready = false
export async function loadOwn() { if (ready) return; ready = true; useOwn.setState(await getData('studio-own', { chains: [], insts: [], remixes: [] })) }
const keep = () => void setData('studio-own', useOwn.getState())
export const saveChain = (c: Chain) => { useOwn.setState(s => ({ chains: [{ ...structuredClone(c), id: uid('o') }, ...s.chains.filter(x => x.name !== c.name)] })); keep() }
export const saveInst = (i: Omit<OwnInst, 'id'>) => { useOwn.setState(s => ({ insts: [{ ...structuredClone(i), id: uid('o') }, ...s.insts.filter(x => x.name !== i.name)] })); keep() }
export const saveRemix = (r: Remix) => { useOwn.setState(s => ({ remixes: [{ ...structuredClone(r), id: uid('o') }, ...s.remixes.filter(x => x.name !== r.name)] })); keep() }
export const forgetOwn = (id: string) => { useOwn.setState(s => ({ chains: s.chains.filter(x => x.id !== id), insts: s.insts.filter(x => x.id !== id), remixes: s.remixes.filter(x => x.id !== id) })); keep() }
/** One-tap sounds. `Auto` keeps slowed voices sounding like voices. */
export const REMIXES: Remix[] = [
  { name: 'As it was', speed: 1, tone: 'auto', semi: 0, fx: [] },
  { name: 'Slowed', speed: .85, tone: 'auto', semi: 0, fx: [] },
  { name: 'Slowed + reverb', speed: .82, tone: 'auto', semi: 0, fx: [['reverb', { mix: 34, len: 3.6, dark: .6 }]] },
  { name: 'Bass boosted', speed: 1, tone: 'auto', semi: 0, fx: [['bass', { amt: 75 }]] },
  { name: 'Slow and heavy', speed: .8, tone: 'auto', semi: 0, fx: [['bass', { amt: 60, f: 70 }], ['reverb', { mix: 22, len: 2.8, dark: .6 }]] },
  { name: 'Sped up', speed: 1.2, tone: 'auto', semi: 0, fx: [] },
  { name: 'High and fast', speed: 1.25, tone: 'tape', semi: 0, fx: [] },
  { name: 'Around your head', speed: 1, tone: 'auto', semi: 0, fx: [['spin', {}], ['reverb', { mix: 18, len: 2 }]] },
  { name: 'Lo-fi', speed: .95, tone: 'auto', semi: 0, fx: [['tape', { amt: 65, wob: 45 }], ['filter', { f: 7000 }]] },
  { name: 'From next door', speed: 1, tone: 'auto', semi: 0, fx: [['filter', { f: 420, q: 1 }], ['reverb', { mix: 20, len: 1.2, dark: .8 }]] },
  { name: 'Clear voice', speed: 1, tone: 'auto', semi: 0, fx: [['voice', { amt: 75 }], ['limit', { push: 3 }]] },
]
