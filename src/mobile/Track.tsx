import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Box, Music2, Plus, Shapes, Sparkles, Type, Volume2, VolumeX, Image as ImageIcon } from 'lucide-react'
import { FX } from '../core/effects'
import { LABELS } from '../core/factory'
import { animated } from '../core/anim'
import type { Comp, Layer } from '../core/types'
import { TRANSITIONS } from '../core/presets'
import { cx, drag } from '../ui/bits'
import { preview } from '../ui/playback'
import { clampIn, clampOut, comp, editComp, editLayers, get, set, snapT, useS } from '../ui/store'
import { BarArt } from '../ui/Timeline'
import { MateHeads } from '../cloud/Cloud'
import { TeamMarks } from '../cloud/Team'
import { keyHere, kindOf, label, lanes, mains, open, orderMain, pick, poseKeys, useM, type Kind } from './ops'

const ICON: Record<Kind, any> = { main: ImageIcon, overlay: ImageIcon, text: Type, fx: Sparkles, audio: Music2 }, H = { main: 54, lane: 30 }
const NICE = [1 / 30, .1, .25, .5, 1, 2, 3, 5, 10, 15, 30, 60, 120, 300]
const fmt = (t: number) => t >= 60 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : `${Math.round(t * 100) / 100}s`

function Clip({ l, pps, h, vis, sel, ghost }: { l: Layer; pps: number; h: number; vis: [number, number]; sel: boolean; ghost: boolean }) {
  const a = useS(s => l.asset ? s.project.assets[l.asset] : undefined), t = useS(s => sel ? s.time : 0), k = kindOf(l), I = l.type === 'shape' ? Shapes : l.type === 'camera' ? Box : ICON[k], x = l.in * pps, w = (l.out - l.in) * pps
  if (x > vis[1] || x + w < vis[0]) return null
  const c0 = Math.max(0, vis[0] - x), cw = Math.min(w, vis[1] - x) - c0
  const trim = (side: 'in' | 'out') => (e: React.PointerEvent) => {
    e.stopPropagation(); const base = { start: l.start, in: l.in, out: l.out }, f = 1 / comp().fps, pts = [get().time, ...comp().markers.map(m => m.t), ...comp().layers.filter(o => o.id !== l.id).flatMap(o => [o.in, o.out])], sc = (e.currentTarget as Element).closest('.m-tl')!, s0 = sc.scrollLeft
    if (get().playing) preview.pause()
    drag(e, dx => {
      let v = base[side] + (dx + sc.scrollLeft - s0) / pps; if (get().snap) for (const p of pts) if (Math.abs(p - v) < 8 / pps) { v = p; break } v = snapT(v)
      editLayers('Trim', [l.id], x => { Object.assign(x, base); if (side === 'in') x.in = Math.min(x.out - f, Math.max(l.main ? -1e9 : 0, clampIn(x as Layer, v))); else x.out = Math.max(x.in + f, clampOut(x as Layer, v)) }, 'trim')
    })
  }
  const speed = l.p.speed && (animated(l.p.speed) || l.remapOn ? 'Curve' : l.p.speed.v !== 100 ? `${(l.p.speed.v as number) / 100}x` : '')
  return <div className={cx('m-clip', k, sel && 'sel', ghost && 'ghost', !l.visible && k !== 'audio' && 'off')} data-clip={l.id} style={{ left: x, width: Math.max(4, w - (l.main ? 1.5 : 0)), height: h, '--c': LABELS[l.color] } as any}>
    {a && a.kind !== 'image' && k !== 'text' && cw > 4 && <div className="aw" style={{ left: c0, width: cw }}><BarArt l={l} a={a} w={cw} x0={c0} pps={pps} h={h} /></div>}
    <span className="m-cn" style={{ left: c0 + 8 }}><I size={12} />{(k !== 'main' || speed || l.type === 'image') && <span>{k === 'main' && l.type !== 'image' ? '' : label(l, FX)}</span>}{speed && <em>{speed}</em>}</span>
    {sel && <>{poseKeys(l).map(q => <i key={q} className={cx('m-key', Math.abs(q - t) < .02 && 'on')} style={{ left: (q - l.in) * pps }} />)}<i className="m-h l" onPointerDown={trim('in')} /><i className="m-h r" onPointerDown={trim('out')} /></>}
  </div>
}

/** The timeline scrolls under a fixed playhead. Only finger movement writes time; only time writes scroll. */
export function Track({ solo }: { solo?: boolean }) {
  const c = useS(s => s.project.comps[s.comp]), sel = useS(s => s.sel), pps = useS(s => s.pps), playing = useS(s => s.playing), box = useRef<HTMLDivElement>(null), [W, setW] = useState(390), [vis, setVis] = useState<[number, number]>([0, 1200]), [mv, setMv] = useState<{ id: string; dx: number; to?: number } | null>(null), auto = useRef(0)
  const pad = W / 2, ms = mains(c), one = solo ? c.layers.find(l => l.id === sel[0]) : undefined, rows = solo ? [] : lanes(c), len = c.dur * pps
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); o.observe(box.current!); return () => o.disconnect() }, [])
  const look = () => { const x = box.current!.scrollLeft - pad, q = W / 2, a = Math.floor((x - W * .6) / q) * q, b = a + W * 2.8; setVis(v => v[0] === a && v[1] === b ? v : [a, b]) }
  useLayoutEffect(() => { const el = box.current!; auto.current = performance.now(); el.scrollLeft = get().time * pps; look() }, [pps, W, solo, one?.id])
  useEffect(() => useS.subscribe((s, p) => { const el = box.current; if (!el || s.time === p.time && s.comp === p.comp) return; const x = s.time * s.pps; if (Math.abs(el.scrollLeft - x) > 1.2) { auto.current = performance.now(); el.scrollLeft = x; look() } }), [W])
  const onScroll = () => { look(); if (get().playing || performance.now() - auto.current < 90) return; const t = Math.max(0, Math.min(comp().dur - 1 / comp().fps, snapT(box.current!.scrollLeft / get().pps))); if (Math.abs(t - get().time) > 1e-4) set({ time: t }) }
  // gestures: tap selects, hold and drag moves, two fingers zoom; a mouse can drag straight away
  useEffect(() => {
    const el = box.current!; let hold: ReturnType<typeof setTimeout> | undefined, st: any = null
    const begin = (id: string, x: number) => { const l = comp().layers.find(l => l.id === id); if (!l || l.locked) return; navigator.vibrate?.(12); set({ sel: [id], keys: [] }); document.body.classList.add('dragging'); st = { ...st, drag: l, base: { start: l.start, in: l.in, out: l.out }, x, s0: el.scrollLeft }; setMv({ id, dx: 0 }) }
    const move = (x: number) => {
      const l: Layer = st.drag, P = get().pps, dx = x - st.x + el.scrollLeft - st.s0; st.last = x
      if (l.main) { const mid = (l.in + l.out) / 2 + dx / P, rest = mains().filter(m => m.id !== l.id), to = rest.filter(m => (m.in + m.out) / 2 < mid).length; st.to = to; setMv({ id: l.id, dx, to }); return }
      const pts = [0, get().time, ...comp().markers.map(m => m.t), ...comp().layers.filter(o => o.id !== l.id).flatMap(o => [o.in, o.out])]; let v = Math.max(0, st.base.in + dx / P); const len = st.base.out - st.base.in
      if (get().snap) { const n = pts.find(p => Math.abs(p - v) < 9 / P); if (n !== undefined) v = n; else { const m = pts.find(p => Math.abs(p - v - len) < 9 / P); if (m !== undefined) v = Math.max(0, m - len) } }
      const d = snapT(v) - st.base.in; editLayers('Move', [l.id], q => { q.start = st.base.start + d; q.in = st.base.in + d; q.out = st.base.out + d }, 'mmv')
    }
    const edge = () => { if (!st?.drag) return; const b = el.getBoundingClientRect(), x = st.last ?? st.x, v = x < b.left + 36 ? -7 : x > b.right - 36 ? 7 : 0; if (v) { el.scrollLeft += v; move(x) } st.raf = requestAnimationFrame(edge) }
    const end = () => { clearTimeout(hold); if (st?.drag) { cancelAnimationFrame(st.raf); if (st.drag.main && st.to !== undefined) { const r = mains().filter(m => m.id !== st.drag.id).map(m => m.id); r.splice(st.to, 0, st.drag.id); if (r.join() !== mains().map(m => m.id).join()) orderMain(r) } document.body.classList.remove('dragging'); import('../ui/store').then(s => s.endMerge()) } setMv(null); const d = !!st?.drag; st = null; return d }
    const ts = (e: TouchEvent) => { if (get().playing) preview.pause(); if (e.touches.length === 2) { clearTimeout(hold); const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); st = { pinch: d, pps: get().pps, t: get().time }; return } const T = e.touches[0], tg = e.target as Element, id = (tg.closest('[data-clip]') as HTMLElement | null)?.dataset.clip; st = { x: T.clientX, y: T.clientY }; if (id && !tg.closest('.m-h')) hold = setTimeout(() => { begin(id, T.clientX); st.raf = requestAnimationFrame(edge) }, 270) }
    const tm = (e: TouchEvent) => { if (!st) return; if (st.pinch && e.touches.length === 2) { e.preventDefault(); const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); set({ pps: Math.max(4, Math.min(900, st.pps * d / st.pinch)) }); return } if (st.drag) { e.preventDefault(); move(e.touches[0].clientX) } else if (Math.hypot(e.touches[0].clientX - st.x, e.touches[0].clientY - st.y) > 8) clearTimeout(hold) }
    const te = (e: TouchEvent) => { if (st?.pinch && e.touches.length) return; if (end()) e.preventDefault() }
    const md = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || e.button) return; if (get().playing) preview.pause(); const tg = e.target as Element; if (tg.closest('.m-h,button')) return; const id = (tg.closest('[data-clip]') as HTMLElement | null)?.dataset.clip; st = { x: e.clientX, s0: el.scrollLeft }; const x0 = e.clientX; let on = false
      const m = (v: PointerEvent) => { if (!on && Math.abs(v.clientX - x0) < 4) return; if (!on) { on = true; if (id && get().sel.includes(id)) { begin(id, x0); st.raf = requestAnimationFrame(edge) } } if (st?.drag) move(v.clientX); else el.scrollLeft = st.s0 - (v.clientX - x0) }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); end(); if (on) addEventListener('click', q => { q.stopPropagation() }, { capture: true, once: true }) }
      addEventListener('pointermove', m); addEventListener('pointerup', u) }
    const wh = (e: WheelEvent) => { e.preventDefault(); if (get().playing) preview.pause(); if (e.ctrlKey) set({ pps: Math.max(4, Math.min(900, get().pps * Math.exp(-e.deltaY * .004))) }); else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) el.scrollLeft += e.deltaX || e.deltaY; else if (el.scrollHeight > el.clientHeight + 4 && e.altKey) el.scrollTop += e.deltaY; else el.scrollLeft += e.deltaY }
    el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: false }); el.addEventListener('touchend', te); el.addEventListener('touchcancel', te); el.addEventListener('pointerdown', md); el.addEventListener('wheel', wh, { passive: false })
    return () => { end(); el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); el.removeEventListener('touchend', te); el.removeEventListener('touchcancel', te); el.removeEventListener('pointerdown', md); el.removeEventListener('wheel', wh) }
  }, [])
  const tap = (e: React.MouseEvent) => { const id = ((e.target as Element).closest('[data-clip]') as HTMLElement | null)?.dataset.clip; if (solo) return; if (!id) return set({ sel: [], keys: [] }); const l = c.layers.find(l => l.id === id)!, s = get(); if (s.sel[0] === id && s.sel.length === 1) set({ sel: [] }); else { set({ sel: [id], keys: [] }); if (s.time < l.in || s.time >= l.out) set({ time: snapT(s.time < l.in ? l.in : l.out - 1 / c.fps) }) } }
  const step = NICE.find(n => n * pps >= 58) ?? 600, a0 = Math.max(0, Math.floor(vis[0] / pps / step)), ticks: number[] = []; for (let i = a0; i * step * pps < vis[1] && i * step <= c.dur + step; i++) ticks.push(i * step)
  const clip = (l: Layer, h: number) => <Clip key={l.id} l={mv?.id === l.id && l.main ? { ...l, in: l.in + mv.dx / pps, out: l.out + mv.dx / pps, start: l.start + mv.dx / pps } : l} pps={pps} h={h} vis={vis} sel={sel.includes(l.id)} ghost={mv?.id === l.id} />
  const allOff = ms.length > 0 && ms.every(l => !l.audio)
  return <div className={cx('m-tlw', solo && 'solo')}><div className={cx('m-tl', playing && 'rolling')} ref={box} onScroll={onScroll} onClick={tap}>
    <div className="m-in" style={{ width: len + pad * 2, paddingLeft: pad }}>
      <div className="m-ruler" style={{ marginLeft: -pad, width: len + pad * 2 }}>{ticks.map(t => <span key={t} style={{ left: pad + t * pps }}>{fmt(t)}</span>)}{c.markers.map((m, i) => m.t * pps > vis[0] && m.t * pps < vis[1] && <i key={i} className={m.kind} style={{ left: pad + m.t * pps }} />)}<TeamMarks c={c} x={t => pad + t * pps} w={len + pad * 2} /></div>
      <MateHeads xOf={t => pad + t * pps} />
      {solo ? one && <div className="m-row" style={{ height: one.main ? H.main : H.lane + 6 }}>{clip(one, one.main ? H.main : H.lane + 6)}</div> : <>
        <div className="m-row main" style={{ height: H.main }}>
          {ms.length > 0 && <button className="m-mute" style={{ left: -74 }} onClick={e => { e.stopPropagation(); editComp('Mute clips', k => { for (const l of k.layers) if (l.main) l.audio = allOff && !!get().project.assets[l.asset ?? '']?.hasAudio }) }}>{allOff ? <VolumeX size={16} /> : <Volume2 size={16} />}<small>{allOff ? 'Unmute clips' : 'Mute clips'}</small></button>}
          {ms.map(l => clip(l, H.main))}
          {!mv && ms.slice(1).map((l, i) => { const tr = l.effects.find(e => e.tr === 'in')?.trId ?? ms[i].effects.find(e => e.tr === 'out')?.trId; return <button key={'t' + l.id} className={cx('m-cut', tr && 'on')} style={{ left: l.in * pps }} aria-label={tr ? `Transition: ${TRANSITIONS.find(t => t.id === tr)?.name}` : 'Add transition'} onClick={e => { e.stopPropagation(); set({ sel: [], time: snapT(l.in) }); open('transition', { a: ms[i].id, b: l.id }) }}><svg viewBox="0 0 12 12"><path d={tr ? 'M1.5 2L6 6L1.5 10ZM10.5 2L6 6L10.5 10Z' : 'M6 2V10'} /></svg></button> })}
          {mv?.to !== undefined && <i className="m-drop" style={{ left: (() => { const r = ms.filter(m => m.id !== mv.id); return mv.to < r.length ? r[mv.to].in * pps : (r[r.length - 1]?.out ?? 0) * pps })() }} />}
          {!ms.length && <button className="m-first" onClick={() => pick('main')}><Plus size={18} />Add clips</button>}
          {ms.length > 0 && <button className="m-tail" style={{ left: ms[ms.length - 1].out * pps + 10 }} onClick={e => { e.stopPropagation(); void pick('main') }} aria-label="Add clips"><Plus size={18} /></button>}
        </div>
        {rows.map((r, i) => <div key={r.kind + i} className={cx('m-row', r.kind)} style={{ height: H.lane }}>{r.ls.map(l => clip(l, H.lane))}</div>)}
        {!c.layers.some(l => l.type === 'audio') && <button className="m-ghost" style={{ width: Math.max(150, len) }} onClick={e => { e.stopPropagation(); open('sound') }}><Music2 size={13} />Add a song</button>}
        {!c.layers.some(l => l.type === 'text') && <button className="m-ghost" style={{ width: Math.max(150, len) }} onClick={e => { e.stopPropagation(); useM.setState({ menu: '' }); open('newtext') }}><Type size={13} />Add text</button>}</>}
    </div></div>
    <div className="m-ph" /></div>
}
export { keyHere, type Comp }
