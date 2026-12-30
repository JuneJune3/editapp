// Starts the real Windows app and drives the page inside it.
import { spawn, execFileSync, type ChildProcess } from 'child_process'
import { chromium, type Page } from 'playwright-core'
import { writeFileSync, readFileSync, rmSync, mkdirSync } from 'fs'
import { join } from 'path'
export const EXE = process.env.EA_EXE || join(process.env.LOCALAPPDATA ?? '', 'Programs\\editapp\\EditApp.exe')
let port = 9400
export interface App {
  page: Page
  proc: ChildProcess
  gone: Promise<number | null>
  kill(): Promise<void>
  close(): Promise<void>
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
export async function launch(dir: string, args: string[] = []): Promise<App> {
  mkdirSync(dir, { recursive: true })
  const at = ++port
  const proc = spawn(EXE, [`--user-data-dir=${dir}`, ...args], {
    stdio: 'inherit',
    env: {
      ...process.env,
      EDITAPP_TEST: '1',
      EDITAPP_ARGS: `--remote-debugging-port=${at} --use-angle=swiftshader --enable-unsafe-swiftshader --use-fake-device-for-media-stream`,
    },
  })
  const gone = new Promise<number | null>(r => proc.on('exit', r))
  let err: unknown
  for (let i = 0; i < 80; i++) {
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${at}`, { timeout: 5000 }),
        page = b
          .contexts()[0]
          ?.pages()
          .find(p => p.url().startsWith('app://editapp'))
      if (!page) {
        await b.close()
        throw new Error('no page yet')
      }
      page.on('pageerror', e => console.log('[pageerror]', e.message))
      page.on('console', m => {
        if (m.type() === 'error') console.log('[page]', m.text().slice(0, 300))
      })
      const kill = async () => {
        if (proc.exitCode === null)
          try {
            execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
          } catch {
            /* already gone */
          }
        await gone
        await wait(2500)
      }
      const close = async () => {
        await page.evaluate(() => (window as any).desktop.reallyClose()).catch(() => {})
        await Promise.race([gone, wait(8000)])
        await kill()
      }
      return { page, proc, gone, kill, close }
    } catch (e) {
      err = e
      if (proc.exitCode !== null) throw new Error(`the app closed by itself (${proc.exitCode})`)
      await wait(500)
    }
  }
  console.log(
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      "Get-CimInstance Win32_Process | ? { $_.Name -match 'webview2|EditApp' } | % { $_.CommandLine.Substring(0, [math]::Min(900, $_.CommandLine.Length)) }",
    ]).toString(),
  )
  proc.kill()
  throw err
}
/** A second start with a link or a file, the way Windows does it. */
export const second = (dir: string, arg: string) =>
  new Promise<number | null>(r => spawn(EXE, [`--user-data-dir=${dir}`, arg], { env: { ...process.env, EDITAPP_TEST: '1' } }).on('exit', r))
/** What the next open and save dialogs answer. */
export const dialogs = (dir: string, open: string[], save = '') =>
  writeFileSync(join(dir, 'test-dialog.json'), JSON.stringify({ open, save }))
/** Addresses the app wanted to open in the browser. */
export const opened = (dir: string) => {
  try {
    return readFileSync(join(dir, 'test-opened.txt'), 'utf8').trim().split(/\r?\n/)
  } catch {
    return []
  }
}
export const forget = (dir: string) => rmSync(join(dir, 'test-opened.txt'), { force: true })
/** Private memory of a program and everything it started, in MB. */
export const memory = (pid: number) =>
  Number(
    execFileSync('powershell', [
      '-NoProfile',
      '-Command',
      `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids = @($ids + ($all | ? { $ids -contains $_.ParentProcessId } | % ProcessId) | select -Unique) } while ($ids.Count -gt $n); [math]::Round(($all | ? { $ids -contains $_.ProcessId } | measure PrivatePageCount -Sum).Sum / 1MB)`,
    ]).toString(),
  )
