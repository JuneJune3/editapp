/** Short films that stand in for people's own clips in the template previews: our own rendered scenes (scripts/plates), with a slow camera. */
import { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } from 'mediabunny'
/** How a clip is shaped: like a phone held up, like a photo, or lying down. The last one uses the square scenes. */
export const SHAPES = { tall: [612, 1088, '-p'], photo: [720, 960, '-p'], wide: [1080, 720, ''] } as const
export const shapeFor = (w: number, h: number): keyof typeof SHAPES => w / h < .66 ? 'tall' : w / h < 1.05 ? 'photo' : 'wide'
/** Scene: which plate, where the interesting part is (0 to 1), and how the camera moves: closer, sideways, up. */
type Shot = [plate: string, x: number, y: number, zoom: number, dx: number, dy: number]
export const SCENES: Record<string, Shot> = {
  sunset: ['ocean', .5, .55, .1, 0, -.03], beach: ['peaks', .5, .5, .06, .05, 0], city: ['city', .5, .45, .09, 0, .03], forest: ['forest', .5, .45, .12, 0, 0], drive: ['drive', .5, .6, .1, .06, 0], night: ['nightcar', .5, .62, .12, -.05, 0],
  hoops: ['hoops', .5, .45, .12, 0, .05], concert: ['concert', .5, .5, .14, .02, 0], coffee: ['coffee', .5, .5, .08, 0, .03], snow: ['snow', .5, .5, .1, 0, 0], balloons: ['balloons', .5, .5, .06, .02, -.06], skate: ['skate', .5, .6, .1, .07, 0], headphones: ['headphones', .5, .5, .08, 0, .02], room1: ['room1', .5, .5, .05, .02, 0], room2: ['room2', .5, .5, .05, .02, 0],
}
/** One of them as a short clip and as a picture. */
export async function film(n: string, shape: keyof typeof SHAPES = 'photo'): Promise<{ clip: Blob; still: Blob }> {
  const [W, H, kind] = SHAPES[shape], [plate, fx, fy, zoom, dx, dy] = SCENES[n], im = await createImageBitmap(await (await fetch(`/scripts/plates/${plate}${kind}.jpg`)).blob()), cv = new OffscreenCanvas(W, H), x = cv.getContext('2d')!, codec = (await getFirstEncodableVideoCodec(['avc', 'vp9'], { width: W, height: H, bitrate: 8e6 }))!, target = new BufferTarget(), out = new Output({ format: new Mp4OutputFormat(), target }), src = new CanvasSource(cv, { codec, bitrate: 8e6, keyFrameInterval: .5 })
  const draw = (t: number) => { const u = t / 5.5, k = Math.max(W / im.width, H / im.height) * ((shape === 'tall' ? 1.03 : 1.07) + zoom * u), w = im.width * k, h = im.height * k, hold = (v: number, size: number, frame: number) => Math.min(0, Math.max(frame - size, v)); x.imageSmoothingQuality = 'high'; x.drawImage(im, hold(W * .5 - w * (fx + dx * (u - .5)) + Math.sin(t * 1.3) * 3, w, W), hold(H * .5 - h * (fy + dy * (u - .5)) + Math.sin(t * 1.7 + 1) * 3, h, H), w, h) }
  out.addVideoTrack(src, { frameRate: 30 }); await out.start(); for (let i = 0; i < 165; i++) { draw(i / 30); await src.add(i / 30, 1 / 30) } await out.finalize()
  draw(1.1); return { clip: new Blob([target.buffer!], { type: 'video/mp4' }), still: await cv.convertToBlob({ type: 'image/png' }) }
}
