import { io } from '../engine/media'
/** What the desktop shell exposes (see electron/preload.cjs). Undefined in a plain browser. */
export interface Desktop {
  version: string
  size(path: string): Promise<number>
  read(path: string, start: number, end: number): Promise<Uint8Array>
  pickMedia(): Promise<string[]>
  relink(name: string): Promise<string | null>
  pathFor(f: File): Promise<string>
  openProject(path?: string): Promise<{ path: string; text: string } | null>
  saveProject(text: string, path: string | null, name: string): Promise<string | null>
  saveFile(name: string, kind: string, data: Uint8Array): Promise<string | null>
  openText(kind: string): Promise<string | null>
  writer(name: string): Promise<{ id: number; path: string } | null>
  write(id: number, data: Uint8Array, pos: number): Promise<void>
  close(id: number, ok: boolean): Promise<void>
  reveal(path: string): void
  getData(key: string): Promise<string | null>
  setData(key: string, text: string | null): Promise<void>
  link(which: string): void
  win(a: 'min' | 'max' | 'close' | 'full'): void
  onClose(f: () => void): void
  onOpen(f: (path: string) => void): void
  reallyClose(): void
  update(): Promise<string | null>
}
export const desktop: Desktop | undefined = (globalThis as any).desktop
if (desktop) io.files = { size: p => desktop.size(p), read: (p, s, e) => desktop.read(p, s, e) }

export async function getData<T>(key: string, d: T): Promise<T> {
  try { const s = desktop ? await desktop.getData(key) : localStorage.getItem('editapp:' + key); return s ? JSON.parse(s) : d } catch { return d }
}
export async function setData(key: string, v: unknown) {
  const s = v == null ? null : JSON.stringify(v)
  try { if (desktop) await desktop.setData(key, s); else s == null ? localStorage.removeItem('editapp:' + key) : localStorage.setItem('editapp:' + key, s) } catch (e) { console.warn(e) }
}
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => res([...(i.files ?? [])]); i.oncancel = () => res([]); i.click() })
}
export function download(name: string, b: Blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }
export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Untitled'
