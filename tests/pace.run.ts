// The preview on a device that can't keep up: it draws smaller by itself, only while playing, and only if it's allowed to.
import { open } from './browser'
let bad = 0; const ok = (n: string, v: unknown, i: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i) }
const { page, close } = await open('index.html', { width: 1440, height: 900 }), ea = (f: string) => page.evaluate(`(e => ${f})(window.ea)`) as Promise<any>
await page.click('text=Pro style'); await page.waitForSelector('.home'); await page.click('text=Explore the example'); await page.waitForSelector('.tl'); await page.waitForTimeout(2500); await ea('e.set({ quality: 1 })')
const play = async (ms: number) => { await ea('e.seek(1)'); await ea('void e.preview.play()'); await page.waitForTimeout(ms); const s = await ea('e.preview.eased'); await ea('e.preview.pause()'); await page.waitForTimeout(1200); return s }
const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 }); const slow = await play(6000); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); ok('it lowers the quality by itself', slow < 1, slow)
const w = await page.evaluate(`Math.max(...[...document.querySelectorAll('canvas')].map(c => c.width))`); ok('a paused picture is full size again', (w as number) >= 700, w)
await page.evaluate(`import('/src/account/settings.ts').then(m => m.change({ ease: false }))`); await ea('e.preview.fresh()'); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 }); const fixed = await play(4000); ok('and it doesn’t when a quality was chosen', fixed === 1, fixed)
console.log(bad ? `${bad} FAILED` : 'all passed'); await close(); process.exit(bad ? 1 : 0)
