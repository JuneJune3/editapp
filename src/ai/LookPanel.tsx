import { needsPlus } from '../account/plus'
import { useState } from 'react'
import { ArrowDownUp, ImagePlus, Images, MessageSquareText, Palette, Plus, Scissors, Send } from 'lucide-react'
import { num } from '../core/anim'
import { layerFromAsset, pr } from '../core/factory'
import type { Asset, Comp, Layer } from '../core/types'
import { detectBeats, monoOf } from '../engine/audio'
import { contentBox } from '../engine/raster'
import { importFile } from '../ui/addfile'
import { cx } from '../ui/bits'
import { loadFont, usedFonts } from '../ui/persist'
import { comp, edit, editComp, fail, get, importMedia, openComp, set, toast, useS } from '../ui/store'
import { useBrand } from './brand'
import { openClips } from './ClipsTab'
import { card, onEdit } from './comment'
import { beforeAfter, put, reshape, sameShape, SIZES, SPLITS, type BA } from './layouts'
import { fit, takeOff, tonesOf, wear, worn } from './match'
import { typeThis } from './MagicPanel'
import { addClips } from './myclips'
import { MOVES, scene, splitPhoto, type Move } from './photo3d'
import { makeFiles } from './posting'
import { buildRough, rate, type Rated } from './rough'
import { go, Sheet, shut } from './Tools'

const pictures = () => comp().layers.filter(l => (l.type === 'video' || l.type === 'image') && l.asset)
const Err = ({ text }: { text: string }) =>
  text ? (
    <p className="ai-err" role="alert">
      {text}
    </p>
  ) : null
const Working = ({ title, text, f }: { title: string; text: string; f?: number }) => (
  <Sheet title={title} back>
    <div className="ai-prog">
      <div className="ai-spin" />
      <p>{text}</p>
      {f != null && (
        <div className="pbar" style={{ width: '100%' }}>
          <i style={{ width: `${Math.round(f * 100)}%` }} />
        </div>
      )}
    </div>
  </Sheet>
)
const Seg = <T extends string | number>({
  v,
  set: put,
  of,
  label,
}: {
  v: T
  set: (v: T) => void
  of: readonly (readonly [T, string])[]
  label: string
}) => (
  <div className="ai-field">
    <label>{label}</label>
    <div className="ai-seg">
      {of.map(([k, n]) => (
        <button key={k} aria-pressed={v === k} className={cx(v === k && 'on')} onClick={() => put(k)}>
          {n}
        </button>
      ))}
    </div>
  </div>
)
const pick = async () => {
  const ids = await importMedia(undefined, false, 'video/*,image/*,.mkv,.mov')
  return ids?.[0] ?? ''
}
const Which = ({
  id,
  label,
  v,
  set: put,
  of,
}: {
  id: string
  label: string
  v: string
  set: (v: string) => void
  of: { id: string; name: string }[]
}) => (
  <div className="ai-field">
    <label htmlFor={id}>{label}</label>
    <select id={id} className="c-in" value={v} onChange={e => put(e.target.value)}>
      {of.map(x => (
        <option key={x.id} value={x.id}>
          {x.name}
        </option>
      ))}
    </select>
  </div>
)

/** Give one clip the colors of another. */
export function Match() {
  const assets = useS(s => s.project.assets),
    sel = useS(s => s.sel)
  useS(s => s.project)
  const ls = pictures(),
    [me, setMe] = useState(ls.find(l => sel.includes(l.id))?.id ?? ls[0]?.id ?? ''),
    l = ls.find(x => x.id === me),
    others = (Object.values(assets) as Asset[]).filter(a => (a.kind === 'video' || a.kind === 'image') && a.id !== l?.asset),
    [ref, setRef] = useState(''),
    from = ref || ls.find(x => x.asset !== l?.asset)?.asset || others[0]?.id || '',
    [amt, setAmt] = useState(100),
    [all, setAll] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const run = async () => {
    setErr('')
    setBusy(true)
    try {
      const to = await tonesOf(assets[from] as Asset),
        who = all ? ls.filter(x => x.asset !== from) : [l!],
        done = new Map<string, ReturnType<typeof fit>>()
      for (const x of who)
        if (!done.has(x.asset!)) {
          const a = assets[x.asset!] as Asset,
            sp = num(x.p.speed, 0, 100) / 100 || 1,
            f = Math.max(0, (x.in - x.start) * sp),
            t = Math.min(a.dur, (x.out - x.start) * sp)
          done.set(x.asset!, fit(await tonesOf(a, ...(!all && t > f ? ([f, t] as const) : ([] as const))), to))
        }
      editComp('Match colors', c => {
        for (const x of c.layers) if (who.some(w => w.id === x.id)) wear(x, done.get(x.asset!)!, amt)
      })
      toast(who.length === 1 ? 'Colors matched. Fine-tune them under the clip’s effects.' : `Matched ${who.length} clips.`)
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const add = async () => {
    try {
      const id = await pick()
      if (id) setRef(id)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Sheet
      title="Match colors"
      back
      foot={
        <>
          {l && worn(l) && (
            <button
              className="c-b"
              onClick={() => {
                editComp('Take the match off', c => {
                  for (const x of c.layers) if (all || x.id === me) takeOff(x)
                })
                toast('Back to its own colors.')
              }}
            >
              Take it off
            </button>
          )}
          <button className="c-b pri" disabled={busy || !l || !from} onClick={() => void run()}>
            <Palette size={15} />
            {busy ? 'Looking…' : 'Match'}
          </button>
        </>
      }
    >
      {!l ? (
        <p className="c-lead">Add a clip first.</p>
      ) : (
        <>
          <p className="c-lead">Makes clips from different places look like they belong together.</p>
          {ls.length > 1 && !all && <Which id="cm-a" label="Change this clip" v={me} set={setMe} of={ls} />}
          <div className="ai-field">
            <label htmlFor="cm-b">To look like</label>
            <div className="ai-row">
              {others.length > 0 && (
                <select id="cm-b" className="c-in" value={from} onChange={e => setRef(e.target.value)}>
                  {others.map(a => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="c-b" onClick={() => void add()}>
                <ImagePlus size={14} />
                {others.length ? 'Other' : 'Pick a photo or video'}
              </button>
            </div>
          </div>
          <Seg
            label="How much"
            v={amt}
            set={setAmt}
            of={
              [
                [45, 'A little'],
                [75, 'Most'],
                [100, 'Fully'],
              ] as const
            }
          />
          {ls.length > 2 && (
            <div className="ai-mini">
              <label>
                <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />
                Every clip on the timeline
              </label>
            </div>
          )}
        </>
      )}
      <Err text={err} />
    </Sheet>
  )
}

/** A photo that moves like it was filmed. */
export function Photo3D() {
  const assets = useS(s => s.project.assets),
    sel = useS(s => s.sel)
  useS(s => s.project)
  const ls = comp().layers.filter(l => l.type === 'image' && l.asset && assets[l.asset]),
    [me, setMe] = useState(ls.find(l => sel.includes(l.id))?.id ?? ls[0]?.id ?? ''),
    [move, setMove] = useState<Move>('push'),
    [amt, setAmt] = useState(1),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    l = ls.find(x => x.id === me) ?? ls[0]
  const add = async () => {
    try {
      const [id] = (await importMedia(undefined, true, 'image/*')) ?? []
      if (id) {
        const x = comp().layers.find(q => q.asset === id)
        if (x) setMe(x.id)
      }
    } catch (e) {
      fail(e)
    }
  }
  const run = async () => {
    if (await needsPlus('3D photo')) return
    setErr('')
    setBusy(true)
    try {
      const a = assets[l.asset!] as Asset,
        s = await splitPhoto(a, matchMedia('(pointer: coarse)').matches ? 1280 : 1800)
      if (s.share < 0.012 || s.share > 0.93)
        throw new Error('I couldn’t tell the subject from the background in this photo. One clear person or thing works best.')
      const [f, b] = [await importFile(s.front), await importFile(s.back)],
        P = get().project.assets,
        k = scene(comp(), P[f], P[b], move, Math.max(0.5, l.out - l.in), amt)
      edit('3D photo', p => {
        p.comps[k.id] = k
        p.order.push(k.id)
        const c = p.comps[get().comp],
          x = c.layers.find(q => q.id === l.id)
        if (!x) return
        x.type = 'comp'
        x.comp = k.id
        x.color = 8
        delete x.asset
        x.name = '3D photo'
        x.start = x.in
        x.audio = false
        x.p.anchor = pr([k.w / 2, k.h / 2, 0])
        x.p.scale = pr([100, 100, 100])
        x.p.pos = pr([c.w / 2, c.h / 2, 0])
        x.p.speed ??= pr(100)
      })
      toast('Your photo moves now. Press play.')
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (busy) return <Working title="3D photo" text="Lifting the subject off…" />
  return (
    <Sheet
      title="3D photo"
      back
      foot={
        <button className="c-b pri" disabled={!l} onClick={() => void run()}>
          <Images size={15} />
          Make it move
        </button>
      }
    >
      <p className="c-lead">
        The person or thing in a photo is lifted off the background, and a camera drifts past. It’s made on your device.
      </p>
      {!l ? (
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void add()}>
          <ImagePlus size={14} />
          Add a photo
        </button>
      ) : (
        <>
          {ls.length > 1 && <Which id="p3-a" label="Photo" v={l.id} set={setMe} of={ls} />}
          <div className="ai-field">
            <label>Camera</label>
            <div className="ai-chips">
              {(Object.entries(MOVES) as [Move, string][]).map(([k, n]) => (
                <button key={k} aria-pressed={move === k} className={cx(move === k && 'on')} onClick={() => setMove(k)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <Seg
            label="How deep"
            v={amt}
            set={setAmt}
            of={
              [
                [0.65, 'Subtle'],
                [1, 'Normal'],
                [1.5, 'Strong'],
              ] as const
            }
          />
        </>
      )}
      <Err text={err} />
    </Sheet>
  )
}

/** Two videos in one frame. */
export function Duet() {
  const assets = useS(s => s.project.assets),
    sel = useS(s => s.sel)
  useS(s => s.project)
  const ls = pictures(),
    [one, setOne] = useState(ls.find(l => sel.includes(l.id))?.id ?? ls[0]?.id ?? ''),
    [two, setTwo] = useState(''),
    [how, setHow] = useState('stack'),
    [flip, setFlip] = useState(false),
    [snd, setSnd] = useState<'both' | 'one' | 'two'>('both'),
    [err, setErr] = useState('')
  const l = ls.find(x => x.id === one),
    of = [
      ...ls.filter(x => x.id !== one).map(x => ({ id: x.id, name: x.name })),
      ...(Object.values(assets) as Asset[])
        .filter(a => a.kind !== 'audio' && a.id !== l?.asset && !ls.some(x => x.asset === a.id))
        .map(a => ({ id: a.id, name: a.name })),
    ],
    other = two || of[0]?.id || ''
  const add = async () => {
    try {
      const id = await pick()
      if (id) setTwo(id)
    } catch (e) {
      fail(e)
    }
  }
  const run = () => {
    try {
      const P = get().project
      editComp(`Split: ${SPLITS[how].name}`, c => {
        const C = c as Comp,
          a = C.layers.find(x => x.id === one)!
        let b = C.layers.find(x => x.id === other)
        if (!b) {
          b = layerFromAsset(P.assets[other], C, a.in)
          C.layers.unshift(b)
        } else {
          const d = a.in - b.in
          b.start += d
          b.in += d
          b.out += d
        }
        b.out = Math.min(b.out, C.dur)
        b.main = false
        const [x, y] = SPLITS[how].boxes(C),
          gap = how === 'corner' ? 0 : Math.round(Math.min(C.w, C.h) * 0.006)
        put(P, C, a, flip ? y : x, gap)
        put(P, C, b, flip ? x : y, gap)
        a.audio = a.audio && snd !== 'two'
        b.audio = b.audio && snd !== 'one'
        const top = flip ? a : b,
          low = flip ? b : a,
          i = C.layers.indexOf(top),
          j = C.layers.indexOf(low)
        if (i > j) {
          C.layers.splice(i, 1)
          C.layers.splice(j, 0, top)
        }
      })
      toast('Both start together. Drag one inside its half to move the crop.')
      shut()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const c = comp()
  return (
    <Sheet
      title="Split screen"
      back
      foot={
        <button className="c-b pri" disabled={!l || !other} onClick={run}>
          <ArrowDownUp size={15} />
          Put them together
        </button>
      }
    >
      {!l ? (
        <p className="c-lead">Add the first clip to your timeline, then come back.</p>
      ) : (
        <>
          <div className="splits">
            {Object.entries(SPLITS).map(([k, s]) => (
              <button key={k} aria-pressed={how === k} onClick={() => setHow(k)}>
                <i style={{ aspectRatio: `${c.w}/${c.h}` }}>
                  {s.boxes(c).map((b, i) => (
                    <b
                      key={i}
                      className={cx((i === 1) !== flip && 'two')}
                      style={{
                        left: `${b.x * 100}%`,
                        top: `${b.y * 100}%`,
                        width: `${b.w * 100}%`,
                        height: `${b.h * 100}%`,
                        borderRadius: b.round ? '50%' : 0,
                      }}
                    >
                      {(i === 1) !== flip ? 2 : 1}
                    </b>
                  ))}
                </i>
                {s.name}
              </button>
            ))}
          </div>
          {ls.length > 1 && (
            <Which
              id="du-a"
              label="First clip"
              v={one}
              set={v => {
                setOne(v)
                if (v === two) setTwo('')
              }}
              of={ls}
            />
          )}
          <div className="ai-field">
            <label htmlFor="du-b">Second clip</label>
            <div className="ai-row">
              {of.length > 0 && (
                <select id="du-b" className="c-in" value={other} onChange={e => setTwo(e.target.value)}>
                  {of.map(x => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="c-b" onClick={() => void add()}>
                <Plus size={14} />
                {of.length ? 'Other' : 'Pick a clip'}
              </button>
            </div>
          </div>
          <Seg
            label="Sound from"
            v={snd}
            set={setSnd}
            of={
              [
                ['both', 'Both'],
                ['one', 'First'],
                ['two', 'Second'],
              ] as const
            }
          />
          <div className="ai-mini">
            <label>
              <input type="checkbox" checked={flip} onChange={e => setFlip(e.target.checked)} />
              Swap their places
            </label>
          </div>
        </>
      )}
      <Err text={err} />
    </Sheet>
  )
}

/** Show the raw clips next to the finished edit. */
export function Before() {
  const [how, setHow] = useState<BA>('sweep'),
    [names, setNames] = useState(true),
    [err, setErr] = useState('')
  const run = async () => {
    try {
      if (names) await loadFont('Montserrat', 800)
      const ks = beforeAfter(get().project, comp(), how, names)
      edit('Before and after', p => {
        for (const k of ks) {
          p.comps[k.id] = k
          p.order.push(k.id)
        }
      })
      openComp(ks.at(-1)!.id)
      toast('It’s in a new comp. Your edit hasn’t changed.')
      shut()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Sheet
      title="Before and after"
      back
      foot={
        <button className="c-b pri" onClick={() => void run()}>
          <ArrowDownUp size={15} />
          Make it
        </button>
      }
    >
      <p className="c-lead">Shows your clips as you filmed them next to the finished edit. People love these.</p>
      <Seg
        label="How"
        v={how}
        set={setHow}
        of={
          [
            ['sweep', 'A line wipes over'],
            ['stack', 'Top and bottom'],
            ['first', 'One, then the other'],
          ] as const
        }
      />
      <div className="ai-mini">
        <label>
          <input type="checkbox" checked={names} onChange={e => setNames(e.target.checked)} />
          Write “Before” and “After” on it
        </label>
      </div>
      <Err text={err} />
    </Sheet>
  )
}

const TINTS = [
  [1, 0.42, 0.27],
  [0.35, 0.55, 1],
  [0.2, 0.7, 0.5],
  [0.75, 0.4, 0.95],
  [1, 0.7, 0.15],
]
/** Answer a comment in a video, or let it say what to edit. */
export function Comment() {
  const brand = useBrand(s => s.b),
    tints = [...brand.colors, ...TINTS].slice(0, 6),
    [name, setName] = useState(''),
    [text, setText] = useState(''),
    [dark, setDark] = useState(false),
    [tint, setTint] = useState(0),
    [len, setLen] = useState(4)
  const run = async () => {
    try {
      await Promise.all([600, 700, 800].map(w => loadFont('Figtree Variable', w)))
      const c = comp(),
        t = Math.min(get().time, Math.max(0, c.dur - 1)),
        k = card(
          { name: name.trim(), text: text.trim(), dark, color: tints[tint] },
          Math.round(Math.min(c.w, c.h) * 0.84),
          c.fps,
          Math.min(len, c.dur - t),
        )
      let id = ''
      edit('Comment card', p => {
        p.comps[k.id] = k
        p.order.push(k.id)
        const q = p.comps[get().comp],
          l = onEdit(q as Comp, k, t)
        id = l.id
        q.layers.unshift(l)
      })
      set({ sel: [id] })
      toast('The comment is on your edit. Drag it where you like.')
      shut()
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Sheet
      title="Comment card"
      back
      foot={
        <>
          <button
            className="c-b"
            disabled={text.trim().length < 3}
            onClick={() => {
              typeThis(text.trim().slice(0, 300))
              go('type')
            }}
          >
            <Send size={14} />
            Do what it says
          </button>
          <button className="c-b pri" disabled={!text.trim()} onClick={() => void run()}>
            <MessageSquareText size={15} />
            Add the card
          </button>
        </>
      }
    >
      <p className="c-lead">Put a comment on screen and answer it. If it asks for an edit, “Do what it says” tries it.</p>
      <div className="ai-field">
        <label htmlFor="co-n">Who wrote it</label>
        <input id="co-n" className="c-in" maxLength={40} value={name} placeholder="edits4life" onChange={e => setName(e.target.value)} />
      </div>
      <div className="ai-field">
        <label htmlFor="co-t">The comment</label>
        <textarea
          id="co-t"
          className="c-in"
          rows={3}
          maxLength={220}
          value={text}
          placeholder="do one where it zooms on every beat"
          onChange={e => setText(e.target.value)}
        />
      </div>
      <div className="ai-row">
        <div style={{ flex: 1 }}>
          <Seg
            label="Card"
            v={dark ? 'd' : 'l'}
            set={v => setDark(v === 'd')}
            of={
              [
                ['l', 'Light'],
                ['d', 'Dark'],
              ] as const
            }
          />
        </div>
        <div style={{ flex: 1.3 }}>
          <Seg
            label="On screen for"
            v={len}
            set={setLen}
            of={
              [
                [3, '3 s'],
                [4, '4 s'],
                [6, '6 s'],
              ] as const
            }
          />
        </div>
      </div>
      <div className="hues" role="radiogroup" aria-label="Circle color">
        {tints.map((h, i) => (
          <button
            key={i}
            role="radio"
            aria-checked={tint === i}
            aria-label={`Color ${i + 1}`}
            style={{ background: `rgb(${h.map(x => Math.round(x * 255)).join()})` }}
            onClick={() => setTint(i)}
          />
        ))}
      </div>
    </Sheet>
  )
}

/** Best bits of your clips, cut together. */
export function Rough() {
  const assets = useS(s => s.project.assets),
    list = Object.values(assets) as Asset[],
    clips = list.filter(a => a.kind !== 'audio'),
    songs = list.filter(a => a.kind === 'audio'),
    [off, setOff] = useState<string[]>([]),
    [song, setSong] = useState<string | null>(null),
    s = song ?? songs[0]?.id ?? '',
    [total, setTotal] = useState(30),
    [fast, setFast] = useState(1),
    [busy, setBusy] = useState<[string, number] | null>(null),
    [err, setErr] = useState(''),
    use = clips.filter(a => !off.includes(a.id))
  const add = async (accept: string) => {
    try {
      const ids = (await importMedia(undefined, false, accept)) ?? [],
        a = ids.map(i => get().project.assets[i]).find(x => x?.kind === 'audio')
      if (a) setSong(a.id)
    } catch (e) {
      fail(e)
    }
  }
  const run = async () => {
    setErr('')
    try {
      const rated: { a: Asset; r: Rated }[] = []
      for (const [i, a] of use.entries()) {
        setBusy([`Watching ${a.name}`, i / use.length])
        rated.push({ a, r: await rate(a, 160, f => setBusy([`Watching ${a.name}`, (i + f) / use.length])) })
      }
      let m: Parameters<typeof buildRough>[2]
      if (s && assets[s]) {
        setBusy(['Finding the beats', 1])
        const a = assets[s] as Asset,
          b = detectBeats(await monoOf(a, 0, Math.min(a.dur, total + 2)))
        if (b.beats.length > 3) m = { a, beats: b.beats, every: [4, 2, 1][fast] }
      }
      const now = comp(),
        k = buildRough(rated, { w: now.w, h: now.h, fps: now.fps, total, piece: [4, 2.4, 1.3][fast] }, m)
      edit('Rough cut', p => {
        p.comps[k.id] = k
        p.order.push(k.id)
      })
      openComp(k.id)
      toast(`${k.layers.filter(l => l.type !== 'audio').length} pieces, ${Math.round(k.dur)} seconds. Now make it yours.`)
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  if (busy) return <Working title="Rough cut" text={busy[0] + '…'} f={busy[1]} />
  return (
    <Sheet
      title="Rough cut"
      back
      foot={
        <button className="c-b pri" disabled={!use.length} onClick={() => void run()}>
          <Scissors size={15} />
          Cut it
        </button>
      }
    >
      <p className="c-lead">
        Finds the liveliest, sharpest parts of your clips and puts them in a row, on your device. A start to build on, not a finished edit.
      </p>
      <div className="ai-field">
        <label>
          Clips <span style={{ fontWeight: 400 }}>({use.length} picked)</span>
        </label>
        <div className="ai-chips">
          {clips.map(a => (
            <button
              key={a.id}
              aria-pressed={!off.includes(a.id)}
              className={cx(!off.includes(a.id) && 'on')}
              onClick={() => setOff(p => (p.includes(a.id) ? p.filter(x => x !== a.id) : [...p, a.id]))}
            >
              {a.name}
            </button>
          ))}
        </div>
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void add('video/*,image/*,.mkv,.mov')}>
          <Plus size={14} />
          Add clips
        </button>
      </div>
      <div className="ai-field">
        <label htmlFor="ro-s">Song</label>
        <div className="ai-row">
          <select id="ro-s" className="c-in" value={s} onChange={e => setSong(e.target.value)}>
            <option value="">None, keep the clips’ own sound</option>
            {songs.map(a => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button className="c-b" onClick={() => void add('audio/*,.mp3,.m4a,.wav,.ogg,.flac')}>
            <Plus size={14} />
            Add
          </button>
        </div>
      </div>
      <Seg
        label="Length"
        v={total}
        set={setTotal}
        of={
          [
            [15, '15 s'],
            [30, '30 s'],
            [60, '1 min'],
          ] as const
        }
      />
      <Seg
        label="Pace"
        v={fast}
        set={setFast}
        of={
          [
            [0, 'Calm'],
            [1, 'Normal'],
            [2, 'Fast'],
          ] as const
        }
      />
      <Err text={err} />
    </Sheet>
  )
}

const wide = (l: Layer, c: Comp): [number, number] => {
  const b = contentBox(l, [c.w, c.h], Math.min(l.out, l.in + (l.text?.animInDur ?? 0) + 0.1), c)
  return [b[2] - b[0], b[3] - b[1]]
}
/** One edit, every shape people post in, saved to My clips. */
export function Sizes() {
  const c = useS(s => s.project.comps[s.comp]),
    [pick, setPick] = useState(() => SIZES.filter(z => !sameShape(c, z[2], z[3])).map(z => z[0])),
    [err, setErr] = useState('')
  const run = async () => {
    try {
      await usedFonts()
      const p = get().project,
        made: Comp[] = [],
        short = Math.min(c.w, c.h) / 1080
      for (const [n, , w, h] of SIZES)
        if (pick.includes(n)) {
          if (sameShape(c, w, h)) {
            made.push(c)
            continue
          }
          const k = reshape(p, c, Math.round((w * short) / 2) * 2, Math.round((h * short) / 2) * 2, wide)
          k.name = `${c.name} ${n.replace(':', ' by ')}`
          made.push(k)
        }
      edit('Every size', q => {
        for (const k of made)
          if (!q.comps[k.id]) {
            q.comps[k.id] = k
            q.order.push(k.id)
          }
      })
      const s = get(),
        title = c.name === 'Main' ? s.project.name : c.name,
        ids = addClips(
          made.map(k => ({
            comp: k.id,
            project: s.lib ?? undefined,
            from: s.project.name,
            title: `${title} (${SIZES.find(z => sameShape(k, z[2], z[3]))?.[0] ?? `${k.w}×${k.h}`})`,
            caption: '',
            w: k.w,
            h: k.h,
            dur: k.dur,
          })),
        )
      void makeFiles(ids)
      shut()
      openClips()
      toast(`Making ${ids.length} ${ids.length === 1 ? 'video' : 'videos'}. You can keep editing.`)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <Sheet
      title="Every size"
      back
      foot={
        <button className="c-b pri" disabled={!pick.length || !c.layers.length} onClick={() => void run()}>
          <Images size={15} />
          Make {pick.length === 1 ? 'it' : `all ${pick.length}`}
        </button>
      }
    >
      <p className="c-lead">
        Your edit in every shape people post in. Clips fill the new frame, and words move so nothing hangs over the edge. The videos land in
        My clips, one after another.
      </p>
      <div className="sizes">
        {SIZES.map(([n, what, w, h]) => (
          <button
            key={n}
            role="checkbox"
            aria-checked={pick.includes(n)}
            onClick={() => setPick(p => (p.includes(n) ? p.filter(x => x !== n) : [...p, n]))}
          >
            <i style={{ aspectRatio: `${w}/${h}` }} />
            <b>{n}</b>
            <small>
              {what}
              {sameShape(c, w, h) && ' (this edit)'}
            </small>
          </button>
        ))}
      </div>
      <p className="c-note">Each size is its own comp, so you can open one and move things before you post.</p>
      <Err text={err} />
    </Sheet>
  )
}
