// The published web app with the connection pulled: it opens, keeps projects, and does everything that doesn't need the internet.
// Needs `npm run build:web` first.
import { readFileSync } from 'fs'
import { chromium } from 'playwright-core'
import { checker } from './stack/lab'
import { host } from './stack/host'
const { ok, end } = checker(),
  H = await host(),
  b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
const cx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true }),
  p = await cx.newPage(),
  errors: string[] = []
p.on('pageerror', e => errors.push(e.message))
p.on('console', m => {
  if (m.type() === 'error' && !/Failed to load resource|ERR_|WebSocket/.test(m.text())) errors.push(m.text().slice(0, 300))
})
const until = async (f: string, ms = 15000) => {
  for (const t = Date.now() + ms; ;) {
    if (await p.evaluate(f).catch(() => false)) return true
    if (Date.now() > t) return false
    await p.waitForTimeout(150)
  }
}
try {
  await p.goto(H.url + '/app/')
  await p.waitForSelector('.m-choose')
  ok('it keeps a copy of itself', await until(`navigator.serviceWorker.ready.then(r => !!r.active)`, 30000))
  await p.reload()
  await p.waitForSelector('.m-choose')
  ok('the copy is in charge after a reload', await p.evaluate(`!!navigator.serviceWorker.controller`))
  await p.tap('text=Mobile style')
  await p.waitForSelector('.m-home')
  await p.tap('.m-new')
  await p.tap('.m-newp .pri')
  await p.waitForSelector('.m-ed')
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.tap('.m-first')])
  await fc.setFiles('tests/media/clip.mp4')
  ok('a clip goes in', await until(`document.querySelector('[data-clip]')`))
  await p.waitForTimeout(1500)
  // get the background remover before the trip
  await p.tap('.m-top button')
  await p.waitForSelector('.m-home')
  await p.tap('.m-home header button[aria-label="Menu"]')
  await p.tap('.menu >> text=Settings')
  await p.waitForSelector('.st')
  const row = p.locator('.st-row', { hasText: 'Background remover' })
  await row.scrollIntoViewIfNeeded()
  await row.locator('button').tap()
  ok(
    'the background remover downloads for later',
    await until(
      `[...document.querySelectorAll('.st-row')].some(r => r.textContent.includes('Background remover') && r.textContent.includes('On this device'))`,
      60000,
    ),
  )
  await p.screenshot({ path: '/tmp/shots/off-settings.png' })

  await cx.setOffline(true)
  H.asked.length = 0
  await p.reload({ waitUntil: 'domcontentloaded' })
  ok('with no connection it still opens', await until(`document.querySelector('.m-home')`))
  ok('and says so', await until(`document.querySelector('.c-net')`))
  await p.waitForTimeout(400)
  await p.screenshot({ path: '/tmp/shots/off-home.png' })
  ok(
    'things that need the internet are grayed out',
    await p.evaluate(
      `[...document.querySelectorAll('.m-quickies button, .m-nav button')].filter(x => x.disabled).length >= 1 && !document.querySelector('.m-new').disabled`,
    ),
  )
  ok('fonts came along', await p.evaluate(`document.fonts.load('700 20px "Figtree Variable"').then(f => f.length > 0)`))
  await p.tap('.m-proj .t')
  await p.waitForSelector('.m-ed')
  ok('the project and its clip are there', await until(`document.querySelector('[data-clip]') && !document.querySelector('.m-lost')`))
  await p.tap('[data-clip]')
  await p.locator('.m-tools button', { hasText: 'Cut out' }).tap()
  await p.waitForSelector('.ai-card')
  await p.locator('.ai-card').first().tap()
  ok(
    'the background remover runs offline',
    await until(`[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Background removed'))`, 150000),
  )
  await p.screenshot({ path: '/tmp/shots/off-cut.png' })
  await p.tap('.m-top .ex')
  await p.waitForSelector('.m-quick')
  await p.screenshot({ path: '/tmp/shots/off-export.png' })
  await p.locator('.m-steps button', { hasText: '480p' }).tap()
  await p.locator('.m-btns .pri').tap()
  ok('and a video can be exported', await until(`document.querySelector('.m-exp h2')?.textContent === 'Your video is ready'`, 150000))
  await p.screenshot({ path: '/tmp/shots/off-done.png' })
  const asked = H.asked.filter(x => x !== '/app/sw.js')
  ok('without asking the site for anything', !asked.length, asked.slice(0, 5))
  ok('no errors', !errors.length, errors.slice(0, 4))
  await cx.setOffline(false)
  await p.goto(H.url + '/app/#join=ABC123')
  ok('an invite link opens the join step', await until(`document.querySelector('.c-sheet')?.textContent.includes('ABC123')`))
  await p.screenshot({ path: '/tmp/shots/off-join.png' })
} catch (e) {
  ok('ran to the end', false, e)
  await p.screenshot({ path: '/tmp/shots/stop-0.png' })
}
void readFileSync
await b.close()
H.close()
process.exit(end() ? 1 : 0)
