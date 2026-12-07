// Local Chrome with its real platform codecs. All media and the Chrome profile are temporary.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, mkdtempSync, openSync, closeSync, readSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const dir = mkdtempSync(join(tmpdir(), 'meetpr-forward-'))
const inputs = new Map()
const fields = { exercise_name: '竞技深蹲', weight_kg: '162.50', reps: 4, rpe: '7.5' }
const ffmpeg = args => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...args], { maxBuffer: 16 * 1024 * 1024 })
function generate(name, size, duration, codec, audio, bitrate = '5M') {
  const path = join(dir, name + '.mp4')
  const args = ['-f', 'lavfi', '-i', 'testsrc2=size=' + size + ':rate=24']
  if (audio) args.push('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-c:a', audio)
  // A neutral patch lets the check measure the actual right edge of cards with missing fields.
  const filters = []
  if (name === 'portrait') filters.push('drawbox=x=0:y=560:w=iw:h=220:color=gray:t=fill')
  filters.push('scale=out_color_matrix=bt709:out_range=tv')
  // Preserve the primaries and transfer tags on the filtered frames handed to the encoder.
  filters.push('setparams=color_primaries=bt709:color_trc=bt709')
  args.push('-vf', filters.join(','), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv')
  args.push('-t', String(duration), '-c:v', codec, '-preset', 'veryfast', '-b:v', bitrate, '-pix_fmt', 'yuv420p')
  if (codec === 'libx265') args.push('-tag:v', 'hvc1', '-x265-params', 'log-level=error')
  ffmpeg([...args, path])
  inputs.set(name, path)
}
function probe(path) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_format', '-show_streams', '-of', 'json', path]))
}
function verifyFastStart(path) {
  const fd = openSync(path, 'r')
  try {
    const size = statSync(path).size, header = Buffer.alloc(16)
    let moov = false
    for (let pos = 0; pos < size;) {
      assert(readSync(fd, header, 0, 16, pos) >= 8)
      const type = header.toString('ascii', 4, 8)
      let length = header.readUInt32BE(0)
      if (length === 1) length = Number(header.readBigUInt64BE(8))
      if (type === 'moov') moov = true
      if (type === 'mdat') { assert(moov, 'moov must precede mdat'); return }
      assert(length >= 8 && pos + length <= size, 'invalid MP4 box')
      pos += length
    }
    assert.fail('missing mdat')
  } finally { closeSync(fd) }
}
function verify(name, source, output, logoOnly) {
  const a = probe(source), b = probe(output)
  const input = a.streams.find(s => s.codec_type === 'video'), out = b.streams.find(s => s.codec_type === 'video')
  assert.deepEqual([input.color_space, input.color_primaries, input.color_transfer, input.color_range], ['bt709', 'bt709', 'bt709', 'tv'])
  const rotation = s => s.side_data_list?.find(d => d.rotation != null)?.rotation ?? 0
  const rotated = Math.abs(rotation(input)) % 180 === 90
  if (name === 'rotate90') assert(rotated)
  if (name === 'hevc') assert.equal(input.codec_tag_string, 'hvc1')
  if (name === 'long') { assert.equal(+input.duration, 60); assert.equal(+input.nb_read_frames, 1440) }
  const [w, h] = rotated ? [input.height, input.width] : [input.width, input.height]
  assert.deepEqual([out.width, out.height, rotation(out), out.codec_name], [w, h, 0, 'h264'])
  assert(+out.nb_read_frames > 0 && +out.nb_read_frames === +input.nb_read_frames, name + ' frame count')
  assert(Math.abs(+a.format.duration - +b.format.duration) <= .1, name + ' container duration')
  assert(Math.abs(+input.duration - +out.duration) <= .1, name + ' video duration')
  const audio = file => file.streams.filter(s => s.codec_type === 'audio')
  assert.equal(audio(b).length, audio(a).length)
  if (audio(a).length) {
    assert.equal(audio(b)[0].codec_name, 'aac')
    assert.equal(audio(a)[0].channels, audio(b)[0].channels)
    if (audio(a)[0].codec_name === 'aac') {
      // Compare encoded packets well inside the clip, independent of muxer priming/edit lists.
      const hashes = path => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0',
        '-show_packets', '-show_data_hash', 'sha256', '-show_entries', 'packet=data_hash', '-of', 'json', path])).packets
        .map(p => p.data_hash)
      const original = hashes(source), copied = hashes(output)
      const start = copied.indexOf(original[10])
      assert(start >= 0, 'AAC was not passed through')
      assert.deepEqual(copied.slice(start, start + original.length - 20), original.slice(10, -10))
    }
    assert(Math.abs(+audio(a)[0].duration - +audio(b)[0].duration) <= .1)
    const pcm = ffmpeg(['-ss', '1', '-i', output, '-t', '0.25', '-map', '0:a:0', '-ac', '1', '-f', 's16le', '-'])
    assert(pcm.some(x => x > 0), 'silent output')
  }
  const ratio = statSync(output).size / statSync(source).size
  const sourceBitrate = Number(input.bit_rate)
  assert(Number.isFinite(sourceBitrate) && sourceBitrate > 0, name + ' missing source video bitrate')
  if (sourceBitrate >= 1_000_000) assert(ratio <= 1.5, name + ' file size ratio ' + ratio)
  verifyFastStart(output)

  // ffmpeg autorotates the source independently. Wrong rotation or an unrelated overlay fails the background check.
  const frame = path => ffmpeg(['-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  const before = frame(source), after = frame(output)
  assert.equal(before.length, w * h * 3)
  assert.equal(after.length, before.length)
  function difference(x, y, width, height) {
    let sum = 0, n = 0
    for (let row = Math.ceil(y); row < y + height; row++) {
      for (let col = Math.ceil(x); col < x + width; col++) {
        const offset = (row * w + col) * 3
        for (let channel = 0; channel < 3; channel++) {
          sum += Math.abs(before[offset + channel] - after[offset + channel])
        }
        n += 3
      }
    }
    return sum / n
  }
  const u = Math.min(w, h * 9 / 16) / 540
  const bottom = h - 214 * u
  const clean = difference(w * .25, h * .05, w * .55, h * .35)
  assert(clean < 6, name + ' orientation/background RGB difference ' + clean)
  // Search only the expected brand row. Font line metrics can vary slightly by platform.
  const yMin = bottom - (logoOnly ? 44 : 130) * u, yMax = bottom - (logoOnly ? 37 : 109) * u
  let logo = 0
  for (let y = Math.floor(yMin); y <= yMax; y++) logo = Math.max(logo, difference(99 * u, y, 84 * u, 21 * u))
  assert(logo > clean + 18, name + ' missing wordmark at the expected badge placement (' + logo + ')')
  if (logoOnly) assert(difference(66 * u, bottom - 118 * u, 100 * u, 45 * u) < 12, 'brand-only card must shrink')
  console.log('PASS', name, w + '×' + h, out.nb_read_frames + ' frames, size ×' + ratio.toFixed(2))
  if (source === inputs.get('portrait')) {
    const row = Math.floor(bottom - 23 * u)
    for (let x = Math.floor(512 * u); x > 44 * u; x--) {
      if (difference(x, row, 1, 4) > 24) return x / u
    }
    assert.fail('missing card fill')
  }
}

let browser, server
try {
  assert(existsSync('src/features/video-forward/compose.ts'), 'missing production composition entry')
  generate('portrait', '540x960', 4, 'libx264', 'aac')
  generate('landscape', '960x540', 4, 'libx264')
  generate('hevc', '720x1280', 3, 'libx265', 'aac')
  generate('long', '1080x1920', 60, 'libx264')
  generate('other-audio', '540x960', 3, 'libx264', 'libmp3lame')
  generate('low-720p', '720x1280', 4, 'libx264', null, '1200k')
  generate('low-540p', '540x960', 4, 'libx264', null, '300k')
  const rotated = join(dir, 'rotated.mp4')
  ffmpeg(['-display_rotation', '90', '-i', inputs.get('landscape'), '-c', 'copy', rotated])
  inputs.set('rotate90', rotated)
  const long = probe(inputs.get('long')).streams[0]
  assert.deepEqual([long.width, long.height, +long.duration, +long.nb_read_frames], [1080, 1920, 60, 1440])
  console.log('Generated', inputs.size, 'temporary fixtures; long input verified at 1080×1920, 60 s, 1440 frames.')
  browser = await chromium.launch({ channel: 'chrome', headless: true, ...(process.env.CHROME_PATH && { executablePath: process.env.CHROME_PATH }) })
  server = await createServer({
    optimizeDeps: { include: ['mediabunny'] },
    server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error',
    plugins: [{ name: 'forward-synthetic-media', configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        if (req.url === '/forward-check') {
          res.setHeader('Content-Type', 'text/html')
          res.end('<!doctype html><link rel="stylesheet" href="/src/index.css"><input type="button">')
          return
        }
        const path = inputs.get(req.url?.replace('/fixture/', ''))
        if (!path) return next()
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': statSync(path).size })
        createReadStream(path).on('error', e => res.destroy(e)).pipe(res)
      })
    } }],
  })
  await server.listen()
  const page = await browser.newPage({ acceptDownloads: true })
  await page.goto(server.resolvedUrls.local[0] + 'forward-check')
  const warmMs = await page.evaluate(async () => {
    const { probeForwardSupport } = await import('/src/features/video-forward/browser.ts')
    const start = performance.now()
    if (!await probeForwardSupport()) throw Error('H.264 encoding unavailable')
    return performance.now() - start
  })
  console.log('H.264 capability and warm-up', Math.round(warmMs), 'ms')
  const times = []
  const rightEdges = {}
  const cases = [
    ['portrait', fields], ['portrait', fields], ['landscape', {}], ['hevc', fields], ['rotate90', fields],
    ['long', fields], ['other-audio', fields], ['low-720p', fields], ['low-540p', fields],
    ['portrait', { ...fields, rpe: null }, 'no-rpe'], ['portrait', { ...fields, weight_kg: null }, 'no-weight'],
    ['portrait', {}, 'brand-only'],
  ]
  for (const [name, data, variant = name] of cases) {
    const logoOnly = !Object.keys(data).length
    const [ms, download] = await Promise.all([
      page.evaluate(async ({ name, data }) => {
        const { forwardBrowser } = await import('/src/features/video-forward/browser.ts')
        const signal = new AbortController().signal
        const url = '/fixture/' + name
        const source = await forwardBrowser.fetchSource(url, async () => url, signal, () => {})
        const start = performance.now()
        const blob = await forwardBrowser.compose(source, data, signal, () => {})
        const ms = performance.now() - start
        forwardBrowser.download(new File([blob], 'finished.mp4', { type: 'video/mp4' }))
        return ms
      }, { name, data }),
      page.waitForEvent('download', { timeout: 300000 }),
    ])
    const output = join(dir, name + '-finished.mp4')
    await download.saveAs(output)
    rightEdges[variant] = verify(variant, inputs.get(name), output, logoOnly)
    console.log('composition', name, Math.round(ms), 'ms')
    times.push(ms)
  }
  assert(rightEdges['no-rpe'] < rightEdges.portrait - 20, 'RPE gap was retained')
  assert(rightEdges['no-weight'] < rightEdges.portrait - 20, 'weight segment was retained')
  assert(Math.abs(rightEdges['brand-only'] - 206) < 4, 'brand-only card width')
  console.log('first/second composition ratio', (times[0] / times[1]).toFixed(2))
  assert(times[0] <= times[1] * 3, 'first/second composition ratio ' + times[0] / times[1])
} finally {
  await browser?.close()
  await server?.close()
  rmSync(dir, { recursive: true, force: true })
}
