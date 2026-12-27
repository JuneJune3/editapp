// What the page can ask the desktop shell for. Everything goes through app://editapp/_ea/, which only the shell answers.
(() => {
  if (location.protocol !== 'app:' || top !== self) return
  const web = chrome.webview, get = fetch, on = {}, hear = (k, f) => (on[k] ??= new Set()).add(f)
  const post = async (path, body) => { const r = await get('app://editapp/_ea/' + path, { method: 'POST', body }); if (r.status !== 200) throw new Error(await r.text()); return r }
  const call = n => async (...a) => (await post(n, JSON.stringify(a))).json()
  const paths = new Map(); let id = 0
  web.addEventListener('message', e => {
    const m = e.data
    if (m.k === 'path') { paths.get(m.id)?.(m.v); paths.delete(m.id) } else for (const f of on[m.k] ?? []) f(m.v)
  })
  const names = ['size', 'pickMedia', 'relink', 'openProject', 'saveProject', 'openText', 'writer', 'close', 'reveal', 'getData', 'setData', 'link', 'signin', 'win', 'reallyClose', 'update', 'clipReady', 'clipSetup', 'clipFetch', 'clipCancel', 'clipShow']
  const desktop = Object.freeze({
    ...Object.fromEntries(names.map(n => [n, call(n)])),
    version: '%VERSION%',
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
