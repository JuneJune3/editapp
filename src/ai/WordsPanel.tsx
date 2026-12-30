import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Check, Plus, Scissors, Search, Undo2, Wand2 } from 'lucide-react'
import { layerFromAsset } from '../core/factory'
import type { Asset, Layer } from '../core/types'
import { cx } from '../ui/bits'
import { cloneLayer, comp, editComp, get, seek, set, toast, useS } from '../ui/store'
import { AIGate, CreditsLine, useAIReady } from './ready'
import { cutPauses, steady } from './silence'
import { Sheet, shut, talkers } from './Tools'
import { knownScript, transcribeAsset } from './transcribe'
import { allWords, cutsFor, fillers, findWords, type Word } from './words'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const Busy = ({ title, text }: { title: string; text: string }) => (
  <Sheet title={title} back>
    <div className="ai-prog">
      <div className="ai-spin" />
      <p>{text}</p>
      <p className="c-note">What’s said is kept on this device, so this only happens once for each clip.</p>
    </div>
  </Sheet>
)

/** Edit a video by editing what's said: strike words out and the video closes up around them. */
export function EditWords() {
  useS(s => s.project)
  const sel = useS(s => s.sel),
    layers = talkers(),
    [src, setSrc] = useState(layers.find(l => sel.includes(l.id))?.id ?? layers[0]?.id ?? ''),
    l = layers.find(x => x.id === src),
    a = l?.asset ? (get().project.assets[l.asset] as Asset) : undefined,
    sp = l ? steady(l) : null
  const [words, setWords] = useState<Word[] | null>(null),
    [gone, setGone] = useState<Set<number>>(new Set()),
    [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState(''),
    [q, setQ] = useState(''),
    paint = useRef<boolean | null>(null),
    time = useS(s => s.time)
  const range = l && a && sp ? ([Math.max(0, (l.in - l.start) * sp), Math.min(a.dur, (l.out - l.start) * sp)] as [number, number]) : null,
    key = l ? [l.id, l.asset, l.in, l.out, l.start].join() : ''
  useEffect(() => {
    setGone(new Set())
    setWords(null)
    if (a && range)
      void knownScript(a).then(k => {
        if (k) setWords(allWords(k).filter(w => w.start >= range[0] - 0.05 && w.end <= range[1] + 0.1))
      })
  }, [key])
  const hits = useMemo(
    () =>
      new Set(
        words && q.trim()
          ? findWords(words, q).flatMap(i =>
              q
                .trim()
                .split(/\s+/)
                .map((_, j) => i + j),
            )
          : [],
      ),
    [words, q],
  )
  const ready = useAIReady()
  if (!ready && !words && layers.length) return <AIGate name="Edit by words" onClose={shut} />
  if (busy) return <Busy title="Edit by words" text={busy} />
  const listen = async () => {
    if (!a || !range) return
    setErr('')
    setBusy('Listening…')
    try {
      const s = await transcribeAsset(a, t => setBusy(t), range),
        w = allWords(s)
      if (!w.length) throw new Error('No speech was found in that clip.')
      setWords(w)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const at = (t: number) => l!.start + t / sp!,
    now = words && l ? words.findLastIndex(w => at(w.start) <= time + 0.02) : -1
  const mark = (i: number, v: boolean) =>
    setGone(s => {
      const n = new Set(s)
      if (v) n.add(i)
      else n.delete(i)
      return n
    })
  const under = (e: React.PointerEvent) => {
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-w]')
    return b ? +(b as HTMLElement).dataset.w! : -1
  }
  const parts = words && l && sp ? cutsFor(words, gone).map(([p, r]) => [at(p), at(r)] as [number, number]) : [],
    less = parts.reduce((n, [p, r]) => n + Math.min(r, l!.out) - Math.max(p, l!.in), 0),
    ums = words ? fillers(words) : []
  const cut = () => {
    let n = 0
    editComp('Edit by words', c => {
      n = cutPauses(c, src, parts, x => cloneLayer(JSON.parse(JSON.stringify(x))))
    })
    if (n) {
      toast(`Took out ${gone.size} ${gone.size === 1 ? 'word' : 'words'}. It’s ${less.toFixed(1)} s shorter.`)
      shut()
    } else setErr('Those words are too short to cut cleanly.')
  }
  return (
    <Sheet
      title="Edit by words"
      back
      foot={
        words ? (
          <>
            <button className="c-b" disabled={!gone.size} onClick={() => setGone(new Set())}>
              <Undo2 size={14} />
              Put back
            </button>
            <button className="c-b pri" disabled={!gone.size} onClick={cut}>
              <Scissors size={15} />
              {gone.size ? `Take out ${gone.size} ${gone.size === 1 ? 'word' : 'words'}` : 'Take out'}
            </button>
          </>
        ) : (
          <button className="c-b pri" disabled={!l || !sp} onClick={() => void listen()}>
            <Wand2 size={15} />
            Read the words
          </button>
        )
      }
    >
      {!layers.length ? (
        <p className="c-lead">Add a clip with talking in it first.</p>
      ) : (
        <>
          {layers.length > 1 && (
            <div className="ai-field">
              <label htmlFor="ew-clip">Clip</label>
              <select id="ew-clip" className="c-in" value={src} onChange={e => setSrc(e.target.value)}>
                {layers.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}, {clock(x.in)} to {clock(x.out)}
                  </option>
                ))}
              </select>
            </div>
          )}
          {!sp ? (
            <p className="ai-err">This clip changes speed along the way. Set it to a steady speed first.</p>
          ) : !words ? (
            <>
              <p className="c-lead">See everything that’s said as text. Tap a word to strike it out, and the video closes up around it.</p>
              <CreditsLine />
            </>
          ) : (
            <>
              <div className="ew-bar">
                <label>
                  <Search size={14} />
                  <input
                    value={q}
                    placeholder="Find a word"
                    aria-label="Find a word"
                    onChange={e => setQ(e.target.value)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter') return
                      const f = findWords(words, q),
                        n = f.find(i => at(words[i].start) > time + 0.05) ?? f[0]
                      if (n !== undefined) {
                        seek(at(words[n].start))
                        document.querySelector(`[data-w="${n}"]`)?.scrollIntoView({ block: 'center' })
                      }
                    }}
                  />
                </label>
                {ums.length > 0 && (
                  <button className="c-b" onClick={() => setGone(s => new Set([...s, ...ums]))}>
                    Strike {ums.length} {ums.length === 1 ? '“um”' : '“ums”'}
                  </button>
                )}
              </div>
              <div
                className="ew"
                onPointerDown={e => {
                  const i = under(e)
                  if (i < 0) return
                  paint.current = !gone.has(i)
                  mark(i, paint.current)
                  seek(at(words[i].start))
                }}
                onPointerMove={e => {
                  if (paint.current === null || !e.buttons) return
                  const i = under(e)
                  if (i >= 0 && gone.has(i) !== paint.current) mark(i, paint.current)
                }}
                onPointerUp={() => {
                  paint.current = null
                }}
                onPointerLeave={() => {
                  paint.current = null
                }}
              >
                {words.map((w, i) => (
                  <span
                    key={i}
                    data-w={i}
                    role="checkbox"
                    tabIndex={0}
                    aria-checked={!gone.has(i)}
                    className={cx(
                      gone.has(i) && 'cut',
                      i === now && 'now',
                      hits.has(i) && 'found',
                      i > 0 && w.start - words[i - 1].end > 0.9 && 'gap',
                    )}
                    onKeyDown={e => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault()
                        mark(i, !gone.has(i))
                      }
                    }}
                  >
                    {w.word}
                  </span>
                ))}
              </div>
              <p className="c-note">
                {gone.size
                  ? `The clip goes from ${clock(l!.out - l!.in)} to ${clock(Math.max(0, l!.out - l!.in - less))}. Captions and layers on top move along.`
                  : 'Tap a word, or drag across a few. Tap it again to put it back.'}
              </p>
            </>
          )}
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

interface Hit {
  a: Asset
  t: number
  text: string
  on: Layer | null
}
/** Search everything that's said in the project's clips and jump there. */
export function FindSaid() {
  const assets = useS(s => s.project.assets),
    list = Object.values(assets).filter(a => a.hasAudio && a.kind === 'video') as Asset[],
    [q, setQ] = useState(''),
    [scripts, setScripts] = useState<Record<string, Word[]>>({}),
    [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState('')
  useEffect(() => {
    void Promise.all(list.map(async a => [a.id, await knownScript(a)] as const)).then(r =>
      setScripts(Object.fromEntries(r.filter(x => x[1]).map(([id, s]) => [id, allWords(s!)]))),
    )
  }, [list.length])
  const left = list.filter(a => !scripts[a.id]),
    mins = Math.ceil(left.reduce((n, a) => n + a.dur, 0) / 60)
  const ready = useAIReady()
  if (!ready && left.length === list.length && list.length) return <AIGate name="Search your clips" onClose={shut} />
  if (busy) return <Busy title="Search your clips" text={busy} />
  const listen = async () => {
    setErr('')
    try {
      for (const [i, a] of left.entries()) {
        const s = await transcribeAsset(a, t => setBusy(left.length > 1 ? `${a.name}: ${t} (${i + 1} of ${left.length})` : t))
        setScripts(m => ({ ...m, [a.id]: allWords(s) }))
      }
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const c = comp(),
    hits: Hit[] =
      q.trim().length < 2
        ? []
        : list
            .flatMap(a => {
              const w = scripts[a.id] ?? []
              return findWords(w, q)
                .slice(0, 20)
                .map(i => ({
                  a,
                  t: w[i].start,
                  text: w
                    .slice(Math.max(0, i - 4), i + 9)
                    .map(x => x.word)
                    .join(' '),
                  on:
                    c.layers.find(l => {
                      if (l.asset !== a.id) return false
                      const sp = steady(l)
                      return !!sp && l.start + w[i].start / sp >= l.in && l.start + w[i].start / sp < l.out
                    }) ?? null,
                }))
            })
            .slice(0, 60)
  const go = (h: Hit) => {
    if (h.on) {
      seek(h.on.start + h.t / steady(h.on)!)
      set({ sel: [h.on.id] })
      return shut()
    }
    const t = get().time
    editComp('Add moment', k => {
      const l = layerFromAsset(h.a, k, t)
      const from = Math.max(0, h.t - 0.3),
        len = Math.min(8, h.a.dur - from)
      l.start = t - from
      l.in = t
      l.out = t + len
      k.layers.unshift(l)
      if (l.out > k.dur) {
        k.dur = l.out
        k.work = [0, k.dur]
      }
    })
    toast('Added at the playhead.')
    shut()
  }
  return (
    <Sheet
      title="Search your clips"
      back
      foot={
        left.length ? (
          <button className="c-b pri" onClick={() => void listen()}>
            <Wand2 size={15} />
            Listen to {left.length === list.length ? (list.length === 1 ? 'the clip' : 'all clips') : `${left.length} more`}
          </button>
        ) : undefined
      }
    >
      {!list.length ? (
        <p className="c-lead">Add videos with talking in them first.</p>
      ) : (
        <>
          <div className="ew-bar">
            <label>
              <Search size={14} />
              <input
                autoFocus
                value={q}
                placeholder="A word or a phrase"
                aria-label="Search what’s said"
                onChange={e => setQ(e.target.value)}
              />
            </label>
          </div>
          {hits.length > 0 ? (
            <ul className="ew-hits">
              {hits.map((h, i) => (
                <li key={i}>
                  <button onClick={() => go(h)}>
                    {h.on ? <Check size={15} /> : <Plus size={15} />}
                    <span>
                      <b>{h.text}</b>
                      <small>
                        {h.a.name}, {clock(h.t)}
                        {h.on ? '' : '. Not in the edit yet, tap to add it'}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="c-note">
              {q.trim().length >= 2 && Object.keys(scripts).length
                ? `Nobody says “${q.trim()}”${left.length ? ' in the clips I’ve listened to' : ''}.`
                : 'Find the moment someone says something, and jump right to it.'}
            </p>
          )}
          {left.length > 0 && (
            <p className="c-note">
              <AudioLines size={13} /> {left.length === 1 ? 'One clip hasn’t' : `${left.length} clips haven’t`} been listened to yet. That’s
              about {mins} {mins === 1 ? 'credit' : 'credits'}, once.
            </p>
          )}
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
