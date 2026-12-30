// The filters of the photo editor: every one runs with its first settings and with its lowest and highest, on a photo and on a cut-out,
// and the results are measured. Sheets to look at go to test-out/photofx-*.png. `npx tsx tests/photofx.run.ts Blur Light` does only those groups.
import { mkdirSync, writeFileSync } from 'fs'
import { open } from './browser'
const NEED =
  `average blur blurmore box gaussian lens motion radial smart surface field iris tilt spin path displace pinch polar ripple shear spherize twirl wave zigzag glass oceanripple diffuseglow lenscorrect addnoise despeckle dust median reducenoise colorhalftone crystallize facet fragment mezzotint mosaic pointillize clouds diffclouds fibers flare flame lighting smoke lightning rays leak bokeh snow rain stars sharpen sharpenmore sharpenedges smartsharpen unsharp diffuse emboss extrude findedges glowedges oilpaint solarize tiles contour wind glitch scanlines pencil cutout drybrush filmgrain fresco neonglow daubs knife plastic posteredges pastels smudge sponge underpaint watercolor accent angled crosshatch darkstrokes inkoutlines spatter sprayed sumie basrelief chalk charcoal chrome conte graphicpen halftone notepaper photocopy plaster reticulation stamp torn waterpaper craquelure grain mosaictiles patchwork stainedglass texturizer light skin hdr shadowhi custom highpass maximum minimum offset`.split(
    ' ',
  )
let bad = 0,
  good = 0
const ok = (n: string, v: boolean, x?: unknown) => {
  if (v) good++
  else {
    bad++
    console.log('NOT OK', n, x ?? '')
  }
}
const only = process.argv.slice(2),
  { page, close } = await open('tests/photofx.html?size=420')
try {
  await page.waitForFunction('window.ready', null, { timeout: 60000 })
  const list = (await page.evaluate('fx.list')) as any[],
    groups = (await page.evaluate('fx.groups')) as string[],
    call = (what: string, ...a: any[]) => page.evaluate(`fx.${what}(${a.map(x => JSON.stringify(x)).join(',')})`) as Promise<any>
  // ---- the list itself ----
  const ids = list.map(f => f.id)
  ok('every id is there once', new Set(ids).size === ids.length)
  ok(
    'nothing is missing',
    NEED.every(i => ids.includes(i)),
    NEED.filter(i => !ids.includes(i)),
  )
  ok(
    'ids are short and lowercase',
    ids.every(i => /^[a-z]{3,13}$/.test(i)),
    ids.filter(i => !/^[a-z]{3,13}$/.test(i)),
  )
  ok('names are different', new Set(list.map(f => f.group + f.name)).size === list.length)
  ok(
    'groups are known',
    list.every(f => groups.includes(f.group)),
  )
  for (const f of list) {
    const ks = f.params.map((p: any) => p.k)
    ok(f.id + ': settings have their own names', new Set(ks).size === ks.length, ks)
    for (const p of f.params)
      ok(
        `${f.id}.${p.k} starts inside its range`,
        p.t !== 'num' ? p.t !== 'pick' || p.opts.some((o: string[]) => o[0] === p.d) : p.min < p.max && p.d >= p.min && p.d <= p.max,
        p,
      )
    ok(f.id + ': the gallery has the artistic groups', !['Artistic', 'Brush Strokes', 'Sketch', 'Texture'].includes(f.group) || f.gallery)
  }
  // ---- every filter, three ways ----
  const quiet = new Set(['light', 'lenscorrect']) // these begin at zero
  const dark = new Set([
    'light:min',
    'hdr:min',
    'lighting:min',
    'custom:min',
    'custom:max',
    'hdr:max',
    'glowedges:min',
    'pencil:min',
    'shear:min',
  ]) // these may turn a picture black
  const check = (f: any, how: string, r: any, soft = false) => {
    const n = `${f.id} (${how})`
    if (r.error) return ok(n + ' runs', false, r.error)
    ok(n + ': size and depth stay', r.size)
    ok(n + ': every number is one', !r.nan, r.nan)
    ok(n + ': color fits its opacity', !r.over, r.over)
    ok(n + ': no graphics error', !r.gl, r.gl)
    ok(n + ': the picture it got is untouched', r.kept && r.own)
    ok(n + ': gives back what it borrowed', !r.leaks, r.leaks)
    if (!soft) ok(n + ': does something', r.diff > 0.0006, r.diff)
    if (!dark.has(`${f.id}:${how}`)) ok(n + ': not empty', r.alpha > 0.02 && (r.mean > 0.004 || r.range > 0.1), [r.mean, r.alpha, r.range])
    if (r.steady !== undefined) ok(n + ': the same every time', r.steady)
  }
  // with everything at its highest these would leave the picture alone or wash it out completely, which is right, so one setting is turned back
  const back: Record<string, any> = {
    dust: { t: 10 },
    unsharp: { t: 4 },
    iris: { inn: 20, w: 60, h: 60 },
    tilt: { sh: 5 },
    skin: { only: false },
    box: { r: 200 },
    displace: { h: 100, v: 100 },
    shear: { d: -20, edge: 'wrap' },
    wave: { a0: 5, a1: 40 },
    lightning: { b: [0.1, 0.9] },
    rays: { thr: 30 },
    offset: { h: 50, v: 50 },
    minimum: { r: 6 },
  }
  let slow: [string, number][] = []
  for (const f of list) {
    if (only.length && !only.includes(f.group) && !only.includes(f.id)) continue
    const a = await call('run', f.id, { twice: true })
    check(f, 'def', a, quiet.has(f.id))
    slow.push([f.id, a.ms])
    check(f, 'max', await call('run', f.id, { pic: 'shoe', mode: 'max', hdr: true, p: back[f.id] }))
    check(f, 'min', await call('run', f.id, { pic: 'shoe', mode: 'min' }), true)
    for (const pic of ['tiny', 'dot', 'thin']) {
      const r = await call('run', f.id, { pic })
      ok(`${f.id} on a ${pic} picture`, !r.error && !r.nan && !r.over && !r.gl && !r.leaks && r.size, r)
    }
    if (f.makes) check(f, 'on nothing', await call('run', f.id, { pic: 'none' }))
  }
  // ---- things that need something from outside ----
  if (!only.length) {
    const f = (id: string) => list.find(x => x.id === id)
    check(f('displace'), 'with a map', await call('run', 'displace', { map: 'peaks', p: { h: 60, v: 60 } }))
    check(f('displace'), 'with a tiled map', await call('run', 'displace', { map: 'shoe', p: { fit: 'tile' } }))
    for (const type of ['up', 'out', 'along', 'candle'])
      for (const path of [
        [
          [60, 300],
          [200, 200],
          [350, 320],
        ],
        [
          [60, 300, 200, 200, 350, 320],
          [50, 100, 300, 90],
        ],
      ])
        check(f('flame'), type + ' along a path', await call('run', 'flame', { pic: 'none', path, p: { type, len: 90, wid: 12 } }))
    check(
      f('light'),
      'everything at once',
      await call('run', 'light', {
        hdr: true,
        p: Object.fromEntries(
          f('light')
            .params.filter((p: any) => p.t === 'num')
            .map((p: any, i: number) => [p.k, p.k === 'ex' ? 0.7 : p.min + (p.max - p.min) * (0.3 + 0.4 * (i % 2))]),
        ),
      }),
    )
    ok('light at zero changes nothing', (await call('run', 'light')).diff === 0)
    ok('and nearly nothing with a hair of exposure', (await call('run', 'light', { p: { ex: 0.0001 } })).diff < 0.002)
  }
  // ---- without float buffers it may look a little rougher, but it has to work ----
  await call('plain', true)
  for (const f of list)
    if (!only.length || only.includes(f.group) || only.includes(f.id)) check(f, 'def', await call('run', f.id), quiet.has(f.id))
  await call('plain', false)
  if (!only.length || only.includes('Light')) {
    const a = await call('run', 'light', { pic: 'fringe', vs: 'peaks' }),
      b = await call('run', 'light', { pic: 'fringe', vs: 'peaks', p: { ca: 100 } })
    ok('color fringes go', b.vs < a.vs * 0.5, [a.vs, b.vs])
  }
  slow = slow.sort((a, b) => b[1] - a[1]).slice(0, 6)
  console.log('slowest here:', slow.map(s => `${s[0]} ${s[1]} ms`).join(', '))
  // ---- sheets ----
  mkdirSync('test-out', { recursive: true })
  const save = async (name: string, asks: any[], cols = 5, cell = 340) => {
    const r = await call('sheet', asks, cols, cell)
    writeFileSync(`test-out/photofx-${name}.png`, Buffer.from(r.png, 'base64'))
  }
  const PIC: Record<string, string> = {
    Light: 'peaks',
    Render: 'snow',
    Sketch: 'coffee',
    Texture: 'balloons',
    'Blur Gallery': 'nightcar',
    'Brush Strokes': 'coffee',
  }
  for (const g of groups) {
    if (only.length && !only.includes(g)) continue
    const fs = list.filter(f => f.group === g)
    await save(
      g.toLowerCase().replace(/ /g, '-'),
      fs.flatMap(f => [
        [f.id, { pic: PIC[g] ?? 'room' }],
        [f.id, { pic: 'shoe', mode: 'max', p: back[f.id] }, f.id + ': everything up'],
      ]),
      6,
      300,
    )
  }
} catch (e) {
  ok('ran to the end', false, e instanceof Error ? e.stack : e)
}
await close()
console.log(`${good} fine, ${bad} not`)
process.exit(bad ? 1 : 0)
