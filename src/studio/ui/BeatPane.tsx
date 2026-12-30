import { useRef, useState } from 'react'
import { Copy, Gauge, ListPlus, Music4, Plus, Trash2 } from 'lucide-react'
import { Btn, cx, Pick, popup, type Item } from '../../ui/bits'
import { pickFiles } from '../../ui/platform'
import { deck } from '../deck'
import { DRUMS } from '../drums'
import { takeAll } from '../extract'
import { GROOVES, HUES, MASTER, type Chan } from '../song'
import {
  addChan,
  addPat,
  dropChan,
  dropPat,
  edit,
  groove,
  keepBeat,
  keepSound,
  ownBeat,
  ownInsert,
  patToSong,
  put,
  setLen,
  setStep,
  settleEdit,
  soundChan,
  ss,
  useStudio,
} from '../store'
import { forgetOwn, useOwn } from '../presets'
import { INSTS } from '../synth'
import { set as appSet, toast } from '../../ui/store'
import { dots } from '../draw'
import { ask, Dial, Draw, useFrame } from './parts'

const VOL = { id: 'v', name: 'Volume', min: 0, max: 1, d: 0.8 },
  PAN = { id: 'p', name: 'Left and right', min: -1, max: 1, d: 0 }
async function addSample() {
  const l = await pickFiles('audio/*,video/*,*', false)
  if (!l.length) return
  try {
    const { got, bad } = await takeAll(l, busy => appSet({ busy }))
    if (got[0]) soundChan(keepSound(got[0]))
    else if (bad[0]) toast(bad[0], true)
  } finally {
    appSet({ busy: null })
  }
}
const groups = <T extends { group: string; name: string }>(o: Record<string, T>, f: (k: string) => void): Item[] =>
  [...new Set(Object.values(o).map(d => d.group))].map(g => ({
    label: g,
    sub: Object.entries(o)
      .filter(([, d]) => d.group === g)
      .map(([k, d]) => ({ label: d.name, run: () => f(k) })),
  }))
const addMenu = (e: React.MouseEvent) => {
  const b = e.currentTarget.getBoundingClientRect()
  popup(
    [
      {
        label: 'Drum',
        sub: groups(DRUMS, k => {
          const id = addChan('drum', k)
          deck.tap(id)
        }),
      },
      {
        label: 'Instrument',
        sub: groups(INSTS, k => {
          const id = addChan('synth', k)
          deck.tap(id)
        }),
      },
      '-',
      { label: 'Your own sound…', run: () => void addSample() },
    ],
    b.left,
    b.bottom + 4,
    180,
  )
}
const chanMenu = (c: Chan, x: number, y: number) =>
  popup(
    [
      { label: 'Play notes with it', run: () => put({ chan: c.id, pane: 'keys' }) },
      {
        label: 'Effects',
        run: () => {
          const id = ownInsert({ chan: c.id })
          put({ ins: id, pane: 'mix' })
        },
      },
      '-',
      c.kind !== 'sound' && {
        label: 'Change sound',
        sub:
          c.kind === 'drum'
            ? groups(DRUMS, k => {
                edit('Change sound', s => {
                  const q = s.chans.find(q => q.id === c.id)!
                  q.inst = k
                  q.name = DRUMS[k].name
                })
                deck.tap(c.id)
              })
            : groups(INSTS, k => {
                edit('Change sound', s => {
                  const q = s.chans.find(q => q.id === c.id)!
                  q.inst = k
                  q.name = INSTS[k].name
                  q.p = {}
                })
                deck.tap(c.id)
              }),
      },
      {
        label: 'Color',
        sub: HUES.map((_, i) => ({
          label: ['Ember', 'Amber', 'Lemon', 'Leaf', 'Mint', 'Sky', 'Blue', 'Violet', 'Orchid', 'Rose'][i],
          check: c.c === i,
          run: () =>
            edit('Color', s => {
              s.chans.find(q => q.id === c.id)!.c = i
            }),
        })),
      },
      {
        label: 'Duplicate',
        run: () =>
          edit('Duplicate instrument', s => {
            const i = s.chans.findIndex(q => q.id === c.id)
            s.chans.splice(i + 1, 0, { ...structuredClone(c), id: 'c' + Date.now().toString(36) })
          }),
      },
      { label: 'Fill every 2 steps', run: () => fill(c.id, 2) },
      { label: 'Fill every 4 steps', run: () => fill(c.id, 4) },
      {
        label: 'Clear',
        run: () =>
          edit('Clear row', s => {
            const p = s.pats.find(p => p.id === ss().pat)
            if (p) {
              delete p.steps[c.id]
              delete p.notes[c.id]
            }
          }),
      },
      '-',
      { label: 'Delete', run: () => dropChan(c.id) },
    ],
    x,
    y,
    190,
  )
const fill = (id: string, n: number) =>
  edit('Fill row', s => {
    const p = s.pats.find(p => p.id === ss().pat)
    if (p) p.steps[id] = Array.from({ length: p.len }, (_, i) => (i % n ? 0 : 0.8))
  })

export function PatBar({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    cur = useStudio(q => q.pat),
    p = s.pats.find(p => p.id === cur)
  return (
    <>
      <Pick
        className="au-pat"
        label="Pattern"
        v={cur}
        on={v => (v === '+' ? addPat() : put({ pat: v, notes: [] }))}
        opts={[...s.pats.map(q => [q.id, q.name] as [string, string]), ['+', 'New pattern']]}
      />
      <Btn title="New pattern" onClick={() => addPat()}>
        <Plus size={15} />
      </Btn>
      {!touch && (
        <Btn title="Copy this pattern" onClick={() => p && addPat(p)}>
          <Copy size={14} />
        </Btn>
      )}
      <Pick
        label="Pattern length"
        v={p?.len ?? 16}
        on={setLen}
        opts={[
          [16, '1 bar'],
          [32, '2 bars'],
          [64, '4 bars'],
          [128, '8 bars'],
        ]}
      />
      <Btn
        title="Pattern options"
        onClick={e => {
          const b = e.currentTarget.getBoundingClientRect()
          popup(
            [
              {
                label: 'Rename',
                run: () => {
                  if (p)
                    ask('Rename pattern', p.name, n =>
                      edit('Rename pattern', q => {
                        q.pats.find(x => x.id === p.id)!.name = n.slice(0, 40)
                      }),
                    )
                },
              },
              {
                label: 'Copy',
                run: () => {
                  if (p) addPat(p)
                },
              },
              { label: 'Delete', off: s.pats.length < 2, run: () => dropPat(cur) },
            ],
            b.left,
            b.bottom + 4,
          )
        }}
      >
        ⋯
      </Btn>
    </>
  )
}
/** Drums and instruments, one row each, with a button for every step. */
export function BeatPane({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    cur = useStudio(q => q.pat),
    chan = useStudio(q => q.chan),
    p = s.pats.find(q => q.id === cur),
    [hard, setHard] = useState(false),
    [page, setPage] = useState(0),
    grid = useRef<HTMLDivElement>(null),
    n = p?.len ?? 16,
    per = touch ? 8 : n,
    from = touch ? Math.min(page, Math.ceil(n / 8) - 1) * 8 : 0,
    cols = Math.min(per, n - from),
    solo = s.chans.some(c => c.solo),
    own = useOwn(o => o.beats)
  useFrame(() => {
    const g = grid.current
    if (!g) return
    const on = ss().playing && ss().mode === 'pat',
      t = on ? Math.floor((deck.time() * 4) % n) : -1
    if (g.dataset.t !== String(t)) {
      g.dataset.t = String(t)
      g.style.setProperty('--now', String(t - from))
      g.classList.toggle('run', on && t >= from && t < from + cols)
      if (touch && on && page !== Math.floor(t / 8)) setPage(Math.floor(t / 8))
    }
  })
  if (!p) return null
  const paint = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-s]')
    if (!el || e.button) return
    e.preventDefault()
    const c = el.dataset.c!,
      i = +el.dataset.s!,
      row = p.steps[c] ?? [],
      was = row[i] ?? 0
    put({ chan: c })
    if (hard || e.shiftKey) {
      const y = e.clientY,
        v0 = was || 0.8,
        m = (ev: PointerEvent) => setStep(c, i, Math.max(0.05, Math.min(1, v0 + (y - ev.clientY) / 70)), 'vel')
      if (!was) setStep(c, i, 0.8, 'vel')
      const u = () => {
        removeEventListener('pointermove', m)
        removeEventListener('pointerup', u)
        removeEventListener('pointercancel', u)
        settleEdit()
      }
      addEventListener('pointermove', m)
      addEventListener('pointerup', u)
      addEventListener('pointercancel', u)
      return
    }
    const v = e.shiftKey ? 0.4 : 0.8,
      to = was ? 0 : v,
      k = 'paint' + Date.now()
    setStep(c, i, to, k)
    if (to && !ss().playing) deck.tap(c)
    ;(el as any).releasePointerCapture?.(e.pointerId)
    const m = (ev: PointerEvent) => {
        const o = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-s]')
        if (o?.dataset.c === c) {
          const j = +o.dataset.s!
          if ((ss().song!.pats.find(q => q.id === ss().pat)?.steps[c]?.[j] ?? 0) !== to) setStep(c, j, to, k)
        }
      },
      u = () => {
        removeEventListener('pointermove', m)
        removeEventListener('pointerup', u)
        removeEventListener('pointercancel', u)
        settleEdit()
      }
    addEventListener('pointermove', m)
    addEventListener('pointerup', u)
    addEventListener('pointercancel', u)
  }
  return (
    <section className="au-beat" aria-label="Beat maker">
      <div className="au-bar">
        <PatBar touch={touch} />
        <i className="au-gap" />
        <Pick
          label="Ready-made beat"
          v=""
          on={v => {
            if (v === '+')
              return void ask('Name this beat', p.name, n =>
                toast(keepBeat(n.slice(0, 30)) ? 'Saved. It’s under Beats in every song.' : 'Add some drum steps first.'),
              )
            const o = own.find(b => b.id === v)
            if (o) ownBeat(o)
            else if (v) groove(v)
          }}
          opts={[
            ['', touch ? 'Beats' : 'Beats and presets'],
            ...own.map(b => [b.id, `★ ${b.name}`] as [string, string]),
            ...Object.keys(GROOVES).map(g => [g, g] as [string, string]),
            ['+', 'Save this beat…'],
          ]}
        />
        {own.length > 0 && (
          <Btn
            title="Forget one of my beats"
            onClick={e => {
              const b = e.currentTarget.getBoundingClientRect()
              popup(
                own.map(x => ({ label: `Forget ${x.name}`, run: () => forgetOwn(x.id) })),
                b.left,
                b.bottom + 4,
                180,
              )
            }}
          >
            <Trash2 size={14} />
          </Btn>
        )}
        <Btn title="Set how hard each step hits: drag steps up or down" on={hard} onClick={() => setHard(!hard)}>
          <Gauge size={15} />
        </Btn>
        <span className="sp" />
        {!touch && (
          <button className="chip" onClick={() => patToSong()}>
            <ListPlus size={12} />
            Put in the song
          </button>
        )}
        <button className="chip pri" onClick={addMenu}>
          <Plus size={12} />
          {touch ? 'Add' : 'Add instrument'}
        </button>
      </div>
      {touch && n > 8 && (
        <div className="au-pages" role="tablist" aria-label="Steps">
          {Array.from({ length: Math.ceil(n / 8) }, (_, i) => (
            <button key={i} role="tab" aria-selected={from === i * 8} onClick={() => setPage(i)}>
              {i * 8 + 1}–{i * 8 + 8}
            </button>
          ))}
        </div>
      )}
      <div className="au-rows" ref={grid} style={{ '--n': cols } as React.CSSProperties} onPointerDown={paint}>
        {s.chans.map((c, ci) => {
          const row = p.steps[c.id],
            notes = p.notes[c.id]?.length,
            out = s.ins.find(i => i.id === c.out)
          return (
            <div
              key={c.id}
              className={cx('au-row', chan === c.id && 'cur', (c.mute || (solo && !c.solo)) && 'off')}
              style={{ '--h': HUES[c.c] } as React.CSSProperties}
            >
              <div className="au-chan">
                <button
                  className="au-led"
                  aria-pressed={!c.mute}
                  title={c.mute ? 'Turn on' : 'Turn off'}
                  aria-label={`${c.name} on`}
                  onClick={() =>
                    edit('Mute', q => {
                      q.chans[ci].mute = !c.mute
                    })
                  }
                  onDoubleClick={() =>
                    edit('Only this', q => {
                      const on = !c.solo
                      q.chans.forEach(x => {
                        x.solo = false
                      })
                      q.chans[ci].solo = on
                      q.chans[ci].mute = false
                    })
                  }
                />
                <button
                  className="au-name"
                  title="Click to hear it, right-click for more"
                  onClick={() => {
                    put({ chan: c.id })
                    deck.tap(c.id)
                  }}
                  onContextMenu={e => {
                    e.preventDefault()
                    chanMenu(c, e.clientX, e.clientY)
                  }}
                >
                  {c.name}
                  {out && out.id !== MASTER && <i style={{ background: HUES[out.c] }} title={`Goes through ${out.name}`} />}
                </button>
                {!touch && (
                  <>
                    <Dial
                      k={PAN}
                      v={c.pan}
                      size={24}
                      bare
                      color={HUES[c.c]}
                      on={v =>
                        edit(
                          'Pan',
                          q => {
                            q.chans[ci].pan = v
                          },
                          'pan' + c.id,
                        )
                      }
                    />
                    <Dial
                      k={VOL}
                      v={c.vol}
                      size={24}
                      bare
                      color={HUES[c.c]}
                      on={v =>
                        edit(
                          'Volume',
                          q => {
                            q.chans[ci].vol = v
                          },
                          'vol' + c.id,
                        )
                      }
                    />
                  </>
                )}
                <button
                  className="au-dots"
                  aria-label={`Options for ${c.name}`}
                  onClick={e => {
                    const b = e.currentTarget.getBoundingClientRect()
                    chanMenu(c, b.left, b.bottom + 2)
                  }}
                >
                  ⋯
                </button>
              </div>
              {notes ? (
                <button className="au-mini" title="Open the notes" onClick={() => put({ chan: c.id, pane: 'keys' })}>
                  <Music4 size={13} />
                  <MiniNotes c={c} w={touch ? 210 : 420} />
                  <span>
                    {notes} {notes === 1 ? 'note' : 'notes'}
                  </span>
                </button>
              ) : (
                <div className="au-steps">
                  {Array.from({ length: cols }, (_, j) => {
                    const i = from + j,
                      v = row?.[i] ?? 0
                    return (
                      <button
                        key={i}
                        data-c={c.id}
                        data-s={i}
                        aria-pressed={!!v}
                        aria-label={`${c.name}, step ${i + 1}`}
                        className={cx(Math.floor(i / 4) % 2 === 1 && 'alt', !!v && 'on')}
                        style={v ? ({ '--v': v } as React.CSSProperties) : undefined}
                        onKeyDown={e => {
                          if (e.key === ' ' || e.key === 'Enter') {
                            e.preventDefault()
                            e.stopPropagation()
                            setStep(c.id, i, v ? 0 : 0.8)
                          }
                        }}
                      >
                        <b />
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
        <button className="au-addt" onClick={addMenu}>
          <Plus size={13} />
          Drum, instrument or your own sound
        </button>
        {!s.chans.length && <p className="note">Add a drum to start a beat.</p>}
      </div>
      {touch && <TouchChan />}
    </section>
  )
}
function MiniNotes({ c, w }: { c: Chan; w: number }) {
  const s = useStudio(q => q.song)!,
    p = s.pats.find(q => q.id === ss().pat)!
  return <Draw w={w} h={22} dep={[p, c]} on={(x, W, H) => dots(x, { ...s, chans: [c] }, { ...p, steps: {} }, W, H, HUES[c.c])} />
}
/** On a phone, the picked row's knobs sit under the steps where there's room for a thumb. */
function TouchChan() {
  const s = useStudio(q => q.song)!,
    id = useStudio(q => q.chan),
    i = s.chans.findIndex(c => c.id === id),
    c = s.chans[i]
  if (!c) return null
  return (
    <div className="au-under">
      <b style={{ color: HUES[c.c] }}>{c.name}</b>
      <Dial
        k={VOL}
        v={c.vol}
        on={v =>
          edit(
            'Volume',
            q => {
              q.chans[i].vol = v
            },
            'vol' + id,
          )
        }
      />
      <Dial
        k={PAN}
        v={c.pan}
        on={v =>
          edit(
            'Pan',
            q => {
              q.chans[i].pan = v
            },
            'pan' + id,
          )
        }
      />
      <Dial
        k={{ id: 't', name: 'Tune', min: -24, max: 24, d: 0 }}
        v={c.tune}
        on={v =>
          edit(
            'Tune',
            q => {
              q.chans[i].tune = Math.round(v)
            },
            'tune' + id,
          )
        }
      />
      <Btn title="Delete" onClick={() => dropChan(id)}>
        <Trash2 size={18} />
      </Btn>
    </div>
  )
}
