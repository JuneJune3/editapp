import { create } from 'zustand'
import type { Asset } from '../../core/types'
import { online } from '../../cloud/net'
import { desktop, isNative, isPhone } from '../../ui/platform'
import { PACK_BOX } from '../../account/packs'
import type { Seg } from '../words'
import { extractPcm } from '../wav'
import META from '../../../scripts/speech/pieces.json'
import type { Info } from './hear'

/**
 * The speech model for when there's no connection. It's a download of its own (81 MB), kept on this device until it's removed.
 * Every piece is checked against its fingerprint before it's used, wherever it came from.
 */
const pieces = META.pieces as [string, number, string][],
  total = pieces.reduce((n, p) => n + p[1], 0),
  BOX = 'speech-' + pieces[0][2].slice(0, 8)
/** The web app doesn't carry what runs the model, so that comes along. It's shared with the background remover, in its cache. */
declare const __PACK__: { cache: string; files: [string, number][] }
const RUN = desktop || isNative ? [] : __PACK__.files.filter(f => f[0].startsWith('ort-')),
  all = total + RUN.reduce((n, f) => n + f[1], 0),
  here = (f: string) => new URL('./ai/' + f, location.href).href
export const SPEECH_MB = Math.round(all / 1e6)
const FROM = ['https://editapp.pages.dev/speech/', 'https://raw.githubusercontent.com/JuneJune3/editapp/speech/']
export const useSpeech = create<{ state: 'ask' | 'none' | 'get' | 'have'; done: number }>(() => ({ state: 'ask', done: 0 }))
const key = (f: string) => 'https://editapp.pages.dev/speech/' + f

export async function speechReady(): Promise<boolean> {
  if (useSpeech.getState().state === 'get') return false
  let have = false
  try {
    if (await caches.has(BOX)) {
      const c = await caches.open(BOX)
      have = (await Promise.all(pieces.map(p => c.match(key(p[0]))))).every(Boolean)
      if (have && RUN.length) {
        const r = await caches.open(PACK_BOX)
        have = (await Promise.all(RUN.map(f => r.match(here(f[0]))))).every(Boolean)
      }
    }
  } catch {
    /* private windows */
  }
  useSpeech.setState({ state: have ? 'have' : 'none' })
  return have
}
const print = async (b: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join('')
async function piece([f, size, sum]: [string, number, string], on: (n: number) => void): Promise<ArrayBuffer> {
  let why: unknown
  for (const at of FROM)
    try {
      const r = await fetch(at + f)
      if (!r.ok || !r.body) throw new Error('missing')
      const out = new Uint8Array(size),
        rd = r.body.getReader()
      let n = 0
      for (;;) {
        const { done, value } = await rd.read()
        if (done) break
        if (n + value.length > size) throw new Error('wrong')
        out.set(value, n)
        n += value.length
        on(n)
      }
      if (n !== size || (await print(out.buffer)) !== sum) throw new Error('wrong')
      return out.buffer
    } catch (e) {
      why = e
      on(0)
    }
  console.warn('speech', why)
  throw new Error(online() ? 'The download stopped. Try again.' : 'You’re offline. Get this when you have a connection.')
}
let running: Promise<void> | null = null
/** Gets the model. Pieces that are already here are kept, so it goes on where it stopped. */
export const getSpeech = () =>
  (running ??= (async () => {
    if (!('caches' in globalThis)) throw new Error('This browser can’t keep downloads.')
    useSpeech.setState({ state: 'get', done: 0 })
    let got = 0
    try {
      for (const k of await caches.keys()) if (k.startsWith('speech-') && k !== BOX) await caches.delete(k)
      const c = await caches.open(BOX)
      for (const p of pieces) {
        if (!(await c.match(key(p[0]))))
          await c.put(key(p[0]), new Response(await piece(p, n => useSpeech.setState({ done: (got + n) / all }))))
        got += p[1]
        useSpeech.setState({ done: got / all })
      }
      if (RUN.length) {
        const r = await caches.open(PACK_BOX)
        for (const [f, n] of RUN) {
          if (!(await r.match(here(f)))) {
            const x = await fetch(here(f), { cache: 'reload' })
            if (!x.ok) throw new Error('The download stopped. Try again.')
            await r.put(here(f), x)
          }
          got += n
          useSpeech.setState({ done: got / all })
        }
      }
      useSpeech.setState({ state: 'have', done: 1 })
      void navigator.storage?.persist?.().catch(() => {})
    } catch (e) {
      useSpeech.setState({ state: 'none', done: 0 })
      throw e instanceof TypeError
        ? new Error('The download stopped. Check your connection and try again.')
        : (e as Error).name === 'QuotaExceededError'
          ? new Error('There isn’t enough room on this device.')
          : e
    }
  })().finally(() => {
    running = null
  }))
export async function dropSpeech() {
  sleep()
  await caches.delete(BOX)
  useSpeech.setState({ state: 'none', done: 0 })
}

let w: Worker | null = null,
  up: Promise<void> | null = null,
  id = 0,
  idle = 0
const waiting = new Map<number, { ok(v: any): void; no(e: Error): void }>()
/** Gives the memory back. It takes a few hundred MB while it works. */
function sleep() {
  clearTimeout(idle)
  w?.terminate()
  w = null
  up = null
  for (const q of waiting.values()) q.no(new Error('Listening stopped.'))
  waiting.clear()
}
function job<T>(m: object, t: Transferable[] = []): Promise<T> {
  const n = ++id
  return new Promise((ok, no) => {
    waiting.set(n, { ok, no })
    w!.postMessage({ id: n, ...m }, t)
  })
}
const wake = () =>
  (up ??= (async () => {
    const c = await caches.open(BOX),
      parts = await Promise.all(pieces.map(async p => (await c.match(key(p[0])))?.blob()))
    if (parts.some((b, i) => b?.size !== pieces[i][1])) {
      await dropSpeech()
      throw new Error('The offline AI needs to be downloaded again, in Settings.')
    }
    w = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = e => {
      const q = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.err) q?.no(new Error(e.data.err))
      else q?.ok(e.data.ok)
    }
    w.onerror = () => sleep()
    const { parts: sizes, layers, state, langs, quiet } = META,
      info: Info = { layers, state, langs, quiet }
    await job({
      do: 'start',
      parts: new Blob(parts as Blob[]),
      sizes,
      info,
      base: new URL('./ai/', location.href).href,
      threads: globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1,
    })
  })().catch(e => {
    sleep()
    throw /download|room/.test(e.message)
      ? e
      : new Error(
          isPhone
            ? 'This phone doesn’t have enough free memory for the offline AI. Close other apps and try again.'
            : 'The offline AI couldn’t start.',
        )
  }))

/** What's said between two times, worked out on this device. */
export async function hearHere(a: Asset, on: (t: string) => void, [from, to]: [number, number]): Promise<Seg[]> {
  if (!w && !(await speechReady()))
    throw new Error(
      useSpeech.getState().state === 'get'
        ? 'The offline AI is still downloading.'
        : online()
          ? 'Get the offline AI first, in Settings.'
          : 'You’re offline, and the offline AI isn’t on this device yet. Get it in Settings when you have a connection.',
    )
  on('Getting ready…')
  await wake()
  clearTimeout(idle)
  const out: Seg[] = []
  let at = from,
    lang: string | null = null
  try {
    while (at < to - 0.3) {
      on(to - from > 35 ? `Listening… ${Math.round(((at - from) / (to - from)) * 100)}%` : 'Listening…')
      const end = Math.min(to, at + 30),
        x = await extractPcm(a, at, end),
        r: { segs: Seg[]; next: number; lang: string | null } = await job({ do: 'hear', x, lang, last: end >= to }, [
          x.buffer as ArrayBuffer,
        ])
      lang = r.lang
      for (const s of r.segs)
        out.push({
          start: s.start + at,
          end: Math.min(to, s.end + at),
          text: s.text,
          words: s.words?.map(q => ({ ...q, start: q.start + at, end: q.end + at })),
        })
      at += Math.max(1, r.next)
    }
  } finally {
    idle = window.setTimeout(sleep, 45000)
  }
  return out
}
