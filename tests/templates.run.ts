// The templates page: ready-made ones without an account or a connection, filling them, changing the words, and one more time on a phone.
import { mkdirSync, readFileSync } from 'fs'
import { open } from './browser'
import { checker } from './stack/lab'
mkdirSync('test-out', { recursive: true })
const { ok, end } = checker(),
  errors: string[] = []
const file = (f: string) => ({ n: f.split('/').pop()!, b: readFileSync(f).toString('base64') })
async function go(phone: boolean) {
  const { page, close } = await open(
    phone ? 'index.html?mobile' : 'index.html?pro',
    phone ? { width: 390, height: 844 } : { width: 1400, height: 900 },
    phone,
  )
  page.on('pageerror', e => errors.push(e.message))
  const wait = (n: number) => page.waitForTimeout(n),
    count = (q: string) => page.locator(q).count(),
    sh = (n: string) => page.screenshot({ path: `/tmp/shots/tpl-${phone ? 'm-' : ''}${n}.png` }),
    until = (js: string, ms = 30000) =>
      page.waitForFunction(js, undefined, { timeout: ms }).then(
        () => true,
        () => false,
      )
  const comp = () => page.evaluate(`JSON.parse(JSON.stringify(ea.get().project.comps[ea.get().project.order[0]]))`) as Promise<any>
  await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
  await page.waitForSelector(phone ? '.m-home' : '.home')
  await page.waitForSelector('.tg-row .tg-card')
  ok('templates are right there on the home screen', (await count('.tg-row .tg-card')) >= 8)
  await page.click(phone ? '.m-nav button:has-text("Templates")' : '.home button:has-text("Templates")')
  await page.waitForSelector('.tg-grid .tg-card:not(.tg-ghost)')
  await wait(1200)
  const all = await count('.tg-grid .tg-card:not(.tg-ghost)')
  ok('the page has all of them', all >= 20, all)
  await sh('page')
  ok(
    'only a few move at a time',
    ((await page.evaluate(`[...document.querySelectorAll('.tg video, .tg-row video')].filter(v => !v.paused).length`)) as number) <=
      (phone ? 4 : 10),
  )
  await page.click('.tg-cats button:has-text("Photos")')
  await wait(200)
  const some = await count('.tg-grid .tg-card:not(.tg-ghost)')
  ok('a kind shows only its own', some >= 3 && some < all, some)
  await page.fill('.tg-find input', 'birthday')
  await wait(400)
  ok('search looks at everything', (await count('.tg-grid .tg-card:has-text("Happy birthday")')) === 1)
  await page.fill('.tg-find input', 'zzzz')
  await wait(400)
  ok('and says when nothing fits', (await count('.tg-none')) === 1)
  await page.click('text=Clear the search')
  await wait(200)
  ok('clearing brings them back', (await count('.tg-grid .tg-card:not(.tg-ghost)')) >= 3)
  await page.click('.tg-cats button:text-is("All")')
  await page.click('.tg-make')
  await wait(400)
  ok('making one starts with picking an edit', (await count('.tp-sheet:has-text("make one first")')) === 1)
  await page.keyboard.press('Escape')
  await wait(200)
  ok('closing that goes back to the page', (await count('.tg')) === 1 && (await count('.tp-sheet')) === 0)
  // ---- several together
  await page.click('.tg-sev')
  for (const n of ['Velocity', 'Quiet quote', 'Photo dump'])
    await page.click(`.tg-grid .tg-card:has(b:text-is("${n}"))`).catch(() => ok('there is a ' + n, false))
  await page.click('.tg-grid .tg-card:has(b:text-is("Photo dump"))')
  await page.click('.tg-grid .tg-card:has(b:text-is("Velocity"))')
  await page.click('.tg-grid .tg-card:has(b:text-is("Velocity"))')
  await wait(200)
  await sh('several')
  ok(
    'they’re numbered in the order they were tapped',
    (await page.textContent('.tg-many b')) === 'Quiet quote, then Velocity',
    await page.textContent('.tg-many b'),
  )
  await page.click('.tg-many .pri')
  await page.click('text=Don’t save', { timeout: 1500 }).catch(() => {})
  await page.waitForSelector('.tp-slots')
  await wait(500)
  await sh('several-fill')
  const J = await comp()
  ok(
    'two templates make one edit, one after the other',
    J.layers.length === 2 &&
      J.layers[0].name === 'Quiet quote' &&
      Math.abs(J.layers[1].in - J.layers[0].out) < 1e-6 &&
      Math.abs(J.dur - J.layers[1].out) < 1e-6,
    J.layers.map((l: any) => [l.name, l.in, l.out]),
  )
  ok('with the words of each', (await count('.tg-words textarea')) >= 1)
  await page.locator('.tg-words textarea').first().fill('Joined up')
  ok(
    'that can be changed',
    await page.evaluate(`Object.values(ea.get().project.comps).some(c => c.layers.some(l => l.text?.text === 'Joined up'))`),
  )
  await page.click('.tp-sheet header .x')
  await wait(600)
  await sh('several-edit')
  await page.evaluate(`import('/src/templates/Templates.tsx').then(m => m.openTemplates())`)
  await page.waitForSelector('.tg-grid .tg-card:not(.tg-ghost)')
  await wait(200)
  // ---- use one, with no account and no connection
  await page.context().setOffline(true)
  await wait(200)
  await page.click('.tg-grid .tg-card:has-text("Quiet quote")')
  await wait(400)
  await sh('one')
  await page.click('footer button:has-text("Use template")')
  ok('it opens without a connection', await until(`document.querySelector('.tp-slots')`))
  await page.context().setOffline(false)
  ok('and the page is out of the way', (await count('.tg')) === 0)
  await page.click('footer button:has-text("Later")')
  await wait(900)
  ok('an empty spot isn’t called a missing file', (await count('.lostbar, .m-lost')) === 0)
  await sh('empty')
  await page.click('.tg-left')
  ok('and one tap brings the list back', (await count('.tp-slots')) === 1)
  let c = await comp()
  ok('with the words in boxes to change', (await count('.tg-words textarea')) === c.layers.filter((l: any) => l.type === 'text').length)
  await page.locator('.tg-words textarea').first().fill('Long nights\nmake the best\nedits.')
  c = await comp()
  const T = c.layers.find((l: any) => l.text?.text.startsWith('Long nights'))
  ok('new words land in the edit', !!T)
  ok(
    'and the colored word stays colored',
    T?.text.marks?.[0] && T.text.text.slice(T.text.marks[0].a, T.text.marks[0].b) === 'best',
    T?.text.marks,
  )
  await sh('fill')
  const put = async (files: string[], how: string) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(how)])
    await fc.setFiles(files)
  }
  await put(['test-media/subject.mp4'], '.tp-slots button:has-text("Clip 1")')
  ok('one spot, one clip', await until(`document.querySelectorAll('.tp-slots button.done').length === 1`))
  c = await comp()
  const v = c.layers.find((l: any) => l.type === 'video')
  ok('a clip that’s too short is slowed to fill its time', v.out === 7 && v.p.speed.v < 50, [v.out, v.p.speed])
  await page.click('footer button:has-text("Watch it")')
  ok('and it plays', await until(`ea.get().playing`, 4000))
  await page.evaluate(
    `ea.get().playing && document.querySelector('${phone ? '.m-tr .play' : '[aria-label^="Pause"], [title^="Pause"]'}')?.click()`,
  )
  // ---- all at once
  await page.evaluate(`import('/src/templates/Templates.tsx').then(m => m.openTemplates())`)
  await page.waitForSelector('.tg-grid .tg-card:not(.tg-ghost)')
  await page.click('.tg-grid .tg-card:has-text("Now playing")')
  await page.click('footer button:has-text("Use template")')
  await page.click('text=Don’t save', { timeout: 1500 }).catch(() => {})
  await page.waitForSelector('.tp-slots')
  ok('a song is offered but not required', (await count('.tp-slots button:has-text("(if you like)")')) === 1)
  await page.click('.tp-sheet header .x')
  const filled = (await page.evaluate(
    async (fs: any) => {
      const A: any = await import('/src/templates/api.ts' as any),
        S: any = await import('/src/templates/starters.ts' as any),
        W = window as any,
        F = fs.map(
          (f: any) =>
            new File([Uint8Array.from(atob(f.b), ch => ch.charCodeAt(0))], f.n, {
              type: f.n.endsWith('png') ? 'image/png' : f.n.endsWith('wav') ? 'audio/wav' : 'video/mp4',
            }),
        ),
        p = S.starterDoc('s-dump')
      W.ea.loadProject(p, null)
      A.useFill.setState({ open: false, slots: Object.keys(p.assets) })
      const n = await A.fillAll(F)
      const q = W.ea.get().project
      return {
        n,
        left: Object.values(q.assets).filter((a: any) => a.bytes === 0).length,
        files: Object.keys(q.assets).length,
        kinds: [...new Set(Object.values(q.comps).flatMap((c: any) => c.layers.filter((l: any) => l.asset).map((l: any) => l.type)))],
      }
    },
    [file('test-media/subject.mp4'), file('/tmp/face/figure.png')],
  )) as any
  ok('two files fill eight spots, each brought in once', filled.n === 8 && filled.left === 0 && filled.files === 2, filled)
  ok('photos and videos both work in any spot', filled.kinds.length === 2, filled.kinds)
  // ---- every one of them draws something at every part of it, with real media in
  if (!phone) {
    const blank = (await page.evaluate(async (f: any) => {
      const A: any = await import('/src/templates/api.ts' as any),
        S: any = await import('/src/templates/starters.ts' as any),
        { Renderer }: any = await import('/src/engine/renderer.ts' as any),
        W = window as any,
        F = new File([Uint8Array.from(atob(f.b), ch => ch.charCodeAt(0))], f.n, { type: 'image/png' }),
        cv = new OffscreenCanvas(16, 16),
        r = new Renderer(cv, 512),
        out: string[] = []
      for (const s of S.STARTERS) {
        const p = S.starterDoc(s.id)
        W.ea.loadProject(p, null)
        A.useFill.setState({ open: false, slots: Object.keys(p.assets) })
        await A.fillAll([F])
        const q = W.ea.get().project
        for (const k of [0.12, 0.5, 0.93]) {
          await r.render(q, q.order[0], s.dur * k, { scale: 160 / s.w, samples: 1 })
          const g = new OffscreenCanvas(40, 40).getContext('2d')!
          g.drawImage(cv, 0, 0, 40, 40)
          const d = g.getImageData(0, 0, 40, 40).data
          let lo = 255,
            hi = 0
          for (let i = 0; i < d.length; i += 4) {
            const y = (d[i] + d[i + 1] + d[i + 2]) / 3
            lo = Math.min(lo, y)
            hi = Math.max(hi, y)
          }
          if (hi - lo < 24) out.push(`${s.id} at ${k}`)
        }
      }
      return out
    }, file('/tmp/face/figure.png'))) as string[]
    ok('all of them draw a picture from start to end', !blank.length, blank)
  }
  // ---- make one of your own, without an account or a connection, and use it
  await page.evaluate(
    async (fs: any) => {
      const W = window as any,
        F: any = await import('/src/core/factory.ts' as any),
        L: any = await import('/src/ui/library.ts' as any),
        A: any = await import('/src/core/textmarks.ts' as any)
      void A
      L.openNew(F.mkProject('Beach day', { name: 'Beach day', w: 540, h: 960, dur: 3, work: [0, 3] }))
      await W.ea.importMedia(
        fs.map(
          (f: any) =>
            new File([Uint8Array.from(atob(f.b), ch => ch.charCodeAt(0))], f.n, { type: f.n.endsWith('wav') ? 'audio/wav' : 'video/mp4' }),
        ),
        true,
      )
      for (const t of ['Summer', 'with friends', 'by June']) {
        W.ea.newLayer('text')
        W.ea.editComp('w', (c: any) => {
          const l = c.layers.find((x: any) => x.text?.text === 'Your text')
          l.text.text = t
        })
      }
      W.ea.editComp('x', (c: any) => {
        c.dur = 3
        c.work = [0, 3]
        for (const q of c.layers) q.out = Math.min(q.out, 3)
      })
      await L.flush()
      W.ea.set({ view: 'home', sel: [] })
    },
    [file('tests/media/clip.mp4'), file('tests/media/beat.wav')],
  )
  await page.waitForSelector(phone ? '.m-home' : '.home')
  await page.context().setOffline(true)
  await wait(300)
  await page.evaluate(`import('/src/templates/Templates.tsx').then(m => m.openTemplates())`)
  await page.click('.tg-make')
  await page.waitForSelector('.mk-pick button')
  await wait(300)
  await sh('make-pick')
  await page.click('.mk-pick button:has-text("Beach day")')
  ok('picking an edit goes straight on', await until(`document.querySelector('#tp-name')?.value === 'Beach day'`))
  await wait(300)
  await sh('make')
  await page.fill('#tp-name', 'My beach')
  await page.fill('.mk-more input[aria-label="What goes in Clip 1"]', 'The sea')
  await page.click('.mk-more label:has-text("by June")')
  ok('it says how many words can change', (await page.textContent('.mk-more:has(input[type=checkbox]) summary'))!.includes('2 of 3'))
  await page.click('.mk-show')
  await page.locator('.tp-sheet .c-body').evaluate(e => e.scrollTo(0, 9999))
  await wait(200)
  await sh('make-2')
  await page.click('text=Keep it for myself')
  ok(
    'it’s kept, with no connection and no account',
    await until(
      `document.querySelector('.tv-on h2')?.textContent === 'My beach' && document.querySelector('.tv-on .tp-by')?.textContent.includes('Only on this device')`,
      60000,
    ),
  )
  await wait(400)
  await sh('mine')
  const tint = await page.evaluate(async () => {
    const s = (document.querySelector('.tv-on .tv-clip img') as HTMLImageElement)?.src
    if (!s) return null
    const i = await createImageBitmap(await (await fetch(s)).blob()),
      c = new OffscreenCanvas(i.width, i.height),
      x = c.getContext('2d')!
    x.drawImage(i, 0, 0)
    let most = 0
    const d = x.getImageData(0, 0, i.width, Math.round(i.height * 0.3)).data
    for (let k = 0; k < d.length; k += 4) most = Math.max(most, Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]))
    return most
  })
  ok('the cover has no trace of the clips when they’re not to be shown', tint !== null && tint < 90, tint)
  ok('nothing offers to send it anywhere', (await count('.tv-on [aria-label="Share"]')) === 0)
  await page.click('.tv-x')
  await page.click('.tg-cats button:has-text("Yours")')
  await page.waitForSelector('.tg-card:has-text("My beach")')
  await wait(200)
  await sh('yours')
  await page.click('.tg-card:has-text("My beach")')
  await page.click('footer button:has-text("Use template")')
  await page.waitForSelector('.tp-slots')
  await wait(300)
  await sh('mine-fill')
  const spots = await page.locator('.tp-slots .nm').allTextContents(),
    said = await page.locator('.tg-words textarea').evaluateAll(l => l.map(x => (x as HTMLTextAreaElement).value))
  ok(
    'the spots have their names, and only the chosen words can change',
    spots[0] === 'The sea' && spots.length === 2 && said.length === 2 && !said.includes('by June'),
    { spots, said },
  )
  c = await comp()
  ok(
    'the rest is still in the edit',
    c.layers.some((l: any) => l.text?.text === 'by June' && l.fixed) &&
      (await page.evaluate(`Object.values(ea.get().project.assets).every(a => a.bytes === 0 && !a.path) && !ea.get().project.from`)),
  )
  await page.click('.tp-sheet header .x')
  await page.context().setOffline(false)
  await page.evaluate(`import('/src/templates/Templates.tsx').then(m => m.openTemplates())`)
  await page.click('.tg-cats button:has-text("Yours")')
  await page.click('.tg-card:has-text("My beach")')
  await page.click('.tv-on [aria-label="More"]')
  await page.click('.menu >> text=Delete')
  ok(
    'it can be deleted, and the empty list goes away',
    await until(
      `document.querySelector('.tg') && ![...document.querySelectorAll('.tg-cats button')].some(b => b.textContent === 'Yours')`,
      8000,
    ),
  )
  await page.keyboard.press('Escape')
  await wait(200)
  await page.evaluate(`location.hash = '#t=s-velocity'`)
  ok('a link opens a ready-made one', await until(`document.querySelector('.tv-on h2')?.textContent === 'Velocity'`))
  await close()
}
try {
  await go(false)
  await go(true)
  ok('no errors along the way', !errors.length, errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).message.slice(0, 900))
}
process.exit(end() ? 1 : 0)
