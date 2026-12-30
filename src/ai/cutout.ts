import {
  ALL_FORMATS,
  BufferTarget,
  getFirstEncodableVideoCodec,
  Input,
  Mp4OutputFormat,
  Output,
  VideoSample,
  VideoSampleSink,
  VideoSampleSource,
  BlobSource,
  CustomSource,
} from 'mediabunny'
import type { Asset, Comp, Layer } from '../core/types'
import { layerFromAsset, pr } from '../core/factory'
import { assetBlob, io } from '../engine/media'

/**
 * Background removal that runs on the device: U²-Net-p (Apache-2.0, 4.6 MB) through ONNX Runtime (MIT).
 * Both files ship in public/ai and load only the first time someone removes a background.
 * The result is a black-and-white mask video (white = subject) used as a luma matte.
 */
const S = 320
const MEAN = [0.485, 0.456, 0.406],
  STD = [0.229, 0.224, 0.225]
type Model = { ort: typeof import('onnxruntime-web/wasm'); s: import('onnxruntime-web/wasm').InferenceSession }
let loading: Promise<Model> | null = null
const base = () => new URL('./ai/', location.href).href

/** The runtime both on-device models share. */
export async function loadOrt() {
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.wasmPaths = base()
  ort.env.wasm.numThreads = (globalThis as any).crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
  return { ort, base: base() }
}
function loadModel(): Promise<Model> {
  return (loading ??= (async () => {
    const { ort } = await loadOrt()
    const s = await ort.InferenceSession.create(base() + 'u2netp.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
    return { ort, s }
  })().catch(e => {
    loading = null
    throw new Error('The background remover couldn’t start: ' + (e instanceof Error ? e.message : String(e)))
  }))
}

/** Made the first time they're needed. */
let work: { inX: OffscreenCanvasRenderingContext2D; mC: OffscreenCanvas; mX: OffscreenCanvasRenderingContext2D; mImg: ImageData } | null =
  null
const bench = () => {
  if (work) return work
  const mC = new OffscreenCanvas(S, S)
  return (work = {
    inX: new OffscreenCanvas(S, S).getContext('2d', { willReadFrequently: true })!,
    mC,
    mX: mC.getContext('2d')!,
    mImg: new ImageData(S, S),
  })
}

/** Work out the subject mask for one picture, at the model's size (white = keep). */
export async function maskOf(src: CanvasImageSource): Promise<OffscreenCanvas> {
  const { ort, s } = await loadModel(),
    { inX, mC, mX, mImg } = bench()
  inX.drawImage(src, 0, 0, S, S)
  const px = inX.getImageData(0, 0, S, S).data,
    n = S * S,
    t = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, S, S]) })
  const d = out[s.outputNames[0]].data as Float32Array
  // the model gives 0–1; a gentle curve firms up the edges without making them jagged
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(1, (d[i] - 0.08) / 0.84)) * 255
    mImg.data[i * 4] = mImg.data[i * 4 + 1] = mImg.data[i * 4 + 2] = v
    mImg.data[i * 4 + 3] = 255
  }
  mX.putImageData(mImg, 0, 0)
  return mC
}

const even = (x: number) => Math.max(2, Math.round(x / 2) * 2)
/** Size of the mask: the clip's shape, long side up to 720 (it's scaled up, edges stay soft). */
const maskSize = (w: number, h: number): [number, number] => {
  const k = Math.min(1, 720 / Math.max(w, h))
  return [even(w * k), even(h * k)]
}

function draw(x: OffscreenCanvasRenderingContext2D, src: CanvasImageSource, turn: number, w: number, h: number) {
  x.save()
  x.clearRect(0, 0, w, h)
  if (turn === 1) {
    x.translate(w, 0)
    x.rotate(Math.PI / 2)
    x.drawImage(src, 0, 0, h, w)
  } else if (turn === 2) {
    x.translate(w, h)
    x.rotate(Math.PI)
    x.drawImage(src, 0, 0, w, h)
  } else if (turn === 3) {
    x.translate(0, h)
    x.rotate(-Math.PI / 2)
    x.drawImage(src, 0, 0, h, w)
  } else x.drawImage(src, 0, 0, w, h)
  x.restore()
}

export type Progress = (done: number, total: number) => void

/** Make the mask file for a photo or a video. */
export async function makeMask(a: Asset, on: Progress, stop: () => boolean): Promise<File> {
  const [W, H] = maskSize(a.w, a.h),
    frame = new OffscreenCanvas(W, H),
    fx = frame.getContext('2d')!
  const name = a.name.replace(/\.[^.]+$/, '') + ' cutout'
  if (a.kind === 'image') {
    const b = await createImageBitmap(await assetBlob(a))
    fx.drawImage(await maskOf(b), 0, 0, W, H)
    b.close()
    on(1, 1)
    return new File([await frame.convertToBlob({ type: 'image/png' })], name + '.png', { type: 'image/png' })
  }
  const blob = io.blobs.get(a.id)
  const input = new Input({
    formats: ALL_FORMATS,
    source: blob
      ? new BlobSource(blob)
      : new CustomSource({ getSize: () => io.files!.size(a.path!), read: (s, e) => io.files!.read(a.path!, s, e), maxCacheSize: 64 << 20 }),
  })
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new Error('That clip has no picture to cut out.')
  const fps = Math.min(30, a.fps || 30),
    total = Math.max(1, Math.round(a.dur * fps))
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: W, height: H })
  if (!codec) throw new Error('This device can’t save the cutout video.')
  const target = new BufferTarget(),
    out = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const src = new VideoSampleSource({ codec, bitrate: 2_500_000, keyFrameInterval: 1 })
  out.addVideoTrack(src, { frameRate: fps })
  await out.start()
  const sink = new VideoSampleSink(track)
  // the model runs at most ~15 times a second; the frames between are blended, so motion stays smooth
  const step = fps > 20 ? 2 : 1,
    prev = new OffscreenCanvas(W, H),
    px = prev.getContext('2d')!
  let i = 0,
    next = 0,
    n = 0,
    have = false
  const emit = async () => {
    const vs = new VideoSample(frame, { timestamp: i / fps, duration: 1 / fps })
    await src.add(vs)
    vs.close()
    i++
  }
  try {
    for await (const s of sink.samples()) {
      if (stop()) {
        s.close()
        throw new Error('cancelled')
      }
      if (s.timestamp + 1e-3 < next) {
        s.close()
        continue
      } // skip the extras of high frame-rate clips
      next = (n + 1) / fps
      if (n++ % step && n < total) {
        s.close()
        continue
      } // a frame the blend will cover
      const turn = Math.round(((s as any).rotation ?? 0) / 90) % 4,
        vf = s.toVideoFrame()
      s.close()
      const m = await maskOf(vf)
      vf.close()
      const target = Math.max(i + 1, n) // frames written so far should reach n
      const cur = new OffscreenCanvas(W, H),
        cx = cur.getContext('2d')!
      draw(cx, m, turn, W, H)
      for (let j = i + 1, i0 = i; j <= target; j++) {
        const k = have ? (j - i0) / (target - i0) : 1
        fx.globalAlpha = 1
        fx.drawImage(have ? prev : cur, 0, 0)
        if (k < 1) {
          fx.globalAlpha = k
          fx.drawImage(cur, 0, 0)
          fx.globalAlpha = 1
        } else fx.drawImage(cur, 0, 0)
        await emit()
      }
      px.clearRect(0, 0, W, H)
      px.drawImage(cur, 0, 0)
      have = true
      on(Math.min(i, total), total)
      await new Promise(r => setTimeout(r))
    }
    await out.finalize()
  } catch (e) {
    await out.cancel().catch(() => {})
    throw e
  } finally {
    input.dispose()
  }
  return new File([(target as BufferTarget).buffer!], name + '.mp4', { type: 'video/mp4' })
}

/**
 * Hook a mask up to a layer: a hidden mask layer that follows the clip (parented, same timing and speed),
 * and the clip itself uses it as a luma matte. Pure on the comp.
 */
export function attachMask(c: Comp, src: Layer, srcAsset: Asset, mask: Asset): Layer {
  const m = layerFromAsset(mask, c, src.start)
  m.name = `${src.name} (cutout mask)`
  m.visible = false
  m.audio = false
  m.main = false
  m.start = src.start
  m.in = src.in
  m.out = src.out
  if (src.p.speed) m.p.speed = JSON.parse(JSON.stringify(src.p.speed))
  m.remapOn = src.remapOn
  if (src.p.remap) m.p.remap = JSON.parse(JSON.stringify(src.p.remap))
  // parented, so moving or animating the clip carries the mask with it; sized to match the clip exactly
  const pw = srcAsset.w || mask.w,
    ph = srcAsset.h || mask.h
  m.parent = src.id
  const k = (pw / mask.w) * 100 // the mask keeps the clip's shape, so one scale fits both sides
  m.p.anchor = pr([mask.w / 2, mask.h / 2, 0])
  m.p.pos = pr([pw / 2, ph / 2, 0])
  m.p.scale = pr([k, k, 100])
  m.p.rot = pr(0)
  const at = c.layers.findIndex(l => l.id === src.id)
  c.layers.splice(Math.max(0, at), 0, m)
  src.matte = { layer: m.id, mode: 'luma' }
  return m
}

/** Text behind the subject: a cut-out copy of the clip goes on top, the full clip stays underneath. */
export function subjectInFront(c: Comp, src: Layer, newId: string): Layer | null {
  if (!src.matte) return null
  const top: Layer = { ...JSON.parse(JSON.stringify(src)), id: newId, name: `${src.name} (subject in front)`, main: false }
  src.matte = undefined
  const at = c.layers.findIndex(l => l.id === src.id)
  c.layers.splice(Math.max(0, at), 0, top)
  return top
}
