import { useEffect, useMemo, useRef, useState } from 'react'
import type { AdjustKind, Curve, Gradient, RGB } from '../types'
import { adjDef, readCube, SELRANGES, RANGES, type Lv } from '../adjust'
import { LOOKS } from '../presets/looks'
import { act, fail, pset } from '../store'
import { flat, seen } from '../engine'
import { Check, CurveBox, drag, GradChip, NumBox, Params, Row, Seg, Sel, cx, useSteady } from './kit'
import { pickFiles } from '../../ui/platform'

/** The settings of each adjustment. Used by the Properties panel and by Image > Adjustments. */
export const askGrad = (g: Gradient, on: (g: Gradient) => void) => pset(s => ({ pickg: { g, on }, tick: s.tick + 1 }) as any)
const lum = (px: Uint8ClampedArray, k: number, st = 1) => {
  const h = new Uint32Array(256)
  for (let i = 0; i < px.length; i += 4 * st)
    if (px[i + 3] > 8) h[k < 0 ? Math.round(0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) : px[i + k]]++
  return h
}
/** How the light is spread in what the adjustment works on. */
function useHist(ch: string, own = false) {
  const d = useSteady(),
    id = act()?.id
  return useMemo(() => {
    if (!d) return new Uint32Array(256)
    try {
      const l = act(),
        i = d.layers.findIndex(x => x.id === l?.id),
        px =
          own && l?.pix
            ? flat({ ...d, layers: [{ ...l, op: 100, fx: undefined, mask: undefined, blend: 'normal', clip: false }] })
            : l?.kind === 'adjust' && i >= 0
              ? flat({ ...d, layers: d.layers.slice(i + 1) })
              : seen()
      return lum(px, { rgb: -1, r: 0, g: 1, b: 2 }[ch] ?? -1, Math.max(1, Math.round((d.w * d.h) / 4e5)))
    } catch {
      return new Uint32Array(256)
    }
  }, [ch, id, d?.w, own])
}
export const HistSvg = ({ h, c = '#c9ced6' }: { h: ArrayLike<number>; c?: string }) => {
  const a = [...(h as any)] as number[],
    s = [...a.slice(1, 255)].sort((x, y) => x - y),
    m = Math.max(1, s[Math.floor(s.length * 0.985)] * 1.15)
  return (
    <svg className="phist" viewBox="0 0 256 100" preserveAspectRatio="none">
      <path fill={c} d={'M0 100' + a.map((v, i) => `L${i} ${(100 - Math.min(1, v / m) * 100).toFixed(1)}`).join('') + 'L255 100Z'} />
    </svg>
  )
}
const CH: [string, string][] = [
    ['rgb', 'RGB'],
    ['r', 'Red'],
    ['g', 'Green'],
    ['b', 'Blue'],
  ],
  CC: Record<string, string> = { rgb: '#d9dce1', r: '#ff5a5a', g: '#55d46a', b: '#5b93ff' }
function Levels({ v, on, own }: P) {
  const [c, setC] = useState('rgb'),
    l = v[c] as Lv,
    h = useHist(c, own),
    el = useRef<HTMLDivElement>(null),
    set = (i: number, x: number) => on({ [c]: l.map((q, k) => (k === i ? x : q)) }),
    mid = l[0] + (l[2] - l[0]) * Math.pow(0.5, l[1]),
    at = (e: PointerEvent | React.PointerEvent) => {
      const b = el.current!.getBoundingClientRect()
      return Math.max(0, Math.min(255, ((e.clientX - b.left) / b.width) * 255))
    }
  const dn = (e: React.PointerEvent, f: (x: number) => void) => {
    e.preventDefault()
    drag(e, (_a, _b, ev) => f(at(ev)))
  }
  return (
    <>
      <div className="prow">
        <Seg v={c} on={setC} opts={CH} title="Channel" />
      </div>
      <div className="plev" ref={el}>
        <HistSvg h={h} c={CC[c]} />
        <div className="tr">
          <i style={{ left: l[0] / 2.55 + '%' }} className="b" onPointerDown={e => dn(e, x => set(0, Math.round(Math.min(l[2] - 2, x))))} />
          <i
            style={{ left: mid / 2.55 + '%' }}
            className="m"
            onPointerDown={e =>
              dn(e, x => set(1, +Math.max(0.1, Math.min(9.99, Math.log((x - l[0]) / Math.max(1, l[2] - l[0])) / Math.log(0.5))).toFixed(2)))
            }
          />
          <i style={{ left: l[2] / 2.55 + '%' }} className="w" onPointerDown={e => dn(e, x => set(2, Math.round(Math.max(l[0] + 2, x))))} />
        </div>
      </div>
      <div className="prow three">
        <NumBox v={l[0]} on={x => set(0, x)} min={0} max={253} label="Black input" />
        <NumBox v={l[1]} on={x => set(1, x)} min={0.01} max={9.99} step={0.01} label="Midtones" />
        <NumBox v={l[2]} on={x => set(2, x)} min={2} max={255} label="White input" />
      </div>
      <Row name="Output black" v={l[3]} on={x => set(3, x)} min={0} max={255} />
      <Row name="Output white" v={l[4]} on={x => set(4, x)} min={0} max={255} />
    </>
  )
}
interface P {
  v: Record<string, any>
  on: (v: Record<string, any>) => void
  own?: boolean
}
function Curves({ v, on, own }: P) {
  const [c, setC] = useState('rgb'),
    h = useHist(c, own)
  return (
    <>
      <div className="prow">
        <Seg v={c} on={setC} opts={CH} title="Channel" />
        <span className="sp" />
        <button
          className="b2 lite"
          onClick={() =>
            on({
              [c]: [
                [0, 0],
                [255, 255],
              ],
            })
          }
        >
          Reset
        </button>
      </div>
      <CurveBox key={c} v={v[c] as Curve} on={x => on({ [c]: x })} c={CC[c]} hist={h} />
    </>
  )
}
const HUES: Record<string, string> = { master: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' },
  NAMES: [string, string][] = [
    ['master', 'Master'],
    ['reds', 'Reds'],
    ['yellows', 'Yellows'],
    ['greens', 'Greens'],
    ['cyans', 'Cyans'],
    ['blues', 'Blues'],
    ['magentas', 'Magentas'],
  ]
function HueSat({ v, on }: P) {
  const [r, setR] = useState('master'),
    a = (v.colorize ? v.col : v[r]) as number[],
    k = v.colorize ? 'col' : r,
    set = (i: number, x: number) => on({ [k]: a.map((q, n) => (n === i ? x : q)) })
  return (
    <>
      {!v.colorize && <Sel name="Range" v={r} on={setR} opts={NAMES} />}
      <Row name="Hue" v={a[0]} on={x => set(0, x)} min={v.colorize ? 0 : -180} max={v.colorize ? 360 : 180} unit="°" paint={HUES.master} />
      <Row
        name="Saturation"
        v={a[1]}
        on={x => set(1, x)}
        min={v.colorize ? 0 : -100}
        max={100}
        paint="linear-gradient(90deg,#808080,#ff3b30)"
      />
      <Row name="Lightness" v={a[2]} on={x => set(2, x)} min={-100} max={100} paint="linear-gradient(90deg,#000,#888,#fff)" />
      <Check name="Colorize" v={v.colorize} on={x => on({ colorize: x })} />
      {!v.colorize && r !== 'master' && <i className="phbar" style={{ background: HUES.master }} />}
      {void RANGES}
    </>
  )
}
function Balance({ v, on }: P) {
  const [t, setT] = useState('mid'),
    a = v[t] as number[],
    set = (i: number, x: number) => on({ [t]: a.map((q, n) => (n === i ? x : q)) })
  return (
    <>
      <Seg
        v={t}
        on={setT}
        opts={[
          ['sh', 'Shadows'],
          ['mid', 'Midtones'],
          ['hi', 'Highlights'],
        ]}
        title="Tone"
      />
      <Row name="Cyan – Red" v={a[0]} on={x => set(0, x)} min={-100} max={100} paint="linear-gradient(90deg,#1fc8d2,#888,#f0443c)" />
      <Row name="Magenta – Green" v={a[1]} on={x => set(1, x)} min={-100} max={100} paint="linear-gradient(90deg,#d53cc8,#888,#3cc45a)" />
      <Row name="Yellow – Blue" v={a[2]} on={x => set(2, x)} min={-100} max={100} paint="linear-gradient(90deg,#e8d43c,#888,#3c6cf0)" />
      <Check name="Preserve Luminosity" v={v.keep} on={x => on({ keep: x })} />
    </>
  )
}
function Mixer({ v, on }: P) {
  const [c, setC] = useState('r'),
    k = v.mono ? 'gray' : c,
    a = v[k] as number[],
    set = (i: number, x: number) => on({ [k]: a.map((q, n) => (n === i ? x : q)) }),
    t = a[0] + a[1] + a[2]
  return (
    <>
      {!v.mono && (
        <Seg
          v={c}
          on={setC}
          opts={[
            ['r', 'Red'],
            ['g', 'Green'],
            ['b', 'Blue'],
          ]}
          title="Output channel"
        />
      )}
      {['Red', 'Green', 'Blue', 'Constant'].map((n, i) => (
        <Row key={n} name={n} v={a[i]} on={x => set(i, x)} min={-200} max={200} unit="%" />
      ))}
      <p className={cx('note', t > 100 && 'warn')}>Total: {t}%</p>
      <Check name="Monochrome" v={v.mono} on={x => on({ mono: x })} />
    </>
  )
}
function Selective({ v, on }: P) {
  const [r, setR] = useState<string>('reds'),
    a = v[r] as number[],
    set = (i: number, x: number) => on({ [r]: a.map((q, n) => (n === i ? x : q)) })
  return (
    <>
      <Sel name="Colors" v={r} on={setR} opts={SELRANGES.map(k => [k, k[0].toUpperCase() + k.slice(1)] as [string, string])} />
      {['Cyan', 'Magenta', 'Yellow', 'Black'].map((n, i) => (
        <Row key={n} name={n} v={a[i]} on={x => set(i, x)} min={-100} max={100} unit="%" />
      ))}
      <Seg
        v={v.abs ? 'a' : 'r'}
        on={x => on({ abs: x === 'a' })}
        opts={[
          ['r', 'Relative'],
          ['a', 'Absolute'],
        ]}
      />
    </>
  )
}
/** The picture as it is under the picked adjustment, very small, to try looks on. */
export function useBase() {
  const d = useSteady(),
    [base, setBase] = useState<ImageData | null>(null)
  useEffect(() => {
    if (!d) return
    const l = act(),
      i = d.layers.findIndex(x => x.id === l?.id),
      px = l?.kind === 'adjust' && i >= 0 ? flat({ ...d, layers: d.layers.slice(i + 1) }) : seen(),
      k = 72 / Math.max(d.w, d.h),
      w = Math.max(1, Math.round(d.w * k)),
      h = Math.max(1, Math.round(d.h * k)),
      im = new ImageData(w, h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const q = (Math.floor((y + 0.5) / k) * d.w + Math.floor((x + 0.5) / k)) * 4
        for (let c = 0; c < 4; c++) im.data[(y * w + x) * 4 + c] = px[q + c]
      }
    setBase(im)
  }, [d?.id, act()?.id])
  return base
}
/** Color looks with a small picture of each. */
function Lookup({ v, on }: P) {
  const gs = [...new Set(LOOKS.map(l => l.group))],
    [g, setG] = useState(LOOKS.find(l => l.id === v.look)?.group ?? gs[0]),
    base = useBase()
  return (
    <>
      <Sel name="Group" v={g} on={setG} opts={gs.map(x => [x, x])} />
      <div className="plooks">
        {LOOKS.filter(l => l.group === g).map(l => (
          <button key={l.id} aria-pressed={!v.cube && v.look === l.id} onClick={() => on({ look: l.id, cube: undefined })}>
            {base && <LookPic im={base} f={l.f} />}
            <span>{l.name}</span>
          </button>
        ))}
      </div>
      <Row name="Strength" v={v.amt ?? 100} on={x => on({ amt: x })} min={0} max={100} unit="%" />
      <button
        className="b2"
        onClick={async () => {
          const [f] = await pickFiles('.cube', false)
          if (!f) return
          const c = readCube(await f.text())
          if (c) on({ cube: c, name: f.name })
          else fail(new Error('That file isn’t a color table EditApp can read. It needs a 3D .cube file.'))
        }}
      >
        {v.cube ? `Using ${v.name ?? 'your file'}` : 'Load a .cube file…'}
      </button>
    </>
  )
}
export const LookPic = ({ im, f }: { im: ImageData; f: (r: number, g: number, b: number) => RGB }) => {
  const el = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = el.current!
    c.width = im.width
    c.height = im.height
    const o = new ImageData(new Uint8ClampedArray(im.data), im.width, im.height)
    for (let i = 0; i < o.data.length; i += 4) {
      const r = f(o.data[i] / 255, o.data[i + 1] / 255, o.data[i + 2] / 255)
      o.data[i] = r[0] * 255
      o.data[i + 1] = r[1] * 255
      o.data[i + 2] = r[2] * 255
    }
    c.getContext('2d')!.putImageData(o, 0, 0)
  }, [im, f])
  return <canvas ref={el} />
}
function Thresh({ v, on, own }: P) {
  const h = useHist('rgb', own)
  return (
    <>
      <HistSvg h={h} />
      <Row name="Threshold Level" v={v.t} on={x => on({ t: x })} min={1} max={255} />
    </>
  )
}
export function AdjustPanel({ k, v, on, own }: { k: AdjustKind } & P) {
  const def = adjDef(k),
    pre = def.presets
  own ??= act()?.kind !== 'adjust'
  return (
    <div className="padj">
      {pre && (
        <Sel
          name="Preset"
          v=""
          on={n => {
            const p = pre.find(p => p[0] === n)
            if (p) on({ ...def.d(), ...p[1] })
          }}
          opts={[['', 'Choose…'], ...pre.map(p => [p[0], p[0]] as [string, string])]}
        />
      )}
      {k === 'levels' ? (
        <Levels v={v} on={on} own={own} />
      ) : k === 'curves' ? (
        <Curves v={v} on={on} own={own} />
      ) : k === 'huesat' ? (
        <HueSat v={v} on={on} />
      ) : k === 'balance' ? (
        <Balance v={v} on={on} />
      ) : k === 'mixer' ? (
        <Mixer v={v} on={on} />
      ) : k === 'selective' ? (
        <Selective v={v} on={on} />
      ) : k === 'lookup' ? (
        <Lookup v={v} on={on} />
      ) : k === 'threshold' ? (
        <Thresh v={v} on={on} own={own} />
      ) : k === 'gradmap' ? (
        <>
          <div className="prow">
            <span className="plb">Gradient</span>
            <GradChip g={v.grad} on={() => askGrad(v.grad, g => on({ grad: g }))} w={150} />
          </div>
          <Check name="Reverse" v={v.rev} on={x => on({ rev: x })} />
        </>
      ) : k === 'invert' ? (
        <p className="note">Every color turns into its opposite. There’s nothing to set.</p>
      ) : (
        <Params ps={def.params!} v={v} on={(q, x) => on({ [q]: x })} />
      )}
    </div>
  )
}
