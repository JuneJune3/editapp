// Saving as anything but a video, opening projects made elsewhere, and getting deleted projects back.
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const phone = process.argv.includes('phone'),
  { page, close } = await open('index.html', phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, phone)
page.setDefaultTimeout(20000)
const tag = phone ? '-p' : ''
const ea = (f: string) => page.evaluate(`(e => ${f})(window.ea)`) as Promise<any>,
  w = (t: number) => page.waitForTimeout(t),
  mod = (p: string, f: string) => page.evaluate(`import('/src/${p}').then(async m => ${f})`) as Promise<any>
const files = async (click: () => Promise<unknown>, f: string[]) => {
  const [c] = await Promise.all([page.waitForEvent('filechooser'), click()])
  await c.setFiles(f)
}
await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
await page.waitForSelector(phone ? '.m-home' : '.home')
if (phone) {
  await page.click('.m-new')
  await files(() => page.click('text=Create').then(() => page.locator('.m-first, .m-add').first().click()), ['tests/media/clip.mp4'])
} else {
  await page.click('button:has-text("Create")')
  await page.waitForSelector('.tl')
  await w(500)
  await files(() => page.keyboard.press('Control+i'), ['tests/media/clip.mp4'])
  await page.dblclick('.it:has-text("clip.mp4")')
}
await page.waitForFunction(`window.ea.comp().layers.some(l => l.type === 'video')`)
await ea(`e.editComp('t', c => { c.dur = 2; for (const l of c.layers) l.out = Math.min(l.out, 2) })`)
await w(300)
const start = async (fmt: string) => {
  await page.click(phone ? '.m-top .ex' : '.top button:has-text("Export")')
  await page.click(`.fmts button:has-text("${fmt}")`)
  await w(150)
}
const go = async (t = 60000) => {
    if (phone) {
      const q = page.waitForEvent('download', { timeout: t })
      await page.click('.m-btns .pri')
      page
        .locator('.m-exp button:has-text("Download")')
        .click({ timeout: t })
        .catch(() => {})
      const d = await q,
        p = `test-out/${d.suggestedFilename()}`
      await d.saveAs(p)
      return p
    }
    const [d] = await Promise.all([
      page.waitForEvent('download', { timeout: t }),
      page.click(phone ? '.m-btns .pri' : '.modal footer .pri, .modal footer button:has-text("Save picture")'),
    ])
    const p = `test-out/${d.suggestedFilename()}`
    await d.saveAs(p)
    return p
  },
  shut = async () => {
    await w(400)
    await page.keyboard.press('Escape')
    await w(150)
    await ea('e.set({ dialog: null })')
    if (phone) {
      const b = page.locator('.m-exp button:has-text("Done"), .m-sheet button[aria-label="Done"]').first()
      if (await b.count()) await b.click().catch(() => {})
      await w(300)
    }
  }
const probe = (p: string, k: string) =>
  execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=' + k, '-of', 'csv=p=0', p])
    .toString()
    .trim()
await start('GIF')
await page.screenshot({ path: `test-out/fmt${tag}.png` })
const gif = await go()
const gi = probe(gif, 'width,height,nb_read_frames')
ok('a GIF, 15 pictures a second', readFileSync(gif).toString('latin1', 0, 6) === 'GIF89a' && /,(29|30)$/.test(gi), gi)
await shut()
await start('Image sequence')
const zip = await go()
const names = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n')
ok('an image sequence, numbered', names.length === 60 && /0001\.png$/.test(names[0]), `${names.length} ${names[0]}`)
execFileSync('unzip', ['-tq', zip])
await shut()
await start('This frame')
const pic = await go()
const c = await ea('[e.comp().w, e.comp().h]')
ok('the picture at the playhead', probe(pic, 'width,height') === c.join(','), pic)
await shut()
await start('XML')
const xml = await go()
const xt = readFileSync(xml, 'utf8')
ok('the layers as XML', /<scene /.test(xt) && /clip\.mp4/.test(xt), xt.length)
await shut()
await start('Project + clips')
const pack = await go()
const pn = execFileSync('unzip', ['-Z1', pack]).toString()
ok('a project with its clips inside', /project\.json/.test(pn) && /media\//.test(pn), pack)
await shut()
if (!phone) {
  await start('GIF')
  await page.click('button:has-text("Save as my default")')
  await shut()
  await w(300)
  ok('choices can be the default', (await mod('account/settings.ts', `m.setting('out')`))?.fmt === 'gif')
  await mod('account/settings.ts', 'm.change({ out: null })')
}
// opening things
const comps = () =>
    ea(
      `Object.values(e.get().project.comps).map(c => ({ w: c.w, h: c.h, dur: c.dur, l: c.layers.map(l => ({ t: l.type, n: l.name, in: l.in, out: l.out, pos: l.p.pos?.v, k: l.p.pos?.k?.length ?? 0, text: l.text?.text, fx: l.effects.map(f => f.type), s: l.p.speed?.v })) }))`,
    ),
  bring = async (f: string[]) => {
    await mod('bring/Import.tsx', 'm.openBring()')
    await files(() => page.click('button:has-text("Choose files")'), f)
  }
await mod('ui/library.ts', 'm.goHome?.()')
const before = await comps()
await bring([pack])
await w(1500)
ok(
  'the package opens again, clips and all',
  JSON.stringify((await comps())[0].l.map((l: any) => l.t)) === JSON.stringify(before[0].l.map((l: any) => l.t)) &&
    (await ea('Object.values(e.get().project.assets).every(a => !e.get().missing.includes(a.id))')),
)
writeFileSync(
  'test-out/scene.xml',
  `<?xml version='1.0' encoding='UTF-8' ?>
<scene title="Two clips" width="1080" height="1920" exportWidth="1080" exportHeight="1920" bgcolor="#ff101010" totalTime="4000" fps="30" amver="1"><shape id="1" label="Box" startTime="0" endTime="4000" fillType="color" s=".rect"><transform><location><kf t="0" v="540,300,0"/><kf t="0.5" v="540,1500,0" e="cubicBezier 0.3 0.0 0.2 1.0"/></location><rotation value="15"/></transform><fillColor value="#ffff6b45"/><property name="size" type="vec2" value="300,200"/><effect id="com.alightcreative.effects.shake" locallyApplied="false"><property name="mag" type="float" value="20"/></effect></shape><text id="2" label="Hello" startTime="1000" endTime="3000" size="40" align="center" wrapWidth="800"><transform><location value="540,960,0"/></transform><fillColor value="#ffffffff"/><content>Hello there</content></text></scene>`.replace(
    /com\.\w+\.effects/,
    'com.editor.effects',
  ),
)
await bring(['test-out/scene.xml'])
await page.waitForSelector('text=Your project is ready')
await page.screenshot({ path: `test-out/bring${tag}.png` })
await page.click('button:has-text("Open project")')
await w(600)
const s = (await comps())[0],
  box = s.l.find((l: any) => l.n === 'Box'),
  hi = s.l.find((l: any) => l.text)
ok(
  'a scene from a phone editor opens with its moves, text and effects',
  s.w === 1080 &&
    s.dur === 4 &&
    box?.k === 2 &&
    box.pos[1] === 300 &&
    box.fx.includes('shake') &&
    /Hello there/.test(hi?.text) &&
    hi.in === 1 &&
    hi.out === 3,
  JSON.stringify(s.l),
)
const U = 1e6,
  seg = (id: string, at: number, len: number, o = {}) => ({
    id,
    material_id: id,
    target_timerange: { start: at * U, duration: len * U },
    source_timerange: { start: 0, duration: len * U },
    speed: 1,
    volume: 1,
    clip: { alpha: 1, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 } },
    extra_material_refs: [],
    ...o,
  })
writeFileSync(
  'test-out/draft_content.json',
  JSON.stringify({
    name: 'My draft',
    fps: 30,
    duration: 3 * U,
    canvas_config: { width: 1080, height: 1920 },
    materials: {
      videos: [{ id: 'v1', path: 'C:/videos/clip.mp4', type: 'video', width: 640, height: 360, duration: 3 * U }],
      texts: [
        {
          id: 't1',
          content: JSON.stringify({ text: 'Big words', styles: [{ size: 15, fill: { content: { solid: { color: [1, 0.5, 0] } } } }] }),
        },
      ],
      audios: [],
      speeds: [{ id: 'sp', speed: 2 }],
    },
    tracks: [
      {
        type: 'video',
        segments: [seg('v1', 0, 1.5, { speed: 2, extra_material_refs: ['sp'], source_timerange: { start: 0, duration: 3 * U } })],
      },
      {
        type: 'text',
        segments: [seg('t1', 0.5, 1, { clip: { alpha: 1, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0.5 } } })],
      },
    ],
  }),
)
await bring(['test-out/draft_content.json'])
await page.waitForSelector('text=isn’t. Pick it')
ok('it asks for the clip that’s missing', true)
await files(() => page.click('.c-sheet button:has-text("Add clips")'), ['tests/media/clip.mp4'])
await page.waitForSelector('text=Your project is ready')
await page.click('button:has-text("Open project")')
await w(800)
const d = (await comps())[0],
  v = d.l.find((l: any) => l.t === 'video'),
  t = d.l.find((l: any) => l.text)
ok(
  'a draft opens with speed, text and places right',
  v?.s === 200 && v.out === 1.5 && t?.pos[1] === 480 && (await ea('e.get().missing.length === 0')),
  JSON.stringify(d.l),
)
writeFileSync('test-out/junk.json', '{"a":1}')
await bring(['test-out/junk.json'])
ok('something else gets a clear answer', /no project EditApp can open/.test(await page.locator('.br-bad').innerText()))
await page.keyboard.press('Escape')
// deleted and back
await w(1800)
await page.click(phone ? '.m-top button' : '.logo, .top .logo')
await page.waitForSelector(phone ? '.m-proj' : '.pj')
const n = phone ? '.m-proj:has-text("My draft")' : '.pj li:has-text("My draft")'
await page.waitForSelector(n)
await mod('ui/library.ts', `{ const it = (await m.list()).find(i => i.name === 'My draft'); await m.remove(it.id) }`)
await page.locator(n).waitFor({ state: 'detached' })
ok('a deleted project leaves the list', true)
await mod('ui/Recover.tsx', 'm.openRecover()')
const row = page.locator('.rc li', { hasText: 'My draft' }).first()
await row.waitFor()
await page.screenshot({ path: `test-out/recover${tag}.png` })
await row.locator('button:has-text("Restore")').click()
await page.keyboard.press('Escape')
await page.waitForSelector(n)
ok('and comes back from Recover', true)
await page
  .locator(n)
  .locator(phone ? '.t' : '.o')
  .click()
await page.waitForFunction(`window.ea.get().view === 'edit' && window.ea.get().project.name === 'My draft'`)
await w(500)
ok('with its clips', await ea('e.get().missing.length === 0 && e.comp().layers.length === 2'))
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
