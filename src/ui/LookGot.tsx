import { create } from 'zustand'
import { Check, Type } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { doors } from '../cloud/links'
import { readLook } from '../core/lookLink'
import type { TextPreset } from '../core/textPresets'
import { addLook } from './looks'
import { FONTS, loadFont } from './persist'
import { comp, get, toast, useS } from './store'
import { applyTextPreset, Tile } from './textfx'

/** What opens when someone sends you a text look. */
const ui = create<{ p: TextPreset | null }>(() => ({ p: null })),
  shut = () => ui.setState({ p: null })
doors.look = id => {
  const p = readLook(id, FONTS)
  if (!p) return toast('That text look can’t be read. Ask for the link again.', true)
  void loadFont(p.font, p.weight, false)
  ui.setState({ p })
}
export function LookGot() {
  const p = ui(s => s.p),
    sel = useS(s => s.sel),
    view = useS(s => s.view)
  if (!p) return null
  const on = view === 'edit' ? comp().layers.find(l => sel.includes(l.id) && l.type === 'text') : undefined
  return (
    <Sheet
      title={p.name}
      onClose={shut}
      foot={
        <>
          {on && (
            <button
              className="c-b"
              onClick={() => {
                applyTextPreset(addLook(p), on.id)
                shut()
              }}
            >
              <Type size={15} />
              Use it on “{(on.text?.text ?? '').slice(0, 14)}”
            </button>
          )}
          <button
            className="c-b pri"
            onClick={() => {
              addLook(p)
              shut()
              toast(get().view === 'edit' ? 'It’s in the looks menu, under Yours.' : 'Kept. Find it under Text, Looks, Yours.')
            }}
          >
            <Check size={15} />
            Keep it
          </button>
        </>
      }
    >
      <div className="tp-got">
        <Tile p={{ ...p, sample: 'Aa Bb' }} active={false} onPick={() => {}} />
        <p className="c-note">Someone sent you this text look. Keep it, and use it on your own words.</p>
      </div>
    </Sheet>
  )
}
