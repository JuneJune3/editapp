// Auto captions with looks, effects and text options, and coloring some of the words, on a computer and a phone.
import { checker, lab, type Device } from './stack/lab'
import { shopfront } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  secret = (await L.back.pool.query(`select v from private.config where k = 'worker_secret'`)).rows[0].v,
  S = await shopfront({ supa: L.back.url, secret })
const SAID = 'So this is the best trick you will ever see today and it is absolutely unbelievable extraordinarily',
  words = SAID.split(' ').map((word, i) => ({ start: 0.3 + i * 0.45, end: 0.3 + i * 0.45 + 0.36, word }))
S.env.AI = { run: async () => ({ text: SAID, segments: [{ start: 0.3, end: 8.2, text: SAID, words }] }) }
const comp = (d: Device) => d.page.evaluate(`JSON.parse(JSON.stringify(ea.get().project.comps[ea.get().comp]))`) as Promise<any>
const texts = async (d: Device) => (await comp(d)).layers.filter((l: any) => l.type === 'text').sort((a: any, b: any) => a.in - b.in)
/** The colors in the frame at a moment, as the export would draw it: how much of the picture is close to each. */
const seen = (d: Device, t: number, want: number[][]) =>
  d.page.evaluate(
    async ({ t, want }: any) => {
      const { Renderer }: any = await import('/src/engine/renderer.ts' as any),
        W = window as any,
        p = W.ea.get().project,
        id = W.ea.get().comp,
        k = p.comps[id]
      W.eye ??= (() => {
        const cv = new OffscreenCanvas(16, 16)
        return { cv, r: new Renderer(cv, 4096) }
      })()
      await W.eye.r.render(p, id, t, { scale: 0.5, samples: 1 })
      const w = Math.round(k.w / 2),
        h = Math.round(k.h / 2),
        g = new OffscreenCanvas(w, h).getContext('2d')!
      g.drawImage(W.eye.cv, 0, 0)
      const q = g.getImageData(0, 0, w, h).data
      return want.map((c: number[]) => {
        let n = 0
        for (let i = 0; i < q.length; i += 4)
          if (Math.abs(q[i] - c[0] * 255) + Math.abs(q[i + 1] - c[1] * 255) + Math.abs(q[i + 2] - c[2] * 255) < 60) n++
        return n
      })
    },
    { t, want },
  ) as Promise<number[]>
async function go(d: Device, phone: boolean) {
  const page = d.page,
    tag = phone ? 'cap-m-' : 'cap-',
    sh = (n: string) => d.shot(tag + n),
    err = () => page.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`),
    gone = () => d.until(`!document.querySelector('.ai-tools')`, 40000)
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
  const tool = async () => {
    await page.keyboard.press('Escape')
    await page.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('captions'))`)
    await page.waitForSelector('.cap-tabs')
    await page.waitForTimeout(400)
  }
  const tab = async (n: string) => {
      await page.click(`.cap-tabs button:has-text("${n}")`)
      await page.waitForTimeout(500)
    },
    press = (t: string) => page.click(`.ai-tools footer button:has-text("${t}")`)
  await d.signIn(phone ? 'June on a phone' : 'June', phone ? 'phone@test.invalid' : undefined)
  await page.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      Lb: any = await import('/src/ui/library.ts' as any)
    Lb.openNew(F.mkProject('Captions', { w: 1080, h: 1920, dur: 9 }))
  })
  await page.waitForTimeout(400)
  {
    const b64 = (await import('node:fs')).readFileSync('tests/media/talk.mp4').toString('base64')
    await page.evaluate(async (b: string) => {
      const ea = (window as any).ea,
        ids = await ea.importMedia([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'talk.mp4', { type: 'video/mp4' })])
      ea.placeAssets(ids, 0)
      ea.set({ sel: [], time: 0 })
    }, b64)
    await d.until('!ea.get().busy')
  }
  // ---- choosing a look, effects and text options
  if (phone) {
    await page.click('.m-tools button:has-text("Captions")')
    await page.waitForSelector('.cap-tabs')
  } else await tool()
  ok('captions open with looks to pick from', (await page.locator('.cap-looks .tp-tile').count()) >= 6)
  await sh('looks')
  await page.click('.tp-cats button:has-text("Neon")')
  await page.click('.cap-looks .tp-tile[title="Hot"]')
  ok('a look can be picked', (await page.locator('.cap-looks .tp-tile.on').getAttribute('title')) === 'Hot')
  await page.click('.tp-cats button:has-text("Social")')
  await page.click('.cap-looks .tp-tile[title="Caption"]')
  await tab('Effects')
  await page.click('.ai-seg button:has-text("Fill up")')
  await page.click('.hues button[aria-label="Color 2"]')
  await page.click('.cap-pills button:has-text("Slide")')
  await sh('fx')
  await tab('Text')
  await page.click('.cap-fonts button:has-text("Poppins")')
  await page.check('text=Box behind')
  await sh('text')
  await tab('Layout')
  await page.click('.ai-seg button:has-text("5")')
  await page.click('.ai-seg button:has-text("Middle")')
  await sh('place')
  await press('Add captions')
  ok('captions are made', await gone(), await err())
  let c = await texts(d)
  ok(
    'five words at a time at most',
    c.length >= 3 && c.every((l: any) => l.text.text.split(/\s+/).length <= 5),
    c.map((l: any) => l.text.text),
  )
  ok(
    'with everything that was chosen',
    c.every(
      (l: any) =>
        l.cap &&
        l.text.font === 'Poppins' &&
        l.text.plate?.o === 65 &&
        l.text.animIn === 'Slide' &&
        l.text.lit?.mode === 'fill' &&
        l.p.pos.v[1] === 960 &&
        l.text.words.length === l.text.text.split(/\s+/).length,
    ),
    c[0],
  )
  const wide = (await d.use('engine/raster.ts', (m, _a, ea) => {
    const k = ea.get().project.comps[ea.get().comp]
    return k.layers.filter((l: any) => l.type === 'text').map((l: any) => m.layoutText(l, k, 0.5).w / k.w)
  })) as number[]
  ok(
    'and none of them runs off the picture',
    wide.every(w => w <= 0.905),
    wide,
  )
  ok(
    'wide ones take two lines',
    c.some((l: any) => l.text.text.includes('\n')),
    c.map((l: any) => l.text.text),
  )
  const mid = c[1],
    T = mid.text.words[1][0] + mid.start + 0.3,
    lit = mid.text.lit.color
  ok('words said so far are lit in the picture', (await seen(d, T, [lit]))[0] > 200, await seen(d, T, [lit]))
  await page.evaluate(`ea.set({ time: ${T}, sel: [] })`)
  await page.waitForTimeout(900)
  await sh('made')
  // ---- changing them all afterwards
  await tool()
  ok('it offers to change the ones that are there', (await page.locator('.ai-tools footer button:has-text("Change all")').count()) === 1)
  await page.click('.tp-cats button:has-text("Social")')
  await page.click('.cap-looks .tp-tile[title="Tape"]')
  await tab('Effects')
  await page.click('.ai-seg button:has-text("Nothing")')
  await page.check('text=Color the most important')
  await page.click('.hues button[aria-label="Color 5"]')
  await sh('change')
  await press('Change all')
  await gone()
  const was = c.map((l: any) => [l.text.text.replace(/\s+/g, ' '), l.in, l.out])
  c = await texts(d)
  ok(
    'the words and the timing stay',
    JSON.stringify(c.map((l: any) => [l.text.text.replace(/\s+/g, ' '), l.in, l.out])) === JSON.stringify(was),
  )
  ok(
    'the look is new',
    c.every((l: any) => l.text.font === 'Archivo Black' && l.text.plate.o === 100 && !l.text.lit),
  )
  ok(
    'the word that matters has a color',
    c.some((l: any) => l.text.marks?.length === 1),
    c.map((l: any) => l.text.marks),
  )
  const key = c.find((l: any) => l.text.marks),
    K = Math.min(key.out - 0.05, key.in + 0.5),
    [mark, tape] = await seen(d, K, [key.text.marks[0].c, [1, 0.851, 0.149]])
  ok('both are in the picture', mark > 100 && tape > 1500, { mark, tape })
  await page.evaluate(`ea.set({ time: ${K}, sel: [] })`)
  await page.waitForTimeout(800)
  await sh('changed')
  // ---- one caption: color a word by selecting it, then the same look for all
  await page.evaluate(`ea.set({ sel: ['${c[0].id}'], time: ${c[0].in + 0.3} })`)
  if (phone) await page.click('.m-tools button:has-text("Text"), .m-tools button:has-text("Edit")')
  else await page.click('text=Layer controls')
  await page.waitForSelector('#textbox')
  const box = page.locator('#textbox'),
    say: string = c[0].text.text,
    w = say.match(/\S+/)![0]
  await box.click()
  await box.evaluate((t: HTMLTextAreaElement, n: number) => {
    t.focus()
    t.setSelectionRange(0, n)
  }, w.length)
  await page.waitForSelector('.wc-c')
  await page.click('.wc-c .wc-s >> nth=3')
  await page.waitForTimeout(250)
  await sh('word')
  let one = (await texts(d))[0]
  ok(
    'the selected word has its own color',
    one.text.marks.some((m: any) => m.a === 0 && m.b === w.length),
    one.text.marks,
  )
  await box.press('Home')
  await box.evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(0, 0))
  await page.keyboard.type('Wow ')
  one = (await texts(d))[0]
  ok(
    'typing in front of it moves the color along',
    one.text.text.startsWith('Wow ') && one.text.marks.some((m: any) => m.a === 4 && m.b === 4 + w.length),
    [one.text.text, one.text.marks],
  )
  await page.click(`.wc-w button:text-is("${w}")`)
  await page.click('.wc-b:has-text("Same as the rest")')
  one = (await texts(d))[0]
  ok('and it can go back', !(one.text.marks ?? []).some((m: any) => m.a <= 4 && m.b > 4), one.text.marks)
  await page.evaluate(`ea.undo()`)
  ok(
    'undo brings it back',
    (await texts(d))[0].text.marks.some((m: any) => m.a === 4),
  )
  await page.evaluate(`ea.editLayers('x', ['${c[0].id}'], l => { l.text.font = 'Pacifico' })`)
  await page.click('text=Same look for all captions')
  c = await texts(d)
  ok(
    'one caption’s look goes to all of them',
    c.every((l: any) => l.text.font === 'Pacifico'),
  )
  ok('but not its words', new Set(c.map((l: any) => l.text.text)).size === c.length)
  await sh('end')
}
try {
  const pc = await L.device('PC')
  await go(pc, false)
  await pc.cx.close()
  const ph = await L.device('phone', { phone: true })
  await go(ph, true)
  ok('nothing went wrong along the way', !L.errors.length, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack ?? String(e))
  for (const p of L.browser.contexts().flatMap(c => c.pages())) await p.screenshot({ path: '/tmp/shots/cap-stuck.png' }).catch(() => {})
}
const bad = end()
await L.close()
process.exit(bad ? 1 : 0)
