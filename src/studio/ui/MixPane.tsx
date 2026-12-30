import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Power, Save, X } from 'lucide-react'
import { Btn, cx, drag, Pick, popup } from '../../ui/bits'
import { deck } from '../deck'
import { CHAINS, fxAll, FXS } from '../fx'
import { forgetOwn, saveChain, useFull, useOwn } from '../presets'
import { HUES, MASTER, type Insert } from '../song'
import { addFx, addInsert, edit, editIns, loadChain, put, settleEdit, useStudio } from '../store'
import { ask, Dial, Meter, Seg, useFrame } from './parts'

const PAN = { id: 'pan', name: 'Left and right', min: -1, max: 1, d: 0 }
/** Drag anywhere on it. Zero sits at three quarters, like on a real desk. */
function Fader({ i, on }: { i: Insert; on: (v: number) => void }) {
  const pos = (v: number) => (v <= -60 ? 0 : v < -12 ? ((v + 60) / 48) * 0.4 : 0.4 + ((v + 12) / 18) * 0.6),
    val = (u: number) => (u <= 0.004 ? -60 : u < 0.4 ? (u / 0.4) * 48 - 60 : ((u - 0.4) / 0.6) * 18 - 12),
    u = pos(i.vol)
  return (
    <div
      className="au-fader"
      role="slider"
      tabIndex={0}
      aria-label={`${i.name} volume`}
      aria-valuemin={-60}
      aria-valuemax={6}
      aria-valuenow={i.vol}
      aria-valuetext={i.vol <= -60 ? 'Silent' : `${i.vol.toFixed(1)} dB`}
      style={{ '--u': u } as React.CSSProperties}
      onDoubleClick={() => on(0)}
      onPointerDown={e => {
        if (e.button) return
        const h = e.currentTarget.getBoundingClientRect().height - 20
        put({ ins: i.id })
        drag(
          e,
          (_x, dy, ev) => {
            const v = val(Math.max(0, Math.min(1, u - (dy / h) * (ev.shiftKey ? 0.2 : 1))))
            on(Math.abs(v) < 0.35 ? 0 : Math.round(v * 10) / 10)
          },
          settleEdit,
          'ns-resize',
        )
      }}
      onKeyDown={e => {
        const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (d) {
          e.preventDefault()
          e.stopPropagation()
          on(Math.max(-60, Math.min(6, i.vol + d)))
        }
      }}
    >
      <i />
      <b />
    </div>
  )
}
function Rack({ id, touch }: { id: string; touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    i = s.ins.find(x => x.id === id) ?? s.ins[0],
    own = useOwn(o => o.chains),
    open = useStudio(q => q.fx),
    full = useFull(f => f.on),
    [more, setMore] = useState<string[]>([]),
    cv = useRef<HTMLCanvasElement>(null),
    data = useRef(new Uint8Array(512))
  useFrame(() => {
    const c = cv.current
    if (!c || !c.offsetParent) return
    const x = c.getContext('2d')!,
      w = (c.width = c.clientWidth),
      h = (c.height = 46)
    if (deck.playing) deck.spectrum(i.id, data.current)
    else for (let k = 0; k < 512; k++) data.current[k] *= 0.9
    x.fillStyle = HUES[i.c]
    const n = Math.floor(w / 5)
    for (let k = 0; k < n; k++) {
      const f = 30 * 600 ** (k / n),
        b = Math.min(511, Math.round((f / 24000) * 512)),
        v = data.current[b] / 255,
        y = Math.max(1.5, v * h)
      x.globalAlpha = 0.25 + v * 0.75
      x.fillRect(k * 5, h - y, 3.5, y)
    }
  })
  const add = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      [...new Set(Object.values(FXS).map(f => f.group))].map(g => ({
        label: g,
        sub: Object.entries(FXS)
          .filter(([, f]) => f.group === g)
          .map(([k, f]) => ({ label: f.name, run: () => addFx(i.id, k) })),
      })),
      b.left,
      b.bottom + 4,
      170,
    )
  }
  const preset = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      [
        ...own.map(c => ({
          label: `★ ${c.name}`,
          sub: [
            { label: 'Use', run: () => loadChain(i.id, c) },
            { label: 'Forget', run: () => forgetOwn(c.id) },
          ],
        })),
        own.length > 0 && ('-' as const),
        ...CHAINS.map(c => ({ label: c.name, run: () => loadChain(i.id, c) })),
        '-',
        { label: 'Save these effects…', off: !i.fx.length, run: save },
      ],
      b.left,
      b.bottom + 4,
      200,
    )
  }
  const save = () => {
    ask('Name this preset', i.name, n => saveChain({ name: n.slice(0, 30), fx: i.fx.map(f => [f.type, fxAll(f)]) }))
  }
  return (
    <div className="au-rack" style={{ '--h': HUES[i.c] } as React.CSSProperties}>
      <header>
        <b>{i.name}</b>
        {full && (
          <button className="chip" onClick={preset}>
            Presets
            <ChevronDown size={12} />
          </button>
        )}
        <button className="chip pri" onClick={add}>
          <Plus size={12} />
          Effect
        </button>
        {i.fx.length > 0 && (
          <Btn title="Save as a preset" onClick={save}>
            <Save size={14} />
          </Btn>
        )}
      </header>
      <canvas ref={cv} className="au-spec" aria-hidden="true" />
      {!full && (
        <div className="au-chips sm" role="group" aria-label="Presets">
          {own.map(c => (
            <span key={c.id} className="own">
              <button onClick={() => loadChain(i.id, c)}>★ {c.name}</button>
              <button aria-label={`Forget ${c.name}`} onClick={() => forgetOwn(c.id)}>
                ×
              </button>
            </span>
          ))}
          {CHAINS.map(c => (
            <button key={c.name} onClick={() => loadChain(i.id, c)}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      {i.fx.map((f, n) => {
        const d = FXS[f.type]
        if (!d) return null
        const v = fxAll(f),
          shut = touch && full && open !== f.id && i.fx.length > 1
        return (
          <div key={f.id} className={cx('au-fx', !f.on && 'off')}>
            <header>
              <Btn
                title={f.on ? 'Turn off' : 'Turn on'}
                on={f.on}
                onClick={() =>
                  editIns('Turn effect on or off', i.id, q => {
                    q.fx[n].on = !f.on
                  })
                }
              >
                <Power size={13} />
              </Btn>
              <button className="n" title={d.about} onClick={() => put({ fx: open === f.id ? null : f.id })}>
                {d.name}
              </button>
              <Btn
                title="Earlier"
                disabled={!n}
                onClick={() =>
                  editIns('Move effect', i.id, q => {
                    q.fx.splice(n - 1, 0, ...q.fx.splice(n, 1))
                  })
                }
              >
                <ChevronUp size={14} />
              </Btn>
              <Btn
                title="Later"
                disabled={n === i.fx.length - 1}
                onClick={() =>
                  editIns('Move effect', i.id, q => {
                    q.fx.splice(n + 1, 0, ...q.fx.splice(n, 1))
                  })
                }
              >
                <ChevronDown size={14} />
              </Btn>
              <Btn
                title="Remove"
                onClick={() =>
                  editIns('Remove effect', i.id, q => {
                    q.fx.splice(n, 1)
                  })
                }
              >
                <X size={14} />
              </Btn>
            </header>
            {!shut && (
              <div className="au-fxk">
                {(full || more.includes(f.id) ? d.knobs : d.knobs.slice(0, 1)).map(k =>
                  k.opts && k.opts.length <= 3 ? (
                    <label key={k.id} className="au-opt">
                      <Seg
                        label={k.name}
                        v={Math.round(v[k.id])}
                        on={x =>
                          editIns(k.name, i.id, q => {
                            q.fx[n].p[k.id] = x
                          })
                        }
                        opts={k.opts.map((o, j) => [j, o])}
                      />
                      <span>{k.name}</span>
                    </label>
                  ) : (
                    <Dial
                      key={k.id}
                      k={k}
                      v={v[k.id]}
                      color={HUES[i.c]}
                      on={x =>
                        editIns(
                          k.name,
                          i.id,
                          q => {
                            q.fx[n].p[k.id] = x
                          },
                          f.id + k.id,
                        )
                      }
                    />
                  ),
                )}
                {!full && d.knobs.length > 1 && (
                  <button
                    className="chip au-mk"
                    aria-expanded={more.includes(f.id)}
                    onClick={() => setMore(m => (m.includes(f.id) ? m.filter(x => x !== f.id) : [...m, f.id]))}
                  >
                    {more.includes(f.id) ? 'Fewer knobs' : 'More knobs'}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      {!i.fx.length && (
        <p className="note">No effects here yet. Start with a preset, or add one and turn its knobs while the song plays.</p>
      )}
    </div>
  )
}
/** Every sound goes through a strip; every strip goes through the master. */
export function MixPane({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    cur = useStudio(q => q.ins),
    l = [s.ins.find(i => i.id === MASTER)!, ...s.ins.filter(i => i.id !== MASTER)]
  return (
    <section className="au-mix" aria-label="Mixer">
      <div className="au-strips">
        {l.map(i => {
          const used =
            s.chans.filter(c => c.out === i.id).length +
            new Set(s.clips.filter(c => c.kind === 'sound' && c.ins === i.id).map(c => c.ref)).size
          return (
            <div
              key={i.id}
              className={cx('au-strip', cur === i.id && 'cur', i.id === MASTER && 'master')}
              style={{ '--h': HUES[i.c] } as React.CSSProperties}
              onPointerDown={() => put({ ins: i.id })}
            >
              <button
                className="n"
                onContextMenu={e => {
                  e.preventDefault()
                  if (i.id !== MASTER)
                    popup(
                      [
                        {
                          label: 'Rename',
                          run: () => {
                            ask('Rename', i.name, n =>
                              editIns('Rename', i.id, q => {
                                q.name = n.slice(0, 24)
                              }),
                            )
                          },
                        },
                        {
                          label: 'Delete',
                          run: () =>
                            edit('Delete mixer track', q => {
                              q.ins = q.ins.filter(x => x.id !== i.id)
                              for (const c of q.chans) if (c.out === i.id) c.out = MASTER
                              for (const c of q.clips) if (c.ins === i.id) c.ins = MASTER
                            }),
                        },
                      ],
                      e.clientX,
                      e.clientY,
                    )
                }}
                onDoubleClick={() => {
                  if (i.id !== MASTER)
                    ask('Rename', i.name, n =>
                      editIns('Rename', i.id, q => {
                        q.name = n.slice(0, 24)
                      }),
                    )
                }}
              >
                {i.name}
              </button>
              <Dial
                k={PAN}
                v={i.pan}
                size={28}
                bare
                color={HUES[i.c]}
                on={v =>
                  editIns(
                    'Pan',
                    i.id,
                    q => {
                      q.pan = v
                    },
                    'pan',
                  )
                }
              />
              <div className="v">
                <Fader
                  i={i}
                  on={v =>
                    editIns(
                      'Volume',
                      i.id,
                      q => {
                        q.vol = v
                      },
                      'vol',
                    )
                  }
                />
                <Meter id={i.id} tall />
              </div>
              <small>{i.vol <= -60 ? 'Off' : `${i.vol > 0 ? '+' : ''}${i.vol.toFixed(1)}`}</small>
              <div className="ms">
                <button
                  aria-pressed={i.mute}
                  title="Mute"
                  aria-label={`Mute ${i.name}`}
                  onClick={() =>
                    editIns('Mute', i.id, q => {
                      q.mute = !i.mute
                    })
                  }
                >
                  M
                </button>
                {i.id !== MASTER && (
                  <button
                    aria-pressed={i.solo}
                    title="Only this"
                    aria-label={`Only ${i.name}`}
                    onClick={() =>
                      editIns('Solo', i.id, q => {
                        q.solo = !i.solo
                      })
                    }
                  >
                    S
                  </button>
                )}
              </div>
              <em>
                {i.id === MASTER ? 'Everything' : used ? `${used} in` : 'Empty'}
                {i.fx.length > 0 && ` · ${i.fx.length} fx`}
              </em>
            </div>
          )
        })}
        <button className="au-adds" onClick={() => addInsert()} title="Add a mixer track">
          <Plus size={16} />
        </button>
      </div>
      {!touch && <Rack id={cur} />}
      {touch && <Rack id={cur} touch />}
      <Routing />
    </section>
  )
}
/** Which strip the picked instrument or sound goes to. */
function Routing() {
  const s = useStudio(q => q.song)!,
    chan = useStudio(q => q.chan),
    clips = useStudio(q => q.clips),
    c = s.clips.find(c => clips.includes(c.id) && c.kind === 'sound'),
    ch = s.chans.find(x => x.id === chan)
  if (!c && !ch) return null
  const to = c ? c.ins : ch!.out
  return (
    <div className="au-route">
      <span>{c ? (c.name ?? s.sounds[c.ref]?.name) : ch!.name} goes to</span>
      <Pick
        label="Goes to"
        v={s.ins.some(i => i.id === to) ? to : MASTER}
        on={v => {
          const id = v === '+' ? addInsert(c ? s.sounds[c.ref]?.name.slice(0, 18) : ch!.name) : v
          edit('Send to mixer track', q => {
            if (c) {
              for (const x of q.clips) if (clips.includes(x.id)) x.ins = id
            } else q.chans.find(x => x.id === chan)!.out = id
          })
        }}
        opts={[...s.ins.map(i => [i.id, i.name] as [string, string]), ['+', 'New mixer track']]}
      />
    </div>
  )
}
