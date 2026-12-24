import { describe, expect, it } from 'vitest'
import { bezier, evalProp, mkKey, rateAt, setKey, sourceTime } from '../src/core/anim'
import { layerFromAsset, mkComp, mkLayer, mkProject, pr } from '../src/core/factory'
import { EFFECTS } from '../src/core/effects'
import { beatVelocity, buildFx, presetFrom, PRESETS, TRANSITIONS, VELOCITY, velocityKeys } from '../src/core/presets'
import { invert, mul, rotX, rotZ, translate } from '../src/core/mat'
import { sampleProject } from '../src/ui/sample'

const c = mkComp({ dur: 10 }), clip = (o = {}) => mkLayer('video', c, { in: 2, start: 2, out: 6, ...o })
describe('animation', () => {
  it('bezier hits its ends and stays accurate', () => { for (const e of [[0.33, 0, 0.67, 1], [0.05, 0.9, 0.1, 1], [0.34, 1.56, 0.64, 1], [1, 0, 0, 1]] as any) { expect(bezier(e, 0)).toBe(0); expect(bezier(e, 1)).toBe(1) } expect(bezier([0.33, 0, 0.67, 1], 0.5)).toBeCloseTo(0.5, 4) })
  it('holds before the first and after the last key', () => { const p = { v: 0, k: [mkKey(1, 10), mkKey(2, 20)] }; expect(evalProp(p, 0)).toBe(10); expect(evalProp(p, 1.5)).toBeCloseTo(15); expect(evalProp(p, 9)).toBe(20) })
  it('replaces a key at the same time instead of stacking', () => { let p = setKey(pr(1), 1, 5); p = setKey(p, 1.0002, 7); expect(p.k).toHaveLength(1); expect(p.k![0].v).toBe(7) })
})
describe('time mapping', () => {
  it('constant and reversed speed', () => { const l = clip(); expect(sourceTime(l, 3, 20)).toBeCloseTo(1); l.p.speed = pr(200); expect(sourceTime(l, 3, 20)).toBeCloseTo(2); l.p.speed = pr(-100); expect(sourceTime(l, 3, 20)).toBeCloseTo(19) })
  it('keyframed speed integrates and never jumps', () => { const l = clip(); l.p.speed = velocityKeys(l, VELOCITY[1].pts); let prev = sourceTime(l, 2, 20); for (let t = 2.01; t < 6; t += 0.01) { const s = sourceTime(l, t, 20); expect(s).toBeGreaterThan(prev); expect(s - prev).toBeLessThan(0.04); prev = s } expect(rateAt(l, 4, 20)).toBeCloseTo(0.35, 1) })
  it('a trimmed layer keeps its first frame when a curve is added', () => { const l = clip({ start: 0 }); const a = sourceTime(l, 2, 20); l.p.speed = velocityKeys(l, [[0, 100], [1, 300]]); expect(sourceTime(l, 2, 20)).toBeCloseTo(a, 2) })
  it('beat sync is fast on beats and slow between', () => { const k = mkComp({ dur: 10, markers: [2.5, 3, 3.5, 4, 5].map(t => ({ t, kind: 'beat' as const })) }), l = clip(); l.p.speed = beatVelocity(l, k)!; expect(rateAt(l, 3, 99)).toBeGreaterThan(3); expect(rateAt(l, 3.4, 99)).toBeLessThan(0.6); const ts = l.p.speed.k!.map(x => x.t); expect([...ts].sort((a, b) => a - b)).toEqual(ts) })
})
describe('presets', () => {
  it('only use effects and parameters that exist', () => { const ok = new Map(EFFECTS.map(e => [e.type, new Set(e.params.map(p => p.id))])); for (const f of [...PRESETS.flatMap(p => p.fx), ...TRANSITIONS.flatMap(t => [...t.in, ...t.out])]) { expect(ok.has(f.type), f.type).toBe(true); for (const n of [...Object.keys(f.p ?? {}), ...Object.keys(f.k ?? {})]) expect(ok.get(f.type)!.has(n), `${f.type}.${n}`).toBe(true) } })
  it('transition keys land exactly on the cut', () => { const l = clip(), e = buildFx(TRANSITIONS[0].out, l, 'out', 0.3); const k = e[0].p.scale.k!; expect(k[1].t + l.start).toBeCloseTo(l.out); expect(k[0].t + l.start).toBeCloseTo(l.out - 0.3); expect(k[0].v).toBe(100) })
  it('saved presets survive a round trip onto another layer', () => { const l = clip(); l.effects = buildFx(PRESETS.find(p => p.id === 'spinin')!.fx, l); const p = JSON.parse(JSON.stringify(presetFrom(l, 'x'))), m = clip({ in: 8, start: 8, out: 9 }); const e = buildFx(p.fx, m); expect(e[0].p.rot.k!.map(k => k.t)).toEqual([0, 0.55]); expect(e[0].p.rot.k![0].e).toEqual([0.05, 0.9, 0.1, 1]) })
})
it('matrix inverse', () => { const m = mul(translate(3, -4, 5), mul(rotZ(33), rotX(71))), i = mul(m, invert(m)!); for (let k = 0; k < 16; k++) expect(i[k]).toBeCloseTo(k % 5 ? 0 : 1, 4) })
it('projects are plain JSON', () => { for (const p of [mkProject(), sampleProject()]) expect(JSON.parse(JSON.stringify(p))).toEqual(p) })

import { buildClips } from '../src/ai/clips'
import { sanitizeForTest } from '../src/ai/pick'
describe('AI clip builder', () => {
  const base = () => { const p = mkProject('src'); const a = { id: 'a1', name: 'long.mp4', kind: 'video' as const, path: 'x', w: 1920, h: 1080, dur: 120, fps: 30, hasAudio: true, bytes: 1 }; p.assets['a1'] = a; return p }
  it('makes one vertical comp per clip, windowed to the moment', () => {
    const p = base(), before = p.order.length
    const ids = buildClips(p, 'a1', [{ start: 10, end: 28, title: 'Hook' }, { start: 60, end: 95, title: 'Reveal' }], { vertical: true, captions: false, fps: 30 })
    expect(ids).toHaveLength(2); expect(p.order.length).toBe(before + 2)
    const c = p.comps[ids[0]]
    expect([c.w, c.h]).toEqual([1080, 1920])
    expect(c.dur).toBeCloseTo(18)
    const v = c.layers.find(l => l.asset === 'a1')!
    expect(v.start).toBeCloseTo(-10); expect(v.in).toBe(0); expect(v.out).toBeCloseTo(18)
    // cover scale fills a vertical frame from a landscape source
    expect((v.p.scale.v as number[])[0]).toBeGreaterThan(100)
  })
  it('adds caption text layers inside the clip and nowhere past its end', () => {
    const p = base()
    const [id] = buildClips(p, 'a1', [{ start: 0, end: 20, title: 'C', captions: [{ t: 0, text: 'hello' }, { t: 5, text: 'world' }, { t: 999, text: 'past end' }] }], { vertical: true, captions: true, fps: 30 })
    const texts = p.comps[id].layers.filter(l => l.type === 'text')
    expect(texts.length).toBe(2)
    for (const t of texts) { expect(t.in).toBeGreaterThanOrEqual(0); expect(t.out).toBeLessThanOrEqual(20) }
    expect(texts.some(t => t.text!.text === 'hello')).toBe(true)
  })
  it('clamps and drops junk ranges from a model response', () => {
    const clean = sanitizeForTest([{ start: 5, end: 3, title: 'backwards' }, { start: -4, end: 9999, title: 'spill' }, { start: 2, end: 10, title: 'ok' }], 100, { count: 5, minSec: 10, maxSec: 45, want: '' })
    expect(clean.every(h => h.start >= 0 && h.end <= 100 && h.end > h.start)).toBe(true)
    expect(clean.some(h => h.title === 'ok')).toBe(true)
  })
})

import { TEXT_PRESETS, previewStyle } from '../src/core/textPresets'
import { TEXT_ANIMS } from '../src/core/textAnims'
import { FX } from '../src/core/effects'
describe('text presets', () => {
  it('each look uses a real animation, font string and known effect', () => {
    const anims = new Set(TEXT_ANIMS)
    const ids = new Set<string>()
    for (const p of TEXT_PRESETS) {
      expect(ids.has(p.id), p.id).toBe(false); ids.add(p.id)
      expect(anims.has(p.animIn), `${p.id} animIn ${p.animIn}`).toBe(true)
      if (p.animOut) expect(anims.has(p.animOut)).toBe(true)
      expect(typeof p.font === 'string' && p.font.length).toBeTruthy()
      if (p.fx) expect(FX[p.fx], p.fx).toBeTruthy()
      expect(['char', 'word', 'line']).toContain(p.animBy)
    }
  })
  it('previewStyle gives a colour and respects caps/stroke/glow', () => {
    const neon = TEXT_PRESETS.find(p => p.id === 'neon')!, s = previewStyle(neon)
    expect(s.color).toMatch(/^rgb\(/); expect(s.textShadow).toBeTruthy()
    const cap = TEXT_PRESETS.find(p => p.caps)!
    expect(previewStyle(cap).textTransform).toBe('uppercase')
  })
})

import { apart, dayLabel, firstGuess, local, slots, whenLabel } from '../src/ai/schedtime'
describe('posting schedule', () => {
  it('puts the same gap between posts, in hours or days', () => {
    expect(apart(3, '2026-12-30T22:00', 3, 'h')).toEqual(['2026-12-30T22:00', '2026-12-31T01:00', '2026-12-31T04:00'])
    expect(apart(3, '2026-12-30T18:30', 2, 'd')).toEqual(['2026-12-30T18:30', '2027-01-01T18:30', '2027-01-03T18:30'])
    expect(apart(2, '2026-12-30T18:30', 0, 'd')).toEqual(['2026-12-30T18:30', '2026-12-31T18:30'])   // a gap of nothing would post them all at once
  })
  it('fills days and times in order', () => {
    // Thursday the 24th at 1 pm: noon has passed
    expect(slots(5, [4, 5], ['18:00', '12:00'], [], new Date('2026-12-24T13:00'))).toEqual(['2026-12-24T18:00', '2026-12-25T12:00', '2026-12-25T18:00', '2026-12-31T12:00', '2026-12-31T18:00'])
  })
  it('skips moments that already have a post', () => {
    expect(slots(2, [0, 1, 2, 3, 4, 5, 6], ['09:00'], ['2026-12-25T09:00'], new Date('2026-12-24T10:00'))).toEqual(['2026-12-26T09:00', '2026-12-27T09:00'])
    expect(slots(3, [], ['09:00'])).toEqual([]); expect(slots(3, [1], [''])).toEqual([])
  })
  it('says days the way people do', () => {
    const now = new Date('2026-12-24T13:00'); expect(dayLabel('2026-12-24T18:00', now)).toBe('Today'); expect(dayLabel('2026-12-25T09:00', now)).toBe('Tomorrow'); expect(dayLabel('2026-12-28T09:00', now)).toMatch(/28/)
    expect(firstGuess(now)).toBe('2026-12-25T18:00')
  })
  it('local() has no timezone suffix and whenLabel renders', () => {
    expect(local(new Date('2026-12-25T09:30'))).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
    expect(typeof whenLabel('2026-12-25T09:30')).toBe('string')
  })
})

describe('trending text looks', () => {
  it('negative, slide mirror and 3D floor carry their special settings', () => {
    const by = (id: string) => TEXT_PRESETS.find(p => p.id === id)!
    expect(by('negative').blend).toBe('difference')
    expect(by('mirror').mirror).toBe(true)
    expect(by('floor').tilt).toBeGreaterThan(30)
    expect(TEXT_PRESETS.filter(p => p.cat === 'Trending').length).toBeGreaterThanOrEqual(7)
  })
  it('the preview shows blend, reflection and tilt', () => {
    const by = (id: string) => previewStyle(TEXT_PRESETS.find(p => p.id === id)!)
    expect(by('negative').mixBlendMode).toBe('difference')
    expect(by('mirror').WebkitBoxReflect).toContain('below')
    expect(by('floor').transform).toContain('rotateX')
  })
})

import { chunkCaptions, buildCaptions } from '../src/ai/captions'
import { buildBeatEdit } from '../src/ai/beatcut'
describe('auto captions', () => {
  const segs = [{ start: 1, end: 3, text: 'Welcome back to the channel.', words: [{ start: 1, end: 1.4, word: 'Welcome' }, { start: 1.4, end: 1.7, word: 'back' }, { start: 1.7, end: 1.9, word: 'to' }, { start: 1.9, end: 2.2, word: 'the' }, { start: 2.2, end: 3, word: 'channel.' }] }, { start: 5, end: 7, text: 'Let us go' }]
  it('breaks speech into a few words at a time, in order, never overlapping', () => {
    const caps = chunkCaptions(segs, 3)
    expect(caps.map(c => c.text)).toEqual(['Welcome back to', 'the channel.', 'Let us go'])
    for (let i = 1; i < caps.length; i++) expect(caps[i].t0).toBeGreaterThanOrEqual(caps[i - 1].t1 - 1e-9)
  })
  it('spreads words evenly when the AI gave no word times', () => {
    const caps = chunkCaptions([{ start: 0, end: 4, text: 'one two three four' }], 2)
    expect(caps.map(c => c.text)).toEqual(['one two', 'three four']); expect(caps[1].t0).toBeCloseTo(2)
  })
  it('places captions in comp time through the clip start, and only inside the clip', () => {
    const k = mkComp({ dur: 20 }), clip = mkLayer('video', k, { in: 2, start: 0, out: 6 })
    const look = TEXT_PRESETS.find(p => p.id === 'caption')!
    const ls = buildCaptions(k, clip, chunkCaptions(segs, 3), look, { pos: 'bottom', size: 90 })
    expect(ls.every(l => l.in >= 2 && l.out <= 6)).toBe(true)
    expect(ls[0].text!.text).toBe('the channel.'); expect(ls[0].in).toBeCloseTo(2); expect(ls[0].text!.font).toBe(look.font)   // 'Welcome back to' is spoken before the clip starts, so it's left out
    expect(ls.find(l => l.text!.text === 'Let us go')!.in).toBeCloseTo(5)
  })
})
describe('cut to the beat', () => {
  const song = { id: 's', name: 'song.mp3', kind: 'audio' as const, w: 0, h: 0, dur: 10, fps: 0, hasAudio: true, bytes: 1 }
  const a = { id: 'a', name: 'a.mp4', kind: 'video' as const, w: 1920, h: 1080, dur: 4, fps: 30, hasAudio: true, bytes: 1 }
  const b = { id: 'b', name: 'b.png', kind: 'image' as const, w: 800, h: 800, dur: 0, fps: 0, hasAudio: false, bytes: 1 }
  const beats = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5]
  it('cuts land on every n-th beat, fill the song end to end, and alternate clips', () => {
    const c = buildBeatEdit(song, [a, b], beats, { every: 2, w: 1080, h: 1920, fps: 30 })
    const cuts = c.layers.filter(l => l.type !== 'audio').sort((x, y) => x.in - y.in)
    expect(cuts[0].in).toBe(0); expect(cuts[cuts.length - 1].out).toBeCloseTo(10)
    for (let i = 1; i < cuts.length; i++) { expect(cuts[i].in).toBeCloseTo(cuts[i - 1].out); if (i < cuts.length - 1) expect(beats.some(t => Math.abs(t - cuts[i].in) < 1e-9)).toBe(true) }
    expect(cuts[0].asset).toBe('a'); expect(cuts[1].asset).toBe('b')
    expect(c.layers.some(l => l.type === 'audio' && l.asset === 's')).toBe(true)
  })
  it('never shows past the end of a clip', () => {
    const c = buildBeatEdit(song, [a], beats, { every: 1, w: 1080, h: 1920, fps: 30 })
    for (const l of c.layers.filter(l => l.type === 'video')) { expect(l.in - l.start).toBeGreaterThanOrEqual(-1e-9); expect(l.out - l.start).toBeLessThanOrEqual(a.dur + 1e-9) }
  })
})

import { refit, toTemplateDoc } from '../src/templates/doc'
describe('templates', () => {
  const mk = () => {
    const p = mkProject('T', { name: 'Main', w: 1080, h: 1920 }), c = p.comps[p.order[0]]
    const v = { id: 'a1', name: 'me.mp4', kind: 'video' as const, path: '/x/me.mp4', w: 1920, h: 1080, dur: 10, fps: 30, hasAudio: true, bytes: 5000 }
    const s = { id: 'a2', name: 'song.mp3', kind: 'audio' as const, path: '/x/song.mp3', w: 0, h: 0, dur: 30, fps: 0, hasAudio: true, bytes: 900 }
    p.assets = { a1: v, a2: s, unused: { ...v, id: 'unused' } }
    const l = layerFromAsset(v, c, 2), m = layerFromAsset(s, c, 0)
    c.layers.push(l, m)
    const t = mkLayer('text', c, { name: 'Title' }); c.layers.push(t)
    return { p, c, l }
  }
  it('turns media into numbered empty slots in timeline order, drops unused files', () => {
    const { p, c } = mk(), { doc, slots } = toTemplateDoc(p, c.id)
    expect(slots).toBe(2)
    expect(Object.keys(doc.assets)).toEqual(['a2', 'a1'])
    expect(doc.assets.a1.name).toBe('Clip 2'); expect(doc.assets.a2.name).toBe('Song 1')
    expect(Object.values(doc.assets).every(a => !a.path && a.bytes === 0)).toBe(true)
    expect(JSON.stringify(doc)).not.toContain('/x/')
    expect(doc.comps[c.id].layers.some(l => l.type === 'text')).toBe(true)
  })
  it('refits new media to cover the slot box', () => {
    const { l, p } = mk(), from = p.assets.a1
    const before = (l.p.scale.v as number[])[0]
    const to = { ...from, id: 'b', w: 1080, h: 1920, dur: 4 }
    refit(l, from, to)
    expect(l.asset).toBe('b')
    expect((l.p.scale.v as number[])[0]).toBeCloseTo(before * Math.max(1920 / 1080, 1080 / 1920))
    expect((l.p.anchor.v as number[])[0]).toBeCloseTo(540)
    expect(l.out).toBeCloseTo(l.start + 4)
  })
})

import { applyOps, Clock, diff, pieces, print, squash, type Op } from '../src/cloud/ops'
import { produce } from 'immer'
const pro = (p: any, f: (d: any) => void): any => produce(p, f)
describe('changes between people', () => {
  const base = () => { const p = mkProject('T'), c = p.comps[p.order[0]]; for (const n of ['a', 'b', 'c', 'd']) c.layers.push({ ...mkLayer('solid', c, { name: n }), id: n }); return p }
  const comp1 = (p: ReturnType<typeof base>) => p.comps[p.order[0]]
  const go = (p: any, ops: Op[]): any => produce(p, (d: any) => { applyOps(d, ops) })
  it('describes and replays any edit exactly', () => {
    const a = base()
    const edits: ((d: any) => void)[] = [
      d => { comp1(d).layers[1].name = 'x'; comp1(d).layers[1].p.pos = { v: [1, 2, 3] } },
      d => { comp1(d).layers.splice(0, 1) },
      d => { comp1(d).layers.splice(2, 0, { ...mkLayer('text', comp1(d)), id: 'new' }) },
      d => { const l = comp1(d).layers; l.push(l.shift()!) },
      d => { const l = comp1(d).layers; [l[0], l[2]] = [l[2], l[0]]; l[1].effects.push({ id: 'e1', type: 'shake', on: true, p: {} }); l.splice(3, 1) },
      d => { comp1(d).layers[0].p.opacity = { v: 100, k: [mkKey(0, 0), mkKey(1, 100)] } },
      d => { d.assets.q = { id: 'q', name: 'q', kind: 'video' }; delete d.comps[d.order[0]].auto; comp1(d).markers = [{ t: 1, kind: 'user' }] },
      d => { comp1(d).layers[2].parent = 'a' }, d => { delete comp1(d).layers[2].parent },
    ]
    let cur: any = a
    for (const e of edits) { const next = pro(cur, e as any), ops = diff(cur, next); expect(print(go(cur, JSON.parse(JSON.stringify(ops))))).toBe(print(next)); cur = next }
    // and backwards, which is how undo is sent
    expect(print(go(cur, diff(cur, a)))).toBe(print(a))
  })
  it('lands on the right layer when both people edit at once', () => {
    const a = base()
    const mine = pro(a, d => { comp1(d).layers.unshift({ ...mkLayer('text', comp1(d)), id: 'top' }) })
    const theirs = pro(a, d => { comp1(d).layers[1].name = 'renamed' })
    const both1 = go(mine, diff(a, theirs)), both2 = go(theirs, diff(a, mine))
    expect(comp1(both1).layers.find((l: any) => l.id === 'b')!.name).toBe('renamed')
    expect(comp1(both1).layers.map((l: any) => l.id)).toEqual(['top', 'a', 'b', 'c', 'd'])
    expect(print(both1)).toBe(print(both2))
  })
  it('skips a change to something that was deleted', () => {
    const a = base(), del = pro(a, d => { comp1(d).layers.splice(1, 1) }), ren = pro(a, d => { comp1(d).layers[1].name = 'gone' })
    expect(comp1(go(del, diff(a, ren))).layers.map((l: any) => l.id)).toEqual(['a', 'c', 'd'])
  })
  it('settles on one answer when two people change the same value', () => {
    const a = base(), A = new Clock('june'), B = new Clock('max')
    const pa = pro(a, d => { comp1(d).layers[0].name = 'June' }), pb = pro(a, d => { comp1(d).layers[0].name = 'Max' })
    const oa = diff(a, pa), ob = diff(a, pb), na = A.mine(oa), nb = B.mine(ob)
    const atA = go(pa, A.theirs(ob, nb, 'max')), atB = go(pb, B.theirs(oa, na, 'june'))
    expect(print(atA)).toBe(print(atB))
    // a later change always wins, whoever makes it
    const later = pro(atA, (d: any) => { comp1(d).layers[0].name = 'June again' }), ol = diff(atA, later), nl = A.mine(ol)
    expect(comp1(go(atB, B.theirs(ol, nl, 'june'))).layers[0].name).toBe('June again')
  })
  it('sends only the last of many slider steps, and splits big batches', () => {
    const p = ['comps', 'c', 'layers', '#a', 'p', 'opacity', 'v'], ops: Op[] = Array.from({ length: 50 }, (_, i) => ({ o: 'set', p, v: i }))
    expect(squash(ops)).toEqual([{ o: 'set', p, v: 49 }])
    const big: Op[] = Array.from({ length: 40 }, (_, i) => ({ o: 'set', p: ['x' + i], v: 'y'.repeat(5000) }))
    const ps = pieces(big); expect(ps.length).toBeGreaterThan(1); expect(ps.flat()).toEqual(big); expect(ps.every(x => JSON.stringify(x).length < 100_000)).toBe(true)
  })
})

import { cutPauses, pauses } from '../src/ai/silence'
describe('removing pauses', () => {
  const R = 48000, talk = (spans: [number, number][], dur: number, room = .0015, voice = .2) => { const x = new Float32Array(R * dur); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 * 2 - 1; for (let i = 0; i < x.length; i++) { const t = i / R, on = spans.some(([a, b]) => t >= a && t < b); x[i] = rnd() * room + (on ? Math.sin(t * 900) * voice * (.6 + .4 * Math.sin(t * 25)) : 0) } return x }
  it('finds the gaps between sentences, in a quiet room and a noisy one', () => { for (const room of [.0005, .02]) { const p = pauses(talk([[.5, 2], [3, 5], [5.2, 6]], 8, room), R); expect(p).toHaveLength(3); expect(p[1][0]).toBeCloseTo(2.09, 1); expect(p[1][1]).toBeCloseTo(2.91, 1); expect(p[2][1]).toBeCloseTo(8, 1) } })
  it('leaves music and silence alone', () => { expect(pauses(talk([[0, 8]], 8), R)).toEqual([]); expect(pauses(new Float32Array(R * 5), R)).toEqual([]) })
  it('closes the gaps and carries captions along', () => {
    const k = mkComp({ dur: 20 }), a = mkLayer('video', k, { in: 0, start: 0, out: 10, main: true, name: 'v' }), cap = mkLayer('text', k, { in: 6, start: 6, out: 7 }), over = mkLayer('image', k, { in: 1, start: 1, out: 9 }), song = mkLayer('audio', k, { in: 0, start: 0, out: 20 }), b = mkLayer('video', k, { in: 10, start: 10, out: 14, main: true }); k.layers = [cap, over, a, b, song]
    let n = 0; expect(cutPauses(k, a.id, [[2, 3], [5, 5.5]], l => ({ ...JSON.parse(JSON.stringify(l)), id: 'n' + n++ }))).toBe(2)
    const v = k.layers.filter(l => l.name === 'v').sort((x, y) => x.in - y.in); expect(v.map(l => [l.in, l.out])).toEqual([[0, 2], [2, 4], [4, 8.5]]); expect(v.map(l => l.in - l.start)).toEqual([0, 3, 5.5])
    expect([cap.in, cap.out]).toEqual([4.5, 5.5]); expect([over.in, over.out]).toEqual([1, 7.5]); expect([b.in, b.out]).toEqual([8.5, 12.5]); expect(song.out).toBe(20)
  })
})

import { readdirSync } from 'fs'
it('no two files differ only in capitals (Windows and Mac can’t tell them apart)', () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(f => f.isDirectory() ? walk(`${d}/${f.name}`) : [`${d}/${f.name}`]), seen = new Map<string, string>(), bad: string[] = []
  for (const f of walk('src').filter(f => /\.tsx?$/.test(f))) { const k = f.replace(/\.tsx?$/, '').toLowerCase(), o = seen.get(k); if (o) bad.push(`${o} and ${f}`); seen.set(k, f) }
  expect(bad).toEqual([])
})
