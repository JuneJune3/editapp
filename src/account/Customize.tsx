import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { ChevronDown, ChevronUp, Eye, EyeOff, Keyboard, Plus, RotateCcw, Search, Trash2 } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { cx } from '../ui/bits'
import { useLooks, dropLook } from '../ui/looks'
import { importPreset, savePresets } from '../ui/persist'
import { isPhone } from '../ui/platform'
import { useS } from '../ui/store'
import { forgetOwn, loadOwn, useOwn } from '../studio/presets'
import { arrange, combo, commands, customize, resetArea, useCustom, type Area } from './custom'
import { BUTTONS } from './buttons'

const ui = create<{ open: boolean; tab: string }>(() => ({ open: false, tab: 'buttons' }))
export const openCustomize = (tab = 'buttons') => ui.setState({ open: true, tab })
const shut = () => ui.setState({ open: false })

/** Change, hide and move buttons. */
function Buttons() {
  const c = useCustom(),
    pro = useS(s => s.mode) === 'pro',
    areas = (pro ? ['home', 'tools'] : ['phone', 'clip', 'quick']) as Area[],
    [a, setA] = useState<Area>(areas[0]),
    l = arrange(a, BUTTONS[a](), x => x.id, c, true),
    hide = c.hide[a] ?? [],
    [add, setAdd] = useState(false),
    [q, setQ] = useState(''),
    changed = !!c.order[a] || hide.length > 0 || (a === 'tools' && c.extra.length > 0)
  const move = (i: number, d: number) => {
      const n = l.map(x => x.id)
      n.splice(i + d, 0, ...n.splice(i, 1))
      customize({ order: { ...c.order, [a]: n } })
    },
    flip = (id: string) => customize({ hide: { ...c.hide, [a]: hide.includes(id) ? hide.filter(x => x !== id) : [...hide, id] } }),
    NAME: Record<Area, string> = {
      home: 'Home screen',
      tools: 'Tool strip',
      phone: 'Bottom tools',
      clip: 'Clip tools',
      quick: 'Home shortcuts',
    }
  return (
    <>
      <div className="cz-seg" role="tablist">
        {areas.map(k => (
          <button key={k} role="tab" aria-selected={a === k} onClick={() => setA(k)}>
            {NAME[k]}
          </button>
        ))}
      </div>
      <ul className="cz-l">
        {l.map((x, i) => {
          const off = hide.includes(x.id),
            I = x.icon
          return (
            <li key={x.id} className={cx(off && 'off')}>
              <i>
                <I size={18} />
              </i>
              <b>{x.id}</b>
              <button aria-label={`Move ${x.id} up`} disabled={!i} onClick={() => move(i, -1)}>
                <ChevronUp size={17} />
              </button>
              <button aria-label={`Move ${x.id} down`} disabled={i === l.length - 1} onClick={() => move(i, 1)}>
                <ChevronDown size={17} />
              </button>
              <button aria-label={off ? `Show ${x.id}` : `Hide ${x.id}`} aria-pressed={off} onClick={() => flip(x.id)}>
                {off ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </li>
          )
        })}
        {a === 'tools' &&
          c.extra.map(id => (
            <li key={id}>
              <i>
                <Plus size={18} />
              </i>
              <b>{id}</b>
              <button aria-label={`Remove ${id}`} onClick={() => customize({ extra: c.extra.filter(x => x !== id) })}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
      </ul>
      {a === 'tools' &&
        (add ? (
          <div className="cz-add">
            <label className="find">
              <Search size={14} />
              <input autoFocus placeholder="Find a command" aria-label="Find a command" value={q} onChange={e => setQ(e.target.value)} />
            </label>
            <div>
              {commands
                .list()
                .filter(x => !c.extra.includes(x.id) && x.id.toLowerCase().includes(q.toLowerCase()))
                .slice(0, 40)
                .map(x => (
                  <button
                    key={x.id}
                    onClick={() => {
                      customize({ extra: [...c.extra, x.id] })
                      setAdd(false)
                      setQ('')
                    }}
                  >
                    <span>{x.id}</span>
                    <em>{x.menu}</em>
                  </button>
                ))}
            </div>
          </div>
        ) : (
          <button className="c-b" onClick={() => setAdd(true)}>
            <Plus size={15} />
            Add a button
          </button>
        ))}
      {!pro && (
        <>
          <h3>Button size</h3>
          <div className="cz-seg">
            {(
              [
                ['s', 'Small'],
                ['m', 'Medium'],
                ['l', 'Large'],
              ] as const
            ).map(([k, n]) => (
              <button key={k} aria-selected={c.size === k} onClick={() => customize({ size: k })}>
                {n}
              </button>
            ))}
          </div>
          <label className="cz-chk">
            <input type="checkbox" checked={c.words} onChange={e => customize({ words: e.target.checked })} />
            Show names under the buttons
          </label>
        </>
      )}
      {changed && (
        <button className="c-link" onClick={() => resetArea(a)}>
          <RotateCcw size={13} /> Put these back
        </button>
      )}
    </>
  )
}
/** Click a shortcut and press the keys you'd rather use. */
function Keys() {
  const keys = useCustom(s => s.keys),
    [q, setQ] = useState(''),
    [on, setOn] = useState(''),
    l = commands.list().filter((x, i, a) => a.findIndex(y => y.id === x.id) === i),
    now = (x: (typeof l)[number]) => (x.id in keys ? keys[x.id] : (x.key ?? ''))
  useEffect(() => {
    if (!on) return
    const f = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setOn('')
      if (e.key === 'Backspace') {
        customize({ keys: { ...keys, [on]: '' } })
        return setOn('')
      }
      const c = combo(e)
      if (!c) return
      const next = { ...keys, [on]: c }
      for (const x of l) if (x.id !== on && now(x) === c) next[x.id] = ''
      const own = l.find(x => x.id === on)
      if (own?.key === c) delete next[on]
      customize({ keys: next })
      setOn('')
    }
    addEventListener('keydown', f, true)
    return () => removeEventListener('keydown', f, true)
  }, [on, keys])
  const show = l.filter(x => (x.id + ' ' + x.menu + ' ' + now(x)).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <p className="c-note">
        Pick a command, then press the keys you want. Backspace takes the keys away, Esc keeps them. Keys that were used by something else
        move over.
      </p>
      <label className="find">
        <Search size={14} />
        <input placeholder="Find a command or keys" aria-label="Find a command or keys" value={q} onChange={e => setQ(e.target.value)} />
      </label>
      <ul className="cz-l cz-k">
        {show.map(x => (
          <li key={x.id}>
            <b>{x.id}</b>
            <em>{x.menu}</em>
            <button
              className={cx('kb', on === x.id && 'on', x.id in keys && 'own')}
              aria-label={`Keys for ${x.id}: ${now(x) || 'none'}`}
              onClick={() => setOn(on === x.id ? '' : x.id)}
            >
              {on === x.id ? 'Press keys…' : now(x) || 'Add'}
            </button>
          </li>
        ))}
      </ul>
      {Object.keys(keys).length > 0 && (
        <button className="c-link" onClick={() => customize({ keys: {} })}>
          <RotateCcw size={13} /> Put every shortcut back
        </button>
      )}
    </>
  )
}
/** Everything someone has saved for themselves, in one place. */
function Presets() {
  const fx = useS(s => s.userPresets),
    looks = useLooks(),
    own = useOwn(),
    none = !fx.length && !looks.length && !own.chains.length && !own.insts.length && !own.remixes.length
  useEffect(() => {
    void loadOwn()
  }, [])
  const Part = ({ name, l }: { name: string; l: { id: string; name: string; drop(): void }[] }) =>
    l.length ? (
      <>
        <h3>{name}</h3>
        <ul className="cz-l">
          {l.map(x => (
            <li key={x.id}>
              <b>{x.name}</b>
              <button aria-label={`Delete ${x.name}`} onClick={x.drop}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </>
    ) : null
  return (
    <>
      {none && (
        <p className="c-note">
          Nothing saved yet. Look for “Save” next to effects on a clip, text looks, and in the audio studio next to effects, instruments and
          remixes. What you save shows up here and in the place it’s used.
        </p>
      )}
      <Part name="Effects" l={fx.map(p => ({ id: p.id, name: p.name, drop: () => void savePresets(fx.filter(x => x.id !== p.id)) }))} />
      <Part name="Text looks" l={looks.map(p => ({ id: p.id, name: p.name, drop: () => dropLook(p.id) }))} />
      <Part name="Remixes" l={own.remixes.map(p => ({ id: p.id, name: p.name, drop: () => forgetOwn(p.id) }))} />
      <Part name="Sound effects chains" l={own.chains.map(p => ({ id: p.id, name: p.name, drop: () => forgetOwn(p.id) }))} />
      <Part name="Instruments" l={own.insts.map(p => ({ id: p.id, name: p.name, drop: () => forgetOwn(p.id) }))} />
      <button className="c-b" onClick={() => void importPreset()}>
        <Plus size={15} />
        Open a preset someone sent you
      </button>
    </>
  )
}
export function Customize() {
  const { open, tab } = ui(),
    pro = useS(s => s.mode) === 'pro'
  if (!open) return null
  const tabs = [['buttons', 'Buttons'], ...(pro && !isPhone ? [['keys', 'Shortcuts']] : []), ['presets', 'My presets']]
  return (
    <Sheet title="Make it yours" onClose={shut}>
      <div className="cz-tabs" role="tablist">
        {tabs.map(([k, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => ui.setState({ tab: k })}>
            {k === 'keys' && <Keyboard size={15} />}
            {n}
          </button>
        ))}
      </div>
      <div className="cz">{tab === 'keys' ? <Keys /> : tab === 'presets' ? <Presets /> : <Buttons />}</div>
    </Sheet>
  )
}
