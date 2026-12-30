import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, Heart } from 'lucide-react'
import { endMerge } from './store'

/** The heart next to someone who supports EditApp. */
export const Fan = ({ s = 13 }: { s?: number }) => (
  <i className="fan" role="img" aria-label="Supports EditApp" title="Supports EditApp">
    <Heart size={s} fill="currentColor" />
  </i>
)
export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
/** Pointer drag that reports total movement and always cleans up. */
export function drag(
  e: { clientX: number; clientY: number; pointerId?: number; preventDefault(): void; button?: number },
  move: (dx: number, dy: number, ev: PointerEvent) => void,
  end?: (moved: boolean) => void,
  cursor?: string,
) {
  e.preventDefault()
  const x = e.clientX,
    y = e.clientY
  let moved = false
  if (cursor) document.body.style.cursor = cursor
  document.body.classList.add('dragging')
  const m = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return
    moved = true
    move(ev.clientX - x, ev.clientY - y, ev)
  }
  const u = () => {
    removeEventListener('pointermove', m)
    removeEventListener('pointerup', u)
    removeEventListener('pointercancel', u)
    document.body.style.cursor = ''
    document.body.classList.remove('dragging')
    endMerge()
    end?.(moved)
  }
  addEventListener('pointermove', m)
  addEventListener('pointerup', u)
  addEventListener('pointercancel', u)
}
export function Btn({ children, on, title, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button type="button" {...p} title={title} aria-label={title} aria-pressed={on} className={cx('ib', on && 'on', className)}>
      {children}
    </button>
  )
}
const fmt = (v: number, step: number) => {
  const d = step >= 1 ? (Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1) : step >= 0.1 ? 1 : 2
  return v.toFixed(d)
}
/** Small sums typed into a number box, like 1920/2. Returns NaN when it isn't one. */
export function calc(src: string): number {
  const t = src.replace(/,/g, '.').match(/\d*\.?\d+|[-+*/()]/g) ?? []
  let i = 0
  if (t.join('') !== src.replace(/,/g, '.').replace(/[\s%°]|px|s$/g, '')) return NaN
  const atom = (): number => {
    const k = t[i++]
    if (k === '-') return -atom()
    if (k === '+') return atom()
    if (k === '(') {
      const v = sum()
      if (t[i++] !== ')') return NaN
      return v
    }
    return k === undefined ? NaN : Number(k)
  }
  const prod = (): number => {
    let v = atom()
    while (t[i] === '*' || t[i] === '/') {
      const o = t[i++],
        b = atom()
      v = o === '*' ? v * b : v / b
    }
    return v
  }
  const sum = (): number => {
    let v = prod()
    while (t[i] === '+' || t[i] === '-') {
      const o = t[i++],
        b = prod()
      v = o === '+' ? v + b : v - b
    }
    return v
  }
  const v = sum()
  return i === t.length ? v : NaN
}
/** Number you can drag sideways, click to type, or nudge with arrow keys. */
export function Num({
  v,
  on,
  step = 1,
  min = -1e9,
  max = 1e9,
  unit = '',
  label,
  width,
}: {
  v: number
  on: (v: number) => void
  step?: number
  min?: number
  max?: number
  unit?: string
  label?: string
  width?: number
}) {
  const [ed, setEd] = useState<string | null>(null),
    ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ed !== null) ref.current?.select()
  }, [ed !== null])
  const c = (x: number) => Math.max(min, Math.min(max, Math.round(x * 1000) / 1000))
  const done = () => {
    if (ed !== null) {
      const x = calc(ed)
      if (Number.isFinite(x)) on(c(x))
      setEd(null)
    }
  }
  if (ed !== null)
    return (
      <input
        ref={ref}
        className="num ed"
        style={{ width }}
        value={ed}
        aria-label={label}
        onChange={e => setEd(e.target.value)}
        onBlur={done}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter' || e.key === 'Tab') done()
          if (e.key === 'Escape') setEd(null)
        }}
      />
    )
  return (
    <span
      role="spinbutton"
      tabIndex={0}
      aria-valuenow={v}
      aria-label={label}
      className="num"
      style={{ width }}
      title={label ? `${label}: drag to change, click to type` : undefined}
      onPointerDown={e => {
        if (e.button) return
        e.stopPropagation()
        const s = v
        drag(
          e,
          (dx, _y, ev) => on(c(s + Math.round(dx / 2) * step * (ev.shiftKey ? 10 : ev.ctrlKey ? 0.1 : 1))),
          m => {
            if (!m) setEd(fmt(v, step))
          },
          'ew-resize',
        )
      }}
      onKeyDown={e => {
        const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (d) {
          e.preventDefault()
          e.stopPropagation()
          on(c(v + d * step * (e.shiftKey ? 10 : 1)))
        } else if (e.key === 'Enter') {
          e.stopPropagation()
          setEd(fmt(v, step))
        }
      }}
    >
      {fmt(v, step)}
      {unit && <i>{unit}</i>}
    </span>
  )
}
export function Slider({
  v,
  on,
  min,
  max,
  step = 1,
  label,
}: {
  v: number
  on: (v: number) => void
  min: number
  max: number
  step?: number
  label?: string
}) {
  // the colored part starts at zero, wherever that is
  const at = (x: number) => `${Math.max(0, Math.min(1, (x - min) / (max - min))) * 100}%`
  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={v}
      style={{ '--f': at(v), '--z': at(min < 0 ? 0 : min) } as CSSProperties}
      onChange={e => on(+e.target.value)}
      onPointerUp={endMerge}
    />
  )
}
const hex = (c: number[]) =>
  '#' +
  c
    .slice(0, 3)
    .map(x =>
      Math.round(Math.max(0, Math.min(1, x)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export function Color({ v, on, label }: { v: number[]; on: (c: number[]) => void; label?: string }) {
  return (
    <label className="sw" title={label} style={{ background: hex(v) }}>
      <input
        type="color"
        aria-label={label}
        value={hex(v)}
        onChange={e => {
          const n = parseInt(e.target.value.slice(1), 16)
          on([(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255])
        }}
        onBlur={endMerge}
      />
    </label>
  )
}
export function Dial({ v, on }: { v: number; on: (v: number) => void }) {
  return (
    <span
      className="dial"
      title="Drag around to rotate"
      onPointerDown={e => {
        const b = e.currentTarget.getBoundingClientRect(),
          x = b.left + b.width / 2,
          y = b.top + b.height / 2
        let last = Math.atan2(e.clientY - y, e.clientX - x),
          acc = v
        drag(e, (_a, _b, ev) => {
          const a = Math.atan2(ev.clientY - y, ev.clientX - x)
          let d = ((a - last) * 180) / Math.PI
          if (d > 180) d -= 360
          if (d < -180) d += 360
          last = a
          acc += d
          on(ev.shiftKey ? Math.round(acc / 15) * 15 : Math.round(acc))
        })
      }}
    >
      <b style={{ transform: `rotate(${v}deg)` }} />
    </span>
  )
}
export function Pick<T extends string | number>({
  v,
  on,
  opts,
  label,
  className,
}: {
  v: T
  on: (v: T) => void
  opts: [T, string][]
  label?: string
  className?: string
}) {
  return (
    <select
      className={cx('pick', className)}
      aria-label={label}
      title={label}
      value={v}
      onChange={e => {
        on((typeof v === 'number' ? +e.target.value : e.target.value) as T)
        e.currentTarget.blur()
      }}
      onPointerDown={e => e.stopPropagation()}
    >
      {opts.map(([k, n]) => (
        <option key={k} value={k}>
          {n}
        </option>
      ))}
    </select>
  )
}

export type Item =
  { label: string; key?: string; run?: () => void; off?: boolean; check?: boolean; sub?: Item[] } | '-' | null | false | undefined
function Menu({
  items,
  x,
  y,
  close,
  min,
  left,
}: {
  items: Item[]
  x: number
  y: number
  close: () => void
  min?: number
  /** where the menu this one opens from begins, to open on its other side when there's no room */ left?: number
}) {
  const ref = useRef<HTMLDivElement>(null),
    [pos, setPos] = useState({ x, y }),
    [sub, setSub] = useState<{ i: number; x: number; y: number; left: number } | null>(null)
  useLayoutEffect(() => {
    const b = ref.current!.getBoundingClientRect()
    setPos({
      x:
        left !== undefined && x + b.width > innerWidth - 4 && left - b.width > 0
          ? left - b.width + 3
          : Math.max(4, Math.min(x, innerWidth - b.width - 4)),
      y: Math.max(4, Math.min(y, innerHeight - b.height - 4)),
    })
  }, [x, y, items.length])
  return createPortal(
    <div className="menu" role="menu" ref={ref} style={{ left: pos.x, top: pos.y, minWidth: min }} onContextMenu={e => e.preventDefault()}>
      {items.map((m, i) =>
        !m ? null : m === '-' ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={m.off}
            className={cx(sub?.i === i && 'on')}
            onPointerEnter={e => {
              const b = e.currentTarget.getBoundingClientRect()
              setSub(m.sub ? { i, x: b.right - 3, y: b.top - 5, left: b.left } : null)
            }}
            onClick={() => {
              if (m.sub) return
              close()
              m.run?.()
            }}
          >
            <span className="ck">{m.check && <Check size={12} />}</span>
            <span>{m.label}</span>
            {m.sub ? <ChevronRight size={12} /> : <kbd>{m.key}</kbd>}
          </button>
        ),
      )}
      {sub && items[sub.i] && <Menu items={(items[sub.i] as any).sub} x={sub.x} y={sub.y} left={sub.left} close={close} />}
    </div>,
    document.body,
  )
}
/** Right-click and dropdown menus. One is open at a time. */
let openMenu: ((m: { items: Item[]; x: number; y: number; min?: number } | null) => void) | null = null
export const popup = (items: Item[], x: number, y: number, min?: number) => openMenu?.({ items, x, y, min })
export function MenuHost() {
  const [m, setM] = useState<{ items: Item[]; x: number; y: number; min?: number } | null>(null)
  openMenu = setM
  useEffect(() => {
    if (!m) return
    const d = (e: PointerEvent) => {
        if (!(e.target as Element).closest?.('.menu')) setM(null)
      },
      k = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          setM(null)
        }
      }
    addEventListener('pointerdown', d, true)
    addEventListener('keydown', k, true)
    addEventListener('blur', () => setM(null), { once: true })
    return () => {
      removeEventListener('pointerdown', d, true)
      removeEventListener('keydown', k, true)
    }
  }, [m])
  return m && <Menu {...m} close={() => setM(null)} />
}
export function Modal({
  title,
  children,
  close,
  foot,
  wide,
}: {
  title: string
  children: ReactNode
  close: () => void
  foot?: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    ;(el.querySelector<HTMLElement>('[autofocus],input,select,button.pri') ?? el).focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [])
  return (
    <div
      className="veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className={cx('modal', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <h2>{title}</h2>
        <div className="mb">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}
/** How long ago, in as few letters as possible. */
export const ago = (iso: string) => {
  const d = new Date(iso),
    s = (Date.now() - +d) / 1000
  return s < 60
    ? 'now'
    : s < 3600
      ? `${Math.floor(s / 60)}m`
      : s < 86400
        ? `${Math.floor(s / 3600)}h`
        : s < 604800
          ? d.toLocaleDateString(undefined, { weekday: 'short' })
          : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
