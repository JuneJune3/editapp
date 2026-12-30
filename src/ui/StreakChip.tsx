import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Flame } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { cx } from './bits'
import { run, week } from './days'
import { hideStreak, useStreak } from './streak'
import './streak.css'

/** A small flame on the home screen, once there's something to show. */
export function StreakChip() {
  const s = useStreak(),
    [open, setOpen] = useState(false),
    n = run(s.days)
  if (!s.ready || s.off || n < 2) return null
  const today = week(s.days).find(d => d.today)!.on
  return (
    <>
      <button className={cx('sk', !today && 'cold')} aria-label={`${n} days in a row. See your streak`} onClick={() => setOpen(true)}>
        <Flame size={15} fill="currentColor" />
        {n}
      </button>
      {open &&
        createPortal(
          <Sheet
            title={`${n} days in a row`}
            onClose={() => setOpen(false)}
            foot={
              <button className="c-b pri" onClick={() => setOpen(false)}>
                Nice
              </button>
            }
          >
            <ol className="sk-w">
              {week(s.days).map(d => (
                <li key={d.key} className={cx(d.on && 'sk-on', d.today && 'sk-today', d.later && 'sk-later')}>
                  <i>{d.on ? <Check size={16} /> : null}</i>
                  {new Date(d.key + 'T12:00').toLocaleDateString(undefined, { weekday: 'narrow' })}
                </li>
              ))}
            </ol>
            <p className="c-lead">
              {today ? 'Today counts already.' : 'Edit a little today to keep it going.'} Your longest is {s.best}{' '}
              {s.best === 1 ? 'day' : 'days'}.
            </p>
            <p className="c-note">
              A day counts once you’ve made ten changes or finished a video. It’s only for you, and it stays on this device.{' '}
              <button
                className="c-link"
                onClick={() => {
                  hideStreak(true)
                  setOpen(false)
                }}
              >
                Hide my streak
              </button>
            </p>
          </Sheet>,
          document.body,
        )}
    </>
  )
}
