import { useState } from 'react'
import { Pipette, Plus, Trash2, X } from 'lucide-react'
import type { Gradient, RGB } from '../types'
import { cssOf, fromHex, fromHsb, gradAt, hexOf, toCmyk, toHsb, toLab } from '../paint'
import { ps, pset, usePhoto } from '../store'
import { colorAt, liveGrad } from '../tools'
import { mine, saveOwn } from '../io/keep'
import { GRADIENTS } from '../presets/gradients'
import { cx, drag, gradCss, GradChip, NumBox, Row, Seg, Sw, usePhone } from './kit'
import { Win } from './dialogs'

/** The square and the rainbow bar. */
export function Field({ c, on, h: hue, setH }: { c: RGB; on: (c: RGB) => void; h: number; setH: (h: number) => void }) {
  const [, s, b] = toHsb(c),
    sq = (e: { clientX: number; clientY: number }, el: Element) => {
      const r = el.getBoundingClientRect()
      on(
        fromHsb([
          hue,
          Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)),
          Math.max(0, Math.min(100, 100 - ((e.clientY - r.top) / r.height) * 100)),
        ]),
      )
    },
    bar = (e: { clientY: number }, el: Element) => {
      const r = el.getBoundingClientRect(),
        h = Math.max(0, Math.min(359.9, 360 - ((e.clientY - r.top) / r.height) * 360))
      setH(h)
      on(fromHsb([h, s, b]))
    }
  return (
    <div className="pcf">
      <div
        className="sq"
        style={{ background: `linear-gradient(0deg,#000,transparent),linear-gradient(90deg,#fff,hsl(${hue} 100% 50%))` }}
        onPointerDown={e => {
          const el = e.currentTarget
          sq(e, el)
          drag(e, (_x, _y, ev) => sq(ev, el))
        }}
      >
        <i style={{ left: s + '%', top: 100 - b + '%', background: cssOf(c) }} />
      </div>
      <div
        className="hb"
        onPointerDown={e => {
          const el = e.currentTarget
          bar(e, el)
          drag(e, (_x, _y, ev) => bar(ev, el))
        }}
      >
        <i style={{ top: 100 - hue / 3.6 + '%' }} />
      </div>
    </div>
  )
}
export const useHue = (c: RGB): [number, (h: number) => void] => {
  const h = toHsb(c),
    [k, setK] = useState(h[0])
  return [h[1] > 1 && h[2] > 1 && Math.abs(((h[0] - k + 540) % 360) - 180) > 1.5 ? h[0] : k, setK]
}
export const Hex = ({ c, on }: { c: RGB; on: (c: RGB) => void }) => {
  const [t, setT] = useState<string | null>(null)
  return (
    <label className="phex">
      #
      <input
        aria-label="Hex color"
        value={t ?? hexOf(c)}
        maxLength={7}
        onFocus={e => {
          setT(hexOf(c))
          e.target.select()
        }}
        onChange={e => {
          setT(e.target.value)
          const x = fromHex(e.target.value)
          if (x && e.target.value.replace('#', '').length === 6) on(x)
        }}
        onBlur={() => {
          const x = t && fromHex(t)
          if (x) on(x)
          setT(null)
        }}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
}
export function ColorDialog({ c: c0, on, title }: { c: RGB; on: (c: RGB) => void; title: string }) {
  const [c, setC] = useState<RGB>(c0),
    [hue, setH] = useHue(c),
    [web, setWeb] = useState(false),
    [live, setLive] = useState(false),
    phone = usePhone(),
    put = (x: RGB) => {
      if (web) x = x.map(v => Math.round(v * 5) / 5) as RGB
      setC(x)
      on(x)
    },
    h = toHsb(c),
    rgb = c.map(v => Math.round(v * 255)),
    cmyk = toCmyk(c),
    lab = toLab(c),
    close = (ok: boolean) => {
      if (!ok) on(c0)
      pset({ pickc: null, ...(live ? { dlg: null } : {}) } as any)
    }
  const eye = () => {
    const was = ps().dlg
    if (live) {
      setLive(false)
      return pset({ dlg: was?.back ?? null })
    }
    setLive(true)
    pset({
      dlg: {
        ...(was ?? { k: 'eye' }),
        pickAt: (e: any) => {
          const x = colorAt(e.x, e.y, 1, true)
          if (x) {
            setC(x)
            on(x)
          }
        },
      },
    })
  }
  const T = ({ n, v, s, max }: { n: string; v: number; s: (v: number) => void; max: number }) => (
    <label className="pcn">
      <span>{n}</span>
      <NumBox v={Math.round(v)} on={s} min={0} max={max} label={n} />
    </label>
  )
  return (
    <Win
      title={title.startsWith('Color') || phone ? title : `Color Picker (${title})`}
      w={470}
      close={() => close(false)}
      ok={() => close(true)}
    >
      <div className="pcd">
        <Field c={c} on={put} h={hue} setH={setH} />
        <div className="pcs">
          <div className="pcmp">
            <i style={{ background: cssOf(c) }} />
            <i style={{ background: cssOf(c0) }} title="Before" onClick={() => put(c0)} />
          </div>
          <div className="pcg">
            {T({
              n: 'H',
              v: h[0],
              s: v => {
                setH(v)
                put(fromHsb([v, h[1], h[2]]))
              },
              max: 360,
            })}
            {T({ n: 'S', v: h[1], s: v => put(fromHsb([hue, v, h[2]])), max: 100 })}
            {T({ n: 'B', v: h[2], s: v => put(fromHsb([hue, h[1], v])), max: 100 })}
            {['R', 'G', 'B'].map((n, i) => (
              <T key={n + i} n={n} v={rgb[i]} s={v => put(c.map((q, k) => (k === i ? v / 255 : q)) as RGB)} max={255} />
            ))}
          </div>
          <Hex c={c} on={put} />
          <p className="note">
            L {lab[0]} a {lab[1]} b {lab[2]}
            <br />C {cmyk[0]} M {cmyk[1]} Y {cmyk[2]} K {cmyk[3]}
          </p>
        </div>
      </div>
      <div className="prow">
        <button className={cx('b2', live && 'on')} onClick={eye}>
          <Pipette size={14} />
          From the picture
        </button>
        <button
          className="b2"
          onClick={() => {
            pset(s => ({ swatches: [c, ...s.swatches.filter(x => hexOf(x) !== hexOf(c))].slice(0, 120) }))
            void saveOwn()
          }}
        >
          Add to Swatches
        </button>
        <label className="pck">
          <input type="checkbox" checked={web} onChange={e => setWeb(e.target.checked)} />
          <span>Web colors only</span>
        </label>
      </div>
      <Swatches on={put} />
    </Win>
  )
}
const SW0: RGB[] = [
  'ff0000',
  'ffff00',
  '00ff00',
  '00ffff',
  '0000ff',
  'ff00ff',
  'ffffff',
  'ebebeb',
  'd7d7d7',
  'c2c2c2',
  'adadad',
  '959595',
  '7d7d7d',
  '626262',
  '464646',
  '262626',
  '000000',
  'ee1d24',
  'f16522',
  'f7941d',
  'fff100',
  '8fc63d',
  '37b44a',
  '00a650',
  '00a99e',
  '00aeef',
  '0072bc',
  '0054a5',
  '2f3192',
  '652c91',
  '91278f',
  'ed008c',
  'ee105a',
  'f7977a',
  'fbad82',
  'fdc68c',
  'fff799',
  'c6df9c',
  'a4d49d',
  '81ca9d',
  '7bcdc9',
  '6ccff7',
  '7ca6d8',
  '8293ca',
  '8881be',
  'a286bd',
  'bc8cbf',
  'f49bc1',
  'f5999d',
  '9e0b0f',
  'a0410d',
  'a36209',
  'aba000',
  '588528',
  '197b30',
  '007236',
  '00736a',
  '0076a4',
  '004a80',
  '003370',
  '1d1363',
  '450e61',
  '62055f',
  '9e005c',
  '9d0039',
  '8c6239',
  '754c24',
  '603813',
  'c69c6d',
  'f3d3b5',
  'e0ac84',
  'b97a56',
  '7a4a2e',
  'ff6b45',
].map(h => fromHex(h)!)
export function Swatches({ on, edit }: { on: (c: RGB) => void; edit?: boolean }) {
  const own = usePhoto(s => s.swatches)
  return (
    <div className="psws">
      {[...own, ...SW0].map((c, i) => (
        <button
          key={i}
          title={'#' + hexOf(c)}
          aria-label={'#' + hexOf(c)}
          style={{ background: cssOf(c) }}
          onClick={e => {
            if (edit && e.altKey && i < own.length) {
              pset({ swatches: own.filter((_, k) => k !== i) })
              return void saveOwn()
            }
            on(c)
          }}
        />
      ))}
      {edit && (
        <button
          className="add"
          title="Add the foreground color"
          aria-label="Add the foreground color"
          onClick={() => {
            pset(s => ({ swatches: [s.fg, ...s.swatches].slice(0, 120) }))
            void saveOwn()
          }}
        >
          <Plus size={11} />
        </button>
      )}
    </div>
  )
}
/** Presets, and a bar where stops can be added, moved and colored. */
export function GradDialog({ g: g0, on }: { g: Gradient; on: (g: Gradient) => void }) {
  const [g, setG] = useState<Gradient>(() => structuredClone(liveGrad(g0))),
    [cur, setCur] = useState<{ k: 'c' | 'a'; i: number }>({ k: 'c', i: 0 }),
    phone = usePhone(),
    put = (x: Gradient) => {
      setG(x)
      on(x)
    },
    close = () => pset({ pickg: null } as any),
    bar = (e: React.PointerEvent, el: Element) => {
      const r = el.getBoundingClientRect()
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    }
  const stops = g.stops,
    al = g.alpha,
    S = cur.k === 'c' ? stops[cur.i] : al[cur.i],
    upd = (v: object) =>
      put(
        cur.k === 'c'
          ? { ...g, stops: sort(stops.map((s, i) => (i === cur.i ? { ...s, ...v } : s))) }
          : { ...g, alpha: sort(al.map((s, i) => (i === cur.i ? { ...s, ...v } : s))) },
      )
  const add = (k: 'c' | 'a', t: number) => {
    const q = gradAt(g, t)
    if (k === 'c') {
      const l = sort([...stops, { at: t, c: q.slice(0, 3) as RGB }])
      put({ ...g, name: 'Custom', stops: l })
      setCur({ k, i: l.findIndex(s => s.at === t) })
    } else {
      const l = sort([...al, { at: t, a: q[3] }])
      put({ ...g, name: 'Custom', alpha: l })
      setCur({ k, i: l.findIndex(s => s.at === t) })
    }
  }
  const pin = (k: 'c' | 'a', s: any, i: number, st: React.CSSProperties) => (
    <i
      key={k + i}
      className={cx('pin', k, cur.k === k && cur.i === i && 'on')}
      style={{ left: s.at * 100 + '%', ...st }}
      onPointerDown={e => {
        e.stopPropagation()
        setCur({ k, i })
        const el = e.currentTarget.parentElement!,
          base = k === 'c' ? stops : al
        drag(e, (_x, dy, ev) => {
          const t = bar(ev as any, el),
            out = Math.abs(dy) > 42 && base.length > 2,
            l: any = out ? (base as any[]).filter((_, n) => n !== i) : sort((base as any[]).map((q, n) => (n === i ? { ...q, at: t } : q)))
          put(k === 'c' ? { ...g, name: 'Custom', stops: l } : { ...g, name: 'Custom', alpha: l })
          setCur({ k, i: out ? 0 : l.findIndex((q: any) => q.at === t) })
        })
      }}
    />
  )
  return (
    <Win
      title="Gradient Editor"
      w={460}
      close={() => {
        on(g0)
        close()
      }}
      ok={close}
    >
      <div className="pgps">
        {[...(mine.grads.length ? [{ group: 'Mine', items: mine.grads as Gradient[] }] : []), ...GRADIENTS].map(x => (
          <details key={x.group} open={x.group === 'Basics' || x.group === 'Mine'}>
            <summary>{x.group}</summary>
            <div>
              {x.items.map((q, i) => (
                <GradChip
                  key={i}
                  g={liveGrad(q)}
                  title={q.name}
                  on={() => {
                    put(x.group === 'Basics' && i < 2 ? q : structuredClone(q))
                    setCur({ k: 'c', i: 0 })
                  }}
                />
              ))}
            </div>
          </details>
        ))}
      </div>
      <div className="pge">
        <div className="rail" onPointerDown={e => add('a', bar(e, e.currentTarget))}>
          {al.map((s, i) => pin('a', s, i, { background: cssOf([1 - s.a, 1 - s.a, 1 - s.a]) }))}
        </div>
        <div className="pgr lrg" style={{ '--g': gradCss(liveGrad(g)) } as any} />
        <div className="rail" onPointerDown={e => add('c', bar(e, e.currentTarget))}>
          {stops.map((s, i) => pin('c', s, i, { background: cssOf(s.c) }))}
        </div>
      </div>
      {S && (
        <div className="prow">
          {cur.k === 'c' ? (
            <>
              <span className="plb">Color</span>
              <Sw
                c={(S as any).c}
                on={c => {
                  const i = cur.i
                  put({ ...g, name: 'Custom', stops: stops.map((s, k) => (k === i ? { ...s, c } : s)) })
                }}
              />
            </>
          ) : (
            <>
              <span className="plb">Opacity</span>
              <NumBox v={Math.round((S as any).a * 100)} on={v => upd({ a: v / 100 })} min={0} max={100} unit="%" label="Opacity" />
            </>
          )}
          <span>Location</span>
          <NumBox v={Math.round(S.at * 100)} on={v => upd({ at: v / 100 })} min={0} max={100} unit="%" label="Location" />
          <button
            className="ib"
            aria-label="Delete stop"
            disabled={(cur.k === 'c' ? stops : al).length < 3}
            onClick={() => {
              put(cur.k === 'c' ? { ...g, stops: stops.filter((_, i) => i !== cur.i) } : { ...g, alpha: al.filter((_, i) => i !== cur.i) })
              setCur({ k: 'c', i: 0 })
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}
      {S && <Row name="Midpoint" v={Math.round((S.mid ?? 0.5) * 100)} on={v => upd({ mid: v / 100 })} min={5} max={95} unit="%" />}
      <Seg
        v={g.noise ? 'n' : 's'}
        on={k => put(k === 'n' ? { ...g, noise: { rough: 0.5, seed: 1 } } : { ...g, noise: undefined })}
        opts={[
          ['s', 'Solid'],
          ['n', 'Noise'],
        ]}
        title="Gradient type"
      />
      {g.noise && (
        <>
          <Row
            name="Roughness"
            v={Math.round(g.noise.rough * 100)}
            on={v => put({ ...g, noise: { ...g.noise!, rough: v / 100 } })}
            min={0}
            max={95}
            unit="%"
          />
          <Row name="Variation" v={g.noise.seed} on={v => put({ ...g, noise: { ...g.noise!, seed: v } })} min={1} max={100} />
        </>
      )}
      <button
        className="b2"
        onClick={() => {
          mine.grads.unshift({ ...structuredClone(liveGrad(g)), name: 'My gradient ' + (mine.grads.length + 1) })
          void saveOwn()
          setG({ ...g })
        }}
      >
        <Plus size={13} />
        Save as a preset
      </button>
      {phone && null}
    </Win>
  )
}
const sort = <X extends { at: number }>(l: X[]) => [...l].sort((a, b) => a.at - b.at)
export { X }
