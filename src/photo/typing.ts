import type { TextStyle } from './types'
import { find } from './doc'
import { doc, edit, ps, pset, seal, setOpt } from './store'
import { redraw } from './engine'
import { caret, hit, layout, restyle, splice, styleAt } from './text'
import { setText } from './ops'

/** Typing on the picture. A hidden text box takes the keys, so phones show their keyboard and other languages work. */
class Typing {
  id: string | null = null
  a = 0
  b = 0
  private el: HTMLTextAreaElement | null = null
  private busy = false
  private fresh = false
  blink = 0
  next: Partial<TextStyle> | null = null
  attach(el: HTMLTextAreaElement | null) {
    this.el = el
  }
  get text() {
    return this.id ? find(doc().layers, this.id)?.text : undefined
  }
  start(id: string, at: number, fresh = false) {
    this.id = id
    this.fresh = fresh
    this.a = this.b = at
    this.next = null
    pset({ mode: 'type' })
    this.push()
    this.beat()
  }
  private timer = 0
  private beat() {
    clearInterval(this.timer)
    this.blink = 0
    this.timer = setInterval(() => {
      this.blink ^= 1
      redraw()
    }, 530) as any
  }
  focus() {
    this.el?.focus({ preventScroll: true })
    this.push()
  }
  /** Tell the hidden box what the text and selection are. */
  private push() {
    const e = this.el,
      t = this.text
    if (!e || !t) return
    this.busy = true
    if (e.value !== t.text) e.value = t.text
    e.setSelectionRange(Math.min(this.a, this.b), Math.max(this.a, this.b), this.b < this.a ? 'backward' : 'forward')
    this.busy = false
    pset(s => ({ tick: s.tick + 1 }))
    redraw()
  }
  select(a: number, b: number) {
    this.a = a
    this.b = b
    this.next = null
    this.blink = 0
    this.push()
  }
  all() {
    const t = this.text
    if (t) this.select(0, t.text.length)
  }
  /** The hidden box changed: work out what was typed. */
  input() {
    const e = this.el,
      t = this.text
    if (!e || !t || this.busy) return
    const was = t.text,
      now = e.value.replace(/\r/g, '')
    let p = 0
    while (p < was.length && p < now.length && was[p] === now[p]) p++
    const cur = e.selectionStart
    p = Math.min(p, cur)
    let s = 0
    while (s < was.length - p && s < now.length - p && was[was.length - 1 - s] === now[now.length - 1 - s]) s++
    const st = this.next ? { ...styleAt(t, Math.max(0, p - 1)), ...this.next } : undefined
    this.a = this.b = cur
    setText(this.id!, t => splice(t, p, was.length - s, now.slice(p, now.length - s), st), 'Edit Type Layer', 'typing')
    this.fresh = false
    this.blink = 0
    pset(s => ({ tick: s.tick + 1 }))
  }
  caretMoved() {
    const e = this.el
    if (!e || this.busy || !this.id) return
    const s = e.selectionStart,
      n = e.selectionEnd
    const [a, b] = e.selectionDirection === 'backward' ? [n, s] : [s, n]
    if (a !== this.a || b !== this.b) {
      this.a = a
      this.b = b
      this.next = null
      this.blink = 0
      pset(q => ({ tick: q.tick + 1 }))
      redraw()
    }
  }
  /** Up, down, Home and End follow the lines on the picture. */
  key(e: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; preventDefault(): void }): boolean {
    const t = this.text
    if (!t) return false
    if ((e.key === 'Enter' && (e.ctrlKey || e.metaKey)) || e.key === 'Escape') {
      e.preventDefault()
      this.done()
      return true
    }
    if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) && !e.ctrlKey) {
      const L = layout(t),
        c = caret(t, L, this.b)
      let i: number
      if (e.key === 'Home') i = L.lines[c.line].at
      else if (e.key === 'End') {
        const l = L.lines[c.line]
        i = (l as any).soft ? l.end - 1 : l.end
      } else {
        const n = c.line + (e.key === 'ArrowUp' ? -1 : 1)
        i = n < 0 ? 0 : n >= L.lines.length ? t.text.length : hit(t, L, c.x, L.lines[n].y - 1)
      }
      e.preventDefault()
      this.select(e.shiftKey ? this.a : i, i)
      return true
    }
    return false
  }
  /** Give the picked letters (or everything, when nothing is picked) a new look. */
  style(f: (s: TextStyle) => TextStyle, label = 'Set Character Style', merge?: string) {
    const id = this.id ?? (ps().docs.length ? doc().act[0] : null),
      l = id ? find(doc().layers, id) : null
    if (l?.kind !== 'text') {
      const s = f({ ...ps().opt['type.style'] } as TextStyle)
      setOpt('type', 'style', s)
      return
    }
    const t = l.text!
    if (this.id && this.a === this.b && t.text) {
      const cur = { ...styleAt(t, Math.max(0, this.a - 1)), ...this.next }
      this.next = f(cur)
      pset(s => ({ tick: s.tick + 1 }))
      return
    }
    const [a, b] = this.id && this.a !== this.b ? [Math.min(this.a, this.b), Math.max(this.a, this.b)] : [0, t.text.length]
    setText(id!, t => restyle(t, a, b, f), label, merge)
    const n = f({} as TextStyle)
    setOpt('type', 'style', {
      ...ps().opt['type.style'],
      ...Object.fromEntries(Object.entries(n).filter(([k, v]) => v !== undefined && k !== 'c' && k !== 'size' && !Number.isNaN(v))),
    })
  }
  now(): TextStyle | null {
    const l = this.id ? this.text : find(doc().layers, doc().act[0])?.text
    if (!l) return null
    return { ...styleAt(l, this.id ? Math.max(0, this.a === this.b ? this.a - 1 : Math.min(this.a, this.b)) : 0), ...this.next }
  }
  done() {
    const id = this.id
    if (!id) return
    clearInterval(this.timer)
    const t = this.text
    this.id = null
    this.el?.blur()
    pset({ mode: null })
    seal()
    if (t && !t.text.trim())
      edit('Delete Type Layer', d => {
        const layers = d.layers.filter(l => l.id !== id)
        return layers.length < d.layers.length ? { ...d, layers, act: layers[0] ? [layers[0].id] : [] } : d
      })
    else if (t) edit('Edit Type Layer', d => ({ ...d, layers: rename(d.layers, id, t.text) }))
    void this.fresh
  }
}
const rename = (ls: any[], id: string, s: string): any[] =>
  ls.map(l =>
    l.id === id && /^Text \d+$|^~/.test(l.name)
      ? { ...l, name: s.trim().split('\n')[0].slice(0, 32) }
      : l.kids
        ? { ...l, kids: rename(l.kids, id, s) }
        : l,
  )
export const typing = new Typing()
