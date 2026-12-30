import { useEffect, useState } from 'react'
import { AudioLines, ChevronLeft, Drum, FolderOpen, Ellipsis, Music2, Plus, Scissors, Snail, Search } from 'lucide-react'
import { openSounds } from '../../sounds/open'
import { cx, popup } from '../../ui/bits'
import { list, onLibrary, remove, type Item } from '../../ui/library'
import { isPhone, pickFiles } from '../../ui/platform'
import { fail, set, toast } from '../../ui/store'
import { takeAll } from '../extract'
import { fromFile, openKept } from '../keep'
import { GROOVES, grooveRow, HUES } from '../song'
import { blankSong, keepSound, newBeat, openSong, songOf } from '../store'
import { Extract } from './Extract'
import { leaveStudio } from '../start'
import { ask } from './parts'

const mins = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
async function openFiles(l: File[], pane: 'remix' | 'song' = 'remix') {
  if (!l.length) return
  try {
    if (l.length === 1 && /\.(editsong|zip)$/i.test(l[0].name)) {
      const s = await fromFile(l[0])
      if (s) return openSong(s, 'song')
    }
    const { got, bad } = await takeAll(l, busy => set({ busy }))
    if (bad.length) toast(bad[0], true)
    if (got.length) openSong(songOf(got.map(keepSound)), got.length > 1 ? 'song' : pane)
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
/** The studio's own front page. */
export function Start() {
  const [items, setItems] = useState<Item[]>([]),
    [over, setOver] = useState(false),
    [take, setTake] = useState(false)
  useEffect(() => {
    let on = true
    const f = () =>
      void list().then(l => {
        if (on) setItems(l.filter(i => i.song))
      })
    f()
    const off = onLibrary(f)
    return () => {
      on = false
      off()
    }
  }, [])
  if (take) return <Extract back={() => setTake(false)} />
  return (
    <main
      className={cx('au-start', over && 'over')}
      onDragOver={e => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={e => {
        if (!e.relatedTarget) setOver(false)
      }}
      onDrop={e => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        void openFiles([...e.dataTransfer.files])
      }}
    >
      <header>
        <button className="ib" aria-label="Home" title="Home" onClick={() => void leaveStudio()}>
          <ChevronLeft size={20} />
        </button>
        <h1>Audio studio</h1>
      </header>
      <div className="au-cards">
        <button className="a" onClick={() => void pickFiles('').then(l => openFiles(l))}>
          <Snail size={26} />
          <b>Slow it, boost it, clean it</b>
          <span>Pick a song, a recording or a video. Slower that still sounds right, a bass booster, reverb and more.</span>
        </button>
        <button className="b" onClick={() => openSong(newBeat(), 'beat')}>
          <Drum size={26} />
          <b>Make a beat</b>
          <span>Drums, instruments and a piano roll, with a rhythm already going.</span>
        </button>
        <button className="c" onClick={() => setTake(true)}>
          <Scissors size={26} />
          <b>Take the sound out</b>
          <span>From nearly any video or file, saved as MP3, M4A or WAV.</span>
        </button>
      </div>
      <div className="au-more">
        <button onClick={() => openSong(blankSong(), 'song')}>
          <Plus size={15} />
          Empty song
        </button>
        <button onClick={() => void pickFiles(isPhone ? '' : '.editsong,.zip,audio/*,video/*,*').then(l => openFiles(l, 'song'))}>
          <FolderOpen size={15} />
          Open a song file
        </button>
        <button onClick={() => openSounds('new')}>
          <Search size={15} />
          Find sounds
        </button>
      </div>
      <h2>Start from a rhythm</h2>
      <div className="au-grooves">
        {Object.entries(GROOVES).map(([n, g]) => (
          <button key={n} onClick={() => openSong(newBeat(n), 'beat')}>
            <svg viewBox="0 0 64 32" aria-hidden="true">
              {Object.keys(g.rows)
                .slice(0, 4)
                .map((k, y) =>
                  grooveRow(n, k).map((v, x) =>
                    v ? (
                      <rect
                        key={`${y}-${x}`}
                        x={x * 4 + 0.5}
                        y={y * 8 + 1}
                        width="3"
                        height="6"
                        rx="1"
                        fill={HUES[(y * 3) % HUES.length]}
                        opacity={0.4 + v * 0.6}
                      />
                    ) : null,
                  ),
                )}
            </svg>
            <b>{n}</b>
            <span>{g.bpm} BPM</span>
          </button>
        ))}
      </div>
      {items.length > 0 && (
        <>
          <h2>Your songs</h2>
          <div className="au-songs">
            {items.map(i => (
              <div key={i.id}>
                <button className="o" onClick={() => void openKept(i.id).catch(fail)}>
                  <i>{i.thumb ? <img src={i.thumb} alt="" /> : <Music2 size={22} />}</i>
                  <b>{i.name}</b>
                  <span>{mins(i.dur)}</span>
                </button>
                <button
                  className="m"
                  aria-label={`Options for ${i.name}`}
                  onClick={e => {
                    const b = e.currentTarget.getBoundingClientRect()
                    popup(
                      [
                        {
                          label: 'Rename',
                          run: () =>
                            ask('Rename song', i.name, n => void import('../../ui/library').then(l => l.rename(i.id, n)).catch(fail)),
                        },
                        { label: 'Duplicate', run: () => void import('../../ui/library').then(l => l.duplicate(i.id)).catch(fail) },
                        '-',
                        {
                          label: 'Delete',
                          run: () => void remove(i.id).then(() => toast(`“${i.name}” is in Recover projects for 30 days.`)),
                        },
                      ],
                      b.right - 160,
                      b.bottom + 2,
                      160,
                    )
                  }}
                >
                  <Ellipsis size={17} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {!items.length && (
        <p className="au-tip">
          <AudioLines size={16} />
          Songs you make are kept here and save by themselves.
        </p>
      )}
    </main>
  )
}
