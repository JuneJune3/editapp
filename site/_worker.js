// Only on the private test branch: nothing opens without the owner's link. The link itself is never kept here, only its fingerprint.
const PRINT = '51e95eee87963e5a4b55aeafce17f2c6c140b78b50adb7aabf9ae2c2249194a1'
const print = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const HIDE = { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }
export default {
  async fetch(req, env) {
    const u = new URL(req.url), link = u.pathname.match(/^\/me\/([\w-]{20,80})$/)?.[1]
    if (link && await print(link) === PRINT) return new Response(null, { status: 302, headers: { ...HIDE, Location: '/app/', 'Cache-Control': 'no-store', 'Set-Cookie': `__Host-me=${link}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } })
    const mine = (req.headers.get('Cookie') ?? '').match(/(?:^|; )__Host-me=([\w-]{20,80})/)?.[1]
    if (!mine || await print(mine) !== PRINT) return new Response('This page is private.', { status: 404, headers: { ...HIDE, 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })
    // The app normally keeps a copy of itself for offline use, which made this page show the last version first. Here it always gets the newest.
    if (u.pathname === '/app/sw.js') return new Response(`self.oninstall = () => self.skipWaiting(); self.onactivate = e => e.waitUntil((async () => { const old = (await caches.keys()).filter(k => k.startsWith('editapp-') && !k.startsWith('editapp-packs')); for (const k of old) await caches.delete(k); await self.registration.unregister(); if (old.length) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url) })())`, { headers: { ...HIDE, 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' } })
    const r = await env.ASSETS.fetch(req), out = new Response(r.body, r); for (const k in HIDE) out.headers.set(k, HIDE[k]); out.headers.set('Cache-Control', 'private, no-cache'); return out
  },
}
