import { loadOrt } from './cutout'

/**
 * Finds faces on the device: YuNet (MIT, 0.2 MB) on the same runtime as the background remover.
 * It looks at a small copy of the picture, so it's quick on phones too.
 */
export interface Face {
  x: number
  y: number
  w: number
  h: number
  score: number
  /** right eye, left eye, nose, right and left corner of the mouth, as seen in the picture */ pts: [number, number][]
}
type S = import('onnxruntime-web/wasm').InferenceSession
let loading: Promise<{ ort: typeof import('onnxruntime-web/wasm'); s: S }> | null = null
const load = () =>
  (loading ??= (async () => {
    const { ort, base } = await loadOrt()
    return {
      ort,
      s: await ort.InferenceSession.create(base + 'faces.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }),
    }
  })().catch(e => {
    loading = null
    throw new Error('Face tracking couldn’t start: ' + (e instanceof Error ? e.message : String(e)))
  }))

/** Faces in a picture, strongest first, in the picture's own pixels. */
export async function findFaces(x: OffscreenCanvasRenderingContext2D, w: number, h: number, least = 0.6): Promise<Face[]> {
  const { ort, s } = await load(),
    W = Math.ceil(w / 32) * 32,
    H = Math.ceil(h / 32) * 32,
    px = x.getImageData(0, 0, w, h).data,
    n = W * H,
    t = new Float32Array(3 * n)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const p = (j * w + i) * 4,
        q = j * W + i
      t[q] = px[p + 2]
      t[n + q] = px[p + 1]
      t[2 * n + q] = px[p]
    } // blue, green, red, 0 to 255
  const r = await s.run({ input: new ort.Tensor('float32', t, [1, 3, H, W]) }),
    out: Face[] = []
  for (const st of [8, 16, 32]) {
    const cols = W / st,
      cls = r['cls_' + st].data as Float32Array,
      obj = r['obj_' + st].data as Float32Array,
      box = r['bbox_' + st].data as Float32Array,
      kps = r['kps_' + st].data as Float32Array
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.max(0, Math.min(1, cls[i])) * Math.max(0, Math.min(1, obj[i])))
      if (score < least) continue
      const c = i % cols,
        y = Math.floor(i / cols),
        bw = Math.exp(box[i * 4 + 2]) * st,
        bh = Math.exp(box[i * 4 + 3]) * st,
        cx = (c + box[i * 4]) * st,
        cy = (y + box[i * 4 + 1]) * st
      out.push({
        x: cx - bw / 2,
        y: cy - bh / 2,
        w: bw,
        h: bh,
        score,
        pts: [0, 1, 2, 3, 4].map(k => [(c + kps[i * 10 + k * 2]) * st, (y + kps[i * 10 + k * 2 + 1]) * st]),
      })
    }
  }
  return calm(out)
}
const over = (a: Face, b: Face) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
    i = w > 0 && h > 0 ? w * h : 0
  return i / (a.w * a.h + b.w * b.h - i)
}
/** The model answers several times for one face: keep the best answer of each. */
function calm(l: Face[]): Face[] {
  const out: Face[] = []
  for (const f of [...l].sort((a, b) => b.score - a.score)) if (!out.some(o => over(o, f) > 0.3)) out.push(f)
  return out
}
