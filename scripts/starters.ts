// Makes the moving previews of the ready-made templates (public/tpl) and the templates page of the website (site/templates).
//   npx tsx scripts/starters.ts            everything
//   npx tsx scripts/starters.ts s-dump     only that one
//   npx tsx scripts/starters.ts --page     only the website page
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { open } from '../tests/browser'
import { writePage } from './page'
const only = process.argv.slice(2).filter(a => !a.startsWith('-')), pageOnly = process.argv.includes('--page')
/** Which films go into which template, in the order of its spots. */
const FILL: Record<string, string[]> = {
  's-recap': ['snow', 'coffee', 'forest', 'balloons', 'beach', 'skate', 'sunset', 'hoops', 'drive', 'concert', 'city', 'headphones'], 's-velocity': ['night', 'skate', 'drive', 'concert', 'hoops', 'city'], 's-flash': ['night', 'concert', 'city', 'skate', 'hoops', 'drive', 'concert', 'city', 'night'],
  's-swing': ['night', 'city', 'concert', 'drive', 'sunset'], 's-dump': ['beach', 'coffee', 'sunset', 'balloons', 'skate', 'forest', 'snow', 'concert'], 's-grid': ['beach', 'balloons', 'coffee', 'skate', 'sunset'], 's-slow': ['sunset', 'forest', 'coffee', 'balloons', 'snow'], 's-cover': ['sunset'],
  's-words': ['city', 'skate', 'sunset'], 's-quote': ['forest'], 's-top3': ['concert', 'coffee', 'beach', 'balloons'], 's-tape': ['drive', 'skate', 'beach', 'concert'], 's-day': ['snow', 'coffee', 'beach', 'sunset', 'city'], 's-intro': ['drive', 'skate', 'concert', 'balloons'], 's-reel': ['night', 'skate', 'drive', 'hoops'],
  's-3dcube': ['beach', 'sunset', 'city', 'skate', 'balloons', 'forest'], 's-3dtunnel': ['night', 'concert', 'city', 'sunset', 'beach', 'skate', 'snow', 'balloons'], 's-3dwall': ['beach', 'coffee', 'sunset', 'city', 'balloons', 'forest', 'skate', 'snow'], 's-3droom': ['sunset', 'beach', 'city', 'forest', 'snow'], 's-3dplanets': ['sunset', 'beach', 'forest', 'snow'], 's-3dstack': ['beach', 'coffee', 'sunset', 'balloons', 'skate', 'city'],
  's-player': ['hoops'], 's-bday': ['balloons', 'concert', 'beach', 'coffee'], 's-love': ['sunset', 'balloons', 'beach', 'snow'], 's-drop': ['headphones', 'headphones'], 's-before': ['room2', 'room1'],
}
const { page, close } = await open('?pro'); await page.waitForSelector('.m-choose, .home'); await page.click('text=Pro style').catch(() => {}); await page.waitForSelector('.home')
const list = await page.evaluate(async () => { const S: any = await import('/src/templates/starters.ts' as any); return S.STARTERS.map(({ build: _b, ...s }: any) => ({ ...s, slots: S.spots(S.starterDoc(s.id)) })) }) as any[]
mkdirSync('public/tpl', { recursive: true }); if (!only.length) writePage(list)
if (!pageOnly) {
  await page.evaluate(async () => {
    const { film, shapeFor }: any = await import('/scripts/scenes.ts' as any), M: any = await import('/src/engine/media.ts' as any), W = window as any; W.film = {}
    /** The clip or picture of a scene that's shaped like the spot it goes in. */
    W.filmFor = async (n: string, spot: any) => { const s = shapeFor(spot.w || 1080, spot.h || 1920), k = n + '-' + s; W.film[k] ??= await film(n, s).then(async (f: any) => ({ v: await M.probe('film-' + k, n + '.mp4', { blob: f.clip }), i: await M.probe('still-' + k, n + '.png', { blob: f.still }) })); return W.film[k][spot.kind === 'image' ? 'i' : 'v'] }
  })
  for (const s of list) {
    if (only.length && !only.includes(s.id)) continue
    const r = await page.evaluate(async ({ s, fill }: any) => {
      const S: any = await import('/src/templates/starters.ts' as any), D: any = await import('/src/templates/doc.ts' as any), E: any = await import('/src/engine/exporter.ts' as any), A: any = await import('/src/templates/api.ts' as any), P: any = await import('/src/ui/persist.ts' as any), W = window as any, p = S.starterDoc(s.id), id = p.order[0]
      const spots = Object.keys(p.assets).filter(k => p.assets[k].kind !== 'audio'); for (const [i, k] of spots.entries()) { const from = p.assets[k], to = await W.filmFor(fill[i % fill.length], from); for (const c of Object.values(p.comps) as any[]) for (const l of c.layers) if (l.asset === k || Object.values(l.mesh?.pics ?? {}).includes(k)) D.refit(l, from, to); delete p.assets[k]; p.assets[to.id] = to } for (const c of Object.values(p.comps) as any[]) c.layers = c.layers.filter((l: any) => l.asset !== 'song'); delete p.assets.song
      await P.fontsOf(p); await document.fonts.ready; const enc = async (b: Blob) => { const a = new Uint8Array(await b.arrayBuffer()); let o = ''; for (let i = 0; i < a.length; i += 8192) o += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(o) }
      const v = await E.exportMp4(p, { comp: id, height: s.w > s.h ? 360 : 640, fps: 24, mbps: 8, range: [0, s.dur], samples: 5 }, () => {}).done; if (!v.ok) throw new Error('no video'); const cover = await A.still(p, id, s.at); return { v: await enc(v.blob), j: await enc(cover) }
    }, { s, fill: FILL[s.id] }) as any
    writeFileSync(`/tmp/${s.id}.mp4`, Buffer.from(r.v, 'base64')); execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', `/tmp/${s.id}.mp4`, '-an', '-vf', s.w > s.h ? 'scale=640:-2' : 'scale=360:-2', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '31', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `public/tpl/${s.id}.mp4`]); writeFileSync(`public/tpl/${s.id}.jpg`, Buffer.from(r.j, 'base64')); console.log(s.id, Math.round(statSync(`public/tpl/${s.id}.mp4`).size / 1024), 'KB,', Math.round(statSync(`public/tpl/${s.id}.jpg`).size / 1024), 'KB')
  }
}
await close(); process.exit(0)
