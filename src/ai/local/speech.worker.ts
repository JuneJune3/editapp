import type * as Ort from 'onnxruntime-web/wasm'
import { hear, type Brain, type Info } from './hear'

/** The speech model, away from the page so nothing freezes while it listens. */
let brain: Brain | null = null
const send = (m: unknown) => (self as unknown as Worker).postMessage(m)
async function start(parts: Blob, sizes: number[], info: Info, base: string, threads: number) {
  const ort = (await import('onnxruntime-web/wasm')) as typeof Ort
  ort.env.wasm.wasmPaths = base
  ort.env.wasm.numThreads = threads
  let at = 0
  const cut = async (i: number) => {
      at = sizes.slice(0, i).reduce((a, b) => a + b, 0)
      return new Uint8Array(await parts.slice(at, at + sizes[i]).arrayBuffer())
    },
    o: Ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
  const enc = await ort.InferenceSession.create(await cut(0), o),
    dec = await ort.InferenceSession.create(await cut(1), o),
    mel = new Float32Array((await cut(2)).buffer),
    raw = await cut(3),
    words: Uint8Array[] = []
  for (let i = 0; i < raw.length;) {
    const n = raw[i++]
    words.push(raw.subarray(i, (i += n)))
  }
  type H = { k: Ort.Tensor; v: Ort.Tensor; a?: Ort.Tensor; b?: Ort.Tensor }
  const D = [info.layers, 1, 448, info.state],
    size = D.reduce((a, b) => a * b, 1)
  brain = {
    info,
    mel,
    words,
    async listen(m) {
      const r = await enc.run({ mel: new ort.Tensor('float32', m, [1, 80, 3000]) })
      return { k: r.n_layer_cross_k, v: r.n_layer_cross_v } satisfies H
    },
    async next(x, tokens, pos) {
      const h = x as H
      if (!pos) {
        h.a = new ort.Tensor('float32', new Float32Array(size), D)
        h.b = new ort.Tensor('float32', new Float32Array(size), D)
      }
      const r = await dec.run({
        tokens: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
        in_n_layer_self_k_cache: h.a!,
        in_n_layer_self_v_cache: h.b!,
        n_layer_cross_k: h.k,
        n_layer_cross_v: h.v,
        offset: new ort.Tensor('int64', BigInt64Array.of(BigInt(pos)), [1]),
      })
      h.a = r.out_n_layer_self_k_cache
      h.b = r.out_n_layer_self_v_cache
      const n = tokens.length - 1,
        L = r.logits,
        V = L.dims[2],
        q = r.heard,
        C = q.dims[2]
      return { odds: (L.data as Float32Array).slice(n * V, (n + 1) * V), heard: (q.data as Float32Array).slice(n * C, (n + 1) * C) }
    },
    done(x) {
      const h = x as H
      for (const t of [h.k, h.v, h.a, h.b]) t?.dispose()
    },
  }
}
self.onmessage = async (e: MessageEvent) => {
  const { id, do: what } = e.data
  try {
    if (what === 'start') {
      await start(e.data.parts, e.data.sizes, e.data.info, e.data.base, e.data.threads)
      return send({ id, ok: true })
    }
    send({ id, ok: await hear(brain!, e.data.x as Float32Array, e.data.lang ?? null, !!e.data.last) })
  } catch (err) {
    send({ id, err: err instanceof Error ? err.message : String(err) })
  }
}
