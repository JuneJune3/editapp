import { useState } from 'react'
import { Link2, Plus, Trash2 } from 'lucide-react'
import { previewStyle, stylize, TEXT_CATS, TEXT_PRESETS, type TextPreset } from '../core/textPresets'
import { comp, editLayers, get, seek, snapT } from './store'
import { loadFont } from './persist'
import { preview } from './playback'
import { cx } from './bits'
import { dropLook, keepLook, sendLook, useLooks } from './looks'
import { season } from '../core/season'
import { locked } from '../plus/gate'
import { PlusTag } from '../plus/PlusSheet'
import './textfx.css'

/** Apply a whole look — style and animation — to a text layer in one step. */
export function applyTextPreset(p: TextPreset, id: string): boolean {
  if (p.plus && locked('text look', p.name, p.cat === 'Plus' ? 'tl-' + p.id : undefined)) return false
  editLayers('Text look', [id], x => stylize(x, p))
  void loadFont(p.font, p.weight, false)
  return true
}

/** Preview a preset by jumping to its in-animation and playing it once. */
function playIn(id: string) {
  const l = comp().layers.find(x => x.id === id)
  if (!l?.text) return
  seek(snapT(l.in))
  if (!get().playing) preview.toggle()
  setTimeout(() => get().playing && preview.pause(), (l.text.animInDur + 0.4) * 1000)
}

/** In season, the looks for it come first. */
const cats = (): (typeof TEXT_CATS)[number][] => (season() ? ['Seasonal', ...TEXT_CATS.filter(c => c !== 'Seasonal')] : [...TEXT_CATS])
export function Tile({ p, active, onPick }: { p: TextPreset; active: boolean; onPick: () => void }) {
  const txt = p.sample ?? 'Aa'
  const animKey = p.animIn.replace(/\s+/g, '.')
  return (
    <button className={cx('tp-tile', active && 'on')} onClick={onPick} title={p.name} aria-pressed={active}>
      {p.plus && <PlusTag />}
      {p.plus && p.cat === 'Plus' ? (
        <span className="tp-prev">
          <img src={`./fx/tl-${p.id}.jpg`} alt="" loading="lazy" draggable={false} />
        </span>
      ) : (
        <span className="tp-prev" style={p.bg ? { background: p.bg } : undefined}>
          <b className={`a-${animKey}`} style={previewStyle(p)} aria-hidden="true">
            {[...txt].map((ch, i) => (
              <span key={i} style={{ animationDelay: `${i * 0.12}s` }}>
                {ch === ' ' ? '\u00a0' : ch}
              </span>
            ))}
          </b>
        </span>
      )}
      <span className="tp-name">{p.name}</span>
    </button>
  )
}

/** The menu of ready-made text looks. Shared by both layouts. */
export function TextPresetGrid({ layerId, preview: showPreview = true }: { layerId: string; preview?: boolean }) {
  const [cat, setCat] = useState<'All' | 'Yours' | (typeof TEXT_CATS)[number]>('Trending'),
    mine = useLooks()
  const [active, setActive] = useState('')
  const [q, setQ] = useState('')
  const term = q.trim().toLowerCase()
  // searching looks across every category, by name, category, animation or font
  const list = term
    ? [...mine, ...TEXT_PRESETS].filter(p => `${p.name} ${p.cat} ${p.animIn} ${p.font}`.toLowerCase().includes(term))
    : cat === 'Yours'
      ? mine
      : cat === 'All'
        ? TEXT_PRESETS
        : TEXT_PRESETS.filter(p => p.cat === cat)
  const pick = (p: TextPreset) => {
    if (!applyTextPreset(p, layerId)) return
    setActive(p.id)
    if (showPreview) playIn(layerId)
  }
  return (
    <div className="tp-wrap">
      <input
        className="tp-search"
        type="search"
        placeholder="Search looks"
        aria-label="Search text looks"
        value={q}
        onChange={e => setQ(e.target.value)}
        onKeyDown={e => e.stopPropagation()}
      />
      {!term && (
        <div className="tp-cats" role="tablist">
          {(['All', 'Yours', ...cats()] as const).map(c => (
            <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {!term && cat === 'Yours' && <Mine layerId={layerId} />}
      {cat === 'Yours' && !term && !list.length ? (
        <p className="tp-none">Style some words how you like, then keep the look here to use it again or send it to a friend.</p>
      ) : list.length ? (
        <div className="tp-grid">
          {list.map(p => (
            <Tile key={p.id} p={p} active={active === p.id} onPick={() => pick(p)} />
          ))}
        </div>
      ) : (
        <p className="tp-none">No looks match “{q}”.</p>
      )}
    </div>
  )
}
/** Keep the look of these words, and manage the ones you've kept. */
function Mine({ layerId }: { layerId: string }) {
  const [name, setName] = useState(''),
    mine = useLooks(),
    [edit, setEdit] = useState(false)
  return (
    <>
      <form
        className="tp-keep"
        onSubmit={e => {
          e.preventDefault()
          if (keepLook(layerId, name)) setName('')
        }}
      >
        <input
          className="tp-search"
          value={name}
          maxLength={30}
          placeholder="Name this look"
          aria-label="Name this look"
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
        />
        <button className="tp-b pri">
          <Plus size={14} />
          Keep it
        </button>
      </form>
      {mine.length > 0 && (
        <button className="tp-b" style={{ justifySelf: 'start' }} aria-expanded={edit} onClick={() => setEdit(!edit)}>
          {edit ? 'Done' : 'Send or delete'}
        </button>
      )}
      {edit && (
        <ul className="tp-mine">
          {mine.map(p => (
            <li key={p.id}>
              <b style={previewStyle(p)}>Aa</b>
              <span>{p.name}</span>
              <button className="tp-b" onClick={() => sendLook(p)}>
                <Link2 size={14} />
                Send
              </button>
              <button className="tp-b" aria-label={`Delete ${p.name}`} onClick={() => dropLook(p.id)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
