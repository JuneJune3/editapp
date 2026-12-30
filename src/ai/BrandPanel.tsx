import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, PartyPopper, Plus, Trash2, X } from 'lucide-react'
import { nextYear, season } from '../core/season'
import { previewStyle, TEXT_PRESETS } from '../core/textPresets'
import type { Comp } from '../core/types'
import { cx } from '../ui/bits'
import { loadFont } from '../ui/persist'
import { pickFiles } from '../ui/platform'
import { edit, editComp, fail, get, set, toast, useS } from '../ui/store'
import { brandLayers, logoFile, setBrand, setLogo, useBrand, type Brand } from './brand'
import { BURSTS, countdown, type Count } from './countdown'
import { soundAsset, soundsAt } from './putsound'
import { Sheet, shut } from './Tools'

const hex = (c: number[]) =>
    '#' +
    c
      .slice(0, 3)
      .map(v =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join(''),
  un = (h: string) => [1, 3, 5].map(i => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000)
const Looks = ({ ids, v, set: put, none }: { ids: string[]; v: string; set: (v: string) => void; none?: string }) => (
  <div className="ai-looks">
    {none && (
      <button aria-pressed={!v} className={cx(!v && 'on')} onClick={() => put('')}>
        <span style={{ color: 'var(--mut)' }}>{none}</span>
      </button>
    )}
    {ids.map(id => {
      const p = TEXT_PRESETS.find(x => x.id === id)!
      return (
        <button key={id} aria-label={p.name} aria-pressed={v === id} className={cx(v === id && 'on')} onClick={() => put(id)}>
          <b style={previewStyle(p)}>Aa</b>
        </button>
      )
    })}
  </div>
)
const CORNERS: [Brand['corner'], string][] = [
  ['tl', 'Top left'],
  ['tr', 'Top right'],
  ['bl', 'Bottom left'],
  ['br', 'Bottom right'],
]

/** Set once: new clips and captions use it by themselves. */
export function BrandKit() {
  const b = useBrand(s => s.b),
    view = useS(s => s.view),
    [pic, setPic] = useState<Blob | null>(null),
    url = useMemo(() => pic && URL.createObjectURL(pic), [pic])
  useEffect(() => {
    if (b.logo) void logoFile().then(f => setPic(f ?? null))
    else setPic(null)
  }, [b.logo])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  const logo = async () => {
    try {
      const [f] = await pickFiles('image/*', false)
      if (f) await setLogo(f)
    } catch (e) {
      fail(e)
    }
  }
  const here = async () => {
    try {
      const f = await brandLayers(b)
      if (!f) return
      edit('Add my logo', p => {
        const c = p.comps[get().comp] as Comp
        c.layers = c.layers.filter(l => l.name !== 'Logo')
        c.layers.unshift(...f(p as any, c))
      })
      toast('Your logo is on this edit.')
      shut()
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Sheet
      title="Your brand"
      back
      foot={
        <>
          {view === 'edit' && b.logo && (
            <button className="c-b" onClick={() => void here()}>
              Put my logo on this edit
            </button>
          )}
          <button className="c-b pri" onClick={shut}>
            Done
          </button>
        </>
      }
    >
      <p className="c-lead">
        Set these once. Clips and captions made with AI use them by themselves, so everything you post looks like yours.
      </p>
      <div className="ai-field">
        <label>Colors</label>
        <div className="br-c">
          {b.colors.map((c, i) => (
            <span key={i}>
              <input
                type="color"
                value={hex(c)}
                aria-label={`Color ${i + 1}`}
                onChange={e => setBrand({ colors: b.colors.map((x, j) => (j === i ? un(e.target.value) : x)) })}
              />
              <button aria-label={`Remove color ${i + 1}`} onClick={() => setBrand({ colors: b.colors.filter((_, j) => j !== i) })}>
                <X size={12} />
              </button>
            </span>
          ))}
          {b.colors.length < 5 && (
            <button
              className="add"
              aria-label="Add a color"
              onClick={() =>
                setBrand({
                  colors: [
                    ...b.colors,
                    [
                      [1, 0.42, 0.27],
                      [1, 0.85, 0.2],
                      [0.35, 0.55, 1],
                      [0.2, 0.8, 0.55],
                      [0.8, 0.4, 1],
                    ][b.colors.length],
                  ],
                })
              }
            >
              <Plus size={16} />
            </button>
          )}
        </div>
        <p className="c-note">The first one lights up the word being said in captions.</p>
      </div>
      <div className="ai-field">
        <label>Caption look</label>
        <Looks
          ids={['caption', 'punch', 'impact', 'bebas', 'slide', 'comic', 'elegant', 'neon']}
          v={b.look}
          set={look => setBrand({ look })}
          none="Ask"
        />
      </div>
      <div className="ai-field">
        <label>Logo</label>
        {b.logo ? (
          <>
            <div className="br-l">
              {url && <img src={url} alt="Your logo" />}
              <button className="c-b" onClick={() => void logo()}>
                <ImagePlus size={14} />
                Change
              </button>
              <button className="c-b" onClick={() => void setLogo(null)}>
                <Trash2 size={14} />
                Remove
              </button>
            </div>
            <div className="ai-seg">
              {CORNERS.map(([k, n]) => (
                <button
                  key={k}
                  aria-pressed={b.corner === k}
                  className={cx(b.corner === k && 'on')}
                  onClick={() => setBrand({ corner: k })}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="ai-seg">
              {(
                [
                  [10, 'Small'],
                  [14, 'Medium'],
                  [20, 'Large'],
                ] as const
              ).map(([k, n]) => (
                <button key={k} aria-pressed={b.size === k} className={cx(b.size === k && 'on')} onClick={() => setBrand({ size: k })}>
                  {n}
                </button>
              ))}
            </div>
          </>
        ) : (
          <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void logo()}>
            <ImagePlus size={14} />
            Pick a picture
          </button>
        )}
      </div>
      <p className="c-note">A PNG with a see-through background looks best. Everything here stays on this device.</p>
    </Sheet>
  )
}

/** 3, 2, 1, and a big finish. */
export function Countdown() {
  const ny = season() === 'newyear',
    [from, setFrom] = useState(ny ? 10 : 3),
    [end, setEnd] = useState(ny ? `HAPPY NEW YEAR ${nextYear()}` : 'LET’S GO'),
    [look, setLook] = useState(ny ? 'nye' : 'countdown'),
    [burst, setBurst] = useState<Count['burst']>(ny ? 'fireworks' : 'confetti'),
    [snd, setSnd] = useState(true),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('')
  const run = async () => {
    setErr('')
    setBusy(true)
    try {
      const p = TEXT_PRESETS.find(x => x.id === look)!
      await loadFont(p.font, p.weight, false)
      const at = Math.max(0, get().time),
        tick = snd ? await soundAsset('click') : null,
        boom = snd ? await soundAsset('boom') : null
      let ids: string[] = []
      editComp('Countdown', k => {
        const c = k as Comp,
          zero = at + from,
          need = zero + 4
        if (c.dur < need) c.dur = need
        const l = countdown(c, { from, at, end, look, burst, stay: 5 }),
          s = [
            ...(tick
              ? soundsAt(
                  c,
                  tick,
                  'click',
                  Array.from({ length: from }, (_, i) => at + i),
                  80,
                )
              : []),
            ...(boom ? soundsAt(c, boom, 'boom', [zero], 100) : []),
          ]
        ids = l.map(x => x.id)
        c.layers.unshift(...l)
        c.layers.push(...s)
      })
      set({ sel: [], time: at })
      toast(`${from} seconds, then the big moment. ${ids.length} layers you can change.`)
      shut()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      title="Countdown"
      back
      foot={
        <button className="c-b pri" disabled={busy} onClick={() => void run()}>
          <PartyPopper size={15} />
          {busy ? 'Adding…' : 'Add it'}
        </button>
      }
    >
      <p className="c-lead">Starts where your playhead is. Line the zero up with the drop of your song.</p>
      <div className="ai-field">
        <label>Count from</label>
        <div className="ai-seg">
          {[10, 5, 3].map(n => (
            <button key={n} aria-pressed={from === n} className={cx(from === n && 'on')} onClick={() => setFrom(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="ai-field">
        <label htmlFor="cd-e">Then it says</label>
        <input id="cd-e" className="c-in" maxLength={40} value={end} onChange={e => setEnd(e.target.value)} />
      </div>
      <div className="ai-field">
        <label>Look</label>
        <Looks ids={['nye', 'countdown', 'party', 'frost', 'sweet', 'neon', 'title']} v={look} set={setLook} />
      </div>
      <div className="ai-field">
        <label>With</label>
        <div className="ai-chips">
          {Object.entries(BURSTS).map(([k, n]) => (
            <button key={k} aria-pressed={burst === k} className={cx(burst === k && 'on')} onClick={() => setBurst(k as Count['burst'])}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="ai-mini">
        <label>
          <input type="checkbox" checked={snd} onChange={e => setSnd(e.target.checked)} />A tick for every number and a boom at zero
        </label>
      </div>
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
    </Sheet>
  )
}
