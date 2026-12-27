import { fail, set } from '../ui/store'
import { pickFiles } from '../ui/platform'

/** Ways into the photo editor from the home screens. */
export async function startPhoto() { const { TYPES, docFrom } = await import('./io/files'); const fs = await pickFiles(TYPES); if (!fs.length) return; set({ busy: 'Opening' }); try { const { openDoc } = await import('./store'); for (const f of fs) openDoc(await docFrom(f)); set({ view: 'photo' }) } catch (e) { fail(e) } finally { set({ busy: null }) } }
export async function openPhoto(id: string) { const { openSaved } = await import('./io/files'); await openSaved(id); set({ view: 'photo' }) }
/** A blank page. */
export async function newPhoto() { set({ view: 'photo' }); const { pset } = await import('./store'); pset({ dlg: { k: 'new' } }) }
