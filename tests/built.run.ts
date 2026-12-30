// The finished web app, as it's published: the audio studio and the offline AI under the real security rules, then with the connection pulled.
// Needs `npm run build:web` first.
import { mkdirSync, readFileSync } from 'fs'
import { chromium } from 'playwright-core'
import { checker } from './stack/lab'
import { host } from './stack/host'
mkdirSync('test-out', { recursive: true })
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
const cx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }),
  p = await cx.newPage(),
  errors: string[] = []
p.setDefaultTimeout(30000)
p.on('pageerror', e => errors.push(e.message))
p.on('console', m => {
  if (m.type() === 'error' && !/Failed to load resource|ERR_|WebSocket/.test(m.text())) errors.push(m.text().slice(0, 300))
})
await cx.route(/editapp\.pages\.dev\/speech\//, r =>
  r.fulfill({
    body: readFileSync('site/speech/' + new URL(r.request().url()).pathname.split('/').pop()),
    headers: { 'access-control-allow-origin': '*' },
  }),
)
const files = async (sel: string, f: string[]) => {
    const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click(sel)])
    await c.setFiles(f)
  },
  take = async (sel: string) => {
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click(sel)])
    return d.suggestedFilename()
  }
try {
  await p.goto(H.url + '/app/')
  await p.click('text=Pro style')
  await p.waitForSelector('.home')
  await p.evaluate('navigator.serviceWorker.ready')
  await p.click('button:has-text("Audio studio")')
  await p.click('.au-cards .c')
  await files('.au-drop button', ['tests/media/odd.wma', 'tests/media/clip.mp4'])
  await p.waitForSelector('.au-got li >> nth=1')
  ok('sound comes out of a format browsers can’t read', /^odd\./.test(await take('.au-got li >> nth=0 >> button:has-text("Save")')))
  await p.click('.au-start header button')
  await p.click('.au-cards .b')
  await p.waitForSelector('.au-rows')
  await p.click('.au-play')
  await p.waitForTimeout(1500)
  ok('a beat plays', !/0:00\.0/.test(await p.locator('.au-top, .top').first().innerText()))
  await p.click('.au-play')
  await p.click('.top button:has-text("Export")')
  ok('and exports', /\.mp3$/.test(await take('.modal footer button:has-text("Export")')))
  await p.waitForTimeout(1500)
  await p.click('.studio .logo')
  await p.waitForSelector('.home')
} catch (e) {
  ok('ran to the end', false, e)
  await p.screenshot({ path: 'test-out/built.png' })
}
// the offline AI, set up the way its button does, for someone who has signed in before
try {
  await p.reload()
  await p.waitForSelector('.home')
  await p.click('button:has-text("Create")')
  await p.waitForSelector('.tl')
  await p.waitForTimeout(500)
  await p.keyboard.press('Control+,')
  await p.waitForSelector('.st')
  const row = p.locator('.st-row', { hasText: 'AI without a connection' })
  await row.scrollIntoViewIfNeeded()
  await row.locator('button').click()
  await row.locator('text=On this device').waitFor({ timeout: 60000 })
  ok('the offline AI downloads under the app’s own rules', true)
  await cx.setOffline(true)
  await p.evaluate(
    `new Promise(ok => { const r = indexedDB.open('editapp', 1); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(JSON.stringify({ yes: true }), 'ai-allowed'); t.oncomplete = ok } })`,
  )
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.waitForSelector('.home')
  await p.click('button:has-text("Create")')
  await p.waitForSelector('.tl')
  await p.waitForTimeout(500)
  const [c] = await Promise.all([p.waitForEvent('filechooser'), p.keyboard.press('Control+i')])
  await c.setFiles('tests/media/talk.mp4')
  await p.dblclick('.it:has-text("talk.mp4")')
  await p.waitForSelector('.ln')
  await p.click('.menubar button:has-text("AI"), .top button:text-is("AI")')
  await p.click('.menu >> text=Auto captions…')
  await p.click('.c-sheet footer .pri')
  await p.waitForSelector('.ln:has-text("Did you know")', { timeout: 90000 }).catch(() => {})
  const t = await p.locator('.tl').innerText()
  ok(
    'with no connection it hears and writes the captions',
    /did you know/i.test(t),
    t.replace(/\n+/g, ' ').slice(0, 200) + ' ' + (await p.locator('.ai-err').allInnerTexts()).join(),
  )
} catch (e) {
  ok('ran to the end', false, e)
}
await p.screenshot({ path: 'test-out/built.png' })
ok('no errors', !errors.length, errors.slice(0, 5))
await b.close()
H.close()
process.exit(end() ? 1 : 0)
