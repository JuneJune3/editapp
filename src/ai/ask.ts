import type { ASK } from '../../worker/prompts.js'
import { callAI, refreshCredits } from './builtin'
import { moments, openers, understand } from './local/think'
import { onDevice } from './local/use'

type In<K extends keyof typeof ASK> = Parameters<(typeof ASK)[K]['prompt']>[0]
type Out<K extends keyof typeof ASK> = ReturnType<(typeof ASK)[K]['read']>
/** Ask the AI for something small, like a first line or a list of edits. One credit, or none when this device works it out by itself. */
export async function ask<K extends Exclude<keyof typeof ASK, 'clips'>>(kind: K, b: In<K>): Promise<Out<K>> {
  if (onDevice()) {
    const q = b as Record<string, any>
    return (
      kind === 'edit' ? understand(q.ask, q.now) : kind === 'hook' ? openers(String(q.text)) : moments(String(q.transcript), q.every ?? 5)
    ) as Out<K>
  }
  const r = await callAI<{ out: Out<K> }>('/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, ...b }),
  })
  void refreshCredits()
  return r.out
}
