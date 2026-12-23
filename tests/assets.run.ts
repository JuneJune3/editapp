// Makes the pictures and demo clip used by the README and the download site, from the app itself.
import { open } from './browser'
import { mkdirSync } from 'fs'
mkdirSync('site/img', { recursive: true })
const { page, close } = await open('index.html', { width: 1600, height: 940 }); const ea = (f: (e: any) => any) => page.evaluate(`(${f})(window.ea)`)
await page.click('text=Pro style'); await page.waitForSelector('.home'); await page.click('text=Explore the example'); await page.waitForTimeout(2000)
await ea(e => { e.set({ quality: 1 }); e.set({ sel: [e.comp().layers.find((l: any) => l.name === 'Title').id], tab: 'fx' }); e.seek(4.3) }); await page.waitForTimeout(3500); await page.screenshot({ path: 'site/img/editor.png' })
await ea(e => { const l = e.comp().layers.find((l: any) => l.name === 'Camera'); e.set({ sel: [l.id], graph: true, active: { layer: l.id, group: 'p', name: 'pos' } }); e.seek(2.4) }); await page.click('.lib .tabs button:has-text("Velocity")'); await page.waitForTimeout(3000); await page.screenshot({ path: 'site/img/graph.png' })
await page.keyboard.press('Control+m'); await page.selectOption('.modal select[aria-label="Resolution"]', '720'); const [d] = await Promise.all([page.waitForEvent('download', { timeout: 500000 }), page.click('text=Export MP4')]); await d.saveAs('test-out/demo.mp4'); await close(); process.exit(0)
