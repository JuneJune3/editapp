// Draws the pictures on the effect, preset, look and transition tiles, using the real effects on our own rendered scenes (scripts/plates).
// The ones for Plus are made where the Plus effects are, outside this repository.
import { readdirSync, readFileSync, writeFileSync } from 'fs'
import { open } from './browser'
const P = 'scripts/plates/', plates = Object.fromEntries(readdirSync(P).filter(f => !/-p\./.test(f)).map(f => [f.replace(/\.\w+$/, ''), [readFileSync(P + f).toString('base64'), f.endsWith('webp') ? 'image/webp' : 'image/jpeg']]))
const { page, close } = await open('tests/engine.html'); await page.waitForFunction('window.ready', undefined, { timeout: 60000 })
const out: Record<string, string> = await page.evaluate(async (plates: any) => {
  const w = window as any, S = 480, N = 240, A: any = {}, cv = new OffscreenCanvas(8, 8), R = new w.Renderer(cv, 1024), o: Record<string, string> = {}, fx = w.mkEffect, K = w.anim.mkKey
  for (const [k, [b, t]] of Object.entries(plates) as any) A[k] = await w.media.probe(k, k + '.' + t.slice(6), { blob: new Blob([Uint8Array.from(atob(b), (c: string) => c.charCodeAt(0))], { type: t }) })
  const C = w.mkComp({ id: 'c', w: S, h: S, dur: 3, bg: [.03, .03, .04] })
  /** A scene over the whole frame, or a cut-out thing in the middle of it (h: how much of the frame it's tall). */
  const L = (n: string, e: any[] = [], i = 0, u = 3, mb = false, h = 1) => { const a = A[n], l = w.mkLayer('image', C, { asset: n, in: i, start: i, out: u, motionBlur: mb }, [a.w, a.h]), k = S * h / Math.min(a.w, a.h) * 100; l.p.scale = { v: [k, k, 100] }; l.effects = e; return l }
  const soft = (n: string, e = -.8) => L(n, [fx('gblur', { r: 26 }), fx('exposure', { e })]), box = (x: number, W: number, c: number[]) => { const l = w.mkLayer('shape', C, { in: 0, start: 0, out: 3, shape: { kind: 'Rectangle' } }); Object.assign(l.p, { w: { v: W }, h: { v: S }, fill: { v: c } }); l.p.pos = { v: [x, S / 2, 0] }; return l }
  const shot = async (n: string, layers: any[], t: number) => { await R.render({ assets: A, order: ['c'], comps: { c: { ...C, layers } } }, 'c', t, { scale: N / S, samples: 12 }); const c = new OffscreenCanvas(N, N); c.getContext('2d')!.drawImage(cv, 0, 0, N, N); const a = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: .84 })).arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); o[n] = btoa(s) }
  const set: any = { flash: { decay: 0, amt: 55 }, strobe: { duty: 99, amt: 60 }, shake: { amp: 60, freq: 11 }, pulse: { amt: 40, bpm: 60 }, swing: { angle: 20 }, tile: { tw: 40, th: 40 }, hsl: { h: 140, s: 20 }, exposure: { e: 1.1 }, bc: { c: 70 }, grade: { temp: 55, con: 26, vib: 70 }, wheels: { lift: [.4, .45, .7], gain: [.75, .55, .4] }, tint: { a: [.1, 0, .3], b: [.6, 1, .9] }, vig: { amt: 95, size: 35 }, rgb: { amt: 16 }, grain: { amt: 75 }, sharp: { amt: 300, r: 4 }, lens: { amt: 1 }, gblur: { r: 20 }, bokeh: { r: 24 } }
  const on: Record<string, string> = { dglow: 'city', flash: 'concert', glow: 'nightcar', leak: 'drive', neon: 'nightcar', rays: 'ocean', strobe: 'concert', glitch: 'nightcar', grain: 'drive', half: 'balloons', ink: 'hoops', pixel: 'coffee', rgb: 'nightcar', vhs: 'skate', bokeh: 'city', dblur: 'drive', gblur: 'balloons', sblur: 'skate', sharp: 'peaks', zblur: 'nightcar', confetti: 'balloons', fireworks: 'city', hearts: 'coffee', snow: 'snow', bulge: 'headphones', kaleido: 'balloons', lens: 'room2', reflect: 'peaks', ripple: 'ocean', turb: 'peaks', twirl: 'headphones', wave: 'ocean', invert: 'balloons', levels: 'forest', bw: 'peaks', tri: 'nightcar', poster: 'hoops', pulse: 'coffee', shake: 'skate', swing: 'headphones', tile: 'balloons' }
  for (const e of w.EFFECTS) { const t = e.type; if (e.cat === 'Plus') continue; const f = fx(t, set[t] ?? {}), n = on[t] ?? 'drive'
    if (t === 'shadow' || t === 'stroke') { await shot(t, [L('shoe', [fx(t, t === 'stroke' ? { w: 12 } : { op: 80, dist: 34, soft: 40 })], 0, 3, false, .92), L('studio', t === 'stroke' ? [fx('exposure', { e: -1.1 })] : [])], .7); continue }
    if (t === 'transform') { const l = L('balloons', [fx('transform', { scale: 100, rot: -12 })], 0, 3, true, .66); await shot(t, [l, soft('balloons', -1.6)], .7); continue }
    if (t === 'swing') { await shot(t, [L(n, [f], 0, 3, true, .74), soft('headphones', -1.4)], .72); continue }
    if (t === 'echo') { const l = L('shoe', [f], 0, 3, false, .62); l.p.pos = { v: 0, k: [K(0, [30, 260, 0]), K(1, [430, 230, 0])] }; await shot(t, [l, L('studio')], .85); continue }
    if (t === 'tile') { await shot(t, [L(n, [f], 0, 3)], .7); continue }
    if (t === 'chroma') { await shot(t, [L('shoe', [], 0, 3, false, .92), box(S * .25, S / 2, [.05, .78, .22]), L('drive', [fx('gblur', { r: 14 })])], .7); continue }
    if (t === 'lkey') { await shot(t, [L('nightcar', [f]), L('ocean')], .7); continue }
    if (e.cat === 'Transition') { await shot(t, [L('nightcar', [fx(t, { p: t === 'burn' ? 45 : 50 })]), L('peaks')], .7); continue }
    await shot(t, [L(n, [f], 0, 3, true)], .72) }
  for (let i = 0; i < 8; i++) await shot('look-' + i, [L('drive', [fx('look', { look: i })])], .5)
  const PB: Record<string, string> = { impact: 'nightcar', handheld: 'peaks', quake: 'city', twitch: 'concert', heavy: 'nightcar', zoomin: 'hoops', zoomout: 'balloons', spinin: 'coffee', slidein: 'skate', dropin: 'headphones', bounce: 'hoops', softglow: 'ocean', ccdark: 'forest', cchdr: 'peaks', ccmanga: 'hoops', retro: 'skate', neoncity: 'nightcar', flashhit: 'concert', rgbhit: 'nightcar', glitchhit: 'city', inverthit: 'balloons', blurhit: 'coffee' }
  for (const p of w.PRESETS) { if (p.cat === 'Plus') continue; const l = L(PB[p.id] ?? 'drive', [], 0, 2, p.mb); l.effects = w.buildFx(p.fx, l); await shot('p-' + p.id, [l], p.id === 'zoomout' ? 1.8 : p.id === 'inverthit' ? .04 : ['Looks'].includes(p.cat) ? .6 : p.id === 'handheld' ? .8 : p.id === 'dropin' ? .34 : p.id === 'spinin' ? .16 : .1) }
  for (const t of w.TRANSITIONS) { if (t.plus) continue; const a = L('peaks', [], 0, 1, true), b = L('nightcar', [], 1, 2, true); a.effects = w.buildFx(t.out, a, 'out', t.dur); b.effects = w.buildFx(t.in, b, 'in', t.dur); if (t.id === 't-burn') { a.out = 1; b.in = .3; b.start = .3 } await shot(t.id, [a, b], t.id === 't-burn' ? .75 : t.id === 't-fade' ? 1 + t.dur * .55 : t.id === 't-flash' ? 1 + t.dur * .3 : 1 + t.dur * .14) }
  return o
}, plates)
for (const k in out) writeFileSync(`${process.env.OUT ?? 'public/fx'}/${k}.jpg`, Buffer.from(out[k], 'base64'))
console.log(Object.keys(out).length, 'pictures'); await close(); process.exit(0)
