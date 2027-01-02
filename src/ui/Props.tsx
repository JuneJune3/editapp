import { SolidEdit } from '../space/SolidEdit'
import { makeSolid } from '../space/solid'
import { NotShown } from '../plus/PlusSheet'
import { PLUS_ANIMS } from '../plus/list'
import { useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Link2,
  Link2Off,
  Plus,
  Snowflake,
  Spline,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react'
import { FX, type Param } from '../core/effects'
import { animated, evalProp, num } from '../core/anim'
import { meta, PROP_NAMES, shownProps, type PropMeta } from '../core/factory'
import type { Layer, Mask, MaskPoint, Prop, PropRef, TextDoc, Val } from '../core/types'
import { SHAPES, TEXT_ANIMS } from '../engine/raster'
import { layerSize } from '../engine/renderer'
import { Btn, Color, cx, Dial, Num, Pick, popup, Slider } from './bits'
import { addFontFile, FONTS, loadFont } from './persist'
import { TextPresetGrid } from './textfx'
import { AllCaptions, WordColors } from './wordcolor'
import { moveMarks } from '../core/textmarks'
import { ColorSection, ColorTool, fxOf, oneOn, type ColorKind } from './color'
import { useTime } from './playback'
import {
  comp,
  copyEffects,
  editFx,
  editLayers,
  editMask,
  fit,
  freeze,
  get,
  jumpKey,
  moveFx,
  set,
  setProp,
  setSpeed,
  toggleAnim,
  toggleKey,
  toggleRemap,
  useS,
} from './store'
import { mkMask } from '../core/factory'
const ANIMS = TEXT_ANIMS.map(a => [a, PLUS_ANIMS.includes(a) ? `${a} (Plus)` : a] as [string, string])

/** Stopwatch, value controls and keyframe buttons for one property. */
export function PropRow({
  l,
  r,
  p,
  name,
  m,
  param,
  t,
  compact,
}: {
  l: Layer
  r: PropRef
  p: Prop
  name: string
  m?: PropMeta
  param?: Param
  t: number
  compact?: boolean
}) {
  const [link, setLink] = useState(true),
    act = useS(s => s.active)
  const lt = t - l.start,
    v = evalProp(p, lt),
    an = animated(p),
    on = an && p.k.some(k => Math.abs(k.t - lt) < 1e-3)
  const put = (x: Val) => setProp(r, x, name),
    arr = v as number[],
    q = param
  const isAct = act && act.layer === r.layer && act.group === r.group && act.item === r.item && act.name === r.name
  const vecN = (i: number, x: number) => {
    const n = [...arr]
    if (m?.link && link && i < 2) {
      const k = n[i] ? x / n[i] : 1
      const o = 1 - i
      n[o] = n[i] ? Math.round(n[o] * k * 1000) / 1000 : x
    }
    n[i] = x
    put(n)
  }
  const dims = m?.dims ?? ((l.threeD || l.type === 'camera') && r.group === 'p' ? (m?.link ? 2 : 3) : 2)
  let ctl
  if (q ? q.kind === 'color' : m?.kind === 'color') ctl = <Color v={arr} on={put} label={name} />
  else if (q?.kind === 'bool') ctl = <input type="checkbox" checked={!!v} aria-label={name} onChange={e => put(e.target.checked)} />
  else if (q?.kind === 'select') ctl = <Pick v={v as number} on={put} label={name} opts={q.options!.map((o, i) => [i, o])} />
  else if (q?.kind === 'point')
    ctl = (
      <>
        {[0, 1].map(i => (
          <Num
            key={i}
            v={arr[i]}
            step={0.5}
            unit="%"
            label={`${name} ${'XY'[i]}`}
            on={x => {
              const n = [...arr]
              n[i] = x
              put(n)
            }}
          />
        ))}
      </>
    )
  else if (q ? q.kind === 'angle' : m?.kind === 'angle')
    ctl = (
      <>
        <Num v={v as number} unit="°" label={name} on={put} />
        {!compact && <Dial v={v as number} on={put} />}
      </>
    )
  else if (m?.kind === 'vec')
    ctl = (
      <>
        {arr.slice(0, dims).map((x, i) => (
          <Num key={i} v={x} step={m.step} unit={m.unit} label={`${name} ${'XYZ'[i]}`} on={y => vecN(i, y)} />
        ))}
        {m.link && !compact && (
          <Btn title={link ? 'Width and height move together' : 'Width and height are separate'} on={link} onClick={() => setLink(!link)}>
            {link ? <Link2 size={12} /> : <Link2Off size={12} />}
          </Btn>
        )}
      </>
    )
  else {
    const st = q?.step ?? m?.step ?? 1,
      lo = q?.min ?? m?.min,
      hi = q?.max ?? m?.max
    ctl = (
      <>
        <Num v={v as number} step={st} min={lo} max={hi} unit={q?.unit ?? m?.unit} label={name} on={put} />
        {!compact && q && lo !== undefined && hi !== undefined && (
          <Slider v={v as number} min={lo} max={hi > 400 ? hi / 2 : hi} step={st} on={put} label={name} />
        )}
      </>
    )
  }
  return (
    <div
      className={cx('prop', isAct && 'act', compact && 'cp')}
      onPointerDown={() => set({ active: r })}
      onContextMenu={e => {
        e.preventDefault()
        popup(
          [
            { label: an ? 'Remove animation' : 'Animate', run: () => toggleAnim(r) },
            { label: 'Show in graph editor', off: !an, run: () => set({ active: r, graph: true }) },
            '-',
            {
              label: 'Reset',
              run: () => {
                const d = q?.def ?? defaults(l, r.name)
                if (d !== undefined) put(structuredClone(d) as Val)
              },
            },
          ],
          e.clientX,
          e.clientY,
        )
      }}
    >
      <Btn className="sww" title={an ? 'Remove animation' : 'Animate this'} on={an} onClick={() => toggleAnim(r)}>
        <Timer size={12} />
      </Btn>
      <span className="pn">{name}</span>
      <span className="pv">{ctl}</span>
      <span className="kn">
        {an && (
          <>
            <Btn title="Previous keyframe" onClick={() => jumpKey(r, -1)}>
              <ChevronLeft size={11} />
            </Btn>
            <Btn title={on ? 'Remove keyframe' : 'Add keyframe'} className={cx('dia', on && 'on')} onClick={() => toggleKey(r)}>
              <b />
            </Btn>
            <Btn title="Next keyframe" onClick={() => jumpKey(r, 1)}>
              <ChevronRight size={11} />
            </Btn>
          </>
        )}
      </span>
    </div>
  )
}
function defaults(l: Layer, n: string): Val | undefined {
  const c = comp(),
    [w, h] = layerSize(get().project, c, l)
  return (
    {
      anchor: [w / 2, h / 2, 0],
      pos: [c.w / 2, c.h / 2, 0],
      scale: [100, 100, 100],
      rot: 0,
      rotX: 0,
      rotY: 0,
      opacity: 100,
      volume: 100,
      speed: 100,
      track: 0,
      lead: 110,
      strokeW: 0,
      trimA: 0,
      trimB: 100,
      trimO: 0,
      feather: 0,
      expand: 0,
      offset: [0, 0],
    } as Record<string, Val>
  )[n]
}
function Section({
  id,
  title,
  children,
  right,
  on = true,
}: {
  id: string
  title: React.ReactNode
  children: React.ReactNode
  right?: React.ReactNode
  on?: boolean
}) {
  const closed = useS(s => s.twirl['sec:' + id])
  return (
    <section className={cx('sec', !on && 'dim')}>
      <header onClick={() => set(s => ({ twirl: { ...s.twirl, ['sec:' + id]: !closed } }))}>
        {closed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        <span>{title}</span>
        <span className="sp" />
        <span onClick={e => e.stopPropagation()} className="sr">
          {right}
        </span>
      </header>
      {!closed && children}
    </section>
  )
}

function TextBox({ l }: { l: Layer }) {
  const box = useRef<HTMLTextAreaElement>(null),
    d = l.text!,
    extra = useS(s => s.fonts),
    put = (o: Partial<TextDoc>, k = '') => {
      editLayers(
        'Text',
        [l.id],
        x => {
          if (o.text !== undefined && x.text!.marks) x.text!.marks = moveMarks(x.text!.marks, x.text!.text, o.text)
          Object.assign(x.text!, o)
          if (o.text !== undefined && /^(Text \d+|.{0,40})$/s.test(x.name)) x.name = o.text.split('\n')[0].slice(0, 40) || 'Text'
        },
        k,
      )
      if (o.font || o.weight || o.italic !== undefined) void loadFont(o.font ?? d.font, o.weight ?? d.weight, o.italic ?? d.italic)
    }
  return (
    <div className="tb">
      <textarea
        ref={box}
        id="textbox"
        value={d.text}
        rows={3}
        aria-label="Text"
        spellCheck={false}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
        onChange={e => put({ text: e.target.value }, 'text' + l.id)}
      />
      <WordColors l={l} box={box} />
      <AllCaptions l={l} />
      <details className="looks">
        <summary>Ready-made looks</summary>
        <TextPresetGrid layerId={l.id} />
      </details>
      <div className="row">
        <Pick v={d.font} label="Font" on={font => put({ font })} opts={[...new Set([...extra, ...FONTS, d.font])].map(f => [f, f])} />
        <Btn title="Add a font file" onClick={addFontFile}>
          <Upload size={13} />
        </Btn>
      </div>
      <div className="row">
        <Pick
          v={d.weight}
          label="Weight"
          on={weight => put({ weight })}
          opts={[
            [300, 'Light'],
            [400, 'Regular'],
            [600, 'Semibold'],
            [700, 'Bold'],
            [800, 'Extra bold'],
            [900, 'Black'],
          ]}
        />
        <Btn title="Italic" on={d.italic} onClick={() => put({ italic: !d.italic })}>
          <i>I</i>
        </Btn>
        <Btn title="All caps" on={d.caps} onClick={() => put({ caps: !d.caps })}>
          AA
        </Btn>
        <Pick
          v={d.align}
          label="Align"
          on={align => put({ align })}
          opts={[
            ['left', 'Left'],
            ['center', 'Center'],
            ['right', 'Right'],
          ]}
        />
      </div>
      <div className="row lab">
        <span>Box</span>
        <input
          type="checkbox"
          aria-label="Box behind the text"
          checked={!!d.plate}
          onChange={e => put({ plate: e.target.checked ? { c: [0, 0, 0], o: 65 } : null })}
        />
        {d.plate && (
          <>
            <Color v={d.plate.c} label="Box color" on={c => put({ plate: { ...d.plate!, c } }, 'plate')} />
            <Num
              v={d.plate.o}
              step={1}
              min={0}
              max={100}
              unit="%"
              label="How solid the box is"
              on={o => put({ plate: { ...d.plate!, o } }, 'plate')}
            />
          </>
        )}
      </div>
      <div className="row lab">
        <span>In</span>
        <Pick v={d.animIn} label="Text animation in" on={animIn => put({ animIn })} opts={ANIMS} />
        <Num v={d.animInDur} step={0.05} min={0.05} max={10} unit="s" label="In duration" on={animInDur => put({ animInDur }, 'ai')} />
      </div>
      <div className="row lab">
        <span>Out</span>
        <Pick v={d.animOut} label="Text animation out" on={animOut => put({ animOut })} opts={ANIMS} />
        <Num v={d.animOutDur} step={0.05} min={0.05} max={10} unit="s" label="Out duration" on={animOutDur => put({ animOutDur }, 'ao')} />
      </div>
      <div className="row lab">
        <span>By</span>
        <Pick
          v={d.animBy}
          label="Animate by"
          on={animBy => put({ animBy })}
          opts={[
            ['char', 'Letter'],
            ['word', 'Word'],
            ['line', 'Line'],
          ]}
        />
      </div>
    </div>
  )
}
export function maskShape(l: Layer, kind: 'rect' | 'ellipse'): MaskPoint[] {
  const [w, h] = layerSize(get().project, comp(), l),
    P = (x: number, y: number, a = 0, b = 0): MaskPoint => ({ x, y, ix: -a, iy: -b, ox: a, oy: b }),
    k = 0.5523
  const x0 = w * 0.2,
    x1 = w * 0.8,
    y0 = h * 0.2,
    y1 = h * 0.8,
    cx = w / 2,
    cy = h / 2,
    rx = w * 0.3,
    ry = h * 0.3
  return kind === 'rect'
    ? [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]
    : [P(cx, cy - ry, rx * k, 0), P(cx + rx, cy, 0, ry * k), P(cx, cy + ry, -rx * k, 0), P(cx - rx, cy, 0, -ry * k)]
}

export function EffectControls() {
  const id = useS(s => s.sel[0]),
    many = useS(s => s.sel.length),
    l = useS(s => s.project.comps[s.comp].layers.find(x => x.id === id)),
    fxSel = useS(s => s.fx),
    maskSel = useS(s => s.mask),
    t = useTime()
  const [over, setOver] = useState(-1)
  if (!l)
    return (
      <div className="empty">
        <b>Nothing selected</b>
        <span>Select a layer to edit its text, speed, transform, masks and effects here.</span>
      </div>
    )
  const names = shownProps(l),
    sp = l.p.speed,
    T = ['pos', 'poi', 'anchor', 'scale', 'rot', 'rotX', 'rotY', 'opacity', 'zoom', 'roll', 'aperture', 'focus'],
    own = names.filter(n => !T.includes(n) && !['speed', 'remap', 'volume', 'fadeIn', 'fadeOut'].includes(n)),
    tr = T.filter(n => names.includes(n)),
    au = ['volume', 'fadeIn', 'fadeOut'].filter(n => names.includes(n))
  const row = (n: string) => (
    <PropRow key={n} l={l} t={t} r={{ layer: l.id, group: 'p', name: n }} p={l.p[n]} name={PROP_NAMES[n] ?? n} m={meta(n)} />
  )
  const noFx = ['audio', 'null', 'camera'].includes(l.type)
  return (
    <div className="ec">
      <div className="ech">
        <b title={l.name}>{l.name}</b>
        {many > 1 && <em>+{many - 1} more</em>}
      </div>
      {l.locked && <p className="note">This layer is locked. Unlock it in the timeline to make changes.</p>}
      {l.type === 'text' && (
        <Section id="text" title="Text">
          <TextBox l={l} />
          {own.map(row)}
        </Section>
      )}
      {l.type === 'shape' && (
        <Section id="shape" title="Shape">
          {l.shape!.kind !== 'Path' && (
            <div className="row lab">
              <span>Kind</span>
              <Pick
                v={l.shape!.kind}
                label="Shape"
                on={k =>
                  editLayers('Shape', [l.id], x => {
                    x.shape!.kind = k
                    if (k === 'Line' && !num(x.p.strokeW, 0)) x.p.strokeW = { v: 10 }
                  })
                }
                opts={SHAPES.filter(s => s !== 'Path').map(s => [s, s])}
              />
            </div>
          )}
          {own.map(row)}
          <button className="chip" onClick={() => makeSolid(l)}>
            Make it solid
          </button>
        </Section>
      )}
      {l.mesh && (
        <Section id="mesh" title="3D shape">
          <SolidEdit l={l} />
          {own.map(row)}
        </Section>
      )}
      {l.type === 'camera' && (
        <button className="chip so-cam" onClick={() => set({ tool: 'camera' })}>
          Move the camera…
        </button>
      )}
      {l.type === 'solid' && (
        <Section id="solid" title="Solid">
          {own.map(row)}
        </Section>
      )}
      {sp && (
        <Section
          id="speed"
          title="Speed"
          right={
            <>
              <Btn title="Freeze on this frame" onClick={freeze}>
                <Snowflake size={12} />
              </Btn>
              <Btn title="Time remap: choose which moment shows when" on={l.remapOn} onClick={() => toggleRemap(l.id)}>
                <Spline size={12} />
              </Btn>
            </>
          }
        >
          {l.remapOn ? (
            row('remap')
          ) : animated(sp) ? (
            row('speed')
          ) : (
            <div className="prop">
              <Btn className="sww" title="Animate this" onClick={() => toggleAnim({ layer: l.id, group: 'p', name: 'speed' })}>
                <Timer size={12} />
              </Btn>
              <span className="pn">Speed</span>
              <span className="pv">
                <Num v={num(sp, 0)} min={-1000} max={2000} unit="%" label="Speed" on={v => Math.abs(v) >= 1 && setSpeed(l.id, v)} />
                {[25, 50, 100, 200].map(v => (
                  <button key={v} className="chip" onClick={() => setSpeed(l.id, v)}>
                    {v / 100}x
                  </button>
                ))}
                <button className="chip" onClick={() => setSpeed(l.id, -num(sp, 0))}>
                  Reverse
                </button>
              </span>
            </div>
          )}
          {l.type === 'video' && (
            <div className="row lab">
              <span>Slow-mo</span>
              <Pick
                v={l.interp}
                label="Slow motion quality"
                on={v =>
                  editLayers('Slow motion quality', [l.id], x => {
                    x.interp = v
                  })
                }
                opts={[
                  ['none', 'Repeat frames (fastest)'],
                  ['blend', 'Blend frames'],
                  ['flow', 'Smooth motion (best)'],
                ]}
              />
            </div>
          )}
        </Section>
      )}
      {tr.length > 0 && (
        <Section
          id="tr"
          title={l.type === 'camera' ? 'Camera' : 'Transform'}
          right={
            !['camera', 'text', 'shape', 'null', 'adjust', 'mesh'].includes(l.type) && (
              <>
                <button className="chip" onClick={() => fit(true)}>
                  Fill
                </button>
                <button className="chip" onClick={() => fit(false)}>
                  Fit
                </button>
              </>
            )
          }
        >
          {tr.map(row)}
        </Section>
      )}
      {au.length > 0 && (
        <Section id="au" title="Audio">
          {au.map(row)}
          {!!l.asset && (
            <button className="chip au-fxb" onClick={() => void import('../studio/start').then(m => m.studioFor(l))}>
              Slowed, reverb, bass boost…
            </button>
          )}
        </Section>
      )}
      {!noFx && !l.mesh && (
        <Section
          id="mask"
          title={`Masks${l.masks.length ? ` (${l.masks.length})` : ''}`}
          right={
            <Btn
              title="Add mask"
              onClick={e =>
                popup(
                  [
                    { label: 'Rectangle', run: () => add(l, maskShape(l, 'rect')) },
                    { label: 'Ellipse', run: () => add(l, maskShape(l, 'ellipse')) },
                    { label: 'Draw with the pen', run: () => set({ tool: 'mask' }) },
                  ],
                  e.clientX,
                  e.clientY,
                )
              }
            >
              <Plus size={13} />
            </Btn>
          }
        >
          {l.masks.map(m => (
            <div key={m.id} className={cx('fx', maskSel === m.id && 'sel')} onPointerDown={() => set({ mask: m.id, fx: null })}>
              <header>
                <span className="fn">{m.name}</span>
                <Pick
                  v={m.mode}
                  label="Mask mode"
                  on={v =>
                    editMask(l.id, m.id, 'Mask mode', x => {
                      x.mode = v
                    })
                  }
                  opts={[
                    ['add', 'Add'],
                    ['subtract', 'Subtract'],
                    ['intersect', 'Intersect'],
                  ]}
                />
                <label className="cb">
                  <input
                    type="checkbox"
                    checked={m.inverted}
                    onChange={e =>
                      editMask(l.id, m.id, 'Invert mask', x => {
                        x.inverted = e.target.checked
                      })
                    }
                  />
                  Invert
                </label>
                <Btn
                  title="Delete mask"
                  onClick={() =>
                    editLayers('Delete mask', [l.id], x => {
                      x.masks = x.masks.filter(k => k.id !== m.id)
                    })
                  }
                >
                  <Trash2 size={12} />
                </Btn>
              </header>
              {(['feather', 'opacity', 'expand', 'scale', 'offset'] as const).map(n => (
                <PropRow
                  key={n}
                  l={l}
                  t={t}
                  r={{ layer: l.id, group: 'mask', item: m.id, name: n }}
                  p={m.p[n]}
                  name={n === 'scale' ? 'Mask scale' : PROP_NAMES[n]}
                  m={n === 'scale' ? { kind: 'num', step: 1, unit: '%', min: 0 } : meta(n)}
                />
              ))}
            </div>
          ))}
        </Section>
      )}
      {!noFx && (
        <Section id="color" title="Filters and color">
          <ColorSection l={l} t={t} />
        </Section>
      )}
      {!noFx && (
        <Section
          id="fx"
          title={`Effects${l.effects.length ? ` (${l.effects.length})` : ''}`}
          right={
            l.effects.length > 0 && (
              <>
                <Btn title="Copy all effects" onClick={copyEffects}>
                  <Copy size={12} />
                </Btn>
                <Btn
                  title={l.fx ? 'Turn effects off' : 'Turn effects on'}
                  on={l.fx}
                  onClick={() =>
                    editLayers('Toggle effects', [l.id], x => {
                      x.fx = !x.fx
                    })
                  }
                >
                  {l.fx ? <Eye size={12} /> : <EyeOff size={12} />}
                </Btn>
              </>
            )
          }
        >
          {!l.effects.length && <p className="note">Double-click an effect in the library on the right, or drag it here.</p>}
          <div
            onDragOver={e => {
              if (e.dataTransfer.types.includes('ea/fx') || e.dataTransfer.types.includes('ea/newfx')) {
                e.preventDefault()
                e.stopPropagation()
                const els = [...e.currentTarget.querySelectorAll('.fx')]
                let i = els.findIndex(x => {
                  const b = x.getBoundingClientRect()
                  return e.clientY < b.top + b.height / 2
                })
                if (i < 0) i = els.length
                setOver(i)
              }
            }}
            onDragLeave={() => setOver(-1)}
            onDrop={e => {
              const x = e.dataTransfer.getData('ea/fx')
              if (x) {
                e.stopPropagation()
                moveFx(l.id, x, over)
              }
              setOver(-1)
            }}
          >
            {l.effects.map((e, i) => {
              const d = FX[e.type]
              if (!d) return null
              return (
                <div
                  key={e.id}
                  className={cx('fx', fxSel === e.id && 'sel', !e.on && 'dim', over === i && 'ins')}
                  onPointerDown={() => set({ fx: e.id, mask: null })}
                >
                  <header
                    draggable
                    onDragStart={x => x.dataTransfer.setData('ea/fx', e.id)}
                    onDoubleClick={() =>
                      editFx(l.id, e.id, 'Fold effect', x => {
                        x.open = !x.open
                      })
                    }
                  >
                    <GripVertical size={12} className="grip" />
                    <Btn
                      title={e.on ? 'Turn off' : 'Turn on'}
                      onClick={() =>
                        editFx(l.id, e.id, 'Toggle effect', x => {
                          x.on = !x.on
                        })
                      }
                    >
                      {e.on ? <b className="fxi">fx</b> : <b className="fxi off">fx</b>}
                    </Btn>
                    <span className="fn">{d.name}</span>
                    <Btn
                      title={e.open ? 'Fold' : 'Unfold'}
                      onClick={() =>
                        editFx(l.id, e.id, 'Fold effect', x => {
                          x.open = !x.open
                        })
                      }
                    >
                      {e.open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    </Btn>
                    <button
                      className="chip"
                      onClick={() =>
                        editFx(l.id, e.id, 'Reset effect', x => {
                          for (const q of d.params) x.p[q.id] = { v: structuredClone(q.def) }
                        })
                      }
                    >
                      Reset
                    </button>
                    <Btn
                      title="Delete effect"
                      onClick={() =>
                        editLayers('Delete effect', [l.id], x => {
                          x.effects = x.effects.filter(k => k.id !== e.id)
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </Btn>
                  </header>
                  {e.open && (
                    <>
                      {d.cat === 'Plus' && <NotShown />}
                      {d.hint && <p className="note">{d.hint}</p>}
                      {['hslx', 'curves', 'wheels'].includes(e.type) && fxOf(l, e.type)?.id === e.id ? (
                        <div className="cl-sec">
                          <ColorTool kind={e.type as ColorKind} l={l} t={t} one={oneOn(l)} />
                        </div>
                      ) : (
                        d.params.map(q => (
                          <PropRow
                            key={q.id}
                            l={l}
                            t={t}
                            r={{ layer: l.id, group: 'fx', item: e.id, name: q.id }}
                            p={e.p[q.id] ?? { v: q.def as Val }}
                            name={q.name}
                            param={q}
                          />
                        ))
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </Section>
      )}
    </div>
  )
}
export function add(l: Layer, pts: MaskPoint[], id?: (m: Mask) => void) {
  const m = mkMask(pts, l.masks.length + 1)
  editLayers('Add mask', [l.id], x => {
    x.masks.push(m)
  })
  set({ mask: m.id, fx: null, tab: 'fx' })
  id?.(m)
}
