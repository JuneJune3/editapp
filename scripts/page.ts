/** The templates page of the website, and the list the link pages read. Written from the same list the app uses. */
import { mkdirSync, writeFileSync } from 'node:fs'
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export interface Entry { id: string; name: string; cat: string; about: string; w: number; h: number; dur: number; slots: number }
export function writePage(list: Entry[]) {
  mkdirSync('site/templates', { recursive: true }); const n = list.length, cats = [...new Set(list.map(s => s.cat))]
  writeFileSync('site/templates/list.json', JSON.stringify(Object.fromEntries(list.map(s => [s.id, { name: s.name, about: s.about, slots: s.slots, w: s.w, h: s.h }]))))
  const slug = (c: string) => c.toLowerCase().replace(/[^a-z]+/g, '-')
  const card = (s: Entry) => `        <li><a href="/t/${s.id}"><video src="/app/tpl/${s.id}.mp4" poster="/app/tpl/${s.id}.jpg" width="${s.w > s.h ? 426 : 270}" height="${Math.round((s.w > s.h ? 426 : 270) * s.h / s.w)}" muted loop playsinline preload="none"${s.w > s.h ? ' class="wide"' : ''}></video><b>${esc(s.name)}</b></a><p>${esc(s.about)}</p><small>${s.slots} ${s.slots === 1 ? 'clip or photo' : 'clips or photos'}, ${s.dur} seconds</small></li>`
  writeFileSync('site/templates/index.html', `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${n} free video templates: EditApp</title>
<meta name="description" content="Free video templates for photo dumps, velocity edits, birthdays, year recaps, vlogs, quotes and more. Add your own clips and change the words. No watermark and no account needed.">
<link rel="canonical" href="https://editapp.pages.dev/templates/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="EditApp">
<meta property="og:url" content="https://editapp.pages.dev/templates/">
<meta property="og:title" content="${n} free video templates">
<meta property="og:description" content="Pick one, add your own clips, change the words, done. No watermark and no account needed.">
<meta property="og:image" content="https://editapp.pages.dev/img/editor.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#121316">
<meta name="color-scheme" content="dark">
<link rel="icon" type="image/png" href="/img/icon.png">
<link rel="preload" href="/img/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="wrap top">
  <div class="brand"><a href="/"><img src="/img/icon.png" alt="" width="28" height="28">EditApp</a></div>
  <nav aria-label="Main"><a href="/app/">Open the editor</a></nav>
</header>
<main class="wrap tplpage">
  <h1>Free video templates</h1>
  <p class="sub">Pick one, add your own clips, change the words, done. No watermark, no account needed, and everything can be changed.</p>
  <nav class="kinds" aria-label="Kinds of templates">${cats.map(c => `<a href="#${slug(c)}">${esc(c)}</a>`).join('')}</nav>
${cats.map(c => `  <section aria-labelledby="${slug(c)}">
    <h2 id="${slug(c)}">${esc(c)}</h2>
    <ul class="tplgrid">
${list.filter(s => s.cat === c).map(card).join('\n')}
    </ul>
  </section>`).join('\n')}
  <section class="own" aria-labelledby="own">
    <h2 id="own">Make your own</h2>
    <p>Any edit can be a template. Open it in EditApp and choose <b>Make a template</b>: say what goes in each spot, pick which words people can change, and share it. It’s up right away, and anyone can use it. Or keep it for yourself.</p>
    <div class="gets"><a class="button" href="/app/">Open the editor</a></div>
  </section>
  <p class="note">The clips in the previews were drawn for EditApp. Yours go in their place.</p>
</main>
<footer class="wrap">
  <nav aria-label="Project links"><a href="/">EditApp</a><a href="/app/">Use it in your browser</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
</footer>
<script src="/templates/play.js"></script>
</body>
</html>
`)
}
