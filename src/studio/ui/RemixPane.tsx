import { useMemo, useRef } from 'react'
import { AudioWaveform, Check, ChevronDown, Play, Save, Undo2 } from 'lucide-react'
import { cx, drag, popup } from '../../ui/bits'
import { pickFiles } from '../../ui/platform'
import { deck } from '../deck'
import { speedNote, wave } from '../draw'
import { FXS, fxVal, mkFx, tidy } from '../fx'
import { forgetOwn, AS_IT_WAS, partOf, PARTS, REMIXES, saveRemix, useFull, useOwn, type Part, type Remix } from '../presets'
import { MASTER, secs, type Clip, type Song, type Tone } from '../song'
import { addFiles, edit, editClips, ownInsert, play, put, settleEdit, song, ss, stop, useStudio } from '../store'
import { ask, clipHue, Draw, now, Seg, useFrame } from './parts'

const time = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const Line = ({
  name,
  note,
  v,
  min,
  max,
  step = 1,
  d,
  on,
  say,
  tick,
}: {
  /** a box to tick in front */ tick?: { on: boolean; run: () => void }
  name: string
  note?: string
  v: number
  min: number
  max: number
  step?: number
  d: number
  on: (v: number) => void
  say: string
}) => {
  const f = (x: number) => `${Math.max(0, Math.min(1, (x - min) / (max - min))) * 100}%`
  return (
    <label className={cx('au-line', !!tick && 'au-tick', tick?.on && 'on')}>
      {tick && (
        <button
          type="button"
          role="checkbox"
          aria-checked={tick.on}
          aria-label={`Use ${name.toLowerCase()}`}
          onClick={e => {
            e.preventDefault()
            tick.run()
          }}
        >
          <Check size={13} strokeWidth={3.4} />
        </button>
      )}
      <span
        onClick={
          tick &&
          (e => {
            e.preventDefault()
            tick.run()
          })
        }
      >
        <b>{name}</b>
        {note && <small>{note}</small>}
      </span>
      <input
        type="range"
        aria-label={name}
        aria-valuetext={say}
        min={min}
        max={max}
        step={step}
        value={v}
        style={{ '--f': f(v), '--z': f(d) } as React.CSSProperties}
        onChange={e => on(+e.target.value)}
        onPointerUp={settleEdit}
        onDoubleClick={() => on(d)}
      />
      <em>{say}</em>
    </label>
  )
}

/** The sound being worked on: the picked one, or the first. */
const useSound = () => {
  const s = useStudio(q => q.song),
    ids = useStudio(q => q.clips),
    l = s?.clips.filter(c => c.kind === 'sound') ?? []
  return { l, c: l.find(k => ids.includes(k.id)) ?? (l[0] as Clip | undefined) }
}
const setSpeed = (c: Clip, v: number) =>
  editClips(
    'Speed',
    k => {
      const q = k.speed / v
      k.speed = v
      k.len *= q
      k.off *= q
    },
    'speed',
    [c.id],
  )
const hearIt = (c: Clip) => {
  if (!ss().playing) {
    put({ mode: 'song' })
    void play(c.at)
  }
}
const fxOfClip = (s: Song, c: Clip) => (c.ins !== MASTER ? (s.ins.find(i => i.id === c.ins)?.fx ?? []) : [])
/** Everything that can be ticked, each with its amount. Ticking one leaves the others as they are, so any mix works. */
function Ticks({ c }: { c: Clip }) {
  const s = useStudio(q => q.song)!,
    fx = fxOfClip(s, c)
  const setPart = (p: Part, v: number | null, merge = '') => {
    if (v === null && !partOf(fx, p)) return
    const to = ownInsert({ clip: c.id })
    edit(
      p.name,
      q => {
        const n = q.ins.find(i => i.id === to)!,
          g = n.fx.find(f => f.type === p.type)
        if (v === null) n.fx = n.fx.filter(f => f.type !== p.type)
        else if (g) {
          g.on = true
          g.p[p.knob] = v
        } else n.fx.push(mkFx(p.type, { ...p.p, [p.knob]: v }))
        n.fx = tidy(n.fx)
      },
      merge,
    )
  }
  return (
    <>
      {PARTS.map(p => {
        const f = partOf(fx, p),
          k = FXS[p.type].knobs.find(k => k.id === p.knob)!,
          v = f ? fxVal(f, p.knob) : 0,
          flip = p.id === 'door',
          lo = p.id === 'wide' ? 100 : 0,
          max = flip ? 100 : k.max,
          from = (x: number) => (flip ? Math.round(4000 / 10 ** ((x / 100) * 1.3)) : x),
          to = flip && f ? Math.round((Math.log10(4000 / v) / 1.3) * 100) : v
        return (
          <Line
            key={p.id}
            name={p.name}
            tick={{
              on: !!f,
              run: () => {
                setPart(p, f ? null : p.p[p.knob])
                hearIt(c)
              },
            }}
            v={f ? Math.max(lo, Math.min(max, to)) : lo}
            min={lo}
            max={max}
            d={lo}
            on={x => setPart(p, x <= lo ? null : from(x), 'rx' + p.id)}
            say={!f ? 'Off' : p.id === 'loud' ? `+${Math.round(v)} dB` : `${Math.round(to)}%`}
          />
        )
      })}
    </>
  )
}
/** On computers these sit in a bar that's always there, whatever is open under it. */
export function SoundBar() {
  const { l, c } = useSound(),
    s = useStudio(q => q.song)!
  if (!c) return null
  const slow = c.speed < 0.996,
    fast = c.speed > 1.004,
    pct = Math.round(c.speed * 100),
    set = (v: number) => {
      setSpeed(c, v)
      settleEdit()
      hearIt(c)
    }
  return (
    <section className="au-soundbar" aria-label="Sound effects bar" style={{ '--h': clipHue(s, c) } as React.CSSProperties}>
      <div className="who">
        {l.length > 1 ? (
          <select className="pick" aria-label="Sound to change" value={c.id} onChange={e => put({ clips: [e.target.value] })}>
            {l.map((k, i) => (
              <option key={k.id} value={k.id}>
                {k.name ?? s.sounds[k.ref]?.name ?? `Sound ${i + 1}`}
              </option>
            ))}
          </select>
        ) : (
          <b title={s.sounds[c.ref]?.name}>{c.name ?? s.sounds[c.ref]?.name}</b>
        )}
        <span>Select any mix</span>
      </div>
      <Line
        name="Slowed"
        tick={{ on: slow, run: () => set(slow ? 1 : 0.85) }}
        v={slow ? 100 - pct : 0}
        min={0}
        max={50}
        d={0}
        on={v => setSpeed(c, v < 1 ? 1 : 1 - v / 100)}
        say={slow ? `${pct}%` : 'Off'}
      />
      <Line
        name="Sped up"
        tick={{ on: fast, run: () => set(fast ? 1 : 1.2) }}
        v={fast ? pct - 100 : 0}
        min={0}
        max={50}
        d={0}
        on={v => setSpeed(c, v < 1 ? 1 : 1 + v / 100)}
        say={fast ? `${pct}%` : 'Off'}
      />
      <Ticks c={c} />
    </section>
  )
}

/** Everything for one sound in one place: slower that keeps sounding right, bass, space, and one-tap remixes. */
export function RemixPane({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    { l: sounds, c } = useSound(),
    own = useOwn(o => o.remixes),
    full = useFull(o => o.on),
    W = touch ? Math.min(innerWidth - 28, 700) : 760,
    H = touch ? 92 : 104,
    ph = useRef<HTMLDivElement>(null)
  const src = c && s.sounds[c.ref],
    whole = useMemo(
      () =>
        c && src
          ? ({ ...c, off: 0, in: 0, out: src.dur, speed: 1, rev: false, fadeIn: 0, fadeOut: 0, len: (src.dur * s.bpm) / 60, at: 0 } as Clip)
          : null,
      [c?.ref, c?.gain, s.bpm, src],
    )
  useFrame(() => {
    const e = ph.current
    if (!e || !c || !src) return
    const t = secs(s, now() - c.at),
      q = c.rev ? c.out - (c.off + t) * c.speed : c.in + (c.off + t) * c.speed,
      on = t >= 0 && t <= secs(s, c.len)
    e.style.display = on ? '' : 'none'
    e.style.transform = `translateX(${(q / src.dur) * W}px)`
  })
  if (!c || !src || !whole)
    return (
      <section className="au-remix none">
        <AudioWaveform size={30} />
        <b>Pick a sound to work on</b>
        <p>Slow it down, boost the bass, add space or clean up a voice. Videos work too: the sound is taken out of them.</p>
        <button className="b2 pri" onClick={() => void pickFiles('').then(l => addFiles(l))}>
          Choose a file
        </button>
      </section>
    )
  const use = [c.id],
    speed = (v: number) => setSpeed(c, v),
    was = AS_IT_WAS
  const fx = fxOfClip(s, c),
    hear = () => hearIt(c)
  const apply = (r: Remix) => {
    const to = ownInsert({ clip: c.id })
    edit(r.name, q => {
      const k = q.clips.find(x => x.id === c.id)!,
        d = k.speed / r.speed
      k.speed = r.speed
      k.len *= d
      k.off *= d
      k.tone = r.tone
      k.semi = r.semi
      q.ins.find(i => i.id === to)!.fx = tidy(r.fx.map(([t, p]) => mkFx(t, { ...p })))
    })
    hear()
  }
  const slow = c.speed < 0.996,
    fast = c.speed > 1.004,
    same = (r: Remix) =>
      Math.abs(c.speed - r.speed) < 0.004 &&
      c.tone === r.tone &&
      c.semi === r.semi &&
      r.fx.length === fx.filter(f => f.on).length &&
      r.fx.every(([t, p]) => {
        const f = fx.find(f => f.type === t && f.on)
        return !!f && Object.entries(p).every(([k, v]) => k === 'low' || Math.abs(fxVal(f, k) - v) < 0.01)
      })
  const save = () =>
    ask('Name this mix', 'My mix', n =>
      saveRemix({
        name: n.slice(0, 30),
        speed: c.speed,
        tone: c.tone,
        semi: c.semi,
        fx: fx.filter(f => f.on).map(f => [f.type, { ...f.p }]),
      }),
    )
  const trim = (e: React.PointerEvent, end: boolean) => {
    const a = c.in,
      b = c.out
    e.stopPropagation()
    drag(
      e,
      dx =>
        editClips(
          'Trim',
          k => {
            const d = (dx / W) * src.dur
            if (end) k.out = Math.max(k.in + 0.1, Math.min(src.dur, b + d))
            else k.in = Math.max(0, Math.min(k.out - 0.1, a + d))
            k.off = 0
            k.len = (((k.out - k.in) / k.speed) * song().bpm) / 60
          },
          'trimsrc',
          use,
        ),
      settleEdit,
      'ew-resize',
    )
  }
  const pct = Math.round(c.speed * 100)
  return (
    <section className="au-remix" aria-label="Remix" style={{ '--h': clipHue(s, c) } as React.CSSProperties}>
      <header>
        <b>{c.name ?? src.name}</b>
        <span>
          {time(src.dur)}
          {Math.abs(c.speed - 1) > 0.004 && `, now ${time(secs(s, c.len))}`}
        </span>
        {sounds.length > 1 && (
          <select className="pick" aria-label="Sound" value={c.id} onChange={e => put({ clips: [e.target.value] })}>
            {sounds.map(k => (
              <option key={k.id} value={k.id}>
                {s.sounds[k.ref]?.name}
              </option>
            ))}
          </select>
        )}
        <span className="sp" />
        <button
          className="chip"
          onClick={() => {
            if (ss().playing) stop()
            else {
              put({ mode: 'song' })
              void play(c.at)
            }
          }}
        >
          <Play size={12} />
          Hear it
        </button>
      </header>
      <div
        className="au-wave"
        style={{ width: W, height: H }}
        onPointerDown={e => {
          const q = ((e.clientX - e.currentTarget.getBoundingClientRect().left) / W) * src.dur,
            t = c.rev ? c.out - q : q - c.in
          if (t >= 0 && !e.button) {
            deck.wake()
            put({ mode: 'song' })
            void play(c.at + ((t / c.speed - c.off) * s.bpm) / 60)
          }
        }}
      >
        <Draw w={W} h={H} dep={[whole, src]} on={(x, w, h) => wave(x, s, whole, w, h, clipHue(s, c))} />
        <i className="cut" style={{ left: 0, width: (c.in / src.dur) * W }} />
        <i className="cut" style={{ left: (c.out / src.dur) * W, right: 0 }} />
        <button className="hdl" aria-label="Start" style={{ left: (c.in / src.dur) * W }} onPointerDown={e => trim(e, false)} />
        <button className="hdl end" aria-label="End" style={{ left: (c.out / src.dur) * W }} onPointerDown={e => trim(e, true)} />
        <div className="au-ph" ref={ph} />
      </div>
      <div className="au-pre">
        <button
          className="chip"
          onClick={e => {
            const b = e.currentTarget.getBoundingClientRect()
            popup(
              [
                ...own.map(r => ({
                  label: `★ ${r.name}`,
                  check: same(r),
                  sub: [
                    { label: 'Use', run: () => apply(r) },
                    { label: 'Forget', run: () => forgetOwn(r.id) },
                  ],
                })),
                own.length > 0 && ('-' as const),
                ...REMIXES.slice(1).map(r => ({ label: r.name, check: same(r), run: () => apply(r) })),
              ],
              b.left,
              b.bottom + 4,
              220,
            )
          }}
        >
          Start from a preset
          <ChevronDown size={13} />
        </button>
        <button className="chip" onClick={save}>
          <Save size={13} />
          Save this mix
        </button>
        {(fx.length > 0 || c.speed !== 1 || c.semi !== 0) && (
          <button className="chip" onClick={() => apply({ ...was })}>
            <Undo2 size={13} />
            Take everything off
          </button>
        )}
      </div>
      <div className="au-lines">
        {touch && <h3>Select as many as you like</h3>}
        <div className="au-big">
          {touch && (
            <div className="au-two">
              <button
                role="checkbox"
                aria-checked={slow}
                onClick={() => {
                  speed(slow ? 1 : 0.85)
                  settleEdit()
                  hear()
                }}
              >
                <i>
                  <Check size={13} strokeWidth={3.4} />
                </i>
                Slowed
              </button>
              <button
                role="checkbox"
                aria-checked={fast}
                onClick={() => {
                  speed(fast ? 1 : 1.2)
                  settleEdit()
                  hear()
                }}
              >
                <i>
                  <Check size={13} strokeWidth={3.4} />
                </i>
                Sped up
              </button>
            </div>
          )}
          <Line
            name="Speed"
            note={speedNote(c.speed, c.tone, c.semi)}
            v={pct}
            min={50}
            max={150}
            d={100}
            on={v => speed(Math.abs(v - 100) < 1.5 ? 1 : v / 100)}
            say={`${pct}%`}
          />
          {(full || c.speed !== 1 || c.tone !== 'auto') && (
            <Seg
              label="Pitch while slower or faster"
              v={c.tone}
              on={(tone: Tone) =>
                editClips(
                  'Pitch',
                  k => {
                    k.tone = tone
                  },
                  '',
                  use,
                )
              }
              opts={[
                ['auto', 'Auto'],
                ['tape', 'Like a tape'],
                ['keep', 'Same pitch'],
              ]}
            />
          )}
          {full && (
            <p className="note">
              {c.tone === 'auto'
                ? 'Auto lets the pitch drop a little, then holds it, clears up the mud and brings the brightness back. Voices keep sounding like voices.'
                : c.tone === 'tape'
                  ? 'Pitch and speed move together, like slowing a tape with your finger.'
                  : 'Only the speed changes. The pitch stays where it was.'}
            </p>
          )}
        </div>
        {touch && <Ticks c={c} />}
        <h3>Fine-tune</h3>
        <Line
          name="Volume"
          v={c.gain}
          min={-24}
          max={12}
          step={0.5}
          d={0}
          on={v =>
            editClips(
              'Volume',
              k => {
                k.gain = v
              },
              'gain',
              use,
            )
          }
          say={`${c.gain > 0 ? '+' : ''}${c.gain} dB`}
        />
        <Line
          name="Pitch"
          v={c.semi}
          min={-12}
          max={12}
          d={0}
          on={v =>
            editClips(
              'Pitch',
              k => {
                k.semi = v
              },
              'semi',
              use,
            )
          }
          say={c.semi ? `${c.semi > 0 ? '+' : ''}${c.semi}` : '0'}
        />
        <Line
          name="Fade in"
          v={c.fadeIn ?? 0}
          min={0}
          max={8}
          step={0.1}
          d={0}
          on={v =>
            editClips(
              'Fade in',
              k => {
                k.fadeIn = v
              },
              'fi',
              use,
            )
          }
          say={`${(c.fadeIn ?? 0).toFixed(1)} s`}
        />
        <Line
          name="Fade out"
          v={c.fadeOut ?? 0}
          min={0}
          max={8}
          step={0.1}
          d={0}
          on={v =>
            editClips(
              'Fade out',
              k => {
                k.fadeOut = v
              },
              'fo',
              use,
            )
          }
          say={`${(c.fadeOut ?? 0).toFixed(1)} s`}
        />
      </div>
      <footer>
        <button
          className={cx('chip', c.rev && 'pri')}
          aria-pressed={c.rev}
          onClick={() =>
            editClips(
              'Play backwards',
              k => {
                k.rev = !k.rev
              },
              '',
              use,
            )
          }
        >
          Backwards
        </button>
        <button className="chip" onClick={() => put({ ins: ownInsert({ clip: c.id }), pane: 'mix' })}>
          All effects
        </button>
      </footer>
    </section>
  )
}
