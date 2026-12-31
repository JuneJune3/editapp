// Captions someone writes themselves: everything in one box, cut up and shown a word, a few words or a line at a time, or rolling up the picture.
import { readFileSync } from 'node:fs'
import { checker, lab } from './stack/lab'
import { shopfront } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  phone = process.argv.includes('phone'),
  tag = phone ? '-m' : '',
  secret = (await L.back.pool.query(`select v from private.config where k = 'worker_secret'`)).rows[0].v,
  S = await shopfront({ supa: L.back.url, secret })
let asked = 0
const HEARD = 'welcome bak to my channel today we look at cats'
S.env.AI = {
  run: async () => {
    asked++
    const words = HEARD.split(' ').map((word, i) => ({ start: 1 + i * 0.5, end: 1.4 + i * 0.5, word }))
    return { text: HEARD, segments: [{ start: 1, end: 6, text: HEARD, words }] }
  },
}
const SCRIPT = 'Welcome back to my channel.\n\nToday we look at cats, and every one of them is a star!\n[pause]\nReady?'
const plain = SCRIPT.replace(/\[.*?\]/g, '')
  .split(/\s+/)
  .join(' ')
try {
  const d = await L.device('Kai', { phone }),
    p = d.page
  const fresh = (dur: number) =>
      p.evaluate(async dur => {
        const F: any = await import('/src/core/factory.ts' as any),
          Lb: any = await import('/src/ui/library.ts' as any)
        Lb.openNew(F.mkProject('Script', { w: 1080, h: 1920, dur }))
      }, dur),
    open = async () => {
      await p.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('captions'))`)
      await p.waitForSelector('.cap-tabs, .ai-tools .c-lead')
      await p.waitForTimeout(300)
    },
    texts = () =>
      p.evaluate(`JSON.parse(JSON.stringify(ea.comp().layers.filter(l => l.type === 'text'))).sort((a, b) => a.in - b.in)`) as Promise<
        any[]
      >,
    dur = () => p.evaluate(`ea.comp().dur`) as Promise<number>,
    press = () => p.click('.ai-tools footer .pri'),
    said = () => p.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`) as Promise<string>,
    gone = () => d.until(`!document.querySelector('.ai-tools')`, 30000),
    style = (n: string) => p.click(`.cap-styles button:has(b:text-is("${n}"))`),
    join = (l: any[]) =>
      l
        .map(x => x.text.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
  await p.waitForTimeout(500)
  // ---- not signed in, nothing on the edit
  await fresh(4)
  await p.waitForTimeout(400)
  await open()
  const box = p.locator('[aria-label="Your script"]')
  ok('with no clip there’s a box to write in', await box.isVisible())
  ok('nothing can be added while it’s empty', await p.isDisabled('.ai-tools footer .pri'))
  await box.fill(SCRIPT)
  await style('One word')
  ok('it says that the edit gets longer', /longer to fit/.test((await p.textContent('.ai-tools'))!))
  await d.shot('script' + tag)
  await press()
  ok('it works without an account', await gone(), await said())
  let l = await texts()
  ok('one word at a time, every word, notes left out', l.every(x => !/\s/.test(x.text.text)) && join(l) === plain, join(l))
  ok(
    'one after another',
    l.every((x, i) => !i || Math.abs(x.in - l[i - 1].out) < 0.02),
    l.map(x => [x.in, x.out]),
  )
  ok(
    'and the edit is long enough',
    (await dur()) >= l.at(-1).out - 0.05 && (await p.evaluate('ea.comp().work[1] === ea.comp().dur')) && l.at(-1).out > 5,
    [await dur(), l.at(-1).out],
  )
  await p.waitForTimeout(600)
  await d.shot('script-word' + tag)
  await p.evaluate('ea.undo()')
  ok('one undo takes it all back', (await texts()).length === 0 && (await dur()) === 4)
  // ---- line by line, from the playhead, lasting as long as they want
  await fresh(20)
  await p.evaluate('ea.set({ time: 3 })')
  await open()
  await box.fill(SCRIPT)
  await style('Line by line')
  await p.locator('[aria-label="How long it lasts"]').fill('10')
  await press()
  await gone()
  l = await texts()
  ok(
    'lines stay lines, the long one is cut',
    l.length === 4 && /^Welcome back to my channel\.$/.test(l[0].text.text.replace(/\n/g, ' ')) && l[3].text.text === 'Ready?',
    l.map(x => x.text.text),
  )
  ok('from the playhead, for ten seconds', Math.abs(l[0].in - 3) < 0.01 && Math.abs(l.at(-1).out - 13) < 0.05 && (await dur()) === 20)
  // ---- the teleprompter
  await p.evaluate('ea.undo()')
  await open()
  await p.click('.ai-seg button:has-text("Make new ones")', { timeout: 500 }).catch(() => {})
  await box.fill(Array(4).fill(SCRIPT).join('\n'))
  await style('Teleprompter')
  await press()
  ok('the teleprompter is made', await gone(), await said())
  l = await texts()
  const w = (await d.use('engine/raster.ts', (m, _a, ea) => {
    const k = ea.comp()
    return k.layers.filter((x: any) => x.type === 'text').map((x: any) => m.layoutText(x, k, 0.5).w / k.w)
  })) as number[]
  ok('every word is in it, inside the picture', join(l) === Array(4).fill(plain).join(' ') && w.every(x => x <= 0.87), w)
  ok(
    'it moves up',
    l.every(x => x.p.pos.k.length === 2 && x.p.pos.k[0].v[1] > 1920 && x.p.pos.k[1].v[1] < 0),
  )
  await p.evaluate(`ea.set({ sel: [], time: ${(l[0].in + l.at(-1).out) / 2} })`)
  await p.waitForTimeout(700)
  await d.shot('script-roll' + tag)
  // ---- with a clip: the words go where they're said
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
  await fresh(9)
  await p.evaluate(async b => {
    const ea = (window as any).ea,
      ids = await ea.importMedia([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'talk.mp4', { type: 'video/mp4' })])
    ea.placeAssets(ids, 0)
    ea.set({ sel: [], time: 0 })
  }, readFileSync('tests/media/talk.mp4').toString('base64'))
  await d.until('!ea.get().busy')
  await open()
  ok('with a clip it starts from what’s said', !(await box.isVisible()))
  await press()
  ok(
    'and asks to sign in only when the AI is needed',
    await d.until(`/Sign in/.test(document.querySelector('.c-sheet footer')?.textContent)`),
  )
  await p.keyboard.press('Escape')
  await d.signIn('Kai').catch(() => {}) // on a phone the picture that says who's in is on another page
  await p.waitForTimeout(500)
  await open()
  await p.click('.ai-seg button:has-text("I write them")')
  await box.fill('Something about dogs instead\nthat nobody ever mentioned')
  await press()
  ok(
    'a script that isn’t what’s said is noticed',
    await d.until(`document.querySelector('.ai-err')?.textContent.includes('doesn’t match')`, 20000),
  )
  await box.fill('Welcome back to my channel!\nToday we look at cats')
  await style('Line by line')
  await d.shot('script-voice' + tag)
  await press()
  ok('the right one is placed', await gone(), await said())
  l = await texts()
  ok(
    'spelled as written, at the time it’s said',
    l.length === 2 &&
      l[0].text.text.replace(/\n/g, ' ') === 'Welcome back to my channel!' &&
      Math.abs(l[0].in - 1) < 0.1 &&
      Math.abs(l[1].in - 3.5) < 0.1,
    l.map(x => [x.text.text, x.in]),
  )
  const n = asked
  await p.evaluate('ea.undo()')
  await open()
  await p.click('.ai-seg button:has-text("I write them")')
  await box.fill(SCRIPT)
  await p.click('.ai-seg button:has-text("One after another")')
  await style('Karaoke')
  await press()
  await gone()
  l = await texts()
  ok('or without the voice, and without the AI', asked === n && join(l) === plain && l[0].text.lit.mode === 'fill', [asked, n])
  // ---- quick styles also change captions that are there
  await open()
  ok('styles for new scripts aren’t offered here', (await p.locator('.cap-styles button').count()) === 6)
  await style('Typed out')
  await press()
  await gone()
  ok(
    'a quick style changes them all',
    (await texts()).every(x => x.text.animIn === 'Typewriter' && !x.text.lit),
  )
  ok('nothing went wrong along the way', !L.errors.length, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
  for (const x of L.browser.contexts().flatMap(c => c.pages())) await x.screenshot({ path: '/tmp/shots/script-stuck.png' }).catch(() => {})
}
const bad = end()
await L.close()
process.exit(bad ? 1 : 0)
