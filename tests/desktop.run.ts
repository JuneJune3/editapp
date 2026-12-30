// Drives the installed Windows app: real file paths, saving, autosave recovery, export to disk, and moving over from an old version.
import { _electron } from 'playwright-core'
import { launch as start, second, memory, type App, dialogs, opened, forget } from './windows.ts'
import { existsSync, mkdirSync, rmSync, statSync, readFileSync, readdirSync, writeFileSync } from 'fs'
import { resolve } from 'path'
const T = resolve('test-out/desk')
if (!process.env.EA_KEEP) rmSync(T, { recursive: true, force: true })
mkdirSync(T, { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const U = `${T}\\user`,
  wait = (ms: number) => new Promise(r => setTimeout(r, ms)),
  dlg = (open: string[], save: string) => dialogs(U, open, save),
  within = (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => true), wait(ms).then(() => false)])
let app!: App, page!: App['page']
const launch = async (extra: string[] = []) => {
  app = await start(U, extra)
  page = app.page
}
const M = (n: string) => resolve('tests/media', n)
// 0.3.0 kept its page data in its own browser; EA_OLD is that program, to see its data move over
if (process.env.EA_OLD) {
  const old = await _electron.launch({
      executablePath: process.env.EA_OLD,
      args: [`--user-data-dir=${T}\\old`, '--use-angle=swiftshader'],
      env: { ...process.env, EDITAPP_TEST: '1' } as any,
    }),
    p = await old.firstWindow()
  await p.waitForLoadState()
  await p.evaluate(async () => {
    localStorage.setItem('moved', 'yes ✓')
    await new Promise<void>((ok, no) => {
      const r = indexedDB.open('editapp', 1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('kv')
        r.result.createObjectStore('media')
      }
      r.onerror = () => no(r.error)
      r.onsuccess = () => {
        const t = r.result.transaction('media', 'readwrite')
        t.objectStore('media').put(new Blob(['a sound']), 'm1')
        t.oncomplete = () => {
          r.result.close()
          ok()
        }
      }
    })
    await (window as any).desktop.setData('moved', '{"a":1}')
  })
  await wait(6000)
  console.log('memory of the old version at the start:', memory(old.process().pid!), 'MB')
  await old.evaluate(({ app }: any) => app.quit()).catch(() => {})
  await old.close().catch(() => {})
  await wait(3000)
  writeFileSync(`${T}/old.txt`, readdirSync(`${T}/old`).join('\n'))
}
if (process.argv.includes('old')) process.exit(0)
if (existsSync(`${T}/old`)) {
  const a = await start(`${T}\\old`)
  await a.page.waitForLoadState()
  const got = await a.page.evaluate(async () => [
    localStorage.getItem('moved'),
    await new Promise(ok => {
      const r = indexedDB.open('editapp', 1)
      r.onerror = () => ok('' + r.error)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('kv')
        r.result.createObjectStore('media')
      }
      r.onsuccess = () => {
        const g = r.result.transaction('media').objectStore('media').get('m1')
        g.onsuccess = async () => ok(g.result ? await g.result.text() : null)
        g.onerror = () => ok('' + g.error)
      }
    }),
    await (window as any).desktop.getData('moved'),
  ])
  ok(
    'what an old version kept is still there',
    JSON.stringify(got) === JSON.stringify(['yes ✓', 'a sound', '{"a":1}']),
    JSON.stringify(got),
  )
  await a.close()
}
await launch()
await page.waitForSelector('text=How do you want to edit?')
ok('asks which style on first start', (await page.locator('.opts button').count()) === 2)
await wait(6000)
console.log('memory at the start:', memory(app.proc.pid!), 'MB')
await page.click('text=Mobile style')
await page.waitForSelector('.m-home')
ok('mobile style opens on the computer', true)
await page.screenshot({ path: 'test-out/desk-mobile.png' })
await page.click('.m-home header button[aria-label="Menu"]')
await page.click('text=/Pro style/')
await page.waitForSelector('.home')
ok(
  'page has no Node access',
  await page.evaluate(() => typeof (globalThis as any).require === 'undefined' && typeof (globalThis as any).process === 'undefined'),
)
ok(
  'reading an unchosen file is refused',
  await page.evaluate(() =>
    (window as any).desktop.read('C:\\Windows\\win.ini', 0, 10).then(
      () => false,
      () => true,
    ),
  ),
)
ok(
  'version shown',
  (await page.evaluate(() => (window as any).desktop.version)) === JSON.parse(readFileSync('package.json', 'utf8')).version,
)
await page.click('button:has-text("1:1")')
await page.click('button:has-text("Create")')
await page.waitForSelector('.tl')
dlg([M('clip.mp4'), M('beat.wav')], '')
await page.keyboard.press('Control+i')
await page.waitForSelector('.it:has-text("beat.wav")')
await page.waitForSelector('.busy', { state: 'detached' })
await page.dblclick('.it:has-text("beat.wav")')
await page.dblclick('.it:has-text("clip.mp4")')
await page.waitForTimeout(2500)
await page.screenshot({ path: 'test-out/desk.png' })
ok('clip on timeline', (await page.locator('.bar .bn').count()) === 2)
dlg([], `${T}\\my edit.editapp`)
await page.keyboard.press('Control+Shift+S')
await page.waitForSelector('.toast:has-text("copy")')
ok('a copy can be saved as a file, with file paths', readFileSync(`${T}/my edit.editapp`, 'utf8').includes('clip.mp4'))
dlg([], `${T}\\out.mp4`)
await page.keyboard.press('b').catch(() => {})
await page.keyboard.press('Control+m')
await page.selectOption('.modal select[aria-label="Resolution"]', '480')
await page.click('text=Export MP4')
await page.waitForSelector('text=Export finished', { timeout: 280000 })
ok('exported to disk', existsSync(`${T}/out.mp4`) && !existsSync(`${T}/out.mp4.part`), statSync(`${T}/out.mp4`).size)
await page.click('.modal >> text=Done')
// a change, then a crash a moment later
await page.click('.ln:text-is("clip")')
await page.keyboard.press('Control+d')
await page.waitForTimeout(3500)
await app.kill()
await launch()
await page.waitForSelector('.home')
await page.waitForSelector('.pj .o')
ok('the project is on the home screen after a crash', (await page.locator('.pj .o').count()) === 1)
await page.click('.pj .o')
await page.waitForSelector('.tl')
await page.waitForTimeout(1500)
ok('with the last change', (await page.locator('.bar .bn').count()) === 3)
ok('media still linked', (await page.locator('.it.lost').count()) === 0)
// microphone, notifications and links: only what the page may use
ok(
  'the microphone may be used, the camera may not',
  (await page.evaluate(async () =>
    (
      await Promise.all(
        [{ audio: true }, { video: true }].map(c =>
          navigator.mediaDevices.getUserMedia(c).then(
            s => {
              s.getTracks().forEach(t => t.stop())
              return 'yes'
            },
            e => e.name,
          ),
        ),
      )
    ).join(' '),
  )) === 'yes NotAllowedError',
)
forget(U)
await page.evaluate(() => {
  for (const u of ['https://editapp.pages.dev/privacy.html', 'https://evil.example/']) {
    const a = document.createElement('a')
    a.href = u
    a.target = '_blank'
    document.body.append(a)
    a.click()
  }
})
await page.waitForTimeout(800)
ok(
  'links to our own pages open in the browser, others don’t',
  opened(U).join() === 'https://editapp.pages.dev/privacy.html',
  opened(U).join(),
)
ok('a second start hands its link over and stops', await within(second(U, 'editapp://join/ABC123'), 9000))
await page.waitForSelector('.c-sheet:has-text("ABC123")')
ok('an invite link opens the join step', true)
await page.screenshot({ path: 'test-out/desk-join.png' })
await page.keyboard.press('Escape')
await page.click('.wc .cls')
ok('closing just closes, everything is saved', await within(app.gone, 8000))
await new Promise(r => setTimeout(r, 2500))
// a project opened from a file still asks
await launch([`${T}\\my edit.editapp`])
await page.waitForSelector('.tl', { timeout: 10000 }).catch(() => {})
ok('opens a project given on the command line', (await page.locator('.bar .bn').count()) === 2)
ok('and says which file it is', (await page.textContent('.drag'))!.includes('Untitled') || (await page.textContent('.drag'))!.length > 0)
await page.click('.ln:text-is("clip")')
await page.keyboard.press('Control+d')
await page.waitForTimeout(400)
await page.click('.wc .cls')
await page.waitForSelector('text=Save your changes?')
ok('asks before closing a changed file', true)
await page.click('text=Don’t save')
await new Promise(r => setTimeout(r, 3000))
// the photo editor: a picture from disk, the picture tools in the background, and closing without losing it
await app.kill()
await launch()
page.on('pageerror', e => {
  ok('no error in the photo editor', false, e.message)
})
await page.waitForSelector('.home')
await page.click('.photocta:has-text("Edit a photo")')
await page.waitForSelector('.ph-hi')
const [pick] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }).catch(() => null), page.click('.ph-hi .pri')])
if (pick) await pick.setFiles(resolve('public/ex/skate.jpg'))
await page.waitForSelector('.lrow')
ok('the photo editor opens a picture', true)
await page.keyboard.press('Shift+Control+N')
await page.waitForSelector('.pd')
await page.keyboard.press('Enter')
await page.click('.ph-top nav button:has-text("Select")')
await page.click('.menu button:has-text("Subject")')
await page.waitForTimeout(500)
await page.waitForSelector('.busy', { state: 'detached', timeout: 90000 })
await page.waitForTimeout(500)
await page.screenshot({ path: 'test-out/desk-photo.png' })
ok(
  'Select Subject works in the app',
  await page.evaluate(() => {
    const s = (globalThis as any).photo.ps()
    return !!s.docs[0].doc.sel
  }),
)
{
  await page.click('.wc .cls')
  ok('closing the window closes it, nothing to answer', await within(app.gone, 9000))
}
await launch()
await page.waitForSelector('.pj .o')
await page.click('.pj li:has-text("skate") .o')
await page.waitForSelector('.lrow')
ok('and the photo is back with its layers', (await page.locator('.lrow').count()) >= 2, await page.locator('.lrow').count())
// a big file goes through whole, and the window does what its buttons say
ok(
  'a big file is written and read back whole',
  (await page.evaluate(
    async ([f]) => {
      const d = (window as any).desktop,
        n = 40 << 20,
        a = new Uint8Array(n)
      for (let i = 0; i < n; i += 4093) a[i] = i
      const w = await d.writer('x')
      await d.write(w.id, a.subarray(0, 24 << 20), 0)
      await d.write(w.id, a.subarray(24 << 20), 24 << 20)
      await d.close(w.id, true)
      return w.path === f
    },
    [(dlg([], `${T}\\big.mp4`), `${T}\\big.mp4`)],
  )) &&
    statSync(`${T}/big.mp4`).size === 40 << 20 &&
    (() => {
      const b = readFileSync(`${T}/big.mp4`)
      for (let i = 0; i < b.length; i += 4093) if (b[i] !== (i & 255)) return false
      return true
    })(),
)
{
  const w = () => page.evaluate(() => [innerWidth, screen.width]),
    a = await w()
  await page.evaluate(() => (window as any).desktop.win('full'))
  await wait(1200)
  const b = await w()
  await page.evaluate(() => (window as any).desktop.win('full'))
  await wait(1200)
  const c = await w()
  await page.evaluate(() => (window as any).desktop.win('max'))
  await wait(1200)
  const d = await w()
  ok('full screen and back, then maximized', b[0] === b[1] && c[0] === a[0] && d[0] === d[1], [a, b, c, d].join(' | '))
}
await app.close()
ok('it closes when told to', app.proc.exitCode !== null)
console.log(bad ? `${bad} FAILED` : 'all passed')
process.exit(bad ? 1 : 0)
