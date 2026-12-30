import { create as create$ } from 'zustand'
import { useEffect, useState } from 'react'

/** Rename and delete questions, drawn by the app because the desktop shell has no built-in prompt box. */
export const useAsk = create$<{ q: { title: string; text?: string; value?: string; ok: string; run(v: string): void } | null }>(() => ({
  q: null,
}))
export function Ask() {
  const q = useAsk(s => s.q),
    [v, setV] = useState(''),
    shut = () => useAsk.setState({ q: null })
  useEffect(() => setV(q?.value ?? ''), [q])
  if (!q) return null
  const done = () => {
    const n = v.trim().slice(0, 80)
    if (q.value !== undefined && !n) return
    shut()
    q.run(n)
  }
  return (
    <div
      className="m-veil mid"
      onClick={e => {
        if (e.target === e.currentTarget) shut()
      }}
    >
      <form
        className="m-ask"
        role="dialog"
        aria-label={q.title}
        onSubmit={e => {
          e.preventDefault()
          done()
        }}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Escape') shut()
        }}
      >
        <h2>{q.title}</h2>
        {q.text && <p>{q.text}</p>}
        {q.value !== undefined && (
          <input autoFocus aria-label={q.title} value={v} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} />
        )}
        <div className="m-btns lg">
          <button type="button" onClick={shut}>
            Cancel
          </button>
          <button className="pri" autoFocus={q.value === undefined}>
            {q.ok}
          </button>
        </div>
      </form>
    </div>
  )
}
