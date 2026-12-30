import type { Step } from '../../../worker/prompts.js'
import type { FindOpts } from '../pick'
import type { Seg } from '../words'

/** The thinking part of the AI for when there's no connection: plain rules instead of a language model, so simpler answers. All of it is pure. */
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/’/g, "'")
    .match(/[\p{L}\p{N}']+/gu) ?? []
const STOP = new Set(
  "the a an and or but so of to in on at for with is are was were be been it its it's this that these those i you he she we they my your his her our their me him them as if then than just really very like got get do does did have has had not no yes can could will would should about from by what when where who how why there here some any all one up out going go gonna i'm don't that's know think say said know because into over also oh okay ok well yeah um uh kind lot thing things let let's make made want see look right now first last most more much many never ever always people person someone good bad great best nice big little new own way day time times year years every".split(
    ' ',
  ),
)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const short = (s: string, n: number) => {
  const w = s.replace(/\s+/g, ' ').trim().split(' ')
  if (w.length > n) {
    w.length = n
    while (w.length > 3 && STOP.has(w[w.length - 1].toLowerCase())) w.pop()
  }
  return w.join(' ').replace(/[,;:.\-–]+$/, '')
}
/** The words a text keeps coming back to. */
function topics(text: string, n = 4): string[] {
  const c = new Map<string, number>()
  for (const w of words(text)) if (w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w)) c.set(w, (c.get(w) ?? 0) + 1)
  return [...c]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, n)
    .map(x => x[0])
}

const OPEN =
  /\b(how|why|what if|never|always|secret|nobody|everyone|stop|wait|imagine|biggest|worst|best|first time|the truth|mistake|crazy|insane|did you know|here's|listen|this is why|don't|you need|i was wrong|guess)\b/i
const FEEL =
  /\b(love|hate|amazing|crazy|insane|wow|scared|terrified|shocked|funny|hilarious|cried|crying|laugh|beautiful|incredible|unbelievable|angry|happy|sad|died|dead|win|won|lost|fail|failed|huge|finally|never|worst|best|omg|god)\b/gi
const TIED = /^(and|but|so|because|which|that|then|also|or|he|she|they|it|this|these|those|again|anyway)\b/i
interface Line {
  start: number
  end: number
  text: string
}
/** Whole sentences, from lines that may break in the middle of one. */
export function sentences(segs: Seg[]): Line[] {
  const out: Line[] = [],
    open: Line[] = [],
    close = () => out.push(...open.splice(0))
  const add = (start: number, end: number, text: string) => {
    const c = open[0]
    if (c && (start - c.end > 1.2 || c.end - c.start > 16)) close()
    if (open[0]) {
      open[0].end = end
      open[0].text += ' ' + text
    } else open.push({ start, end, text })
    if (/[.!?。！？]["”']?$/.test(text)) close()
  }
  for (const s of segs)
    if (s.words?.length) for (const w of s.words) add(w.start, w.end, w.word)
    else add(s.start, s.end, s.text.trim())
  close()
  return out
}
/** The moments with the strongest start, the most feeling and a clean end. */
export function pickClips(
  segs: Seg[],
  o: FindOpts,
  dur: number,
): { start: number; end: number; title: string; reason: string; caption: string; score: number }[] {
  const l = sentences(segs)
  if (!l.length) return []
  const want = words(o.want).filter(w => w.length > 2 && !STOP.has(w)),
    main = topics(l.map(x => x.text).join(' '), 8),
    all: { i: number; j: number; s: number; why: string[] }[] = []
  for (let i = 0; i < l.length; i++)
    for (let j = i; j < l.length; j++) {
      const len = l[j].end - l[i].start
      if (len > o.maxSec * 1.05) break
      if (len < o.minSec && !(j === l.length - 1 && i === 0)) continue
      const part = l.slice(i, j + 1),
        text = part.map(x => x.text).join(' '),
        first = l[i].text,
        w = words(text),
        why: string[] = []
      let s = 42
      if (/\?/.test(first)) {
        s += 11
        why.push('opens with a question')
      } else if (OPEN.test(first)) {
        s += 9
        why.push('a strong first line')
      }
      if (/\d/.test(first)) s += 3
      if (TIED.test(first)) {
        s -= 11
        why.push('starts in the middle of a thought')
      }
      if (words(first).length > 26) s -= 4
      const f = (text.match(FEEL) ?? []).length / Math.max(1, w.length / 40)
      s += Math.min(12, f * 4)
      if (f > 1.4) why.push('lots of feeling')
      if (/!/.test(text)) s += 2
      const pace = w.length / len
      s += Math.max(-9, Math.min(7, (pace - 2) * 5))
      if (pace < 1.2) why.push('slow in places')
      let gap = 0
      for (let k = i + 1; k <= j; k++) gap = Math.max(gap, l[k].start - l[k - 1].end)
      if (gap > 2.5) {
        s -= 7
        why.push('a long pause inside')
      }
      if (/[.!?]["”']?$/.test(l[j].text)) s += 4
      const next = l[j + 1]
      if (!next || next.start - l[j].end > 0.7) s += 3
      s += Math.min(6, main.filter((t: string) => (w as string[]).includes(t)).length * 1.5)
      if (want.length) {
        const n = want.filter(t => w.some(x => x.startsWith(t.slice(0, Math.max(4, t.length - 2))))).length
        s += n ? (22 * n) / want.length : -14
        if (n) why.unshift('about what you asked for')
      }
      all.push({ i, j, s, why })
    }
  if (!all.length) {
    const j = l.length - 1
    all.push({ i: 0, j, s: 45, why: [] })
  }
  all.sort((a, b) => b.s - a.s)
  const got: typeof all = []
  for (const c of all) {
    if (got.length >= o.count) break
    const a = l[c.i].start,
      b = l[c.j].end
    if (!got.some(g => Math.min(b, l[g.j].end) - Math.max(a, l[g.i].start) > 0.12 * (b - a))) got.push(c)
  }
  return got.map(c => {
    const text = l
        .slice(c.i, c.j + 1)
        .map(x => x.text)
        .join(' '),
      t = topics(text, 3),
      best = l
        .slice(c.i, c.j + 1)
        .map(x => ({
          x: x.text,
          v: (/\?/.test(x.text) ? 3 : 0) + (OPEN.test(x.text) ? 3 : 0) + (words(x.text).length <= 10 ? 2 : 0) - (TIED.test(x.text) ? 3 : 0),
        }))
        .sort((a, b) => b.v - a.v)[0].x,
      title = cap(short(best, 9)) + (/\?$/.test(best) && words(best).length <= 9 && !/\?$/.test(short(best, 9)) ? '?' : '')
    return {
      start: Math.max(0, l[c.i].start - 0.15),
      end: Math.min(dur, l[c.j].end + 0.35),
      title,
      reason: c.why.length ? cap(c.why.slice(0, 2).join(', ')) + '.' : 'A complete thought that stands on its own.',
      caption: `${title}${/[?!.]$/.test(title) ? '' : '.'} ${t.map(x => '#' + x.replace(/'/g, '')).join(' ')}`.trim(),
      score: Math.max(5, Math.min(96, Math.round(c.s))),
    }
  })
}

/** Opening lines built from the video's own words. */
export function openers(text: string): string[] {
  const t = text.replace(/\s+/g, ' ').trim(),
    l = t
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(Boolean),
    out: string[] = [],
    add = (s: string) => {
      const v = cap(s.replace(/["“”]/g, '').trim())
      if (v && words(v).length <= 9 && !out.some(x => x.toLowerCase() === v.toLowerCase())) out.push(v)
    }
  const q = l.find(s => /\?$/.test(s) && words(s).length <= 9)
  if (q) add(q)
  const strong = l.filter(s => OPEN.test(s) && words(s).length >= 3).sort((a, b) => words(a).length - words(b).length)[0]
  if (strong) add(short(strong, 8) + (words(strong).length > 8 ? '…' : ''))
  const plain = l.filter(s => words(s).length >= 3 && words(s).length <= 8 && !TIED.test(s))[0]
  if (plain) add(plain.replace(/\.$/, ''))
  const about = l.length === 1 && words(t).length <= 8 ? t.replace(/[.!?]+$/, '') : '',
    top = about || topics(t, 1).filter(x => words(t).filter(w => w === x).length > 1)[0] || '',
    num = t.match(/\b([2-9]|[1-9]\d)\s+([a-z]{3,})/i)
  if (num) add(`${num[1]} ${num[2]} you need to see`)
  if (about) {
    add(about)
    add(`Wait for it: ${about.charAt(0).toLowerCase() + about.slice(1)}`)
    add(`POV: ${about.charAt(0).toLowerCase() + about.slice(1)}`)
  } else if (top) {
    add(`The truth about ${top}`)
    add(`Nobody tells you this about ${top}`)
    add(`Let’s talk about ${top}`)
  }
  for (const s of [
    'Wait for the end',
    'You need to see this',
    'I didn’t expect this',
    'Watch this until the end',
    'This changed everything',
  ])
    if (out.length < 6) add(s)
  return out.slice(0, 6)
}

const EMO: [RegExp, string][] = (
  [
    ['money|dollars?|cash|rich|paid|pay|price|bucks|expensive|cheap|dinero', '💰'],
    ['fire|hot|lit|burn(ing|ed)?|fuego', '🔥'],
    ['love|loved|heart|amor', '❤️'],
    ['laugh(ing|ed)?|funny|hilarious|lol|joke', '😂'],
    ['cry|cried|crying|sad|tears', '😢'],
    ['scared|scary|terrified|afraid|horror|creepy', '😱'],
    ['angry|mad|furious|hate', '😡'],
    ['wow|crazy|insane|unbelievable|shocked|no way', '🤯'],
    ['win|won|winner|champion|first place|trophy', '🏆'],
    ['idea|think|smart|genius|learned', '💡'],
    ['music|song|sing(ing)?|beat', '🎵'],
    ['game|gaming|play(ing|ed)?|controller', '🎮'],
    ['car|cars|drive|driving|drove', '🚗'],
    ['plane|flight|fly|flew|travel', '✈️'],
    ['food|eat|eating|ate|hungry|delicious|yummy|cook(ing|ed)?', '😋'],
    ['pizza', '🍕'],
    ['coffee', '☕'],
    ['cake|birthday', '🎂'],
    ['dog|dogs|puppy|perro', '🐶'],
    ['cat|cats|kitten|gato', '🐱'],
    ['phone|call(ed|ing)?|texted', '📱'],
    ['time|clock|late|minutes?|hours?', '⏰'],
    ['sleep|sleeping|tired|bed', '😴'],
    ['strong|gym|workout|muscle', '💪'],
    ['run|running|ran|fast|speed', '💨'],
    ['rain|raining', '🌧️'],
    ['sun|sunny|summer', '☀️'],
    ['cold|snow|ice|winter|freezing', '🥶'],
    ['house|home', '🏠'],
    ['school|class|teacher|homework|study', '📚'],
    ['work|job|boss|office', '💼'],
    ['friend|friends|together|family', '🫂'],
    ['party|celebrate|celebration', '🎉'],
    ['secret|quiet|shh', '🤫'],
    ['look|watch|see this', '👀'],
    ['stop|wait|never', '✋'],
    ['yes|right|correct|exactly', '✅'],
    ['wrong|mistake|failed?', '❌'],
    ['world|earth|country', '🌍'],
    ['king|queen|best', '👑'],
    ['dead|died|death|killed', '💀'],
    ['question|why|how', '🤔'],
    ['thank|thanks|please|grateful', '🙏'],
    ['hundred|perfect', '💯'],
    ['rocket|launch|grow|growing', '🚀'],
    ['ball|soccer|goal', '⚽'],
    ['basketball', '🏀'],
    ['camera|photo|picture|video|film', '🎬'],
    ['star|famous', '⭐'],
    ['magic|beautiful|amazing', '✨'],
  ] as [string, string][]
).map(([r, e]) => [new RegExp(`^(${r})$`, 'i'), e])
/** Emojis on the words they fit, and a zoom on the strongest. */
export function moments(transcript: string, every: number, segs?: Seg[]): { t: number; emoji: string; zoom: boolean }[] {
  const all: { t: number; emoji: string; s: number }[] = [],
    look = (w: string, t: number, line: string) => {
      const k = w.replace(/[^\p{L}\p{N}']/gu, ''),
        e = EMO.find(([r]) => r.test(k))
      if (e)
        all.push({
          t,
          emoji: e[1],
          s: k.length / 10 + (line.match(FEEL) ?? []).length + (/[!?]/.test(line) ? 0.6 : 0) + (EMO.indexOf(e) < 20 ? 0.5 : 0),
        })
    }
  if (segs) for (const s of segs) for (const w of s.words ?? [{ start: s.start, word: s.text }]) look(w.word, w.start, s.text)
  else
    for (const l of transcript.split('\n')) {
      const m = l.match(/^\[([\d.]+)\]\s*(.*)$/)
      if (m) for (const [i, w] of m[2].split(' ').entries()) look(w, +m[1] + i * 0.33, m[2])
    }
  const gap = Math.max(2, every * 0.7),
    out: typeof all = [],
    used = new Map<string, number>()
  for (const c of all.sort((a, b) => b.s - a.s))
    if (!out.some(o => Math.abs(o.t - c.t) < gap) && (used.get(c.emoji) ?? 0) < 2) {
      out.push(c)
      used.set(c.emoji, (used.get(c.emoji) ?? 0) + 1)
    }
  const strong = new Set([...out].sort((a, b) => b.s - a.s).slice(0, Math.ceil(out.length / 3)))
  return out.sort((a, b) => a.t - b.t).map(o => ({ t: o.t, emoji: o.emoji, zoom: strong.has(o) }))
}

const num = (s: string) => {
  const w: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5 }
  const m = s.match(/(\d+(?:[.,]\d+)?)|\b(one|two|three|four|five|six|seven|eight|nine|ten|half)\b/i)
  return m ? (m[1] ? parseFloat(m[1].replace(',', '.')) : w[m[2].toLowerCase()]) : null
}
/** Turns what someone typed into editing steps, by the words they used. */
export function understand(ask: string, now: number): { steps: Step[]; say: string } {
  const steps: Step[] = [],
    did: string[] = [],
    push = (s: Partial<Step> & { do: Step['do'] }, say: string) => {
      steps.push({ at: '', seconds: 0, amount: 0, words: '', ...s } as Step)
      did.push(say)
    }
  // quoted words are something to write, not something to do
  const quotes: string[] = [],
    bare = ask.replace(/“([^”]+)”|"([^"]+)"|‘([^’]+)’|(?<!\w)'([^']+)'(?!\w)/g, (_, a, b, c, d) => {
      quotes.push(a ?? b ?? c ?? d)
      return ` §${quotes.length - 1} `
    })
  const bits = bare
    .split(
      /\s*(?:,|;|\bthen\b|\band then\b|\band\b(?=\s+(?:add|make|put|zoom|shake|flash|glow|blur|fade|mute|cut|split|slow|speed|turn|remove|take|reverse|give|write|caption|play)))\s*/i,
    )
    .filter(b => b.trim())
  let lastAt = ''
  const when = (b: string): string =>
    /\b(on|to|with|at|every)\b.*\bbeats?\b|\bbeats?\b(?!\s*drop)/i.test(b) && !/drop/i.test(b)
      ? /hard|strong|big/i.test(b)
        ? 'hits'
        : 'beats'
      : /\bhits\b/i.test(b)
        ? 'hits'
        : /\bdrops?\b/i.test(b)
          ? 'drop'
          : /\b(at|in|from) the (start|beginning)\b|\bintro\b|first second/i.test(b)
            ? 'start'
            : /\b(at|in) the end\b|\boutro\b|ending/i.test(b)
              ? 'end'
              : /\b(here|now|right here|playhead)\b/i.test(b)
                ? 'now'
                : (() => {
                    const c = b.match(/\b(?:at|on|from)\s+(\d+):(\d{2})\b/)
                    if (c) return String(+c[1] * 60 + +c[2])
                    const m = b.match(/\b(?:at|on|from)\s+(?:second\s+)?(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)?\b(?!\s*%)/i)
                    return m ? m[1] : ''
                  })()
  const who = (b: string) => (/\b(all|every(thing)?|whole|entire)\b/i.test(b) ? 'all' : 'selected'),
    much = (b: string) =>
      /\b(hard|strong|big|heavy|crazy|a lot|intense|more)\b/i.test(b)
        ? 3
        : /\b(soft(ly)?|slight|slightly|little|bit|subtle|light(ly)?|gentle|small)\b/i.test(b)
          ? 1
          : 2
  const secs = (b: string) => {
    const m =
      b.match(/(?:for|over)\s+(.{1,8}?)\s*(?:s|sec|seconds?)\b/i) ?? b.match(/(\d+(?:\.\d+)?|\w+)[\s-]*(?:s|sec|seconds?)\b(?=.*\bfade)/i)
    return m ? (num(m[1]) ?? 0) : 0
  }
  const LOOK: [RegExp, string][] = [
    [/black\s*(and|&|n)?\s*white|\bb\s*&?\s*w\b|gr[ae]y ?scale|monochrome/i, 'black and white'],
    [/\bwarm(er)?\b|golden|sunset/i, 'warm'],
    [/\bcold(er)?\b|\bcool(er)? (look|colou?rs?|tones?)|bluish|icy/i, 'cold'],
    [/cinematic|movie|film(ic)? look|like a film/i, 'cinematic'],
    [/retro|vintage|vhs|\bold(er)? (look|film|school)|90s|80s/i, 'retro'],
    [/vivid|vibrant|colou?rful|saturat|\bpop\b/i, 'vivid'],
    [/\bdark(er)?\b|moody/i, 'dark'],
    [/dreamy|\bsoft look|ethereal/i, 'dreamy'],
    [/\bneon\b|cyber/i, 'neon'],
  ]
  const HIT: [RegExp, Step['do'], string][] = [
    [/\bzoom(s|ing|ed)?\b|punch in/i, 'zoom', 'zooms'],
    [/\bshak(e|es|ing|y)\b|earthquake/i, 'shake', 'shakes'],
    [/\bflash(es|ing)?\b|strobe/i, 'flash', 'flashes'],
    [/\bglow(s|ing)?\b/i, 'glow', 'a glow'],
    [/\brgb\b|split (the )?colou?rs|colou?rs? split|chromatic|glitch(es|y)?\b(?!.*transition)/i, 'split', 'split colors'],
    [/light ?leaks?|\blights?\b(?!ly)/i, 'light', 'light leaks'],
    [/\bblur(s|ry|red)?\b(?!.*transition)/i, 'blur', 'a blur'],
  ]
  for (const b of bits) {
    const n0 = steps.length,
      at = when(b),
      q = b.match(/§(\d+)/)
    if (/transitions?\b|between (the |my |all )?(clips|videos|photos)/i.test(b)) {
      const k = ['zoom', 'spin', 'whip', 'blur', 'glitch', 'fade', 'flash'].find(x => new RegExp(x, 'i').test(b)) ?? 'flash'
      push({ do: 'transition', words: k }, `${k} transitions between your clips`)
      continue
    }
    if (/caption|subtitle/i.test(b)) {
      push({ do: 'captions' }, 'captions')
      continue
    }
    if (/\b(remove|cut|take|delete|trim|get rid)\b.*\b(pauses?|silen(ce|t)|quiet|gaps?|dead air)\b/i.test(b)) {
      push({ do: 'pauses' }, 'the pauses')
      continue
    }
    if (/\bfad(e|es|ing)\b/i.test(b)) {
      const s = secs(b) || 1,
        both = /in and out|in (&|\/) out/i.test(b),
        out = /\bout\b|to black|end/i.test(b)
      if (both || !out) push({ do: 'fade_in', seconds: s }, 'a fade in')
      if (both || out) push({ do: 'fade_out', seconds: s }, 'a fade out')
      continue
    }
    if (/\b(reverse|backwards?|rewind)\b/i.test(b)) {
      push({ do: 'reverse', at: 'selected' }, 'the clip backwards')
      continue
    }
    if (/\bmute|no sound|silence the|turn off the (sound|audio|music)|without sound/i.test(b)) {
      push({ do: 'mute', at: /music|song/i.test(b) ? 'music' : who(b) }, /music|song/i.test(b) ? 'the music off' : 'the sound off')
      continue
    }
    if (/\b(volume|loud(er)?|quiet(er)?|turn (it |the \w+ )?(up|down))\b/i.test(b)) {
      const p = b.match(/(\d+)\s*(%|percent)/),
        v = p ? +p[1] : /quiet|down|lower/i.test(b) ? (much(b) === 3 ? 25 : 50) : much(b) === 3 ? 200 : 140
      push({ do: 'volume', at: /music|song/i.test(b) ? 'music' : who(b), amount: v }, `the volume at ${v}%`)
      continue
    }
    if (/\bslow|slo-?mo|half speed|\bspeed|\bfast(er)?\b|\d\s*x\b/i.test(b)) {
      const p = b.match(/(\d+)\s*(%|percent)/),
        x = b.match(/(\d+(?:\.\d+)?)\s*(x\b|times)/i),
        slow = /slow|slo-?mo|half/i.test(b),
        v = p
          ? +p[1]
          : x
            ? Math.round(slow && +x[1] > 1 ? 100 / +x[1] : +x[1] * 100)
            : /double|twice/i.test(b)
              ? 200
              : slow
                ? much(b) === 3
                  ? 25
                  : much(b) === 1
                    ? 75
                    : 50
                : much(b) === 1
                  ? 130
                  : 200
      push({ do: 'speed', at: who(b), amount: v }, `the speed at ${v}%`)
      continue
    }
    if (/\b(cut|split|slice)\b/i.test(b) && !HIT[4][0].test(b)) {
      push({ do: 'cut', at: at || 'now' }, 'a cut')
      continue
    }
    if (q || /\b(text|title|write|says?|words?)\b/i.test(b)) {
      const said = q
        ? quotes[+q[1]]
        : (
            b.match(
              /\b(?:that says?|saying|says?|write|title|text)\s*:?\s+(.+?)(?:\s+(?:at|on|in|for)\s+(?:the\s+)?(?:\d|start|end|beginning|top|bottom|here|now|drop|beat).*)?$/i,
            )?.[1] ?? ''
          )
            .replace(/^(?:(?:the|a)\s+)?(?:(?:text|title|words?)\s+)?(?:(?:that )?says?|saying)\s+/i, '')
            .replace(/^(the|a)\s+(text|title|words?)\s+/i, '')
            .trim()
      if (said) {
        push({ do: 'text', words: said, at: at || 'now', seconds: secs(b) || 3 }, `“${said}”`)
        continue
      }
    }
    const look = LOOK.find(([r]) => r.test(b))
    for (const [r, d, say] of HIT)
      if (r.test(b)) {
        const t = at || (bits.length > 1 ? lastAt : '') || 'now'
        push(
          { do: d, at: t, amount: much(b) },
          `${say} ${{ beats: 'on every beat', hits: 'on the strongest hits', drop: 'on the drop', start: 'at the start', end: 'at the end', now: 'here' }[t] ?? `at ${t} seconds`}`,
        )
      }
    if (look && steps.length === n0) push({ do: 'look', words: look[1], amount: much(b) === 1 ? 50 : 100 }, `a ${look[1]} look`)
    if (at) {
      lastAt = at
      if (steps.length === n0 && steps.length && !steps.at(-1)!.at) steps.at(-1)!.at = at
    }
  }
  // "zoom and shake on the beat": the time at the end is for all of them
  for (let i = steps.length - 2; i >= 0; i--)
    if (
      steps[i].at === 'now' &&
      ['beats', 'hits', 'drop'].includes(steps[i + 1].at) &&
      HIT.some(h => h[1] === steps[i].do) &&
      !/\bhere|now\b/i.test(ask)
    ) {
      steps[i].at = steps[i + 1].at
      did[i] = did[i].replace(/here$/, did[i + 1].replace(/^.*? (on .*)$/, '$1'))
    }
  void now
  if (!steps.length)
    return {
      steps: [
        {
          do: 'cannot',
          at: '',
          seconds: 0,
          amount: 0,
          words:
            'I didn’t get that one. Without a connection I only know simple requests, like “zoom on every beat” or “make it black and white”.',
        },
      ],
      say: '',
    }
  return { steps, say: `Done: ${did.length > 1 ? did.slice(0, -1).join(', ') + ' and ' + did.at(-1) : did[0]}.` }
}
