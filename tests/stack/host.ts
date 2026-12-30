/** Serves site/ the way the real host does: rewrites, headers and all. */
import { existsSync, readFileSync, statSync } from 'fs'
import { createServer } from 'http'
import { extname, join } from 'path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/json',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
}
export async function host(root = 'site') {
  const rules: { on: RegExp; set: [string, string][]; off: string[] }[] = [],
    rx = (p: string) =>
      new RegExp(
        '^' +
          p
            .trim()
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*') +
          '$',
      )
  for (const l of readFileSync(join(root, '_headers'), 'utf8').split('\n')) {
    if (l.startsWith('/')) rules.push({ on: rx(l), set: [], off: [] })
    else if (l.trim()) {
      const r = rules[rules.length - 1],
        s = l.trim()
      if (s[0] === '!') r.off.push(s.slice(1).trim().toLowerCase())
      else r.set.push([s.slice(0, s.indexOf(':')).toLowerCase(), s.slice(s.indexOf(':') + 1).trim()])
    }
  }
  const moves = readFileSync(join(root, '_redirects'), 'utf8')
      .trim()
      .split('\n')
      .map(l => l.split(/\s+/))
      .map(([a, b]) => [rx(a), b] as const),
    asked: string[] = []
  const srv = createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname),
      h: Record<string, string> = {},
      seen = new Set<string>()
    asked.push(path)
    for (const x of rules)
      if (x.on.test(path)) {
        for (const k of x.off) delete h[k]
        for (const [k, v] of x.set) {
          h[k] = seen.has(k) && h[k] ? `${h[k]}, ${v}` : v
          seen.add(k)
        }
      }
    let f = join(root, moves.find(([a]) => a.test(path))?.[1] ?? path)
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html')
    if (!existsSync(f) || !f.startsWith(root)) {
      r.writeHead(404)
      return r.end('not found')
    }
    r.writeHead(200, { ...h, 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' })
    r.end(readFileSync(f))
  })
  await new Promise<void>(ok => srv.listen(0, '127.0.0.1', () => ok()))
  return {
    url: `http://localhost:${(srv.address() as any).port}`,
    asked,
    close: () => {
      srv.closeAllConnections()
      srv.close()
    },
  }
}
