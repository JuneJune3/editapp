import { uid } from '../core/anim'
import { mkLayer, pr } from '../core/factory'
import type { Layer } from '../core/types'
import { assetBlob, io, probe } from '../engine/media'
import { idb, safeName } from '../ui/platform'
import { comp, edit as editProject, fail, get, set, toast } from '../ui/store'
import { preview } from '../ui/playback'
import { render } from './engine'
import { takeSound, wav } from './extract'
import { flush, loadSong } from './keep'
import { beats } from './song'
import { deck } from './deck'
import { keepSound, newBeat, openSong, songOf, ss, put } from './store'

/** Ways into the audio studio, and the way back into a project. */
export const startStudio = () => {
  put({ song: null })
  set({ view: 'studio' })
}
/** Work on one layer's sound, or make something new for the open project. The project waits where it was. */
export async function studioFor(l?: Layer) {
  try {
    preview.pause()
    const p = get().project,
      c = comp(),
      from = { project: p.id, comp: c.id, layer: l?.id, at: l ? l.in : get().time },
      a = l?.asset ? p.assets[l.asset] : undefined
    if (!a || !a.hasAudio) {
      const s = newBeat()
      s.name = `Music for ${p.name}`
      s.from = from
      openSong(s, 'beat')
      return
    }
    if (a.song) {
      const s = await loadSong(a.song).catch(() => null)
      if (s) {
        openSong({ ...s, from }, 'song', s)
        return
      }
    }
    set({ busy: 'Taking the sound out' })
    const x = keepSound(
        await takeSound(await assetBlob(a), a.name, { on: at => set({ busy: `Taking the sound out, ${Math.round(at * 100)}%` }) }),
      ),
      s = songOf([x], l!.name),
      k = s.clips[0],
      v = l!.p.speed && !l!.p.speed.k ? Math.abs(l!.p.speed.v as number) / 100 || 1 : 1
    // the part of the clip that's on the timeline, at its speed
    k.speed = v
    k.tone = 'tape'
    if (Math.abs(v - 1) < 0.004) k.tone = 'auto'
    k.in = Math.max(0, Math.min(x.dur - 0.1, (l!.in - l!.start) * v))
    k.out = Math.max(k.in + 0.1, Math.min(x.dur, (l!.out - l!.start) * v))
    k.len = beats(s, (k.out - k.in) / v)
    s.from = from
    openSong(s, 'remix')
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
/** Put the finished sound in the project it was opened from. Only the sound layer changes; the picture stays. */
export async function toProject() {
  const s = ss().song!,
    f = s.from
  if (!f || get().project.id !== f.project) return
  try {
    deck.stop()
    put({ playing: false })
    set({ busy: 'Making the sound' })
    const b = await render(s, { tail: 0, on: at => set({ busy: `Making the sound, ${Math.round(at * 100)}%` }) }),
      file = new File([wav(b)], safeName(s.name) + '.wav', { type: 'audio/wav' }),
      id = uid('a'),
      a = await probe(id, file.name, { blob: file })
    a.song = s.id
    await idb('media', 'readwrite', k => k.put(file, id))
    io.blobs.set(id, file)
    await flush()
    let made = ''
    editProject('Sound from the studio', p => {
      const c = p.comps[f.comp] ?? p.comps[p.order[0]],
        old = c.layers.find(l => l.id === f.layer)
      p.assets[id] = a
      const dur = b.duration
      if (old?.type === 'audio') {
        old.asset = id
        old.start = old.in
        old.out = old.in + dur
        old.p.speed = pr(100)
        old.voice = undefined
        old.remapOn = false
        old.name = s.name
        made = old.id
      } else {
        const l = mkLayer('audio', c, { name: s.name, asset: id, in: f.at, out: f.at + dur, start: f.at })
        for (const k of ['anchor', 'pos', 'scale', 'rot', 'rotX', 'rotY', 'opacity']) delete l.p[k]
        if (old) {
          old.audio = false
          if (old.p.volume) l.p.volume = JSON.parse(JSON.stringify(old.p.volume))
        }
        c.layers.push(l)
        made = l.id
      }
      if (f.at + dur > c.dur && c.auto === false && !old) c.dur = f.at + dur
    })
    set({ view: 'edit', sel: [made] })
    deck.close()
    toast('The sound is in your project. Open it in the studio again any time.')
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
/** Leave the studio: back to the project it was opened from, or home. */
export async function leaveStudio() {
  deck.close()
  put({ playing: false })
  const s = ss().song
  await flush()
  set({ view: s?.from && get().project.id === s.from.project && get().project.comps[s.from.comp] ? 'edit' : 'home' })
}
