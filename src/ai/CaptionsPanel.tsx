import { animPic, locked } from '../plus/gate'
import { PLUS_ANIMS } from '../plus/list'
import { PlusTag } from '../plus/PlusSheet'
import { useEffect, useMemo, useState } from 'react'
import { AudioLines, Check, Wand2 } from 'lucide-react'
import { Color, cx, Slider } from '../ui/bits'
import { comp, editComp, get, toast, useS } from '../ui/store'
import { getData, setData } from '../ui/platform'
import { FONTS, loadFont } from '../ui/persist'
import { useLooks } from '../ui/looks'
import { Tile } from '../ui/textfx'
import { layoutText, TEXT_ANIMS } from '../engine/raster'
import { previewStyle, rgb, TEXT_CATS, TEXT_PRESETS, type TextPreset } from '../core/textPresets'
import type { Layer } from '../core/types'
import { useBrand } from './brand'
import { AIGate, CreditsLine, useAIReady } from './ready'
import { transcribeAsset } from './transcribe'
import { buildCaptions, CAP_STYLE, chunkCaptions, dressCaption, fitCaption, isCaption, keyWord, styled, type CapStyle } from './captions'
import { HUES, Sheet, shut, talkers } from './Tools'
import './captions.css'

const SLOT = 'caption-style',
  SAY = ['This', 'is', 'how', 'captions', 'look']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const like = (a?: number[], b?: number[]) => !!a && !!b && rgb(a) === rgb(b)

/** A little stage that talks, so every choice can be seen before anything is made. */
function Demo({ p, s }: { p: TextPreset; s: CapStyle }) {
  const [i, setI] = useState(0),
    n = Math.max(1, s.words),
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

/** Make captions out of what's said, or change how the ones you have look. */
export function Captions() {
  useS(s => s.project)
  useS(s => s.comp)
  const sel = useS(s => s.sel),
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
    [redo, setRedo] = useState(have.length > 0)
  const [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState('')
  useEffect(() => {
    void getData<Partial<CapStyle> | null>(SLOT, null).then(o => {
      if (o) put(o)
    })
  }, [])
  const look = [...mine, ...TEXT_PRESETS].find(p => p.id === s.look) ?? TEXT_PRESETS.find(p => p.id === 'caption')!,
    p = useMemo(() => styled(look, s), [look, s])
  useEffect(() => {
    void loadFont(p.font, p.weight, p.italic)
  }, [p.font, p.weight, p.italic])
  const keep = () => void setData(SLOT, s),
    wide = (c: { w: number; h: number }) => (l: Layer) => layoutText(l, c, 0.5).w
  const change = async () => {
    await loadFont(p.font, p.weight, p.italic)
    let n = 0
    editComp('Caption look', c => {
      for (const l of c.layers)
        if (isCaption(l) && !l.locked) {
          if (l.text!.text.includes('\n')) l.text!.text = l.text!.text.replace(/\s*\n\s*/g, ' ')
          dressCaption(l, c, look, s)
          fitCaption(l, c, wide(c))
          n++
        }
    })
    keep()
    toast(`Changed ${n} ${n === 1 ? 'caption' : 'captions'}.`)
    shut()
  }
  const run = async () => {
    const g = get(),
      c = comp(),
      l = c.layers.find(x => x.id === src),
      a = l?.asset ? g.project.assets[l.asset] : undefined
    if (!l || !a) return
    setErr('')
    setBusy('Getting ready…')
    try {
      const sv = l.p.speed,
        sp = sv && !sv.k?.length && typeof sv.v === 'number' && sv.v > 0 ? sv.v / 100 : 1
      const range: [number, number] = [Math.max(0, (l.in - l.start) * sp), Math.min(a.dur, (l.out - l.start) * sp)]
      const segs = await transcribeAsset(a, t => setBusy(t), range)
      if (!segs.length) throw new Error('No speech was found in that clip.')
      await loadFont(p.font, p.weight, p.italic)
      let made = 0
      editComp('Auto captions', k => {
        const from = k.layers.find(x => x.id === src)!,
          ls = buildCaptions(k, from, chunkCaptions(segs, s.words), look, s)
        for (const x of ls) fitCaption(x, k, wide(k))
        made = ls.length
        k.layers.unshift(...ls)
      })
      keep()
      toast(`Added ${made} captions. Tap one to edit its words.`)
      shut()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  const fix = redo && have.length > 0,
    ready = useAIReady()
  if (!fix && !ready) return <AIGate name="Auto captions" onClose={shut} />
  if (busy)
    return (
      <Sheet title="Auto captions" back>
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>{busy}</p>
          <p className="c-note">A minute of speech takes a few seconds.</p>
        </div>
      </Sheet>
    )
  const list = cat === 'Yours' ? mine : cat === 'All' ? TEXT_PRESETS : TEXT_PRESETS.filter(x => x.cat === cat)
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
      title="Auto captions"
      back
      foot={
        fix ? (
          <button className="c-b pri" onClick={() => void change()}>
            <Check size={15} />
            Change {have.length === 1 ? 'the caption' : `all ${have.length} captions`}
          </button>
        ) : (
          <button className="c-b pri" disabled={!src} onClick={run}>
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
      {!fix && !layers.length ? (
        <p className="c-lead">Add a clip with talking in it first. Captions follow what's said.</p>
      ) : (
        <>
          <Demo p={p} s={s} />
          {!fix && layers.length > 1 && (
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
                {['Social', 'All', ...(mine.length ? ['Yours'] : []), ...TEXT_CATS.filter(c => c !== 'Social')].map(c => (
                  <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>
                    {c}
                  </button>
                ))}
              </div>
              <div className="cap-looks">
                {list.map(x => (
                  <Tile
                    key={x.id}
                    p={x}
                    active={s.look === x.id}
                    onPick={() => {
                      if (!x.plus || !locked('text look', x.name, x.cat === 'Plus' ? 'tl-' + x.id : undefined))
                        setS(({ font: _a, fill: _b, caps: _c, outline: _d, edge: _e, plate: _f, fx: _g, ...rest }) => ({
                          ...rest,
                          look: x.id,
                          anim: 'look',
                        }))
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
      {!fix && <CreditsLine />}
    </Sheet>
  )
}
