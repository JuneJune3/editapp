import { Check as CheckI, X } from 'lucide-react'
import { act, brushOf, opt, ps, pset, setOpt, usePhoto, open } from '../store'
import { fields, type Field } from './defs'
import * as B from '../bend'
import * as O from '../ops'
import { seal } from '../store'
import { BlendSel, Check, cx, drag, GradChip, LazyPic, NumBox, Seg, Sel, Sli, Sw, usePhone, useSteady } from './kit'
import { askGrad } from './adjusts'
import { liveGrad } from '../tools'
import { Brushes, fontList, PaintRow, setStyle, ShapePanel, WEIGHTS } from './panels'
import { typing } from '../typing'
import { patPic, tipPic } from './pics'
import { PATTERNS } from '../presets/patterns'
import { own } from '../patterns'
import { WARPS, WARP_NAMES } from '../transform'
import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A button in the bar with a small window under it. */
function Pop({
  label,
  title,
  children,
  w = 300,
}: {
  label: ReactNode
  title: string
  children: (close: () => void) => ReactNode
  w?: number
}) {
  const [o, setO] = useState(false),
    el = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!o) return
    const f = (e: PointerEvent) => {
      const t = e.target as Element
      if (!el.current?.contains(t) && !t.closest('.menu,.pd')) setO(false)
    }
    addEventListener('pointerdown', f, true)
    return () => removeEventListener('pointerdown', f, true)
  }, [o])
  return (
    <span className="ppop" ref={el}>
      <button type="button" className="pdrop" title={title} aria-label={title} aria-expanded={o} onClick={() => setO(!o)}>
        {label}
        <i>▾</i>
      </button>
      {o && (
        <div className="pdd" style={{ width: w }}>
          {children(() => setO(false))}
        </div>
      )}
    </span>
  )
}
const NumF = ({ f }: { f: Extract<Field, { t: 'num' }> }) => (
  <span className="pof">
    <label
      onPointerDown={e => {
        const s = f.v,
          k = f.curve ? Math.max(0.5, s / 80) : (f.max - f.min) / 200
        drag(
          e,
          dx => {
            const st = f.step ?? 1
            f.set(+(Math.round(Math.max(f.min, Math.min(f.max, s + dx * k)) / st) * st).toFixed(4))
          },
          seal,
          'ew-resize',
        )
      }}
    >
      {f.name}:
    </label>
    <NumBox v={f.v} on={f.set} min={f.min} max={f.max} step={f.step} unit={f.unit} label={f.name} w={f.max > 999 ? 66 : 54} />
    <Pop label="" title={f.name + ' slider'} w={190}>
      {() => <Sli v={f.v} on={f.set} min={f.min} max={f.max} step={f.step} curve={f.curve} label={f.name} />}
    </Pop>
  </span>
)
export function OneField({ f }: { f: Field }) {
  const phone = usePhone()
  switch (f.t) {
    case 'num':
      return <NumF f={f} />
    case 'pick':
      return f.opts === ('blend' as any) ? (
        <span className="pof">
          <label>{f.name}:</label>
          <BlendSel v={f.v} on={f.set} w={112} />
        </span>
      ) : (
        <span className="pof">
          {f.name !== 'Symmetry' && <label>{f.name}:</label>}
          <Sel v={f.v} on={f.set} opts={f.opts} title={f.name} />
        </span>
      )
    case 'bool':
      return <Check name={f.name} v={f.v} on={f.set} />
    case 'seg':
      return <Seg v={f.v} on={f.set} opts={f.opts} title={f.name} />
    case 'btn':
      return (
        <button
          type="button"
          className={cx(
            f.I && !f.name.endsWith('…') && f.name !== 'Set source' && f.name !== 'Select Subject' ? 'ib' : 'b2',
            f.pri && 'pri',
            f.on && 'on',
          )}
          title={f.name}
          aria-label={f.name}
          aria-pressed={f.on}
          disabled={f.off}
          onClick={f.run}
        >
          {f.I && <f.I size={15} />}
          {f.I && !f.name.endsWith('…') && f.name !== 'Set source' && f.name !== 'Select Subject' ? null : f.name}
        </button>
      )
    case 'sep':
      return <i className="psep" />
    case 'brush': {
      const b = brushOf()
      return b ? (
        <Pop
          title="Brush presets"
          w={phone ? 320 : 330}
          label={
            <span className="pbtip">
              <LazyPic k={'btn-' + b.id + (b.tip ?? '') + Math.round(b.hard / 10)} make={() => tipPic(b, 26)} />
              <small>{Math.round(b.size)}</small>
            </span>
          }
        >
          {() => (
            <div className="pbrh">
              <Brushes />
            </div>
          )}
        </Pop>
      ) : null
    }
    case 'grad':
      return <GradButton />
    case 'pattern':
      return <PatButton />
    case 'shape':
      return (
        <Pop title="Custom shapes" label="Shape" w={330}>
          {c => (
            <div className="pbrh">
              <ShapePanel on={c} />
            </div>
          )}
        </Pop>
      )
    case 'fill':
      return (
        <PaintRow
          name="Fill"
          p={opt('shape', 'fill', null as any) ?? { k: 'color', c: ps().fg }}
          on={p => {
            setOpt('shape', 'fill', p)
            const l = act()
            if (l?.kind === 'shape') O.setShape(l.id, s => ({ ...s, fill: p }), 'Edit Shape', 'obf')
          }}
        />
      )
    case 'stroke':
      return (
        <PaintRow
          name="Stroke"
          p={opt('shape', 'stroke', null as any) ?? { k: 'none' }}
          on={p => {
            setOpt('shape', 'stroke', p)
            const l = act()
            if (l?.kind === 'shape') O.setShape(l.id, s => ({ ...s, stroke: p }), 'Edit Shape', 'obs')
          }}
        />
      )
    case 'fg':
      return (
        <Sw
          c={typing.now()?.c ?? ps().fg}
          title="Text color"
          on={c => {
            pset({ fg: c })
            if (act()?.kind === 'text') setStyle({ c }, 'Set Text Color', 'obc')
          }}
        />
      )
    case 'font': {
      const s = { font: 'Montserrat', weight: 600, size: 48, ...opt('type', 'style', {} as object), ...typing.now() } as any
      return (
        <>
          <Sel
            v={s.font}
            title="Font"
            w={150}
            on={font => setStyle({ font })}
            opts={fontList().map(x => [x, x.replace(' Variable', '')] as [string, string])}
          />
          <Sel v={s.weight} title="Font style" w={92} on={weight => setStyle({ weight })} opts={WEIGHTS} />
          <NumBox v={s.size} label="Font size" unit="px" min={1} max={2000} w={62} on={size => setStyle({ size }, 'Font Size', 'obz')} />
        </>
      )
    }
  }
}
const GradButton = () => {
  const g = usePhoto(s => s.grad)
  usePhoto(s => s.fg)
  usePhoto(s => s.bg)
  return <GradChip g={liveGrad(g)} w={110} title="Edit the gradient" on={() => askGrad(g, x => pset({ grad: x }))} />
}
const PatButton = () => {
  const p = usePhoto(s => s.pattern) || PATTERNS[0].id
  return (
    <Pop
      title="Pattern"
      w={300}
      label={
        <span className="pbtip sq">
          <LazyPic k={'pat-' + p} make={() => patPic(p)} />
        </span>
      }
    >
      {c => (
        <div className="pbrh pad2">
          <div className="ppats">
            {[...own.list, ...PATTERNS].map(q => (
              <button
                key={q.id}
                title={q.name}
                aria-label={q.name}
                aria-pressed={q.id === p}
                onClick={() => {
                  pset({ pattern: q.id })
                  c()
                }}
              >
                <LazyPic k={'pat-' + q.id} make={() => patPic(q.id)} />
              </button>
            ))}
          </div>
        </div>
      )}
    </Pop>
  )
}
/** Numbers for Free Transform. */
function XfBar() {
  usePhoto(s => s.tick)
  const v = B.xf.v
  if (!v) return null
  const n = B.numbers(v),
    w = !!v.net,
    N = (k: 'x' | 'y' | 'w' | 'h' | 'a' | 'sk', name: string, u: string, st = 0.1) => (
      <span className="pof">
        <label>{name}:</label>
        <NumBox
          v={Math.round(n[k] * 100) / 100}
          on={x =>
            B.setNumbers(
              k === 'w' && v.aspect ? { w: x, h: (x * n.h) / n.w } : k === 'h' && v.aspect ? { h: x, w: (x * n.w) / n.h } : { [k]: x },
            )
          }
          step={st}
          unit={u}
          label={name}
          w={68}
        />
      </span>
    )
  return (
    <>
      {w ? (
        <>
          <Sel
            v={v.style}
            title="Warp"
            on={s => (s === 'custom' ? B.change({ style: s }) : B.warpStyle(s, v.bend || 50, v.hd, v.vd))}
            opts={[['custom', 'Custom'], ...WARPS.filter(x => x !== 'none').map(k => [k, WARP_NAMES[k]] as [string, string])]}
          />
          {v.style !== 'custom' &&
            (['bend', 'hd', 'vd'] as const).map((k, i) => (
              <span key={k} className="pof">
                <label>{['Bend', 'H', 'V'][i]}:</label>
                <NumBox
                  v={v[k]}
                  on={x => {
                    const q = { ...v, [k]: x }
                    B.warpStyle(v.style, q.bend, q.hd, q.vd)
                  }}
                  min={-100}
                  max={100}
                  unit="%"
                  label={['Bend', 'Horizontal', 'Vertical'][i]}
                  w={56}
                />
              </span>
            ))}
        </>
      ) : (
        <>
          {N('x', 'X', 'px')}
          {N('y', 'Y', 'px')}
          {N('w', 'W', '%')}
          <button
            className={cx('ib', v.aspect && 'on')}
            title="Keep the shape"
            aria-label="Keep the shape"
            aria-pressed={v.aspect}
            onClick={() => B.change({ aspect: !v.aspect })}
          >
            ⛓
          </button>
          {N('h', 'H', '%')}
          {N('a', 'Angle', '°')}
          {N('sk', 'Skew', '°')}
        </>
      )}
      <Sel
        v={v.how}
        title="Interpolation"
        on={how => B.change({ how })}
        opts={[
          ['bicubic', 'Smooth'],
          ['bilinear', 'Simple'],
          ['nearest', 'Hard edges'],
        ]}
      />
      <button className={cx('b2', w && 'on')} onClick={() => B.toWarp(!w)}>
        Warp
      </button>
      <i className="psep" />
      <button className="ib" title="Cancel (Esc)" aria-label="Cancel" onClick={B.cancel}>
        <X size={17} />
      </button>
      <button className="ib ok" title="Done (Enter)" aria-label="Done" onClick={B.commit}>
        <CheckI size={18} />
      </button>
    </>
  )
}
export function OptBar() {
  const t = usePhoto(s => s.tool),
    mode = usePhoto(s => s.mode)
  usePhoto(s => s.opt)
  usePhoto(s => s.brush)
  usePhoto(s => s.samples)
  usePhoto(s => s.ruler)
  usePhoto(s => (mode === 'type' || mode === 'crop' ? s.tick : 0))
  useSteady()
  if (!open()) return null
  if (mode === 'transform') return <XfBar />
  if (mode === 'liquify' || mode === 'refine')
    return (
      <span className="note">
        {mode === 'refine' ? 'Select and Mask: brush over the edge of hair or fur.' : 'Push & Reshape: drag on the picture.'} Hold Alt to do
        the opposite.
      </span>
    )
  return (
    <>
      {fields(t).map((f, i) => (
        <OneField key={t + i} f={f} />
      ))}
      {mode === 'type' && (
        <>
          <i className="psep" />
          <button className="ib ok" title="Done (Ctrl+Enter)" aria-label="Done" onClick={() => typing.done()}>
            <CheckI size={18} />
          </button>
        </>
      )}
    </>
  )
}
