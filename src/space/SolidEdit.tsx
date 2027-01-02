import { useEffect, useState } from 'react'
import { Camera, Images, Trash2, Video } from 'lucide-react'
import { SIDES } from '../core/mesh'
import type { Asset, Layer, MeshDoc } from '../core/types'
import { cx, Slider } from '../ui/bits'
import { useS } from '../ui/store'
import { assetUrl } from './pic'
import { pickPics, putPic, setDims, setSpin, spinOf, SPINS } from './solid'
import './space.css'

/** A small picture of a file in the project. */
export function Pic({ a }: { a: Asset }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let on = true
    void assetUrl(a).then(u => on && setSrc(u))
    return () => {
      on = false
    }
  }, [a.id])
  return src ? <img src={src} alt="" draggable={false} /> : a.kind === 'video' ? <Video size={16} /> : <Camera size={16} />
}
/** Pictures on the sides, how big it is and how it spins. The same on a phone and a computer. */
export function SolidEdit({ l }: { l: Layer }) {
  const m = l.mesh!,
    names = SIDES[m.kind],
    [side, setSide] = useState('all'),
    all = useS(s => s.project.assets),
    have = Object.values(all).filter(a => a.kind === 'image' || a.kind === 'video') as Asset[],
    one = names.length < 2,
    cur = m.pics?.[one ? 'all' : side],
    spin = spinOf(l),
    size = (i: number, v: number) => setDims(l.id, m.dims.map((x, k) => (k === i ? Math.max(1, Math.round(v)) : x)) as MeshDoc['dims']),
    key = one ? 'all' : side
  const choose = async () => {
    const ids = await pickPics()
    if (!ids.length) return
    // several pictures at once go on the sides one after another
    if (ids.length > 1 && !one && side === 'all') names.forEach((_, i) => putPic(l.id, String(i), ids[i % ids.length]))
    else putPic(l.id, key, ids[0])
  }
  return (
    <div className="so">
      {!one && (
        <div className="so-sides" role="group" aria-label="Which side">
          {[['all', 'Every side'], ...names.map((n, i) => [String(i), n])].map(([k, n]) => (
            <button key={k} aria-pressed={side === k} onClick={() => setSide(k)}>
              {m.pics?.[k] && all[m.pics[k]] && (
                <i>
                  <Pic a={all[m.pics[k]]} />
                </i>
              )}
              {n}
            </button>
          ))}
        </div>
      )}
      <div className="so-pics" aria-label="Picture on it">
        <button className="so-new" onClick={() => void choose()}>
          <Images size={17} />
          Add picture
        </button>
        {cur && (
          <button className="so-new" onClick={() => putPic(l.id, key)}>
            <Trash2 size={16} />
            Take off
          </button>
        )}
        {have.slice(0, 40).map(a => (
          <button key={a.id} aria-label={a.name} aria-pressed={cur === a.id} onClick={() => putPic(l.id, key, a.id)}>
            <Pic a={a} />
          </button>
        ))}
      </div>
      <div className="so-size">
        {(['Width', 'Height', 'Depth'] as const).map((n, i) => (
          <div className="cap-row" key={n}>
            <label>{n}</label>
            <Slider v={m.dims[i]} min={4} max={2000} step={1} label={n} on={v => size(i, v)} />
            <b>{m.dims[i]}</b>
          </div>
        ))}
      </div>
      <div className="so-spin">
        <label>Spin</label>
        <div className="ai-seg">
          {SPINS.map(([v, n]) => (
            <button
              key={n}
              className={cx(Math.round(Math.abs(spin)) === v && 'on')}
              aria-pressed={Math.round(Math.abs(spin)) === v}
              onClick={() => setSpin(l.id, v)}
            >
              {n}
            </button>
          ))}
          {spin !== 0 && (
            <button onClick={() => setSpin(l.id, -Math.round(spin))} title="Spin the other way">
              Other way
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
