import { useEffect, useRef, useState } from 'react'
import { Mic, Play, Plus, Zap } from 'lucide-react'
import type { Comp, Layer } from '../core/types'
import { VOICES } from '../engine/voicefx'
import { cx } from '../ui/bits'
import { comp, editComp, editLayers, fail, get, importMedia, placeAssets, set, toast, useS } from '../ui/store'
import { HITS, hitsLayer } from './beatfx'
import { songOf, when } from './command'
import { soundAsset, soundsAt } from './putsound'
import { soundFile, SOUNDS } from './sounds'
import { Sheet, shut, talkers } from './Tools'

/** Effects that hit on the beat. */
export function BeatFx() {
  useS(s => s.project)
  const [pick, setPick] = useState<string[]>(['zoom', 'flash']),
    [at, setAt] = useState<'beats' | 'hits' | 'drop'>('beats'),
    [amt, setAmt] = useState(2),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    song = songOf()
  const run = async () => {
    setErr('')
    setBusy(true)
    try {
      const t = await when(at)
      if (!t.length) throw new Error('No clear beat was found in that song.')
      let id = ''
      editComp('Beat effects', c => {
        const l = hitsLayer(c, pick, t, amt)
        id = l.id
        c.layers.unshift(l)
      })
      set({ sel: [id] })
      toast(at === 'drop' ? 'It hits on the drop.' : `${t.length} hits, all in one layer. Delete it to take them off.`)
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const add = async () => {
    const ids = await importMedia(undefined, false, 'audio/*,.mp3,.m4a,.wav,.ogg,.flac')
    if (ids?.length) placeAssets(ids, 0)
  }
  return (
    <Sheet
      title="Beat effects"
      back
      foot={
        <button className="c-b pri" disabled={!song || !pick.length || busy} onClick={() => void run()}>
          <Zap size={15} />
          {busy ? 'Listening…' : 'Add them'}
        </button>
      }
    >
      {!song ? (
        <>
          <p className="c-lead">These follow a song. Add one, and the effects land on its beats by themselves.</p>
          <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void add().catch(fail)}>
            <Plus size={14} />
            Add a song
          </button>
        </>
      ) : (
        <>
          <div className="ai-field">
            <label>What hits</label>
            <div className="ai-chips">
              {Object.entries(HITS).map(([k, h]) => (
                <button
                  key={k}
                  aria-pressed={pick.includes(k)}
                  className={cx(pick.includes(k) && 'on')}
                  onClick={() => setPick(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]))}
                >
                  {h.name}
                </button>
              ))}
            </div>
          </div>
          <div className="ai-field">
            <label>When</label>
            <div className="ai-seg">
              {(
                [
                  ['beats', 'Every beat'],
                  ['hits', 'Every bar'],
                  ['drop', 'The drop'],
                ] as const
              ).map(([k, n]) => (
                <button key={k} className={cx(at === k && 'on')} onClick={() => setAt(k)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="ai-field">
            <label>How hard</label>
            <div className="ai-seg">
              {['Soft', 'Normal', 'Hard'].map((n, i) => (
                <button key={n} className={cx(amt === i + 1 && 'on')} onClick={() => setAmt(i + 1)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          {pick.includes('flash') && at === 'beats' && (
            <p className="c-note">Fast flashing can affect people with photosensitive epilepsy. “Every bar” is gentler.</p>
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

/** Where one clip ends and the next begins. */
const cuts = () => {
  const c = comp(),
    p = c.layers.filter(l => l.type === 'video' || l.type === 'image' || l.type === 'comp'),
    t = p.filter(l => l.in > 0.15 && p.some(o => o !== l && Math.abs(o.out - l.in) < 0.06)).map(l => l.in)
  return [...new Set(t.map(x => Math.round(x * 100) / 100))].sort((a, b) => a - b)
}
/** Whooshes, hits and pops, made on the device. */
export function Sfx() {
  useS(s => s.project)
  const [id, setId] = useState('whoosh'),
    [busy, setBusy] = useState(false),
    snd = useRef<HTMLAudioElement | null>(null),
    n = cuts().length
  useEffect(() => () => snd.current?.pause(), [])
  const hear = (k: string) => {
    setId(k)
    snd.current?.pause()
    const u = URL.createObjectURL(soundFile(k)),
      a = (snd.current = new Audio(u))
    a.onended = () => URL.revokeObjectURL(u)
    void a.play().catch(() => {})
  }
  const add = async (times: number[]) => {
    setBusy(true)
    try {
      const q = SOUNDS[id],
        a = await soundAsset(id)
      editComp(`Sound: ${q.name}`, c => {
        c.layers.push(...soundsAt(c as Comp, a, id, times))
      })
      toast(times.length === 1 ? `${q.name} added.` : `${q.name} on ${times.length} cuts.`)
      shut()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      title="Sound effects"
      back
      foot={
        <>
          <button className="c-b" disabled={busy} onClick={() => void add([get().time])}>
            Add at the playhead
          </button>
          <button className="c-b pri" disabled={busy || !n} onClick={() => void add(cuts())}>
            {n ? `On ${n === 1 ? 'the cut' : `all ${n} cuts`}` : 'On every cut'}
          </button>
        </>
      }
    >
      <div className="sfx">
        {Object.entries(SOUNDS).map(([k, s]) => (
          <button key={k} aria-pressed={id === k} onClick={() => hear(k)}>
            <Play size={14} fill="currentColor" />
            {s.name}
          </button>
        ))}
      </div>
      <p className="c-note">Tap one to hear it. They’re made by EditApp, so you can use them anywhere, also in videos you’re paid for.</p>
    </Sheet>
  )
}

/** Change how a clip's voice sounds. It plays right away and nothing about the file changes. */
export function VoiceFx() {
  useS(s => s.project)
  const sel = useS(s => s.sel),
    layers = talkers(),
    [src, setSrc] = useState(layers.find(l => sel.includes(l.id))?.id ?? layers[0]?.id ?? ''),
    l = layers.find(x => x.id === src)
  const put = (v?: string) =>
    editLayers(v ? `Voice: ${VOICES[v].name}` : 'Normal voice', [src], (x: Layer) => {
      if (v) x.voice = v
      else delete x.voice
    })
  return (
    <Sheet
      title="Voice effects"
      back
      foot={
        <button className="c-b pri" onClick={shut}>
          Done
        </button>
      }
    >
      {!l ? (
        <p className="c-lead">Add a clip with sound first.</p>
      ) : (
        <>
          {layers.length > 1 && (
            <div className="ai-field">
              <label htmlFor="vf-clip">Clip</label>
              <select id="vf-clip" className="c-in" value={src} onChange={e => setSrc(e.target.value)}>
                {layers.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="sfx">
            <button aria-pressed={!l.voice} onClick={() => put()}>
              <Mic size={14} />
              Normal
            </button>
            {Object.entries(VOICES).map(([k, v]) => (
              <button key={k} aria-pressed={l.voice === k} onClick={() => put(k)}>
                <Mic size={14} />
                {v.name}
              </button>
            ))}
          </div>
          <p className="c-note">Press play to hear it. “Clean up” takes out rumble and turns down the noise between words.</p>
        </>
      )}
    </Sheet>
  )
}
