import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  type AudioCodec,
} from 'mediabunny'
import { wav } from './extract'

export type SoundKind = 'mp3' | 'm4a' | 'wav' | 'wav24' | 'ogg'
export const KINDS: Record<SoundKind, { name: string; about: string; ext: string; mime: string }> = {
  mp3: { name: 'MP3', about: 'Plays everywhere', ext: 'mp3', mime: 'audio/mpeg' },
  m4a: { name: 'M4A', about: 'Smaller, sounds a little better', ext: 'm4a', mime: 'audio/mp4' },
  wav: { name: 'WAV', about: 'Nothing lost, big file', ext: 'wav', mime: 'audio/wav' },
  wav24: { name: 'WAV, 24-bit', about: 'For more work in a studio', ext: 'wav', mime: 'audio/wav' },
  ogg: { name: 'OGG', about: 'Smallest, for games and the web', ext: 'ogg', mime: 'audio/ogg' },
}
export async function encode(b: AudioBuffer, kind: SoundKind, rate?: number): Promise<Blob> {
  if (kind === 'wav') return wav(b)
  if (kind === 'wav24') return wav(b, 24)
  const codec: AudioCodec = kind === 'mp3' ? 'mp3' : kind === 'm4a' ? 'aac' : 'opus',
    bitrate = rate ?? (kind === 'mp3' ? 320000 : kind === 'm4a' ? 256000 : 160000)
  if (!(await canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: b.sampleRate, bitrate }))) {
    if (codec === 'mp3') (await import('@mediabunny/mp3-encoder')).registerMp3Encoder()
    else if (codec === 'aac') (await import('@mediabunny/aac-encoder')).registerAacEncoder()
    else throw new Error('This browser can’t make OGG files. Pick another kind.')
  }
  const target = new BufferTarget(),
    out = new Output({
      format: kind === 'mp3' ? new Mp3OutputFormat() : kind === 'm4a' ? new Mp4OutputFormat() : new OggOutputFormat(),
      target,
    }),
    src = new AudioBufferSource({ codec, bitrate })
  out.addAudioTrack(src)
  await out.start()
  const S = b.sampleRate * 10
  for (let i = 0; i < b.length; i += S) {
    const n = Math.min(S, b.length - i),
      p = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate })
    for (let c = 0; c < b.numberOfChannels; c++) p.copyToChannel(b.getChannelData(c).subarray(i, i + n), c)
    await src.add(p)
  }
  await out.finalize()
  return new Blob([target.buffer!], { type: KINDS[kind].mime })
}
