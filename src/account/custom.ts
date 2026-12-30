import { create } from 'zustand'
import { getData, setData } from '../ui/platform'

/** How someone set up their own EditApp: which buttons show, in what order, how big they are, and which keys do what. */
export type Area = 'phone' | 'clip' | 'quick' | 'home' | 'tools'
export interface Custom {
  order: Partial<Record<Area, string[]>>
  hide: Partial<Record<Area, string[]>>
  /** extra buttons in the tool strip, by command name */ extra: string[]
  /** command name → keys; an empty text means no keys */ keys: Record<string, string>
  size: 's' | 'm' | 'l'
  words: boolean
}
const DEF: Custom = { order: {}, hide: {}, extra: [], keys: {}, size: 'm', words: true }
export const useCustom = create<Custom>(() => DEF)
export async function loadCustom() {
  useCustom.setState({ ...DEF, ...(await getData<Partial<Custom>>('custom', {})) })
  paint()
}
export function customize(v: Partial<Custom>) {
  useCustom.setState(v)
  void setData('custom', useCustom.getState())
  paint()
}
const paint = () => {
  const c = useCustom.getState(),
    d = document.documentElement.dataset
  d.btn = c.size
  d.words = c.words ? '' : 'no'
}
export const resetArea = (a: Area) => {
  const c = useCustom.getState()
  customize({ order: { ...c.order, [a]: undefined }, hide: { ...c.hide, [a]: undefined }, ...(a === 'tools' ? { extra: [] } : {}) })
}
/** Put a list in someone's own order, without what they've hidden. New buttons from an update go where they'd normally be. */
export function arrange<T>(a: Area, l: T[], name: (x: T) => string, c = useCustom.getState(), all = false): T[] {
  const o = c.order[a],
    h = c.hide[a] ?? []
  let r = l
  if (o?.length) {
    const at = new Map(o.map((n, i) => [n, i]))
    let last = -1
    r = l
      .map((x, i) => {
        const p = at.get(name(x))
        if (p !== undefined) last = p
        return { x, p: p ?? last + 0.5, i }
      })
      .sort((x, y) => x.p - y.p || x.i - y.i)
      .map(q => q.x)
  }
  return all ? r : r.filter(x => !h.includes(name(x)))
}
/** The keys in a press, written the way menus write them: Ctrl+Shift+D. */
export function combo(e: KeyboardEvent): string {
  if (/^(Control|Shift|Alt|Meta)$/.test(e.key)) return ''
  const k = e.code.startsWith('Key')
    ? e.code.slice(3)
    : e.code.startsWith('Digit')
      ? e.code.slice(5)
      : ((
          {
            BracketLeft: '[',
            BracketRight: ']',
            Comma: ',',
            Period: '.',
            Slash: '/',
            Semicolon: ';',
            Quote: "'",
            Backquote: '`',
            Minus: '-',
            Equal: '=',
            Backslash: '\\',
            Delete: 'Del',
            Escape: 'Esc',
            ArrowUp: 'Up',
            ArrowDown: 'Down',
            ArrowLeft: 'Left',
            ArrowRight: 'Right',
          } as Record<string, string>
        )[e.code] ?? e.key)
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${k}`
}
/** Every command in the menus, by name. App.tsx fills this in. */
export interface Command {
  id: string
  menu: string
  key?: string
  off?: boolean
  run: () => void
}
export const commands: { list: () => Command[] } = { list: () => [] }
/** Which command a press belongs to, once someone has changed the keys. `off` means its old keys do nothing now. */
export function mapped(e: KeyboardEvent): Command | 'off' | null {
  const keys = useCustom.getState().keys
  if (!Object.keys(keys).length) return null
  const c = combo(e)
  if (!c) return null
  const id = Object.keys(keys).find(k => keys[k] === c)
  if (id) return commands.list().find(x => x.id === id) ?? null
  return commands.list().some(x => x.key === c && x.id in keys) ? 'off' : null
}
