import { create } from 'zustand'
import { getData, setData } from '../ui/platform'

/** Which AI service the person's key belongs to. */
export type AIProvider = 'gemini' | 'openai'

export interface AIKey { provider: AIProvider; key: string; model: string }

export const DEFAULT_MODEL: Record<AIProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
}
export const PROVIDER_NAME: Record<AIProvider, string> = { gemini: 'Google Gemini', openai: 'OpenAI' }
/** Where a person makes a key. Gemini's has a free tier that needs no card. */
export const KEY_PAGE: Record<AIProvider, string> = {
  gemini: 'https://aistudio.google.com/apikey',
  openai: 'https://platform.openai.com/api-keys',
}

interface AIState { provider: AIProvider; key: string; model: string; ready: boolean }
export const useAI = create<AIState>(() => ({ provider: 'gemini', key: '', model: DEFAULT_MODEL.gemini, ready: false }))

/**
 * The key lives only on this device, in the same private store the app keeps
 * settings in. It is never put in a project, sent to the other people in a
 * shared project, or uploaded anywhere but straight to the AI service itself.
 */
const SLOT = 'ai-key'

export async function loadAIKey() {
  const saved = await getData<AIKey | null>(SLOT, null)
  if (saved && (saved.provider === 'gemini' || saved.provider === 'openai')) {
    useAI.setState({ provider: saved.provider, key: saved.key || '', model: saved.model || DEFAULT_MODEL[saved.provider], ready: true })
  } else useAI.setState({ ready: true })
}

export async function saveAIKey(provider: AIProvider, key: string, model?: string) {
  const m = model?.trim() || DEFAULT_MODEL[provider]
  useAI.setState({ provider, key: key.trim(), model: m })
  await setData(SLOT, key.trim() ? { provider, key: key.trim(), model: m } : null)
}

export async function forgetAIKey() {
  useAI.setState({ key: '' })
  await setData(SLOT, null)
}

export const hasKey = () => !!useAI.getState().key
export const currentKey = (): AIKey => { const s = useAI.getState(); return { provider: s.provider, key: s.key, model: s.model } }
