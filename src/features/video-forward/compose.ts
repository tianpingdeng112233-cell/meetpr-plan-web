import { maxSourceBytes } from './browser'
import { makeBadge, type BadgeData } from './badge'

export async function loadCodecs() {
  const { Input, ALL_FORMATS, BlobSource, Conversion, Output, BufferTarget, Mp4OutputFormat, Quality } = await import('mediabunny')
  return { Input, ALL_FORMATS, BlobSource, Conversion, Output, BufferTarget, Mp4OutputFormat, Quality }
}

export async function compose(source: Blob, data: BadgeData, signal: AbortSignal, progress: (n: number) => void) {
  signal.throwIfAborted()
  if (source.size > maxSourceBytes) throw Error('Source exceeds 300 MB')
  const { Input, ALL_FORMATS, BlobSource, Conversion, Output, BufferTarget, Mp4OutputFormat, Quality } = await loadCodecs()
  signal.throwIfAborted()
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS })
  const dispose = () => input.dispose()
  signal.addEventListener('abort', dispose, { once: true })
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw Error('Missing video track')
    const [width, height, stats] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight(), track.computePacketStats()])
    const estimated = width * height * stats.averagePacketRate * .07
    const bits = Number.isFinite(stats.averageBitrate) && stats.averageBitrate > 0 ? stats.averageBitrate : estimated
    const bitrate = Math.round(Math.min(16_000_000, Math.max(2_000_000, bits * 1.15)))
    const badge = await makeBadge(width, height, data)
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false })!
    const target = new BufferTarget()
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', tags: {},
      video: { codec: 'avc', quality: new Quality({ bitrate }), allowTransformationMetadata: false, process(sample) {
        sample.draw(ctx, 0, 0, width, height)
        ctx.drawImage(badge.canvas, badge.x, badge.y)
        return canvas
      } },
      audio: { codec: 'aac' },
    })
    const cancel = () => { void conversion.cancel().catch(() => {}) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      signal.throwIfAborted()
      if (!conversion.isValid || conversion.discardedTracks.length) throw Error('Unsupported media track')
      conversion.onProgress = progress
      await conversion.execute()
      signal.throwIfAborted()
      if (!target.buffer || target.buffer.byteLength > source.size * 1.5) throw Error('Output exceeds file size limit')
      return new Blob([target.buffer], { type: 'video/mp4' })
    } finally {
      signal.removeEventListener('abort', cancel)
      if (conversion.state === 'idle') await conversion.cancel()
    }
  } finally {
    signal.removeEventListener('abort', dispose)
    input.dispose()
  }
}
