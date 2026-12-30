import { useEffect } from 'react'
import { create } from 'zustand'
import { ChevronLeft, X } from 'lucide-react'
import { cx } from '../ui/bits'
import type { Template } from './api'

export type View = 'feed' | 'one' | 'creator' | 'publish' | 'page'
/** `page`: the templates page is open underneath, so closing something on top goes back to it, still scrolled where it was. */
export const ui = create<{
  open: boolean
  page: boolean
  view: View
  t: Template | null
  who: string
  /** a template by them, which tells their profiles apart */ by?: string
  rev: number
  /** what scrolling goes through, and where Back goes */ list: Template[]
  from: View
}>(() => ({ list: [], from: 'feed', open: false, page: false, view: 'feed', t: null, who: '', rev: 0 }))
/** Something was shared, reported or taken away: lists load again. */
export const again = () => ui.setState(s => ({ rev: s.rev + 1 }))
export const openTemplates = (view: View = 'feed') => ui.setState({ open: true, page: view === 'feed', view, t: null })
export const openTemplate = (t: Template, list: Template[] = [t]) =>
  ui.setState(s => ({ open: true, view: 'one', t, list, from: s.open && s.view === 'page' ? 'page' : 'feed' }))
/** From one template back to where it was opened. */
export const back = () => (ui.getState().from === 'page' ? ui.setState({ view: 'page', from: 'feed' }) : shut())
export const openCreator = (who: string, by?: string) => ui.setState({ open: true, view: 'page', who, by })
export const makeTemplate = () => openTemplates('publish')
export const leave = () => ui.setState({ open: false, page: false, view: 'feed' })
const shut = () => (ui.getState().page && ui.getState().view !== 'feed' ? ui.setState({ view: 'feed' }) : leave())
export const go = (view: View, t: Template | null = ui.getState().t) => ui.setState(view === 'feed' ? { view, t, page: true } : { view, t })

export function Shell({
  title,
  back,
  children,
  foot,
  wide,
}: {
  title: string
  back?: View
  children: React.ReactNode
  foot?: React.ReactNode
  wide?: boolean
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        shut()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [])
  return (
    <div
      className="c-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) shut()
      }}
    >
      <div
        className={cx('c-sheet tp-sheet', wide && 'wide')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={e => e.stopPropagation()}
      >
        <header>
          {back && (
            <button className="x" aria-label="Back" onClick={() => go(back)}>
              <ChevronLeft size={18} />
            </button>
          )}
          <h2>{title}</h2>
          <button className="x" aria-label="Close" onClick={shut}>
            <X size={18} />
          </button>
        </header>
        <div className="c-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

export const n = (x: number) => (x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : String(x))
export const need = (t: Template) => `${t.slots} ${t.photos ? 'photo' : 'clip'}${t.slots === 1 ? '' : 's'} · ${secs(t.dur)}`
export const secs = (d: number) => (d < 60 ? `${Math.round(d)}s` : `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`)
