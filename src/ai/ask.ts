import { ASK, readJSON } from '../../worker/prompts.js'
import { callAI, refreshCredits } from './builtin'
import { currentKey, type AIKey } from './key'

type In<K extends keyof typeof ASK> = Parameters<(typeof ASK)[K]['prompt']>[0]
type Out<K extends keyof typeof ASK> = ReturnType<(typeof ASK)[K]['read']>
/** Ask the AI the person picked for something small, like a first line or a list of edits. One credit with the built-in one. */
export async function ask<K extends Exclude<keyof typeof ASK, 'clips'>>(kind: K, b: In<K>, k = currentKey()): Promise<Out<K>> {
  if (k.provider === 'builtin') { const r = await callAI<{ out: Out<K> }>('/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, ...b }) }); void refreshCredits(); return r.out }
  return ASK[kind].read(await own(k, ASK[kind] as any, b)) as Out<K>
}
/** The same questions, sent straight to the person's own AI. */
export async function own(k: AIKey, q: { system: string; schema: object; prompt(b: any): string }, b: unknown): Promise<unknown> {
  if (!k.key) throw new Error('Add your AI key first.')
  const prompt = q.prompt(b), oa = k.provider === 'openai'
  const r = oa ? await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${k.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: k.model, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: `${q.system} The JSON has to fit this schema: ${JSON.stringify(q.schema)}` }, { role: 'user', content: prompt }] }) })
    : await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(k.model)}:generateContent?key=${k.key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: q.system }] }, contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: q.schema } }) })
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error?.message || `The AI had a problem (${r.status}).`)
  const out = readJSON(oa ? j?.choices?.[0]?.message?.content : j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('')); if (!out) throw new Error('The AI gave an answer that couldn’t be read. Try again.'); return out
}
