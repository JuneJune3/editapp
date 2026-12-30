// The AI: signing in for it, credits, and that it comes with Plus once Plus is for sale. There's no way to put in a key of your own any more.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
try {
  const d = await L.device('Kai'),
    p = d.page,
    wait = (n: number) => p.waitForTimeout(n)
  await d.use('ui/platform.ts', (m: any) => m.setData('ai-key', { provider: 'openai', key: 'old', model: 'x' }))
  await p.reload()
  await p.waitForSelector('.home')
  await wait(400)
  ok('a key saved by an older version is forgotten', (await d.use('ui/platform.ts', (m: any) => m.getData('ai-key', 'gone'))) === 'gone')
  await p.click('button:has-text("16:9")')
  await p.click('button:has-text("Create")')
  await p.waitForSelector('.tl')
  const menu = async () => {
    await p.click('nav button:has-text("AI")')
    await p.click('.menu >> text=Find clips…')
    await wait(400)
  }
  await p.click('nav button:has-text("AI")')
  ok('the menu offers no other AI', !/Choose your AI/.test((await p.textContent('.menu'))!))
  await p.keyboard.press('Escape')
  await menu()
  const s = p.locator('.c-sheet')
  ok(
    'signed out, it asks you to sign in',
    /Find clips/.test((await s.textContent())!) &&
      (await s.locator('footer button:has-text("Sign in")').count()) === 1 &&
      !/key/i.test((await s.textContent())!),
    await s.textContent(),
  )
  await d.shot('ai-signin')
  await p.keyboard.press('Escape')
  const id = await d.signIn('Kai')
  const [f] = await Promise.all([p.waitForEvent('filechooser'), p.keyboard.press('Control+i')])
  await f.setFiles(['test-media/clip.mp4'])
  await p.waitForFunction('!window.ea.get().busy && Object.keys(window.ea.get().project.assets).length >= 1')
  await menu()
  ok('signed in, the finder opens', (await p.locator('.c-sheet:has-text("Find clips with AI")').count()) === 1)
  ok('with your video in it', (await p.locator('.ai-src button:has-text("clip.mp4")').count()) === 1)
  ok('and your credits', await d.until(`/30 AI credits left/.test(document.querySelector('.ai-credits')?.textContent)`))
  ok('nothing about other AIs', !/Change AI|Gemini|OpenAI/.test((await p.textContent('.c-sheet'))!))
  await d.shot('ai-finder')
  await p.keyboard.press('Escape')
  await sql(
    `insert into private.config (k, v) values ('plus_on', 'yes'), ('plus_cents', '599'), ('plus_week_cents', '299'), ('plus_year_cents', '4999') on conflict (k) do update set v = excluded.v`,
  )
  await sql('update public.credits set day = day - 1')
  await d.use('account/plus.ts', (m: any) => m.loadPlus())
  await d.use('ai/builtin.ts', (m: any) => m.refreshCredits())
  for (const [name, run] of [
    ['Find clips', menu],
    ...(['Edit by typing', 'Opening line', 'Lyric video', 'Emojis and zooms'] as const).map(
      n =>
        [
          n,
          () =>
            d.use(
              'ai/Tools.tsx',
              (m: any, x: string) => m.openTools(x),
              ({ 'Edit by typing': 'type', 'Opening line': 'hook', 'Lyric video': 'lyrics', 'Emojis and zooms': 'moments' } as const)[n],
            ),
        ] as const,
    ),
  ] as [string, () => Promise<unknown>][]) {
    await run()
    const t = await p.waitForSelector('.plus-err', { timeout: 5000 }).then(
      () => p.textContent('.c-sheet:has(.plus-err) h2'),
      () => '',
    )
    ok(`for sale: ${name} needs Plus`, t === `${name} needs Plus`, t)
    await p.keyboard.press('Escape')
    await wait(250)
  }
  await sql('update public.credits set earned = 7 where person = $1', [id])
  await d.use('ai/builtin.ts', (m: any) => m.refreshCredits())
  await menu()
  ok('earned credits open it without Plus', (await p.locator('.c-sheet:has-text("Find clips with AI")').count()) === 1)
  ok(
    'and say what they are',
    /7 AI credits left · 7 earned/.test((await p.textContent('.ai-credits'))!),
    await p.textContent('.ai-credits'),
  )
  await p.keyboard.press('Escape')
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e instanceof Error ? e.stack : e)
}
await L.close()
process.exit(end() ? 1 : 0)
