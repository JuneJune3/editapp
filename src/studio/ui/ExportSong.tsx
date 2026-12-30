import { useState } from 'react'
import { Modal, Pick } from '../../ui/bits'
import { safeName } from '../../ui/platform'
import { fail, toast } from '../../ui/store'
import { keepFile } from '../../ui/save'
import { Zip } from '../../bring/zip'
import { openSounds } from '../../sounds/open'
import { encode, KINDS, type SoundKind } from '../encode'
import { render } from '../engine'
import { toFile } from '../keep'
import { secs, songLen, type Song } from '../song'
import { put, ss, stop, useStudio } from '../store'

/** Save the song as a sound, as one sound a track, or as a file to open again. */
export function ExportSong() {
  const s = useStudio(q => q.song)!,
    [kind, setKind] = useState<SoundKind>('mp3'),
    [part, setPart] = useState(0),
    [what, setWhat] = useState<'one' | 'parts' | 'song'>('one'),
    [at, setAt] = useState<number | null>(null),
    empty = !s.clips.length,
    pat = s.pats.find(p => p.id === ss().pat),
    [halt] = useState({ on: false })
  const range: [number, number] = part && s.loop ? s.loop : [0, songLen(s)],
    close = () => {
      halt.on = true
      put({ out: false })
    }
  // with nothing on the timeline yet, the open pattern is the song
  const full: Song =
      empty && pat
        ? {
            ...s,
            clips: [
              {
                id: 'x',
                track: s.tracks[0].id,
                kind: 'pat',
                ref: pat.id,
                at: 0,
                len: pat.len,
                off: 0,
                gain: 0,
                in: 0,
                out: 0,
                speed: 1,
                tone: 'auto',
                semi: 0,
                rev: false,
                ins: 'master',
              },
            ],
          }
        : s,
    [a, b] = empty && pat ? [0, pat.len] : range
  const go = async () => {
    stop()
    halt.on = false
    setAt(0)
    try {
      const name = safeName(s.name),
        o = { from: a, to: b, tail: 2.5, stopped: () => halt.on }
      let file: Blob, n: string
      if (what === 'song') {
        file = await toFile(s)
        n = name + '.editsong'
      } else if (what === 'one') {
        file = await encode(await render(full, { ...o, on: x => setAt(x * 0.8) }), kind)
        n = `${name}.${KINDS[kind].ext}`
      } else {
        const parts: Blob[] = [],
          z = new Zip(x => {
            parts.push(new Blob([x]))
          }),
          used = full.tracks.filter(t => full.clips.some(c => c.track === t.id))
        let i = 0
        for (const t of used) {
          const x = await render(
            { ...full, tracks: full.tracks.map(q => ({ ...q, mute: q.id !== t.id, solo: false })) },
            { ...o, on: v => setAt((i + v) / used.length) },
          )
          await z.add(`${String(i + 1).padStart(2, '0')} ${safeName(t.name)}.${KINDS[kind].ext}`, await encode(x, kind))
          i++
        }
        await z.end()
        file = new Blob(parts, { type: 'application/zip' })
        n = name + ' tracks.zip'
      }
      const to = await keepFile(n, file)
      if (to) {
        toast(`Saved to ${to}.`)
        put({ out: false })
      }
    } catch (e) {
      if ((e as Error).message !== 'cancelled') fail(e)
    } finally {
      setAt(null)
    }
  }
  /** Into the sound library: the mix goes to the form, which asks for a name and whether it's theirs to share. */
  const share = async () => {
    stop()
    halt.on = false
    setAt(0)
    try {
      const mix = await render(full, { from: a, to: b, tail: 1, on: setAt, stopped: () => halt.on })
      put({ out: false })
      openSounds('studio', { share: true, ready: { name: s.name, sound: mix } })
    } catch (e) {
      if ((e as Error).message !== 'cancelled') fail(e)
    } finally {
      setAt(null)
    }
  }
  return (
    <Modal
      title="Export"
      close={close}
      foot={
        at === null ? (
          <>
            <button className="b2" onClick={close}>
              Cancel
            </button>
            <button className="b2" onClick={() => void share()}>
              Share so others can use it
            </button>
            <button className="b2 pri" onClick={() => void go()}>
              {what === 'song' ? 'Save song file' : 'Export'}
            </button>
          </>
        ) : (
          <button
            className="b2"
            onClick={() => {
              halt.on = true
            }}
          >
            Stop
          </button>
        )
      }
    >
      {at !== null ? (
        <div className="expo">
          <div className="pbar" role="progressbar" aria-valuenow={Math.round(at * 100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${at * 100}%` }} />
          </div>
          <p>Mixing your song</p>
        </div>
      ) : (
        <div className="form">
          <div className="f">
            <span>Save</span>
            <Pick
              label="Save"
              v={what}
              on={setWhat}
              opts={[
                ['one', 'The whole song'],
                ['parts', 'Every track by itself, in a ZIP'],
                ['song', 'A song file, to open again here'],
              ]}
            />
          </div>
          {what !== 'song' && (
            <>
              <div className="f">
                <span>Kind</span>
                <Pick
                  label="Kind"
                  v={kind}
                  on={setKind}
                  opts={(Object.keys(KINDS) as SoundKind[]).map(k => [k, KINDS[k].name] as [SoundKind, string])}
                />
                <em>{KINDS[kind].about}</em>
              </div>
              {s.loop && !empty && (
                <div className="f">
                  <span>Part</span>
                  <Pick
                    label="Part"
                    v={part}
                    on={setPart}
                    opts={[
                      [0, 'Everything'],
                      [1, 'Only the loop'],
                    ]}
                  />
                </div>
              )}
              <p className="note">
                {empty
                  ? 'There’s nothing on the timeline, so this saves the open pattern four times over.'
                  : `${Math.floor(secs(s, b - a) / 60)}:${String(Math.round(secs(s, b - a) % 60)).padStart(2, '0')}, plus a moment for echoes to fade.`}
              </p>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
