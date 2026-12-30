import { desktop, download, isIOS, native } from './platform'

/** Put a finished file where this device keeps videos: a folder you pick on a computer, the gallery on a phone. */
export async function saveVideo(name: string, b: Blob): Promise<{ uri?: string; path?: string }> {
  const S = 3 << 19,
    part = async (i: number) => new Uint8Array(await b.slice(i, i + S).arrayBuffer())
  if (desktop) {
    const w = await desktop.writer(name)
    if (!w) return {}
    try {
      for (let i = 0; i < b.size; i += S) await desktop.write(w.id, await part(i), i)
      await desktop.close(w.id, true)
      return { path: w.path }
    } catch (e) {
      await desktop.close(w.id, false)
      throw e
    }
  }
  if (!native) return {}
  const { id } = await native.save({ name, mime: b.type || 'video/mp4' })
  try {
    for (let i = 0; i < b.size; i += S) {
      const x = await part(i)
      let s = ''
      for (let j = 0; j < x.length; j += 8192) s += String.fromCharCode(...x.subarray(j, j + 8192))
      await native.write({ id, data: btoa(s) })
    }
    return { uri: (await native.finish({ id, ok: true })).uri }
  } catch (e) {
    await native.finish({ id, ok: false })
    throw e
  }
}
/** Give someone a finished file, whatever it is: the save window on a computer, Downloads on Android, the share sheet on an iPhone, a download in a browser. Says where it went, or nothing if they changed their mind. */
export async function keepFile(name: string, b: Blob): Promise<string | undefined> {
  if (desktop || native) {
    const r = await saveVideo(name, b)
    return r.path ?? (r.uri ? (/^(video|image)/.test(b.type) ? 'your gallery' : 'Downloads › EditApp') : undefined)
  }
  const f = new File([b], name, { type: b.type })
  if (isIOS && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f] })
      return 'the place you picked'
    } catch {
      return
    }
  }
  download(name, b)
  return 'your downloads'
}
