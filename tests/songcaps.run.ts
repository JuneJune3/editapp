// Song captions: finding the song in a clip, listening with its name, words that were pasted, and captions that look like a text on the edit.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { checker, lab } from './stack/lab'
import { shopfront } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  phone = process.argv.includes('phone'),
  secret = (await L.back.pool.query(`select v from private.config where k = 'worker_secret'`)).rows[0].v,
  S = await shopfront({ supa: L.back.url, secret })
// ten seconds of talking, twelve of music, eight of talking
const clip = '/tmp/songcaps.wav'
execFileSync('ffmpeg', [
  ...['-y', '-v', 'error', '-i', 'tests/media/talk.mp4', '-stream_loop', '2', '-i', 'tests/media/beat.wav', '-i', 'tests/media/talk.mp4'],
  '-filter_complex',
  '[0:a]atrim=0:10,aformat=sample_rates=48000:channel_layouts=mono[a];[1:a]atrim=0:12,asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=mono[b];[2:a]atrim=0:8,asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=mono[c];[a][b][c]concat=n=3:v=0:a=1',
  clip,
])
const SUNG = 'Carey me over waiter carry me hone today',
  asked: any[] = []
S.env.AI = {
  run: async (_m: string, q: any) => {
    asked.push({ ...q, audio: q.audio.length })
    const words = SUNG.split(' ').map((word, i) => ({ start: 1 + i * 0.8, end: 1 + i * 0.8 + 0.6, word }))
    return {
      text: SUNG,
      segments: [
        { start: 0, end: 1, text: '♪', words: [] },
        { start: 1, end: 7.4, text: SUNG, words },
      ],
    }
  },
}
try {
  const d = await L.device('Kai', { phone }),
    p = d.page
  await d.cx.route(S.HOME + '/**', async (r: any) => {
    const q = r.request()
    if (q.method() === 'OPTIONS')
      return r.fulfill({
        status: 204,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
      })
    const a = await S.call(q.url(), {
      method: q.method(),
      headers: q.headers(),
      body: q.method() === 'GET' ? undefined : (q.postData() ?? ''),
    })
    await r.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: await a.text() })
  })
  await d.signIn('Kai')
  await p.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      Lb: any = await import('/src/ui/library.ts' as any)
    Lb.openNew(F.mkProject('Song', { w: 1080, h: 1920, dur: 30 }))
  })
  await p.waitForTimeout(400)
  await p.evaluate(async b => {
    const ea = (window as any).ea,
      ids = await ea.importMedia([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'mix.wav', { type: 'audio/wav' })])
    ea.placeAssets(ids, 0)
    const F: any = await import('/src/core/factory.ts' as any)
    // somebody's own design: a text with a look, a place, a size and an effect
    ea.editComp('text', (c: any) => {
      const l = F.mkLayer('text', c, { name: 'My words', in: 0, start: 0, out: 3 })
      l.text.text = 'My design'
      l.text.font = 'Pacifico'
      l.p.fill = { v: [0.2, 0.9, 0.6] }
      l.p.size = { v: 88 }
      l.p.pos = { v: [540, 700, 0] }
      l.p.rot = { v: -6 }
      l.effects.push(F.mkEffect('gblur'))
      c.layers.unshift(l)
    })
    ea.set({ sel: [], time: 0 })
  }, readFileSync(clip).toString('base64'))
  await d.until('!ea.get().busy')
  const open = async () => {
    await p.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('song'))`)
    await p.waitForSelector('#song-name')
    await d.until(`!!document.querySelector('[aria-label="Song starts"]')`, 20000)
  }
  const caps = () =>
      p.evaluate(`JSON.parse(JSON.stringify(ea.comp().layers.filter(l => l.cap))).sort((a, b) => a.in - b.in)`) as Promise<any[]>,
    press = () => p.click('.ai-tools footer button:has-text("Add captions")'),
    said = () => p.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`) as Promise<string>,
    gone = () => d.until(`!document.querySelector('.ai-tools')`, 30000)
  await open()
  const at = (n: string) => p.inputValue(`[aria-label="Song ${n}"]`).then(Number)
  const a = await at('starts'),
    b = await at('ends')
  ok('it finds where the song starts and ends', Math.abs(a - 10) < 1.6 && Math.abs(b - 22) < 2.5, [a, b])
  ok('the text on the edit is offered first', (await p.locator('.cap-looks .tp-tile.on').getAttribute('title')) === 'My design')
  await d.shot('song' + (phone ? '-m' : ''))
  await p.fill('#song-name', 'Night Boats by The Lamps')
  await p.click('[aria-label="Hear where it starts"]')
  ok('the ends can be listened to', await d.until(`!!document.querySelector('[aria-label="Hear where it starts"] .lucide-square')`))
  // ---- the AI writes the words down
  await press()
  ok('captions are made', await gone(), await said())
  const q = asked[0]
  ok(
    'it’s listened to as a song, with its name',
    q.vad_filter === false && q.initial_prompt === 'Song: Night Boats by The Lamps' && asked.length === 1,
    asked,
  )
  ok('only the song’s part is sent', q.audio < 16 * 32000 * 1.34, q.audio)
  let l = await caps()
  ok(
    'the words are there and no music notes',
    l
      .map(x => x.text.text)
      .join(' ')
      .replace(/\s+/g, ' ') === SUNG,
    l.map(x => x.text.text),
  )
  ok(
    'at the time they’re sung',
    Math.abs(l[0].in - (Math.floor(a) + 1)) < 0.15 && l.every(x => x.in >= a - 0.1 && x.out <= b + 0.1),
    l.map(x => [x.in, x.out]),
  )
  ok(
    'they look just like the text that was designed',
    l.every(
      x =>
        x.text.font === 'Pacifico' &&
        x.p.fill.v[1] === 0.9 &&
        x.p.pos.v[1] === 700 &&
        x.p.rot.v === -6 &&
        x.p.size.v <= 88 &&
        x.effects.some((e: any) => e.type === 'gblur'),
    ),
    l[0],
  )
  ok('the design itself is untouched', (await p.evaluate(`ea.comp().layers.filter(l => l.name === 'My words' && !l.cap).length`)) === 1)
  ok('the first one is ready in the text editor', (await p.evaluate(`ea.get().sel[0]`)) === l[0].id)
  await p.waitForTimeout(700)
  await d.shot('song-made' + (phone ? '-m' : ''))
  await p.evaluate('ea.undo()')
  ok('one undo takes them all away', (await caps()).length === 0)
  // ---- the person has the words
  await open()
  await p.fill('#song-name', 'Night Boats by The Lamps')
  await p.click('.ai-seg button:has-text("I have them")')
  ok('nothing happens without words', await p.isDisabled('.ai-tools footer .pri'))
  const words = p.locator('textarea[aria-label="The words of the song"]')
  await words.fill('Somebody else wrote this\nabout completely different things')
  await press()
  ok('words from another song are noticed', await d.until(`document.querySelector('.ai-err')?.textContent.includes('don’t match')`, 20000))
  await words.fill(
    'Red boats are sailing\nout on the quiet bay\n\n[Chorus]\nCarry me over the water\ncarry me home today\n\nBlue lamps are burning',
  )
  await p.click('.cap-tabs button:has-text("Layout")')
  await p.click('.ai-seg button:text-is("Top")')
  await press()
  ok('and the right ones are used', await gone(), await said())
  l = await caps()
  ok(
    'spelled as they were typed, only the part that’s sung',
    l
      .map(x => x.text.text)
      .join(' ')
      .replace(/\s+/g, ' ') === 'Carry me over the water carry me home today',
    l.map(x => x.text.text),
  )
  ok(
    'a new line starts a new caption',
    l.some(x => /^carry\b/.test(x.text.text)),
    l.map(x => x.text.text),
  )
  ok(
    'another place can be picked',
    l.every(x => x.p.pos.v[1] === Math.round(0.2 * 1920)),
  )
  ok('the same part isn’t paid for twice', asked.length === 1, asked.length)
  // ---- moving an end by hand, and a song that can't be found
  await p.evaluate('ea.undo()')
  await open()
  await p.locator('[aria-label="Song ends"]').fill('14')
  await p.click('.ai-seg button:has-text("The AI writes them down")')
  await press()
  ok('a shorter part works too', await gone(), await said())
  ok(
    'and nothing goes past it',
    (await caps()).every(x => x.out <= 14.1),
    (await caps()).map(x => x.out),
  )
  // ---- the usual captions still work the same way
  await p.evaluate('ea.undo()')
  await p.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('captions'))`)
  await p.waitForSelector('.cap-tabs')
  ok('auto captions don’t ask for a song', (await p.locator('#song-name').count()) === 0)
  await press()
  ok(
    'and are listened to as talking',
    (await gone()) && asked.at(-1).vad_filter === true && !('initial_prompt' in asked.at(-1)),
    asked.at(-1),
  )
  ok('nothing went wrong along the way', !L.errors.length, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
  for (const x of L.browser.contexts().flatMap(c => c.pages())) await x.screenshot({ path: '/tmp/shots/song-stuck.png' }).catch(() => {})
}
const bad = end()
await L.close()
process.exit(bad ? 1 : 0)
