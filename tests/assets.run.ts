// Makes the pictures and the clip used by the README and the download site, from the app itself with the example open.
import { execFileSync } from 'child_process'
import { mkdirSync } from 'fs'
import { open } from './browser'
const only = process.argv.slice(2), want = (n: string) => !only.length || only.includes(n)
mkdirSync('test-out', { recursive: true })
const jpg = (from: string, to: string, w: number) => execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', from, '-vf', `scale=${w}:-2:flags=lanczos`, '-q:v', '3', to])
if (want('pc') || want('demo')) {
  const { page, close } = await open('index.html', { width: 1600, height: 940 }), ea = (f: (e: any) => any) => page.evaluate(`(${f})(window.ea)`)
  await page.click('text=Pro style'); await page.waitForSelector('.home'); await page.click('text=Explore the example'); await page.waitForSelector('.lib'); await page.waitForTimeout(2500)
  if (want('pc')) {
    await ea(e => { e.set({ quality: 1 }); e.set({ sel: [e.comp().layers.find((l: any) => l.name === 'Title').id], tab: 'fx' }); e.seek(5.8) }); await page.waitForTimeout(5000); await page.screenshot({ path: 'test-out/editor.png' }); jpg('test-out/editor.png', 'site/img/editor.jpg', 1600); jpg('test-out/editor.png', 'docs/img/editor.jpg', 1600)
    await ea(e => { const l = e.comp().layers.find((l: any) => l.name === 'Camera'); e.set({ sel: [l.id], graph: true, active: { layer: l.id, group: 'p', name: 'pos' } }); e.seek(4.9) }); await page.click('.lib .tabs button:has-text("Velocity")'); await page.waitForTimeout(4000); await page.screenshot({ path: 'test-out/graph.png' }); jpg('test-out/graph.png', 'site/img/graph.jpg', 1600)
  }
  if (want('demo')) {
    await page.keyboard.press('Control+m'); await page.selectOption('.modal select[aria-label="Resolution"]', '720'); const [d] = await Promise.all([page.waitForEvent('download', { timeout: 900000 }), page.click('text=Export MP4')]); await d.saveAs('test-out/demo.mp4')
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', 'test-out/demo.mp4', '-an', '-vf', 'scale=720:-2', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'site/img/demo.mp4']); execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '6.4', '-i', 'test-out/demo.mp4', '-frames:v', '1', '-q:v', '4', 'site/img/demo.jpg'])
  }
  await close()
}
if (want('phone')) {
  const { page, close } = await open('index.html', { width: 390, height: 800 }, true)
  await page.click('text=Mobile style'); await page.waitForSelector('.m-home'); await page.click('text=Explore the example'); await page.waitForTimeout(3500)
  await page.evaluate(`window.ea.set({ sel: [] }); window.ea.seek(5.8)`); await page.waitForTimeout(3500); await page.screenshot({ path: 'test-out/phone-ed.png' }); jpg('test-out/phone-ed.png', 'site/img/phone-ed.jpg', 585)
  await page.evaluate(`window.ea.seek(.7); window.ea.set({ sel: [window.ea.comp().layers.find(l => l.name === 'Night drive').id] }); import('/src/mobile/ops.ts').then(m => m.open('effects'))`); await page.waitForTimeout(3500); await page.screenshot({ path: 'test-out/phone-fx.png' }); jpg('test-out/phone-fx.png', 'site/img/phone-fx.jpg', 585)
  await close()
}
process.exit(0)
