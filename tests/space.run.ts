// 3D: shapes with pictures on them, drawing one, a model file, scenes, and moving the camera by saving views and by recording.
import { execFileSync } from 'node:child_process'
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  phone = process.argv.includes('phone'),
  tag = phone ? '-m' : ''
for (const [n, c] of [
  ['red', 'red'],
  ['blue', 'blue'],
])
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=${c}:s=400x300`, '-frames:v', '1', `/tmp/space-${n}.png`])
try {
  const d = await L.device('Kai', { phone }),
    p = d.page,
    E = (f: string) => p.evaluate(f) as Promise<any>,
    layers = () => E(`JSON.parse(JSON.stringify(ea.comp().layers))`) as Promise<any[]>,
    tools = async (panel: string) => {
      await E(`import('/src/ai/Tools.tsx').then(m => m.openTools('${panel}'))`)
      await p.waitForSelector('.ai-tools')
      await p.waitForTimeout(250)
    },
    wait = (ms: number) => p.waitForTimeout(ms),
    /** How much of the picture is close to a color, from 0 to 1. */
    share = (rgb: number[], t?: number) =>
      d.use(
        'ui/playback.ts',
        async (m, { rgb, t }: any, ea) => {
          if (t !== null) ea.set({ time: t })
          await new Promise(r => setTimeout(r, 500))
          const v: HTMLCanvasElement = m.preview.view,
            c = new OffscreenCanvas(120, 120),
            x = c.getContext('2d')!
          x.drawImage(v, 0, 0, 120, 120)
          const q = x.getImageData(0, 0, 120, 120).data
          let n = 0
          for (let i = 0; i < q.length; i += 4) {
            const s = Math.max(q[i], q[i + 1], q[i + 2])
            if (s > 50 && rgb.every((c: number, k: number) => Math.abs(q[i + k] / s - c) < 0.25)) n++
          }
          return n / (q.length / 4)
        },
        { rgb, t: t ?? null },
      ) as Promise<number>
  await wait(500)
  await p.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      Lb: any = await import('/src/ui/library.ts' as any)
    Lb.openNew(F.mkProject('Space', { w: 1080, h: 1080, dur: 6 }))
  })
  await wait(400)
  // ---- a shape
  await tools('space')
  await d.shot('space-shapes' + tag)
  await p.click('.sp-grid button:has-text("Cube")')
  await wait(900)
  let l = (await layers())[0]
  ok('a cube is added, in 3D', l.type === 'mesh' && l.threeD && l.mesh.kind === 'cube')
  ok('and it’s there to see', (await share([1, 0.55, 0.36])) > 0.1, await share([1, 0.55, 0.36]))
  ok('its settings are open', await p.locator('.so').isVisible())
  const files = async (names: string[], go: () => Promise<unknown>) => {
    const [c] = await Promise.all([p.waitForEvent('filechooser'), go()])
    await c.setFiles(names)
    await d.until('!ea.get().busy')
    await wait(500)
  }
  await files(['/tmp/space-red.png'], () => p.click('.so-pics button:has-text("Add picture")'))
  ok('a picture goes on every side', (await share([1, 0, 0])) > 0.1, await share([1, 0, 0]))
  await p.click('.so-sides button:has-text("Left")')
  await files(['/tmp/space-blue.png'], () => p.click('.so-pics button:has-text("Add picture")'))
  const both = [await share([1, 0, 0]), await share([0, 0, 1])]
  ok('and another one on just one side', both[0] > 0.05 && both[1] > 0.02, both)
  await d.shot('space-cube' + tag)
  await p.click('.so-spin button:has-text("Slow")')
  l = (await layers())[0]
  ok('it spins', l.p.rotY.k?.length === 2 && l.p.rotY.k[1].v - l.p.rotY.k[0].v > 150)
  ok('and looks different a moment later', Math.abs((await share([0, 0, 1], 0)) - (await share([0, 0, 1], 2))) > 0.01)
  await p.click('.so-spin button:has-text("Still")')
  await E('ea.set({ time: 0 })')
  await p.locator('.so-size [aria-label="Depth"]').fill('100')
  l = (await layers())[0]
  ok('its size can be changed', l.mesh.dims[2] === 100)
  const sides = JSON.stringify(l.mesh.pics)
  // ---- the camera
  if (phone) {
    await E(`import('/src/mobile/ops.ts').then(m => m.open('cam'))`)
  } else await p.keyboard.press('c')
  await p.waitForSelector('.fly')
  await p.waitForSelector('.cb')
  await wait(300)
  const cam = async () => (await layers()).find(x => x.type === 'camera'),
    b = (await p.locator('.fly').boundingBox())!,
    X = b.x + b.width / 2,
    Y = b.y + b.height * 0.35
  ok('a camera is there', !!(await cam())?.arc)
  const c0 = await cam(),
    drag = async (dx: number, dy: number, o: { shift?: boolean } = {}) => {
      if (o.shift) await p.keyboard.down('Shift')
      await p.mouse.move(X, Y)
      await p.mouse.down()
      for (let i = 1; i <= 6; i++) await p.mouse.move(X + (dx * i) / 6, Y + (dy * i) / 6)
      await p.mouse.up()
      if (o.shift) await p.keyboard.up('Shift')
      await wait(150)
    }
  await p.click('.cb-go button:has-text("Save view")')
  ok('a view is saved', (await cam()).p.pos.k?.length === 1 && (await p.locator('.cb-views span').count()) === 1)
  await E('ea.set({ time: 3 })')
  await drag(140, 40)
  let c = await cam()
  ok('moving it later makes the next one', c.p.pos.k.length === 2 && c.p.poi.k.length === 2 && Math.abs(c.p.pos.k[1].t - 3) < 0.05, c.p.pos)
  const r = (k: any, o: any) => Math.hypot(...k.v.map((v: number, i: number) => v - o.v[i]))
  ok(
    'it went around, not closer',
    Math.abs(r(c.p.pos.k[1], c.p.poi.k[1]) - r(c0.p.pos, c0.p.poi)) < 3 && Math.abs(c.p.pos.k[1].v[0] - c0.p.pos.v[0]) > 200,
    c.p.pos.k[1].v,
  )
  await d.shot('space-cam' + tag)
  await E('ea.set({ time: 4.5 })')
  await p.mouse.move(X, Y)
  await p.mouse.wheel(0, -300)
  await wait(500)
  c = await cam()
  ok('scrolling goes nearer', c.p.pos.k.length === 3 && r(c.p.pos.k[2], c.p.poi.k[2]) < r(c.p.pos.k[1], c.p.poi.k[1]) * 0.85)
  await drag(90, 0, { shift: true })
  c = await cam()
  ok('and shift slides it', Math.abs(c.p.poi.k[2].v[0] - c.p.poi.k[1].v[0]) > 30, c.p.poi.k)
  await p.selectOption('.cb-sel', 'steady')
  ok(
    'how it glides can be picked',
    (await cam()).p.pos.k.every((k: any) => k.e.join() === '0,0,1,1'),
  )
  await p.click('.cb-views [aria-label^="View 3"]')
  await p.click('[aria-label="Remove view 3"]')
  ok('a view can go', (await cam()).p.pos.k.length === 2)
  await E('ea.undo()')
  ok('and come back', (await cam()).p.pos.k.length === 3)
  // ---- recording
  await E('ea.set({ time: 0 })')
  await p.click('.cb-go button:has-text("Record")')
  ok('it counts down', await d.until(`!!document.querySelector('.fly-n')`))
  await p.waitForSelector('.fly-r', { timeout: 10000 })
  await p.mouse.move(X, Y)
  await p.mouse.down()
  for (let i = 1; i <= 16; i++) {
    await p.mouse.move(X + Math.sin(i / 3) * 90, Y + i * 4)
    if (i === 8) await d.shot('space-rec' + tag)
    await wait(60)
  }
  await p.mouse.up()
  await p.click('.cb-go button:has-text("Stop")')
  await wait(500)
  c = await cam()
  const ts = c.p.pos.k.map((k: any) => k.t)
  ok('the move is written down', ts.length > 5 && ts.length === c.p.poi.k.length, ts)
  ok('in order, and the views after it are still there', ts.every((t: number, i: number) => !i || t > ts[i - 1]) && ts.at(-1) > 4.4, ts)
  ok('the playhead goes back', (await E('ea.get().time')) === 0 && !(await E('ea.get().playing')))
  ok('it’s one step to undo', await E(`(ea.undo(), ea.comp().layers.find(l => l.type === 'camera').p.pos.k.length === 3)`))
  await p.click('.cb [aria-label="Back to the front"]')
  if (phone) await E(`import('/src/mobile/ops.ts').then(m => m.close())`)
  else await p.keyboard.press('v')
  ok('leaving puts the camera down', await d.until(`!document.querySelector('.fly')`))
  ok('nothing of it is left over', await E(`import('/src/engine/renderer.ts').then(m => m.live.cam === null)`))
  ok('and the cube is as it was', JSON.stringify((await layers()).find(x => x.type === 'mesh').mesh.pics) === sides)
  // ---- picking it on the picture
  await E('ea.set({ sel: [], time: 0 })')
  await wait(400)
  const box = (await p.locator(phone ? '.m-stage canvas' : '.stage canvas').boundingBox())!
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await wait(200)
  ok('a click picks it', (await E(`ea.comp().layers.find(l => l.id === ea.get().sel[0])?.type`)) === 'mesh')
  // ---- drawing one
  await tools('draw')
  let pad = (await p.locator('.sp-pad').boundingBox())!
  const at = (x: number, y: number): [number, number] => [pad.x + (x / 100) * pad.width, pad.y + (y / 100) * pad.height],
    circle = async (R: number) => {
      await p.mouse.move(...at(50 + R, 50))
      await p.mouse.down()
      for (let i = 1; i <= 40; i++) await p.mouse.move(...at(50 + Math.cos(i / 6.3) * R, 50 + Math.sin(i / 6.3) * R))
      await p.mouse.up()
    }
  await circle(40)
  await circle(18)
  await d.shot('space-draw' + tag)
  await p.click('button:has-text("Make it 3D")')
  await wait(900)
  l = (await layers())[0]
  ok('a drawn shape is solid, with its hole', l.mesh?.kind === 'draw' && l.mesh.paths.length === 2, l.mesh)
  await d.shot('space-drawn' + tag)
  await tools('draw')
  await p.click('button:has-text("Spin it around")')
  await p.click('button:has-text("Tap corners")')
  await wait(200)
  pad = (await p.locator('.sp-pad').boundingBox())!
  for (const q of [
    [50, 10],
    [75, 15],
    [60, 50],
    [80, 90],
    [50, 90],
  ])
    await p.mouse.click(...at(q[0], q[1]))
  await p.click('button:has-text("Make it 3D")')
  await wait(900)
  l = (await layers())[0]
  ok('or spun around', l.mesh?.kind === 'spin' && l.mesh.paths[0].length === 5, l.mesh)
  // ---- a flat shape made solid
  const star = await d.use('ui/store.ts', (m, _a, ea) => {
    const s = m.newLayer('shape', { shape: { kind: 'Star' } })
    return ea.comp().layers.find((l: any) => l.id === s.id).id
  })
  await E(`import('/src/space/solid.ts').then(m => void m.makeSolid(ea.comp().layers.find(l => l.id === '${star}')))`)
  l = (await layers())[0]
  ok('a flat star becomes a solid one', l.mesh?.kind === 'draw' && !(await layers()).some(x => x.id === star))
  // ---- a model
  const obj = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv .5 .5 1\nf 1 2 5\nf 2 3 5\nf 3 4 5\nf 4 1 5\nf 4 3 2 1\n'
  await E(
    `import('/src/space/solid.ts').then(m => m.addModel([new File([${JSON.stringify(obj)}], 'tent.obj')])).then(l => l && ea.editComp('only', c => { c.layers = c.layers.filter(x => x.id === l.id) }))`,
  )
  await d.until('!ea.get().busy')
  l = (await layers())[0]
  ok('a model comes in', l.mesh?.kind === 'file' && l.name === 'tent', l)
  ok('and is there to see', (await share([1, 1, 1], 0.5)) > 0.03, await share([1, 1, 1]))
  await E(`import('/src/space/solid.ts').then(m => m.addModel([new File(['nope'], 'bad.glb')]))`)
  ok('a broken one says so', await d.until(`/couldn’t be opened|damaged/.test(document.body.textContent)`))
  await E(`ea.editComp('fx', c => { c.layers[0].blend = 'screen' })`)
  ok('it can be mixed with what’s behind it', (await share([1, 1, 1])) > 0.03)
  await E('ea.undo()')
  // ---- a whole scene
  await p.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      Lb: any = await import('/src/ui/library.ts' as any)
    Lb.openNew(F.mkProject('Scene', { w: 1080, h: 1920, dur: 3 }))
  })
  await wait(400)
  await tools('scenes')
  await d.until(`[...document.querySelectorAll('.sp-scenes img')].every(i => i.complete && i.naturalWidth)`)
  await d.shot('space-scenes' + tag)
  await p.click('.sp-scenes button:has-text("Picture tunnel")')
  await wait(900)
  let n = await layers()
  ok(
    'a scene has its pictures and its camera',
    n.filter(x => x.mesh).length === 20 && n.some(x => x.type === 'camera' && x.p.pos.k.length === 3),
  )
  ok('and the edit is long enough', (await E('ea.comp().dur')) === 8 && (await E('ea.comp().work[1]')) === 8)
  ok('its empty spots can be filled', /8 empty spots/.test(await p.innerText('.tg-left')))
  await d.use('templates/api.ts', async (m, _a, ea) => {
    const c = new OffscreenCanvas(50, 50)
    c.getContext('2d')!.fillStyle = 'lime'
    c.getContext('2d')!.fillRect(0, 0, 50, 50)
    const f = new File([await c.convertToBlob()], 'lime.png', { type: 'image/png' })
    for (const id of Object.keys(ea.get().project.assets)) await m.fillSlot(id, f)
  })
  ok('with pictures that show up', (await share([0, 1, 0], 1)) > 0.05, await share([0, 1, 0]))
  n = await layers()
  await d.shot('space-scene' + tag)
  // ---- it comes out in the video too
  const out = (await d.use('engine/exporter.ts', async (m, _a, ea) => {
    const r = await m.exportMp4(
      ea.get().project,
      { comp: ea.get().comp, height: 320, fps: 24, mbps: 4, range: [0, 1], samples: 4 },
      () => {},
    ).done
    return { ok: r.ok, n: r.blob?.size ?? 0 }
  })) as any
  ok('and it exports, with motion blur', out.ok && out.n > 8000, out)
  ok('nothing went wrong along the way', !L.errors.length, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
  for (const x of L.browser.contexts().flatMap(c => c.pages())) await x.screenshot({ path: '/tmp/shots/space-stuck.png' }).catch(() => {})
}
const bad = end()
await L.close()
process.exit(bad ? 1 : 0)
