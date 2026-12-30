/**
 * A local stand-in for the online backend, so accounts, shared projects, messages, calls and sync are
 * tested for real without touching the live one: Postgres with our own migrations and rules, PostgREST
 * in front of it, and a small gateway that speaks the sign-in, file and live-update protocols.
 */
import { execFileSync, spawn, type ChildProcess } from 'child_process'
import { createHmac, randomUUID } from 'crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { createServer, request, type IncomingMessage } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import pg from 'pg'
import { WebSocketServer, type WebSocket } from 'ws'

const BIN = '/usr/lib/postgresql/16/bin',
  PGRST = process.env.POSTGREST ?? '/tmp/pgrst/postgrest',
  SECRET = 'local-only-secret-for-tests-0123456789abcdef'
const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url')
const jwt = (o: object) => {
  const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    p = b64(JSON.stringify(o))
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`
}
const claims = (t?: string) => {
  try {
    return JSON.parse(Buffer.from(t!.split('.')[1], 'base64url').toString())
  } catch {
    return null
  }
}

export async function stack() {
  const dir = mkdtempSync(join(tmpdir(), 'eastack-')),
    data = join(dir, 'pg')
  chmodSync(dir, 0o777)
  const as = (cmd: string, args: string[]) => execFileSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { stdio: 'pipe' })
  as(join(BIN, 'initdb'), ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-sync'])
  const port = 54000 + Math.floor(Math.random() * 900),
    rest = port + 1000
  as(join(BIN, 'pg_ctl'), [
    '-D',
    data,
    '-o',
    `-p ${port} -k ${dir} -c fsync=off -c listen_addresses=127.0.0.1 -c wal_level=logical`,
    '-l',
    join(dir, 'log'),
    '-w',
    'start',
  ])
  const pool = new pg.Pool({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', max: 12 })
  await pool.query(readFileSync('tests/stack/base.sql', 'utf8'))
  for (const f of readdirSync('supabase/migrations').sort()) {
    try {
      await pool.query(readFileSync(join('supabase/migrations', f), 'utf8'))
    } catch (e: any) {
      throw new Error(`${f}: ${e.message} ${e.where ?? ''} at ${e.position ?? ''}`)
    }
  }
  for (const r of (await pool.query(`select tablename from pg_publication_tables where pubname = 'supabase_realtime'`)).rows)
    await pool.query(
      `create trigger zz_announce after insert or update or delete on public.${r.tablename} for each row execute function public._announce()`,
    )
  writeFileSync(
    join(dir, 'rest.conf'),
    `db-uri = "postgres://authenticator:local@127.0.0.1:${port}/postgres"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${rest}\nserver-host = "127.0.0.1"\nlog-level = "crit"\n`,
  )
  const kids: ChildProcess[] = [spawn(PGRST, [join(dir, 'rest.conf')], { stdio: 'ignore' })]
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`http://127.0.0.1:${rest}/`).then(
        r => r.ok,
        () => false,
      )
    )
      break
    await new Promise(r => setTimeout(r, 100))
  }

  // ---- people ------------------------------------------------------------
  /** Which of Google and Discord each account is connected to. */
  const ways = new Map<string, { identity_id: string; provider: string; identity_data: { email: string } }[]>()
  const waysOf = (id: string, email: string) => {
    if (!ways.has(id)) ways.set(id, [{ identity_id: randomUUID(), provider: 'google', identity_data: { email } }])
    return ways.get(id)!
  }
  const linking = { on: true, taken: false }
  const session = async (id: string, how = 'oauth', age = 0) => {
    const u = (await pool.query('select * from auth.users where id = $1', [id])).rows[0]
    if (!u) return null
    const now = Math.floor(Date.now() / 1000),
      user = {
        id,
        aud: 'authenticated',
        role: 'authenticated',
        email: u.email,
        user_metadata: u.raw_user_meta_data,
        app_metadata: { provider: 'google' },
        identities: waysOf(id, u.email),
        created_at: u.created_at,
      }
    return {
      access_token: jwt({
        sub: id,
        role: 'authenticated',
        email: u.email,
        iat: now,
        exp: now + 3600,
        session_id: randomUUID(),
        amr: [{ method: how, timestamp: now - age }],
      }),
      refresh_token: 'r-' + id,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      user,
    }
  }
  const person = async (name: string, email = `${name.toLowerCase().replace(/\W/g, '')}@test.invalid`) => {
    const r = await pool.query(
      `insert into auth.users (email, email_confirmed_at, raw_user_meta_data) values ($1, now(), $2) on conflict (email) do update set email = excluded.email returning id`,
      [email, { full_name: name }],
    )
    return (await session(r.rows[0].id))!
  }
  /** Run something the way a signed-in person would, rules and all. */
  const asPerson = async <T>(id: string | null, f: (c: pg.PoolClient) => Promise<T>, keep = true): Promise<T> => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(id ? { sub: id, role: 'authenticated' } : { role: 'anon' }),
      ])
      await c.query(`set local role ${id ? 'authenticated' : 'anon'}`)
      const r = await f(c)
      await c.query(keep ? 'commit' : 'rollback')
      return r
    } catch (e) {
      await c.query('rollback')
      throw e
    } finally {
      c.release()
    }
  }

  // ---- files -------------------------------------------------------------
  const files = new Map<string, { type: string; body: Buffer }>()
  const body = (q: IncomingMessage) =>
    new Promise<Buffer>(r => {
      const o: Buffer[] = []
      q.on('data', d => o.push(d))
      q.on('end', () => r(Buffer.concat(o)))
    })
  let down = false,
    dead = false
  const server = createServer(async (q, r) => {
    if (down) return void q.socket.destroy()
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
      'access-control-expose-headers': '*',
    }
    const send = (s: number, o?: unknown) => {
      r.writeHead(s, { ...cors, 'content-type': 'application/json' })
      r.end(o === undefined ? '' : JSON.stringify(o))
    }
    if (q.method === 'OPTIONS') {
      r.writeHead(204, { ...cors, 'access-control-allow-headers': String(q.headers['access-control-request-headers'] ?? '*') })
      return r.end()
    }
    const u = new URL(q.url!, 'http://x'),
      tok = String(q.headers.authorization ?? '').replace(/^Bearer /, ''),
      me = claims(tok)?.sub as string | undefined
    try {
      if (u.pathname.startsWith('/rest/v1/')) {
        const b = await body(q),
          h: any = { ...q.headers, host: `127.0.0.1:${rest}` }
        delete h.apikey
        if (!me) delete h.authorization
        delete h['accept-encoding']
        const p = request({ host: '127.0.0.1', port: rest, method: q.method, path: u.pathname.slice(8) + u.search, headers: h }, x => {
          r.writeHead(x.statusCode!, { ...x.headers, ...cors })
          x.pipe(r)
        })
        p.on('error', e => send(502, { message: e.message }))
        return p.end(b)
      }
      if (u.pathname === '/auth/v1/user' && q.method === 'PUT') {
        const b = JSON.parse((await body(q)).toString() || '{}')
        if (!me) return send(401, { msg: 'bad token' })
        if (String(b.password).length < 6)
          return send(422, { code: 'weak_password', error_code: 'weak_password', msg: 'Password should be at least 6 characters.' })
        await pool.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 4)) where id = $1`, [
          me,
          b.password,
        ])
        return send(200, (await session(me))!.user)
      }
      if (u.pathname === '/auth/v1/user/identities/authorize') {
        if (!me) return send(401, { msg: 'bad token' })
        if (!linking.on)
          return send(404, { code: 'manual_linking_disabled', error_code: 'manual_linking_disabled', msg: 'Manual linking is disabled' })
        // what Discord's page would do after "Authorize"
        const to = new URL(u.searchParams.get('redirect_to')!)
        if (linking.taken) {
          to.searchParams.set('error', 'server_error')
          to.searchParams.set('error_code', 'identity_already_exists')
          to.searchParams.set('error_description', 'Identity is already linked to another user')
        } else to.searchParams.set('code', `${me}~${u.searchParams.get('provider')}`)
        return send(200, { url: to.toString() })
      }
      const way = u.pathname.match(/^\/auth\/v1\/user\/identities\/([0-9a-f-]+)$/)
      if (way && q.method === 'DELETE') {
        if (!me || (ways.get(me)?.length ?? 0) < 2) return send(422, { code: 'single_identity_not_deletable', msg: 'only one' })
        ways.set(
          me,
          ways.get(me)!.filter(x => x.identity_id !== way[1]),
        )
        return send(200, {})
      }
      if (u.pathname === '/auth/v1/user') {
        const s = me && (await session(me))
        return s ? send(200, s.user) : send(401, { msg: 'bad token' })
      }
      if (u.pathname === '/auth/v1/logout') return send(204)
      if (u.pathname === '/auth/v1/token') {
        const b = JSON.parse((await body(q)).toString() || '{}')
        if (u.searchParams.get('grant_type') === 'refresh_token') {
          const s = await session(String(b.refresh_token).slice(2))
          return s ? send(200, s) : send(400, { error_description: 'gone' })
        }
        if (u.searchParams.get('grant_type') === 'pkce') {
          const [id, provider] = String(b.auth_code).split('~'),
            s = await session(id)
          if (!s) return send(400, { error_description: 'gone' })
          waysOf(id, '').push({ identity_id: randomUUID(), provider, identity_data: { email: 'other@test.invalid' } })
          return send(200, await session(id))
        }
        if (u.searchParams.get('grant_type') === 'password') {
          const x = (
            await pool.query(
              `select id from auth.users where email = $1 and encrypted_password = extensions.crypt($2, encrypted_password)`,
              [b.email, b.password],
            )
          ).rows[0]
          return x
            ? send(200, await session(x.id, 'password'))
            : send(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
        }
        if (u.searchParams.get('grant_type') === 'id_token') {
          const c = claims(b.id_token)
          const { createHash } = await import('crypto')
          if (
            !c ||
            createHash('sha256')
              .update(String(b.nonce ?? ''))
              .digest('hex') !== c.nonce
          )
            return send(400, { error_description: 'Nonces mismatch' })
          return send(200, await person(c.name, c.email))
        }
        return send(400, { error_description: 'unsupported' })
      }
      const pub = u.pathname.match(/^\/storage\/v1\/object\/public\/(.+)$/)
      if (pub) {
        const f = files.get(decodeURIComponent(pub[1]))
        if (!f) return send(404, { message: 'not found' })
        const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''),
          a = m ? +m[1] : 0,
          z = m && m[2] ? +m[2] : f.body.length - 1
        r.writeHead(m ? 206 : 200, {
          ...cors,
          'content-type': f.type,
          'accept-ranges': 'bytes',
          'content-length': z - a + 1,
          ...(m ? { 'content-range': `bytes ${a}-${z}/${f.body.length}` } : {}),
        })
        return r.end(f.body.subarray(a, z + 1))
      }
      const obj = u.pathname.match(/^\/storage\/v1\/object\/([^/]+)(?:\/(.+))?$/)
      if (obj && q.method === 'POST') {
        const name = decodeURIComponent(obj[2]),
          raw = await body(q)
        let type = String(q.headers['content-type']),
          b = raw
        if (type.startsWith('multipart/')) {
          const bd = '--' + /boundary=(.+)$/.exec(type)![1],
            s = raw.toString('latin1'),
            parts = s.split(bd).slice(1, -1)
          const part = parts.find(x => /filename|name=""/.test(x)) ?? parts[parts.length - 1]
          const i = part.indexOf('\r\n\r\n')
          type = /content-type: (.+)/i.exec(part.slice(0, i))?.[1]?.trim() ?? 'application/octet-stream'
          b = Buffer.from(part.slice(i + 4, -2), 'latin1')
        }
        const lim = (await pool.query('select * from storage.buckets where id = $1', [obj[1]])).rows[0]
        if (b.length > lim.file_size_limit) return send(413, { message: 'The object exceeded the maximum allowed size' })
        if (!lim.allowed_mime_types.includes(type)) return send(415, { message: 'mime type ' + type + ' is not supported' })
        try {
          await asPerson(me ?? null, c =>
            c.query('insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [obj[1], name, me]),
          )
        } catch (e: any) {
          return send(400, { statusCode: '403', error: 'Unauthorized', message: e.message })
        }
        files.set(`${obj[1]}/${name}`, { type, body: b })
        return send(200, { Key: `${obj[1]}/${name}`, Id: randomUUID() })
      }
      if (obj && q.method === 'GET') {
        const name = decodeURIComponent(obj[2] ?? ''),
          may = (
            await asPerson(me ?? null, c => c.query('select 1 from storage.objects where bucket_id = $1 and name = $2', [obj[1], name]))
          ).rows.length,
          f = files.get(`${obj[1]}/${name}`)
        if (!may || !f) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
        r.writeHead(200, { ...cors, 'content-type': f.type })
        return r.end(f.body)
      }
      if (obj && q.method === 'DELETE') {
        const { prefixes } = JSON.parse((await body(q)).toString())
        const gone = await asPerson(me ?? null, c =>
          c.query('delete from storage.objects where bucket_id = $1 and name = any($2) returning name', [obj[1], prefixes]),
        )
        for (const g of gone.rows) files.delete(`${obj[1]}/${g.name}`)
        return send(200, gone.rows)
      }
      send(404, { message: 'no such thing: ' + u.pathname })
    } catch (e: any) {
      send(500, { message: e.message })
    }
  })

  // ---- live updates (the Phoenix protocol, version 2) ----------------------
  interface Sub {
    ws: WebSocket
    topic: string
    ref: string
    me?: string
    key: string
    meta?: any
    self: boolean
    pres: boolean
    pgs: { id: number; event: string; schema: string; table: string; filter?: string }[]
  }
  const subs = new Set<Sub>(),
    wss = new WebSocketServer({ server, path: '/realtime/v1/websocket' })
  let n = 1
  const push = (ws: WebSocket, topic: string, event: string, payload: unknown, ref: string | null = null, jr: string | null = null) => {
    if (ws.readyState === 1 && !dead) ws.send(JSON.stringify([jr, ref, topic, event, payload]))
  }
  const state = (t: string) => {
    const o: any = {}
    for (const s of subs) if (s.topic === t && s.meta) (o[s.key] ??= { metas: [] }).metas.push(s.meta)
    return o
  }
  const diff = (t: string, joins: any, leaves: any) => {
    for (const s of subs) if (s.topic === t && s.pres) push(s.ws, t, 'presence_diff', { joins, leaves })
  }
  const leave = (s: Sub) => {
    subs.delete(s)
    if (s.meta) diff(s.topic, {}, { [s.key]: { metas: [s.meta] } })
  }
  wss.on('connection', ws => {
    ws.binaryType = 'nodebuffer'
    ws.on('close', () => {
      for (const s of [...subs]) if (s.ws === ws) leave(s)
    })
    ws.on('message', (raw: Buffer, bin) => {
      if (dead) return
      if (bin) {
        // a broadcast: kind, five lengths, encoding, then the strings and the JSON
        const [k, jl, rl, tl, el, ml] = raw
        if (k !== 3) return
        let o = 7
        const cut = (l: number) => {
          const s = raw.subarray(o, o + l).toString()
          o += l
          return s
        }
        cut(jl)
        const ref = cut(rl),
          topic = cut(tl),
          ev = cut(el)
        cut(ml)
        const pay = raw.subarray(o)
        const T = Buffer.from(topic),
          E = Buffer.from(ev),
          out = Buffer.concat([Buffer.from([4, T.length, E.length, 0, 1]), T, E, pay])
        for (const s of subs) if (s.topic === topic && (s.ws !== ws || s.self) && s.ws.readyState === 1) s.ws.send(out)
        void ref
        return
      }
      const [jr, ref, topic, event, p] = JSON.parse(raw.toString()),
        own = [...subs].find(s => s.ws === ws && s.topic === topic)
      if (event === 'heartbeat') return push(ws, topic, 'phx_reply', { status: 'ok', response: {} }, ref)
      if (event === 'phx_join') {
        const c = p.config ?? {},
          me = claims(p.access_token)?.sub,
          s: Sub = {
            ws,
            topic,
            ref: jr,
            me,
            key: c.presence?.key || randomUUID(),
            self: !!c.broadcast?.self,
            pres: true,
            pgs: (c.postgres_changes ?? []).map((x: any) => ({ ...x, id: n++ })),
          }
        if (own) leave(own)
        subs.add(s)
        push(ws, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: s.pgs } }, ref, jr)
        push(ws, topic, 'presence_state', state(topic))
        if (s.pgs.length)
          push(ws, topic, 'system', { status: 'ok', extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', channel: topic })
        return
      }
      if (event === 'phx_leave') {
        if (own) leave(own)
        return push(ws, topic, 'phx_reply', { status: 'ok', response: {} }, ref, jr)
      }
      if (event === 'access_token' && own) {
        own.me = claims(p.access_token)?.sub
        return
      }
      if (event === 'presence' && own) {
        const old = own.meta
        if (p.event === 'track') {
          own.meta = { phx_ref: String(n++), ...p.payload }
          diff(topic, { [own.key]: { metas: [own.meta] } }, old ? { [own.key]: { metas: [old] } } : {})
        } else if (old) {
          own.meta = undefined
          diff(topic, {}, { [own.key]: { metas: [old] } })
        }
        return push(ws, topic, 'phx_reply', { status: 'ok', response: {} }, ref, jr)
      }
    })
  })
  const ear = new pg.Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres' })
  await ear.connect()
  await ear.query('listen changes')
  ear.on('notification', async m => {
    const c = JSON.parse(m.payload!)
    for (const s of subs)
      for (const p of s.pgs) {
        if (p.table !== c.table || (p.event !== '*' && p.event !== c.type)) continue
        const f = p.filter && /^(\w+)=eq\.(.+)$/.exec(p.filter),
          row = c.record ?? c.old
        if (f && String(row?.[f[1]]) !== f[2]) continue
        // the row's own rules decide who hears about it, as on the real thing
        if (c.type !== 'DELETE') {
          const keys = c.table === 'friends' ? ['a', 'b'] : ['id'],
            seen = await asPerson(
              s.me ?? null,
              x =>
                x.query(
                  `select 1 from public.${c.table} where ${keys.map((k, i) => `${k} = $${i + 1}`).join(' and ')}`,
                  keys.map(k => c.record[k]),
                ),
              false,
            ).then(
              r => r.rowCount,
              () => 0,
            )
          if (!seen) continue
        }
        push(s.ws, s.topic, 'postgres_changes', {
          ids: [p.id],
          data: {
            schema: 'public',
            table: c.table,
            commit_timestamp: new Date().toISOString(),
            type: c.type,
            columns: Object.keys(row ?? {}).map(name => ({ name, type: 'text' })),
            record: c.record ?? {},
            old_record: c.old ?? {},
            errors: null,
          },
        })
      }
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()))
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  await pool.query(`update private.config set v = $1 where k = 'files'`, [url])
  return {
    url,
    pool,
    person,
    session,
    asPerson,
    files,
    linking,
    jwt,
    /** Live connections stay open but nothing gets through, like walking out of Wi-Fi range. */
    silent(v: boolean) {
      dead = v
    },
    /** Pretend the internet went away for everyone (or came back). */
    offline(v: boolean) {
      down = v
      if (v) for (const c of wss.clients) c.terminate()
    },
    async close() {
      wss.close()
      server.close()
      server.closeAllConnections()
      await ear.end().catch(() => {})
      await pool.end().catch(() => {})
      kids.forEach(k => k.kill())
      try {
        as(join(BIN, 'pg_ctl'), ['-D', data, '-m', 'immediate', 'stop'])
      } catch {
        /* already gone */
      }
      execFileSync('rm', ['-rf', dir])
    },
  }
}
void existsSync
void mkdirSync
export type Stack = Awaited<ReturnType<typeof stack>>
