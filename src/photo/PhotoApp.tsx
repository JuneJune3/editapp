import { useEffect, useState } from 'react'
import { toast, useS } from '../ui/store'
import { usedFonts } from '../ui/persist'
import { autosave, flush, loadOwn, rememberTools } from './io/keep'
import { Phone } from './ui/kit'
import { ps, pset, watch } from './store'
import { unload, settle } from './engine'
import { Desktop } from './ui/Desktop'
import { backTo, PhotoPhone } from './mobile/PhotoPhone'
import { isNative } from '../ui/platform'
import { togglePanel } from './ui/menus'
import * as O from './ops'
import './photo.css'

/** The photo editor. Which layout shows follows the app's own setting. */
let ready: Promise<void> | null = null
export default function PhotoApp() {
  const mode = useS(s => s.mode),
    [ok, setOk] = useState(false)
  // a clicked button doesn't keep the keyboard: Space and Enter belong to the picture
  useEffect(() => {
    const f = (e: MouseEvent) => {
      const a = document.activeElement
      if (e.detail && a instanceof HTMLElement && a.closest('.pho') && a.matches('button,input[type=range],input[type=checkbox]')) a.blur()
    }
    addEventListener('click', f)
    return () => removeEventListener('click', f)
  }, [])
  useEffect(() => {
    let live = true
    watch.toast = (t, bad) => toast(t, bad)
    O.adjustAdded.f = () => togglePanel('properties', true)
    void (ready ??= loadOwn().catch(console.warn) as Promise<void>).then(() => {
      if (live) setOk(true)
    })
    void usedFonts()
    const a = autosave(),
      b = rememberTools()
    let c: { remove(): void } | null = null
    if (isNative)
      void import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('backButton', () => {
            if (document.querySelector('.menu'))
              return void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
            backTo.f?.()
          }),
        )
        .then(h => {
          if (live) c = h
          else void h.remove()
        })
    return () => {
      live = false
      a()
      b()
      c?.remove()
      void flush().then(() => {
        if (!document.querySelector('.pho')) unload()
      })
    }
  }, [])
  if (!ok) return <div className="pho" />
  return <Phone.Provider value={mode !== 'pro'}>{mode === 'pro' ? <Desktop /> : <PhotoPhone />}</Phone.Provider>
}
/** For tests and for the console. */
Object.assign(globalThis as any, {
  photo: {
    ps,
    pset,
    O,
    settle,
    all: () =>
      Promise.all([
        import('./tools'),
        import('./bend'),
        import('./engine'),
        import('./paintops'),
        import('./actions'),
        import('./refine'),
        import('./liquify'),
        import('./store'),
        import('./typing'),
        import('./io/files'),
        import('./io/keep'),
      ]).then(([tools, bend, engine, paint, actions, refine, liquify, store, typing, files, keep]) => ({
        tools,
        bend,
        engine,
        paint,
        actions,
        refine,
        liquify,
        store,
        typing,
        files,
        keep,
      })),
  },
})
