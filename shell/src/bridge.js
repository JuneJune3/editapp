// What the page can ask the desktop shell for. Everything goes through app://editapp/_ea/, which only the shell answers.
(() => {
  if (location.protocol !== 'app:' || top !== self) return
  const web = chrome.webview, get = fetch, on = {}, hear = (k, f) => (on[k] ??= new Set()).add(f)
  // Closing waits for what is still being saved. After that the shell stops answering, and nobody is left to tell.
  const saving = new Set(), saves = /^(setData|saveProject|saveFile|write)\b/; let leaving = false
  const send = (path, body) => get('app://editapp/_ea/' + path, { method: 'POST', body }).catch(e => { if (leaving) return new Promise(() => {}); throw e })
  const post = async (path, body) => {
    const job = send(path, body); if (saves.test(path)) { saving.add(job); const done = () => saving.delete(job); job.then(done, done) }
    const r = await job; if (r.status !== 200) throw new Error(await r.text()); return r
  }
  const call = n => async (...a) => (await post(n, JSON.stringify(a))).json()
  const paths = new Map(); let id = 0
  web.addEventListener('message', e => {
    const m = e.data
    if (m.k === 'path') { paths.get(m.id)?.(m.v); paths.delete(m.id) } else for (const f of on[m.k] ?? []) f(m.v)
  })
  const names = ['size', 'pickMedia', 'relink', 'openProject', 'saveProject', 'openText', 'writer', 'close', 'reveal', 'getData', 'setData', 'link', 'signin', 'win', 'update', 'clipReady', 'clipSetup', 'clipFetch', 'clipCancel', 'clipShow']
  const desktop = Object.freeze({
    ...Object.fromEntries(names.map(n => [n, call(n)])),
    version: '%VERSION%',
    reallyClose: async () => { await Promise.race([Promise.allSettled([...saving]), new Promise(r => setTimeout(r, 3000))]); leaving = true; await post('reallyClose', '[]') },
    read: async (p, s, e) => new Uint8Array(await (await post('read', JSON.stringify([p, s, e]))).arrayBuffer()),
    write: async (id, data, pos) => { await post(`write?id=${id}&pos=${pos}`, data) },
    saveFile: async (name, kind, data) => (await post(`saveFile?name=${encodeURIComponent(name)}&kind=${encodeURIComponent(kind)}`, data)).json(),
    // Windows itself says where a picked or dropped file is; the page can't make a path up
    pathFor: f => new Promise(ok => { const n = ++id; paths.set(n, ok); web.postMessageWithAdditionalObjects({ id: n }, [f]) }),
    onClose: f => hear('ask-close', f),
    onOpen: f => { hear('open', f); void call('ready')() },
    onAuth: f => hear('auth', f),
    onClip: f => { hear('clip', f); return () => on.clip.delete(f) },
  })
  Object.defineProperty(window, 'desktop', { value: desktop, writable: false, configurable: false })
})()
