import { useRef, useState } from 'react'
import { FileBox, ImagePlus, Plus, Trash2, Undo2, Video } from 'lucide-react'
import { Pic } from './SolidEdit'
import { fitPaths, profile, SOLIDS, tidyLine } from '../core/mesh'

import type { Layer, MeshKind } from '../core/types'
import { SHAPES, shapePaths } from '../engine/raster'
import { Sheet, shut } from '../ai/Tools'
import { cx, Slider } from '../ui/bits'
import { fail, get, set, useS } from '../ui/store'
import { addDrawn, addModel, addScene, addSolid, pickPics } from './solid'
import { SCENES } from './scenes'
import './space.css'

/** Small pictures of the solids, drawn by hand. Two tones and a light side, like the real ones. */
const ART: Partial<Record<MeshKind, React.ReactNode>> = {
  cube: (
    <>
      <path className="a" d="M24 6 42 15 24 24 6 15Z" />
      <path className="b" d="M6 15 24 24V43L6 34Z" />
      <path className="c" d="M42 15 24 24V43L42 34Z" />
    </>
  ),
  ball: (
    <>
      <circle className="b" cx="24" cy="24" r="18" />
      <path className="c" d="M38 12.7A18 18 0 1 1 9 34 22 22 0 0 0 38 12.7Z" />
      <circle className="a" cx="18" cy="17" r="5" />
    </>
  ),
  cylinder: (
    <>
      <path className="b" d="M10 12V36C10 40 16 43 24 43S38 40 38 36V12Z" />
      <path className="c" d="M27 18V43C34 42.500 38 39.500 38 36V12Z" />
      <ellipse className="a" cx="24" cy="12" rx="14" ry="6" />
    </>
  ),
  cone: (
    <>
      <path className="b" d="M24 5 8 37C8 41 15 43 24 43S40 41 40 37Z" />
      <path className="c" d="M24 5 28 43C36 42.300 40 40 40 37Z" />
    </>
  ),
  pyramid: (
    <>
      <path className="b" d="M24 6 5 35 27 43Z" />
      <path className="c" d="M24 6 43 33 27 43Z" />
    </>
  ),
  ring: (
    <>
      <path className="b" fillRule="evenodd" d="M24 6A18 18 0 1 1 24 42 18 18 0 1 1 24 6ZM24 16A8 8 0 1 0 24 32 8 8 0 1 0 24 16Z" />
      <path className="a" d="M9 17A17 17 0 0 1 24 8V12A13 13 0 0 0 12.500 19Z" />
    </>
  ),
}
type Tab = 'shapes' | 'scenes' | 'draw'
const TABS: [Tab, string][] = [
  ['shapes', 'Shapes'],
  ['scenes', 'Scenes'],
  ['draw', 'Draw your own'],
]
/** After something was added: its settings on a phone, its panel on a computer. */
const after = async () => {
  shut()
  if (get().mode === 'mobile') (await import('../mobile/ops')).open('solid')
}
export function openCamera() {
  shut()
  if (get().mode === 'mobile') void import('../mobile/ops').then(m => m.open('cam'))
  else set({ tool: 'camera' })
}

export const Shapes3D = () => <SpacePanel />
export const Scenes3D = () => <SpacePanel first="scenes" />
export const Draw3D = () => <SpacePanel first="draw" />
function SpacePanel({ first = 'shapes' }: { first?: Tab }) {
  const [tab, setTab] = useState<Tab>(first)
  return (
    <Sheet title="3D" wide>
      <div className="ai-seg sp-tabs">
        {TABS.map(([id, n]) => (
          <button key={id} className={cx(tab === id && 'on')} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {n}
          </button>
        ))}
      </div>
      {tab === 'shapes' && (
        <>
          <div className="sp-grid">
            {SOLIDS.map(s => (
              <button
                key={s.kind}
                onClick={() => {
                  addSolid(s.kind)
                  void after()
                }}
              >
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  {ART[s.kind]}
                </svg>
                {s.name}
              </button>
            ))}
          </div>
          <button
            className="sp-wide"
            onClick={() => {
              void addModel()
                .then(l => l && after())
                .catch(fail)
            }}
          >
            <FileBox size={20} />
            <span>
              <b>Bring in a 3D model</b>
              <small>A .glb, .gltf, .obj or .stl file you have</small>
            </span>
          </button>
          <button className="sp-wide" onClick={openCamera}>
            <Video size={20} />
            <span>
              <b>Move the camera</b>
              <small>Save views, or record it with your finger</small>
            </span>
          </button>
          <p className="c-note">You can put photos and videos on the sides of every shape.</p>
        </>
      )}
      {tab === 'scenes' && <Scenes />}
      {tab === 'draw' && <Draw />}
    </Sheet>
  )
}
function Scenes() {
  const [pics, setPics] = useState<string[]>([]),
    all = useS(s => s.project.assets)
  return (
    <>
      <div className="sp-pics">
        <button onClick={() => void pickPics().then(x => x.length && setPics(p => [...p, ...x]))}>
          <ImagePlus size={17} />
          Add your pictures
        </button>
        {pics.map((id, i) =>
          all[id] ? (
            <button key={id} className="t" aria-label={`Take ${all[id].name} out`} onClick={() => setPics(pics.filter((_, k) => k !== i))}>
              <Pic a={all[id]} />
            </button>
          ) : null,
        )}
      </div>
      <p className="c-note">{pics.length ? 'Now pick a scene.' : 'Or pick a scene first and add your pictures after.'} Videos work too.</p>
      <div className="sp-scenes">
        {SCENES.map(s => (
          <button
            key={s.id}
            onClick={() => {
              addScene(s.id, pics)
              shut()
            }}
          >
            <img src={`./tpl/s-3d${s.id}.jpg`} alt="" loading="lazy" />
            <b>{s.name}</b>
            <span>{s.about}</span>
          </button>
        ))}
      </div>
    </>
  )
}

const READY = SHAPES.filter(s => !['Path', 'Line', 'Rectangle'].includes(s))
/** The outlines of a flat shape, for the drawing pad: from 0 to 100. */
const outlineOf = (kind: string) =>
  shapePaths(
    {
      shape: { kind },
      p: { w: { v: 80 }, h: { v: 80 }, points: { v: kind === 'Polygon' ? 6 : 5 }, inner: { v: kind === 'Ring' ? 60 : 45 } },
    } as unknown as Layer,
    0,
  ).map(p => p.pts.map(q => [q[0] + 50, q[1] + 50]))
const line = (p: number[][], close: boolean) =>
  p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('') + (close ? 'Z' : '')
function Draw() {
  const [how, setHow] = useState<'draw' | 'spin'>('draw'),
    [pen, setPen] = useState<'curve' | 'corner'>('curve'),
    [done, setDone] = useState<number[][][]>([]),
    [now, setNow] = useState<number[][]>([]),
    [thick, setThick] = useState(30),
    pad = useRef<SVGSVGElement>(null),
    spin = how === 'spin',
    at = (e: React.PointerEvent) => {
      const b = pad.current!.getBoundingClientRect(),
        f = (v: number) => Math.max(0, Math.min(100, v))
      return [f(((e.clientX - b.left) / b.width) * 100), f(((e.clientY - b.top) / b.height) * 100)]
    },
    finish = (p: number[][], straight: boolean) => {
      const q = tidyLine(p, !spin, straight, straight ? 0.01 : 1.1)
      setNow([])
      if (q.length < (spin ? 2 : 3)) return
      setDone(d => (spin ? [q] : [...d, q]))
    }
  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    const p = at(e)
    if (pen === 'corner') {
      const a = now[0]
      if (a && now.length > 2 && !spin && Math.hypot(a[0] - p[0], a[1] - p[1]) < 6) return finish(now, true)
      return setNow([...now, p])
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setNow([p])
  }
  const go = (e: React.PointerEvent) => {
    if (pen === 'corner' || !now.length || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const p = at(e),
      l = now.at(-1)!
    if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.6) setNow([...now, p])
  }
  const add = () => {
    const ps = now.length > 1 && pen === 'corner' ? (spin ? [now] : [...done, now]) : done
    if (spin) {
      const p = profile(ps[0].map(q => [q[0] - 50, q[1]]))
      if (!p) return
      const xs = ps[0].map(q => Math.abs(q[0] - 50)),
        ys = ps[0].map(q => q[1])
      addDrawn('spin', [p], (Math.max(...xs) * 2) / (Math.max(...ys) - Math.min(...ys)), 1)
    } else {
      const f = fitPaths(ps)
      if (!f) return
      addDrawn('draw', f.paths, f.w / f.h, thick / 100)
    }
    void after()
  }
  const ready = done.length > 0 || (pen === 'corner' && now.length > (spin ? 1 : 2))
  return (
    <div className="sp-draw">
      <div className="ai-seg">
        {(
          [
            ['draw', 'Give it thickness'],
            ['spin', 'Spin it around'],
          ] as const
        ).map(([id, n]) => (
          <button
            key={id}
            className={cx(how === id && 'on')}
            aria-pressed={how === id}
            onClick={() => {
              setHow(id)
              setDone([])
              setNow([])
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="c-note">
        {spin
          ? 'Draw the right side of a cup, a vase or a bottle, from top to bottom. It spins around the dashed line.'
          : 'Draw the outline with your finger. Another outline inside it makes a hole.'}
      </p>
      <svg
        ref={pad}
        className="sp-pad"
        viewBox="0 0 100 100"
        role="application"
        aria-label="Drawing pad"
        onPointerDown={down}
        onPointerMove={go}
        onPointerUp={() => pen === 'curve' && now.length && finish(now, false)}
      >
        {spin && <line x1="50" x2="50" y1="2" y2="98" />}
        <path className="d" fillRule="evenodd" d={done.map(p => line(p, !spin)).join('')} style={spin ? { fill: 'none' } : undefined} />
        {spin && done[0] && (
          <path
            className="m"
            d={line(
              done[0].map(q => [100 - q[0], q[1]]),
              false,
            )}
          />
        )}
        {now.length > 0 && <path className="n" d={line(now, false)} />}
        {pen === 'corner' && now.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={i ? 1.4 : 2.6} />)}
      </svg>
      <div className="sp-row">
        <div className="ai-seg">
          {(
            [
              ['curve', 'Draw'],
              ['corner', 'Tap corners'],
            ] as const
          ).map(([id, n]) => (
            <button
              key={id}
              className={cx(pen === id && 'on')}
              aria-pressed={pen === id}
              onClick={() => {
                setPen(id)
                setNow([])
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <button
          className="sp-i"
          aria-label="Undo the last line"
          disabled={!done.length && !now.length}
          onClick={() => (now.length ? setNow(now.slice(0, -1)) : setDone(done.slice(0, -1)))}
        >
          <Undo2 size={16} />
        </button>
        <button
          className="sp-i"
          aria-label="Start over"
          disabled={!done.length && !now.length}
          onClick={() => {
            setDone([])
            setNow([])
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>
      {!spin && (
        <>
          <div className="sp-ready" aria-label="Ready-made outlines">
            {READY.map(k => (
              <button
                key={k}
                aria-label={k}
                title={k}
                onClick={() => {
                  setNow([])
                  setDone(outlineOf(k))
                }}
              >
                <svg viewBox="0 0 100 100">
                  <path
                    fillRule="evenodd"
                    d={outlineOf(k)
                      .map(p => line(p, true))
                      .join('')}
                  />
                </svg>
              </button>
            ))}
          </div>
          <div className="cap-row">
            <label>Thick</label>
            <Slider v={thick} min={2} max={120} label="Thickness" on={setThick} />
            <b>{Math.round(thick)}%</b>
          </div>
        </>
      )}
      <button className="c-b pri" disabled={!ready} onClick={add}>
        <Plus size={16} />
        Make it 3D
      </button>
    </div>
  )
}
