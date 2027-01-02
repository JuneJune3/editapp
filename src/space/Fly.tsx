import { useEffect, useRef } from 'react'
import { Box, Circle, Diamond, Eye, Hand as HandIcon, Orbit, RotateCcw, Smartphone, Square, X } from 'lucide-react'
import { cx } from '../ui/bits'
import { preview } from '../ui/playback'
import { seek, set, useS } from '../ui/store'
import {
  allThree,
  anyThree,
  canTilt,
  dropView,
  endRecord,
  flatOnes,
  frontView,
  GLIDES,
  grab,
  drop,
  letGo,
  moveTo,
  record,
  saveView,
  setGlide,
  startTilt,
  stopTilt,
  theCam,
  useCam,
  viewsOf,
} from './cam'
import { nearer, slide, turn, type Hand, type Pose } from './pose'
import './space.css'

/** Lies over the picture while the camera is in your hands. One finger turns it, two fingers slide it and go nearer. `z` is how big a pixel of the edit is on screen. */
export function Fly({ z }: { z: number }) {
  const el = useRef<HTMLDivElement>(null),
    Z = useRef(z),
    rec = useCam(s => s.rec),
    left = useCam(s => s.left)
  Z.current = z
  useEffect(() => {
    set({ sel: [theCam().id], keys: [], mask: null })
    const e = el.current!,
      P = new Map<number, [number, number]>()
    let from: Pose | null = null,
      at = { x: 0, y: 0, d: 0 },
      hand: Hand = 'around'
    const mid = () => {
        const p = [...P.values()].slice(0, 2),
          n = p.length
        return {
          x: p.reduce((s, q) => s + q[0], 0) / n,
          y: p.reduce((s, q) => s + q[1], 0) / n,
          d: n > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0,
        }
      },
      again = () => {
        from = grab()
        at = mid()
      },
      down = (v: PointerEvent) => {
        v.stopPropagation()
        v.preventDefault()
        ;(document.activeElement as HTMLElement)?.blur?.()
        e.setPointerCapture(v.pointerId)
        P.set(v.pointerId, [v.clientX, v.clientY])
        hand = v.button || v.shiftKey ? 'slide' : v.altKey ? 'look' : useCam.getState().hand
        // a second finger goes on from where the first one got to
        if (P.size > 1) drop('fly')
        again()
      },
      move = (v: PointerEvent) => {
        if (!P.has(v.pointerId) || !from) return
        v.stopPropagation()
        P.set(v.pointerId, [v.clientX, v.clientY])
        const n = mid(),
          dx = n.x - at.x,
          dy = n.y - at.y
        if (P.size > 1) moveTo(nearer(slide(from, dx / Z.current, dy / Z.current), n.d / (at.d || 1), hand))
        else if (hand === 'slide') moveTo(slide(from, dx / Z.current, dy / Z.current))
        else moveTo(turn(from, dx * 0.006, dy * 0.006, hand))
      },
      up = (v: PointerEvent) => {
        if (!P.delete(v.pointerId)) return
        v.stopPropagation()
        drop(P.size ? 'fly' : '')
        if (P.size) again()
        else from = null
      }
    let roll = 0
    const wheel = (v: WheelEvent) => {
      v.preventDefault()
      v.stopPropagation()
      if (P.size) return
      from ??= grab()
      roll += v.deltaY
      moveTo(nearer(from, Math.exp(-roll * 0.0012), useCam.getState().hand))
      clearTimeout(still)
      still = window.setTimeout(rest, 220)
    }
    let still = 0
    const rest = () => {
      roll = 0
      from = null
      drop()
    }
    const menu = (v: Event) => v.preventDefault()
    e.addEventListener('pointerdown', down)
    e.addEventListener('pointermove', move)
    e.addEventListener('pointerup', up)
    e.addEventListener('pointercancel', up)
    e.addEventListener('wheel', wheel, { passive: false })
    e.addEventListener('contextmenu', menu)
    return () => {
      clearTimeout(still)
      if (roll) rest()
      endRecord()
      letGo()
      e.removeEventListener('pointerdown', down)
      e.removeEventListener('pointermove', move)
      e.removeEventListener('pointerup', up)
      e.removeEventListener('pointercancel', up)
      e.removeEventListener('wheel', wheel)
      e.removeEventListener('contextmenu', menu)
    }
  }, [])
  return (
    <div ref={el} className={cx('fly', rec && 'fly-on')} role="application" aria-label="Drag to move the camera">
      {rec === 'wait' && <b className="fly-n">{left}</b>}
      {rec === 'on' && (
        <span className="fly-r">
          <i />
          Recording. Drag to move
        </span>
      )}
    </div>
  )
}

const HANDS: [Hand, typeof Orbit, string, string][] = [
  ['around', Orbit, 'Around', 'Go around what you’re looking at'],
  ['slide', HandIcon, 'Slide', 'Slide sideways, up and down'],
  ['look', Eye, 'Look', 'Look around from where you stand'],
]
/** Everything the camera can do, in one place. */
export function CamBar({ shut }: { shut?: () => void }) {
  const c = useS(s => s.project.comps[s.comp]),
    t = useS(s => s.time),
    { hand, glide, rec, tilt } = useCam(),
    views = viewsOf(c),
    near = views.findIndex(v => Math.abs(v - t) < 0.5 / c.fps),
    flat = flatOnes(c).length,
    // a recording has hundreds, and those aren't views anyone saved
    few = views.length <= 24
  return (
    <div className="cb" aria-label="Camera">
      {!anyThree(c) ? (
        <div className="cb-none">
          <p>
            {flat ? 'Nothing is 3D yet, so the camera has nothing to go around.' : 'Add a 3D shape or a clip for the camera to look at.'}
          </p>
          {flat > 0 && (
            <button onClick={allThree}>
              <Box size={15} />
              Make my clips 3D
            </button>
          )}
        </div>
      ) : null}
      <div className="cb-row">
        <div className="cb-seg" role="group" aria-label="What dragging does">
          {HANDS.map(([id, I, n, about]) => (
            <button key={id} title={about} aria-pressed={hand === id} onClick={() => useCam.setState({ hand: id })}>
              <I size={15} />
              {n}
            </button>
          ))}
        </div>
        <button className="cb-i" aria-label="Back to the front" title="Back to the front" disabled={!!rec} onClick={frontView}>
          <RotateCcw size={16} />
        </button>
        {shut && (
          <button className="cb-i" aria-label="Close camera" title="Close" onClick={shut}>
            <X size={16} />
          </button>
        )}
      </div>
      <div className="cb-go">
        <button disabled={!!rec} onClick={saveView}>
          <Diamond size={17} fill={near >= 0 ? 'currentColor' : 'none'} />
          <b>Save view</b>
          <span>Glides from one to the next</span>
        </button>
        <button className={cx(rec && 'on')} onClick={() => void record()}>
          {rec ? <Square size={17} fill="currentColor" /> : <Circle size={17} fill="currentColor" className="dot" />}
          <b>{rec ? 'Stop' : 'Record'}</b>
          <span>Copies your moves as it plays</span>
        </button>
        {canTilt() && (
          <button aria-pressed={tilt} className={cx(tilt && 'on')} onClick={() => (tilt ? stopTilt() : void startTilt())}>
            <Smartphone size={17} />
            <b>Tilt phone</b>
            <span>{tilt ? 'Tap to stop' : 'Your phone is the camera'}</span>
          </button>
        )}
      </div>
      {views.length > 0 && (
        <div className="cb-row">
          <div className="cb-views" aria-label="Saved views">
            {few ? (
              views.map((v, i) => (
                <span key={v} className={cx(i === near && 'on')}>
                  <button
                    aria-label={`View ${i + 1}, at ${v.toFixed(1)} seconds`}
                    onClick={() => {
                      preview.pause()
                      seek(v)
                    }}
                  >
                    {i + 1}
                    <small>{v.toFixed(1)}s</small>
                  </button>
                  {i === near && (
                    <button aria-label={`Remove view ${i + 1}`} onClick={() => dropView(v)}>
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <em>Recorded move, {(views.at(-1)! - views[0]).toFixed(1)} s</em>
            )}
          </div>
          <select className="cb-sel" aria-label="How it glides" value={glide} onChange={e => setGlide(e.target.value)}>
            {GLIDES.map(g => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  )
}
