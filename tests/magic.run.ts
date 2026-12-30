// The AI tools end to end, with a stand-in for the AI itself: our own worker runs for real, and so do the credits.
import { checker, lab } from './stack/lab'
import { shopfront } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  secret = (await L.back.pool.query(`select v from private.config where k = 'worker_secret'`)).rows[0].v,
  S = await shopfront({ supa: L.back.url, secret })
const SAID = 'So um this is the the best trick you will ever see today wait for it and boom it works',
  words = SAID.split(' ').map((word, i) => ({ start: 0.3 + i * 0.42, end: 0.3 + i * 0.42 + 0.33, word }))
let heard = 0
const asked: string[] = []
let edit: any = { steps: [], say: '' }
S.env.AI = {
  run: async (model: string, q: any) => {
    if (/whisper/.test(model)) {
      heard++
      return {
        text: SAID,
        segments: [
          { start: 0.3, end: 4.1, text: SAID.split(' ').slice(0, 9).join(' '), words: words.slice(0, 9) },
          { start: 4.1, end: 8.2, text: SAID.split(' ').slice(9).join(' '), words: words.slice(9) },
        ],
      }
    }
    const p = q.messages[1].content as string
    asked.push(p)
    if (/opening lines/.test(p))
      return { response: { hooks: ['Wait for it', 'You have never seen this trick before', 'Why does nobody talk about this?'] } }
    if (/one single emoji/.test(p))
      return {
        response:
          '```json\n{"moments":[{"t":1,"emoji":"🔥","zoom":false},{"t":4.2,"emoji":"😱","zoom":true},{"t":7,"emoji":"💥","zoom":false}]}\n```',
      }
    if (/The person asks/.test(p)) return { response: edit }
    return {
      response: {
        clips: [
          { start: 0, end: 5, title: 'The trick', reason: 'Strong start, slow middle', caption: 'Wow #trick', score: 58 },
          { start: 3, end: 8.5, title: 'Boom', reason: 'Great payoff', caption: 'Boom #wow', score: 88 },
        ],
      },
    }
  },
}
const sh = (n: string) => d.shot(n),
  d = await L.device('June'),
  page = d.page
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
const comp = () => page.evaluate(`JSON.parse(JSON.stringify(ea.get().project.comps[ea.get().comp]))`) as Promise<any>,
  tool = async (p: string) => {
    await page.keyboard.press('Escape')
    await page.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('${p}'))`)
    await page.waitForSelector('.ai-tools')
    await page.waitForTimeout(150)
  }
const fresh = async (files: string[], shape = '16:9') => {
  await page.keyboard.press('Escape')
  await page.evaluate(`ea.set({ view: 'home' })`)
  await page.waitForSelector('.home')
  await page.click(`button:has-text("${shape}")`)
  await page.click('.new button:has-text("Create")')
  await page.waitForSelector('.tl')
  await page.waitForTimeout(400)
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await fc.setFiles(files)
  await page.waitForFunction(`!ea.get().busy && Object.keys(ea.get().project.assets).length >= ${files.length}`)
  await page.evaluate(
    `(() => { for (const a of Object.values(ea.get().project.assets)) if (!ea.get().project.comps[ea.get().comp].layers.some(l => l.asset === a.id)) ea.placeAssets([a.id], 0); ea.set({ sel: [], time: 0 }) })()`,
  )
}
const gone = () => d.until(`!document.querySelector('.ai-tools')`, 40000),
  err = () => page.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`),
  left = async (id: string) => {
    const r = (await L.back.pool.query('select daily + earned n from public.credits where person = $1', [id])).rows[0]
    return r?.n ?? 30
  }
try {
  const id = await d.signIn('June Lee')
  await fresh(['tests/media/talk.mp4'])
  await page.waitForTimeout(500)
  // ---- the menu ----
  await tool('home')
  await page.waitForTimeout(500)
  await sh('magic-menu')
  ok('the tools are on shelves', (await page.locator('.ai-h').count()) === 5 && (await page.locator('.ai-card').count()) >= 25)
  ok('and can be seen', (await page.locator('.ai-tools').boundingBox())!.height > 500)
  // ---- captions that light up ----
  await tool('captions')
  await sh('magic-captions')
  await page.click('.ai-tools footer .pri')
  ok('captions are made', await gone(), await err())
  let c = await comp(),
    caps = c.layers.filter((l: any) => l.type === 'text').sort((a: any, b: any) => a.in - b.in)
  ok(
    'every word has its time',
    caps.length > 4 &&
      caps.every(
        (l: any) => l.text.lit?.mode === 'pop' && l.text.words.length === l.text.text.split(' ').length && l.text.words[0][0] >= -0.01,
      ),
    caps[0]?.text,
  )
  const shot = async (t: number) => {
    await page.evaluate(`ea.set({ time: ${t}, sel: [] })`)
    await page.waitForTimeout(900)
    return page.evaluate(
      `(async () => { const { preview } = ea, v = preview.view, c = document.createElement('canvas'); c.width = 320; c.height = 180; await new Promise(r => requestAnimationFrame(r)); c.getContext('2d').drawImage(v, 0, 0, 320, 180); const d = c.getContext('2d').getImageData(60, 110, 200, 60).data; let n = 0, x = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 180 && d[i + 1] < 235 && d[i + 2] < 90) { n++; x += (i / 4) % 200 } return [n, x / Math.max(1, n)] })()`,
    ) as Promise<number[]>
  }
  const k = caps.find((l: any) => l.text.words.length === 3)!,
    a1 = await shot(k.start + k.text.words[0][0] + 0.2),
    a2 = await shot(k.start + k.text.words[2][0] + 0.2)
  await sh('magic-lit')
  ok('the word being said is the lit one', a1[0] > 25 && a2[0] > 25 && a2[1] > a1[1] + 25, [a1, a2])
  // ---- edit by words ----
  const h0 = heard
  await tool('words')
  ok('what’s said is already known', await d.until(`document.querySelectorAll('.ew span').length > 12`))
  await page.click('.ew-bar button')
  ok('ums are found', (await page.locator('.ew .cut').count()) === 2, await page.locator('.ew .cut').allTextContents())
  await page.click('.ew span:has-text("boom")')
  await page.fill('.ew-bar input', 'trick')
  ok('and words searched', (await page.locator('.ew .found').count()) === 1)
  await sh('magic-words')
  const v0 = (await comp()).layers.find((l: any) => l.type === 'video')
  await page.click('.ai-tools footer .pri')
  await gone()
  c = await comp()
  const v = c.layers.filter((l: any) => l.type === 'video').sort((a: any, b: any) => a.in - b.in),
    len = v.reduce((n: number, l: any) => n + l.out - l.in, 0)
  ok(
    'the video closes up around them',
    v.length === 4 && len < v0.out - v0.in - 0.8 && v.every((l: any, i: number) => !i || Math.abs(l.in - v[i - 1].out) < 0.002),
    [v.length, len],
  )
  ok('without listening again', heard === h0)
  // ---- search ----
  await tool('find')
  await page.fill('.ew-bar input', 'wait for')
  ok('a search finds the moment', await d.until(`document.querySelectorAll('.ew-hits li').length === 1`))
  await sh('magic-find')
  await page.click('.ew-hits button')
  await gone()
  const tm = (await page.evaluate('ea.get().time')) as number
  const on = c.layers.find((l: any) => l.type === 'video' && tm >= l.in && tm < l.out)
  ok('and jumps there', Math.abs(tm - on.start - words[13].start) < 0.06, [tm, on.start, words[13].start])
  // ---- opening line, emojis, zooms ----
  const n0 = await left(id)
  await tool('hook')
  await page.click('.ai-tools footer .c-b')
  ok('opening lines are written', await d.until(`document.querySelectorAll('.ew-hits li').length === 3`), await err())
  await sh('magic-hook')
  ok('for one credit', (await left(id)) === n0 - 1, [n0, await left(id)])
  await page.click('.ew-hits button >> nth=1')
  await gone()
  c = await comp()
  const hook = c.layers.find((l: any) => l.name === 'Opening line')
  ok('it sits on the first 3 seconds, on two lines', hook.in === 0 && hook.out === 3 && hook.text.text.includes('\n'))
  await fresh(['tests/media/talk.mp4'])
  await tool('moments')
  await page.click('.ai-tools footer .pri')
  ok('emojis and zooms go where something is said', await gone(), await err())
  c = await comp()
  ok(
    'two or three of them, on time',
    c.layers.filter((l: any) => l.type === 'text').length === 3 && c.layers.find((l: any) => l.type === 'video').p.scale.k?.length === 4,
    c.layers.map((l: any) => l.name),
  )
  await page.evaluate(`ea.set({ time: 4.9, sel: [] })`)
  await page.waitForTimeout(900)
  await sh('magic-moments')
  // ---- a song: typing, beats, sounds, lyrics ----
  await fresh(['tests/media/talk.mp4', '/tmp/song.wav'], '9:16')
  edit = {
    steps: [
      { do: 'zoom', at: 'beats', amount: 2 },
      { do: 'shake', at: 'drop', amount: 3 },
      { do: 'look', words: 'black and white', at: 'all', amount: 100 },
      { do: 'text', at: 'start', words: 'WAIT', seconds: 2 },
      { do: 'fade_out', at: 'end', seconds: 1 },
    ],
    say: 'Done! It zooms on every beat and shakes on the drop.',
  }
  const before = await comp()
  await tool('type')
  await sh('magic-type0')
  await page.fill('.ty-in input', 'zoom on every beat, shake it on the drop, black and white')
  await page.keyboard.press('Enter')
  ok('typing an edit does it', await d.until(`document.querySelector('.ty .ty-it p')?.textContent.startsWith('Done!')`, 60000), await err())
  await sh('magic-type')
  c = await comp()
  const zoom = c.layers.find((l: any) => l.name === 'Zoom on the beat'),
    shake = c.layers.find((l: any) => l.name === 'Shake on the beat')
  const ups = zoom.effects[0].p.scale.k.filter((x: any) => x.v > 100).map((x: any) => x.t)
  ok('on the beats of the song', ups.length > 20 && ups.every((x: number) => Math.min(x % 0.5, 0.5 - (x % 0.5)) < 0.06), ups.slice(0, 8))
  const dt = shake.effects[0].p.amp.k.find((x: any) => x.v > 0).t
  ok('and the drop', Math.abs(dt - 8) < 0.12, dt)
  ok(
    'with a look, words and a fade',
    ['Look: black and white', 'WAIT', 'Fade out'].every(n => c.layers.some((l: any) => l.name === n)),
    c.layers.map((l: any) => l.name),
  )
  await page.click('.ty .c-link')
  c = await comp()
  ok('one tap takes all of it back', JSON.stringify(c.layers) === JSON.stringify(before.layers))
  edit = { steps: [{ do: 'cannot', words: 'I can’t add a dog that isn’t in your clips.' }], say: '' }
  await page.fill('.ty-in input', 'add a dog')
  await page.keyboard.press('Enter')
  ok('it says what it can’t do', await d.until(`document.querySelector('.ty .no')?.textContent.includes('dog')`))
  await tool('beatfx')
  await page.click('.ai-chips button:has-text("Glow")')
  await page.click('.ai-seg button:has-text("Every bar")')
  await sh('magic-beatfx')
  await page.click('.ai-tools footer .pri')
  await gone()
  c = await comp()
  const fx = c.layers.find((l: any) => l.name === 'Beat effects')
  ok(
    'beat effects share one layer',
    fx?.effects.length === 3 && fx.effects[0].p.scale.k.filter((x: any) => x.v > 100).length >= 5,
    fx?.effects.map((e: any) => e.type),
  )
  await page.evaluate(
    `(() => { const c = ea.get().project.comps[ea.get().comp], v = c.layers.find(l => l.type === 'video'); ea.split([2, 5], [v.id]) })()`,
  )
  await tool('sfx')
  await sh('magic-sfx')
  await page.click('.sfx button:has-text("Fast swish")')
  await page.click('.ai-tools footer .pri')
  await gone()
  c = await comp()
  const sw = c.layers.filter((l: any) => l.type === 'audio' && l.name === 'Fast swish')
  ok(
    'sounds land on the cuts',
    sw.length === 2 && sw.every((l: any) => [2, 5].some(q => Math.abs(l.start + 0.15 - q) < 0.01)),
    sw.map((l: any) => l.start),
  )
  await tool('sfx')
  await page.click('.sfx button:has-text("Fast swish")')
  await page.click('.ai-tools footer .c-b:not(.pri)')
  await gone()
  ok(
    'and use one file however often',
    (await page.evaluate(`Object.values(ea.get().project.assets).filter(a => a.name === 'Fast swish.wav').length`)) === 1,
  )
  // ---- voices, measured ----
  ;(await import('child_process')).execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=gray:s=320x180:r=10:d=8',
    '-f',
    'lavfi',
    '-i',
    'sine=f=190:r=48000:d=8,volume=0.8',
    '-shortest',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    'test-out/tone.mp4',
  ])
  await fresh(['test-out/tone.mp4'])
  const pitch = async (fxn: string) =>
    page.evaluate(
      `(async () => { const A = await import('/src/engine/audio.ts'), p = JSON.parse(JSON.stringify(ea.get().project)), c = p.comps[ea.get().comp]; for (const l of c.layers) if (l.type === 'video') { if ('${fxn}') l.voice = '${fxn}'; else delete l.voice } const vs = A.voices(p, c), out = []; for (let i = 0; i < 8; i++) out.push(...(await A.mix(vs, 1 + i * .25, 12000))[0]); let n = 0, far = 0, top = 0; for (let i = 1; i < out.length; i++) { if (out[i - 1] < 0 && out[i] >= 0) n++; far = Math.max(far, Math.abs(out[i] - out[i - 1])); top = Math.max(top, Math.abs(out[i])) } return [n / 2, far, top] })()`,
    ) as Promise<number[]>
  const p0 = await pitch(''),
    lo = await pitch('deep'),
    hi = await pitch('high'),
    mo = await pitch('monster')
  ok('a normal voice is left alone', Math.abs(p0[0] - 190) < 4, p0)
  ok(
    'deep is lower and high is higher, at the same speed',
    Math.abs(lo[0] / p0[0] - 0.74) < 0.08 && Math.abs(hi[0] / p0[0] - 1.5) < 0.1 && mo[0] < lo[0],
    [p0, lo, hi, mo],
  )
  ok(
    'without clicks',
    [lo, hi].every(x => x[1] < 0.08),
    [lo[1], hi[1]],
  )
  await tool('voice')
  await page.click('.sfx button:has-text("Robot")')
  ok('one tap changes a clip’s voice', (await comp()).layers.find((l: any) => l.type === 'video').voice === 'robot')
  await sh('magic-voice')
  await fresh(['/tmp/song.wav'])
  await tool('lyrics')
  await sh('magic-lyrics0')
  await page.click('.ai-tools footer .pri')
  ok('a song becomes a lyric video', await gone(), await err())
  c = await comp()
  ok(
    'with the words in time',
    c.name === 'Lyric video' &&
      c.layers.filter((l: any) => l.type === 'text').length >= 3 &&
      c.layers.filter((l: any) => l.type === 'text').every((l: any) => l.text.lit?.mode === 'fill') &&
      c.layers.at(-1).type === 'audio',
  )
  await page.evaluate(`ea.set({ time: 2.4, sel: [] })`)
  await page.waitForTimeout(900)
  await sh('magic-lyrics')
  // ---- clips with scores ----
  await fresh(['tests/media/talk.mp4'], '9:16')
  await page.evaluate(`import('/src/ai/AI.tsx').then(m => m.openAIClips())`)
  await page.waitForSelector('.c-sheet:has-text("Find clips with AI")')
  await sh('magic-finder')
  await page.click('.c-sheet footer .pri')
  await page.waitForSelector('.ai-clips li', { timeout: 30000 })
  const sc = await page.locator('.ai-clips .score').allTextContents()
  ok('the strongest clip comes first, with its score', sc.join() === '88,58', sc)
  await sh('magic-clips')
  await page.click('.c-sheet footer .pri')
  await page.waitForSelector('.cal', { timeout: 60000 })
  await d.until(`import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.filter(c => c.bytes).length === 2)`, 90000)
  await page.click('.k-bar button:has-text("All")')
  await page.waitForTimeout(400)
  await sh('magic-saved')
  ok(
    'and it’s kept with the clip',
    (await d.use('ai/myclips.ts', (m: any) => m.useClips.getState().clips.map((c: any) => c.score))).sort().join() === '58,88',
  )
  c = await comp()
  ok(
    'clips get lit captions too',
    c.layers.some((l: any) => l.text?.lit?.mode === 'pop' && l.text.words.length),
  )
  ok('nothing was listened to twice', heard <= 6, heard)
  const free = await S.call(S.HOME + '/write', { method: 'POST', body: JSON.stringify({ kind: 'hook', text: 'x' }) })
  ok('no account, no AI', free.status === 401)
  const tok = await d.use('cloud/supa.ts', (m: any) =>
    m
      .supa()
      .auth.getSession()
      .then((r: any) => r.data.session.access_token),
  )
  for (const kind of ['clips', 'constructor', 'toString', 'anything']) {
    const r = await S.call(S.HOME + '/write', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: JSON.stringify({ kind }),
    })
    ok(`“${kind}” isn’t something to ask for`, r.status === 400, r.status)
  }
  const bal = await left(id)
  S.env.AI.run = async () => {
    throw new Error('down')
  }
  const f = await S.call(S.HOME + '/write', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ kind: 'hook', text: 'x' }),
  })
  ok('when the AI is down the credit comes back', f.status === 502 && (await left(id)) === bal)
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  console.log((e as Error).stack?.slice(0, 900))
  await page.screenshot({ path: '/tmp/shots/stop-0.png' }).catch(() => {})
}
await S.close()
await L.close()
process.exit(end() ? 1 : 0)
