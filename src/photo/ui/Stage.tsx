import { useEffect, useRef } from 'react'
import { doc, open, opt, ps, pset, redo, setBrush, setOpt, undo, usePhoto, brushOf, edit, act, seal } from '../store'
import { insets, mount, redraw, setView2, toDoc, zoomAt, zoomStep, actual, fit } from '../engine'
import '../overlay'
import {
  confirm,
  delPts,
  down,
  escape,
  finishPoly,
  GROUPS,
  guideDown,
  held,
  hover,
  ov,
  polyBack,
  polyOn,
  setTool,
  toolNow,
  xfHit,
  type Drag,
  type Ptr,
} from '../tools'
import { typing } from '../typing'
import * as O from '../ops'
import * as B from '../bend'
import * as L from '../liquify'
import * as R from '../refine'
import { paste as pasteOwn } from '../ops'
import { TOOLS } from './defs'
import { menus, togglePanel, actionItems } from './menus'
import { openFiles, placeFiles } from '../io/files'
import { PAINTERS } from '../paintops'
import type { Item } from '../../ui/bits'
import { RULER } from '../overlay'
import { noteMenu } from '../actions'

/** The picture area: turns the mouse, pen and fingers into tool moves. Both layouts use it. */
export function Stage({ pad }: { pad?: typeof insets.v }) {
  const el = useRef<HTMLDivElement>(null),
    over = useRef<HTMLCanvasElement>(null),
    ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    insets.v = pad ?? {}
  }, [pad?.t, pad?.b, pad?.l, pad?.r])
  useEffect(() => {
    const off = mount(el.current!, over.current!)
    typing.attach(ta.current)
    return () => {
      off()
      typing.attach(null)
    }
  }, [])
  useEffect(() => {
    const host = el.current!,
      rect = () => host.getBoundingClientRect(),
      fingers = new Map<number, { x: number; y: number }>()
    let d: Drag | null = null,
      start: Ptr | null = null,
      moved = false,
      id = -1,
      pinch: { d: number; a: number; x: number; y: number; z: number; r: number; n: number; t: number; go: boolean } | null = null,
      waiting: { e: Ptr; t: number } | null = null,
      lastTap = { t: 0, x: 0, y: 0 }
    const P = (e: PointerEvent): Ptr => {
      const b = rect(),
        sx = e.clientX - b.left,
        sy = e.clientY - b.top,
        [x, y] = open()?.view ? toDoc(sx, sy) : [0, 0]
      return {
        x,
        y,
        sx,
        sy,
        p:
          e.pointerType === 'pen'
            ? Math.max(0.01, e.pressure)
            : e.pointerType === 'touch' && e.pressure > 0 && e.pressure < 1 && e.pressure !== 0.5
              ? 1
              : 1,
        tilt: Math.min(1, Math.hypot(e.tiltX || 0, e.tiltY || 0) / 60),
        shift: e.shiftKey,
        alt: e.altKey,
        ctrl: e.ctrlKey || e.metaKey,
        touch: e.pointerType === 'touch',
        button: e.button,
      }
    }
    const begin = (p: Ptr) => {
      start = p
      moved = false
      try {
        d = down(p) || null
      } catch (e) {
        console.error(e)
      }
    }
    const pd = (e: PointerEvent) => {
      if (!open() || (e.target as Element).closest('.ph-ui')) return
      if (e.pointerType !== 'touch') e.preventDefault()
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== ta.current &&
        document.activeElement.matches('input,textarea,select')
      )
        document.activeElement.blur()
      const p = P(e)
      hover({ ...p })
      if (e.pointerType === 'touch') {
        fingers.set(e.pointerId, { x: p.sx, y: p.sy })
        if (fingers.size >= 2) {
          clearTimeout(waiting?.t)
          waiting = null
          if (d && !moved) {
            d.cancel?.()
            d = null
          } else if (d) {
            if (start && fingers.size === 2 && performance.now() - t0 < 180) {
              d.cancel?.()
              d = null
            } else return
          }
          const [a, b] = [...fingers.values()],
            v = open()!.view!
          pinch = {
            d: Math.hypot(a.x - b.x, a.y - b.y),
            a: Math.atan2(b.y - a.y, b.x - a.x),
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            z: v.z,
            r: v.r,
            n: fingers.size,
            t: performance.now(),
            go: false,
          }
          pv = { ...v }
          return
        }
      }
      if (d) return
      if (id >= 0 && e.pointerId !== id && d) return
      id = e.pointerId
      t0 = performance.now()
      try {
        host.setPointerCapture(e.pointerId)
      } catch {
        /* the finger already left */
      }
      if (ps().show.rulers && e.pointerType !== 'touch' && (p.sx < RULER || p.sy < RULER) && ps().show.guides) {
        d = guideDown({ k: p.sx < RULER ? 'v' : 'h', i: -1 })
        start = p
        moved = false
        return
      }
      if (e.button === 1) {
        held.t = 'hand'
        begin(p)
        return
      }
      // a finger waits a moment, in case a second one comes down to zoom
      if (e.pointerType === 'touch' && !ps().mode) {
        waiting = {
          e: p,
          t: window.setTimeout(
            () => {
              if (waiting) {
                const w = waiting
                waiting = null
                begin(w.e)
              }
            },
            PAINTERS.includes(toolNow()) ? 45 : 70,
          ),
        }
        return
      }
      begin(p)
    }
    let t0 = 0,
      pv = { z: 1, x: 0, y: 0, r: 0 }
    const pm = (e: PointerEvent) => {
      if (!open()) return
      if (e.pointerType === 'touch' && fingers.has(e.pointerId)) {
        const b = rect()
        fingers.set(e.pointerId, { x: e.clientX - b.left, y: e.clientY - b.top })
      }
      if (pinch && fingers.size >= 2) {
        const [a, b] = [...fingers.values()],
          dd = Math.hypot(a.x - b.x, a.y - b.y),
          x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2
        let an = Math.atan2(b.y - a.y, b.x - a.x) - pinch.a
        an = Math.atan2(Math.sin(an), Math.cos(an))
        if (!pinch.go && Math.abs(dd - pinch.d) < 9 && Math.hypot(x - pinch.x, y - pinch.y) < 9) return
        pinch.go = true
        if (B.xf.v && fingers.size === 2 && opt('xf', 'fingers', false)) {
          return
        }
        const k = Math.max(0.02 / pv.z, Math.min(64 / pv.z, dd / pinch.d)),
          turn = opt('view', 'turn', false) ? an : 0,
          c = Math.cos(turn) * k,
          s = Math.sin(turn) * k,
          dx = pv.x - pinch.x,
          dy = pv.y - pinch.y
        setView2({ z: pv.z * k, r: pv.r + turn, x: x + dx * c - dy * s, y: y + dx * s + dy * c })
        return
      }
      const p = P(e)
      if (waiting) {
        if (Math.hypot(p.sx - waiting.e.sx, p.sy - waiting.e.sy) > 5) {
          clearTimeout(waiting.t)
          const w = waiting
          waiting = null
          begin(w.e)
        } else return
      }
      if (d && start && e.pointerId === id) {
        if (!moved && Math.hypot(p.sx - start.sx, p.sy - start.sy) < (e.pointerType === 'touch' ? 4 : 2)) return
        moved = true
        const l = PAINTERS.includes(toolNow()) && e.getCoalescedEvents ? e.getCoalescedEvents() : []
        if (l.length > 1) for (const q of l) d.move(P(q))
        else d.move(p)
        hover(p)
        return
      }
      if (e.pointerType !== 'touch') {
        hover(p)
        cursor(p)
      }
    }
    const pu = (e: PointerEvent) => {
      fingers.delete(e.pointerId)
      if (pinch) {
        if (!fingers.size) {
          const g = pinch
          pinch = null
          if (!g.go && performance.now() - g.t < 350 && !ps().mode && !ps().dlg) g.n >= 3 ? redo() : undo()
        }
        return
      }
      if (waiting) {
        clearTimeout(waiting.t)
        const w = waiting
        waiting = null
        begin(w.e)
      }
      if (e.pointerId !== id) return
      id = -1
      const p = P(e)
      const q = d,
        m = moved
      d = null
      if (q) {
        if (e.type === 'pointercancel') q.cancel ? q.cancel() : q.up(p, m)
        else q.up(p, m)
      }
      seal()
      if (held.t === 'hand' && e.button === 1) held.t = null
      if (e.pointerType === 'touch') {
        hover(null)
        const n = performance.now()
        if (!m && n - lastTap.t < 320 && Math.hypot(p.sx - lastTap.x, p.sy - lastTap.y) < 26) dbl(p)
        lastTap = { t: n, x: p.sx, y: p.sy }
      } else cursor(p)
    }
    const dbl = (p: Ptr) => {
      if (ps().dlg) return
      if (polyOn()) return void finishPoly(true)
      if (ps().mode === 'transform' && xfHit(p.sx, p.sy, p.touch).k === 'in') return B.commit()
      if (ps().mode === 'crop') return void confirm()
      if (toolNow() === 'move' && !ps().mode) {
        const l = act()
        if (l?.kind === 'text') {
          setTool('type')
          typing.start(l.id, 0)
          typing.all()
          typing.focus()
        }
      } else if (ps().mode === 'type') {
        const t = typing.text
        if (t) {
          let a = typing.b,
            b = typing.b
          while (a > 0 && /\S/.test(t.text[a - 1])) a--
          while (b < t.text.length && /\S/.test(t.text[b])) b++
          typing.select(a, b)
        }
      }
    }
    const wheel = (e: WheelEvent) => {
      if (!open()?.view || (e.target as Element).closest('.ph-ui')) return
      e.preventDefault()
      const b = rect(),
        x = e.clientX - b.left,
        y = e.clientY - b.top,
        v = open()!.view!
      if (e.ctrlKey || e.metaKey || e.altKey || opt('zoom', 'wheel', false))
        zoomAt(v.z * Math.exp(-(e.deltaY || e.deltaX) * (e.deltaMode ? 0.05 : e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.012 : 0.0022)), x, y)
      else {
        const k = e.deltaMode ? 30 : 1
        setView2({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX) * k, y: v.y - (e.shiftKey ? 0 : e.deltaY) * k })
      }
    }
    const leave = () => {
        if (!d) hover(null)
      },
      dc = (e: MouseEvent) => {
        const b = rect()
        dbl({ ...P(e as any), sx: e.clientX - b.left, sy: e.clientY - b.top })
      },
      menu = (e: MouseEvent) => {
        e.preventDefault()
        if ((e.target as Element).closest('.ph-ui') || e.altKey || ps().dlg) return
        void import('./context').then(c => c.contextMenu(e.clientX, e.clientY))
      }
    // after a tap the browser also sends mouse events: they must not take the keyboard away from the text being typed
    const md = (e: MouseEvent) => {
        if (!(e.target as Element).closest('.ph-ui')) e.preventDefault()
      },
      cl = (e: MouseEvent) => {
        if (ps().mode === 'type' && !(e.target as Element).closest('.ph-ui')) typing.focus()
      }
    host.addEventListener('mousedown', md)
    host.addEventListener('click', cl)
    host.addEventListener('pointerdown', pd)
    host.addEventListener('pointermove', pm)
    host.addEventListener('pointerup', pu)
    host.addEventListener('pointercancel', pu)
    host.addEventListener('wheel', wheel, { passive: false })
    host.addEventListener('pointerleave', leave)
    host.addEventListener('dblclick', dc)
    host.addEventListener('contextmenu', menu)
    return () => {
      host.removeEventListener('mousedown', md)
      host.removeEventListener('click', cl)
      host.removeEventListener('pointerdown', pd)
      host.removeEventListener('pointermove', pm)
      host.removeEventListener('pointerup', pu)
      host.removeEventListener('pointercancel', pu)
      host.removeEventListener('wheel', wheel)
      host.removeEventListener('pointerleave', leave)
      host.removeEventListener('dblclick', dc)
      host.removeEventListener('contextmenu', menu)
    }
  }, [])
  const tool = usePhoto(s => s.tool),
    mode = usePhoto(s => s.mode),
    dlg = usePhoto(s => !!s.dlg?.pickAt)
  useEffect(() => {
    cursor(ov.hover)
  }, [tool, mode, dlg])
  const drop = async (e: React.DragEvent) => {
    e.preventDefault()
    const fs = [...e.dataTransfer.files].filter(f => /^image\//.test(f.type) || /\.(editphoto|psd|heic|avif)$/i.test(f.name))
    if (!fs.length) return
    if (open() && !e.shiftKey && fs.every(f => !/\.(editphoto|psd)$/i.test(f.name))) await placeFiles(fs)
    else await openFiles(fs)
  }
  return (
    <div ref={el} className="ph-stage" onDragOver={e => e.preventDefault()} onDrop={e => void drop(e)}>
      <canvas ref={over} className="ph-over" />
      <textarea
        ref={ta}
        className="ph-type"
        aria-label="Text on the picture"
        autoCapitalize="sentences"
        autoCorrect="off"
        spellCheck={false}
        onInput={() => typing.input()}
        onSelect={() => typing.caretMoved()}
        onKeyDown={e => {
          e.stopPropagation()
          if (typing.key(e)) return
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            typing.all()
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault()
            e.shiftKey ? redo() : undo()
            typing.focus()
          }
        }}
      />
    </div>
  )
}
/** The pointer matches what a click would do. */
function cursor(p: Ptr | null) {
  const c = document.querySelector<HTMLElement>('.ph-stage')
  if (!c) return
  const t = toolNow(),
    s = ps()
  let k = 'crosshair'
  if (s.dlg?.pickAt) k = 'crosshair'
  else if (t === 'hand') k = 'grab'
  else if (t === 'zoom') k = p?.alt || opt('zoom', 'dir', 'in') === 'out' ? 'zoom-out' : 'zoom-in'
  else if (s.mode === 'transform' && p && B.xf.v) {
    const h = xfHit(p.sx, p.sy)
    k =
      h.k === 'in'
        ? 'move'
        : h.k === 'out'
          ? 'alias'
          : h.k === 'net'
            ? 'pointer'
            : h.k === 'piv'
              ? 'crosshair'
              : h.k === 'edge'
                ? h.i % 2
                  ? 'ew-resize'
                  : 'ns-resize'
                : h.i % 2
                  ? 'nesw-resize'
                  : 'nwse-resize'
  } else if (s.mode === 'liquify' || s.mode === 'refine' || PAINTERS.includes(t) || t === 'quick') k = 'none'
  else if (t === 'move') k = 'move'
  else if (t === 'type' || t === 'vtype') k = 'text'
  else if (t === 'pathsel' || t === 'direct') k = 'default'
  else if (t === 'rotate') k = 'grab'
  if (!open()) k = 'default'
  if (c.style.cursor !== k) c.style.cursor = k
}
/** Every keyboard shortcut. */
export function useKeys() {
  useEffect(() => {
    let was: ReturnType<typeof toolNow> | null = null,
      digits = '',
      dt = 0
    const typingIn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      return t.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select')
    }
    const find = (key: string): (() => void) | null => {
      const hit = (l: Item[], at: string[]): (() => void) | null => {
        for (const i of l) {
          if (!i || i === '-') continue
          if (i.sub) {
            const r = hit(i.sub, [...at, i.label])
            if (r) return r
          } else if (i.key === key)
            return i.off
              ? () => {}
              : () => {
                  noteMenu([...at, i.label])
                  i.run?.()
                }
        }
        return null
      }
      for (const [n, f] of menus()) {
        const r = hit(f(), [n])
        if (r) return r
      }
      return null
    }
    const kd = (e: KeyboardEvent) => {
      if (typingIn(e)) return
      const s = ps(),
        c = e.ctrlKey || e.metaKey,
        k = e.key.length === 1 ? e.key.toLowerCase() : e.key,
        has = !!open()
      if (document.querySelector('.menu')) return
      if (k === ' ') {
        e.preventDefault()
        if (has && !held.t) {
          held.t = c ? 'zoom' : 'hand'
          cursor(ov.hover)
          redraw()
        }
        return
      }
      if (s.busy) return
      if (s.mode === 'liquify') {
        if (k === 'Escape') return L.cancel()
        if (k === 'Enter') return L.commit()
        if (c && k === 'z') {
          e.preventDefault()
          return L.undoLast()
        }
        if (k === '[' || k === ']')
          return setOpt('liquify', 'size', Math.max(4, Math.round(opt('liquify', 'size', 120) * (k === '[' ? 0.87 : 1.15))))
      }
      if (s.mode === 'refine') {
        if (k === 'Escape') return R.cancel()
        if (k === 'Enter') return void R.commit()
        if (k === '[' || k === ']')
          return setOpt('refine', 'size', Math.max(2, Math.round(opt('refine', 'size', 40) * (k === '[' ? 0.87 : 1.15))))
      }
      if (k === 'Enter' && has) {
        if (!(c && doc().path && !s.mode) && confirm()) {
          e.preventDefault()
          return
        }
        if (doc().path) {
          e.preventDefault()
          if (c) return void O.pathSel(e.shiftKey ? 'add' : e.altKey ? 'sub' : 'new')
          return O.quiet(d => ({ ...d, path: null }))
        }
      }
      if (k === 'Escape') {
        if (s.dlg) return pset({ dlg: null })
        if (escape()) return
        if (s.show.screen) return pset({ show: { ...s.show, screen: 0 } })
        if (s.chan) return pset({ chan: null })
      }
      if (s.mode === 'transform' && c && k === 'z') {
        e.preventDefault()
        return B.cancel()
      }
      if ((k === 'Delete' || k === 'Backspace') && has) {
        e.preventDefault()
        if (polyBack()) return
        if (e.altKey) return O.fillWith({ k: 'color', c: s.fg }, 'Fill', { keepAlpha: e.shiftKey })
        if (c) return O.fillWith({ k: 'color', c: s.bg }, 'Fill', { keepAlpha: e.shiftKey })
        if (delPts()) return
        return doc().sel && !e.shiftKey ? O.clear() : e.shiftKey ? pset({ dlg: { k: 'fill' } }) : O.del()
      }
      if (/^Arrow/.test(k) && has) {
        e.preventDefault()
        const n = e.shiftKey ? 10 : 1,
          dx = k === 'ArrowLeft' ? -n : k === 'ArrowRight' ? n : 0,
          dy = k === 'ArrowUp' ? -n : k === 'ArrowDown' ? n : 0
        if (B.xf.v) return B.applyM([1, 0, dx, 0, 1, dy, 0, 0, 1])
        if (doc().sel && s.tool !== 'move' && !c) {
          const q = O.moveSel(doc().sel!, dx, dy)
          if (q) O.setSel('Move Selection', q)
          return
        }
        if (s.tool === 'move' || c) O.nudge(dx, dy)
        return
      }
      const fk: Record<string, () => void> = {
        F5: () => (e.shiftKey ? pset({ dlg: { k: 'fill' } }) : togglePanel('brushset')),
        F6: () => (e.shiftKey ? pset({ dlg: { k: 'modsel', m: 'feather', name: 'Feather', v: 10 } }) : togglePanel('color')),
        F7: () => togglePanel('layers'),
        F8: () => togglePanel('info'),
        F12: () => {},
      }
      if (fk[k]) {
        e.preventDefault()
        return fk[k]()
      }
      if (/^F[234]$/.test(k)) {
        const a = actionItems()[+k.slice(1) - 2]
        if (a && a !== '-') {
          e.preventDefault()
          a.run?.()
        }
        return
      }
      if (c) {
        if (k === '=' || k === '+') {
          e.preventDefault()
          return zoomStep(1)
        }
        if (k === '-') {
          e.preventDefault()
          return zoomStep(-1)
        }
        if (k === '0') {
          e.preventDefault()
          return has ? fit() : undefined
        }
        if (k === '1') {
          e.preventDefault()
          return has ? actual() : undefined
        }
        if (/^[2-5]$/.test(k) && has) {
          e.preventDefault()
          return pset({ chan: [null, 'r', 'g', 'b'][+k - 2] })
        }
        if (k === 'y') {
          e.preventDefault()
          return redo()
        }
        if (k === 'v' && !e.shiftKey && !e.altKey) return // the paste event does it
        if (k === 'enter') return
        if (k === 't' && has && e.altKey) {
          e.preventDefault()
          O.dup()
          return B.begin()
        }
        const key =
            [e.shiftKey && e.altKey ? 'Alt+Shift+Ctrl+' : e.shiftKey ? 'Shift+Ctrl+' : e.altKey ? 'Alt+Ctrl+' : 'Ctrl+'][0] +
            (k === '{' ? '[' : k === '}' ? ']' : k === ':' ? ';' : k === '"' ? "'" : k === '<' ? ',' : k.toUpperCase()),
          f = find(key)
        if (f) {
          e.preventDefault()
          e.stopPropagation()
          return f()
        }
        return
      }
      if (k === 'Tab') {
        e.preventDefault()
        return pset({ show: { ...s.show, bars: !s.show.bars } })
      }
      if (!has) return
      if (/^\d$/.test(e.code.replace('Digit', '')) && /^Digit/.test(e.code)) {
        const n = e.code.slice(5)
        digits += n
        clearTimeout(dt)
        const v = digits.length > 1 ? +digits.slice(-2) || 1 : +n * 10 || 100
        dt = window.setTimeout(() => {
          digits = ''
        }, 600)
        if (s.brush[s.tool]) return setBrush(e.shiftKey ? { flow: v } : { op: v })
        if (s.tool === 'gradient' || s.tool === 'bucket') return setOpt(s.tool, 'op', v)
        return edit(
          e.shiftKey ? 'Fill' : 'Opacity',
          d => O.patchAct(d, l => ({ ...l, [e.shiftKey ? 'fill' : 'op']: digits === '00' ? 0 : v })),
          { merge: 'opk' },
        )
      }
      if (k === '[' || k === ']' || k === '{' || k === '}') {
        const b = brushOf()
        if (!b) return
        if (e.shiftKey) return setBrush({ hard: Math.max(0, Math.min(100, b.hard + (k === '[' || k === '{' ? -25 : 25))) })
        const st = b.size < 10 ? 1 : b.size < 50 ? 5 : b.size < 100 ? 10 : b.size < 200 ? 25 : b.size < 300 ? 50 : 100
        return setBrush({ size: Math.max(1, Math.min(3000, b.size + (k === '[' ? -st : st))) })
      }
      if (e.altKey) return
      if (k === 'x') return pset({ fg: s.bg, bg: s.fg })
      if (k === 'd') return pset({ fg: [0, 0, 0], bg: [1, 1, 1] })
      if (k === 'q') return O.quickMask()
      if (k === 'f') return pset({ show: { ...s.show, screen: ((s.show.screen + 1) % 3) as 0 | 1 | 2 } })
      if (k === '/') return edit('Lock Layer', d => O.patchAct(d, l => ({ ...l, lock: { ...l.lock, trans: !l.lock?.trans } })))
      if (k === ',' || k === '.') return
      const g = GROUPS.find(g => g.some(t => TOOLS[t].key.toLowerCase() === k))
      if (g && !s.mode?.match(/transform|liquify|refine/)) {
        const ls = g.filter(t => TOOLS[t].key.toLowerCase() === k),
          i = ls.indexOf(s.tool),
          t = e.shiftKey ? ls[(i + 1) % ls.length] : i >= 0 ? s.tool : ls.includes(s.face[g[0]]) ? s.face[g[0]] : ls[0]
        if (!e.repeat) {
          was = s.tool
          holdAt = performance.now()
          setTool(t)
        }
      }
    }
    let holdAt = 0
    const ku = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        held.t = null
        cursor(ov.hover)
        redraw()
      }
      if (was && performance.now() - holdAt > 350 && /^[a-z]$/i.test(e.key) && !e.shiftKey) setTool(was)
      if (/^[a-z]$/i.test(e.key)) was = null
      if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt') {
        if (held.t === 'move' || held.t === 'eyedrop') held.t = null
        redraw()
      }
    }
    const md = (e: KeyboardEvent) => {
      if (typingIn(e) || ps().mode || !open()) return
      const t = ps().tool
      if (e.key === 'Control' || e.key === 'Meta') {
        if (
          !['hand', 'zoom', 'crop', 'pcrop', 'pen', 'freepen', 'convert', 'addpt', 'delpt', 'pathsel', 'direct', 'move'].includes(t) &&
          !held.t
        ) {
          held.t = 'move'
          cursor(ov.hover)
          redraw()
        }
      }
    }
    const blur = () => {
        held.t = null
      },
      paste = (e: ClipboardEvent) => {
        if ((e.target as HTMLElement).matches?.('input,textarea')) return
        const fs = [...(e.clipboardData?.files ?? [])].filter(f => /^image\//.test(f.type))
        if (fs.length && !(O.board.pix && O.mineClip(fs[0]))) {
          e.preventDefault()
          void (open() ? placeFiles(fs.slice(0, 1), false) : openFiles(fs))
        } else if (O.board.pix || O.board.layers) {
          e.preventDefault()
          if (open()) pasteOwn()
        }
      }
    addEventListener('keydown', kd)
    addEventListener('keydown', md)
    addEventListener('keyup', ku)
    addEventListener('blur', blur)
    addEventListener('paste', paste)
    return () => {
      removeEventListener('keydown', kd)
      removeEventListener('keydown', md)
      removeEventListener('keyup', ku)
      removeEventListener('blur', blur)
      removeEventListener('paste', paste)
      held.t = null
    }
  }, [])
}
