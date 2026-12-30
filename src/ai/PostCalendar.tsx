import { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Film } from 'lucide-react'
import { cx } from '../ui/bits'
import { patchClip, type Clip } from './myclips'
import { local, onDay, weeks } from './schedtime'

/** A month of posts. Drag one to another day, or tap it and then tap the day. The time of day stays the same. */
export function PostCalendar({ clips, open }: { clips: Clip[]; open: (id: string) => void }) {
  const today = local(new Date()).slice(0, 10),
    [m, setM] = useState(() => {
      const d = new Date()
      return [d.getFullYear(), d.getMonth()] as [number, number]
    }),
    [held, setHeld] = useState<string | null>(null),
    [over, setOver] = useState(''),
    drag = useRef<{ id: string; x: number; y: number; on: boolean; ghost?: HTMLElement } | null>(null),
    box = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => weeks(m[0], m[1]), [m]),
    by = useMemo(() => {
      const o: Record<string, Clip[]> = {}
      for (const c of clips) if (c.at) (o[c.at.slice(0, 10)] ??= []).push(c)
      for (const l of Object.values(o)) l.sort((a, b) => a.at!.localeCompare(b.at!))
      return o
    }, [clips]),
    free = clips.filter(c => !c.at && !c.posted),
    go = (n: number) =>
      setM(([y, k]) => {
        const d = new Date(y, k + n, 1)
        return [d.getFullYear(), d.getMonth()]
      })
  const move = (id: string, day: string) => {
    const c = clips.find(x => x.id === id)
    if (c && !c.posted && day >= today) patchClip(id, { at: onDay(c.at, day), told: false })
    setHeld(null)
  }
  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-day]') as HTMLElement | null)?.dataset.day ?? ''
  const down = (c: Clip) => (e: React.PointerEvent) => {
    if (c.posted || e.button) return
    drag.current = { id: c.id, x: e.clientX, y: e.clientY, on: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const mv = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return
      d.on = true
      const g = (e.currentTarget as HTMLElement).cloneNode(true) as HTMLElement
      g.className = 'cal-ghost'
      document.body.append(g)
      d.ghost = g
      setHeld(null)
    }
    d.ghost!.style.transform = `translate(${e.clientX - 16}px,${e.clientY - 22}px)`
    const day = dayAt(e.clientX, e.clientY)
    if (day !== over) setOver(day >= today ? day : '')
  }
  const end = (c: Clip, drop: boolean) => (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    d.ghost?.remove()
    setOver('')
    if (!drop) return
    if (d.on) {
      const day = dayAt(e.clientX, e.clientY)
      if (day) move(c.id, day)
    } else setHeld(h => (h === c.id ? null : c.id))
  }
  const chip = (c: Clip) => (
    <button
      key={c.id}
      className={cx('cal-c', held === c.id && 'on', c.posted && 'done')}
      title={`${c.title}${c.at ? ', ' + c.at.slice(11) : ''}`}
      aria-pressed={held === c.id}
      aria-label={`${c.title}${c.at ? `, ${new Date(c.at).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}` : ', no time yet'}`}
      onPointerDown={down(c)}
      onPointerMove={mv}
      onPointerUp={end(c, true)}
      onPointerCancel={end(c, false)}
      onClick={e => {
        e.stopPropagation()
        if (e.detail === 0 && !c.posted) setHeld(h => (h === c.id ? null : c.id))
        if (c.posted) open(c.id)
      }}
      onDoubleClick={() => open(c.id)}
    >
      {c.thumb ? <img src={c.thumb} alt="" draggable={false} /> : <Film size={13} />}
    </button>
  )
  const pick = clips.find(c => c.id === held)
  return (
    <div className="cal" ref={box}>
      <div className="cal-h">
        <button className="x" aria-label="Month before" onClick={() => go(-1)}>
          <ChevronLeft size={18} />
        </button>
        <b aria-live="polite">{new Date(m[0], m[1], 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b>
        <button className="x" aria-label="Next month" onClick={() => go(1)}>
          <ChevronRight size={18} />
        </button>
      </div>
      {free.length > 0 && (
        <div className="cal-free">
          <span>No day yet</span>
          {free.slice(0, 24).map(chip)}
        </div>
      )}
      <div className="cal-g" role="grid" aria-label="Posts this month">
        {rows[0].map(d => (
          <i key={d}>{new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' })}</i>
        ))}
        {rows
          .filter(
            w => w[6] >= today || w.some(d => by[d]) || (w[0].slice(0, 7) < today.slice(0, 7) && w[6].slice(0, 7) < today.slice(0, 7)),
          )
          .flat()
          .map(d => {
            const l = by[d] ?? [],
              off = +d.slice(5, 7) !== m[1] + 1,
              past = d < today,
              can = !!held && !past
            return (
              <div
                key={d}
                role="gridcell"
                data-day={d}
                tabIndex={can ? 0 : -1}
                aria-label={new Date(d + 'T12:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
                className={cx(off && 'd-off', past && 'd-past', d === today && 'd-now', over === d && 'd-over', can && 'd-can')}
                onClick={() => can && move(held!, d)}
                onKeyDown={e => {
                  if (can && e.key === 'Enter') move(held!, d)
                }}
              >
                <u>{+d.slice(8)}</u>
                <span>
                  {l.slice(0, 4).map(chip)}
                  {l.length > 4 && <em>+{l.length - 4}</em>}
                </span>
              </div>
            )
          })}
      </div>
      <p className="c-note">
        {pick ? (
          <>
            Tap a day for “{pick.title}”.{' '}
            <button className="c-link" onClick={() => open(pick.id)}>
              Open it instead
            </button>
          </>
        ) : (
          'Drag a clip to another day, or tap it and then the day. It keeps its time.'
        )}
      </p>
    </div>
  )
}
