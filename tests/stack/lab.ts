/** Several people on several devices, all using the app against the local backend. */
import { chromium, type Page } from 'playwright-core'
import { createServer } from 'vite'
import { stack } from './stack'

export async function lab() {
  const back = await stack()
  process.env.VITE_SUPA_URL = back.url
  const srv = await createServer({ logLevel: 'error', server: { port: 0, strictPort: false } })
  await srv.listen()
  const base = `http://localhost:${(srv.httpServer!.address() as any).port}/`
  const b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  })
  const errors: string[] = []
  async function device(name: string, o: { phone?: boolean; size?: { width: number; height: number }; mode?: 'mobile' | 'pro' } = {}) {
    const phone = !!o.phone,
      size = o.size ?? (phone ? { width: 390, height: 844 } : { width: 1400, height: 860 })
    const cx = await b.newContext({
        viewport: size,
        permissions: ['microphone', 'clipboard-read', 'clipboard-write'],
        ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      }),
      page = await cx.newPage()
    page.on('console', m => {
      if (m.type() === 'error' && !/ERR_CONNECTION|ERR_INTERNET|Failed to load resource|WebSocket connection/.test(m.text())) {
        errors.push(`${name}: ${m.text().slice(0, 400)}`)
        console.log(`[${name}]`, m.text().slice(0, 500))
      }
    })
    page.on('pageerror', e => {
      errors.push(`${name}: ${e.message}`)
      console.log(`[${name} pageerror]`, (e.stack ?? e.message).slice(0, 900))
    })
    await page.addInitScript('globalThis.__name = f => f')
    await page.goto(base)
    await page.waitForSelector('.m-choose')
    await page.click(`text=${(o.mode ?? (phone ? 'mobile' : 'pro')) === 'pro' ? 'Pro style' : 'Mobile style'}`)
    await page.waitForSelector('.home, .m-home')
    const d = {
      name,
      page,
      cx,
      /** Run code in the page with the app's own modules at hand. */
      run: <T>(f: (ea: any, arg: any) => T | Promise<T>, arg?: unknown) =>
        page.evaluate(`(${f})(window.ea, ${JSON.stringify(arg ?? null)})`) as Promise<T>,
      use: <T>(mod: string, f: (m: any, arg: any, ea: any) => T | Promise<T>, arg?: unknown) =>
        page.evaluate(
          `import(${JSON.stringify('/src/' + mod)}).then(m => (${f})(m, ${JSON.stringify(arg ?? null)}, window.ea))`,
        ) as Promise<T>,
      async signIn(who: string, email?: string) {
        const s = await back.person(who, email)
        await page.evaluate(
          `import('/src/cloud/supa.ts').then(m => m.supa().auth.setSession(${JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token })}))`,
        )
        await page.waitForFunction(`document.querySelector('.c-acc')`)
        return s.user.id as string
      },
      /** Wait for something to become true (promises are waited for too). */
      until: async (f: string, ms = 9000) => {
        for (const end = Date.now() + ms; ;) {
          if (await page.evaluate(f).catch(() => false)) return true
          if (Date.now() > end) return false
          await page.waitForTimeout(100)
        }
      },
      shot: (n: string) => page.screenshot({ path: `/tmp/shots/${n}.png` }),
    }
    return d
  }
  return {
    back,
    base,
    device,
    errors,
    browser: b,
    async close() {
      await b.close()
      await srv.close()
      await back.close()
    },
  }
}
export type Device = Awaited<ReturnType<Awaited<ReturnType<typeof lab>>['device']>>
export const checker = () => {
  let bad = 0
  return {
    ok: (n: string, v: unknown, i: unknown = '') => {
      if (!v) bad++
      console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : typeof i === 'object' ? JSON.stringify(i) : i)
    },
    end: () => {
      console.log(bad ? `${bad} FAILED` : 'all passed')
      return bad
    },
  }
}
void ({} as Page)
