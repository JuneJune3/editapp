import { useEffect, useRef, useState } from 'react'
import { ChevronsRight, Copy, Eraser, MousePointer2, Pencil, Plus, Repeat, Scissors, Trash2, ZoomIn, ZoomOut, Search } from 'lucide-react'
import { openSounds } from '../../sounds/open'
import { Btn, cx, drag, Pick, popup } from '../../ui/bits'
import { isPhone, pickFiles } from '../../ui/platform'
import { barsAt, mkTrack, secs, songLen, soundLen, type Clip } from '../song'
import {
  addFiles,
  bounce,
  copyClips,
  dropClips,
  edit,
  editClips,
  pasteClips,
  patToSong,
  picked,
  put,
  seek,
  settleEdit,
  song,
  split,
  ss,
  twinClips,
  useStudio,
} from '../store'
import { ClipArt, clipHue, now, useFrame } from './parts'

const snapTo = (b: number, g = ss().snap) => (g ? Math.round(b / g) * g : b)
const SNAPS: [number, string][] = [
  [4, 'Bar'],
  [1, 'Beat'],
  [0.5, '1/2 beat'],
  [0.25, 'Step'],
  [0, 'Free'],
]
const clipMenu = (x: number, y: number) => {
  const l = picked(),
    s = l[0]
  popup(
    [
      { label: 'Split here', key: 'S', run: () => split() },
      { label: 'Duplicate', key: 'Ctrl+D', run: twinClips },
      { label: 'Copy', key: 'Ctrl+C', run: copyClips },
      { label: 'Paste', key: 'Ctrl+V', off: !ss().clip, run: pasteClips },
      '-',
      {
        label: s?.mute ? 'Turn on' : 'Turn off',
        off: !s,
        run: () =>
          editClips('Turn clip on or off', c => {
            c.mute = !s.mute
          }),
      },
      {
        label: 'Play backwards',
        off: !l.some(c => c.kind === 'sound'),
        check: s?.rev,
        run: () =>
          editClips('Play backwards', c => {
            if (c.kind === 'sound') c.rev = !s.rev
          }),
      },
      { label: 'Slower, bass and more…', off: s?.kind !== 'sound', run: () => put({ pane: 'remix' }) },
      { label: 'Join into one sound', off: !l.length, run: () => void bounce() },
      '-',
      { label: 'Delete', key: 'Del', run: dropClips },
    ],
    x,
    y,
    200,
  )
}

/** The song from left to right: one lane a track, with patterns and sounds on it. */
export function SongPane({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    z = useStudio(q => q.zoom),
    sel = useStudio(q => q.clips),
    snap = useStudio(q => q.snap),
    tool = useStudio(q => q.tool),
    HW = touch ? 74 : 132,
    LH = touch ? 60 : 56,
    [view, setView] = useState(1400),
    len = Math.max(32, Math.ceil(songLen(s) / 4) * 4 + 16, Math.ceil((view - HW) / z / 4) * 4),
    W = len * z,
    box = useRef<HTMLDivElement>(null),
    head = useRef<HTMLDivElement>(null),
    [mq, setMq] = useState<{ x: number; y: number; w: number; h: number } | null>(null),
    [ren, setRen] = useState(''),
    pat = useStudio(q => q.pat),
    patC = s.pats.find(p => p.id === pat)
  useFrame(() => {
    const t = now(),
      el = head.current
    if (!el) return
    const song = ss().mode === 'song'
    el.style.transform = `translateX(${(song ? t : ss().at) * z}px)`
    const b = box.current!
    if (ss().playing && song) {
      const x = t * z - b.scrollLeft,
        w = b.clientWidth - HW
      if (x > w * 0.85 || x < 0) b.scrollLeft = Math.max(0, t * z - w * 0.15)
    }
  })
  useEffect(() => {
    const o = new ResizeObserver(() => setView(box.current?.clientWidth ?? 1400))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    const b = box.current!,
      f = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.altKey) return
        e.preventDefault()
        zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX)
      }
    b.addEventListener('wheel', f, { passive: false })
    return () => b.removeEventListener('wheel', f)
  }, [])
  const zoomBy = (k: number, at?: number) => {
    const b = box.current!,
      r = b.getBoundingClientRect(),
      x = (at ?? r.left + HW + (r.width - HW) / 2) - r.left - HW,
      was = ss().zoom,
      n = Math.max(3, Math.min(220, was * k)),
      beat = (b.scrollLeft + x) / was
    put({ zoom: n })
    requestAnimationFrame(() => {
      b.scrollLeft = beat * n - x
    })
  }
  const beatAt = (e: { clientX: number }) => {
    const b = box.current!
    return (e.clientX - b.getBoundingClientRect().left - HW + b.scrollLeft) / z
  }
  const down = (e: React.PointerEvent, c: Clip) => {
    if (e.button === 2) return
    e.stopPropagation()
    const add = e.shiftKey || e.ctrlKey || e.metaKey
    if (tool === 'cut') {
      split(snapTo(beatAt(e)), [c.id])
      return
    }
    if (touch && !sel.includes(c.id)) {
      put({ clips: [c.id] })
      if (c.kind === 'pat') put({ pat: c.ref })
      return
    }
    if (!sel.includes(c.id)) put({ clips: add ? [...sel, c.id] : [c.id] })
    else if (add) {
      put({ clips: sel.filter(i => i !== c.id) })
      return
    }
    if (c.kind === 'pat') put({ pat: c.ref })
    const ids = ss().clips,
      was = new Map(
        song()
          .clips.filter(k => ids.includes(k.id))
          .map(k => [k.id, k]),
      ),
      first = Math.min(...[...was.values()].map(k => k.at)),
      row0 = s.tracks.findIndex(t => t.id === c.track),
      lanes = [...was.values()].map(k => s.tracks.findIndex(t => t.id === k.track))
    drag(
      e,
      (dx, dy) => {
        const d = Math.max(-first, snapTo(c.at + dx / z) - c.at),
          r = Math.max(-Math.min(...lanes), Math.min(s.tracks.length - 1 - Math.max(...lanes), Math.round(dy / LH)))
        editClips(
          'Move clip',
          k => {
            const o = was.get(k.id)!
            k.at = o.at + d
            k.track = s.tracks[s.tracks.findIndex(t => t.id === o.track) + r].id
          },
          'move',
        )
        void row0
      },
      settleEdit,
    )
  }
  const edge = (e: React.PointerEvent, c: Clip, left: boolean) => {
    e.stopPropagation()
    if (e.button) return
    put({ clips: [c.id] })
    const total = c.kind === 'sound' ? (soundLen(c) * s.bpm) / 60 : Infinity,
      off = c.kind === 'sound' ? (c.off * s.bpm) / 60 : c.off
    drag(
      e,
      dx =>
        editClips(
          left ? 'Trim start' : 'Trim end',
          k => {
            if (left) {
              let a = snapTo(c.at + dx / z)
              a = Math.min(a, c.at + c.len - 0.05)
              if (c.kind === 'sound') a = Math.max(a, c.at - off)
              else {
                const L = (s.pats.find(p => p.id === c.ref)?.len ?? 16) / 4
                k.off = (((c.off + a - c.at) % L) + L) % L
              }
              a = Math.max(0, a)
              if (c.kind === 'sound') k.off = Math.max(0, secs(s, off + a - c.at))
              k.at = a
              k.len = c.at + c.len - a
            } else k.len = Math.max(0.05, Math.min(total - off, snapTo(c.at + c.len + dx / z) - c.at))
          },
          'trim',
          [c.id],
        ),
      settleEdit,
      'ew-resize',
    )
  }
  const lane = (e: React.PointerEvent, track: string) => {
    if (e.button) return
    const at = beatAt(e)
    if (tool === 'draw') {
      const c = s.pats.find(p => p.id === ss().pat)
      if (c) patToSong(snapTo(Math.max(0, at - (snap ? snap / 2 : 0))), track)
      return
    }
    if (touch) {
      put({ clips: [] })
      return
    }
    const b = box.current!,
      r = b.getBoundingClientRect(),
      x0 = e.clientX - r.left - HW + b.scrollLeft,
      y0 = e.clientY - r.top - 30 + b.scrollTop,
      keep = e.shiftKey ? sel : []
    drag(
      e,
      (dx, dy) => {
        const q = { x: Math.min(x0, x0 + dx), y: Math.min(y0, y0 + dy), w: Math.abs(dx), h: Math.abs(dy) }
        setMq(q)
        put({
          clips: [
            ...new Set([
              ...keep,
              ...s.clips
                .filter(c => {
                  const i = s.tracks.findIndex(t => t.id === c.track)
                  return c.at * z < q.x + q.w && (c.at + c.len) * z > q.x && i * LH < q.y + q.h && (i + 1) * LH > q.y
                })
                .map(c => c.id),
            ]),
          ],
        })
      },
      moved => {
        setMq(null)
        if (!moved) {
          put({ clips: keep })
          seek(snapTo(at, snap && 0.25))
        }
      },
    )
  }
  const ruler = (e: React.PointerEvent) => {
    if (e.button) return
    const a = Math.max(0, snapTo(beatAt(e), Math.max(1, snap)))
    drag(
      e,
      (_x, _y, ev) => {
        const b = Math.max(0, snapTo(beatAt(ev), Math.max(1, snap)))
        if (Math.abs(b - a) > 0.5)
          edit(
            'Loop',
            q => {
              q.loop = [Math.min(a, b), Math.max(a, b)]
            },
            'loop',
          )
      },
      m => {
        settleEdit()
        if (!m) seek(snapTo(beatAt(e), 0.25))
      },
    )
  }
  const every = [1, 2, 4, 8, 16, 32].find(n => n * 4 * z > 46) ?? 64
  return (
    <section className="au-song" aria-label="Song">
      <div className="au-bar">
        {!touch && <span className="au-title">Song</span>}
        {(
          [
            ['move', 'Select and move (V)', MousePointer2],
            ['draw', 'Draw patterns (P)', Pencil],
            ['cut', 'Cut (C)', Scissors],
          ] as const
        ).map(([t, n, I]) => (
          <Btn key={t} title={n} on={tool === t} onClick={() => put({ tool: t })}>
            <I size={15} />
          </Btn>
        ))}
        <i className="au-gap" />
        <Btn
          title="Loop this part"
          on={!!s.loop}
          onClick={() =>
            edit('Loop', q => {
              const l = picked()
              q.loop = q.loop
                ? null
                : l.length
                  ? [Math.min(...l.map(c => c.at)), Math.max(...l.map(c => c.at + c.len))]
                  : [0, Math.max(4, songLen(s))]
            })
          }
        >
          <Repeat size={15} />
        </Btn>
        <Pick label="Snap to" v={snap} on={v => put({ snap: v })} opts={SNAPS} />
        {sel.length > 0 && (
          <>
            <i className="au-gap" />
            <Btn title="Split at the playhead (S)" onClick={() => split()}>
              <Scissors size={15} />
            </Btn>
            <Btn title="Duplicate (Ctrl+D)" onClick={twinClips}>
              <Copy size={15} />
            </Btn>
            {picked()[0]?.kind === 'sound' && (
              <button className="chip" onClick={() => put({ pane: 'remix' })}>
                Remix
              </button>
            )}
            <Btn title="Delete (Del)" onClick={dropClips}>
              <Trash2 size={15} />
            </Btn>
          </>
        )}
        <span className="sp" />
        {patC && (
          <button className="chip" onClick={() => patToSong()} title="Put the open pattern after what’s there">
            <Plus size={12} />
            {patC.name}
          </button>
        )}
        <button className="chip" onClick={() => void pickFiles(isPhone ? '' : 'audio/*,video/*,.zip,*').then(l => addFiles(l))}>
          <Plus size={12} />
          Sound or video
        </button>
        <button className="chip" onClick={() => openSounds('studio')}>
          <Search size={12} />
          Find sounds
        </button>
        <Btn title="Zoom out" onClick={() => zoomBy(1 / 1.4)}>
          <ZoomOut size={15} />
        </Btn>
        <Btn title="Zoom in" onClick={() => zoomBy(1.4)}>
          <ZoomIn size={15} />
        </Btn>
      </div>
      <div
        className={cx('au-lanes', 't-' + tool)}
        ref={box}
        style={{ '--hw': HW + 'px', '--lh': LH + 'px' } as React.CSSProperties}
        onDragOver={e => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault()
        }}
        onDrop={e => {
          const f = [...e.dataTransfer.files]
          if (!f.length) return
          e.preventDefault()
          e.stopPropagation()
          const y = e.clientY - box.current!.getBoundingClientRect().top - 30 + box.current!.scrollTop
          void addFiles(f, Math.max(0, snapTo(beatAt(e))), s.tracks[Math.floor(y / LH)]?.id)
        }}
      >
        <div className="au-canvas" style={{ width: HW + W }}>
          <div className="au-rule">
            <span className="au-corner" />
            <div className="au-ticks" onPointerDown={ruler} style={{ width: W }}>
              {s.loop && <i className="au-loop" style={{ left: s.loop[0] * z, width: (s.loop[1] - s.loop[0]) * z }} />}
              {Array.from({ length: Math.ceil(len / 4 / every) }, (_, i) => (
                <b key={i} style={{ left: i * every * 4 * z }}>
                  {i * every + 1}
                </b>
              ))}
            </div>
          </div>
          <div className="au-body">
            {s.tracks.map((t, i) => (
              <div key={t.id} className={cx('au-lane', (t.mute || (s.tracks.some(x => x.solo) && !t.solo)) && 'off')}>
                <div className="au-head">
                  {ren === t.id ? (
                    <input
                      autoFocus
                      defaultValue={t.name}
                      aria-label="Track name"
                      onFocus={e => e.target.select()}
                      onBlur={e => {
                        const n = e.target.value.trim()
                        setRen('')
                        if (n)
                          edit('Rename track', q => {
                            q.tracks[i].name = n.slice(0, 30)
                          })
                      }}
                      onKeyDown={e => {
                        e.stopPropagation()
                        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                      }}
                    />
                  ) : (
                    <span
                      onDoubleClick={() => setRen(t.id)}
                      onContextMenu={e => {
                        e.preventDefault()
                        popup(
                          [
                            { label: 'Rename', run: () => setRen(t.id) },
                            {
                              label: 'Add a track',
                              run: () =>
                                edit('Add track', q => {
                                  q.tracks.splice(i + 1, 0, mkTrack(`Track ${q.tracks.length + 1}`))
                                }),
                            },
                            {
                              label: 'Clear',
                              run: () =>
                                edit('Clear track', q => {
                                  q.clips = q.clips.filter(c => c.track !== t.id)
                                }),
                            },
                            '-',
                            {
                              label: 'Delete track',
                              off: s.tracks.length < 2,
                              run: () =>
                                edit('Delete track', q => {
                                  q.tracks = q.tracks.filter(x => x.id !== t.id)
                                  q.clips = q.clips.filter(c => c.track !== t.id)
                                }),
                            },
                          ],
                          e.clientX,
                          e.clientY,
                        )
                      }}
                    >
                      {t.name}
                    </span>
                  )}
                  <div>
                    <button
                      aria-pressed={t.mute}
                      title="Mute"
                      aria-label={`Mute ${t.name}`}
                      onClick={() =>
                        edit('Mute track', q => {
                          q.tracks[i].mute = !t.mute
                        })
                      }
                    >
                      M
                    </button>
                    <button
                      aria-pressed={t.solo}
                      title="Only this"
                      aria-label={`Only ${t.name}`}
                      onClick={() =>
                        edit('Solo track', q => {
                          q.tracks[i].solo = !t.solo
                        })
                      }
                    >
                      S
                    </button>
                  </div>
                </div>
                <div
                  className="au-trk"
                  style={{ width: W, backgroundSize: `${z * 16}px 100%, ${z * 4}px 100%${z > 16 ? `, ${z}px 100%` : ''}` }}
                  onPointerDown={e => lane(e, t.id)}
                  onContextMenu={e => e.preventDefault()}
                >
                  {s.clips
                    .filter(c => c.track === t.id)
                    .map(c => {
                      const w = Math.max(4, c.len * z),
                        name = c.name ?? (c.kind === 'pat' ? s.pats.find(p => p.id === c.ref)?.name : s.sounds[c.ref]?.name)
                      return (
                        <div
                          key={c.id}
                          data-clip={c.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${name}, from ${barsAt(c.at)}`}
                          aria-pressed={sel.includes(c.id)}
                          className={cx('au-clip', c.kind, sel.includes(c.id) && 'sel', c.mute && 'off')}
                          style={{ left: c.at * z, width: w, '--h': clipHue(s, c) } as React.CSSProperties}
                          onPointerDown={e => down(e, c)}
                          onDoubleClick={() => {
                            if (c.kind === 'pat') put({ pat: c.ref, pane: 'beat' })
                            else put({ pane: 'remix' })
                          }}
                          onContextMenu={e => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (!sel.includes(c.id)) put({ clips: [c.id] })
                            clipMenu(e.clientX, e.clientY)
                          }}
                        >
                          <span>
                            {c.kind === 'sound' && Math.abs(c.speed - 1) > 0.004 && <em>{Math.round(c.speed * 100)}%</em>}
                            {c.rev && <ChevronsRight size={11} style={{ transform: 'scaleX(-1)' }} />}
                            {name}
                          </span>
                          <ClipArt s={s} c={c} w={w} h={LH - 23} />
                          <i className="l" onPointerDown={e => edge(e, c, true)} />
                          <i className="r" onPointerDown={e => edge(e, c, false)} />
                        </div>
                      )
                    })}
                </div>
              </div>
            ))}
            <button
              className="au-addt"
              onClick={() =>
                edit('Add track', q => {
                  q.tracks.push(mkTrack(`Track ${q.tracks.length + 1}`))
                })
              }
            >
              <Plus size={13} />
              Track
            </button>
            {mq && <i className="mq" style={{ left: HW + mq.x, top: mq.y, width: mq.w, height: mq.h }} />}
          </div>
          <div className="au-ph" ref={head} style={{ left: HW }}>
            <b />
          </div>
        </div>
        {!s.clips.length && (
          <div className="au-none">
            <Eraser size={0} />
            <b>Nothing on the timeline yet</b>
            <span>
              {touch
                ? 'Add a sound or a video, or put a pattern here.'
                : 'Drop sounds or videos here, or put a pattern in with the button above.'}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}
