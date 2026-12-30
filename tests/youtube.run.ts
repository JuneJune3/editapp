// Posting end to end against a stand-in YouTube: render, resumable upload with publishAt, Shorts tag, reconnect on 401.
import { open } from './browser'
const { page, close } = await open('index.html', { width: 1400, height: 900 })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const seen: any[] = []
let fail401 = false
await page.route('https://www.googleapis.com/upload/youtube/v3/videos**', async r => {
  const q = r.request()
  seen.push({
    m: q.method(),
    auth: q.headers()['authorization'],
    body: q.method() === 'POST' ? q.postDataJSON() : (q.postDataBuffer()?.length ?? 0),
  })
  if (fail401) return r.fulfill({ status: 401, body: '{}' })
  if (q.method() === 'POST')
    return r.fulfill({
      status: 200,
      headers: {
        location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc',
        'access-control-expose-headers': 'location',
        'access-control-allow-origin': '*',
      },
      body: '',
    })
  return r.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: '{"id":"vid123"}',
  })
})
await page.click('text=Pro style')
await page.waitForSelector('.home')
await page.click('button:has-text("9:16")')
await page.click('button:has-text("Create")')
await page.waitForSelector('.tl')
const r: any = await page.evaluate(async () => {
  const Y = await import('/src/ai/youtube.ts' as any),
    S = await import('/src/cloud/supa.ts' as any),
    P = await import('/src/ui/platform.ts' as any),
    st = (window as any).ea
  // pretend to be signed in with a fresh Google token
  S.useAcc.setState({ me: { id: 'u1', name: 'Test' } })
  S.supa().auth.getSession = async () => ({ data: { session: { user: { id: 'u1' } } } })
  await P.setData('google-token', { t: 'tok-1', at: Date.now(), user: 'u1' })
  const state = await Y.youtubeState()
  st.editComp('t', (c: any) => {
    c.dur = 1.2
    c.work = [0, 1.2]
  })
  const blob = await Y.renderComp(st.get().project, st.get().comp)
  const at = new Date(Date.now() + 864e5).toISOString()
  const id = await Y.uploadToYouTube(blob, { title: 'My clip', description: 'so good #Shorts', publishAt: at })
  await Y.uploadToYouTube(new Blob([new Uint8Array(10)]), {
    title: 'Mine',
    description: '',
    publishAt: at,
    privacy: 'unlisted',
    kids: true,
  })
  return { state, size: blob.size, id, at }
})
ok('connected with the kept token', r.state === 'ready')
ok('rendered an mp4', r.size > 1000, r.size)
ok('upload finished with an id', r.id === 'vid123')
const init = seen.find(s => s.m === 'POST'),
  put = seen.find(s => s.m === 'PUT')
ok('bearer token sent', init?.auth === 'Bearer tok-1')
ok('scheduled with publishAt, private until then', init?.body.status.publishAt === r.at && init?.body.status.privacyStatus === 'private')
ok('the caption goes up exactly as written', init?.body.snippet.description === 'so good #Shorts')
const own = seen.filter(s => s.m === 'POST')[1]?.body.status
ok(
  'who can see it, and made for kids, are your choice',
  own?.privacyStatus === 'unlisted' && own?.selfDeclaredMadeForKids === true && !own?.publishAt,
  JSON.stringify(own),
)
ok('video bytes uploaded', put?.body === r.size, put?.body)
fail401 = true
const e2: any = await page.evaluate(async () => {
  const Y = await import('/src/ai/youtube.ts' as any)
  try {
    await Y.uploadToYouTube(new Blob([new Uint8Array(10)]), { title: 'x', description: '' })
    return 'no error'
  } catch (e: any) {
    return { msg: e.message, state: await Y.youtubeState() }
  }
})
ok('expired token asks to reconnect', (/reconnect/i.test(e2.msg) && e2.state === 'no') || e2.state === 'expired', JSON.stringify(e2))
console.log(bad ? `FAILED ${bad}` : 'all passed')
await close()
if (bad) process.exit(1)
