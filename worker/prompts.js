/**
 * What we ask the AI, and the shape its answers must have. The app uses the same file when someone brings their own key,
 * so both ways behave the same. The built-in AI only ever runs these, never a prompt someone sends.
 */
const text = (s, n) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required })
const str = { type: 'string' },
  num = { type: 'number' },
  list = items => ({ type: 'array', items })

export const DO = [
  'zoom',
  'shake',
  'flash',
  'glow',
  'split',
  'light',
  'blur',
  'text',
  'look',
  'speed',
  'fade_in',
  'fade_out',
  'volume',
  'mute',
  'cut',
  'captions',
  'pauses',
  'transition',
  'reverse',
  'cannot',
]
export const LOOKS = ['black and white', 'warm', 'cold', 'cinematic', 'retro', 'vivid', 'dark', 'dreamy', 'neon']

export const ASK = {
  clips: {
    system:
      'You are a short-form video editor. You always answer with JSON only. You always return at least one clip when the transcript has any speech.',
    schema: obj({
      clips: { type: 'array', minItems: 1, items: obj({ start: num, end: num, title: str, reason: str, caption: str, score: num }) },
    }),
    prompt: b => {
      const count = Math.max(1, Math.min(10, b.count | 0 || 5)),
        lo = Math.max(5, b.minSec | 0 || 15),
        hi = Math.max(lo + 5, b.maxSec | 0 || 45)
      return `Below is a transcript of a ${Math.round(b.dur || 0)} second video, each line starting with its time in seconds.
Choose up to ${count} standalone moments that would make great vertical clips (TikTok, YouTube Shorts, Reels). Each must be ${lo}-${hi} seconds long (join several consecutive lines to reach that length), start and end on a natural sentence boundary, and hook the viewer in the first seconds.${b.want ? ` The person is looking for: ${text(b.want, 200)}.` : ''}
For each give start and end (seconds from the very beginning, taken from the line times), a punchy title without hashtags, a ready-to-post caption with 2-4 relevant hashtags, and a score from 1 to 99 for how likely a stranger is to keep watching: a first line that grabs, one clear idea, feeling or surprise, and making sense without the rest of the video. Be a strict judge and spread the scores out. The reason is one short line that says what makes it strong and what holds it back.

Transcript:
${String(b.transcript).slice(0, 60000)}`
    },
    read: r => (Array.isArray(r?.clips) ? r.clips : []),
  },
  hook: {
    system: 'You write the big first line that goes on screen in the opening seconds of a short video. You answer with JSON only.',
    schema: obj({ hooks: list(str) }),
    prompt: b =>
      `This is what's said or shown in a short video:\n${text(b.text, 6000)}\n\nWrite 6 different opening lines for the screen, in the same language as the video. Each at most 8 words, true to the video, no hashtags, no emojis, no quotation marks. Mix the styles: a question, a bold claim, a "wait for it", a number, a feeling, and one short and plain.`,
    read: r =>
      (Array.isArray(r?.hooks) ? r.hooks : [])
        .map(x => text(x, 90))
        .filter(Boolean)
        .slice(0, 6),
  },
  moments: {
    system: 'You add emojis and zooms to talking videos. You answer with JSON only.',
    schema: obj({ moments: list(obj({ t: num, emoji: str, zoom: { type: 'boolean' } })) }),
    prompt: b =>
      `Each line of this transcript starts with its time in seconds.\n${String(b.transcript).slice(0, 20000)}\n\nPick the moments that deserve something extra, about one every ${Math.max(3, Math.min(12, b.every | 0 || 5))} seconds and never two within 2 seconds. For each give t (the time of the line, or a little later if the word comes later), one single emoji that fits what's being said, and zoom: true only for the strongest moments, about one in three.`,
    read: r =>
      (Array.isArray(r?.moments) ? r.moments : [])
        .map(m => ({
          t: Number(m?.t),
          emoji: String(m?.emoji ?? '')
            .trim()
            .slice(0, 8),
          zoom: !!m?.zoom,
        }))
        .filter(m => Number.isFinite(m.t))
        .slice(0, 80),
  },
  edit: {
    system:
      "You turn a video editor's request into a short list of editing steps. You answer with JSON only and only use the steps you are given.",
    schema: obj({
      steps: list(obj({ do: { type: 'string', enum: DO }, at: str, seconds: num, amount: num, words: str }, ['do'])),
      say: str,
    }),
    prompt:
      b => `The edit is ${Math.round(b.dur || 0)} seconds long. The playhead is at ${Number(b.now || 0).toFixed(1)} seconds.${b.song ? ' It has a song, so beats can be found.' : ' It has no song.'} ${b.sel ? `One clip is selected: "${text(b.sel, 60)}".` : 'Nothing is selected.'} What's in it: ${text(b.what, 600)}

The person asks: "${text(b.ask, 400)}"

Answer with steps, in order. Each step has "do", one of:
- zoom, shake, flash, glow, split (colors split apart), light (light leaks), blur (goes soft and sharp again): a quick hit. "at" says when, "amount" is 1 soft, 2 normal, 3 hard.
- text: put "words" on screen. "at" says when, "seconds" how long.
- look: a color look for the whole edit. "words" is one of: ${LOOKS.join(', ')}. "amount" is 0 to 100.
- speed: "amount" is percent, 50 is half speed, 200 is double. "at" is "selected" or "all".
- volume: "amount" is percent. "at" is "music", "selected" or "all". mute: the same, without an amount.
- fade_in, fade_out: "seconds" long.
- cut: split the clip at "at". captions: add captions of what's said. pauses: take out the silent bits. transition: "words" is one of: flash, zoom, spin, whip, blur, glitch, fade. reverse: play the selected clip backwards.
- cannot: when none of these fit. "words" says why in one short sentence.
"at" is one of: beats (every beat), hits (the strongest hits), drop (where the song drops), start, end, now (the playhead), or a number of seconds.
Use only what the person asked for. "say" is one short, friendly sentence about what you did.`,
    read: r => ({
      steps: (Array.isArray(r?.steps) ? r.steps : [])
        .filter(s => DO.includes(s?.do))
        .slice(0, 12)
        .map(s => ({
          do: s.do,
          at: text(s.at, 20).toLowerCase(),
          seconds: Number(s.seconds) || 0,
          amount: Number(s.amount) || 0,
          words: text(s.words, 200),
        })),
      say: text(r?.say, 200),
    }),
  },
}
/** Models sometimes wrap their JSON in words or code marks. */
export function readJSON(x) {
  if (x && typeof x === 'object') return x
  const s = String(x ?? '')
  try {
    return JSON.parse(s)
  } catch {}
  const a = s.indexOf('{'),
    b = s.lastIndexOf('}')
  if (a >= 0 && b > a)
    try {
      return JSON.parse(s.slice(a, b + 1))
    } catch {}
  return null
}
