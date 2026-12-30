// The sound engine by itself: opening odd files, tuning, slowing, bass, effects and exports.
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out/snd', { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const ff = (out: string, ...a: string[]) => {
  const f = 'test-out/snd/' + out
  if (!existsSync(f)) execFileSync('ffmpeg', ['-v', 'error', '-y', ...a, f])
  return f
}
const S = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=44100'],
  V = ['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15:duration=3']
const files = [
  ff('a.mp3', ...S),
  ff('a.m4a', ...S),
  ff('a.ogg', ...S),
  ff('a.opus', ...S, '-c:a', 'libopus'),
  ff('a.flac', ...S),
  ff('a.wav', ...S),
  ff('a.wma', ...S),
  ff('a.aiff', ...S),
  ff('a.au', ...S),
  ff('a.caf', ...S),
  ff('a.ac3', ...S),
  ff('a.dts', ...S, '-c:a', 'dca', '-strict', '-2'),
  ff('a.wv', ...S),
  ff('a.mp2', ...S),
  ff('a.tta', ...S),
  ff('alac.m4a', ...S, '-c:a', 'alac'),
  ff('v.mp4', ...V, ...S, '-c:v', 'mpeg4'),
  ff('v.avi', ...V, ...S),
  ff('v.flv', ...V, ...S),
  ff('v.wmv', ...V, ...S),
  ff('v.mkv', ...V, ...S, '-c:v', 'mpeg4', '-c:a', 'ac3'),
  ff('v.mov', ...V, ...S, '-c:v', 'mjpeg', '-c:a', 'pcm_s16le'),
  ff('v.mpg', ...V, ...S, '-r', '25'),
  ff('v.ts', ...V, ...S, '-c:v', 'mpeg2video'),
  ff('v.3gp', '-f', 'lavfi', '-i', 'testsrc=size=176x144:rate=15:duration=3', ...S, '-c:v', 'mpeg4', '-c:a', 'aac'),
  ff('v.webm', ...V, ...S, '-c:v', 'libvpx', '-c:a', 'libvorbis'),
]
writeFileSync('test-out/snd/hidden.dat', Buffer.concat([Buffer.alloc(70000, 7), readFileSync(files[2]), Buffer.alloc(3000, 9)]))
writeFileSync('test-out/snd/junk.bin', Buffer.from(Array.from({ length: 90000 }, (_, i) => (i * 7919 + (i >> 3)) & 255)))
const { page, close } = await open('index.html', { width: 1300, height: 800 })
await page.evaluate(`(async () => { const M = {}; for (const n of ['extract','engine','song','store','drums','encode','slow','stretch','fx','synth','deck']) M[n] = await import('/src/studio/' + n + '.ts'); window.M = M
  window.pow = (b, f, a = 0, z = b.length) => { const d = b.getChannelData(0); let c = 0, s = 0; for (let i = a; i < z; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * (i - a) / (z - a)); c += d[i] * w * Math.cos(2 * Math.PI * f * i / 48000); s += d[i] * w * Math.sin(2 * Math.PI * f * i / 48000) } return Math.hypot(c, s) * 4 / (z - a) }
  window.rms = (b, a = 0, z = b.length) => { const d = b.getChannelData(0); let s = 0; for (let i = a; i < z; i++) s += d[i] * d[i]; return Math.sqrt(s / (z - a)) }
  window.peak = b => { let m = 0; for (let c = 0; c < 2; c++) for (const v of b.getChannelData(c)) m = Math.max(m, Math.abs(v)); return m } })()`)
const take = async (f: string) => {
  const b = readFileSync(f).toString('base64')
  return page.evaluate(
    `(async () => { const t0 = performance.now(); try { const u = Uint8Array.from(atob(${JSON.stringify(b)}), c => c.charCodeAt(0)), r = await M.extract.takeSound(new File([u], ${JSON.stringify(f.split('/').pop())}), ${JSON.stringify(f.split('/').pop())}); const k = (await M.extract.reopen(r.keep)).duration; return { dur: r.sound.duration, hz: pow(r.sound, 440), rms: rms(r.sound), keep: r.keep.size, type: r.keep.type, k, ms: performance.now() - t0 } } catch (e) { return { err: e.message } } })()`,
  ) as any
}
for (const f of [...files, 'test-out/snd/hidden.dat']) {
  const r = await take(f),
    clean = r.hz / (r.rms * Math.SQRT2)
  ok(
    `sound out of ${f.split('/').pop()}`,
    !r.err && Math.abs(r.dur - 3) < 0.2 && clean > 0.93 && Math.abs(r.k - r.dur) < 0.15,
    r.err ?? `${r.dur.toFixed(2)}s, ${(r.keep / 1000).toFixed(0)} KB ${r.type}, ${Math.round(r.ms)} ms`,
  )
}
ok('a file without sound says so', /No sound could be found/.test((await take('test-out/snd/junk.bin')).err))
ok('a silent video says so', /no sound in it/.test((await take(ff('mute.mp4', ...V, '-c:v', 'mpeg4'))).err))
// every drum and instrument makes a sound, at the right pitch
const t =
  (await page.evaluate(`(async () => { const { DRUMS } = M.drums, { INSTS } = M.synth, S = M.song, out = { quiet: [], off: [], loud: [] }
  for (const k of Object.keys(DRUMS)) { const b = M.drums.drumBuffer(k), d = b.getChannelData(0); let m = 0; for (const v of d) { if (!Number.isFinite(v)) m = NaN; m = Math.max(m, Math.abs(v)) } if (!(m > .8 && m <= 1)) out.quiet.push(k + m) }
  for (const k of Object.keys(INSTS)) { const s = S.mkSong('t'), c = S.mkChan('synth', k, k, 0), p = S.mkPat('p', 0); c.p = { vib: 0, glide: 0, uni: 0, det: 0 }; s.chans.push(c); p.notes[c.id] = [{ id: 'n', t: 0, d: 8, k: 57, v: .8 }]; s.pats.push(p); s.clips.push({ id: 'k', track: s.tracks[0].id, kind: 'pat', ref: p.id, at: 0, len: 4, off: 0, gain: 0, in: 0, out: 0, speed: 1, tone: 'auto', semi: 0, rev: false, ins: 'master' }); const b = await M.engine.render(s, { to: 3 }), r = rms(b, 2000, 40000), pk = peak(b); if (r < .004) out.quiet.push(k); if (pk > 1) out.loud.push(k + pk.toFixed(2))
    const f0 = 220 * 2 ** (INSTS[k].p.oct ?? 0); let best = 0, bf = 0; for (let ct = -60; ct <= 60; ct += 4) { const v = pow(b, f0 * 2 ** (ct / 1200), 12000, 43000); if (v > best) { best = v; bf = ct } } if (Math.abs(bf) > 8) out.off.push(k + ' ' + bf + 'ct') } return out })()`)) as any
ok('every drum and instrument sounds', !t.quiet.length, t.quiet)
ok('every instrument is in tune', !t.off.length, t.off)
ok('no single note is too loud', !t.loud.length, t.loud)
// slowing a clip on the timeline
const slow =
  (await page.evaluate(`(async () => { const n = 48000 * 4, L = Float32Array.from({ length: n }, (_, i) => .4 * Math.sin(2 * Math.PI * 440 * i / 48000)), snd = M.extract.bufferOf(L, L), S = M.song, out = {}
  for (const tone of ['auto', 'tape', 'keep']) { const s = S.mkSong('x'); s.bpm = 120; const x = M.store.keepSound({ name: 'a', sound: snd, keep: new Blob(), tracks: [] }), c = M.store.soundClip(s, x, 0, s.tracks[0].id); c.speed = .8; c.tone = tone; c.len /= .8; s.sounds[x.id] = x; s.clips.push(c); const b = await M.engine.render(s), want = 440 * 2 ** (M.slow.turn(.8, tone).semis / 12); out[tone] = { dur: b.duration, at: pow(b, want, 48000, 190000), want, rms: rms(b, 48000, 190000), end: rms(b, b.length - 24000, b.length - 4800) } } return out })()`)) as any
for (const k of ['auto', 'tape', 'keep'])
  ok(
    `slower (${k}) is a quarter longer and at ${Math.round(slow[k].want)} Hz`,
    Math.abs(slow[k].dur - 5) < 0.02 && slow[k].at > 0.33 && slow[k].end > 0.2,
    JSON.stringify(slow[k]),
  )
// bass booster and every effect: more low end, no clipping, no silence, no bad numbers
const fx =
  (await page.evaluate(`(async () => { const S = M.song, n = 48000 * 3, L = new Float32Array(n), R = new Float32Array(n); let s0 = 1; for (let i = 0; i < n; i++) { s0 = s0 * 16807 % 2147483647; const z = s0 / 1073741823.5 - 1, t = i / 48000; L[i] = .25 * Math.sin(2 * Math.PI * 62 * t) + .2 * Math.sin(2 * Math.PI * 500 * t) + z * .03; R[i] = .25 * Math.sin(2 * Math.PI * 62 * t) + .2 * Math.sin(2 * Math.PI * 700 * t) - z * .03 } const snd = M.extract.bufferOf(L, R), x = M.store.keepSound({ name: 'a', sound: snd, keep: new Blob(), tracks: [] }), out = {}
  const run = async fx => { const s = S.mkSong('x'); s.sounds[x.id] = x; s.clips.push(M.store.soundClip(s, x, 0, s.tracks[0].id)); s.ins[0].fx = fx; const b = await M.engine.render(s); return { peak: peak(b), rms: rms(b, 48000, 130000), low: pow(b, 62, 48000, 130000), mid: pow(b, 500, 48000, 130000), nan: b.getChannelData(0).some(v => !Number.isFinite(v)) } }
  out.none = await run([]); for (const k of Object.keys(M.fx.FXS)) out[k] = await run([M.fx.mkFx(k)]); out.bassmax = await run([M.fx.mkFx('bass', { amt: 100 })]); out.off = await run([{ ...M.fx.mkFx('filter'), on: false }]); out.neutral = await run([M.fx.mkFx('eq')]); out.compsoft = await run([M.fx.mkFx('comp', { th: 0, ratio: 1, up: 0 })]); return out })()`)) as any
const ratio = (r: any) => 20 * Math.log10(r.low / r.mid)
for (const [k, r] of Object.entries(fx) as any) if (r.nan || r.peak > 1.3 || r.rms < 0.02) ok('effect ' + k, false, JSON.stringify(r))
ok(
  'every effect works',
  true,
  Object.entries(fx)
    .map(([k, r]: any) => `${k} ${r.rms.toFixed(2)}/${r.peak.toFixed(2)}`)
    .join(', '),
)
ok(
  'bass booster lifts the lows',
  ratio(fx.bass) - ratio(fx.none) > 5 && ratio(fx.bassmax) - ratio(fx.none) > 9,
  `${(ratio(fx.bass) - ratio(fx.none)).toFixed(1)} dB, all the way ${(ratio(fx.bassmax) - ratio(fx.none)).toFixed(1)} dB`,
)
const mix =
  (await page.evaluate(`(async () => { const S = M.song, sr = 48000, n = sr * 4, L = new Float32Array(n); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr, b = t % .5; ph += (48 + 90 * Math.exp(-b * 40)) / sr; L[i] = .6 * Math.exp(-b * 9) * Math.sin(6.2832 * ph) + .12 * Math.sin(6.2832 * 1500 * t) } const x = M.store.keepSound({ name: 'a', sound: M.extract.bufferOf(L, L), keep: new Blob(), tracks: [] })
  const run = async l => { const s = S.mkSong('x'); s.sounds[x.id] = x; s.clips.push(M.store.soundClip(s, x, 0, s.tracks[0].id)); s.ins[0].fx = M.fx.tidy(l); const b = await M.engine.render(s), v = []; for (let i = sr; i < sr * 3; i += 1200) v.push(20 * Math.log10(pow(b, 1500, i, i + 1200) + 1e-9)); return { swing: Math.max(...v) - Math.min(...v), low: 20 * Math.log10(pow(b, 48, sr, sr * 3)) } }, F = M.fx.mkFx
  return { dry: await run([]), bass: await run([F('bass', { amt: 90 })]), both: await run([F('bass', { amt: 90 }), F('voice', { amt: 75 })]), order: M.fx.tidy([F('reverb'), F('bass'), F('voice')]).map(f => f.type).join() } })()`)) as any
ok(
  'a big bass doesn’t pull the voice up and down',
  mix.bass.swing - mix.dry.swing < 1.2,
  `${mix.dry.swing.toFixed(2)} dB, boosted ${mix.bass.swing.toFixed(2)} dB`,
)
ok(
  'a clear voice doesn’t take the bass away again',
  Math.abs(mix.both.low - mix.bass.low) < 1.5 && mix.order === 'voice,bass,reverb',
  JSON.stringify(mix),
)
ok('and never crackles', fx.bassmax.peak <= 1, fx.bassmax.peak)
ok(
  'an effect that’s off or neutral changes nothing',
  Math.abs(fx.off.rms - fx.none.rms) < 0.002 &&
    Math.abs(fx.neutral.rms - fx.none.rms) < 0.004 &&
    Math.abs(fx.compsoft.rms / fx.none.rms - 1) < 0.06,
  `${fx.none.rms} ${fx.off.rms} ${fx.neutral.rms} ${fx.compsoft.rms}`,
)
// a whole beat, to files of every kind
const enc = (await page.evaluate(
  `(async () => { const s = M.store.newBeat('Trap'), p = s.pats[0]; s.clips = [0, 1, 2, 3].map(i => ({ id: 'k' + i, track: s.tracks[0].id, kind: 'pat', ref: p.id, at: i * 4, len: 4, off: 0, gain: 0, in: 0, out: 0, speed: 1, tone: 'auto', semi: 0, rev: false, ins: 'master' })); const t0 = performance.now(), b = await M.engine.render(s, { tail: 1 }), ms = performance.now() - t0, out = { ms, dur: b.duration, rms: rms(b, 0, 48000 * 6), peak: peak(b) }; for (const k of Object.keys(M.encode.KINDS)) { try { const f = await M.encode.encode(b, k), r = await M.extract.reopen(f); out[k] = [f.size, r.duration] } catch (e) { out[k] = e.message } } return out })()`,
)) as any
ok('a beat renders', enc.rms > 0.04 && enc.peak <= 1, JSON.stringify(enc))
for (const k of ['mp3', 'm4a', 'wav', 'wav24', 'ogg'])
  ok('exports ' + k, Array.isArray(enc[k]) && Math.abs(enc[k][1] - enc.dur) < 0.15, JSON.stringify(enc[k]))
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
