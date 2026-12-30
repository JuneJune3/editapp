import type { Step } from '../../worker/prompts.js'
import { mkEffect, mkLayer, pr } from '../core/factory'
import { TRANSITIONS } from '../core/presets'
import { stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Comp, Effect, Layer } from '../core/types'
import { detectBeats, monoOf } from '../engine/audio'
import { RATE } from '../engine/media'
import { sourceTime } from '../core/anim'
import { comp, editComp, findBeats, get, seek, set, setSpeed, setTransition, split } from '../ui/store'
import { findDrop, HITS, hitsLayer } from './beatfx'

/** Carries out a list of edits. Everything it makes is ordinary layers and effects, and one undo takes it all back. */
const LOOK: Record<string, () => Effect[]> = {
  'black and white': () => [mkEffect('bw', { c: 28 })],
  warm: () => [mkEffect('grade', { temp: 28, tint: 4, vib: 18, con: 8 })],
  cold: () => [mkEffect('grade', { temp: -30, tint: -4, con: 12 })],
  cinematic: () => [mkEffect('look', { look: 0, amt: 85 }), mkEffect('vig', { amt: 32 })],
  retro: () => [mkEffect('look', { look: 1 }), mkEffect('grain', { amt: 26 }), mkEffect('vig', { amt: 30 })],
  vivid: () => [mkEffect('grade', { vib: 55, con: 18, sat: 10 })],
  dark: () => [mkEffect('look', { look: 0, amt: 70 }), mkEffect('exposure', { e: -0.45 }), mkEffect('grade', { con: 22, bl: -14 })],
  dreamy: () => [mkEffect('dglow', { thr: 25, exp: 0.7, r: 140 }), mkEffect('grade', { con: -8, temp: 10 })],
  neon: () => [mkEffect('look', { look: 6 }), mkEffect('dglow', { thr: 35, exp: 0.8 })],
}
const TR: Record<string, string> = {
  flash: 't-flash',
  zoom: 't-zoom',
  spin: 't-spin',
  whip: 't-left',
  blur: 't-blur',
  glitch: 't-glitch',
  fade: 't-fade',
}
const pics = (c: Comp) => c.layers.filter(l => l.type === 'video' || l.type === 'image' || l.type === 'comp')
export const songOf = (c = comp()): Layer | undefined => {
  const a = get().project.assets,
    has = (l: Layer) => !!l.asset && !!a[l.asset]?.hasAudio && l.audio
  return (
    c.layers.find(l => l.type === 'audio' && has(l) && l.out - l.in > 4) ??
    c.layers.find(l => l.type === 'audio' && has(l)) ??
    c.layers.find(has)
  )
}
const marks = () =>
  comp()
    .markers.filter(m => m.kind === 'beat')
    .map(m => m.t)
/** The song's drop, on the timeline. */
async function dropTime(): Promise<number | null> {
  const l = songOf(),
    a = l?.asset ? get().project.assets[l.asset] : undefined
  if (!l || !a) return null
  const k = Math.abs(l.p.speed && typeof l.p.speed.v === 'number' ? l.p.speed.v : 100) / 100 || 1,
    from = Math.max(0, sourceTime(l, l.in, a.dur)),
    x = await monoOf(a, from, Math.min(a.dur, from + Math.min(300, (l.out - l.in) * k))),
    d = findDrop(x, RATE, detectBeats(x).beats)
  return d == null ? null : l.in + d / k
}
/** Turns "beats", "drop" or "12.5" into moments on the timeline. */
export async function when(at: string): Promise<number[]> {
  const c = comp(),
    n = parseFloat(at)
  if (/^-?\d/.test(at) && Number.isFinite(n)) return [Math.max(0, Math.min(c.dur - 0.1, n))]
  if (at === 'start') return [0]
  if (at === 'end') return [Math.max(0, c.dur - 1)]
  if (at === 'beats' || at === 'hits' || at === 'all' || at === 'every beat') {
    if (at === 'hits') {
      const l = songOf(),
        a = l?.asset ? get().project.assets[l.asset] : undefined
      if (l && a) {
        const from = Math.max(0, sourceTime(l, l.in, a.dur)),
          r = detectBeats(await monoOf(a, from, Math.min(a.dur, from + l.out - l.in)))
        const q = r.beats.filter((_, i) => i % 4 === 0)
        return (q.length ? q : r.hits).map(t => t + l.in).filter(t => t < Math.min(l.out, c.dur))
      }
    }
    if (!marks().length) await findBeats()
    return marks()
  }
  if (at === 'drop') {
    const d = await dropTime()
    if (d == null) throw new Error('I couldn’t find a drop in that song.')
    return [d]
  }
  return [get().time]
}
export interface Done {
  did: number
  cant: string[]
  /** a screen to open next */ open?: 'captions' | 'silence'
}
export async function carryOut(steps: Step[], label = 'Edit by typing'): Promise<Done> {
  const before = get().project,
    n0 = get().past.length,
    sel0 = get().sel,
    t0 = get().time,
    out: Done = { did: 0, cant: [] }
  for (const s of steps) {
    const c = comp(),
      amt = Math.max(0.5, Math.min(3, s.amount || 2)),
      sel = c.layers.filter(l => sel0.includes(l.id)),
      some = (all: Layer[]) => (s.at === 'all' || !sel.length ? all : sel.filter(l => all.includes(l)))
    try {
      if (HITS[s.do]) {
        const t = await when(s.at || 'now')
        if (!t.length) throw new Error('No beats were found. Add a song first.')
        editComp(label, k => {
          k.layers.unshift(hitsLayer(k, [s.do], t, amt))
        })
      } else if (s.do === 'text') {
        const [t] = await when(s.at || 'now'),
          p = TEXT_PRESETS.find(x => x.id === 'title')!
        editComp(label, k => {
          const l = mkLayer('text', k, {
            name: s.words.slice(0, 24) || 'Text',
            in: t,
            start: t,
            out: Math.min(k.dur, t + (s.seconds || 3)),
          })
          l.text!.text = s.words || 'Your text'
          stylize(l, p)
          l.p.size = pr(Math.round(Math.min(k.w, k.h) / Math.max(5, Math.min(13, (s.words.length || 8) * 0.62))))
          k.layers.unshift(l)
        })
      } else if (s.do === 'look') {
        const f = LOOK[s.words.toLowerCase()] ?? LOOK.cinematic
        editComp(label, k => {
          const l = mkLayer('adjust', k, { name: `Look: ${s.words || 'cinematic'}` })
          l.effects = f()
          if (s.amount > 3 && s.amount < 100) l.p.opacity = pr(Math.round(s.amount))
          const at = k.layers.findIndex(x => x.type === 'video' || x.type === 'image' || x.type === 'comp')
          k.layers.splice(Math.max(0, at), 0, l)
        })
      } else if (s.do === 'speed') {
        const l = some(pics(c).filter(x => x.p.speed))
        if (!l.length) throw new Error('There’s no clip to change the speed of.')
        for (const x of l) setSpeed(x.id, Math.max(10, Math.min(1000, s.amount || 50)))
      } else if (s.do === 'reverse') {
        const l = some(pics(c).filter(x => x.type === 'video')).slice(0, sel.length || 1)
        if (!l.length) throw new Error('Select the clip you want backwards.')
        for (const x of l) setSpeed(x.id, -Math.abs(typeof x.p.speed.v === 'number' ? x.p.speed.v : 100))
      } else if (s.do === 'volume' || s.do === 'mute') {
        const song = songOf(c),
          ids = new Set((s.at === 'music' && song ? [song] : some(c.layers.filter(l => l.audio && l.p.volume))).map(l => l.id))
        if (!ids.size) throw new Error('There’s no sound to change.')
        editComp(label, k => {
          for (const l of k.layers) if (ids.has(l.id)) l.p.volume = pr(s.do === 'mute' ? 0 : Math.max(0, Math.min(400, s.amount)))
        })
      } else if (s.do === 'fade_in' || s.do === 'fade_out') {
        const sec = Math.max(0.2, Math.min(6, s.seconds || 1))
        editComp(label, k => {
          const l = mkLayer('solid', k, { name: s.do === 'fade_in' ? 'Fade in' : 'Fade out' }),
            a = s.do === 'fade_in'
          l.p.fill = pr([0, 0, 0])
          l.start = l.in = a ? 0 : k.dur - sec
          l.out = a ? sec : k.dur
          l.p.opacity = {
            v: a ? 100 : 0,
            k: [
              { id: l.id + 'a', t: 0, v: a ? 100 : 0, e: [0.33, 0, 0.67, 1] },
              { id: l.id + 'b', t: sec, v: a ? 0 : 100, e: [0, 0, 1, 1] },
            ],
          }
          k.layers.unshift(l)
          for (const x of k.layers)
            if (x.audio && x.p.fadeIn && (a ? x.in < 0.1 : x.out > k.dur - 0.1)) x.p[a ? 'fadeIn' : 'fadeOut'] = pr(sec)
        })
      } else if (s.do === 'cut') {
        const t = await when(s.at || 'now'),
          ids = (sel.length ? sel : pics(c).slice(-1)).map(l => l.id)
        if (!ids.length) throw new Error('There’s nothing to cut.')
        split(t, ids)
      } else if (s.do === 'transition') {
        const tr = TRANSITIONS.find(x => x.id === (TR[s.words.toLowerCase()] ?? 't-flash'))!,
          l = pics(c).sort((a, b) => a.in - b.in)
        let n = 0
        for (let i = 0; i + 1 < l.length; i++)
          if (Math.abs(l[i].out - l[i + 1].in) < 0.06) {
            setTransition(l[i].id, l[i + 1].id, tr)
            n++
          }
        if (!n) throw new Error('Transitions go between two clips that touch.')
      } else if (s.do === 'captions') {
        out.open = 'captions'
        continue
      } else if (s.do === 'pauses') {
        out.open = 'silence'
        continue
      } else {
        out.cant.push(s.words || 'I can’t do that one yet.')
        continue
      }
      out.did++
    } catch (e) {
      out.cant.push((e as Error).message)
    }
  }
  // many small changes, one undo
  if (get().past.length > n0 + 1) set({ past: [...get().past.slice(0, n0), { p: before, label }] })
  set({ sel: sel0.filter(id => comp().layers.some(l => l.id === id)) })
  seek(t0)
  return out
}
/** What's in the edit, in a few words, for the AI. */
export const summary = (c = comp()) => {
  const n = (t: string) => c.layers.filter(l => l.type === t).length
  return (
    [
      [n('video'), 'video clip'],
      [n('image'), 'photo'],
      [n('text'), 'text layer'],
      [n('audio'), 'sound'],
      [n('adjust'), 'effect layer'],
    ]
      .filter(x => x[0])
      .map(([k, w]) => `${k} ${w}${k === 1 ? '' : 's'}`)
      .join(', ') || 'nothing yet'
  )
}
