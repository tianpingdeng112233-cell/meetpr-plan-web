import type { BadgeData } from './badge'

export const maxSourceBytes = 300 * 1024 * 1024
type Progress = (fraction: number) => void
export interface ForwardDependencies {
  fetchSource(url: string, renew: () => Promise<string>, signal: AbortSignal, progress: Progress): Promise<Blob>
  compose(source: Blob, data: BadgeData, signal: AbortSignal, progress: Progress): Promise<Blob>
  share(file: File): Promise<void>
  download(file: File): void
  isMac(): boolean
  isWindows(): boolean
  openShareSettings(): void
  isActive(): boolean
}

const probes = new WeakMap<typeof VideoEncoder, Promise<boolean>>()
export function probeForwardSupport(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return Promise.resolve(false)
  const existing = probes.get(VideoEncoder)
  if (existing) return existing
  const probe = warmEncoder().catch(() => false)
  probes.set(VideoEncoder, probe)
  return probe
}

async function warmEncoder() {
  const config: VideoEncoderConfig = { codec: 'avc1.42002a', width: 540, height: 960, bitrate: 2_000_000, framerate: 24 }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) return false
  // The capability query alone need not initialize the platform codec.
  if (typeof VideoFrame !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = config.width
    canvas.height = config.height
    canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height)
    const encoder = new VideoEncoder({ output() {}, error() {} })
    try {
      encoder.configure(config)
      const frame = new VideoFrame(canvas, { timestamp: 0 })
      try { encoder.encode(frame) } finally { frame.close() }
      await encoder.flush()
    } catch {
      // Warm-up is best effort. The real source dimensions get their own encoder configuration.
    } finally {
      if (encoder.state !== 'closed') encoder.close()
    }
  }
  return true
}

class RejectedVideoUrl extends Error {}

async function readSource(url: string, signal: AbortSignal, progress: Progress) {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    if ([401, 403, 410].includes(response.status)) throw new RejectedVideoUrl()
    throw Error('Could not fetch source video: ' + response.status)
  }
  const expected = Number(response.headers.get('Content-Length'))
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let received = 0
  try {
    if (expected > maxSourceBytes) throw Error('Source exceeds 300 MB')
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > maxSourceBytes) throw Error('Source exceeds 300 MB')
      parts.push(value)
      if (expected > 0) progress(Math.min(1, received / expected))
    }
    progress(1)
    return new Blob(parts, { type: response.headers.get('Content-Type') || 'video/mp4' })
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export const forwardBrowser: ForwardDependencies = {
  async fetchSource(url, renew, signal, progress) {
    // Start loading the demuxer/encoder while the first signed GET is in flight.
    void import('./compose').then(module => module.loadCodecs()).catch(() => {})
    try {
      return await readSource(url, signal, progress)
    } catch (error) {
      signal.throwIfAborted()
      // OSS may return a status, or CORS may hide the rejection behind TypeError.
      if (!(error instanceof RejectedVideoUrl) && !(error instanceof TypeError)) throw error
      const fresh = await renew()
      signal.throwIfAborted()
      progress(0)
      return readSource(fresh, signal, progress)
    }
  },
  async compose(source, data, signal, progress) {
    const { compose } = await import('./compose')
    return compose(source, data, signal, progress)
  },
  share: file => navigator.share({ files: [file] }),
  isActive: () => navigator.userActivation?.isActive === true,
  isMac() {
    const { userAgentData } = navigator as Navigator & { userAgentData?: { platform?: string } }
    if (userAgentData?.platform) return userAgentData.platform === 'macOS'
    // iPadOS in desktop mode also reports MacIntel.
    return !(navigator.maxTouchPoints > 1) && /Mac/i.test(navigator.platform || navigator.userAgent)
  },
  isWindows() {
    const { userAgentData } = navigator as Navigator & { userAgentData?: { platform?: string } }
    if (userAgentData?.platform) return userAgentData.platform === 'Windows'
    return /\bWin/i.test(navigator.platform) || /\bWin/i.test(navigator.userAgent)
  },
  openShareSettings() {
    const link = document.createElement('a')
    link.href = 'x-apple.systempreferences:com.apple.ExtensionsPreferences?extensionPointIdentifier=com.apple.share-services'
    document.body.append(link)
    try { link.click() } finally { link.remove() }
  },
  download(file) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    document.body.append(link)
    try { link.click() } finally {
      link.remove()
      // Give the browser a task to take ownership of its download before releasing the file.
      setTimeout(() => URL.revokeObjectURL(link.href), 0)
    }
  },
}
