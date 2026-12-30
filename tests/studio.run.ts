// The audio studio by hand: a beat, the song, notes, the mixer, a remix, saving and opening, taking sound out, going into a project and back, and changing buttons and keys.
import { mkdirSync, readFileSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const phone = process.argv.includes('phone'),
  { page, close } = await open('index.html', phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, phone),
  w = (t: number) => page.waitForTimeout(t)
page.setDefaultTimeout(20000)
const st = (f: string) =>
  page.evaluate(
    `(async () => { const { ss, song } = await import('/src/studio/store.ts'), { deck } = await import('/src/studio/deck.ts'); return (${f}) })()`,
  ) as Promise<any>
const nav = (t: string) => page.click(phone ? `.au-tabs button:has-text("${t}")` : `.au-dockt button:has-text("${t}")`),
  files = async (click: () => Promise<unknown>, f: string[]) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), click()])
    await c.setFiles(f)
  }
await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
await page.waitForSelector(phone ? '.m-home' : '.home')
await page.click('button:has-text("Audio studio")')
await page.click('.au-cards .b')
await page.waitForSelector('.au-rows')
ok('a beat opens with drums in it', await st('song().chans.length >= 6 && song().pats[0].steps[song().chans[0].id].some(Boolean)'))
const row = await st(`song().chans.findIndex(c => c.inst === 'clap')`),
  cell = page.locator(`.au-row >> nth=${row} >> .au-steps button`)
await cell.nth(4).click()
ok('a step goes on', await st(`song().pats[0].steps[song().chans[${row}].id]?.[4] > 0`))
await cell.nth(4).click()
ok('and off', await st(`!song().pats[0].steps[song().chans[${row}].id]?.[4]`))
{
  const a = (await cell.nth(0).boundingBox())!,
    b = (await cell.nth(3).boundingBox())!
  await page.mouse.move(a.x + 8, a.y + 10)
  await page.mouse.down()
  await page.mouse.move(b.x + 8, b.y + 10, { steps: 12 })
  await page.mouse.up()
  ok('dragging paints steps', await st(`song().pats[0].steps[song().chans[${row}].id].slice(0, 4).every(Boolean)`))
  await page.click('button[title^="Undo"]')
  ok('one undo takes them all back', await st(`!song().pats[0].steps[song().chans[${row}].id]?.slice(0, 4).some(Boolean)`))
}
await page.click('.au-play')
await w(1300)
const [p0, lv] = await st('[deck.time(), deck.level("master")[1]]')
await w(700)
ok('it plays, and there is sound', (await st('deck.time()')) > p0 && lv > 0.005, `${p0.toFixed(2)} ${lv.toFixed(3)}`)
await page.selectOption('.au-bar select[aria-label="Ready-made beat"]', 'House')
ok('a rhythm loads while it plays', (await st('song().bpm')) === 124 && (await st('deck.playing')))
await page.click('.au-play')
ok('it stops', !(await st('ss().playing')))
// the song
if (phone) await nav('Song')
await page.click('.au-song .au-bar button.chip:has-text("Pattern 1")')
await page.click('.au-song .au-bar button.chip:has-text("Pattern 1")')
ok('patterns go one after another', await st('song().clips.length === 2 && song().clips[1].at === 4'))
await files(() => page.click('.au-song button:has-text("Sound or video")'), ['tests/media/clip.mp4'])
await page.waitForSelector('.au-clip.sound')
ok('a video lands as a sound', await st('song().clips[2].kind === "sound" && Math.abs(Object.values(song().sounds)[0].dur - 3) < .2'))
{
  const c = page.locator('.au-clip.sound'),
    b = (await c.boundingBox())!
  if (phone) await c.click()
  await page.mouse.move(b.x + 30, b.y + 8)
  await page.mouse.down()
  await page.mouse.move(b.x + 30 + 26 * 2, b.y + 8, { steps: 6 })
  await page.mouse.up()
  ok('a clip moves, on the beat', (await st('song().clips[2].at')) === 2, await st('song().clips[2].at'))
  const e = (await c.boundingBox())!
  await page.mouse.move(e.x + e.width - 3, e.y + 20)
  await page.mouse.down()
  await page.mouse.move(e.x + e.width - 3 - 26 * 2, e.y + 20, { steps: 6 })
  await page.mouse.up()
  const l = await st('song().clips[2].len')
  ok('its end trims', l > 1 && l < 5, l)
}
await page.evaluate(`import('/src/studio/store.ts').then(m => m.seek(3))`)
await page.click('.au-bar button[title^="Split"]')
ok('it splits', await st('song().clips.length === 4'))
await page.click('.au-bar button[title^="Delete"]')
ok('a piece can be deleted', await st('song().clips.length === 3'))
// notes
await nav('Beat')
await page.click('.au-name:has-text("Soft piano")')
await nav('Keys')
await w(300)
const r = (await page.locator('.au-roll').boundingBox())!
await page.mouse.click(r.x + 80, r.y + 70)
await page.mouse.click(r.x + 230, r.y + 110)
ok(
  'notes are drawn',
  await st('song().pats[0].notes[ss().chan].length === 2'),
  await st('JSON.stringify(song().pats[0].notes[ss().chan].map(n => [n.t, n.d, n.k]))'),
)
await page.selectOption('select[aria-label="Chord"]', 'Minor')
await page.mouse.click(r.x + 80, r.y + 150)
ok('a chord is three notes', await st('song().pats[0].notes[ss().chan].length === 5'))
await page.keyboard.press('Delete')
ok('and goes in one press', await st('song().pats[0].notes[ss().chan].length === 2'))
await page.screenshot({ path: `test-out/studio-keys${phone ? '-p' : ''}.png` })
if (!phone) {
  await page.click('button[title^="Play notes with the letter keys"]')
  await page.keyboard.down('a')
  await w(250)
  const l = await st('deck.level("master")[0]')
  await page.keyboard.up('a')
  ok('letters play notes', l > 0.003, l)
  await page.click('button[title^="Play notes with the letter keys"]')
}
// mixer
await nav('Mixer')
await page.locator('.au-strip', { hasText: 'Drums' }).locator('.n').click()
ok('simple shows one knob for each effect', (await page.locator('.au-rack .au-chips button').count()) > 5)
await page.click('.au-rack .au-chips button:has-text("Club pump")')
ok('and the others are one tap away', (await page.locator('.au-fx .au-dial').count()) >= 1 && (await page.locator('.au-mk').count()) >= 1)
await page.click('.au-full [role=radio]:last-child')
ok(
  'Full shows everything',
  (await page.locator('.au-mk').count()) === 0 && (await page.locator('.au-rack button:has-text("Presets")').count()) === 1,
)
ok('a preset fills the rack', (await page.locator('.au-fx').count()) === 2)
await page.click('.au-rack button[title="Save as a preset"]')
await page.fill('.m-ask input', 'My pump')
await page.keyboard.press('Enter')
await page.locator('.au-strip', { hasText: 'Keys' }).locator('.n').click()
await page.click('.au-rack button:has-text("Presets")')
await page.hover('.menu >> text=★ My pump')
await page.click('.menu >> text=Use')
await page.click('.au-full [role=radio]:first-child')
ok('your own preset comes back on another strip', await st('song().ins.find(i => i.name === "Keys").fx.length === 2'))
{
  const f = (await page.locator('.au-strip', { hasText: 'Keys' }).locator('.au-fader').boundingBox())!
  await page.mouse.move(f.x + 10, f.y + 30)
  await page.mouse.down()
  await page.mouse.move(f.x + 10, f.y + 70, { steps: 5 })
  await page.mouse.up()
  ok('a fader moves', await st('song().ins.find(i => i.name === "Keys").vol < -2'))
}
await page.screenshot({ path: `test-out/studio-mix${phone ? '-p' : ''}.png` })
// remix
await nav('Remix')
await page.waitForSelector('.au-wave')
const len0 = await st('song().clips.find(c => c.kind === "sound").len')
await page.click('.au-pre button:has-text("Start from")')
await page.click('.menu >> text=Slow and heavy')
await w(1200)
const c1 = await st(
  '(() => { const c = song().clips.find(c => c.kind === "sound"), i = song().ins.find(i => i.id === c.ins); return { s: c.speed, l: c.len, fx: i.fx.map(f => f.type) } })()',
)
ok(
  'a one-tap remix slows it and adds bass and space',
  c1.s === 0.8 && Math.abs(c1.l - len0 / 0.8) < 0.01 && c1.fx.join() === 'bass,reverb',
  JSON.stringify(c1),
)
await page.click('.au-play').catch(() => {})
if (await st('ss().playing')) await page.click('.au-play')
await page.locator('.au-line input[aria-label="Bass boost"]').fill('0')
ok(
  'the bass slider at zero takes the booster out',
  (await st('song().ins.find(i => i.id === song().clips.find(c => c.kind === "sound").ins).fx.map(f => f.type).join()')) === 'reverb',
)
const mixOf = () =>
    st(
      '(() => { const c = song().clips.find(c => c.kind === "sound"), i = song().ins.find(i => i.id === c.ins); return { s: c.speed, fx: i.fx.map(f => f.type).join() } })()',
    ),
  tick = (n: string) => page.click(`.au-tick:has(b:text-is("${n}")) [role=checkbox]`)
await page.click('.au-pre button:has-text("Take everything off")')
await (phone ? page.click('.au-two button:has-text("Slowed")') : tick('Slowed'))
await tick('Reverb')
await tick('Bass boost')
await tick('Clear voice')
const m4 = await mixOf()
ok(
  'slowed, reverb, bass and a clear voice all at once, in the right order',
  m4.s === 0.85 && m4.fx === 'voice,bass,reverb',
  JSON.stringify(m4),
)
ok('and they show as ticked', (await page.locator('.au-tick.on').count()) === (phone ? 3 : 4))
if (!phone) {
  await nav('Beat')
  ok('the bar stays when something else is open', (await page.locator('.au-soundbar .au-tick.on').count()) === 4)
  await page.screenshot({ path: 'test-out/studio-bar.png' })
  await nav('Remix')
}
await tick('Reverb')
ok('taking one off leaves the rest', (await mixOf()).fx === 'voice,bass' && (await mixOf()).s === 0.85)
await tick('Reverb')
await page.click('.au-pre button:has-text("Save this mix")')
await page.waitForSelector('.m-ask input, .ask input, [role=dialog] input')
await page.keyboard.press('Control+a')
await page.keyboard.type('Night drive')
await page.keyboard.press('Enter')
await page.click('.au-pre button:has-text("Take everything off")')
await page.click('.au-pre button:has-text("Start from")')
await page.hover('.menu >> text=★ Night drive')
await page.click('.menu >> text=/^Use$/')
ok('a mix can be saved and used again', (await mixOf()).fx === 'voice,bass,reverb' && (await mixOf()).s === 0.85)
if (await st('ss().playing')) await page.click('.au-play')
await page.locator('.au-remix').evaluate(e => e.scrollTo(0, 0))
await page.screenshot({ path: `test-out/studio-remix0${phone ? '-p' : ''}.png` })
await page.locator('.au-tick').first().scrollIntoViewIfNeeded()
await page.screenshot({ path: `test-out/studio-remix${phone ? '-p' : ''}.png` })
// export and keep
await page.click(phone ? '.au-top button:has-text("Export")' : '.top button:has-text("Export")')
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.modal footer button:has-text("Export")')])
await dl.saveAs('test-out/song.mp3')
const mp3 = readFileSync('test-out/song.mp3')
ok('exports an MP3', mp3.length > 50000 && (mp3[0] === 0xff || mp3.toString('latin1', 0, 3) === 'ID3'), mp3.length)
const n0 = await st('JSON.stringify([song().clips.length, song().ins.length])')
await w(2500)
await page.click(phone ? '.au-top button[title="Home"]' : '.studio .logo')
await page.waitForSelector(phone ? '.m-projs' : '.pj')
ok(
  'the song is on the home screen',
  (await page.locator(phone ? '.m-proj:has-text("New beat")' : '.pj li:has-text("New beat")').count()) === 1,
)
await page.reload()
await page.waitForSelector(phone ? '.m-projs' : '.pj')
await page.click(phone ? '.m-proj:has-text("New beat") .t' : '.pj li:has-text("New beat") .o')
await page.waitForSelector('.au-song')
ok(
  'it opens again after a restart, sounds and all',
  (await st('JSON.stringify([song().clips.length, song().ins.length])')) === n0 &&
    (await st(`import('/src/studio/engine.ts').then(m => m.pcm.size)`)) >= 1,
)
await page.click(phone ? '.au-top button[title="Home"]' : '.studio .logo')
// taking sound out
await page.click('button:has-text("Audio studio")')
await page.click('.au-cards .c')
await files(() => page.click('.au-drop button'), ['tests/media/clip.mp4', 'tests/media/beat.wav'])
await page.waitForSelector('.au-got li >> nth=1')
ok('sound comes out of two files at once', true)
await page.click('.au-kind button:has-text("M4A")')
const [d2] = await Promise.all([
  page.waitForEvent('download', { timeout: 60000 }),
  page.click('.au-got li >> nth=0 >> button:has-text("Save")'),
])
ok('and saves as M4A', /\.m4a$/.test(d2.suggestedFilename()), d2.suggestedFilename())
await page.screenshot({ path: `test-out/studio-out${phone ? '-p' : ''}.png` })
await page.click('.au-start header button')
await page.click('.au-start header button')
// inside a project
const ea = (f: string) => page.evaluate(`(e => ${f})(window.ea)`) as Promise<any>
if (phone) {
  await page.click('.m-new')
  await files(
    () =>
      Promise.all([page.click('text=Create'), w(1)]).then(() =>
        page.locator('.m-add, .m-track button, button:has-text("Add")').first().click(),
      ),
    ['tests/media/clip.mp4'],
  )
} else {
  await page.click('button:has-text("Create")')
  await page.waitForSelector('.tl')
  await w(300)
  await files(() => page.keyboard.press('Control+i'), ['tests/media/clip.mp4'])
  await page.waitForSelector('.it:has-text("clip.mp4")')
  await page.dblclick('.it:has-text("clip.mp4")')
}
await page.waitForFunction(`window.ea.comp().layers.some(l => l.type === 'video')`)
await ea(`e.set({ sel: [e.comp().layers.find(l => l.type === 'video').id] })`)
await w(400)
if (phone) await page.click('.m-tools button:has-text("Edit sound")')
else await page.keyboard.press('Control+Shift+A')
await page.waitForSelector('.au-wave')
ok('a clip’s sound opens in the studio', await st('!!song().from && song().clips.length === 1'))
await page.click('.au-pre button:has-text("Start from")')
await page.click('.menu >> text=Slowed + reverb')
await w(900)
await page.click(phone ? '.au-top button:has-text("Use")' : '.top button:has-text("Put in the project")')
await page.waitForFunction(`window.ea.get().view === 'edit'`, null, { timeout: 60000 })
const back = await ea(
  `(() => { const c = e.comp(), v = c.layers.find(l => l.type === 'video'), a = c.layers.find(l => l.type === 'audio'); return { v: v.audio, a: !!a, len: a && a.out - a.in, at: a && a.in - v.in, song: !!e.get().project.assets[a?.asset]?.song } })()`,
)
ok(
  'it comes back as a sound under the clip, and the clip goes quiet',
  back.a && !back.v && Math.abs(back.len - 3 / 0.82) < 0.2 && Math.abs(back.at) < 0.01 && back.song,
  JSON.stringify(back),
)
await ea(`e.set({ sel: [e.comp().layers.find(l => l.type === 'audio').id] })`)
await w(300)
if (phone) await page.click('.m-tools button:has-text("Edit sound")')
else await page.keyboard.press('Control+Shift+A')
await page.waitForSelector('.studio .au-song, .studio .au-wave')
ok('opening it again brings the same song back', Math.abs((await st('song().clips[0].speed')) - 0.82) < 0.001)
await page.click(phone ? '.au-top button[title^="Back"]' : '.studio .logo')
await page.waitForFunction(`window.ea.get().view === 'edit'`)
ok('leaving goes back to the project', await ea(`e.comp().layers.filter(l => l.type === 'audio').length === 1`))
// changing buttons and keys
if (phone) {
  await ea('e.set({ sel: [] })')
  await page.click('.m-tools button:has-text("Customize")')
} else await page.click('.tools button[title="Change these buttons"]')
await page.waitForSelector('.cz-l')
if (!phone) await page.click('.cz-seg button:has-text("Tool strip")')
const [hid, up] = phone ? ['Captions', 'AI tools'] : ['Zoom', 'Text']
await page.click(`button[aria-label="Hide ${hid}"]`)
await page.click(`button[aria-label="Move ${up} up"]`)
await page.screenshot({ path: `test-out/customize${phone ? '-p' : ''}.png` })
if (!phone) {
  await page.click('text=Add a button')
  await page.fill('.cz-add input', 'split at')
  await page.click('.cz-add button:has-text("Split at playhead")')
  await page.click('.cz-tabs button:has-text("Shortcuts")')
  await page.fill('.cz .find input', 'duplicate')
  await page.click('.cz-k .kb')
  await page.keyboard.press('Control+Shift+K')
  ok('the new keys show', /Ctrl\+Shift\+K/.test(await page.locator('.cz-k .kb').first().innerText()))
  await page.screenshot({ path: 'test-out/customize-keys.png' })
}
await page.click('.c-sheet .x')
await w(200)
const names = await page
  .locator(phone ? '.m-tools>div button' : '.tools button')
  .evaluateAll(l => l.map(b => (b as HTMLElement).title || b.textContent))
ok('a hidden button is gone', !names.some(n => n!.startsWith(hid)), names.join('|'))
if (!phone) {
  ok('an added button is there', names.includes('Split at playhead'))
  await ea(`e.set({ sel: [e.comp().layers[0].id] })`)
  const n = await ea('e.comp().layers.length')
  await page.keyboard.press('Control+d')
  await w(150)
  ok('the old keys do nothing now', (await ea('e.comp().layers.length')) === n)
  await page.keyboard.press('Control+Shift+K')
  await w(150)
  ok('the new ones work', (await ea('e.comp().layers.length')) === n + 1)
}
await w(1500)
await page.reload()
await page.waitForSelector(phone ? '.m-home' : '.home')
await w(500)
ok(
  'it’s remembered',
  !!(await page.evaluate(`import('/src/account/custom.ts').then(m => m.useCustom.getState().hide.${phone ? 'phone' : 'tools'}?.length)`)),
)
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
