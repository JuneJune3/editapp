import { create } from 'zustand'
import { supa } from '../cloud/supa'
import { askPlus } from '../plus/gate'

/** EditApp's own AI service (a Cloudflare Worker on Workers AI). */
export const AI_URL = 'https://editapp-ai.junejuneeditz.workers.dev'

/** Today's credits: a daily allowance that refills and comes with Plus, and credits earned from templates. */
export interface Credits {
  daily: number
  earned: number
  per_day: number
}
export const useCredits = create<{ c: Credits | null }>(() => ({ c: null }))

export async function refreshCredits() {
  const { data, error } = await supa().rpc('my_credits')
  if (!error && Array.isArray(data) && data[0]) useCredits.setState({ c: data[0] as Credits })
}

export async function aiToken(): Promise<string> {
  const { data } = await supa().auth.getSession()
  const t = data.session?.access_token
  if (!t) throw new Error('Sign in to use the AI.')
  return t
}

/** Call the built-in AI; turns its error messages into readable ones. */
export async function callAI<T>(path: string, init: RequestInit): Promise<T> {
  const t = await aiToken()
  let r: Response
  try {
    r = await fetch(AI_URL + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } })
  } catch {
    throw new Error('Couldn’t reach EditApp AI. Check your internet connection.')
  }
  const j = await r.json().catch(() => null)
  // the server decides who may use the AI, whatever the app thinks
  if (r.status === 402 && /part of EditApp Plus/.test(j?.error)) askPlus({ what: 'AI', name: 'The AI' })
  if (!r.ok) throw new Error(j?.error || `EditApp AI had a problem (${r.status}).`)
  return j as T
}
