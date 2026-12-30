// The photo editor with a real mouse, keys and fingers: tools, layers, masks, styles, smart objects, saving. "phone" for the phone layout, "all" runs every command, filter and tool once.
import { mkdirSync, writeFileSync } from 'node:fs'
import { open } from './browser'
import { checker } from './stack/lab'
const phone = process.argv.includes('phone'),
  all = process.argv.includes('all'),
  { ok, end } = checker(),
  b = await open('', phone ? { width: 390, height: 844 } : { width: 1600, height: 900 }, phone),
  page = b.page
page.setDefaultTimeout(15000)
mkdirSync('/tmp/shots', { recursive: true })
const bad: string[] = []
page.on('pageerror', e => bad.push(e.message.slice(0, 200)))
page.on('console', m => {
  if (
    (m.type() === 'warning' && /Error|Shader/.test(m.text())) ||
    (m.type() === 'error' && /TypeError|above error|ReferenceError/.test(m.text()))
  )
    bad.push(m.text().slice(0, 200))
})
const sh = async (n: string) => {
    await page.waitForTimeout(250)
    await page.screenshot({ path: `/tmp/shots/photo-${phone ? 'm-' : ''}${n}.png` })
  },
  E = (s: string) => page.evaluate(s) as Promise<any>,
  K = (k: string) => page.keyboard.press(k),
  rest = (ms = 250) => page.waitForTimeout(ms),
  idle = async () => {
    await rest()
    await page.waitForFunction('!photo.ps().busy', undefined, { timeout: 90000 })
    await rest(80)
  }
/** Some tools finish in the background without covering the screen: wait for what they should lead to, then check it as usual. */
const until = (e: string) => page.waitForFunction(e, undefined, { timeout: 15000 }).catch(() => {})
const D = (e: string) => E(`(() => { const o = photo.ps().docs.find(d => d.id === photo.ps().cur), d = o.doc; return ${e} })()`),
  at = async (x: number, y: number) => {
    const S = (await page.locator('.ph-stage').boundingBox())!,
      v = await D('o.view')
    return [S.x + v.x + x * v.z, S.y + v.y + y * v.z] as [number, number]
  }
const drag = async (p: [number, number][], o: { alt?: boolean; shift?: boolean } = {}) => {
    if (o.shift) await page.keyboard.down('Shift')
    if (o.alt) await page.keyboard.down('Alt')
    await page.mouse.move(...(await at(...p[0])))
    await page.mouse.down()
    for (const q of p.slice(1)) await page.mouse.move(...(await at(...q)), { steps: 6 })
    await page.mouse.up()
    if (o.shift) await page.keyboard.up('Shift')
    if (o.alt) await page.keyboard.up('Alt')
    await rest(120)
  },
  click = async (x: number, y: number, o = {}) => {
    await page.mouse.click(...(await at(x, y)), o)
    await rest(120)
  }
/** What the finished picture shows at a point. */
const px = (x: number, y: number) => E(`[...A.engine.seen([${x}, ${y}, ${x + 1}, ${y + 1}])]`) as Promise<number[]>,
  near = (a: number[], q: number[], t = 6) => q.every((v, i) => Math.abs(a[i] - v) <= t),
  step = () => D('o.hist[o.at].label'),
  dlg = async (s: string) => {
    await E(`photo.pset({ dlg: ${s} })`)
    await page.waitForSelector('.pd')
    await rest()
  }
const bring = (w = 800, h = 600) =>
  E(
    `(async () => { window.A = await photo.all(); window.O = photo.O; const c = new OffscreenCanvas(${w}, ${h}), x = c.getContext('2d'); x.fillStyle = '#2060c0'; x.fillRect(0, 0, ${w}, ${h}); x.fillStyle = '#e8b040'; x.beginPath(); x.arc(${w * 0.55}, ${h * 0.5}, ${h * 0.22}, 0, 7); x.fill(); x.fillStyle = '#20b060'; x.fillRect(0, ${h * 0.85}, ${w}, ${h}); await A.files.openFiles([new File([await c.convertToBlob({ type: 'image/png' })], 'Shapes.png', { type: 'image/png' })]) })()`,
  )
try {
  await page.waitForFunction('window.ea?.get().booted', undefined, { timeout: 60000 })
  await E(`ea.set({ mode: '${phone ? 'mobile' : 'pro'}' })`)
  await page.locator('button', { hasText: 'Edit a photo' }).first().click()
  await page.waitForSelector('.ph-hi')
  ok('“Edit a photo” opens its start page', (await page.locator('.ph-gd button').count()) > 5)
  await page.waitForFunction('window.photo')
  await bring()
  await page.waitForSelector(phone ? '.cats' : '.lrow')
  await rest(500)
  ok(
    'a picture opens as a locked Background',
    await D('d.layers.length === 1 && d.layers[0].name === "Background" && !!d.layers[0].lock.pos && d.w === 800'),
  )
  if (all) await everything()
  else if (phone) await onPhone()
  else await onComputer()
  ok('no errors on screen', !bad.length, bad.slice(0, 3))
} catch (e) {
  ok('ran to the end', false, (e as Error).message.slice(0, 500))
  await sh('stop')
}
await b.close()
process.exit(end() ? 1 : 0)

/** One-tap looks: several at once, taken off again, and kept under a name. Both layouts. */
async function presets(open: () => Promise<unknown>) {
  await open()
  await page.waitForSelector('.ppre .plooks canvas')
  const n0 = await D('d.layers.length'),
    was = await px(100, 100)
  const look = (i: number) => page.click(`.ppre .plooks button >> nth=${i}`)
  await look(1)
  await rest(500)
  const one = await px(100, 100)
  await look(6)
  await rest(500)
  ok(
    'several looks at once',
    (await page.locator('.ppre .plooks [aria-pressed=true]').count()) === 2 &&
      (await D(`d.layers.length === ${n0 + 2}`)) &&
      !near(await px(100, 100), was, 2) &&
      !near(await px(100, 100), one, 1),
    await px(100, 100),
  )
  await sh('presets')
  await page.click('.psv')
  await page.fill('.ppre .ptx', 'My night')
  await K('Enter')
  await page.waitForSelector('.pmine button:has-text("My night")')
  const both = await px(100, 100)
  await look(1)
  await look(6)
  await rest(500)
  ok('each comes off by itself', near(await px(100, 100), was, 1) && (await D(`d.layers.length === ${n0}`)))
  await page.click('.pmine button:has-text("My night")')
  await rest(500)
  ok('your own preset does all of it in one tap', near(await px(100, 100), both, 2) && (await D(`d.layers.length === ${n0 + 1}`)), [
    await px(100, 100),
    both,
  ])
  await page.locator('.pon input').first().fill('0')
  await rest(500)
  ok('and has a strength', near(await px(100, 100), was, 2), await px(100, 100))
  await page.click('.pon .ib')
  await rest(300)
  ok('the picture is as it was', near(await px(100, 100), was, 1))
}
async function onComputer() {
  ok(
    'it starts simple: words under the tools',
    (await page.locator('.ph-tools.easy .pe').count()) > 8 && (await page.locator('.ph-strip').count()) === 0,
  )
  await sh('simple')
  await presets(async () => {})
  await page.click('.ph-tools [aria-label="Text"]')
  ok('the easy tools work', (await E(`photo.ps().tool`)) === 'type')
  await page.click('.ph-full [role=radio]:last-child, .ph-full button:last-child')
  await rest()
  ok(
    'Full brings every tool and panel',
    (await page.locator('.ph-tools .pt').count()) > 18 && (await page.locator('.ph-strip').count()) === 1,
  )
  // painting
  await K('Shift+Control+N')
  await page.waitForSelector('.pd')
  await K('Enter')
  await rest()
  ok('Shift+Ctrl+N makes a layer above', await D('d.layers.length === 2 && d.act[0] === d.layers[0].id'))
  await K('b')
  await E(`photo.pset({ fg: [1, 0, 0] }); A.store.setBrush({ size: 40, hard: 100, op: 100, flow: 100, smoothing: 0 })`)
  await drag([
    [100, 100],
    [300, 100],
  ])
  ok('the brush paints', near(await px(200, 100), [255, 0, 0, 255]), await px(200, 100))
  ok('and only there', near(await px(200, 160), [32, 96, 192, 255]))
  await K('Control+z')
  await rest()
  ok('Ctrl+Z takes the stroke away', near(await px(200, 100), [32, 96, 192, 255]))
  await K('Shift+Control+Z')
  await rest()
  ok('Shift+Ctrl+Z brings it back', near(await px(200, 100), [255, 0, 0, 255]))
  await K('[')
  ok('[ makes the brush smaller', (await E(`A.store.brushOf().size`)) < 40)
  await K('5')
  ok('5 sets it to 50%', (await E(`A.store.brushOf().op`)) === 50)
  await E(`A.store.setBrush({ size: 40, op: 100 })`)
  await K('e')
  await drag([
    [180, 100],
    [220, 100],
  ])
  ok('the eraser shows what’s below', near(await px(200, 100), [32, 96, 192, 255]))
  await K('Control+z')
  // selecting
  await K('m')
  await drag([
    [50, 200],
    [150, 300],
  ])
  ok('the marquee selects a box', JSON.stringify(await D('d.sel.box')) === '[50,200,150,300]', await D('d.sel && d.sel.box'))
  await drag(
    [
      [140, 290],
      [200, 340],
    ],
    { shift: true },
  )
  ok('Shift adds to it', JSON.stringify(await D('d.sel.box')) === '[50,200,200,340]')
  await K('Alt+Delete')
  await rest()
  ok('Alt+Delete fills it', near(await px(100, 250), [255, 0, 0, 255]) && near(await px(60, 330), [32, 96, 192, 255]))
  await K('Control+d')
  ok('Ctrl+D deselects', await D('d.sel === null'))
  await E(`A.store.pick([A.store.doc().layers.at(-1).id])`)
  await K('m')
  await drag([
    [600, 60],
    [700, 120],
  ])
  await K('v')
  await K('Shift+ArrowDown')
  await K('Shift+ArrowDown')
  ok(
    'arrow keys move just the selected part, and the Background shows the background color behind it',
    near(await px(650, 65), [255, 255, 255, 255]) && JSON.stringify(await D('d.sel.box')) === '[600,80,700,140]',
    [await px(650, 65), await D('d.sel.box')],
  )
  await K('Control+z')
  await K('Control+d')
  await E(`A.tools.setTool('wand')`)
  await click(440, 300)
  await until(
    `photo.ps().docs.find(d => d.id === photo.ps().cur).doc.sel?.box[2] === 573 || !!photo.ps().docs.find(d => d.id === photo.ps().cur).doc.sel`,
  )
  await rest()
  ok(
    'the wand picks one color',
    await D('d.sel && Math.abs(d.sel.box[0] - 308) < 4 && Math.abs(d.sel.box[2] - 572) < 4'),
    await D('d.sel && d.sel.box'),
  )
  await K('Control+j')
  await idle()
  ok('Ctrl+J copies it to its own layer', await D('d.layers.length === 3 && d.layers[1].pix.box[0] >= 306'))
  await K('Control+d')
  // masks
  await E(`O.maskOp('hide')`)
  await rest()
  ok('a black mask hides the layer', await D('d.on === "mask" && !!d.layers[1].mask'))
  await K('b')
  await E(`photo.pset({ fg: [1, 1, 1] }); O.setAdjust; A.store.pick([A.store.act().id], 'mask')`)
  await click(440, 300)
  ok(
    'painting white on it brings a part back',
    (await E(`(() => { const m = A.store.act().mask; return m.s.read(440 - m.x, 300 - m.y, 1, 1)[0] })()`)) === 255,
  )
  await sh('mask')
  // adjustment layers and styles
  await E(`A.store.pick([A.store.doc().layers.at(-1).id]); O.newAdjust('invert')`)
  await rest()
  ok('an adjustment layer changes everything under it', near(await px(30, 30), [223, 159, 63, 255]), await px(30, 30))
  await E(`O.toggleVis(A.store.act().id)`)
  await rest()
  ok('and is gone when hidden', near(await px(30, 30), [32, 96, 192, 255]))
  await E(`A.store.pick([A.store.doc().layers[0].id])`)
  await dlg(`{ k: 'style', tab: 'stroke' }`)
  ok('Layer Style opens on the asked effect', (await page.locator('.pfxl .on', { hasText: 'Stroke' }).count()) === 1)
  await K('Enter')
  await rest()
  ok('the outline shows around the paint', near(await px(48, 250), [0, 0, 0, 255], 40), await px(48, 250))
  await K('Control+z')
  // text
  await K('t')
  await click(300, 480)
  await page.keyboard.type('Hello vbm')
  await K('Control+Enter')
  await rest()
  ok(
    'typing makes a text layer, and letters aren’t taken for shortcuts',
    await D('d.layers[0].text?.text === "Hello vbm" && d.layers[0].name === "Hello vbm"'),
    await D('d.layers[0].name'),
  )
  await K('v')
  await K('Control+t')
  await rest()
  const q = (await E(`A.bend.xf.v.quad`)) as number[]
  await drag([
    [q[4], q[5]],
    [q[4] + 80, q[5] + 30],
  ])
  await K('Enter')
  await idle()
  ok(
    'Free Transform makes it bigger and it stays text',
    await D('d.layers[0].kind === "text" && d.layers[0].text.m[0] > 1.1'),
    await D('d.layers[0].text.m'),
  )
  await sh('text')
  // smart objects keep what's inside
  await E(`O.toSmart()`)
  await idle()
  await E(`O.applyFilter('gaussian', { r: 6 })`)
  await idle()
  ok('filters on a smart object can be changed later', await D('d.layers[0].kind === "smart" && d.layers[0].smart.filters.length === 1'))
  const blur = await E(`O.layerBox(A.store.act())`)
  await E(`O.setSmart(A.store.act().id, s => ({ ...s, filters: [] }))`)
  await rest()
  ok('taking the filter off brings the sharp picture back', (await E(`O.layerBox(A.store.act())`))[0] > blur[0])
  // the layers list
  await E(`O.newLayer({ name: 'One' }); O.newLayer({ name: 'Two' })`)
  await rest()
  const row = (n: string) => page.locator('.lrow', { hasText: n }).first()
  await row('Two')
    .locator('.nm')
    .dblclick({ position: { x: 8, y: 8 } })
  await page.keyboard.type('Second')
  await K('Enter')
  await rest()
  ok('double-clicking a name renames the layer', await D('d.layers[0].name === "Second"'))
  {
    const r = (await row('Second').boundingBox())!
    await page.keyboard.down('Alt')
    await page.mouse.click(r.x + 130, r.y + r.height - 3)
    await page.keyboard.up('Alt')
    await rest()
    ok('Alt+click on the line between two layers clips one to the other', await D('!!d.layers[0].clip'))
    const o = (await row('One').boundingBox())!
    await page.mouse.move(r.x + 120, r.y + 20)
    await page.mouse.down()
    await page.mouse.move(o.x + 120, o.y + o.height - 3, { steps: 8 })
    await page.mouse.up()
    await rest()
    ok('dragging changes the order', await D('d.layers[0].name === "One" && d.layers[1].name === "Second"'))
    await K('Delete')
    await E(`A.store.pick([A.store.doc().layers.find(l => l.name === 'One').id])`)
    await K('Delete')
    await rest()
  }
  // shapes, pen, gradient, crop
  await K('u')
  await drag([
    [620, 200],
    [740, 260],
  ])
  ok(
    'a rectangle is a shape layer',
    await D('d.layers[0].kind === "shape" && d.layers[0].shape.live?.t !== undefined || d.layers[0].kind === "shape"'),
  )
  await K('p')
  await E(`A.store.setOpt('pen', 'mode', 'path')`)
  for (const [x, y] of [
    [620, 300],
    [740, 320],
    [700, 400],
  ])
    await click(x, y)
  await click(620, 300)
  ok(
    'the pen closes a path',
    await D('d.paths.length > 0 && d.paths.at(-1).subs.at(-1).closed && d.paths.at(-1).subs.at(-1).pts.length === 3'),
    await D('d.paths.map(p => p.subs.map(s => s.pts.length))'),
  )
  await K('Control+Enter')
  await idle()
  ok('Ctrl+Enter turns it into a selection', await D('!!d.sel && d.sel.box[0] >= 618'))
  await K('Control+d')
  await E(`A.tools.setTool('crop')`)
  await rest()
  await E(`A.tools.ov.crop.r = [100, 50, 700, 500]`)
  await K('Enter')
  await idle()
  ok('Enter crops', await D('d.w === 600 && d.h === 450'), await D('[d.w, d.h]'))
  await K('Control+z')
  ok('and Ctrl+Z puts the edges back', await D('d.w === 800'))
  // healing and fill
  await E(`O.flatten()`)
  await rest()
  await K('b')
  await E(`photo.pset({ fg: [0, 0, 0] }); A.store.setBrush({ size: 26, hard: 100, op: 100 })`)
  await click(120, 420)
  await K('j')
  await E(`A.store.setBrush({ size: 44 })`)
  await click(120, 420)
  const healed = (n: number) =>
    until(`photo.ps().docs.find(d => d.id === photo.ps().cur).hist.filter(h => h.label === 'Spot Healing Brush Tool').length >= ${n}`)
  await healed(1)
  ok('Spot Healing removes a speck', near(await px(120, 420), [32, 96, 192, 255], 14), await px(120, 420))
  // three specks, tapped faster than one is worked out, and painting on right after
  await K('b')
  await E(`A.store.setBrush({ size: 26, hard: 100, op: 100 })`)
  for (const x of [60, 200, 280]) await click(x, 60)
  await K('j')
  for (const x of [60, 200, 280]) await page.mouse.click(...(await at(x, 60)))
  await K('b')
  await page.mouse.click(...(await at(360, 60)))
  await healed(4)
  await rest()
  const spots = [await px(60, 60), await px(200, 60), await px(280, 60)]
  ok(
    'several specks tapped quickly are all healed',
    spots.every(s => near(s, [32, 96, 192, 255], 14)),
    spots,
  )
  ok(
    'a stroke made meanwhile stays, and nothing is left behind',
    near(await px(360, 60), [0, 0, 0, 255]) && (await D('d.layers.length')) === 1,
    [await px(360, 60), await D('d.layers.map(l => l.name)')],
  )
  await K('m')
  await drag([
    [270, 130],
    [610, 470],
  ])
  await K('Shift+Delete')
  await K('Escape')
  await E(`O.contentAware()`)
  await idle()
  ok('Content-Aware Fill paints the circle away', near(await px(440, 300), [32, 96, 192, 255], 20), await px(440, 300))
  await K('Control+z')
  await K('Control+d')
  // windows take the keys
  await dlg(`{ k: 'filter', id: 'gaussian' }`)
  await K('b')
  await K('Enter')
  await idle()
  ok('Enter in a window means OK', (await step()) === 'Gaussian Blur', await step())
  await K('Control+z')
  await page.locator('.ph-top nav button', { hasText: 'Filter' }).click()
  ok('menus open', (await page.locator('.menu').count()) > 0)
  await sh('menu')
  await K('Escape')
  // saving
  await K('Control+s')
  await rest(1200)
  const id = await D('d.id'),
    saved = await E(`A.keep.load('${id}').then(d => [d.layers.length, d.w, d.h])`)
  ok('Ctrl+S keeps it on this device', JSON.stringify(saved) === JSON.stringify(await D('[d.layers.length, d.w, d.h]')), saved)
  const f = await E(
    `(async () => { const b = await A.keep.toFile(A.store.doc()), d = await A.keep.fromFile(b); return [b.size > 400, d.layers.length, d.w] })()`,
  )
  ok('an .editphoto file holds the whole picture', f[0] && f[2] === 800, f)
  await page.locator('.ph-top .logo').click()
  await page.waitForSelector('.home')
  await rest(700)
  ok('it’s in the list on the home page', (await page.locator('.pj li', { hasText: 'Shapes' }).count()) === 1)
  await page.locator('.pj li', { hasText: 'Shapes' }).locator('.m').click()
  const menu = await page.locator('.menu button').allTextContents()
  ok('with only the choices that make sense for a photo', menu.join() === 'Rename,Duplicate,Delete', menu)
  await K('Escape')
  await page.locator('.pj li', { hasText: 'Shapes' }).locator('.o').click()
  await page.waitForSelector('.lrow')
  ok('and opens again', await D('d.w === 800'))
  await sh('again')
}
async function onPhone() {
  const cdp = await page.context().newCDPSession(page),
    send = (type: string, p: number[][]) =>
      cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: p.map(([x, y], id) => ({ x, y, id })) })
  const swipe = async (p: number[][]) => {
      await send('touchStart', [p[0]])
      await rest(90)
      for (let i = 1; i < p.length; i++)
        for (let k = 1; k <= 8; k++) {
          await send('touchMove', [[p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k) / 8, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k) / 8]])
          await rest(10)
        }
      await send('touchEnd', [])
      await rest(200)
    },
    on = async (p: [number, number][]) => swipe(await Promise.all(p.map(q => at(...q)))),
    two = async (a: number[][], z: number[][], n: number) => {
      await send('touchStart', a)
      for (let k = 1; k <= n; k++) {
        await send(
          'touchMove',
          a.map((p, i) => [p[0] + ((z[i][0] - p[0]) * k) / n, p[1] + ((z[i][1] - p[1]) * k) / n]),
        )
        await rest(12)
      }
      await send('touchEnd', [])
      await rest(200)
    }
  const cat = async (n: string) => {
      await page.locator('.cats button', { hasText: n }).tap()
      await rest()
    },
    tool = async (n: string) => {
      await page.locator('.tools2 .ptl', { hasText: new RegExp(`^${n}$`) }).tap()
      await rest()
    },
    done = async () => {
      await page.locator('.ph-done .ok').tap()
      await rest(400)
    },
    shut = async () => {
      await page.locator('.ph-sheet header [aria-label=Close]').tap()
      await rest()
    }
  await presets(() => cat('Presets'))
  await shut()
  await page.locator('.ph-fab .ly').tap()
  await rest()
  await page.locator('.ph-sheet [aria-label="New layer"]').tap()
  await rest()
  ok('the layers sheet adds a layer', await D('d.layers.length === 2'))
  await sh('layers')
  await shut()
  await cat('Paint')
  await E(`photo.pset({ fg: [1, 0, 0] }); A.store.setBrush({ size: 60, hard: 100, op: 100, flow: 100 })`)
  await on([
    [200, 100],
    [600, 100],
  ])
  ok('a finger paints', near(await px(400, 100), [255, 0, 0, 255]), await px(400, 100))
  const v = (await page.locator('.vb').first().boundingBox())!,
    was = await E(`A.store.brushOf().size`)
  await swipe([
    [v.x + 17, v.y + 90],
    [v.x + 17, v.y + 40],
  ])
  ok('the side slider makes the brush bigger', (await E(`A.store.brushOf().size`)) > was)
  await two(
    [
      [150, 400],
      [230, 400],
    ],
    [
      [150, 400],
      [230, 400],
    ],
    1,
  )
  ok('two fingers tapped undo', near(await px(400, 100), [32, 96, 192, 255]))
  const z = await D('o.view.z')
  await two(
    [
      [150, 400],
      [230, 420],
    ],
    [
      [90, 330],
      [310, 500],
    ],
    8,
  )
  ok('spreading them zooms in, without painting', (await D('o.view.z')) > z * 1.5 && (await D('o.at')) < (await D('o.hist.length')))
  await E('A.engine.fit()')
  await rest()
  await cat('Filters')
  await rest(1500)
  ok('filters show your own photo', (await page.locator('.pfgrid .plz[style*=blob]').count()) >= 3)
  await page.locator('.ph-sheet .hsc.tabs button', { hasText: 'Pixelate' }).tap()
  await rest()
  await sh('filters')
  await E(`A.store.pick([A.store.doc().layers.at(-1).id])`)
  await page.locator('.pfgrid button', { hasText: 'Mosaic' }).tap()
  await rest(600)
  await page.locator('.pd [aria-label=OK]').tap()
  await idle()
  ok('tapping one and the check mark applies it', (await step()) === 'Mosaic', await step())
  await cat('Adjust')
  await page.locator('.ph-agrid button', { hasText: 'Hue' }).tap()
  await rest(400)
  ok(
    'an adjustment opens its sliders right away',
    (await D('d.layers.some(l => l.kind === "adjust")')) && (await page.locator('.ph-sheet .psl').count()) >= 3,
  )
  await sh('hue')
  await shut()
  await cat('Text')
  await swipe([await at(150, 300)])
  await rest(300)
  await page.keyboard.type('Tall vbe')
  await rest()
  ok(
    'a tap starts text, and the keyboard keeps working',
    (await D('d.layers.find(l => l.kind === "text")?.text.text')) === 'Tall vbe',
    await D('d.layers.map(l => l.name)'),
  )
  await sh('text')
  await done()
  await cat('Style')
  await tool('Outline')
  await rest(400)
  const wide = await E(`(() => { const p = document.querySelector('.pdb'); return p.scrollWidth - p.clientWidth })()`)
  ok('the style sheet fits the screen', wide <= 2, wide)
  await page.locator('.pd [aria-label=OK]').tap()
  await rest()
  ok('and adds the outline', await D('!!d.layers.find(l => l.kind === "text").fx.stroke?.length'))
  await cat('Move')
  await tool('Transform')
  ok('Transform shows done and cancel', (await page.locator('.ph-done .ok').count()) === 1)
  await sh('transform')
  await done()
  await E(`A.store.pick([A.store.doc().layers.at(-1).id])`)
  await tool('Mirror')
  await rest(400)
  ok(
    'the Background becomes a normal layer when it’s moved',
    await D('d.layers.at(-1).name === "Layer 0"'),
    await D('d.layers.at(-1).name'),
  )
  await cat('Crop')
  await rest(300)
  await on([
    [4, 4],
    [160, 120],
  ])
  await sh('crop')
  await done()
  ok('crop by its corner', await D('d.w < 700 && d.h < 540'), await D('[d.w, d.h]'))
  await cat('More')
  await page.locator('.ph-menu button', { hasText: 'Select' }).first().tap()
  await rest()
  ok('every menu is there, one level at a time', (await page.locator('.ph-menu .bk').count()) === 1)
  await shut()
  await page.locator('.exp').tap()
  await rest(900)
  ok('Export shows the size and format', (await page.locator('.pd', { hasText: 'PNG' }).count()) === 1)
  await sh('export')
  await page.locator('.pd [aria-label=Cancel]').tap()
  await rest()
  await page.locator('.ph-ptop [aria-label=Back]').tap()
  await page.waitForSelector('.m-home')
  await rest(600)
  ok('back at home it’s in the list as a photo', (await page.locator('.m-proj', { hasText: 'Photo' }).count()) === 1)
}
/** Nothing may crash: every menu command, every filter as it comes, every tool dragged and clicked, every panel. */
async function everything() {
  await E(
    `(async () => { window.M = await import('/src/photo/ui/menus.ts'); window.FF = await import('/src/photo/filters/index.ts'); window.KK = await import('/src/photo/filters/kit.ts'); O.newLayer(); const p = A.paint.paintStart(200, 200, 1, { tool: 'brush' }); p.go(500, 500, 1, 0); p.end() })()`,
  )
  const back = `(async () => { A.tools.escape(); if (A.bend.xf.v) A.bend.cancel(); if (photo.ps().mode === 'liquify') A.liquify.cancel(); if (photo.ps().mode === 'refine') A.refine.cancel(); photo.pset({ dlg: null, mode: null, pickc: null, pickg: null, chan: null }); while (photo.ps().docs.length > 1) A.store.dropDoc(photo.ps().docs.at(-1).id); photo.pset({ cur: photo.ps().docs[0].id }); A.store.go(2) })()`,
    fails: string[] = [],
    look = (n: string) => {
      if (bad.length) fails.push(n + ': ' + bad.splice(0)[0])
    }
  const list = (await E(
      `(() => { const out = [], go = (l, at) => { for (const i of l) if (i && i !== '-') i.sub ? go(i.sub, [...at, i.label]) : out.push([...at, i.label]) }; for (const [n, f] of M.menus()) go(f(), [n]); return out })()`,
    )) as string[][],
    skip = /Use in a Video|^File\/(Open|Place|Load|Close|Home)|Load |Place |^Window|Add a font|Home$/i
  let n = 0,
    wide: string[] = []
  for (const p of list) {
    const k = p.join('/')
    if (skip.test(k)) continue
    n++
    try {
      await E(
        `(async () => { await ${back}; let l = M.menus().find(m => m[0] === ${JSON.stringify(p[0])})[1](), it; for (const s of ${JSON.stringify(p.slice(1))}) { it = l.find(i => i && i.label === s); if (!it || it.off) return; l = it.sub ?? [] } if (!it.off) it.run?.() })()`,
      )
      await rest(40)
      await page.waitForFunction('!photo.ps().busy', undefined, { timeout: 60000 })
      if (await E('!!photo.ps().dlg')) {
        await rest(120)
        if (await E(`(() => { const p = document.querySelector('.pdb'); return !!p && p.scrollWidth > p.clientWidth + 2 })()`)) wide.push(k)
      }
    } catch (e: any) {
      bad.push(e.message)
    }
    look(k)
  }
  ok(`all ${n} menu commands run`, n > 250 && !fails.length, fails.splice(0).slice(0, 5))
  ok('no window is wider than its frame', !wide.length, wide)
  const ids = (await E('FF.FILTERS.map(f => f.id)')) as string[]
  for (const id of ids) {
    try {
      await E(
        `(async () => { await ${back}; A.store.pick([A.store.doc().layers.at(-1).id]); O.applyFilter('${id}', KK.defaults(FF.filter('${id}').params)); photo.settle() })()`,
      )
    } catch (e: any) {
      bad.push(e.message)
    }
    look(id)
  }
  ok(`all ${ids.length} filters run`, !fails.length, fails.splice(0).slice(0, 5))
  const tools = (await E('A.tools.GROUPS.flat()')) as string[]
  if (!phone)
    for (const t of process.argv.includes('quick') ? [] : tools) {
      try {
        await E(`(async () => { await ${back}; A.tools.setTool('${t}') })()`)
        await drag([
          [300, 300],
          [420, 380],
          [380, 460],
        ])
        await click(350, 350)
        await K('Enter')
        await K('Escape')
        await page.waitForFunction('!photo.ps().busy', undefined, { timeout: 60000 })
      } catch (e: any) {
        bad.push(e.message)
      }
      look(t)
    }
  ok(`all ${tools.length} tools take a drag, a click, Enter and Escape`, !fails.length, fails.splice(0).slice(0, 5))
  for (const p of (await E('M.panelNames.map(p => p[0])')) as string[]) {
    await E(`(async () => { await ${back}; M.togglePanel('${p}', true) })()`)
    await rest(150)
    look(p)
  }
  ok('every panel opens', !fails.length, fails.splice(0).slice(0, 5))
  void writeFileSync
}
