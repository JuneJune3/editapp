import { create } from 'zustand'
import { getData, setData } from '../ui/platform'
import { me } from '../cloud/supa'

/**
 * Which AI does the work. 'builtin' is EditApp's own free AI (daily credits, needs sign-in, no key);
 * the others use the person's own key for that service.
 */
export type AIProvider = 'builtin' | 'gemini' | 'openai'

export interface AIKey { provider: AIProvider; key: string; model: string }

export const DEFAULT_MODEL: Record<AIProvider, string> = {
  builtin: 'EditApp AI',
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
}
export const PROVIDER_NAME: Record<AIProvider, string> = { builtin: 'EditApp AI', gemini: 'Google Gemini', openai: 'OpenAI' }
/** Where a person makes a key. Gemini's has a free tier that needs no card. */
export const KEY_PAGE: Record<Exclude<AIProvider, 'builtin'>, string> = {
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
}

interface AIState { provider: AIProvider; key: string; model: string; ready: boolean }
export const useAI = create<AIState>(() => ({ provider: 'builtin', key: '', model: DEFAULT_MODEL.builtin, ready: false }))

/**
 * The key lives only on this device, in the same private store the app keeps
 * settings in. It is never put in a project, sent to the other people in a
 * shared project, or uploaded anywhere but straight to the AI service itself.
 */
const SLOT = 'ai-key'
const ok = (p: unknown): p is AIProvider => p === 'builtin' || p === 'gemini' || p === 'openai'

export async function loadAIKey() {
  const saved = await getData<AIKey | null>(SLOT, null)
  if (saved && ok(saved.provider)) useAI.setState({ provider: saved.provider, key: saved.key || '', model: saved.model || DEFAULT_MODEL[saved.provider], ready: true })
  else useAI.setState({ ready: true })
}

export async function saveAIKey(provider: AIProvider, key: string, model?: string) {
  const k = provider === 'builtin' ? '' : key.trim(), m = provider === 'builtin' ? DEFAULT_MODEL.builtin : model?.trim() || DEFAULT_MODEL[provider]
  useAI.setState({ provider, key: k, model: m })
  await setData(SLOT, { provider, key: k, model: m })
}

export async function forgetAIKey() {
  useAI.setState({ key: '', provider: 'builtin', model: DEFAULT_MODEL.builtin })
  await setData(SLOT, { provider: 'builtin', key: '', model: DEFAULT_MODEL.builtin })
}

/** True when the chosen AI can run right now: signed in for the built-in one, or a key pasted for the others. */
export const aiReady = () => { const s = useAI.getState(); return s.provider === 'builtin' ? !!me() : !!s.key }
export const hasKey = aiReady
export const currentKey = (): AIKey => { const s = useAI.getState(); return { provider: s.provider, key: s.key, model: s.model } }
