// Google sends people back here after they sign in. This page hands the answer to EditApp and keeps nothing.
(async () => {
  const q = new URLSearchParams(location.hash.slice(1)), $ = id => document.getElementById(id)
  if (location.search) for (const [k, v] of new URLSearchParams(location.search)) if (!q.has(k)) q.set(k, v)   // some errors arrive this way
  history.replaceState(null, '', location.pathname)
  const say = (title, text) => { $('title').textContent = title; $('text').textContent = text }
  const [where, state, pub] = (q.get('state') || '').split('.')
  if (!state) return say('Nothing to do here', 'Open EditApp and sign in from there.')

  // The web app is on this same site, so it can have the answer as it is.
  if (where === 'web') return location.replace('/app/#' + q.toString())

  // The desktop and phone apps get it through a link, so it's locked with the key the app sent along.
  const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  try {
    const EC = { name: 'ECDH', namedCurve: 'P-256' }, id = q.get('id_token')
    let plain
    if (id) { const [h, p, s] = id.split('.').map(un64); plain = new Uint8Array(5 + h.length + p.length + s.length); plain.set([1, h.length >> 8, h.length & 255, p.length >> 8, p.length & 255]); plain.set(h, 5); plain.set(p, 5 + h.length); plain.set(s, 5 + h.length + p.length) }
    else { const j = new TextEncoder().encode(JSON.stringify({ e: q.get('error') || undefined, t: q.get('access_token') || undefined, x: Number(q.get('expires_in')) || undefined })); plain = new Uint8Array(1 + j.length); plain.set(j, 1) }
    const theirs = await crypto.subtle.importKey('raw', un64(pub), EC, false, []), mine = await crypto.subtle.generateKey(EC, true, ['deriveKey'])
    const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: theirs }, mine.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(12)), box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))
    const out = new Uint8Array(65 + 12 + box.length); out.set(new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))); out.set(iv, 65); out.set(box, 77)
    const link = 'editapp://auth#g=' + b64(out) + '&s=' + state
    say(q.get('error') ? 'Sign-in didn’t finish' : 'You’re signed in', 'Going back to EditApp.')
    $('open').href = link; $('open').hidden = false; $('hint').hidden = false
    location.href = link
  } catch { say('That didn’t work', 'Go back to EditApp and try signing in again.') }
})()
