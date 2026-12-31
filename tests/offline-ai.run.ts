// The AI without a connection: the download, listening on this device, captions, clips, opening lines, emojis and editing by typing.
// Uses the pieces in scripts/speech/out (see scripts/speech/get.mjs).
import { mkdirSync, readFileSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const phone = process.argv.includes('phone'),
  { page, close } = await open('index.html', phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, phone)
page.setDefaultTimeout(20000)
let sent = 0,
  hurt = true
await page.route(/speech-\d+\.bin/, r => {
  sent++
  const b = readFileSync('scripts/speech/out/' + new URL(r.request().url()).pathname.split('/').pop())
  if (hurt && /pages\.dev/.test(r.request().url())) b[1000] ^= 1
  return r.fulfill({ body: b, headers: { 'access-control-allow-origin': '*' } })
})
await page.route(/workers\.dev|supabase\.co/, r => r.abort())
const ea = (f: string) => page.evaluate(`(e => ${f})(window.ea)`) as Promise<any>,
  mod = (p: string, f: string) => page.evaluate(`import('/src/${p}').then(async m => ${f})`) as Promise<any>
await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
await page.waitForSelector(phone ? '.m-home' : '.home')
if (phone) {
  await page.click('.m-new')
  const [c] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('text=Create').then(() => page.locator('.m-first, .m-add').first().click()),
  ])
  await c.setFiles('tests/media/talk.mp4')
} else {
  await page.click('button:has-text("Create")')
  await page.waitForSelector('.tl')
  await page.waitForTimeout(500)
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await c.setFiles('tests/media/talk.mp4')
  await page.dblclick('.it:has-text("talk.mp4")')
}
await page.waitForFunction(`window.ea.comp().layers.some(l => l.type === 'video')`)
const tool = (p: string) => mod('ai/Tools.tsx', `m.openTools('${p}')`),
  net = (on: boolean) => mod('cloud/net.ts', `m.useNet.setState({ on: ${on} })`)
await net(false)
await tool('captions')
await page.click('.c-sheet footer .pri')
await page.waitForTimeout(300)
ok('someone who never signed in is told to, once', /signed in/.test(await page.locator('.c-sheet').innerText()))
await page.keyboard.press('Escape')
await mod('ai/local/use.ts', 'm.allow(true)')
await tool('captions')
await page.click('.c-sheet footer .pri')
await page.waitForSelector('.ai-err')
ok('without the download it says what’s missing', /isn’t on this device yet/.test(await page.locator('.ai-err').innerText()))
await page.keyboard.press('Escape')
await net(true)
await mod('account/Account.tsx', `m.openAccount('settings')`)
const row = page.locator('.st-row', { hasText: 'AI without a connection' })
await row.scrollIntoViewIfNeeded()
await row.locator('button').click()
await row.locator('text=On this device').waitFor({ timeout: 60000 })
ok('it downloads, and a damaged piece is fetched from the other place', sent === 8, sent)
hurt = false
await page.screenshot({ path: `test-out/offline-set${phone ? '-p' : ''}.png` })
await page.keyboard.press('Escape')
await page
  .locator('.ac-veil')
  .waitFor({ state: 'detached', timeout: 3000 })
  .catch(() => page.locator('.ac-veil button[aria-label="Close"]').first().click())
await net(false)
await mod('ai/local/use.ts', 'm.allow(true)')
const t0 = Date.now()
await tool('captions')
await page.screenshot({ path: `test-out/offline-cap${phone ? '-p' : ''}.png` })
await page.click('.c-sheet footer .pri')
await page.waitForFunction(`window.ea.comp().layers.some(l => l.type === 'text')`, null, { timeout: 90000 })
const caps = await ea(`e.comp().layers.filter(l => l.type === 'text').sort((a, b) => a.in - b.in).map(l => [l.in, l.text.text])`)
ok(
  'captions, heard on this device',
  /did you know/i.test(
    caps
      .slice(0, 2)
      .map((c: any) => c[1])
      .join(' '),
  ) && caps[0][0] < 0.5,
  `${((Date.now() - t0) / 1000).toFixed(0)}s ${JSON.stringify(caps.slice(0, 4))}`,
)
await page.keyboard.press('Escape')
await tool('type')
const type = async (t: string) => {
  await page.fill('.ty-in input', t)
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    `!document.querySelector('.ty .ai-spin') && [...document.querySelectorAll('.ty .me')].at(-1)?.textContent === ${JSON.stringify(t)}`,
  )
  return page.locator('.ty').last().innerText()
}
const n0 = await ea('e.comp().layers.length')
const s1 = await type('Make it black and white and put "hello" at the start')
ok('typing makes the edit', (await ea('e.comp().layers.length')) === n0 + 2, s1.replace(/\n/g, ' '))
ok('and it’s honest about what it doesn’t get', /only know simple/.test(await type('do my taxes')))
await page.screenshot({ path: `test-out/offline-type${phone ? '-p' : ''}.png` })
await page.keyboard.press('Escape')
await tool('hook')
await page.click('.c-sheet footer .pri')
await page.waitForFunction(`document.querySelectorAll('.hk-list button, .ai-hooks button, .c-body button').length >= 6`)
ok(
  'opening lines come from what was said',
  /Did you know|How do you/i.test(await page.locator('.c-sheet').innerText()),
  (await page.locator('.c-sheet .c-body').innerText()).replace(/\n+/g, ' | ').slice(0, 260),
)
await page.keyboard.press('Escape')
await tool('moments')
await page.click('.c-sheet footer .pri')
await page.waitForFunction(`!document.querySelector('.c-sheet .ai-spin')`)
await page.waitForTimeout(800)
const emo = await ea(
  `e.comp().layers.filter(l => l.type === 'text' && /\\p{Extended_Pictographic}/u.test(l.text.text)).map(l => [l.in, l.text.text])`,
)
ok('emojis land on the words', emo.length >= 2, JSON.stringify(emo))
await page.keyboard.press('Escape')
const hs = await mod(
  'ai/providers.ts',
  `m.findHighlights(Object.values(window.ea.get().project.assets).find(a => a.name === 'talk.mp4'), { count: 2, minSec: 5, maxSec: 9, want: '' }, () => {})`,
)
ok(
  'two clips, each with a title and captions',
  hs.length === 2 && hs.every((h: any) => h.title && h.captions?.length),
  JSON.stringify(hs.map((h: any) => [h.start.toFixed(1), h.end.toFixed(1), h.title, h.score, h.reason])),
)
ok('all of it without asking the internet', sent === 8)
await net(true)
await mod('ai/local/speech.ts', 'm.dropSpeech()')
ok('it can be removed', (await mod('ai/local/speech.ts', 'await m.speechReady()')) === false)
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
