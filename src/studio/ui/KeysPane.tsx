import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Magnet, MousePointer2, Pencil, Save, SlidersHorizontal, Trash2, Waves, ZoomIn, ZoomOut } from 'lucide-react'
import { uid } from '../../core/anim'
import { Btn, cx, drag, Pick } from '../../ui/bits'
import { deck } from '../deck'
import { DRUMS } from '../drums'
import { forgetOwn, saveInst, useOwn, useFull } from '../presets'
import { HUES, inScale, NOTES, noteName, SCALES, type Note } from '../song'
import { CHORDS, edit, editNotes, notesOf, put, quantize, settleEdit, ss, strum, useStudio } from '../store'
import { INSTS, instVal, KNOBS } from '../synth'
import { PatBar } from './BeatPane'
import { ask, Dial, useFrame } from './parts'

const LO = 21,
  HI = 108,
  black = (k: number) => [1, 3, 6, 8, 10].includes(k % 12)
const TUNE = { id: 'tune', name: 'Tune', min: -24, max: 24, d: 0, unit: 'st' }
/** Every key from low to high, and time from left to right. */
export function KeysPane({ touch }: { touch?: boolean }) {
  const full = useFull(f => f.on)
  const s = useStudio(q => q.song)!,
    pid = useStudio(q => q.pat),
    cid = useStudio(q => q.chan),
    sel = useStudio(q => q.notes),
    p = s.pats.find(q => q.id === pid)!,
    ch = s.chans.find(c => c.id === cid),
    notes = notesOf(p, cid),
    hue = HUES[ch?.c ?? 0]
  const [z, setZ] = useState(touch ? 26 : Math.max(20, Math.min(64, (innerWidth - 70) / (p?.len ?? 16)))),
    [grid, setGrid] = useState(1),
    [chord, setChord] = useState('One note'),
    [mode, setMode] = useState<'draw' | 'pick'>('draw'),
    [knobs, setKnobs] = useState(false),
    [last, setLast] = useState(4),
    H = touch ? 22 : 17,
    KW = touch ? 46 : 58,
    W = p.len * z,
    T = (HI - LO + 1) * H
  const box = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null),
    vel = useRef<HTMLCanvasElement>(null),
    ph = useRef<HTMLDivElement>(null),
    [mq, setMq] = useState<{ x: number; y: number; w: number; h: number } | null>(null),
    own = useOwn(o => o.insts)
  useEffect(() => {
    const b = box.current!,
      mid = notes.length
        ? (Math.min(...notes.map(n => n.k)) + Math.max(...notes.map(n => n.k))) / 2
        : /bass|808|sub/.test(ch?.inst ?? '')
          ? 38
          : 62
    b.scrollTop = (HI - mid) * H - b.clientHeight / 2
  }, [cid, pid])
  useLayoutEffect(() => {
    const r = Math.min(2, devicePixelRatio || 1),
      c = cv.current!
    c.width = Math.min(8192, W * r)
    c.height = T * r
    const x = c.getContext('2d')!
    x.scale(c.width / W, r)
    const css = getComputedStyle(c),
      line = css.getPropertyValue('--ln').trim() || '#000'
    for (let k = LO; k <= HI; k++) {
      const y = (HI - k) * H
      x.fillStyle = black(k) ? '#ffffff05' : '#ffffff0b'
      x.fillRect(0, y, W, H - 1)
      if (s.scale !== 'All notes' && !inScale(s, k)) {
        x.fillStyle = '#0000004d'
        x.fillRect(0, y, W, H - 1)
      }
      if ((k - s.root) % 12 === 0) {
        x.fillStyle = hue + '1c'
        x.fillRect(0, y, W, H - 1)
      }
    }
    for (let i = 0; i <= p.len; i++) {
      x.fillStyle = i % 16 === 0 ? '#ffffff38' : i % 4 === 0 ? '#ffffff1f' : line
      if (i % 4 && z < 14) continue
      x.fillRect(i * z - 0.5, 0, 1, T)
    }
    const steps = p.steps[cid]
    if (steps && ch?.kind === 'synth') {
      x.fillStyle = hue + '55'
      steps.forEach((v, i) => {
        if (v) x.fillRect(i * z, (HI - 60) * H, z * 0.9, H - 1)
      })
    }
    x.font = `600 ${touch ? 11 : 10}px "Figtree Variable",sans-serif`
    x.textBaseline = 'middle'
    for (const n of notes) {
      const X = n.t * z,
        y = (HI - n.k) * H,
        w = Math.max(3, n.d * z - 1),
        on = sel.includes(n.id)
      x.globalAlpha = n.t >= p.len ? 0.25 : 0.45 + n.v * 0.55
      x.fillStyle = on ? '#fff' : hue
      x.beginPath()
      x.roundRect(X, y + 0.5, w, H - 2, 3)
      x.fill()
      x.globalAlpha = 1
      if (w > 26) {
        x.fillStyle = on ? '#22110b' : '#1a0f0b'
        x.fillText(noteName(n.k), X + 5, y + H / 2)
      }
    }
    const v = vel.current
    if (v) {
      const h = 46
      v.width = Math.min(8192, W * r)
      v.height = h * r
      const q = v.getContext('2d')!
      q.scale(v.width / W, r)
      for (const n of notes) {
        const on = sel.includes(n.id),
          y = h - 3 - n.v * (h - 8)
        q.fillStyle = on ? '#fff' : hue
        q.fillRect(n.t * z, y, 2, h - y)
        q.save()
        q.translate(n.t * z + 1, y)
        q.rotate(Math.PI / 4)
        q.fillRect(-3, -3, 6, 6)
        q.restore()
      }
    }
  }, [notes, sel, z, H, s.scale, s.root, p.len, p.steps[cid], hue, T, W])
  useFrame(() => {
    const e = ph.current
    if (!e) return
    const on = ss().playing && ss().mode === 'pat'
    e.style.display = on ? '' : 'none'
    if (on) e.style.transform = `translateX(${((deck.time() * 4) % p.len) * z}px)`
  })
  if (!ch)
    return (
      <section className="au-keys">
        <p className="note">Add an instrument in the beat maker first.</p>
      </section>
    )
  const at = (e: { clientX: number; clientY: number }) => {
      const r = cv.current!.getBoundingClientRect()
      return { t: (e.clientX - r.left) / z, k: HI - Math.floor((e.clientY - r.top) / H) }
    },
    snap = (t: number) => (grid ? Math.round(t / grid) * grid : t),
    floor = (t: number) => (grid ? Math.floor(t / grid + 1e-6) * grid : t)
  const find = (e: { clientX: number; clientY: number }) => {
    const q = at(e)
    return [...notes].reverse().find(n => n.k === q.k && q.t >= n.t && q.t <= n.t + Math.max(n.d, 8 / z))
  }
  const hear = (k: number, v = 0.8) => {
    deck.press(cid, k, v)
    setTimeout(() => deck.release(k), 260)
  }
  const down = (e: React.PointerEvent) => {
    const q = at(e),
      n = find(e)
    if (e.button === 2) {
      if (n) {
        editNotes('Delete note', l => l.filter(x => x.id !== n.id))
        put({ notes: [] })
      }
      return
    }
    if (e.button) return
    if (n) {
      const add = e.shiftKey || e.ctrlKey,
        ids = sel.includes(n.id) ? sel : add ? [...sel, n.id] : [n.id]
      put({ notes: ids })
      hear(n.k, n.v)
      setLast(n.d)
      const was = new Map(notes.filter(x => ids.includes(x.id)).map(x => [x.id, x])),
        size = (q.t - n.t) * z > Math.max(6, n.d * z - (touch ? 14 : 8))
      let hk = n.k
      drag(
        e,
        (dx, dy) => {
          if (size) {
            const d = snap(n.d + dx / z) - n.d
            editNotes(
              'Note length',
              l => {
                for (const x of l) {
                  const o = was.get(x.id)
                  if (o) x.d = Math.max(grid || 0.1, o.d + d)
                }
              },
              'len',
            )
          } else {
            const d = Math.max(-Math.min(...[...was.values()].map(x => x.t)), snap(n.t + dx / z) - n.t),
              k = Math.max(
                LO - Math.min(...[...was.values()].map(x => x.k)),
                Math.min(HI - Math.max(...[...was.values()].map(x => x.k)), -Math.round(dy / H)),
              )
            if (n.k + k !== hk) {
              hk = n.k + k
              hear(hk, n.v)
            }
            editNotes(
              'Move note',
              l => {
                for (const x of l) {
                  const o = was.get(x.id)
                  if (o) {
                    x.t = Math.min(p.len - 0.1, o.t + d)
                    x.k = o.k + k
                  }
                }
              },
              'mv',
            )
          }
        },
        () => {
          settleEdit()
          const m = ss()
            .song!.pats.find(x => x.id === pid)
            ?.notes[cid]?.find(x => x.id === n.id)
          if (m) setLast(m.d)
        },
        size ? 'ew-resize' : 'grabbing',
      )
      return
    }
    if (mode === 'pick' || e.ctrlKey || e.metaKey) {
      const r = cv.current!.getBoundingClientRect(),
        x0 = e.clientX - r.left,
        y0 = e.clientY - r.top
      drag(
        e,
        (dx, dy) => {
          const m = { x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) }
          setMq(m)
          put({
            notes: notes
              .filter(n => n.t * z < m.x + m.w && (n.t + n.d) * z > m.x && (HI - n.k) * H < m.y + m.h && (HI - n.k + 1) * H > m.y)
              .map(n => n.id),
          })
        },
        m => {
          setMq(null)
          if (!m) put({ notes: [] })
        },
      )
      return
    }
    if (q.t >= p.len || q.t < 0) return
    const t = floor(q.t),
      fresh: Note[] = CHORDS[chord]
        .map(d => ({ id: uid('n'), t, d: Math.min(last, p.len - t), k: q.k + d, v: 0.8 }))
        .filter(x => x.k <= HI),
      ids = fresh.map(x => x.id)
    editNotes(
      'Add note',
      l => {
        l.push(...fresh)
      },
      'new',
    )
    put({ notes: ids })
    fresh.forEach(x => hear(x.k))
    drag(
      e,
      dx => {
        const d = Math.max(grid || 0.25, snap(dx / z + (grid || 0.25)))
        editNotes(
          'Add note',
          l => {
            for (const x of l) if (ids.includes(x.id)) x.d = d
          },
          'new',
        )
        setLast(d)
      },
      settleEdit,
    )
  }
  const speed = (e: React.PointerEvent) => {
    const r = vel.current!.getBoundingClientRect(),
      f = (x: number, y: number) => {
        const t = (x - r.left) / z,
          v = Math.max(0.05, Math.min(1, 1 - (y - r.top - 4) / 38)),
          near = notes.filter(n => Math.abs(n.t - t) < Math.max(0.35, 7 / z)),
          pool = near.some(n => sel.includes(n.id)) ? near.filter(n => sel.includes(n.id)) : near
        if (pool.length)
          editNotes(
            'How hard',
            l => {
              for (const n of l) if (pool.some(q => q.id === n.id)) n.v = v
            },
            'vel',
          )
      }
    f(e.clientX, e.clientY)
    drag(e, (_a, _b, ev) => f(ev.clientX, ev.clientY), settleEdit)
  }
  const press = (e: React.PointerEvent) => {
    const y = (e.currentTarget as HTMLElement).getBoundingClientRect().top,
      k = (Y: number) => HI - Math.floor((Y - y) / H)
    let c = k(e.clientY)
    deck.press(cid, c)
    e.preventDefault()
    const m = (ev: PointerEvent) => {
        const n = k(ev.clientY)
        if (n !== c && n >= LO && n <= HI) {
          deck.release(c)
          c = n
          deck.press(cid, c)
        }
      },
      u = () => {
        deck.release(c)
        removeEventListener('pointermove', m)
        removeEventListener('pointerup', u)
        removeEventListener('pointercancel', u)
      }
    addEventListener('pointermove', m)
    addEventListener('pointerup', u)
    addEventListener('pointercancel', u)
  }
  const inst = ch.kind === 'synth' ? ch.inst : ''
  return (
    <section className="au-keys" aria-label="Piano roll">
      <div className="au-bar">
        <Pick
          className="au-pat"
          label="Instrument"
          v={cid}
          on={v => put({ chan: v, notes: [] })}
          opts={s.chans.map(c => [c.id, c.name] as [string, string])}
        />
        {inst && (
          <Pick
            label="Sound"
            v={inst}
            on={v => {
              const o = own.find(x => x.id === v)
              edit('Change sound', q => {
                const c = q.chans.find(c => c.id === cid)!
                if (o) {
                  c.inst = o.inst
                  c.p = { ...o.p }
                  c.name = o.name
                } else {
                  c.inst = v
                  c.name = INSTS[v].name
                  c.p = {}
                }
              })
              hear(60)
            }}
            opts={[
              ...own.map(o => [o.id, `★ ${o.name}`] as [string, string]),
              ...Object.entries(INSTS).map(([k, i]) => [k, i.name] as [string, string]),
            ]}
          />
        )}
        <i className="au-gap" />
        {!touch && (
          <>
            <PatBar />
            <Btn title="Narrower" onClick={() => setZ(Math.max(10, z / 1.3))}>
              <ZoomOut size={15} />
            </Btn>
            <Btn title="Wider" onClick={() => setZ(Math.min(110, z * 1.3))}>
              <ZoomIn size={15} />
            </Btn>
          </>
        )}
        <Btn title="Draw notes" on={mode === 'draw'} onClick={() => setMode('draw')}>
          <Pencil size={15} />
        </Btn>
        <Btn title="Select notes" on={mode === 'pick'} onClick={() => setMode('pick')}>
          <MousePointer2 size={15} />
        </Btn>
        <Pick label="Chord" v={chord} on={setChord} opts={Object.keys(CHORDS).map(c => [c, c])} />
        {full && (
          <Pick
            label="Snap"
            v={grid}
            on={setGrid}
            opts={[
              [4, 'Beat'],
              [2, '1/2 beat'],
              [1, 'Step'],
              [0.5, '1/2 step'],
              [4 / 3, 'Triplet'],
              [0, 'Free'],
            ]}
          />
        )}
        <Pick
          label="Key"
          v={s.root}
          on={v =>
            edit('Key', q => {
              q.root = v
            })
          }
          opts={NOTES.map((n, i) => [i, n])}
        />
        <Pick
          label="Scale"
          v={s.scale}
          on={v =>
            edit('Scale', q => {
              q.scale = v
            })
          }
          opts={Object.keys(SCALES).map(n => [n, n])}
        />
        <span className="sp" />
        {notes.length > 0 && (
          <>
            <Btn title="Snap notes to the beat (Q)" onClick={() => quantize(grid || 1)}>
              <Magnet size={15} />
            </Btn>
            {sel.length > 1 && (
              <Btn title="Play the chord one note after another" onClick={() => strum(0.25)}>
                <Waves size={15} />
              </Btn>
            )}
            {sel.length > 0 && (
              <Btn
                title="Delete notes (Del)"
                onClick={() => {
                  editNotes('Delete notes', l => l.filter(n => !sel.includes(n.id)))
                  put({ notes: [] })
                }}
              >
                <Trash2 size={15} />
              </Btn>
            )}
          </>
        )}
        {inst && (
          <Btn title="Shape the sound" on={knobs} onClick={() => setKnobs(!knobs)}>
            <SlidersHorizontal size={15} />
          </Btn>
        )}
      </div>
      {knobs && inst && (
        <div className="au-knobs">
          <Dial
            k={TUNE}
            v={ch.tune}
            color={hue}
            on={v =>
              edit(
                'Tune',
                q => {
                  q.chans.find(c => c.id === cid)!.tune = Math.round(v)
                },
                'tune',
              )
            }
          />
          {KNOBS.filter(k => INSTS[inst].kind === 'osc' || ['a', 'd', 's', 'r', 'cut', 'res', 'vib'].includes(k.id)).map(k => (
            <Dial
              key={k.id}
              k={{ ...k, d: INSTS[inst].p[k.id] ?? k.d }}
              v={instVal(inst, ch.p, k.id)}
              color={hue}
              on={v =>
                edit(
                  k.name,
                  q => {
                    q.chans.find(c => c.id === cid)!.p[k.id] = v
                  },
                  k.id,
                )
              }
            />
          ))}
          <div className="au-own">
            <button
              className="chip"
              onClick={() => {
                ask('Name this sound', ch.name, n => saveInst({ name: n.slice(0, 30), inst, p: { ...ch.p } }))
              }}
            >
              <Save size={12} />
              Save sound
            </button>
            {own.some(o => o.name === ch.name) && (
              <button className="chip" onClick={() => forgetOwn(own.find(o => o.name === ch.name)!.id)}>
                Forget it
              </button>
            )}
          </div>
        </div>
      )}
      <div className={cx('au-roll', mode)} ref={box} style={{ '--kw': KW + 'px' } as React.CSSProperties}>
        <div className="au-rollin" style={{ width: KW + W, height: T + (touch ? 0 : 46) }}>
          <div className="au-piano" style={{ height: T }} onPointerDown={press}>
            {Array.from({ length: HI - LO + 1 }, (_, i) => {
              const k = HI - i
              return (
                <i key={k} className={black(k) ? 'b' : k % 12 === 0 ? 'c' : ''} style={{ height: H }}>
                  {k % 12 === 0 && noteName(k)}
                  {ch.kind === 'drum' && k === 36 && DRUMS[ch.inst].name}
                </i>
              )
            })}
          </div>
          <canvas
            ref={cv}
            style={{ left: KW, width: W, height: T, touchAction: touch && mode === 'pick' ? 'auto' : 'none' }}
            onPointerDown={down}
            onContextMenu={e => e.preventDefault()}
            onDoubleClick={e => {
              const n = find(e)
              if (n && notes.length) {
                editNotes('Delete note', l => l.filter(x => x.id !== n.id))
                put({ notes: [] })
              }
            }}
            aria-label={`${notes.length} notes`}
          />
          <div className="au-ph" ref={ph} style={{ left: KW, height: T, display: 'none' }} />
          {mq && <i className="mq" style={{ left: KW + mq.x, top: mq.y, width: mq.w, height: mq.h }} />}
          {!touch && (
            <div className="au-vel">
              <span>How hard</span>
              <canvas ref={vel} style={{ width: W, height: 46 }} onPointerDown={speed} />
            </div>
          )}
        </div>
      </div>
      {touch && (
        <div className="au-under">
          <PatBar touch />
          <span className="sp" />
          <Btn title="Narrower" onClick={() => setZ(Math.max(10, z / 1.4))}>
            −
          </Btn>
          <Btn title="Wider" onClick={() => setZ(Math.min(90, z * 1.4))}>
            +
          </Btn>
        </div>
      )}
    </section>
  )
}
