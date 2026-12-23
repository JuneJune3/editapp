import { useState } from 'react'
import { mkEffect } from '../core/factory'
import { previewStyle, TEXT_CATS, TEXT_PRESETS, type TextPreset } from '../core/textPresets'
import { comp, editLayers, get, seek, snapT } from './store'
import { loadFont } from './persist'
import { preview } from './playback'
import { cx } from './bits'
import './textfx.css'

/** Apply a whole look — style and animation — to a text layer in one step. */
export function applyTextPreset(p: TextPreset, id: string) {
  editLayers('Text look', [id], x => {
    if (!x.text) return
    Object.assign(x.text, {
      font: p.font, weight: p.weight, caps: !!p.caps, italic: !!p.italic,
      animIn: p.animIn, animInDur: p.animInDur,
      animOut: p.animOut ?? 'None', animOutDur: p.animOutDur ?? 0.4, animBy: p.animBy,
      fillB: p.fillB ? [...p.fillB] : null, gloss: !!p.gloss,
    })
    x.motionBlur = !!p.motionBlur
    x.p.fill = { v: [...p.fill] }
    x.p.stroke = { v: [...(p.stroke ?? [0, 0, 0])] }
    x.p.strokeW = { v: p.strokeW ?? 0 }
    x.effects = x.effects.filter(e => !['dglow', 'shadow'].includes(e.type))
    if (p.fx === 'dglow') x.effects.push(mkEffect('dglow', { tint: [...(p.glow ?? p.fill)], exp: 0.7, r: 80 }))
    else if (p.fx === 'shadow') x.effects.push(mkEffect('shadow'))
  })
  void loadFont(p.font, p.weight, false)
}

/** Preview a preset by jumping to its in-animation and playing it once. */
function playIn(id: string) {
  const l = comp().layers.find(x => x.id === id); if (!l?.text) return
  seek(snapT(l.in))
  if (!get().playing) preview.toggle()
  setTimeout(() => get().playing && preview.pause(), (l.text.animInDur + 0.4) * 1000)
}

function Tile({ p, active, onPick }: { p: TextPreset; active: boolean; onPick: () => void }) {
  const txt = p.sample ?? 'Aa'
  const animKey = p.animIn.replace(/\s+/g, '.')
  return <button className={cx('tp-tile', active && 'on')} onClick={onPick} title={p.name}>
    <span className="tp-prev"><b className={`a-${animKey}`} style={previewStyle(p)} aria-hidden="true">{[...txt].map((ch, i) => <span key={i} style={{ animationDelay: `${i * 0.12}s` }}>{ch === ' ' ? '\u00a0' : ch}</span>)}</b></span>
    <span className="tp-name">{p.name}</span>
  </button>
}

/** The CapCut-style menu of ready-made text looks. Shared by both layouts. */
export function TextPresetGrid({ layerId, preview: showPreview = true }: { layerId: string; preview?: boolean }) {
  const [cat, setCat] = useState<'All' | typeof TEXT_CATS[number]>('All')
  const [active, setActive] = useState('')
  const list = cat === 'All' ? TEXT_PRESETS : TEXT_PRESETS.filter(p => p.cat === cat)
  const pick = (p: TextPreset) => { applyTextPreset(p, layerId); setActive(p.id); if (showPreview) playIn(layerId) }
  return <div className="tp-wrap">
    <div className="tp-cats" role="tablist">
      {(['All', ...TEXT_CATS] as const).map(c => <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>{c}</button>)}
    </div>
    <div className="tp-grid">{list.map(p => <Tile key={p.id} p={p} active={active === p.id} onPick={() => pick(p)} />)}</div>
  </div>
}
