import { ArrowLeftRight, Expand, MoveUpRight, RotateCcw, RotateCw, Shrink, Snowflake, Sun, Undo2, Waves } from 'lucide-react'
import { opt, setOpt, usePhoto } from '../store'
import { invalidate } from '../engine'
import * as L from '../liquify'
import * as R from '../refine'
import { Check, Row, Seg, Sel, usePhone } from './kit'
import { Win } from './dialogs'
import { useEffect } from 'react'
/** Side windows for the two modes that work on the picture itself. */
const LQ: [L.LqTool, string, any][] = [
  ['push', 'Forward Warp', MoveUpRight],
  ['reconstruct', 'Reconstruct', RotateCcw],
  ['smooth', 'Smooth', Waves],
  ['cw', 'Twirl Clockwise', RotateCw],
  ['ccw', 'Twirl Back', RotateCcw],
  ['pucker', 'Pucker', Shrink],
  ['bloat', 'Bloat', Expand],
  ['left', 'Push Left', ArrowLeftRight],
  ['freeze', 'Freeze Mask', Snowflake],
  ['thaw', 'Thaw Mask', Sun],
]
export function Reshape() {
  usePhoto(s => s.opt)
  const t = opt('liquify', 'tool', 'push'),
    N = (k: string, n: string, d: number, a: number, b: number, u = '') => (
      <Row name={n} v={opt('liquify', k, d)} on={v => setOpt('liquify', k, v)} min={a} max={b} unit={u} curve={b > 500} />
    )
  return (
    <Win
      title="Push & Reshape"
      w={320}
      low
      close={L.cancel}
      ok={L.commit}
      foot={
        <>
          <button className="ib" title="Undo last stroke" aria-label="Undo last stroke" onClick={L.undoLast}>
            <Undo2 size={16} />
          </button>
          <button className="b2 lite" onClick={L.restore}>
            Restore All
          </button>
        </>
      }
    >
      <div className="plq">
        {LQ.map(([k, n, I]) => (
          <button key={k} title={n} aria-label={n} aria-pressed={t === k} onClick={() => setOpt('liquify', 'tool', k)}>
            <I size={17} style={k === 'reconstruct' ? { opacity: 0.7 } : undefined} />
            <span>{n}</span>
          </button>
        ))}
      </div>
      {N('size', 'Size', 120, 2, 3000, 'px')}
      {N('density', 'Density', 50, 0, 100)}
      {N('pressure', 'Pressure', 100, 1, 100)}
      {N('rate', 'Rate', 80, 0, 100)}
    </Win>
  )
}
export function Refine() {
  usePhoto(s => s.opt)
  const phone = usePhone(),
    t = opt('refine', 'tool', 'hair'),
    keys = ['radius', 'smart', 'smooth', 'feather', 'contrast', 'shift'].map(k => opt('refine', k, 0 as any)).join()
  useEffect(() => {
    void R.update()
  }, [keys])
  const look = opt('refine', 'view', 'onion') + opt('refine', 'onion', 50)
  useEffect(() => invalidate(null), [look])
  const N = (k: string, n: string, a: number, b: number, u = '', st = 1) => (
    <Row name={n} v={opt('refine', k, 0)} on={v => setOpt('refine', k, v)} min={a} max={b} unit={u} step={st} curve={b > 200} />
  )
  return (
    <Win title="Select and Mask" w={310} low close={R.cancel} ok={() => void R.commit()}>
      <Seg
        v={t}
        on={v => setOpt('refine', 'tool', v)}
        opts={[
          ['hair', phone ? 'Hair brush' : 'Refine Edge Brush', 'Finds hair and fur along the edge'],
          ['brush', 'Brush', 'Adds to the selection'],
        ]}
        title="Tool"
      />
      <div className="prow">
        <Check name="Take away (Alt)" v={opt('refine', 'minus', false)} on={v => setOpt('refine', 'minus', v)} />
      </div>
      <Row name="Brush size" v={opt('refine', 'size', 40)} on={v => setOpt('refine', 'size', v)} min={1} max={1000} unit="px" curve />
      <Sel
        name="View"
        v={opt('refine', 'view', 'onion')}
        on={v => setOpt('refine', 'view', v)}
        opts={[
          ['onion', 'Onion Skin'],
          ['overlay', 'Overlay'],
          ['black', 'On Black'],
          ['white', 'On White'],
          ['bw', 'Black & White'],
          ['layers', 'On Layers'],
        ]}
      />
      {opt('refine', 'view', 'onion') === 'onion' && (
        <Row name="Transparency" v={opt('refine', 'onion', 50)} on={v => setOpt('refine', 'onion', v)} min={0} max={100} unit="%" />
      )}
      <h4 className="ph4">Edge Detection</h4>
      {N('radius', 'Radius', 0, 250, 'px')}
      <Check name="Smart Radius" v={opt('refine', 'smart', false)} on={v => setOpt('refine', 'smart', v)} />
      <h4 className="ph4">Global Refinements</h4>
      {N('smooth', 'Smooth', 0, 100)}
      {N('feather', 'Feather', 0, 100, 'px', 0.1)}
      {N('contrast', 'Contrast', 0, 100, '%')}
      {N('shift', 'Shift Edge', -100, 100, '%')}
      <h4 className="ph4">Output</h4>
      <Check name="Decontaminate Colors" v={opt('refine', 'clean', false)} on={v => setOpt('refine', 'clean', v)} />
      {opt('refine', 'clean', false) && (
        <Row name="Amount" v={opt('refine', 'cleanAmt', 100)} on={v => setOpt('refine', 'cleanAmt', v)} min={0} max={100} unit="%" />
      )}
      <Sel
        name="Output To"
        v={opt('refine', 'to', 'sel')}
        on={v => setOpt('refine', 'to', v)}
        opts={[
          ['sel', 'Selection'],
          ['mask', 'Layer Mask'],
          ['layer', 'New Layer'],
          ['newmask', 'New Layer with Layer Mask'],
        ]}
      />
    </Win>
  )
}
