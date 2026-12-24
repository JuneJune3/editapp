import { mkdirSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
const { page, close } = await open('index.html', { width: 1500, height: 920 })
const wait = (n: number) => page.waitForTimeout(n)
let bad = 0; const ok = (n: string, v: unknown, i: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i) }
const menuAI = async () => { await page.click('nav button:has-text("AI")'); await page.click('.menu >> text=Find clips…'); await wait(300) }

await page.click('text=Pro style'); await page.waitForSelector('.home'); await wait(200)
await page.click('button:has-text("16:9")'); await page.click('button:has-text("Create")'); await page.waitForSelector('.tl')

// signed out with the built-in AI → the choose screen shows, offering sign-in or your own key
await menuAI()
ok('AI choice opens', await page.locator('.c-sheet:has-text("Choose your AI")').count() === 1)
ok('offers free credits sign-in', await page.locator('.c-sheet footer button:has-text("Sign in for free credits")').count() === 1)
await page.screenshot({ path: 'test-out/ai-key.png' })

// pick your own Gemini key (fake), then it should remember and open the finder next time
await page.click('.ai-choose button:has-text("Your Gemini key")')
await page.fill('#ai-key', 'test-key-123'); await page.click('.c-sheet footer .c-b.pri:has-text("Use Google Gemini")'); await wait(500)
await page.keyboard.press('Escape'); await page.waitForSelector('.c-veil', { state: 'detached' })

const imp = async (f: string[]) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')]); await fc.setFiles(f); await page.waitForFunction(`!window.ea.get().busy && Object.keys(window.ea.get().project.assets).length >= ${f.length}`) }
await imp(['test-media/clip.mp4'])
await menuAI()
ok('finder opens once a key is set', await page.locator('.c-sheet:has-text("Find clips with AI")').count() === 1)
ok('the imported video is listed', await page.locator('.ai-src button:has-text("clip.mp4")').count() === 1)
ok('find button present', await page.locator('button:has-text("Find clips")').count() === 1)
await page.screenshot({ path: 'test-out/ai-finder.png' })
// change key link returns to the connect screen
await page.click('a:has-text("Change AI")'); await wait(200)
ok('change AI reopens the choose screen', await page.locator('.c-sheet:has-text("Choose your AI")').count() === 1)

console.log(bad ? `FAILED ${bad}` : 'all passed')
await close(); if (bad) process.exit(1)
