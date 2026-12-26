import type { ASK } from '../../worker/prompts.js'
import { callAI, refreshCredits } from './builtin'

type In<K extends keyof typeof ASK> = Parameters<(typeof ASK)[K]['prompt']>[0]
type Out<K extends keyof typeof ASK> = ReturnType<(typeof ASK)[K]['read']>
/** Ask the AI for something small, like a first line or a list of edits. One credit. */
export async function ask<K extends Exclude<keyof typeof ASK, 'clips'>>(kind: K, b: In<K>): Promise<Out<K>> {
  const r = await callAI<{ out: Out<K> }>('/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, ...b }) }); void refreshCredits(); return r.out
}
