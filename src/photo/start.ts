import { set } from '../ui/store'

/** Ways into the photo editor from the home screens. */
/** The photo editor's own start page: open a picture, begin with an empty page, or go on with a recent one. */
export const startPhoto = () => set({ view: 'photo' })
export async function openPhoto(id: string) {
  const { openSaved } = await import('./io/files')
  await openSaved(id)
  set({ view: 'photo' })
}
