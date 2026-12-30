import { useEffect, useState, type RefObject } from 'react'
import { Copy, Paintbrush, Undo2 } from 'lucide-react'
import type { Layer } from '../core/types'
import { colorAt, paintLetters, wordSpans } from '../core/textmarks'
import { rgb } from '../core/textPresets'
import { useBrand } from '../ai/brand'
import { Color, cx } from './bits'
import { isCaption, likeThis } from '../ai/captions'
import { comp, editComp, editLayers, endMerge, toast } from './store'
import './wordcolor.css'

const SOME: number[][] = [
  [1, 0.85, 0.15],
  [1, 0.42, 0.27],
  [1, 0.25, 0.3],
  [1, 0.45, 0.75],
  [0.72, 0.5, 1],
  [0.35, 0.6, 1],
  [0.35, 0.9, 1],
  [0.45, 1, 0.5],
  [1, 1, 1],
  [0.05, 0.05, 0.06],
]
type Span = [number, number]
const bare = (s: string) => s.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
/** The layer's text without the punctuation around a word, so "wow!" colors like "wow". */
const core = (s: string, a: number, b: number): Span => {
  const t = s.slice(a, b),
    x = t.search(/[\p{L}\p{N}]/u)
  if (x < 0) return [a, b]
  const y = t.length - (t.match(/[^\p{L}\p{N}]*$/u)?.[0].length ?? 0)
  return [a + x, a + y]
}

/** Give some of the words their own color: pick them out in the text box, or tap them here. */
export function WordColors({ l, box }: { l: Layer; box: RefObject<HTMLTextAreaElement | null> }) {
  const text = l.text!.text,
    marks = l.text!.marks,
    brand = useBrand(s => s.b.colors),
    words = wordSpans(text).slice(0, 80)
  const [on, setOn] = useState<Span[]>([])
  useEffect(() => {
    setOn([])
  }, [l.id, text])
  useEffect(() => {
    const look = () => {
      const t = box.current
      if (!t || document.activeElement !== t) return
      const a = t.selectionStart,
        b = t.selectionEnd
      setOn(b > a ? [[a, b]] : [])
    }
    document.addEventListener('selectionchange', look)
    box.current?.addEventListener('select', look)
    const t = box.current
    return () => {
      document.removeEventListener('selectionchange', look)
      t?.removeEventListener('select', look)
    }
  }, [l.id])
  if (!words.length) return null
  const has = (a: number, b: number) => on.some(([x, y]) => x < b && y > a),
    stay = (e: React.PointerEvent) => e.preventDefault() // the words stay picked out in the box
  const tap = (a: number, b: number) => setOn(has(a, b) ? on.filter(([x, y]) => !(x < b && y > a)) : [...on, [a, b]])
  const paint = (c: number[] | null, merge = '') =>
    editLayers(
      c ? 'Color words' : 'Remove word color',
      [l.id],
      x => {
        let m = x.text!.marks
        for (const [a, b] of on) m = paintLetters(m, a, b, c, x.text!.text.length)
        if (m?.length) x.text!.marks = m
        else delete x.text!.marks
      },
      merge,
    )
  const now = on.length ? on.map(([a, b]) => colorAt(marks, a, b)) : [],
    one = now.length && now.every(c => c && now[0] && rgb(c) === rgb(now[0])) ? now[0]! : null
  const colors = [...brand, ...SOME].filter((c, i, all) => all.findIndex(q => rgb(q) === rgb(c)) === i).slice(0, 12)
  // the same word in the other texts, such as captions
  const said = on.length === 1 ? bare(text.slice(...on[0])) : '',
    others =
      said && !/\s/.test(said) && one
        ? comp().layers.filter(x => x.id !== l.id && !x.locked && x.text && wordSpans(x.text.text).some(w => bare(w.s) === said)).length
        : 0
  const all = () => {
    editComp('Color a word everywhere', c => {
      for (const x of c.layers)
        if (x.text && !x.locked)
          for (const w of wordSpans(x.text.text))
            if (bare(w.s) === said) {
              const [a, b] = core(x.text.text, w.a, w.b)
              x.text.marks = paintLetters(x.text.marks, a, b, one, x.text.text.length)
            }
    })
    toast(`“${said}” has that color in ${others + 1} texts now.`)
  }
  return (
    <div className="wc-box" role="group" aria-label="Color some of the words">
      <p className="wc-h">
        <Paintbrush size={13} />
        {on.length ? 'Pick a color for them' : 'Color a word: select it above, or tap it here'}
      </p>
      <div className="wc-w">
        {words.map(w => {
          const c = colorAt(marks, w.a, w.b)
          return (
            <button
              key={w.a}
              type="button"
              aria-pressed={has(w.a, w.b)}
              className={cx(has(w.a, w.b) && 'wc-on')}
              style={c ? { color: rgb(c) } : undefined}
              onPointerDown={stay}
              onClick={() => tap(w.a, w.b)}
            >
              {w.s}
            </button>
          )
        })}
      </div>
      {on.length > 0 && (
        <div className="wc-c">
          {colors.map((c, i) => (
            <button
              key={i}
              type="button"
              className={cx('wc-s', one && rgb(one) === rgb(c) && 'wc-is')}
              style={{ background: rgb(c) }}
              aria-label={`Color ${i + 1}`}
              aria-pressed={!!one && rgb(one) === rgb(c)}
              onPointerDown={stay}
              onClick={() => {
                paint(c)
                endMerge()
              }}
            />
          ))}
          <Color v={one ?? [1, 1, 1]} label="Any color" on={c => paint(c, 'words' + l.id)} />
          {now.some(c => c !== null) && (
            <button type="button" className="wc-b" onPointerDown={stay} onClick={() => paint(null)}>
              <Undo2 size={13} />
              Same as the rest
            </button>
          )}
          {others > 0 && (
            <button type="button" className="wc-b" onPointerDown={stay} onClick={all}>
              Color “{said}” everywhere
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** For one of several captions: give the rest its look too. */
export function AllCaptions({ l }: { l: Layer }) {
  const n = isCaption(l) ? comp().layers.filter(x => x.id !== l.id && isCaption(x)).length : 0
  if (!n) return null
  return (
    <button
      type="button"
      className="wc-b wc-all"
      onClick={() => {
        let k = 0
        editComp('Same look for all captions', c => {
          k = likeThis(c, l.id)
        })
        toast(`${k} other ${k === 1 ? 'caption looks' : 'captions look'} like this one now.`)
      }}
    >
      <Copy size={13} />
      Same look for all captions
    </button>
  )
}
