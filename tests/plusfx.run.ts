// Plus effects: who gets them, what happens when someone reaches for one without Plus, and every way round it we could think of.
// How the real ones are drawn isn't in this repository, so this uses a stand-in that paints things green.
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { gzipSync } from 'zlib'
import { checker, lab } from './stack/lab'
import { shopfront } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const secret = (await sql(`select v from private.config where k = 'worker_secret'`))[0].v,
  S = await shopfront({ supa: L.back.url, secret })
const green = { s: [{ f: 'void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(0.,c.a,0.,c.a); }' }] }
const packed = (v: number, fx: object) =>
    gzipSync(JSON.stringify({ v, lib: '', fx, text: { Slam: { sc: [-2, 0, 'out'], a: 2 } } })).toString('base64'),
  body = packed(1, { 'x-shatter': green, 'x-aura': green }),
  sha = (s: string) => createHash('sha256').update(s).digest('hex')
const net = (d: any) =>
  d.cx.route(S.HOME + '/**', async (r: any) => {
    const q = r.request()
    if (q.method() === 'OPTIONS')
      return r.fulfill({
        status: 204,
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
      })
    const a = await S.call(q.url(), { method: q.method(), headers: q.headers(), body: q.postData() ?? undefined })
    await r.fulfill({
      status: a.status,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: await a.text(),
    })
  })
/** A project with one white box, and what colour the middle of its picture is. */
const project = (d: any) =>
  d.page.evaluate(
    `Promise.all([import('/src/core/factory.ts'), import('/src/ui/library.ts')]).then(([F, L]) => { const p = F.mkProject('Test', { name: 'Main', w: 640, h: 360, fps: 30, dur: 4 }), c = p.comps[p.order[0]], box = (i, a, b) => { const l = F.mkLayer('solid', c, { name: 'Box ' + i, in: a, start: a, out: b }); l.p.fill = { v: [1, 1, 1] }; return l }; c.layers = [box(1, 0, 2), box(2, 2, 4), Object.assign(F.mkLayer('text', c, { name: 'Words', in: 0, start: 0, out: 4 }), {})]; L.openNew(p); window.ea.set({ sel: [c.layers[0].id] }); return c.layers.map(l => l.id) })`,
  ) as Promise<string[]>
const pixel = (d: any, t = 0.5) =>
  d.page.evaluate(
    `Promise.all([import('/src/engine/renderer.ts')]).then(async ([R]) => { const cv = new OffscreenCanvas(8, 8), r = new R.Renderer(cv, 640), s = window.ea.get(); await r.render(s.project, s.comp, ${t}, { scale: .25, samples: 1 }); const k = new OffscreenCanvas(cv.width, cv.height), x = k.getContext('2d'); x.drawImage(cv, 0, 0); return [...x.getImageData(20, 20, 1, 1).data].slice(0, 3).join() })`,
  ) as Promise<string>
const plusBits = (d: any) =>
  d.run((ea: any) => {
    const c = Object.values(ea.get().project.comps) as any[]
    return c
      .flatMap(x => x.layers)
      .flatMap((l: any) => [...l.effects.map((e: any) => e.type).filter((t: string) => t.startsWith('x-')), l.text?.animIn])
      .filter((x: string) => x && x !== 'None')
      .join()
  }) as Promise<string>
const sheet = async (d: any) => {
  const s = d.page.locator('.c-sheet:has(.plus-err)')
  if (
    !(await s.waitFor({ timeout: 4000 }).then(
      () => true,
      () => false,
    ))
  )
    return ''
  const t = `${await s.locator('h2').textContent()} | ${await s.locator('.plus-err').textContent()}`
  await d.page.keyboard.press('Escape')
  await s.waitFor({ state: 'detached' })
  return t
}
const state = (d: any) => d.use('plus/pack.ts', (m: any) => m.usePlusState.getState().s) as Promise<string>
try {
  await sql(`update private.config set v = '0' where k = 'plus_trial_days'`) /* the free trial has a test of its own */
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true }),
    n = await L.device('Nobody')
  for (const d of [a, b, n]) await net(d)
  const aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    bid = await b.signIn('Kai')
  // ---- nothing to find in what everyone gets ----
  ok(
    'the app has the names, not how they’re drawn',
    !/void main|textureLod|gl_FragCoord/.test(
      ['list', 'run', 'pack', 'gate', 'ready'].map(f => readFileSync(`src/plus/${f}.ts`, 'utf8')).join(),
    ),
  )
  const asks = (id: string | null, q: string, v: unknown[] = []) =>
    L.back
      .asPerson(id, x => x.query(q, v))
      .then(
        r => JSON.stringify(r.rows),
        e => 'no: ' + e.message,
      )
  await sql('insert into private.plus_pack (fmt, body, sha) values (1, $1, $2)', [body, sha(body)])
  ok(
    'the server doesn’t hand them to someone without Plus',
    /no: That’s part of EditApp Plus/.test(await asks(bid, 'select public.plus_pack(1)')),
    await asks(bid, 'select public.plus_pack(1)'),
  )
  ok('or without an account', /^no: /.test(await asks(null, 'select public.plus_pack(1)')))
  ok('and the place they’re kept can’t be read', /^no: /.test(await asks(bid, 'select * from private.plus_pack')))
  // ---- without Plus: an error the moment you try ----
  for (const d of [n, a, b]) await project(d)
  await n.page.waitForSelector('.lib')
  await n.page.dblclick('.lib .lt:has-text("Shatter")')
  const said = await n.page.waitForSelector('.c-sheet .plus-err').then(async () => {
    await n.until(`/on sale yet/.test(document.querySelector('.c-sheet').textContent)`)
    return n.page.textContent('.c-sheet')
  })
  await n.shot('plusfx-error')
  ok(
    'tapping one says it needs Plus',
    /Shatter needs Plus/.test(said!) && /can’t use the effect Shatter without EditApp Plus/.test(said!) && /isn’t on sale yet/.test(said!),
    said,
  )
  await n.page.keyboard.press('Escape')
  ok('and nothing was added', (await plusBits(n)) === '')
  const kinds: [string, string][] = [
    ['an animation', `import('/src/core/presets.ts').then(P => window.ea.applyPreset(P.PRESETS.find(p => p.id === 'pp-build')))`],
    ['a transition', `import('/src/core/presets.ts').then(P => window.ea.applyTransition(P.TRANSITIONS.find(p => p.id === 'tp-shatter')))`],
    [
      'a transition on one cut',
      `import('/src/core/presets.ts').then(P => { const l = window.ea.comp().layers; window.ea.setTransition(l[0].id, l[1].id, P.TRANSITIONS.find(p => p.id === 'tp-page')) })`,
    ],
    [
      'a text look',
      `Promise.all([import('/src/core/textPresets.ts'), import('/src/ui/textfx.tsx')]).then(([T, X]) => X.applyTextPreset(T.TEXT_PRESETS.find(p => p.id === 'x-fire'), window.ea.comp().layers[2].id))`,
    ],
    [
      'a text animation, set directly',
      `Promise.resolve(window.ea.editLayers('Text', [window.ea.comp().layers[2].id], l => { l.text.animIn = 'Slam' }))`,
    ],
    [
      'an edit made behind the buttons',
      `import('/src/core/factory.ts').then(F => window.ea.editLayers('x', [window.ea.comp().layers[0].id], l => { l.effects.push(F.mkEffect('x-aura')) }))`,
    ],
    [
      'pasting layers from somewhere else',
      `import('/src/core/factory.ts').then(F => { const l = JSON.parse(JSON.stringify(window.ea.comp().layers[0])); l.effects = [F.mkEffect('x-aura')]; window.ea.set({ clip: { kind: 'layers', items: [l] } }); window.ea.paste() })`,
    ],
    [
      'pasting effects',
      `import('/src/core/factory.ts').then(F => { window.ea.set({ clip: { kind: 'fx', in: 0, items: [F.mkEffect('x-aura')] }, sel: [window.ea.comp().layers[0].id] }); window.ea.paste() })`,
    ],
    ['an effect dropped on the picture', `Promise.resolve(window.ea.addEffect('x-aura', [window.ea.comp().layers[0].id]))`],
  ]
  for (const [w, f] of kinds) {
    await n.page.evaluate(f)
    const s = await sheet(n)
    ok(`${w}: says no, adds nothing`, /needs Plus/.test(s) && (await plusBits(n)) === '', [s, await plusBits(n)])
  }
  await n.run((ea: any) => ea.addEffect('glow', [ea.comp().layers[0].id]))
  ok(
    'the effects that were always free still are',
    (await n.run((ea: any) => ea.comp().layers.some((l: any) => l.effects.some((e: any) => e.type === 'glow')))) &&
      !(await n.page.locator('.plus-err').count()),
  )
  const past = await n.run((ea: any) => ea.get().past.length)
  await n.run((ea: any) => ea.addEffect('x-aura'))
  await sheet(n)
  ok('a refused effect leaves no undo step', (await n.run((ea: any) => ea.get().past.length)) === past)
  // ---- the phone ----
  await b.page.evaluate(`import('/src/mobile/ops.ts').then(m => m.open('effects'))`)
  await b.page.waitForSelector('.m-grid')
  await b.page.tap('.m-chips button:has-text("Plus"), .chips button:has-text("Plus"), button:text-is("Plus")')
  await b.page.waitForSelector('.m-tile:has-text("Shatter")')
  await b.page.waitForTimeout(500)
  await b.shot('plusfx-tiles-m')
  await b.page.tap('.m-tile:has-text("Shatter")')
  await b.page.waitForSelector('.plus-err')
  await b.page.waitForTimeout(300)
  await b.shot('plusfx-error-m')
  ok('on the phone too, and nothing is added', (await plusBits(b)) === '')
  await b.page.keyboard.press('Escape')
  // ---- a fake key doesn't fit ----
  await n.use('plus/pack.ts', (m: any) => {
    m.usePlusState.setState({ s: 'on' })
  })
  await n.run((ea: any) => ea.addEffect('x-aura'))
  ok('telling the app you have Plus doesn’t give you Plus', (await plusBits(n)) === '' && (await pixel(n)) === '255,255,255')
  await n.page.keyboard.press('Escape')
  await n.use('plus/pack.ts', (m: any) => {
    m.usePlusState.setState({ s: 'no' })
  })
  // ---- a friend's project ----
  const put = (d: any) =>
    d.page.evaluate(
      `import('/src/core/factory.ts').then(F => { const s = window.ea.get(), p = JSON.parse(JSON.stringify(s.project)), l = p.comps[s.comp].layers[0]; p.id = 'friend' + Math.random(); l.effects = [F.mkEffect('x-shatter')]; window.ea.loadProject(p, null) })`,
    )
  await put(n)
  ok(
    'a project that uses one opens, and says why it doesn’t show',
    await n.until(`[...document.querySelectorAll('.toast')].some(t => /uses Shatter.*without EditApp Plus/.test(t.textContent))`, 12000),
  )
  ok('and it isn’t drawn', (await pixel(n)) === '255,255,255', await pixel(n))
  await n.page.evaluate(`window.ea.set({ sel: [window.ea.comp().layers[0].id], time: 1 })`)
  await n.page.evaluate(`window.ea.split ? window.ea.split() : window.ea.splitSel?.()`)
  ok('it can still be edited', !(await n.page.locator('.plus-err').count()) && /x-shatter/.test(await plusBits(n)))
  await n.page.evaluate(`window.ea.set({ sel: [window.ea.comp().layers[0].id], tab: 'fx' })`)
  await n.page.waitForTimeout(400)
  await n.shot('plusfx-notshown')
  ok('its settings say so', (await n.page.locator('.plus-off').count()) > 0)
  // ---- with Plus ----
  await sql(`select private.give_plus($1)`, [aid])
  await a.use('account/plus.ts', (m: any) => m.loadPlus())
  ok('getting Plus brings the effects', await a.until(`import('/src/plus/pack.ts').then(m => m.usePlusState.getState().s === 'on')`))
  await a.page.dblclick('.lib .lt:has-text("Shatter")')
  await a.page.waitForTimeout(300)
  ok('and they work', /x-shatter/.test(await plusBits(a)) && (await pixel(a)) === '0,255,0', [await plusBits(a), await pixel(a)])
  await a.shot('plusfx-on')
  ok('100 credits come with it', (await sql('select daily from public.credits where person = $1', [aid]))[0].daily === 100)
  const kept = (await a.page.evaluate(
    `import('/src/ui/platform.ts').then(async m => { const x = await m.idb('kv', 'readonly', s => s.get('plus-pack')), k = await m.idb('kv', 'readonly', s => s.get('plus-key')); let out = 'got it'; try { await crypto.subtle.exportKey('raw', k) } catch { out = 'no' } return { text: new TextDecoder('latin1').decode(x.data).slice(0, 400), out } })`,
  )) as any
  ok(
    'the copy on the device is locked, and its key can’t be taken out',
    !/void main|"fx"|H4sI/.test(kept.text) && kept.out === 'no',
    kept.out,
  )
  await a.page.reload()
  await a.page.waitForSelector('.home, .tl')
  ok('they’re there again after a restart', await a.until(`import('/src/plus/pack.ts').then(m => m.usePlusState.getState().s === 'on')`))
  // moving the copy to someone else's device or account
  const steal = (await a.page.evaluate(
    `import('/src/ui/platform.ts').then(async m => { const x = await m.idb('kv', 'readonly', s => s.get('plus-pack')); return [x.who, [...x.iv], [...new Uint8Array(x.data)]] })`,
  )) as any
  await b.page.evaluate(
    `import('/src/ui/platform.ts').then(async m => { const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await m.idb('kv', 'readwrite', s => s.put(k, 'plus-key')); await m.idb('kv', 'readwrite', s => s.put({ who: ${JSON.stringify(bid)}, iv: new Uint8Array(${JSON.stringify(steal[1])}), data: new Uint8Array(${JSON.stringify(steal[2])}).buffer }, 'plus-pack')) })`,
  )
  await b.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('someone else’s copy is no use', (await state(b)) === 'no')
  // ---- offline, and the clock ----
  const clock = (d: any, ms: number) =>
      d.page.evaluate(`(() => { const r = window.realNow ??= Date.now; Date.now = () => r() + ${ms} })()`),
    DAY = 86400e3
  await a.cx.setOffline(true)
  await clock(a, 3 * DAY)
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('three days without a connection is fine', (await state(a)) === 'on')
  await clock(a, 8 * DAY)
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('after a week it wants to hear from the server', (await state(a)) !== 'on', await state(a))
  await clock(a, -2 * DAY)
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('and turning the clock back doesn’t help', (await state(a)) !== 'on', await state(a))
  await clock(a, 0)
  await a.cx.setOffline(false)
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('it comes back with the connection', await a.until(`import('/src/plus/pack.ts').then(m => m.usePlusState.getState().s === 'on')`))
  // ---- a newer set of effects ----
  const two = packed(1, { 'x-shatter': { s: [{ f: 'void main(){ o=vec4(1.,0.,0.,1.); }' }] } })
  await sql('update private.plus_pack set body = $1, sha = $2', [two, sha(two)])
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  await project(a)
  await a.run((ea: any) => ea.addEffect('x-shatter'))
  ok('changed effects arrive by themselves', (await pixel(a)) === '255,0,0', await pixel(a))
  await sql('update private.plus_pack set sha = $1', ['0'.repeat(64)])
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('a damaged one is never used', (await pixel(a)) === '255,0,0')
  await sql('update private.plus_pack set sha = $1', [sha(two)])
  // ---- Plus ends ----
  await sql(`select private.give_plus($1, false)`, [aid])
  await a.use('plus/pack.ts', (m: any) => m.syncPlus(true))
  ok('when Plus ends the effects go', (await state(a)) === 'no' && (await pixel(a)) === '255,255,255', [await state(a), await pixel(a)])
  ok(
    'and the copy with them',
    (await a.page.evaluate(`import('/src/ui/platform.ts').then(m => m.idb('kv', 'readonly', s => s.get('plus-pack')))`)) === undefined,
  )
  // ---- the AI ----
  await b.use('ai/builtin.ts', (m: any) => m.refreshCredits())
  ok(
    'before Plus is for sale everyone has 30 credits a day',
    (await b.use('ai/builtin.ts', (m: any) => m.useCredits.getState().c.per_day)) === 30,
  )
  await a.use('account/plus.ts', (m: any) =>
    m.shop({ on: true, pk: 'pk_test_1234567890', cents: 599, week: 299, year: 4999, credits: 100 }),
  )
  await sql('update public.credits set day = day - 1')
  for (const x of [b]) {
    await x.use('account/plus.ts', (m: any) => m.loadPlus())
    await x.use('ai/builtin.ts', (m: any) => m.refreshCredits())
  }
  await b.page.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools())`)
  await b.page.waitForSelector('.ai-cards')
  await b.page.waitForTimeout(300)
  await b.shot('plusfx-ai-m')
  await b.page.tap('.ai-card:has-text("Auto captions")')
  await b.page.waitForSelector('.plus-plans')
  const t2 = (await b.page.textContent('.c-sheet:has(.plus-err)'))!
  await b.page.waitForTimeout(300)
  await b.shot('plusfx-buy-m')
  ok(
    'once it’s for sale the AI asks for Plus right away',
    /Auto captions needs Plus/.test(t2) && /\$2\.99/.test(t2) && /\$5\.99/.test(t2) && /\$49\.99/.test(t2) && /Save 30%/.test(t2),
    t2,
  )
  await b.page.keyboard.press('Escape')
  S.env.AI = { run: async () => ({ text: 'hi', segments: [], response: { hooks: ['a'] } }) }
  const tok = await b.page.evaluate(`import('/src/ai/builtin.ts').then(m => m.aiToken())`),
    ai = (path: string, init: RequestInit = {}) =>
      S.call(S.HOME + path, { method: 'POST', ...init, headers: { Authorization: `Bearer ${tok}`, ...(init.headers ?? {}) } })
  const r1 = await ai('/transcribe', { headers: { 'x-seconds': '1' }, body: 'A'.repeat(4000) }),
    r2 = await ai('/write', { body: JSON.stringify({ kind: 'hook', text: 'cats' }) })
  ok(
    'and the server says no too, whatever the app does',
    r1.status === 402 && r2.status === 402 && /part of EditApp Plus/.test(((await r2.json()) as any).error),
    [r1.status, r2.status],
  )
  await sql('update public.credits set earned = 5 where person = $1', [bid])
  const r3 = await ai('/transcribe', { headers: { 'x-seconds': '1' }, body: 'A'.repeat(4_900_000) })
  ok('credits people earned still work', r3.status === 200, await r3.text())
  ok(
    'two minutes of sound costs two credits, even when the app says one second',
    (await sql('select earned from public.credits where person = $1', [bid]))[0].earned === 3,
    await sql('select earned from public.credits where person = $1', [bid]),
  )
  await sql('update public.credits set earned = 0 where person = $1', [bid])
  ok('cutting out a background asks too', await b.use('account/plus.ts', (m: any) => m.needsPlus('Background removal')))
  await b.page.keyboard.press('Escape')
  ok(
    'people with Plus are never asked',
    !(await (async () => {
      await sql(`select private.give_plus($1)`, [aid])
      await a.use('account/plus.ts', (m: any) => m.loadPlus())
      return a.use('account/plus.ts', (m: any) => m.needsPlus('Background removal'))
    })()),
  )
  // ---- exporting without it ----
  await put(n)
  await n.page.waitForTimeout(400)
  await n.page.keyboard.press('Control+m')
  await n.page.waitForSelector('.modal')
  await n.page.click('.modal footer .pri')
  const ex = await n.page.waitForSelector('.c-sheet:has-text("won’t be in the video")', { timeout: 12000 }).then(
    e => e.textContent(),
    () => '',
  )
  await n.shot('plusfx-export')
  ok('exporting says what will be missing, and lets you go on', /Shatter/.test(ex ?? '') && /Export without them/.test(ex ?? ''), ex)
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e instanceof Error ? e.stack : e)
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await S.close()
await L.close()
process.exit(end() ? 1 : 0)
