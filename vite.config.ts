import { createHash } from 'crypto'
import { readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
/** Accounts and shared projects live here; nothing else is reachable from the app. */
const CLOUD = 'https://dkvcuzqrjramglugridj.supabase.co wss://dkvcuzqrjramglugridj.supabase.co'
/** Google for posting, EditApp's own AI, and the two places the offline AI is downloaded from. */
const AI =
  'https://editapp.pages.dev https://raw.githubusercontent.com https://www.googleapis.com https://oauth2.googleapis.com https://editapp-ai.junejuneeditz.workers.dev'
const csp = `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://dkvcuzqrjramglugridj.supabase.co https://lh3.googleusercontent.com https://cdn.discordapp.com; media-src 'self' blob: https://dkvcuzqrjramglugridj.supabase.co; font-src 'self' data: blob:; connect-src 'self' blob: data: ${CLOUD} ${AI}; object-src 'none'; base-uri 'none'`
/** The background remover (19 MB) isn't part of the offline copy. It's kept in a cache of its own once someone uses it or downloads it. */
const pack = readdirSync('public/ai')
  .sort()
  .map(f => [f, readFileSync(join('public/ai', f))] as const)
const PACK = {
  cache:
    'editapp-packs-' +
    pack
      .reduce((h, [n, b]) => h.update(n).update(b), createHash('sha1'))
      .digest('hex')
      .slice(0, 8),
  files: pack.map(([n, b]) => [n, b.length]),
}
/** Web app only: a service worker that keeps the whole editor available offline. */
const offline = () => ({
  name: 'offline',
  apply: 'build' as const,
  writeBundle(_o: unknown, bundle: Record<string, unknown>) {
    const pub = (d: string): string[] =>
      readdirSync(join('public', d), { withFileTypes: true }).flatMap(f =>
        f.isDirectory() ? pub(join(d, f.name)) : [join(d, f.name).replace(/\\/g, '/')],
      )
    const files = ['./', ...Object.keys(bundle).filter(f => f !== 'index.html'), ...pub('')].filter(
      f => !/\.woff$|\.map$/.test(f) && !f.startsWith('ai/') && !/^(tpl|fx)\/.*\.mp4$/.test(f),
    )
    const id = createHash('sha1')
      .update(Object.keys(bundle).sort().join() + JSON.stringify(files))
      .digest('hex')
      .slice(0, 12)
    // what the app and its beta ask each other: which version is over there?
    writeFileSync('site/app/version.json', JSON.stringify({ version: JSON.parse(readFileSync('package.json', 'utf8')).version }))
    writeFileSync(
      'site/app/sw.js',
      `const B=location.pathname.startsWith('/beta/'),S=B?'beta-':'editapp-',C=S+'${id}',P=(B?'beta-':'')+'${PACK.cache}',F=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith(S)&&n!==C&&n!==P).map(n=>caches.delete(n))))));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
if(/\\/ai\\/[^/]+$/.test(u.pathname))return e.respondWith(caches.open(P).then(async c=>(await c.match(e.request,{ignoreSearch:true}))||fetch(e.request).then(r=>{if(r.ok&&r.status===200)c.put(e.request.url,r.clone());return r})));
e.respondWith(caches.open(C).then(async c=>(await c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true}))||fetch(e.request)))});`,
    )
  },
})
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
    // ONNX Runtime's own copy of its wasm is never used (it loads from /ai/ on demand), so don't ship it twice
    {
      name: 'no-dup-ort',
      apply: 'build',
      generateBundle(_, b) {
        for (const k of Object.keys(b)) if (/ort-wasm.*\.wasm$/.test(k)) delete b[k]
      },
    },
    ...(mode === 'web' ? [offline()] : []),
  ],
  base: './',
  define: { __VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version), __PACK__: JSON.stringify(PACK) },
  build: { outDir: mode === 'web' ? 'site/app' : 'dist', emptyOutDir: true, target: 'chrome130', chunkSizeWarningLimit: 3000 },
  server: { port: 5199, strictPort: true },
}))
