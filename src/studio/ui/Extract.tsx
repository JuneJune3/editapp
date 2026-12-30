import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, FileAudio2, Pause, Play } from 'lucide-react'
import { pickFiles, safeName } from '../../ui/platform'
import { fail, set, toast } from '../../ui/store'
import { keepFile } from '../../ui/save'
import { cx } from '../../ui/bits'
import { encode, KINDS, type SoundKind } from '../encode'
import { peaksOf, takeAll, takeSound, type Taken } from '../extract'
import { HUES } from '../song'
import { keepSound, openSong, songOf } from '../store'
import { Draw } from './parts'

/** Take the sound out of files and save it, or carry on with it in the studio. */
export function Extract({ back }: { back: () => void }) {
  const [got, setGot] = useState<(Taken & { file?: File; track: number })[]>([]),
    [bad, setBad] = useState<string[]>([]),
    [kind, setKind] = useState<SoundKind>('mp3'),
    [on, setOn] = useState(-1),
    [over, setOver] = useState(false),
    ctx = useRef<AudioContext | null>(null),
    src = useRef<AudioBufferSourceNode | null>(null)
  const hush = () => {
    if (src.current) {
      src.current.onended = null
      src.current.stop()
      src.current = null
    }
    setOn(-1)
  }
  useEffect(
    () => () => {
      src.current?.stop()
      void ctx.current?.close()
    },
    [],
  )
  const take = async (l: File[]) => {
    if (!l.length) return
    try {
      const r = await takeAll(l, busy => set({ busy }))
      setGot(g => [...r.got.map(t => ({ ...t, track: 0, file: l.length === 1 ? l[0] : undefined })), ...g])
      setBad(r.bad)
    } catch (e) {
      fail(e)
    } finally {
      set({ busy: null })
    }
  }
  const play = (i: number) => {
    const was = on
    hush()
    if (was === i) return
    const c = (ctx.current ??= new AudioContext())
    void c.resume()
    const n = c.createBufferSource()
    n.buffer = got[i].sound
    n.connect(c.destination)
    n.start()
    n.onended = () => setOn(-1)
    src.current = n
    setOn(i)
  }
  const save = async (t: Taken) => {
    try {
      set({ busy: `Making the ${KINDS[kind].name}` })
      const to = await keepFile(`${safeName(t.name)}.${KINDS[kind].ext}`, await encode(t.sound, kind))
      if (to) toast(`Saved to ${to}.`)
    } catch (e) {
      fail(e)
    } finally {
      set({ busy: null })
    }
  }
  const swap = async (i: number, track: number) => {
    const t = got[i]
    if (!t.file) return
    hush()
    try {
      set({ busy: 'Taking the other track' })
      const r = await takeSound(t.file, t.file.name, { track })
      setGot(g => g.map((x, j) => (j === i ? { ...r, file: t.file, track, tracks: x.tracks } : x)))
    } catch (e) {
      fail(e)
    } finally {
      set({ busy: null })
    }
  }
  return (
    <main className="au-start">
      <header>
        <button
          className="ib"
          aria-label="Back"
          title="Back"
          onClick={() => {
            hush()
            back()
          }}
        >
          <ChevronLeft size={20} />
        </button>
        <h1>Take the sound out</h1>
      </header>
      <div
        className={cx('au-drop', over && 'over')}
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault()
          e.stopPropagation()
          setOver(false)
          void take([...e.dataTransfer.files])
        }}
      >
        <FileAudio2 size={28} />
        <p>Videos, music, old formats, voice notes, slideshows, even a ZIP full of files.</p>
        <button className="b2 pri" onClick={() => void pickFiles('').then(take)}>
          Choose files
        </button>
      </div>
      {bad.length > 0 && (
        <div className="br-bad" role="alert">
          {bad.map(b => (
            <p key={b}>{b}</p>
          ))}
        </div>
      )}
      {got.length > 0 && (
        <>
          <div className="au-kind" role="radiogroup" aria-label="Save as">
            {(Object.keys(KINDS) as SoundKind[]).map(k => (
              <button key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>
                <b>{KINDS[k].name}</b>
                <span>{KINDS[k].about}</span>
              </button>
            ))}
          </div>
          <ul className="au-got">
            {got.map((t, i) => (
              <li key={i}>
                <button className="ib pl" aria-label={on === i ? `Stop ${t.name}` : `Play ${t.name}`} onClick={() => play(i)}>
                  {on === i ? <Pause size={18} /> : <Play size={18} />}
                </button>
                <div>
                  <b>{t.name}</b>
                  <Peaks t={t} c={HUES[i % HUES.length]} />
                  {t.tracks.length > 1 && (
                    <select
                      className="pick"
                      aria-label="Sound track"
                      value={t.track}
                      disabled={!t.file}
                      onChange={e => void swap(i, +e.target.value)}
                    >
                      {t.tracks.map((n, j) => (
                        <option key={j} value={j}>
                          {n}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  className="b2"
                  onClick={() => {
                    hush()
                    openSong(songOf([keepSound(t)]), 'remix')
                  }}
                >
                  Edit
                </button>
                <button className="b2 pri" onClick={() => void save(t)}>
                  Save
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
function Peaks({ t, c }: { t: Taken; c: string }) {
  const [p] = useState(() => peaksOf(t.sound))
  return (
    <Draw
      w={300}
      h={30}
      dep={[t]}
      on={(x, w, h) => {
        const n = p.length / 2
        x.fillStyle = c
        for (let i = 0; i < w; i += 2) {
          let m = 0
          for (let j = Math.floor((i / w) * n); j < Math.ceil(((i + 2) / w) * n); j++) m = Math.max(m, p[j * 2 + 1] ?? 0, -(p[j * 2] ?? 0))
          const y = Math.max(1, (m / 127) * h)
          x.fillRect(i, (h - y) / 2, 1.3, y)
        }
      }}
    />
  )
}
