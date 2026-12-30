import { useState } from 'react'
import { Check as CheckI, Save, Trash2, X } from 'lucide-react'
import { uid } from '../../core/anim'
import { mkAdjust } from '../adjust'
import { BUILT, runAction, type Action } from '../actions'
import { mapL, mkLayer, patch, put, walk } from '../doc'
import { mine, saveOwn } from '../io/keep'
import { LOOKS } from '../presets/looks'
import { act, doc, edit, open, pset, say, usePhoto } from '../store'
import type { Adjust, Blend, Layer, Styles } from '../types'
import { cmd } from '../actions'
import { LookPic, useBase } from './adjusts'
import { cx, Sli, useSteady } from './kit'

/** One-tap looks. Each one is a layer of its own, so several can be on together and any of them can be changed or taken off later. */
export interface OwnLook {
  id: string
  name: string
  adj: { a: Adjust; op: number; blend: Blend }[]
  fx?: Styles
}
const on = (l: Layer[], id: string) => l.find(x => x.preset === id)
const top = (g: Layer, label: string) => edit(label, d => put(d, [g], d.layers[0]?.id ?? null))
const off = (id: string, label: string) =>
  edit(label, d => ({
    ...d,
    layers: mapL(
      d.layers,
      d.layers.filter(l => l.preset === id).map(l => l.id),
      () => null,
    ),
    act: d.act.filter(a => !d.layers.some(l => l.id === a && l.preset === id)),
  }))
const toggle = (id: string, name: string, make: () => Layer) =>
  on(doc().layers, id) ? off(id, `Take off ${name}`) : top({ ...make(), preset: id }, name)
/** Everything that changes the color or light of this picture, and the style of the picked layer, under one name. */
function keep(name: string) {
  const adj = [...walk(doc().layers)]
      .map(w => w.l)
      .filter(l => l.kind === 'adjust' && l.vis && !l.adj!.v.cube)
      .map(l => ({ a: structuredClone(l.adj!), op: l.op, blend: l.blend })),
    fx = act()?.fx
  if (!adj.length && !fx) return say('Add a look, an adjustment or a layer style first. Then save it here.', true)
  mine.looks = [{ id: uid('l'), name, adj, fx: fx && structuredClone(fx) }, ...mine.looks.filter((x: OwnLook) => x.name !== name)]
  void saveOwn()
  pset(s => ({ tick: s.tick + 1 }))
  say('Saved to My presets.')
}
export function Presets() {
  usePhoto(s => s.tick)
  const d = useSteady(),
    [g, setG] = useState('All'),
    [name, setName] = useState<string | null>(null),
    base = useBase()
  if (!d || !open()) return <p className="pad2 note">Open a picture first.</p>
  const used = d.layers.filter(l => l.preset),
    groups = ['All', ...new Set(LOOKS.map(l => l.group))],
    own = mine.looks as OwnLook[]
  const useOwn = (p: OwnLook) => {
    if (p.adj.length)
      toggle(p.id, p.name, () =>
        mkLayer({
          name: p.name,
          kind: 'group',
          blend: 'pass',
          open: false,
          kids: p.adj.map(x => mkLayer({ name: p.name, kind: 'adjust', adj: structuredClone(x.a), op: x.op, blend: x.blend })),
        }),
      )
    if (p.fx && !(p.adj.length && !on(doc().layers, p.id))) {
      const l = act()
      if (l && l.kind !== 'adjust' && l.kind !== 'group' && !(l.name === 'Background' && l.lock?.pos)) cmd('styles', structuredClone(p.fx))
      else if (!p.adj.length) say('Pick a text, shape or picture layer for this one.', true)
    }
  }
  return (
    <div className="pad2 ppre">
      {used.length > 0 && (
        <div className="pon">
          {used.map(l => (
            <div key={l.id}>
              <span title={l.name}>{l.name}</span>
              <Sli
                v={l.op}
                on={op => edit('Strength', d => patch(d, l.id, q => ({ ...q, op })), { merge: 'pre' + l.id })}
                min={0}
                max={100}
                label={`${l.name} strength`}
              />
              <b>{Math.round(l.op)}%</b>
              <button className="ib" aria-label={`Take off ${l.name}`} onClick={() => off(l.preset!, `Take off ${l.name}`)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <h4 className="ph4">My presets</h4>
      {own.length > 0 && (
        <div className="pmine">
          {own.map(p => (
            <span key={p.id} className={cx(on(d.layers, p.id) && 'on')}>
              <button aria-pressed={!!on(d.layers, p.id)} onClick={() => useOwn(p)}>
                ★ {p.name}
              </button>
              <button
                aria-label={`Forget ${p.name}`}
                onClick={() => {
                  mine.looks = own.filter(x => x !== p)
                  void saveOwn()
                  pset(s => ({ tick: s.tick + 1 }))
                }}
              >
                <Trash2 size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {name === null ? (
        <button className="b2 psv" onClick={() => setName('My look')}>
          <Save size={14} />
          Save this look
        </button>
      ) : (
        <form
          className="prow"
          onSubmit={e => {
            e.preventDefault()
            if (name.trim()) keep(name.trim().slice(0, 30))
            setName(null)
          }}
        >
          <input
            className="ptx"
            autoFocus
            value={name}
            aria-label="Name of the preset"
            onChange={e => setName(e.target.value)}
            onFocus={e => e.target.select()}
            onKeyDown={e => {
              e.stopPropagation()
              if (e.key === 'Escape') setName(null)
            }}
          />
          <button className="b2 pri">Save</button>
        </form>
      )}
      <h4 className="ph4">
        Looks <small>tap as many as you like</small>
      </h4>
      <div className="hsc pgs" role="tablist">
        {groups.map(x => (
          <button key={x} role="tab" aria-selected={x === g} onClick={() => setG(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="plooks tall">
        {LOOKS.filter(l => g === 'All' || l.group === g).map(l => {
          const id = 'look-' + l.id,
            is = !!on(d.layers, id)
          return (
            <button
              key={l.id}
              aria-pressed={is}
              onClick={() => toggle(id, l.name, () => mkLayer({ name: l.name, kind: 'adjust', adj: mkAdjust('lookup', { look: l.id }) }))}
            >
              {base && <LookPic im={base} f={l.f} />}
              {is && <CheckI className="ck" size={13} strokeWidth={3.2} />}
              <span>{l.name}</span>
            </button>
          )
        })}
      </div>
      <h4 className="ph4">Effects</h4>
      <div className="pmine">
        {[...(mine.actions as Action[]), ...BUILT].map(a => (
          <span key={a.id}>
            <button onClick={() => void runAction(a)}>{a.name}</button>
          </span>
        ))}
      </div>
    </div>
  )
}
