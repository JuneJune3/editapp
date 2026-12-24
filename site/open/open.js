// Where invite links, templates and creator pages land. It opens them in the app or in the browser version.
(async () => {
  const SUPA = 'https://dkvcuzqrjramglugridj.supabase.co', KEY = 'sb_publishable_7ZzMmbkmlpEc9bes5-CpvA_6w9Zyl6d', GET = 'https://github.com/JuneJune3/editapp/releases/latest/download/'
  const [, word, raw = ''] = location.pathname.split('/'), $ = id => document.getElementById(id), ua = navigator.userAgent
  const android = /Android/i.test(ua), windows = /Windows/i.test(ua)
  let id; try { id = decodeURIComponent(raw) } catch { id = '' }
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
  const say = (title, text = '', hint = '') => { $('title').textContent = title; $('text').textContent = text; $('hint').textContent = hint; document.title = title + ': EditApp' }
  const fit = { join: /^[a-z0-9]{4,8}$/i, t: /^(?:s-[a-z0-9]{2,20}|[0-9a-f-]{36})$/i, c: /^@?[a-z0-9_-]{3,40}$/i, add: /^@?[a-z0-9_]{3,20}$/i, hi: /^[a-z0-9]{6,12}$/i, look: /^[\w-]{20,1200}$/ }[word]
  if (!fit || !fit.test(id)) { say('This link doesn’t work', 'Check that it was copied whole, or ask for a new one.'); $('buttons').append(make('a', { className: 'button', href: '/' , textContent: 'What is EditApp?' })); return }
  id = word === 'look' ? id : word === 'join' ? id.toUpperCase() : id.toLowerCase().replace(/^@/, '')
  const web = `/app/#${word}=${id}`, deep = `editapp://${word}/${id}`
  const app = android ? `intent://${word}/${id}#Intent;scheme=editapp;package=app.editapp.mobile;S.browser_fallback_url=${encodeURIComponent(location.origin + web)};end` : deep
  // Phones with the app and Windows get the app first; everything else runs in the browser
  const buttons = verb => {
    const a = make('a', { className: 'button', href: app, textContent: `${verb} in the app` }), b = make('a', { className: android || windows ? 'button alt' : 'button', href: web, textContent: android || windows ? 'Use the browser' : verb })
    $('buttons').replaceChildren(...(android || windows ? [a, b] : [b]))
    if (windows) a.addEventListener('click', () => setTimeout(() => { if (!document.hidden && document.hasFocus()) { $('hint').replaceChildren('Nothing happened? ', make('a', { href: GET + 'EditApp-Setup.exe', textContent: 'Get the Windows app' }), ', or use the browser.') } }, 1800))
  }
  const ask = async (path, body) => { const r = await fetch(`${SUPA}/rest/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(r.status); return r.json() }
  const n = x => x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(1) + 'K' : String(x), ours = u => typeof u === 'string' && u.startsWith(SUPA + '/storage/v1/object/public/')

  if (word === 'join') { say('Come edit with me', 'You’re invited to a shared project. Everyone edits the same timeline, live.', 'If it asks for a code, it’s ' + id + '.'); $('show').append(make('p', { className: 'code', textContent: id })); return buttons('Join') }
  if (word === 'hi') { say('You’re invited to EditApp', 'A free video editor for computers and phones. Sign up with this link and you both get 20 AI credits.', 'The credits are for new accounts.'); buttons('Start'); if (android) $('hint').append(' ', make('a', { href: GET + 'EditApp.apk', textContent: 'Get the Android app' })); return }
  if (word === 'look') { say('A text look for you', 'Someone made this look in EditApp. Open it to see it, keep it and use it on your own words.'); return buttons('Open') }
  if (word === 'add') { say('@' + id + ' is on EditApp', 'Add them as a friend to text, call and edit together.'); return buttons('Add friend') }
  try {
    if (word === 't' && id.startsWith('s-')) {
      const t = (await (await fetch('/templates/list.json')).json())[id]
      if (!t) return say('That template is gone', 'There are more on the templates page.')
      say(t.name, `${t.about} Add ${t.slots === 1 ? 'your clip' : `your own ${t.slots} clips`} and it’s yours.`, 'Free, no account needed.')
      $('show').append(make('video', { src: `/app/tpl/${id}.mp4`, poster: `/app/tpl/${id}.jpg`, muted: true, loop: true, autoplay: true, playsInline: true, controls: true, className: 'tpl' })); return buttons('Use it')
    }
    if (word === 't') {
      const [t] = await ask(`templates?id=eq.${id}&select=name,about,creator,creator_name,uses,slots,preview,thumb,w,h,remix_name,remix_by`)
      if (!t) return say('That template is gone', 'It may have been removed by its creator.')
      say(t.name, `A template by ${t.creator_name}. ${t.remix_name ? `Remix of ${t.remix_name} by ${t.remix_by}. ` : ''}Add ${t.slots === 1 ? 'your clip' : `your own ${t.slots} clips`} and it’s yours.`, t.uses ? `${n(t.uses)} ${t.uses === 1 ? 'person has' : 'people have'} used it.` : '')
      if (ours(t.preview)) { const v = make('video', { src: t.preview, muted: true, loop: true, autoplay: true, playsInline: true, controls: true, className: 'tpl' }); if (ours(t.thumb)) v.poster = t.thumb; $('show').append(v) }
      return buttons('Use it')
    }
    const p = await ask('rpc/creator_page', { handle: id })
    if (!p) return say('There’s no creator page here', 'Check the name in the link.')
    say(p.name, p.about || '', `@${p.username}. ${n(p.uses)} ${p.uses === 1 ? 'person has' : 'people have'} used their templates.`); $('page').classList.add('wide')
    const grid = make('ul', { className: 'tpls' })
    for (const t of p.templates) { const a = make('a', { href: '/t/' + t.id }); if (ours(t.thumb)) a.append(make('img', { src: t.thumb, alt: '', loading: 'lazy' })); a.append(make('b', { textContent: t.name }), make('span', { textContent: `${n(t.uses)} ${t.uses === 1 ? 'use' : 'uses'}` })); grid.append(make('li', {}, a)) }
    $('show').append(p.templates.length ? grid : make('p', { className: 'note', textContent: 'No templates yet.' })); buttons('Open')
  } catch { say('Couldn’t load that', 'Check your connection and try again. You can also open it in EditApp.'); buttons('Open') }
})()
