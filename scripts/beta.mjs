// Puts the beta of the web app at /beta/, next to the one everyone has, when .github/beta.json names one that's newer.
// It's taken from its release and checked. If that doesn't work the website goes out without a beta.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const read = f => JSON.parse(readFileSync(f, 'utf8')),
  { version, sha256 } = read('.github/beta.json'),
  mine = read('package.json').version,
  to = 'site/beta',
  n = v => v.split('.').map(Number),
  a = n(version || '0'),
  b = n(mine),
  newer = [0, 1, 2].map(i => (a[i] ?? 0) - (b[i] ?? 0)).find(Boolean) > 0
rmSync(to, { recursive: true, force: true })
if (/^\d+\.\d+\.\d+$/.test(version) && newer)
  try {
    const from = process.env.BETA_FROM,
      z = from
        ? readFileSync(from)
        : await fetch(`https://github.com/JuneJune3/editapp/releases/download/v${version}/EditApp-web.tgz`, {
            signal: AbortSignal.timeout(120000),
          }).then(async r => {
            if (!r.ok) throw new Error('not there')
            return Buffer.from(await r.arrayBuffer())
          })
    if (createHash('sha256').update(z).digest('hex') !== sha256) throw new Error('not the right file')
    const f = join(tmpdir(), 'editapp-beta.tgz')
    writeFileSync(f, z)
    mkdirSync(to, { recursive: true })
    execFileSync('tar', ['-xzf', f, '-C', to])
    if (!existsSync(to + '/index.html') || read(to + '/version.json').version !== version) throw new Error('not complete')
    console.log(`beta ${version} is at /beta/`)
  } catch (e) {
    rmSync(to, { recursive: true, force: true })
    console.warn(`beta left out (${e.message})`)
  }
