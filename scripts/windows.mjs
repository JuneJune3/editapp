// Builds the Windows app from dist/ and shell/, and packs it into release/EditApp-Setup.exe.
// `--run` starts it instead of packing it. EA_TARGET and EA_CARGO can point cargo at another target.
import { execFileSync } from 'child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, copyFileSync } from 'fs'
import { resolve } from 'path'
const run = (c, a, o = {}) => execFileSync(c, a, { stdio: 'inherit', ...o }),
  version = JSON.parse(readFileSync('package.json', 'utf8')).version
const target = process.env.EA_TARGET || 'x86_64-pc-windows-msvc',
  to = resolve('release/win'),
  out = resolve('release/EditApp-Setup.exe')
run('cargo', ['build', '--release', '--locked', '--target', target, ...(process.env.EA_CARGO ? process.env.EA_CARGO.split(' ') : [])], {
  cwd: 'shell',
})
rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
copyFileSync(`shell/target/${target}/release/EditApp.exe`, `${to}/EditApp.exe`)
cpSync('dist', `${to}/app`, { recursive: true })
copyFileSync('LICENSE', `${to}/LICENSE.txt`)
copyFileSync('NOTICE.md', `${to}/NOTICE.md`)
if (process.argv.includes('--run')) run(`${to}/EditApp.exe`, [])
else {
  // Microsoft's own small installer, for the few computers without WebView2
  const wv = resolve('release/MicrosoftEdgeWebview2Setup.exe'),
    nsis = [process.env.MAKENSIS, 'C:\\Program Files (x86)\\NSIS\\makensis.exe'].find(p => p && existsSync(p)) ?? 'makensis'
  if (!existsSync(wv) && process.platform === 'win32')
    run('curl', ['-fsSL', '--retry', '4', '-o', wv, 'https://go.microsoft.com/fwlink/p/?LinkId=2124703'])
  run(nsis, [
    '-V2',
    '-INPUTCHARSET',
    'UTF8',
    `-DVERSION=${version}`,
    `-DFROM=${to}`,
    `-DOUT=${out}`,
    ...(existsSync(wv) ? [`-DWEBVIEW=${wv}`] : []),
    'shell/installer.nsi',
  ])
  console.log('EditApp-Setup.exe', (statSync(out).size / 1e6).toFixed(1), 'MB')
}
