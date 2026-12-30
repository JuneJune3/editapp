import { chromium } from 'playwright-core'
import { createServer } from 'vite'
export async function open(path: string, size = { width: 1600, height: 900 }, phone = false) {
  const srv = await createServer({ logLevel: 'error', server: { port: 0, strictPort: false } })
  await srv.listen()
  const port = (srv.httpServer!.address() as any).port
  const b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
    ],
  })
  const page = await b.newPage(phone ? { viewport: size, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: size })
  page.on('console', m => {
    if (['error', 'warning'].includes(m.type())) console.log('[page]', m.text().slice(0, 600))
  })
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 800)))
  await page.addInitScript('globalThis.__name = f => f')
  await page.goto(`http://localhost:${port}/${path}`)
  return {
    page,
    close: async () => {
      await b.close()
      await srv.close()
    },
  }
}
