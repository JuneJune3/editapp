import { useEffect, useRef, useState } from 'react'
import { Music2, RefreshCw, Send, Smile, Sparkles, Type, Wand2 } from 'lucide-react'
import { mkComp, mkLayer, pr, layerFromAsset } from '../core/factory'
import { evalProp, mkKey } from '../core/anim'
import { previewStyle, stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Asset, Layer } from '../core/types'
import { cx } from '../ui/bits'
import { loadFont } from '../ui/persist'
import { comp, edit, editComp, fail, get, importMedia, openComp, toast, undo, useS } from '../ui/store'
import { AIGate, CreditsLine, useAIReady } from './ready'
import { onDevice } from './local/use'
import { ask } from './ask'
import { carryOut, songOf, summary, type Done } from './command'
import { chunkCaptions, lightUp } from './captions'
import { steady } from './silence'
import { go, Sheet, shut, talkers } from './Tools'
import { transcribeAsset, transcriptLines } from './transcribe'

const Busy = ({ title, text }: { title: string; text: string }) => (
  <Sheet title={title} back>
    <div className="ai-prog">
      <div className="ai-spin" />
      <p>{text}</p>
    </div>
  </Sheet>
)

const IDEAS = [
  'Zoom and flash on every beat',
  'Shake hard on the drop',
  'Make it black and white',
  'Slow the selected clip to half speed',
  'Fade out at the end',
  'Put “wait for it” at the start',
]
let start = ''
/** Open the typing tool with something already written. */
export const typeThis = (t: string) => {
  start = t
}
/** Say what you want and it's done, as ordinary layers you can change. */
export function TypeEdit() {
  const [text, setText] = useState(() => {
      const t = start
      start = ''
      return t
    }),
    [busy, setBusy] = useState(false),
    [log, setLog] = useState<{ ask: string; say: string; done: Done }[]>([]),
    [err, setErr] = useState(''),
    end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [log.length, busy])
  if (!useAIReady()) return <AIGate name="Edit by typing" onClose={shut} />
  const run = async (q = text) => {
    q = q.trim()
    if (!q || busy) return
    setBusy(true)
    setErr('')
    setText('')
    try {
      const c = comp(),
        s = get().sel,
        l = c.layers.find(x => s.includes(x.id))
      await loadFont('Anton', 400)
      const r = await ask('edit', { ask: q, dur: c.dur, now: get().time, song: !!songOf(c), sel: l?.name ?? '', what: summary(c) })
      if (!r.steps.length) throw new Error('I didn’t get that. Try saying it another way.')
      const done = await carryOut(r.steps, `“${q.slice(0, 40)}”`)
      setLog(x => [...x, { ask: q, say: done.did ? r.say : '', done }])
      if (done.open && !done.did) go(done.open)
    } catch (e) {
      setErr((e as Error).message)
      setText(q)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title="Edit by typing" back>
      {!log.length && (
        <>
          <p className="c-lead">Say what you want in your own words.</p>
          <div className="ty-ideas">
            {IDEAS.map(i => (
              <button key={i} disabled={busy} onClick={() => void run(i)}>
                {i}
              </button>
            ))}
          </div>
        </>
      )}
      {log.map((r, i) => (
        <div key={i} className="ty">
          <p className="me">{r.ask}</p>
          <div className="ty-it">
            {r.say && <p>{r.say}</p>}
            {r.done.cant.map((x, j) => (
              <p key={j} className="no">
                {x}
              </p>
            ))}
            {r.done.open && (
              <button className="c-b" onClick={() => go(r.done.open!)}>
                {r.done.open === 'captions' ? 'Add captions' : 'Remove pauses'}
              </button>
            )}
            {r.done.did > 0 && i === log.length - 1 && (
              <button
                className="c-link"
                onClick={() => {
                  undo()
                  setLog(l => l.slice(0, -1))
                  toast('Undone.')
                }}
              >
                Undo it
              </button>
            )}
          </div>
        </div>
      ))}
      {busy && (
        <div className="ty">
          <div className="ty-it">
            <div className="ai-spin" />
          </div>
        </div>
      )}
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
      <div ref={end} />
      <form
        className="ty-in"
        onSubmit={e => {
          e.preventDefault()
          void run()
        }}
      >
        <input
          className="c-in"
          autoFocus
          value={text}
          maxLength={300}
          disabled={busy}
          placeholder="Shake it when the beat drops"
          aria-label="What should happen?"
          onChange={e => setText(e.target.value)}
        />
        <button className="c-b pri" aria-label="Do it" disabled={busy || !text.trim()}>
          <Send size={16} />
        </button>
      </form>
      <p className="c-note">{onDevice() ? '' : 'One credit each time. '}Undo takes the whole change back.</p>
      <CreditsLine />
    </Sheet>
  )
}

const speech = async (l: Layer, on: (t: string) => void) => {
  const a = get().project.assets[l.asset!] as Asset,
    sp = steady(l) ?? 1
  return { sp, segs: await transcribeAsset(a, on, [Math.max(0, (l.in - l.start) * sp), Math.min(a.dur, (l.out - l.start) * sp)]) }
}

/** The big line people read in the first seconds. */
export function Hook() {
  useS(s => s.project)
  const l = talkers()[0],
    [about, setAbout] = useState(''),
    [list, setList] = useState<string[] | null>(null),
    [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState(''),
    [look, setLook] = useState('title')
  if (!useAIReady()) return <AIGate name="Opening line" onClose={shut} />
  if (busy) return <Busy title="Opening line" text={busy} />
  const run = async () => {
    setErr('')
    setBusy('Thinking…')
    try {
      let t = about.trim()
      if (!t) {
        if (!l) throw new Error('Say in a few words what the video is about.')
        const { segs } = await speech(l, setBusy)
        t = segs
          .map(s => s.text)
          .join(' ')
          .slice(0, 5000)
        if (!t) throw new Error('I didn’t hear anyone talk. Say in a few words what the video is about.')
      }
      setBusy('Writing a few…')
      const h = await ask('hook', { text: t })
      if (!h.length) throw new Error('Nothing good came out. Try again.')
      setList(h)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const use = async (t: string) => {
    const p = TEXT_PRESETS.find(x => x.id === look)!
    await loadFont(p.font, p.weight, false)
    editComp('Opening line', c => {
      const x = mkLayer('text', c, { name: 'Opening line', in: 0, start: 0, out: Math.min(c.dur, 3) }),
        w = t.split(/\s+/),
        n = w.length > 4 ? Math.ceil(w.length / 2) : w.length
      x.text!.text = [w.slice(0, n).join(' '), w.slice(n).join(' ')].filter(Boolean).join('\n')
      stylize(x, p)
      x.text!.animOut = 'Fade'
      x.text!.animOutDur = 0.3
      const long = Math.max(...x.text!.text.split('\n').map(s => s.length))
      x.p.size = pr(Math.round(Math.min(Math.min(c.w, c.h) / 7, (c.w * 0.86) / (long * 0.56))))
      x.p.pos = pr([c.w / 2, Math.round(c.h * 0.24), 0])
      c.layers.unshift(x)
    })
    toast('It’s on screen for the first 3 seconds.')
    shut()
  }
  return (
    <Sheet
      title="Opening line"
      back
      foot={
        <button className={cx('c-b', !list && 'pri')} onClick={() => void run()}>
          {list ? <RefreshCw size={15} /> : <Wand2 size={15} />}
          {list ? 'Write new ones' : 'Write some'}
        </button>
      }
    >
      {!list ? (
        <>
          <p className="c-lead">
            A strong first line keeps people watching.{' '}
            {l ? 'I’ll listen to your clip and write six.' : 'Tell me what the video is about and I’ll write six.'}
          </p>
          <div className="ai-field">
            <label htmlFor="hk">What’s it about? {l && <span style={{ fontWeight: 400 }}>(optional)</span>}</label>
            <input
              id="hk"
              className="c-in"
              value={about}
              maxLength={300}
              placeholder="My cat meets a cucumber"
              onChange={e => setAbout(e.target.value)}
            />
          </div>
          <CreditsLine />
        </>
      ) : (
        <>
          <div className="ai-field">
            <label>Look</label>
            <div className="ai-looks">
              {['title', 'punch', 'impact', 'chrome', 'negative', 'bebas'].map(id => {
                const p = TEXT_PRESETS.find(x => x.id === id)!
                return (
                  <button key={id} className={cx(look === id && 'on')} onClick={() => setLook(id)}>
                    <b style={previewStyle(p)}>Aa</b>
                    <span>{p.name}</span>
                  </button>
                )
              })}
            </div>
          </div>
          <ul className="ew-hits">
            {list.map(t => (
              <li key={t}>
                <button onClick={() => void use(t).catch(fail)}>
                  <Type size={15} />
                  <span>
                    <b>{t}</b>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
    </Sheet>
  )
}

/** Emojis and zooms where something worth it is said. */
export function Moments() {
  useS(s => s.project)
  const sel = useS(s => s.sel),
    layers = talkers().filter(l => l.type === 'video'),
    l = layers.find(x => sel.includes(x.id)) ?? layers[0],
    [emoji, setEmoji] = useState(true),
    [zoom, setZoom] = useState(true),
    [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState('')
  if (!useAIReady()) return <AIGate name="Emojis and zooms" onClose={shut} />
  if (busy) return <Busy title="Emojis and zooms" text={busy} />
  const run = async () => {
    setErr('')
    setBusy('Listening…')
    try {
      const { sp, segs } = await speech(l, setBusy)
      if (!segs.length) throw new Error('No speech was found in that clip.')
      setBusy('Picking the moments…')
      const m = (await ask('moments', { transcript: transcriptLines(segs), every: 5 }))
        .map(x => ({ ...x, at: l.start + x.t / sp }))
        .filter(x => x.at >= l.in && x.at < l.out - 0.4)
        .sort((a, b) => a.at - b.at)
      let e = 0,
        z = 0
      editComp('Emojis and zooms', c => {
        const v = c.layers.find(x => x.id === l.id)
        if (!v) return
        const pos = v.p.scale,
          k: ReturnType<typeof mkKey>[] = []
        m.forEach((x, i) => {
          const next = m[i + 1]?.at ?? l.out
          if (emoji && /\p{Extended_Pictographic}/u.test(x.emoji)) {
            const t = mkLayer('text', c, { name: x.emoji, in: x.at, start: x.at, out: Math.min(x.at + 1.7, next, l.out) })
            t.text!.text = x.emoji
            t.text!.animIn = 'Pop'
            t.text!.animInDur = 0.3
            t.text!.animOut = 'Fade'
            t.text!.animOutDur = 0.2
            t.p.size = pr(Math.round(Math.min(c.w, c.h) / 5.5))
            t.p.pos = pr([Math.round(c.w * (e % 2 ? 0.24 : 0.76)), Math.round(c.h * 0.3), 0])
            c.layers.unshift(t)
            e++
          }
          if (zoom && x.zoom && pos && !pos.k?.length) {
            const b = evalProp(pos, 0) as number[],
              a = x.at - v.start,
              end = Math.min(a + 2.4, Math.min(next, l.out) - v.start - 0.1),
              big = b.map((n, j) => (j < 2 ? n * 1.14 : n))
            if (end - a > 0.5) {
              k.push(
                mkKey(a, b, [0.1, 0.8, 0.3, 1]),
                mkKey(a + 0.22, big, [0, 0, 1, 1]),
                mkKey(end - 0.25, big, [0.33, 0, 0.67, 1]),
                mkKey(end, b, [0, 0, 1, 1]),
              )
              z++
            }
          }
        })
        if (k.length) v.p.scale = { v: pos.v, k }
      })
      if (!e && !z) throw new Error('Nothing stood out in that clip.')
      toast(
        [e && `${e} ${e === 1 ? 'emoji' : 'emojis'}`, z && `${z} ${z === 1 ? 'zoom' : 'zooms'}`].filter(Boolean).join(' and ') + ' added.',
      )
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Sheet
      title="Emojis and zooms"
      back
      foot={
        <button className="c-b pri" disabled={!l || !(emoji || zoom)} onClick={() => void run()}>
          <Smile size={15} />
          Add them
        </button>
      }
    >
      {!l ? (
        <p className="c-lead">Add a video with talking in it first.</p>
      ) : (
        <>
          <p className="c-lead">
            I listen to what’s said in <b>{l.name}</b> and add something to the moments that deserve it.
          </p>
          <div className="ai-mini">
            <label>
              <input type="checkbox" checked={emoji} onChange={e => setEmoji(e.target.checked)} />
              Emojis
            </label>
            <label>
              <input type="checkbox" checked={zoom} onChange={e => setZoom(e.target.checked)} />
              Zooms
            </label>
          </div>
          {zoom && !!l.p.scale.k?.length && <p className="c-note">This clip’s size is already animated, so only emojis are added.</p>}
          <CreditsLine />
        </>
      )}
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
    </Sheet>
  )
}

/** A song in, its words out: every line on screen in time, lighting up as it's sung. */
export function Lyrics() {
  const assets = useS(s => s.project.assets),
    songs = (Object.values(assets) as Asset[]).filter(a => a.hasAudio),
    [song, setSong] = useState(''),
    id = song || songs.find(a => a.kind === 'audio')?.id || songs[0]?.id || '',
    [look, setLook] = useState('bebas'),
    [lit, setLit] = useState<'fill' | 'pop' | 'box'>('fill'),
    [bg, setBg] = useState<'dark' | 'over'>('dark'),
    [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState('')
  if (!useAIReady()) return <AIGate name="Lyric video" onClose={shut} />
  if (busy) return <Busy title="Lyric video" text={busy} />
  const add = async () => {
    const ids = await importMedia(undefined, false, 'audio/*,.mp3,.m4a,.wav,.ogg,.flac')
    if (ids[0]) setSong(ids[0])
  }
  const run = async () => {
    const a = assets[id] as Asset
    setErr('')
    setBusy('Listening to the song…')
    try {
      const segs = await transcribeAsset(a, setBusy)
      if (!segs.length) throw new Error('I couldn’t make out any words in that song.')
      const p = TEXT_PRESETS.find(x => x.id === look)!,
        caps = chunkCaptions(segs, 5)
      await loadFont(p.font, p.weight, false)
      const color = [
        [1, 0.42, 0.27],
        [0.4, 0.85, 1],
        [1, 0.85, 0.2],
        [1, 0.45, 0.75],
      ]
      const lines = (c: { w: number; h: number; dur: number }, make: (o: Partial<Layer>) => Layer, off: number, from: number, to: number) =>
        caps.flatMap((q, i) => {
          const t0 = q.t0 + off,
            t1 = q.t1 + off
          if (t1 <= from || t0 >= to) return []
          const l = make({ name: q.text.slice(0, 24), in: Math.max(from, t0), start: Math.max(from, t0), out: Math.min(to, t1) }),
            w = q.text.split(' '),
            big = w.length < 3,
            y = [0.5, 0.42, 0.58, 0.46][i % 4]
          l.text!.text =
            w.length > 3 ? w.slice(0, Math.ceil(w.length / 2)).join(' ') + '\n' + w.slice(Math.ceil(w.length / 2)).join(' ') : q.text
          stylize(l, p)
          l.text!.animOut = 'None'
          const long = Math.max(...l.text!.text.split('\n').map(s => s.length))
          l.p.size = pr(Math.round(Math.min((c.w * 0.84) / (long * 0.52), Math.min(c.w, c.h) / (big ? 3.4 : 5))))
          l.p.pos = pr([c.w / 2, Math.round(c.h * y), 0])
          lightUp(l, q, { mode: lit, color: color[Math.floor(i / 8) % 4] }, t => t + off)
          return [l]
        })
      if (bg === 'over') {
        const s = comp().layers.find(x => x.asset === id && !x.p.speed?.k?.length),
          off = s ? s.start : 0
        editComp('Lyrics', c => {
          c.layers.unshift(...lines(c, o => mkLayer('text', c, o), off, s?.in ?? 0, s?.out ?? c.dur))
        })
        toast('The words are on your edit. Tap one to fix it.')
        return shut()
      }
      const now = comp(),
        c = mkComp({ name: 'Lyric video', w: now.w, h: now.h, fps: 30, dur: a.dur, bg: [0.04, 0.04, 0.06] }),
        sound = layerFromAsset(a, c, 0)
      c.layers = [...lines(c, o => mkLayer('text', c, o), 0, 0, a.dur), sound]
      edit('Lyric video', q => {
        q.comps[c.id] = c
        q.order.push(c.id)
      })
      openComp(c.id)
      toast('Your lyric video is ready. Tap a line to fix a word, or put a clip behind it.')
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Sheet
      title="Lyric video"
      back
      foot={
        <button className="c-b pri" disabled={!id} onClick={() => void run()}>
          <Music2 size={15} />
          Make it
        </button>
      }
    >
      <p className="c-lead">Put in a song and its words appear in time, lighting up as they’re sung.</p>
      <div className="ai-field">
        <label>Song</label>
        {songs.length > 0 && (
          <ul className="ai-src">
            {songs.map(a => (
              <li key={a.id}>
                <button className={cx(id === a.id && 'on')} onClick={() => setSong(a.id)}>
                  <Music2 size={15} />
                  <span>{a.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void add().catch(fail)}>
          <Music2 size={14} />
          Add a song
        </button>
      </div>
      <div className="ai-field">
        <label>Look</label>
        <div className="ai-looks">
          {['bebas', 'title', 'elegant', 'chrome', 'neon', 'marker'].map(x => {
            const p = TEXT_PRESETS.find(q => q.id === x)!
            return (
              <button key={x} className={cx(look === x && 'on')} onClick={() => setLook(x)}>
                <b style={previewStyle(p)}>Aa</b>
                <span>{p.name}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="ai-field">
        <label>Words</label>
        <div className="ai-seg">
          {(
            [
              ['fill', 'Fill up'],
              ['pop', 'Pop'],
              ['box', 'Box'],
            ] as const
          ).map(([k, n]) => (
            <button key={k} className={cx(lit === k && 'on')} onClick={() => setLit(k)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="ai-field">
        <label>Where</label>
        <div className="ai-seg">
          {(
            [
              ['dark', 'A new video'],
              ['over', 'On this edit'],
            ] as const
          ).map(([k, n]) => (
            <button key={k} className={cx(bg === k && 'on')} onClick={() => setBg(k)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <p className="c-note">
        <Sparkles size={12} /> Singing is harder to hear than talking, so check the words. Only use songs you’re allowed to.
      </p>
      <CreditsLine />
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
    </Sheet>
  )
}
