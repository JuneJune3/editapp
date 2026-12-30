// Puts the offline AI's speech model next to the website. It lives on the "speech" branch, because it's too big for the main one.
// If it can't be fetched the website still goes out: the app then gets the model straight from that branch.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const { pieces } = JSON.parse(readFileSync('scripts/speech/pieces.json', 'utf8')),
  to = 'site/speech/',
  good = (b, sum) => createHash('sha256').update(b).digest('hex') === sum
mkdirSync(to, { recursive: true })
for (const [f, , sum] of pieces)
  try {
    if (existsSync(to + f) && good(readFileSync(to + f), sum)) continue
    if (existsSync('scripts/speech/out/' + f)) {
      copyFileSync('scripts/speech/out/' + f, to + f)
      continue
    }
    const r = await fetch('https://raw.githubusercontent.com/JuneJune3/editapp/speech/' + f, { signal: AbortSignal.timeout(120000) }),
      b = Buffer.from(await r.arrayBuffer())
    if (!r.ok || !good(b, sum)) throw new Error('not right')
    writeFileSync(to + f, b)
  } catch (e) {
    console.warn(`speech model: ${f} left out (${e.message})`)
  }
