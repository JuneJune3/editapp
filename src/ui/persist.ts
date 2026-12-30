import type { Asset, Project } from '../core/types'
import { bumpFonts } from '../engine/renderer'
import { available } from '../engine/media'
import { preview } from './playback'
import { flush, getMedia, openNew, saveLib, startLibrary } from './library'
import { desktop, download, getData, isPhone, loadNative, pickFiles, safeName, setData } from './platform'
import { edit, fail, get, loadProject, set, toast, useS } from './store'
import type { Preset } from '../core/presets'

export const FONTS = [
  'Montserrat',
  'Poppins',
  'Anton',
  'Bebas Neue',
  'Oswald',
  'Archivo Black',
  'Barlow Condensed',
  'Bangers',
  'Permanent Marker',
  'Pacifico',
  'Playfair Display',
  'Cinzel',
  'UnifrakturCook',
  'Press Start 2P',
  'VT323',
  'Space Mono',
  'Rubik Glitch',
  'Arial',
  'Impact',
  'Georgia',
  'Segoe UI',
  'Comic Sans MS',
  'Times New Roman',
  'Courier New',
  'Verdana',
  'Trebuchet MS',
]
export interface Recent {
  path: string
  name: string
  at: number
}

export function check(x: any): Project {
  if (
    !x ||
    x.format !== 1 ||
    !x.comps ||
    !x.assets ||
    !Array.isArray(x.order) ||
    !x.order.length ||
    !x.order.every((i: string) => x.comps[i]?.layers)
  )
    throw new Error('That file isn’t an EditApp project, or it was made by a newer version.')
  return x
}
export async function openProject(path?: string) {
  if (!(await confirmLeave())) return
  try {
    let text: string | null = null,
      p: string | null = null
    if (desktop) {
      const r = await desktop.openProject(path)
      if (!r) return
      text = r.text
      p = r.path
    } else {
      const [f] = await pickFiles('.editapp', false)
      if (!f) return
      text = await f.text()
    }
    let j: unknown
    try {
      j = JSON.parse(text!)
    } catch {
      throw new Error('That project file is damaged and can’t be opened.')
    }
    const proj = check(j)
    await getMedia(proj)
    if (!desktop || get().mode === 'mobile') {
      proj.id = 'p' + Date.now().toString(36)
      openNew(proj)
    } else loadProject(proj, p)
    if (p) await remember(p, get().project.name)
    void usedFonts()
    const lost = Object.values(get().project.assets).filter((a: Asset) => !available(a)).length
    if (lost) toast(`${lost} media ${lost === 1 ? 'file needs' : 'files need'} relinking in the Project panel`, true)
  } catch (e) {
    fail(e)
  }
}
export async function saveProject(as = false): Promise<boolean> {
  const s = get()
  if (s.lib && !as) {
    await saveLib()
    toast('Saved')
    return true
  }
  try {
    const path = as ? null : s.path
    if (desktop) {
      const got = await desktop.saveProject(JSON.stringify(s.project), path, safeName(s.project.name) + '.editapp')
      if (!got) return false
      // a project kept in the app stays there; the file is a copy to move or back up
      if (s.lib) {
        toast('Saved a copy as a file')
        return true
      }
      const name = got
        .split(/[\\/]/)
        .pop()!
        .replace(/\.editapp$/i, '')
      if (name !== get().project.name)
        edit('Rename', p => {
          p.name = name
        })
      set({ path: got, lib: null, saved: get().project })
      await remember(got, name)
    } else {
      download(safeName(s.project.name) + '.editapp', new Blob([JSON.stringify(s.project)], { type: 'application/json' }))
      if (!s.lib) set({ saved: s.project })
    }
    await setData('recovery', null)
    toast('Saved')
    return true
  } catch (e) {
    fail(e)
    return false
  }
}
async function remember(path: string, name: string) {
  const r = await getData<Recent[]>('recent', [])
  await setData('recent', [{ path, name, at: Date.now() }, ...r.filter(x => x.path !== path)].slice(0, 12))
}
export const dirty = () => get().view === 'edit' && !get().lib && get().project !== get().saved
let ask: ((v: 'save' | 'drop' | 'stay') => void) | null = null
export const leave = {
  open: false,
  listeners: new Set<() => void>(),
  answer(v: 'save' | 'drop' | 'stay') {
    leave.open = false
    leave.listeners.forEach(l => l())
    ask?.(v)
    ask = null
  },
}
export async function confirmLeave(): Promise<boolean> {
  if (get().lib) {
    await flush()
    return true
  }
  if (!dirty()) return true
  leave.open = true
  leave.listeners.forEach(l => l())
  const v = await new Promise<'save' | 'drop' | 'stay'>(r => {
    ask = r
  })
  if (v === 'stay') return false
  if (v === 'save') return saveProject()
  await setData('recovery', null)
  return true
}

/** Crash safety: a rolling copy of unsaved work, offered on the next start. */
let timer: ReturnType<typeof setTimeout> | undefined
function startAutosave() {
  useS.subscribe((s, p) => {
    if (s.project === p.project || s.view !== 'edit') return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (dirty()) void setData('recovery', { project: get().project, path: get().path, at: Date.now() })
    }, 2500)
  })
}
export const recovery = () => getData<{ project: Project; path: string | null; at: number } | null>('recovery', null)
export function recover(r: { project: Project; path: string | null }) {
  loadProject(check(r.project), r.path)
  set({ saved: null })
  void usedFonts()
}

export async function loadFont(family: string, weight = 700, italic = false) {
  try {
    await document.fonts.load(`${italic ? 'italic ' : ''}${weight} 40px "${family}"`)
    bumpFonts()
    preview.invalidate()
  } catch {
    /* a system font: nothing to load */
  }
}
export const usedFonts = () => fontsOf(get().project)
export async function fontsOf(p: Project) {
  for (const c of Object.values(p.comps)) for (const l of c.layers) if (l.text) await loadFont(l.text.font, l.text.weight, l.text.italic)
}
export async function addFontFile() {
  for (const f of await pickFiles('.ttf,.otf,.woff,.woff2'))
    try {
      const data = await f.arrayBuffer(),
        name = f.name.replace(/\.[^.]+$/, ''),
        face = new FontFace(name, data)
      await face.load()
      document.fonts.add(face)
      const b = new Uint8Array(data)
      let s = ''
      for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
      const all = await getData<string[]>('fonts', [])
      await setData('font-' + name, btoa(s))
      await setData('fonts', [...new Set([...all, name])])
      set(x => ({ fonts: [...new Set([...x.fonts, name])] }))
      bumpFonts()
      toast(`Added ${name}`)
    } catch {
      toast(`“${f.name}” isn’t a usable font file`, true)
    }
}
export async function boot() {
  const names = await getData<string[]>('fonts', []),
    ok: string[] = []
  for (const n of names) {
    const d = await getData<string | null>('font-' + n, null)
    if (d)
      try {
        const face = new FontFace(
          n,
          Uint8Array.from(atob(d), c => c.charCodeAt(0)),
        )
        await face.load()
        document.fonts.add(face)
        ok.push(n)
      } catch {
        /* skip a broken font */
      }
  }
  set({
    fonts: ok,
    userPresets: await getData<Preset[]>('presets', []),
    mode: await getData<'mobile' | 'pro' | null>('mode', null),
    booted: true,
    ...(isPhone ? { quality: 0.33 } : {}),
  })
  startAutosave()
  startLibrary()
  void loadNative()
}
export async function savePresets(list: Preset[]) {
  set({ userPresets: list })
  await setData('presets', list)
}
export async function exportPreset(p: Preset) {
  const text = JSON.stringify({ editappPreset: 1, preset: p }),
    name = safeName(p.name) + '.eapreset'
  if (desktop) {
    if (await desktop.saveFile(name, 'preset', new TextEncoder().encode(text)))
      toast('Preset file saved. Send it to anyone who uses EditApp.')
  } else download(name, new Blob([text]))
}
export async function importPreset() {
  try {
    const text = desktop ? await desktop.openText('preset') : await (await pickFiles('.eapreset', false))[0]?.text()
    if (!text) return
    const { FX } = await import('../core/effects'),
      j = JSON.parse(text),
      p = j.preset as Preset
    if (j.editappPreset !== 1 || !Array.isArray(p?.fx) || typeof p.name !== 'string') throw 0
    p.fx = p.fx.filter(f => FX[f.type])
    if (!p.fx.length) throw 0
    await savePresets([...get().userPresets, { ...p, id: 'u' + Date.now(), user: true, cat: 'My presets', name: p.name.slice(0, 60) }])
    toast(`Added “${p.name}” to My presets`)
  } catch {
    toast('That isn’t an EditApp preset file', true)
  }
}
