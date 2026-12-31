import { animPic, locked } from '../plus/gate'
import { PLUS_ANIMS } from '../plus/list'
import { PlusTag } from '../plus/PlusSheet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Check, MicVocal, Play, Square, Type, Wand2 } from 'lucide-react'
import { Color, cx, Slider } from '../ui/bits'
import { comp, editComp, get, set, toast, useS } from '../ui/store'
import { getData, setData } from '../ui/platform'
import { FONTS, loadFont } from '../ui/persist'
import { useLooks } from '../ui/looks'
import { Tile } from '../ui/textfx'
import { layoutText, TEXT_ANIMS } from '../engine/raster'
import { lookOf, previewStyle, rgb, TEXT_CATS, TEXT_PRESETS, type TextPreset } from '../core/textPresets'
import type { Asset, Layer } from '../core/types'
import { useBrand } from './brand'
import { AIGate, CreditsLine, useAIReady } from './ready'
import { transcribeAsset } from './transcribe'
import { alignWords, musicSpan } from './song'
import { lineCaptions, readTime, scrollScript, spreadScript, wordCount } from './script'
import { allWords, type Seg } from './words'
import { extractPcm } from './wav'
import { buildCaptions, CAP_STYLE, chunkCaptions, dressCaption, fitCaption, isCaption, keyWord, styled, type CapStyle } from './captions'
import { HUES, Sheet, shut, talkers } from './Tools'
import './captions.css'

const SLOT = 'caption-style',
  SAY = ['This', 'is', 'how', 'captions', 'look']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const like = (a?: number[], b?: number[]) => !!a && !!b && rgb(a) === rgb(b)

/** The part of a file a clip shows, in the file's own time. */
const used = (l: Layer, a: Asset): [number, number] => {
  const sv = l.p.speed,
    sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
  return [Math.max(0, (l.in - l.start) * sp), Math.min(a.dur, (l.out - l.start) * sp)]
}

/** Whole styles in one tap. Everything in them can be changed after. `words` 0 is a line at a time, -1 the whole script rolling up. */
const STYLES: { name: string; about: string; s: Partial<CapStyle> & { look: string }; write?: true }[] = [
  { name: 'One word', about: 'Big, in the middle', s: { look: 'punch', words: 1, lit: 'off', pos: 'middle', size: 170, anim: 'Pop' } },
  { name: 'Short and quick', about: 'Three words that pop', s: { look: 'caption', words: 3, lit: 'pop', pos: 'bottom', size: 110 } },
  { name: 'Karaoke', about: 'Fills up as you go', s: { look: 'caption', words: 5, lit: 'fill', pos: 'bottom', anim: 'None' } },
  { name: 'Highlighter', about: 'A box on each word', s: { look: 'caption', words: 4, lit: 'box', pos: 'middle', anim: 'None' } },
  { name: 'Typed out', about: 'Letter by letter', s: { look: 'type', words: 6, lit: 'off', pos: 'middle' } },
  { name: 'Subtitles', about: 'Small and calm', s: { look: 'subtitle', words: 6, lit: 'off', pos: 'bottom' } },
  { name: 'Line by line', about: 'Just as you wrote it', s: { look: 'caption', words: 0, lit: 'color', pos: 'middle' }, write: true },
  {
    name: 'Teleprompter',
    about: 'All of it rolls up',
    s: { look: 'subtitle', words: -1, lit: 'off', pos: 'middle', size: 130 },
    write: true,
  },
]

/** A little stage that talks, so every choice can be seen before anything is made. */
function Demo({ p, s }: { p: TextPreset; s: CapStyle }) {
  const [i, setI] = useState(0),
    n = s.words > 0 ? s.words : 5,
    said = Math.min(SAY.length - 1, i),
    first = Math.floor(said / n) * n,
    now = SAY.slice(first, first + n),
    key = s.key ? keyWord(now.join(' ')) : null
  useEffect(() => {
    const h = setInterval(() => setI(x => (x + 1) % (SAY.length + 1)), 420)
    return () => clearInterval(h)
  }, [])
  const css = previewStyle({ ...p, plate: undefined }),
    box = p.plate && `rgba(${p.plate.c.map(x => Math.round(x * 255)).join(',')},${p.plate.o / 100})`
  let at = 0
  return (
    <div className={cx('cap-demo', 'cap-' + s.pos)} aria-hidden="true" style={p.bg ? { background: p.bg } : undefined}>
      <p
        key={first + p.animIn}
        className={`a-${p.animIn.replace(/\s+/g, '.')}`}
        style={{
          fontSize: 25 * Math.sqrt(s.size / 100),
          ...(box ? { background: box, borderRadius: '.2em', padding: '.05em .35em .1em' } : {}),
        }}
      >
        {now.map((w, k) => {
          const here = first + k === said && i < SAY.length,
            past = s.lit === 'fill' && first + k < said,
            a = at
          at += w.length + 1
          const lit = s.lit !== 'off' && ((here && s.lit !== 'box') || past) ? s.color : key && key.a === a ? s.color : null
          return (
            <span key={k} style={{ animationDelay: `${k * 0.05}s` }}>
              <b
                className={cx(here && s.lit === 'pop' && 'cap-pop')}
                style={{
                  ...css,
                  ...(lit ? { color: rgb(lit), background: 'none', WebkitTextFillColor: rgb(lit) } : {}),
                  ...(here && s.lit === 'box'
                    ? {
                        background: rgb(s.color),
                        borderRadius: '.18em',
                        boxShadow: `0 0 0 .12em ${rgb(s.color)}`,
                        WebkitTextFillColor: rgb(p.fill),
                      }
                    : {}),
                }}
              >
                {w}
              </b>
            </span>
          )
        })}
      </p>
    </div>
  )
}

function Hues({ v, on, extra, label }: { v?: number[]; on: (c: number[]) => void; extra?: React.ReactNode; label: string }) {
  const brand = useBrand(s => s.b.colors),
    all = [...brand, ...HUES, [1, 1, 1], [0.05, 0.05, 0.06]].filter((c, i, l) => l.findIndex(q => like(q, c)) === i).slice(0, 9)
  return (
    <div className="hues" role="group" aria-label={label}>
      {extra}
      {all.map((h, i) => (
        <button
          key={i}
          aria-pressed={like(v, h)}
          aria-label={`${label} ${i + 1}`}
          className={cx(like(v, h) && 'cap-is')}
          style={{ background: rgb(h) }}
          onClick={() => on(h)}
        />
      ))}
      <Color v={v ?? [1, 1, 1]} label={`${label}: any color`} on={on} />
    </div>
  )
}

const fine = (s: number) => `${Math.floor(s / 60)}:${(Math.floor((s % 60) * 10) / 10).toFixed(1).padStart(4, '0')}`
/** Long files are looked at from the part that's on the edit, and no more than this at a time. */
const MOST = 600

/** Where the song starts and ends in the clip: found by listening to how it sounds, and movable by hand. */
function Span({ a, all, v, on }: { a: Asset; all: [number, number]; v: [number, number] | null; on: (v: [number, number]) => void }) {
  const [state, setState] = useState<'look' | 'found' | 'none'>('look'),
    [play, setPlay] = useState<'' | 'start' | 'end'>(''),
    halt = useRef(() => {})
  useEffect(() => {
    let live = true
    setState('look')
    void (async () => {
      const m = musicSpan(await extractPcm(a, all[0], Math.min(all[1], all[0] + MOST)), 16000)
      if (!live) return
      setState(m ? 'found' : 'none')
      on(m ? [all[0] + m[0], Math.min(all[1], all[0] + m[1])] : all)
    })().catch(() => {
      if (!live) return
      setState('none')
      on(all)
    })
    return () => {
      live = false
    }
  }, [a.id, all[0], all[1]])
  useEffect(() => () => halt.current(), [])
  const hear = async (which: 'start' | 'end') => {
    halt.current()
    if (play === which || !v) return
    const cx = new AudioContext()
    halt.current = () => {
      halt.current = () => {}
      setPlay('')
      void cx.close()
    }
    setPlay(which)
    const [p, q] = which === 'start' ? [v[0], Math.min(v[1], v[0] + 5)] : [Math.max(v[0], v[1] - 5), v[1]],
      x = await extractPcm(a, p, q)
    if (cx.state === 'closed' || !x.length) return
    const b = cx.createBuffer(1, x.length, 16000),
      n = cx.createBufferSource()
    b.copyToChannel(x as Float32Array<ArrayBuffer>, 0)
    n.buffer = b
    n.connect(cx.destination)
    n.onended = () => cx.state !== 'closed' && halt.current()
    n.start()
  }
  if (state === 'look' || !v)
    return (
      <p className="c-note" role="status">
        Finding the song…
      </p>
    )
  const row = (name: string, which: 'start' | 'end', at: number, put: (t: number) => void) => (
    <div className="cap-row">
      <label>{name}</label>
      <Slider v={at} min={all[0]} max={all[1]} step={0.1} label={`Song ${name.toLowerCase()}`} on={put} />
      <b>{fine(at)}</b>
      <button className="c-b" aria-label={`Hear where it ${name.toLowerCase()}`} onClick={() => void hear(which)}>
        {play === which ? <Square size={13} /> : <Play size={13} />}
      </button>
    </div>
  )
  return (
    <div className="ai-field">
      <label>Where the song is</label>
      <p className="c-note">
        {state === 'found'
          ? `Found from ${fine(v[0])} to ${fine(v[1])}. Move an end if it’s off.`
          : 'I couldn’t tell where the song is, so it’s set to the whole clip. Set the ends yourself if there’s talking in it.'}
      </p>
      {row('Starts', 'start', v[0], t => on([Math.min(t, v[1] - 1), v[1]]))}
      {row('Ends', 'end', v[1], t => on([v[0], Math.max(t, v[0] + 1)]))}
    </div>
  )
}

/** Captions for what's sung. */
export const SongCaptions = () => <Captions song />

/** Make captions out of what's said or sung, or change how the ones you have look. */
export function Captions({ song = false }: { song?: boolean }) {
  useS(s => s.project)
  useS(s => s.comp)
  const ready = useAIReady(),
    sel = useS(s => s.sel),
    fonts = useS(s => s.fonts),
    layers = talkers(),
    have = comp().layers.filter(l => isCaption(l) && !l.locked)
  const mine = useLooks(),
    brand = useBrand(s => s.b),
    [src, setSrc] = useState<string>(layers.find(l => sel.includes(l.id))?.id ?? layers[0]?.id ?? '')
  const [s, setS] = useState<CapStyle>({
      ...CAP_STYLE,
      ...(brand.look ? { look: brand.look } : {}),
      ...(brand.colors[0] ? { color: brand.colors[0] } : {}),
    }),
    put = (o: Partial<CapStyle>) => setS(x => ({ ...x, ...o }))
  const [tab, setTab] = useState<'looks' | 'fx' | 'text' | 'place'>('looks'),
    [cat, setCat] = useState<string>('Social'),
    [redo, setRedo] = useState(have.length > 0 && !song)
  const [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState('')
  // the texts on the edit, for captions that look just like one of them
  const texts = comp().layers.filter(l => l.type === 'text' && l.text?.text.trim() && !isCaption(l)),
    drawn = texts.map(l => ({ ...lookOf(l, l.text!.text.replace(/\s+/g, ' ').slice(0, 24))!, id: 'l:' + l.id }))
  const [name, setName] = useState(''),
    [typed, setTyped] = useState(''),
    [how, setHow] = useState<'listen' | 'paste'>('listen'),
    [span, setSpan] = useState<[number, number] | null>(null)
  // captions someone writes themselves: when they show, and for how long
  const [write, setWrite] = useState(!song && !layers.length),
    [voice, setVoice] = useState(layers.length > 0),
    [last, setLast] = useState<number | null>(null),
    [gate, setGate] = useState(false)
  const start = get().time < comp().dur - 0.5 ? get().time : 0,
    room = comp().dur - start,
    takes = readTime(typed),
    least = Math.max(1, Math.ceil(wordCount(typed) * 0.15)),
    lasts = Math.max(least, last ?? (layers.length ? Math.min(takes, room) : takes)),
    even = write && !(voice && layers.length > 0),
    grows = start + lasts > comp().dur + 0.05
  const from = layers.find(l => l.id === src),
    file = from?.asset ? (get().project.assets[from.asset] as Asset | undefined) : undefined,
    part = from && file ? used(from, file) : null
  useEffect(() => {
    void getData<Partial<CapStyle> | null>(SLOT, null).then(o => {
      if (o) put(o)
      // someone who made a text for their song most likely wants the captions to look like it
      if (song && drawn.length && !have.length) {
        const sel1 = drawn.find(d => sel.includes(d.id.slice(2))) ?? drawn[0]
        setCat('Your texts')
        pick(sel1)
      }
    })
  }, [])
  const look = [...drawn, ...mine, ...TEXT_PRESETS].find(p => p.id === s.look) ?? TEXT_PRESETS.find(p => p.id === 'caption')!,
    p = useMemo(() => styled(look, s), [look, s])
  useEffect(() => {
    void loadFont(p.font, p.weight, p.italic)
  }, [p.font, p.weight, p.italic])
  const own = s.look.startsWith('l:') ? texts.find(l => 'l:' + l.id === s.look) : undefined
  const keep = () => own || void setData(SLOT, { ...s, words: s.words > 0 ? s.words : 3 }),
    wide = (c: { w: number; h: number }) => (l: Layer) => layoutText(l, c, 0.5).w
  const pick = (x: TextPreset) => {
    const mineToo = x.id.startsWith('l:')
    setS(({ font: _a, fill: _b, caps: _c, outline: _d, edge: _e, plate: _f, fx: _g, ...rest }) => ({
      ...rest,
      look: x.id,
      anim: 'look',
      ...(mineToo ? { pos: 'own' as const, size: 100 } : rest.pos === 'own' ? { pos: 'bottom' as const } : {}),
    }))
  }
  const style = (x: (typeof STYLES)[number]) => {
    setS(o => ({ ...CAP_STYLE, color: o.color, ...x.s }))
    if (x.s.words! < 0) setVoice(false)
  }
  /** Captions out of what was typed, one after another, without listening to anything. */
  const place = async () => {
    await loadFont(p.font, p.weight, p.italic)
    let made = 0,
      first = ''
    editComp('Written captions', c => {
      let ls: Layer[]
      if (s.words < 0) ls = scrollScript(c, typed, start, lasts, look, s, wide(c), own)
      else {
        const segs = spreadScript(typed, lasts),
          stage = { start, in: start, out: start + lasts, p: {} } as unknown as Layer
        ls = buildCaptions(c, stage, s.words ? chunkCaptions(segs, s.words) : lineCaptions(segs), look, s, own)
        for (const x of ls) fitCaption(x, c, wide(c))
      }
      if (start + lasts > c.dur) {
        const was = c.dur
        c.dur = Math.ceil((start + lasts) * 10) / 10
        // what plays and gets exported grows with it, unless someone picked a part
        if (c.work[1] > was - 0.01) c.work = [c.work[0], c.dur]
      }
      made = ls.length
      first = ls[0]?.id ?? ''
      c.layers.unshift(...ls)
    })
    keep()
    if (first) set({ sel: [first], tab: 'fx', time: comp().layers.find(x => x.id === first)!.in + 0.05 })
    toast(s.words < 0 ? 'Your script rolls up the picture.' : `Added ${made} ${made === 1 ? 'caption' : 'captions'}. Tap one to change it.`)
    shut()
  }
  const change = async () => {
    await loadFont(p.font, p.weight, p.italic)
    let n = 0
    editComp('Caption look', c => {
      for (const l of c.layers)
        if (isCaption(l) && !l.locked) {
          if (l.text!.text.includes('\n')) l.text!.text = l.text!.text.replace(/\s*\n\s*/g, ' ')
          dressCaption(l, c, look, s, own)
          fitCaption(l, c, wide(c))
          n++
        }
    })
    keep()
    toast(`Changed ${n} ${n === 1 ? 'caption' : 'captions'}.`)
    shut()
  }
  const run = async () => {
    if (even) return place()
    if (!ready) return setGate(true)
    const g = get(),
      c = comp(),
      l = c.layers.find(x => x.id === src),
      a = l?.asset ? g.project.assets[l.asset] : undefined
    if (!l || !a) return
    setErr('')
    setBusy('Getting ready…')
    try {
      let segs: Seg[]
      if (song) {
        segs = await transcribeAsset(a, t => setBusy(t), span ?? used(l, a), { name: name.trim() })
        if (!segs.length) throw new Error('I couldn’t make out any words there. Check where the song starts and ends.')
        if (how === 'paste') {
          const fit = alignWords(typed, allWords(segs))
          if (!fit) throw new Error('Those words don’t match what’s sung in this part. Check that it’s the right song.')
          segs = fit
        }
      } else {
        segs = await transcribeAsset(a, t => setBusy(t), used(l, a))
        if (!segs.length) throw new Error('No speech was found in that clip.')
        if (write) {
          const fit = alignWords(typed, allWords(segs))
          if (!fit) throw new Error('That doesn’t match what’s said in the clip. Pick “One after another” to show it anyway.')
          segs = fit
        }
      }
      await loadFont(p.font, p.weight, p.italic)
      let made = 0,
        first = ''
      editComp(song ? 'Song captions' : 'Auto captions', k => {
        const from = k.layers.find(x => x.id === src)!,
          ls = buildCaptions(
            k,
            from,
            write && s.words < 1 ? lineCaptions(segs) : chunkCaptions(segs, s.words > 0 ? s.words : 6),
            look,
            s,
            own,
          )
        for (const x of ls) {
          if (song && name.trim()) x.name = `${name.trim().slice(0, 20)}: ${x.text!.text.slice(0, 24)}`
          fitCaption(x, k, wide(k))
        }
        made = ls.length
        first = ls[0]?.id ?? ''
        k.layers.unshift(...ls)
      })
      keep()
      if (song && first) {
        // the first one is ready in the text editor, and its look can go to all of them from there
        set({ sel: [first], tab: 'fx', time: comp().layers.find(x => x.id === first)!.in + 0.05 })
        toast(`Added ${made} captions. Change one in the text editor, then tap “Same look for all captions”.`)
      } else toast(`Added ${made} captions. Tap one to edit its words.`)
      shut()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const fix = redo && have.length > 0
  const title = song ? 'Song captions' : 'Auto captions'
  if (!fix && !ready && (song || gate)) return <AIGate name={title} onClose={song ? shut : () => setGate(false)} />
  if (busy)
    return (
      <Sheet title={title} back>
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>{busy}</p>
          <p className="c-note">A minute of {song ? 'music' : 'speech'} takes a few seconds.</p>
        </div>
      </Sheet>
    )
  const list =
    cat === 'Your texts' ? drawn : cat === 'Yours' ? mine : cat === 'All' ? TEXT_PRESETS : TEXT_PRESETS.filter(x => x.cat === cat)
  const seg = <T extends string | number>(v: T, all: readonly (readonly [T, string])[], on: (v: T) => void) => (
    <div className="ai-seg">
      {all.map(([k, n]) => (
        <button key={k} aria-pressed={v === k} className={cx(v === k && 'on')} onClick={() => on(k)}>
          {n}
        </button>
      ))}
    </div>
  )
  const sw = (name: string, on: boolean, run: () => void) => (
    <label className="cap-sw">
      <input type="checkbox" checked={on} onChange={run} />
      {name}
    </label>
  )
  return (
    <Sheet
      title={title}
      back
      foot={
        fix ? (
          <button className="c-b pri" onClick={() => void change()}>
            <Check size={15} />
            Change {have.length === 1 ? 'the caption' : `all ${have.length} captions`}
          </button>
        ) : (
          <button
            className="c-b pri"
            disabled={(!even && !src) || (write && !wordCount(typed)) || (song && (!span || (how === 'paste' && !typed.trim())))}
            onClick={run}
          >
            <Wand2 size={15} />
            Add captions
          </button>
        )
      }
    >
      {have.length > 0 &&
        seg(
          redo ? 1 : 0,
          [
            [1, 'Change the ones here'],
            [0, 'Make new ones'],
          ],
          v => setRedo(!!v),
        )}
      {!fix &&
        !song &&
        seg(
          write ? 1 : 0,
          [
            [0, 'What’s said in a clip'],
            [1, 'I write them'],
          ],
          v => {
            setWrite(!!v)
            if (!v && s.words < 1) put({ words: 3 })
          },
        )}
      {!fix && !layers.length && !write ? (
        <p className="c-lead">
          {song
            ? 'Add a clip with a song in it first, or a song.'
            : 'Add a clip with talking in it first, and the captions follow what’s said. Or write them yourself.'}
        </p>
      ) : (
        <>
          <Demo p={p} s={s} />
          {!fix && write && (
            <>
              <textarea
                className="c-in cap-script"
                rows={6}
                aria-label="Your script"
                placeholder={'Write or paste everything here.\nIt gets cut into captions for you.'}
                value={typed}
                onChange={e => setTyped(e.target.value.slice(0, 12000))}
              />
              {layers.length > 0 && s.words >= 0 && (
                <div className="ai-field">
                  <label>When they show</label>
                  {seg(
                    voice ? 1 : 0,
                    [
                      [1, 'As I say them'],
                      [0, 'One after another'],
                    ],
                    v => setVoice(!!v),
                  )}
                  {voice && <p className="c-note">The AI listens to the clip and puts each word where it’s said.</p>}
                </div>
              )}
              {even && (
                <>
                  <div className="cap-row">
                    <label>Lasts</label>
                    <Slider
                      v={lasts}
                      min={least}
                      max={Math.max(room, takes * 2, least + 1)}
                      step={0.1}
                      label="How long it lasts"
                      on={setLast}
                    />
                    <b>{fine(lasts)}</b>
                  </div>
                  <p className="c-note">
                    {start > 0.05 ? `Starts at the playhead, ${fine(start)}. ` : ''}
                    {grows ? 'Your edit gets longer to fit it. ' : ''}No AI and no credits.
                  </p>
                </>
              )}
            </>
          )}
          <div className="ai-field">
            <label>Quick styles</label>
            <div className="cap-styles">
              {STYLES.filter(x => (x.write ? write && !fix : true)).map(x => (
                <button
                  key={x.name}
                  aria-pressed={Object.entries(x.s).every(([k, v]) => s[k as keyof CapStyle] === v)}
                  onClick={() => style(x)}
                >
                  <b>{x.name}</b>
                  <span>{x.about}</span>
                </button>
              ))}
            </div>
          </div>
          {!fix && !even && layers.length > 1 && (
            <div className="ai-field">
              <label>Clip</label>
              <ul className="ai-src">
                {layers.map(l => (
                  <li key={l.id}>
                    <button className={cx(src === l.id && 'on')} onClick={() => setSrc(l.id)}>
                      <AudioLines size={15} />
                      <span>{l.name}</span>
                      <span className="dur">
                        {clock(l.in)}–{clock(l.out)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!fix && song && file && part && (
            <>
              <div className="ai-field">
                <label htmlFor="song-name">Song name</label>
                <input
                  id="song-name"
                  className="c-in"
                  value={name}
                  maxLength={100}
                  placeholder="Name and artist"
                  autoComplete="off"
                  onChange={e => setName(e.target.value)}
                />
                <p className="c-note">It helps the AI hear the words right.</p>
              </div>
              <Span key={file.id} a={file} all={part} v={span} on={setSpan} />
              <div className="ai-field">
                <label>Words</label>
                {seg(
                  how,
                  [
                    ['listen', 'The AI writes them down'],
                    ['paste', 'I have them'],
                  ] as const,
                  setHow,
                )}
                {how === 'paste' ? (
                  <>
                    <textarea
                      className="c-in"
                      rows={5}
                      aria-label="The words of the song"
                      placeholder="Type or paste the words. The whole song is fine, only the part in your clip is used."
                      value={typed}
                      onChange={e => setTyped(e.target.value.slice(0, 12000))}
                    />
                    <p className="c-note">The AI puts each word at the moment it’s sung. Only use words you’re allowed to.</p>
                  </>
                ) : (
                  <p className="c-note">
                    <MicVocal size={12} /> Singing is harder to hear than talking, so check the words after. Only use songs you’re allowed
                    to.
                  </p>
                )}
              </div>
              {!drawn.length && (
                <p className="c-note">
                  <Type size={12} /> Want your own design? Add a text, make it look how you like, then come back. It shows up under Your
                  texts.
                </p>
              )}
            </>
          )}
          <div className="cap-tabs" role="tablist">
            {(
              [
                ['looks', 'Looks'],
                ['fx', 'Effects'],
                ['text', 'Text'],
                ['place', 'Layout'],
              ] as const
            ).map(([k, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                {n}
              </button>
            ))}
          </div>
          {tab === 'looks' && (
            <>
              <div className="tp-cats" role="tablist">
                {[
                  ...(drawn.length ? ['Your texts'] : []),
                  'Social',
                  'All',
                  ...(mine.length ? ['Yours'] : []),
                  ...TEXT_CATS.filter(c => c !== 'Social'),
                ].map(c => (
                  <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>
                    {c}
                  </button>
                ))}
              </div>
              {cat === 'Your texts' && <p className="c-note">The captions look and stand just like the text you pick.</p>}
              <div className="cap-looks">
                {list.map(x => (
                  <Tile
                    key={x.id}
                    p={x}
                    active={s.look === x.id}
                    onPick={() => {
                      if (!x.plus || !locked('text look', x.name, x.cat === 'Plus' ? 'tl-' + x.id : undefined)) pick(x)
                    }}
                  />
                ))}
              </div>
            </>
          )}
          {tab === 'fx' && (
            <>
              <div className="ai-field">
                <label>As words are said</label>
                {seg(
                  s.lit,
                  [
                    ['pop', 'Pop'],
                    ['color', 'Color'],
                    ['box', 'Box'],
                    ['fill', 'Fill up'],
                    ['off', 'Nothing'],
                  ] as const,
                  lit => put({ lit }),
                )}
              </div>
              {(s.lit !== 'off' || s.key) && <Hues label="Color" v={s.color} on={color => put({ color })} />}
              {sw('Color the most important word in each caption', s.key, () => put({ key: !s.key }))}
              <div className="ai-field">
                <label>How they appear</label>
                <div className="cap-pills">
                  {[['look', 'From the look'], ['None', 'Just there'], ...TEXT_ANIMS.filter(a => a !== 'None').map(a => [a, a])].map(
                    ([k, n]) => (
                      <button
                        key={k}
                        aria-pressed={s.anim === k}
                        onClick={() => {
                          if (!PLUS_ANIMS.includes(k) || !locked('text animation', k, animPic(k))) put({ anim: k })
                        }}
                      >
                        {n}
                        {PLUS_ANIMS.includes(k) && <PlusTag />}
                      </button>
                    ),
                  )}
                </div>
              </div>
              <div className="ai-field">
                <label>Glow and shadow</label>
                {seg(
                  p.fx ?? 'none',
                  [
                    ['none', 'None'],
                    ['dglow', 'Glow'],
                    ['shadow', 'Shadow'],
                  ] as const,
                  fx => put({ fx }),
                )}
              </div>
            </>
          )}
          {tab === 'text' && (
            <>
              <div className="ai-field">
                <label>Font</label>
                <div className="cap-pills cap-fonts">
                  {[...new Set([look.font, ...fonts, ...FONTS])].map(f => (
                    <button key={f} aria-pressed={p.font === f} style={{ fontFamily: `"${f}"` }} onClick={() => put({ font: f })}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ai-field">
                <label>Color of the words</label>
                <Hues label="Text color" v={s.fill ?? look.fill} on={fill => put({ fill })} />
              </div>
              <div className="cap-row">
                <label>Size</label>
                <Slider v={s.size} min={40} max={220} step={5} label="Size" on={size => put({ size })} />
                <b>{s.size}%</b>
              </div>
              <div className="cap-row">
                <label>Outline</label>
                <Slider v={p.strokeW ?? 0} min={0} max={20} step={1} label="Outline" on={outline => put({ outline })} />
                <Color v={p.stroke ?? [0, 0, 0]} label="Outline color" on={edge => put({ edge, outline: p.strokeW || 6 })} />
              </div>
              {sw('ALL CAPS', !!p.caps, () => put({ caps: !p.caps }))}
              <div className="cap-row">
                {sw('Box behind', !!p.plate, () => put({ plate: p.plate ? null : { c: [0, 0, 0], o: 65 } }))}
                {p.plate && (
                  <>
                    <Color v={p.plate.c} label="Box color" on={c => put({ plate: { ...p.plate!, c } })} />
                    <Slider v={p.plate.o} min={5} max={100} label="How solid the box is" on={o => put({ plate: { ...p.plate!, o } })} />
                  </>
                )}
              </div>
            </>
          )}
          {tab === 'place' && (
            <>
              {!fix && (
                <div className="ai-field">
                  <label>Words at a time</label>
                  {seg(
                    s.words,
                    [
                      [1, '1'],
                      [2, '2'],
                      [3, '3'],
                      [4, '4'],
                      [5, '5'],
                      [6, '6'],
                      ...(write ? ([[0, 'Line'], ...(even ? [[-1, 'All']] : [])] as [number, string][]) : []),
                    ],
                    words => put({ words }),
                  )}
                </div>
              )}
              <div className="ai-field">
                <label>Where</label>
                {seg(
                  s.pos,
                  [
                    ...(own ? ([['own', 'Like the text']] as const) : []),
                    ['top', 'Top'],
                    ['middle', 'Middle'],
                    ['bottom', 'Bottom'],
                  ] as const,
                  pos => put({ pos }),
                )}
              </div>
            </>
          )}
        </>
      )}
      {err && <p className="ai-err">{err}</p>}
      {!fix && !even && <CreditsLine />}
    </Sheet>
  )
}
