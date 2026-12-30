import { create } from 'zustand'
import { shareLink } from '../cloud/Cloud'
import { linkTo } from '../cloud/linkparse'
import { packLook } from '../core/lookLink'
import { lookOf, type TextPreset } from '../core/textPresets'
import { FONTS } from './persist'
import { getData, setData } from './platform'
import { comp, fail, toast } from './store'

/** Text looks people keep for themselves, on this device. */
const st = create<{ l: TextPreset[] }>(() => ({ l: [] })),
  SLOT = 'text-looks',
  MOST = 60
export const useLooks = () => st(s => s.l)
export const loadLooks = async () => {
  const l = await getData<TextPreset[]>(SLOT, [])
  st.setState({ l: Array.isArray(l) ? l.filter(p => p?.id && p.font && p.fill) : [] })
}
const save = (l: TextPreset[]) => {
  st.setState({ l })
  void setData(SLOT, l)
}
let n = 0
export function addLook(p: TextPreset): TextPreset {
  const l = { ...p, id: `my${Date.now().toString(36)}${n++}`, cat: 'Yours' as const }
  save([l, ...st.getState().l].slice(0, MOST))
  return l
}
export function keepLook(layer: string, name: string): boolean {
  const l = comp().layers.find(x => x.id === layer),
    p = l && lookOf(l, name.trim() || `Look ${st.getState().l.length + 1}`)
  if (!p) return false
  addLook(p)
  toast(`“${p.name}” is under Yours now.`)
  return true
}
export const dropLook = (id: string) => save(st.getState().l.filter(p => p.id !== id))
/** The whole look is in the link, so nothing is stored anywhere. A font you added yourself can't travel with it. */
export function sendLook(p: TextPreset) {
  if (!FONTS.includes(p.font)) toast(`${p.font} is a font you added. Whoever opens this gets the look with Montserrat instead.`)
  void shareLink(`${p.name}: a text look from EditApp`, linkTo('look', packLook(p))).catch(fail)
}
