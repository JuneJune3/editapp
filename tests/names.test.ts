// EditApp stands on its own: no other editing software is named in the app, the website or the docs. The list is scrambled so this file passes too.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
const plain = (s: string) => s.replace(/[a-z]/g, c => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))
const NAMES = [
  'nsgre rssrpgf',
  'pncphg',
  'nyvtug zbgvba',
  'oyheee',
  'nqbor',
  'cerzvrer ceb',
  'qnivapv erfbyir',
  'svany phg ceb',
  'fnccuver',
  'gjvkgbe',
  'ivqrb fgne',
  'qrrc tybj',
  'yhzrgev',
  'bchf pyvc',
  'xvarznfgre',
  'vafubg',
  'svyzben',
  'abqr ivqrb',
  'irtnf ceb',
  'cubgbfubc',
  'yvtugebbz',
  'cebperngr',
  'cubgbcrn',
  'nssvavgl',
  'tvzc',
  'pnain',
  'cvpfneg',
  'cvkryzngbe',
  'xevgn',
  'fancfrrq',
  'snprghar',
  'cvkye',
  'pberyqenj',
  'pyvc fghqvb',
  'arj jbeyq bcf',
  'arjjbeyqbcf',
  'sy fghqvb',
  'tnentronaq',
  'onaqyno',
  'nhqnpvgl',
  'fbhaqgenc',
].map(plain)
const files = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap(f =>
    f.isDirectory()
      ? ['node_modules', 'build', '.gradle', 'app/build'].includes(f.name) ||
        (d === 'site' && f.name === 'app') ||
        join(d, f.name).endsWith('assets/public')
        ? []
        : files(join(d, f.name))
      : /\.(tsx?|jsx?|cjs|mjs|css|html|md|json|xml|java|sql|yml)$/.test(f.name)
        ? [join(d, f.name)]
        : [],
  )
it('names no other editing software', () => {
  const bad = [
    ...['src', 'site', 'docs', 'tests', 'scripts', 'worker', 'shell/src', 'supabase', '.github', 'android/app/src'].flatMap(files),
    ...readdirSync('.').filter(f => f.endsWith('.md')),
    'package.json',
    'index.html',
  ].flatMap(f => {
    const s = readFileSync(f, 'utf8')
      .toLowerCase()
      .replace(/[\s-]+/g, ' ')
    return NAMES.filter(n => new RegExp(`\\b${n}\\b`).test(s) || (s.includes(n.replace(' ', '')) && n.includes(' '))).map(n => `${f}: ${n}`)
  })
  expect(bad).toEqual([])
})
