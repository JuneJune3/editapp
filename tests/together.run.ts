// People finding each other and working together, on a computer and a phone, against a local copy of the backend:
// friends, texting, calling, lobbies, working without a connection, and one person on two devices.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  only = process.argv[2]
const doc = (d: any) =>
  d.run((ea: any) => {
    const sort = (x: any): any =>
      Array.isArray(x)
        ? x.map(sort)
        : x && typeof x === 'object'
          ? Object.fromEntries(
              Object.keys(x)
                .sort()
                .map(k => [k, sort(x[k])]),
            )
          : x
    return JSON.stringify(sort(JSON.parse(JSON.stringify(ea.get().project))))
  })
const same = async (a: any, b: any, ms = 6000) => {
  for (let t = 0; t < ms; t += 150) {
    if ((await doc(a)) === (await doc(b))) return true
    await a.page.waitForTimeout(150)
  }
  return false
}
try {
  const a = await L.device('June'),
    aid = await a.signIn('June Lee'),
    b = await L.device('Kai', { phone: true }),
    bid = await b.signIn('Kai')

  if (!only || only === 'friends') {
    // ---- friends ----
    await b.page.click('.c-acc')
    await b.page.click('.ac nav button:nth-child(2)')
    await b.page.fill('.fr-add input', '@junelee')
    await b.page.click('.fr-add .c-b')
    await b.page.waitForSelector('.fr-ask')
    ok('asking by username leaves a request waiting', (await b.page.textContent('.fr-ask'))!.includes('Waiting'))
    ok('the other person is told right away', await a.until(`document.querySelector('.c-acc em')`))
    await a.page.click('.c-acc')
    await a.page.click('.ac nav button:nth-child(2)')
    await a.page.waitForSelector('.fr-ask .pri')
    await a.shot('fr-ask')
    await a.page.click('.fr-ask .pri')
    ok(
      'accepting makes them friends on both sides',
      (await a.until(`document.querySelector('.fr-row')`)) && (await b.until(`document.querySelector('.fr-row')`)),
    )
    ok('a friend shows as online', await a.until(`document.querySelector('.fr-row u.on')`, 4000))

    // ---- texting ----
    await a.page.click('.fr-row')
    await a.page.waitForSelector('.fr-talk')
    await a.page.fill('.fr-talk form input', 'yo, wanna edit tonight?')
    await a.page.keyboard.press('Enter')
    await a.page.waitForSelector('.fr-msg.mine')
    ok('a text arrives live, with a count', await b.until(`document.querySelector('.fr-row em')?.textContent === '1'`))
    await b.shot('fr-list')
    await b.page.tap('.fr-row')
    await b.page.waitForSelector('.fr-msg')
    ok('it can be read', (await b.page.textContent('.fr-msg p')) === 'yo, wanna edit tonight?')
    await b.page.fill('.fr-talk form input', 'yes!! give me 5')
    await b.page.keyboard.press('Enter')
    ok('the answer comes back', await a.until(`[...document.querySelectorAll('.fr-msg p')].some(x => x.textContent.includes('give me 5'))`))
    await b.page.waitForTimeout(300)
    await b.shot('fr-talk-m')
    await a.shot('fr-talk')
    ok(
      'reading a text clears it on the server',
      (await L.back.pool.query('select count(*)::int n from public.dms where receiver = $1 and not seen', [bid])).rows[0].n === 0,
    )

    // a dead spot: the connection looks open but isn't. Afterwards texts have to arrive live again
    L.back.silent(true)
    await b.cx.setOffline(true)
    await b.page.waitForTimeout(700)
    L.back.silent(false)
    await b.cx.setOffline(false)
    await b.page.waitForTimeout(2600)
    await a.page.fill('.fr-talk form input', 'back?')
    await a.page.keyboard.press('Enter')
    ok(
      'texts arrive again after a dead spot',
      await b.until(`[...document.querySelectorAll('.fr-msg p')].some(x => x.textContent === 'back?')`, 6000),
    )

    // ---- calling ----
    await a.page.click('.fr-talk .call')
    ok('a call rings on the other device', await b.until(`document.querySelector('.cl-ring')`))
    await b.shot('call-ring')
    await b.page.tap('.cl-ring .yes')
    const linked = `(async () => (await import('/src/cloud/voice.ts')).useVoice.getState())().then(v => v.state === 'on' && v.peers.length === 1 && v.peers[0].state === 'on')`
    ok(
      'the two devices connect straight to each other',
      (await a.until(linked, 15000)) && (await b.until(linked, 15000)),
      await a.use('cloud/voice.ts', m => m.useVoice.getState()),
    )
    await a.page.waitForTimeout(1500)
    await a.shot('call-bar')
    await b.shot('call-bar-m')
    const flows = await a.use('cloud/voice.ts', async m => {
      const f = async () => {
        let n = 0
        for (const pc of m.wiresForTest?.() ?? [])
          (await pc.getStats()).forEach((s: any) => {
            if (s.type === 'inbound-rtp') n += s.bytesReceived
          })
        return n
      }
      const x = await f()
      await new Promise(r => setTimeout(r, 1200))
      return [x, await f()]
    })
    ok('sound is coming in', flows[1] > flows[0] && flows[1] > 0, flows)
    ok(
      'the other side can be heard talking',
      await a.until(`(async () => (await import('/src/cloud/voice.ts')).useVoice.getState().peers[0]?.talking)()`, 5000),
    )
    await b.page.tap('.cl-bar button')
    ok('muting shows on the other side', await a.until(`document.querySelector('.cl-faces .mu')`))
    await a.page.click('.cl-bar .no')
    ok('hanging up ends it for both', await b.until(`!document.querySelector('.cl-bar')`))
    ok(
      'the call is marked as ended',
      (await L.back.pool.query('select state from public.calls order by at desc limit 1')).rows[0].state === 'ended',
    )
    await b.page.tap('.fr-talk .call')
    await a.page.waitForSelector('.cl-ring')
    await a.page.click('.cl-ring .no')
    ok(
      'declining tells the caller',
      await b.until(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('can’t talk'))`),
    )
    await b.page.waitForTimeout(400)
    await a.page.keyboard.press('Escape')
    await b.page.tap('.fr-talk .back')
    await b.page.tap('.ac>header .back')
  } else {
    await L.back.pool.query(`insert into public.friends (a, b, status) values ($1, $2, 'friends')`, [aid, bid])
    for (const d of [a, b]) await d.use('cloud/friends.ts', m => m.refreshPals())
  }

  if (!only || only === 'lobby') {
    // ---- a lobby, from a computer to a phone ----
    await a.page.click('.home .ratios button:has-text("16:9")')
    await a.page.click('button:has-text("Create")')
    await a.page.waitForSelector('.tl')
    await a.run(ea => {
      ea.edit('Name', (p: any) => {
        p.name = 'Night drive'
      })
      ea.newLayer('text')
      ea.newLayer('solid')
    })
    await a.page.click('.c-share')
    await a.page.click('text=Create a lobby')
    await a.page.waitForSelector('.c-code')
    const code = (await a.page.textContent('.c-code'))!
    await a.shot('share')
    ok(
      'a lobby has a short code, a QR code and friends to invite',
      /^[A-Z0-9]{6}$/.test(code) && !!(await a.page.$('.c-qr')) && !!(await a.page.$('.c-pals button')),
    )
    await a.page.click('.c-pals button')
    ok(
      'one tap invites a friend',
      await b.until(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Invited you'))`),
    )
    await a.page.click('.c-sheet footer .pri')
    await b.page.tap('.c-home .join')
    await b.page.fill('.c-in.big', code.toLowerCase())
    await b.shot('join-m')
    await b.page.tap('.c-sheet footer .pri')
    ok('the phone joins with the code', await b.until(`document.querySelector('.m-ed')`))
    ok(
      'both see each other',
      (await a.until(`document.querySelectorAll('.c-faces .c-face').length === 2`)) &&
        (await b.until(`document.querySelectorAll('.c-faces .c-face').length === 2`)),
    )
    ok('the phone has the same project', await same(a, b))
    await b.shot('lobby-m')
    await b.run(ea => ea.newLayer('text', { name: 'From the phone' }))
    ok('an edit on the phone lands on the computer', await a.until(`window.ea.comp().layers.some(l => l.name === 'From the phone')`))
    await a.run(ea =>
      ea.editLayers('x', [ea.comp().layers[0].id], (l: any) => {
        l.p.opacity = { v: 55 }
      }),
    )
    ok('and the other way', await same(a, b))
    await b.run(ea => ea.undo())
    ok(
      'undo reaches the others too',
      (await a.until(`!window.ea.comp().layers.some(l => l.name === 'From the phone')`)) && (await same(a, b)),
    )
    // chat, notes on the timeline, and parts
    await a.page.click('.c-chatbtn[aria-label^="Chat"]')
    await a.page.fill('.c-chat form .c-in', 'try a flash here')
    await a.page.keyboard.press('Enter')
    ok('chat shows as new on the phone', await b.until(`document.querySelector('.c-chatbtn.new em')`))
    await a.page.click('.c-chat [role=tab]:nth-child(2)')
    await a.run(ea => ea.seek(2))
    await a.page.fill('.c-chat form .c-in', 'Too dark here')
    await a.page.keyboard.press('Enter')
    ok(
      'a note sticks to its moment on both timelines',
      (await a.until(`document.querySelector('.ruler .c-flag')`)) && (await b.until(`document.querySelector('.m-ruler .c-flag')`)),
    )
    await a.page.click('.c-chat [role=tab]:nth-child(3)')
    await a.page.click('.c-chat footer .pri')
    await a.page.fill('.c-part .ed .c-in', 'Intro')
    await a.page.click('.c-part .who button:nth-child(2)')
    await a.page.waitForTimeout(500)
    await a.shot('team-parts')
    ok(
      'a part can be given to the other person',
      await b.until(`window.ea.comp().parts?.[0]?.what === 'Intro' && window.ea.comp().parts[0].name === 'Kai'`),
    )
    await b.page.waitForTimeout(300)
    await b.shot('team-m')
    await a.page.click('.c-chat header .x')
    // everyone in the lobby can talk
    await a.page.click('.c-chatbtn[aria-label^="Start a voice"]')
    ok('the phone sees a call going on', await b.until(`document.querySelector('.c-chatbtn[aria-label^="Join the call"]')`))
    await b.page.tap('.c-chatbtn[aria-label^="Join the call"]')
    ok(
      'and joins it',
      await a.until(`(async () => (await import('/src/cloud/voice.ts')).useVoice.getState().peers.some(p => p.state === 'on'))()`, 15000),
    )
    await a.shot('lobby-call')
    await a.page.click('.cl-bar .no')
    await b.page.tap('.cl-bar .no')

    // ---- without a connection ----
    ok('settled before going offline', await same(a, b))
    await a.page.waitForTimeout(1800)
    await b.cx.setOffline(true)
    ok('the phone says it’s offline', await b.until(`document.querySelector('.c-net')`))
    await b.run(ea => {
      ea.newLayer('text', { name: 'Made offline' })
      const l = ea.comp().layers.find((x: any) => x.name.startsWith('Solid'))
      ea.editLayers('Move', [l.id], (x: any) => {
        x.p.pos = { v: [111, 222, 0] }
      })
    })
    await b.page.waitForTimeout(700)
    await b.shot('offline-m')
    ok('it counts the changes it is keeping', /\d/.test((await b.page.textContent('.c-net'))!), await b.page.textContent('.c-net'))
    await a.run(ea => {
      ea.newLayer('text', { name: 'Made online' })
    })
    await a.page.waitForTimeout(2200)
    await b.cx.setOffline(false)
    ok('back online, the badge goes away', await b.until(`!document.querySelector('.c-net')`, 15000))
    ok(
      'both have both changes',
      (await a.until(`['Made offline', 'Made online'].every(n => window.ea.comp().layers.some(l => l.name === n))`, 9000)) &&
        (await b.until(`['Made offline', 'Made online'].every(n => window.ea.comp().layers.some(l => l.name === n))`)),
    )
    ok('the copies match again', await same(a, b))
    // the same thing changed by both: the newer one shows, the other is kept
    await a.page.waitForTimeout(1800)
    await b.cx.setOffline(true)
    await b.until(`document.querySelector('.c-net')`)
    await b.run(ea =>
      ea.editLayers('n', [ea.comp().layers.find((l: any) => l.name === 'Made online').id], (l: any) => {
        l.name = 'Phone name'
      }),
    )
    await b.page.waitForTimeout(1500)
    await a.run(ea =>
      ea.editLayers('n', [ea.comp().layers.find((l: any) => l.name === 'Made online').id], (l: any) => {
        l.name = 'Computer name'
      }),
    )
    await a.page.waitForTimeout(2200)
    await b.cx.setOffline(false)
    ok(
      'the newer change is used by both',
      (await b.until(`window.ea.comp().layers.some(l => l.name === 'Computer name')`, 15000)) && (await same(a, b)),
    )
    ok(
      'the older one is in version history',
      await b.until(
        `(async () => { const m = await import('/src/ui/history.ts'), v = await m.versions(); for (const x of v) { const p = await m.readVersion(window.ea.get().project.id, x.id); if (Object.values(p.comps).some(c => c.layers.some(l => l.name === 'Phone name'))) return true } return false })()`,
      ),
      await b.page.evaluate(
        `(async () => { const m = await import('/src/ui/history.ts'), v = await m.versions(); return [v.map(x => [x.why, Date.now() - x.at]), [...document.querySelectorAll('.toast')].map(x => x.textContent)] })()`,
      ),
    )
    // a message that never arrived: whichever of the two missed it, both line up with the saved copy by themselves
    for (const [who, w] of [
      ['computer', a],
      ['phone', b],
    ] as const) {
      await w.page.evaluate(
        `(async () => { const s = await import('/src/ui/store.ts'), l = window.ea.comp().layers.find(l => l.name === 'Computer name'); s.takeOps([{ o: 'del', p: ['comps', window.ea.comp().id, 'layers', '#' + l.id] }]) })()`,
      )
      ok(
        `the ${who} missing something is noticed and put right`,
        !(await same(a, b, 0)) &&
          (await same(a, b, 24000)) &&
          (await a.run(ea => ea.comp().layers.some((l: any) => l.name === 'Computer name'))),
        await doc(a),
      )
    }
    // closed and opened again while offline
    await b.page.waitForTimeout(1000)
    await b.cx.setOffline(true)
    await b.until(`document.querySelector('.c-net')`)
    await b.run(ea => ea.newLayer('text', { name: 'Before closing' }))
    await b.page.waitForTimeout(1500)
    await b.page.tap('.m-top button')
    await b.page.waitForSelector('.m-home')
    await b.page.waitForTimeout(400)
    await b.page.tap('.m-proj .t')
    await b.page.waitForSelector('.m-ed')
    await b.cx.setOffline(false)
    ok(
      'changes made offline survive closing the project',
      await a.until(`window.ea.comp().layers.some(l => l.name === 'Before closing')`, 20000),
    )
    ok('and everything still matches', await same(a, b, 9000))
    // walking out of Wi-Fi range: the connection looks fine but nothing gets through, then it's back
    await b.page.waitForTimeout(1200)
    L.back.silent(true)
    await b.cx.setOffline(true)
    await b.run(ea => ea.newLayer('text', { name: 'On the stairs' }))
    await b.page.waitForTimeout(1500)
    L.back.silent(false)
    await b.cx.setOffline(false)
    ok(
      'a short drop fixes itself',
      (await a.until(`window.ea.comp().layers.some(l => l.name === 'On the stairs')`, 12000)) && (await same(a, b, 9000)),
    )
    // closed a moment after the last change, with no connection
    await b.page.waitForTimeout(1200)
    await b.cx.setOffline(true)
    await b.until(`document.querySelector('.c-net')`)
    await b.run(ea => ea.newLayer('text', { name: 'Last second' }))
    await b.page.waitForTimeout(60)
    await b.page.tap('.m-top button')
    await b.page.waitForSelector('.m-home')
    await b.cx.setOffline(false)
    await b.page.waitForTimeout(500)
    await b.page.tap('.m-proj .t')
    await b.page.waitForSelector('.m-ed')
    ok(
      'a change made just before closing isn’t lost',
      (await a.until(`window.ea.comp().layers.some(l => l.name === 'Last second')`, 15000)) &&
        (await b.run(ea => ea.comp().layers.some((l: any) => l.name === 'Last second'))),
    )
    // another project opened right after a change: the shared one gets the change and nothing of the other
    await b.page.waitForTimeout(1500)
    await b.page.evaluate(
      `(async () => { const ea = window.ea, f = await import('/src/core/factory.ts'), l = await import('/src/ui/library.ts'); ea.newLayer('text', { name: 'And off' }); l.openNew(f.mkProject('Something else', { name: 'Something else', w: 540, h: 960, dur: 2, work: [0, 2] })); ea.newLayer('text', { name: 'Private' }) })()`,
    )
    await b.page.waitForTimeout(4000)
    ok(
      'opening something else sends the last change, and only that',
      (await a.run(ea => {
        const n = ea.comp().layers.map((l: any) => l.name)
        return n.includes('And off') && !n.includes('Private')
      })) &&
        (await a.run(ea => ea.get().project.name)) !== 'Something else' &&
        !JSON.stringify((await L.back.pool.query('select doc from public.rooms')).rows).includes('Private'),
    )
    await b.page.tap('.m-top button')
    await b.page.waitForSelector('.m-home')
    await b.page.locator('.m-proj .t').nth(1).tap()
    await b.page.waitForSelector('.m-ed')
    ok('and it opens again as it was', (await b.until(`document.querySelector('.c-faces')`, 12000)) && (await same(a, b, 9000)))
    await a.page.click('.c-faces')
    await a.page.click('text=Stop sharing')
    ok('stopping sharing tells the other person', await b.until(`!document.querySelector('.c-faces')`))
    ok('their copy stays', await b.run(ea => ea.comp().layers.length > 3))
    await b.page.tap('.m-top button')
    await a.page.click('.logo')
  }

  if (!only || only === 'sync') {
    // ---- one person, two devices ----
    await a.page.waitForSelector('.home')
    const c = await L.device('June phone', { phone: true })
    await a.page.click('.home .ratios button:has-text("1:1")')
    await a.page.fill('.new input', 'Started on PC')
    await a.page.click('button:has-text("Create")')
    await a.page.waitForSelector('.tl')
    await a.run(ea => ea.newLayer('text', { name: 'Hello' }))
    await a.page.waitForTimeout(5200)
    ok(
      'the edit is kept in the account',
      (await L.back.pool.query(`select count(*)::int n from public.projects where owner = $1 and name = 'Started on PC'`, [aid])).rows[0]
        .n === 1,
    )
    await c.signIn('June Lee', 'junelee@test.invalid')
    ok(
      'it shows up on the phone',
      await c.until(`[...document.querySelectorAll('.m-proj b')].some(x => x.textContent === 'Started on PC')`, 15000),
    )
    await c.shot('sync-m')
    await c.page.locator('.m-proj', { hasText: 'Started on PC' }).locator('.t').tap()
    await c.page.waitForSelector('.m-ed')
    ok('and opens there', await c.run(ea => ea.comp().layers.some((l: any) => l.name === 'Hello')))
    await a.page.click('.logo')
    await a.page.waitForSelector('.home')
    await c.run(ea => ea.newLayer('text', { name: 'Finished on phone' }))
    await c.page.waitForTimeout(5200)
    await a.use('cloud/sync.ts', m => m.syncNow())
    await a.page.locator('.pj .o', { hasText: 'Started on PC' }).click()
    await a.page.waitForSelector('.tl')
    ok('a change on the phone is there on the PC', await a.run(ea => ea.comp().layers.some((l: any) => l.name === 'Finished on phone')))
    // both changed without knowing about each other
    await c.cx.setOffline(true)
    await c.run(ea => ea.newLayer('text', { name: 'Phone only' }))
    await c.page.waitForTimeout(1300)
    await a.run(ea => ea.newLayer('text', { name: 'PC only' }))
    await a.page.waitForTimeout(5200)
    await c.cx.setOffline(false)
    await c.page.waitForTimeout(6000)
    const list = await c.use('cloud/sync.ts', async m => {
      await m.syncNow()
      return (await m.everything()).map((i: any) => i.name)
    })
    ok(
      'two different versions are both kept',
      list.some((n: string) => n.startsWith('Started on PC (from')) && list.includes('Started on PC'),
      list,
    )
    ok(
      'nobody else can read them',
      (await L.back.asPerson(bid, x => x.query('select count(*)::int n from public.projects where owner <> auth.uid()'))).rows[0].n === 0,
    )
  }
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  for (const c of L.browser.contexts())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${L.browser.contexts().indexOf(c)}.png` }).catch(() => {})
}
await L.close()
process.exit(end() ? 1 : 0)
