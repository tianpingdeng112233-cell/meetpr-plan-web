import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { VideoWorkbench } from './VideoWorkbench'
import type { StudentVideo } from '../../api/types'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { forwardBrowser } from '../video-forward/browser'
import { setLocale } from '../../i18n/locale'

const api = vi.hoisted(() => ({ url: vi.fn(), user: vi.fn() }))
vi.mock('../../api/coach', () => ({ getUploadUrl: api.url }))
vi.mock('../../api/markers', () => ({ getVideoMarkers: async () => [] }))
vi.mock('../../api/auth', () => ({ currentUser: api.user }))

const video: StudentVideo = {
  id: 'v1', set_log_id: 'set', plan_exercise_id: null, exercise_name: '竞技深蹲', weight_kg: '162.50',
  reps: 4, rpe: '7.5', content_type: 'video/mp4', size_bytes: 128, filename: 'original.mp4',
  created_at: '2026-12-07T00:01:00Z', logged_at: null,
}
const bytes = new Blob(['video'])
const deps = {
  fetchSource: vi.fn(async (_url: string, _renew: () => Promise<string>, _signal: AbortSignal, _progress: (n: number) => void) => bytes),
  compose: vi.fn(async (_blob: Blob, _video: StudentVideo, _signal: AbortSignal, _progress: (n: number) => void) => bytes),
  share: vi.fn(async (_file: File) => {}), download: vi.fn(), isActive: vi.fn(() => true),
}
const refresh = vi.fn()
const close = vi.fn()
let root: Root
let host: HTMLElement
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text)
async function click(text: string) {
  const target = button(text)
  expect(target, text).toBeDefined()
  await act(async () => target!.click())
}
async function render(clip = video, open = true) {
  await act(async () => root.render(<VideoWorkbench studentId="student" videos={[clip]} forwardDeps={deps}
    onRefreshVideos={refresh} embedded={{ video: clip, title: '深蹲 @7.5', anchor: { current: host },
      studentName: '陈/屿', onClose: close, playerOpen: open, unified: true }} />))
}
function consent() { localStorage.setItem('mpw.videoForward.consent.a', '1') }
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
  deps.isActive.mockReturnValue(true)
  api.url.mockResolvedValue({ url: 'https://video.test/clip' })
  api.user.mockReturnValue({ id: 'a' })
  vi.stubGlobal('VideoDecoder', class {})
  vi.stubGlobal('VideoEncoder', class { static isConfigSupported = async () => ({ supported: true }) })
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: vi.fn(() => true) })
  for (const method of ['pause', 'load'] as const) vi.spyOn(HTMLMediaElement.prototype, method).mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  setLocale('zh')
})

it('shows the control inside the video only with a URL, unlocked clip and supported encoder', async () => {
  api.url.mockRejectedValueOnce(Error('locked'))
  await render()
  expect(button('转发')).toBeUndefined()
  await render({ ...video, id: 'locked', video_locked: true })
  expect(button('转发')).toBeUndefined()
  await render()
  expect(button('转发')?.closest('.video-portrait')).toBeTruthy()
  expect(host.querySelector('.history-player header b')?.textContent).toBe('深蹲 @7.5')
  expect(deps.fetchSource).not.toHaveBeenCalled()
  await render(video, false)
  vi.stubGlobal('VideoEncoder', class { static isConfigSupported = async () => ({ supported: false }) })
  await render()
  expect(button('转发')).toBeUndefined()
})

it('confirms once per coach across player sessions, handles Cancel and reserves Esc for the reminder', async () => {
  await render()
  await click('转发')
  expect(host.querySelector('[role="dialog"][aria-modal="true"]')?.textContent).toContain('转发前请确认已获学员同意')
  expect(deps.fetchSource).toHaveBeenCalledTimes(1)
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })) })
  expect(document.activeElement).toBe(button('确认并转发'))
  const original = host.querySelector('video')!
  await act(async () => { original.currentTime = 1; original.dispatchEvent(new Event('timeupdate')) })
  expect(document.activeElement).toBe(button('确认并转发'))
  await click('取消')
  expect(deps.compose).not.toHaveBeenCalled()
  await click('转发')
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  await act(async () => { window.dispatchEvent(escape) })
  expect(escape.defaultPrevented).toBe(true)
  expect(close).not.toHaveBeenCalled()
  expect(button('确认并转发')).toBeUndefined()
  await click('转发')
  await click('确认并转发')
  expect(deps.share).toHaveBeenCalledTimes(1)
  await render(video, false)
  await render()
  await click('转发')
  expect(deps.share).toHaveBeenCalledTimes(2)
  api.user.mockReturnValue({ id: 'b' })
  await render()
  await click('转发')
  expect(button('确认并转发')).toBeDefined()
})

it('asks again when browser storage is unavailable', async () => {
  await render()
  vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw Error('denied') })
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw Error('denied') })
  await click('转发')
  await click('确认并转发')
  expect(deps.share).toHaveBeenCalledTimes(1)
  await click('转发')
  expect(button('确认并转发')).toBeDefined()
})

it('reuses hover fetch, reports weighted progress, keeps player tools available and shares the cached file immediately', async () => {
  consent()
  let fetched!: (b: Blob) => void, composed!: (b: Blob) => void
  let progress!: (n: number) => void
  deps.fetchSource.mockImplementationOnce((_url, _renew, _signal, cb) => { progress = cb; return new Promise(r => { fetched = r }) })
  deps.compose.mockImplementationOnce((_blob, _video, _signal, cb) => { cb(.5); return new Promise(r => { composed = r }) })
  await render()
  await act(async () => { button('转发')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
  expect(deps.fetchSource).toHaveBeenCalledTimes(1)
  await click('转发')
  await act(async () => progress(.5))
  expect(host.querySelector('[aria-label="正在生成视频 20%"]')?.hasAttribute('disabled')).toBe(true)
  await act(async () => fetched(bytes))
  expect(host.querySelector('[aria-label="正在生成视频 70%"]')).toBeTruthy()
  const player = host.querySelector('video')!
  Object.defineProperties(player, { duration: { value: 8 }, videoWidth: { value: 320 }, videoHeight: { value: 480 } })
  await act(async () => { player.dispatchEvent(new Event('loadedmetadata')); player.click() })
  expect(player.play).toHaveBeenCalled()
  await act(async () => host.querySelector<HTMLButtonElement>('.video-add-marker')!.click())
  expect(host.querySelector('.video-marker-editor')).toBeTruthy()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  await act(async () => host.querySelector<HTMLButtonElement>('.video-annotate')!.click())
  expect(host.querySelector('[aria-label="正在生成视频 70%"]')).toBeNull()
  await act(async () => composed(bytes))
  expect(deps.share).toHaveBeenCalledTimes(1)
  await click('取消')
  act(() => {
    button('转发')!.click()
    expect(deps.share).toHaveBeenCalledTimes(2)
  })
  await act(async () => {})
  expect(deps.fetchSource).toHaveBeenCalledTimes(1)
  expect(deps.compose).toHaveBeenCalledTimes(1)
  expect(deps.share.mock.calls[1][0]).toBe(deps.share.mock.calls[0][0])
  await render({ ...video, rpe: '8' })
  await click('转发')
  expect(deps.compose).toHaveBeenCalledTimes(2)
})

it.each(['expired', 'unsupported', 'share error'])('downloads automatically on %s and dismisses the message in 4 seconds', async reason => {
  consent()
  if (reason === 'expired') deps.isActive.mockReturnValue(false)
  if (reason === 'unsupported') vi.mocked(navigator.canShare).mockReturnValue(false)
  if (reason === 'share error') deps.share.mockRejectedValueOnce(Error('unavailable'))
  vi.useFakeTimers()
  await render()
  await click('转发')
  expect(deps.share).toHaveBeenCalledTimes(reason === 'share error' ? 1 : 0)
  expect(deps.download.mock.calls[0][0].name).toBe('陈-屿-竞技深蹲-162.5x4.mp4')
  expect(host.textContent).toContain('已下载 · 拖进微信发送')
  act(() => vi.advanceTimersByTime(4000))
  expect(host.textContent).not.toContain('已下载')
})

it('uses upload date for unlinked clips and omits an absent weight', async () => {
  consent()
  deps.isActive.mockReturnValue(false)
  await render({ ...video, exercise_name: null, weight_kg: null, reps: null, rpe: null })
  await click('转发')
  await render({ ...video, weight_kg: null })
  await click('转发')
  expect(deps.download.mock.calls.map(([f]) => f.name)).toEqual(['陈-屿-2026-12-07.mp4', '陈-屿-竞技深蹲.mp4'])
})

it('silently returns to Forward when the system panel is dismissed', async () => {
  consent()
  deps.share.mockRejectedValueOnce(new DOMException('cancel', 'AbortError'))
  await render()
  await click('转发')
  expect(deps.share).toHaveBeenCalledTimes(1)
  expect(deps.download).not.toHaveBeenCalled()
  expect(host.textContent).not.toContain('没能生成视频')
  expect(button('转发')).toBeDefined()
})

it.each(['fetchSource', 'compose'] as const)('can retry after %s fails', async op => {
  consent()
  deps[op].mockRejectedValueOnce(Error('offline'))
  await render()
  await click('转发')
  expect(host.textContent).toContain('没能生成视频')
  await click('重试')
  expect(host.textContent).not.toContain('没能生成视频')
  expect(deps.share).toHaveBeenCalledTimes(1)
})

it.each(['switch', 'close'])('aborts pending work on %s, discards late results and can forward on return', async mode => {
  consent()
  let finish!: (b: Blob) => void
  deps.compose.mockImplementationOnce(() => new Promise(r => { finish = r }))
  await render()
  await click('转发')
  const signal = deps.compose.mock.calls[0][2]
  if (mode === 'switch') await render({ ...video, id: 'v2' })
  else await render(video, false)
  expect(signal.aborted).toBe(true)
  await act(async () => finish(bytes))
  expect(deps.share).not.toHaveBeenCalled()
  await render()
  await click('转发')
  expect(deps.share).toHaveBeenCalledTimes(1)
})

it.each([['en', 'Forward', 'Forward student video'], ['zh-Hant', '轉發', '轉發學員影片']] as const)(
  'renders the %s dialog', async (locale, label, title) => {
    setLocale(locale)
    await render()
    await click(label)
    expect(host.textContent).toContain(title)
  })

it.each(['403', 'unreadable response'] as const)('renews a rejected signed URL exactly once (%s)', async cause => {
  consent()
  const fetchFile = vi.fn()
  if (cause === '403') fetchFile.mockResolvedValueOnce(new Response(null, { status: 403 }))
  else fetchFile.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  fetchFile.mockResolvedValueOnce(new Response('source'))
  vi.stubGlobal('fetch', fetchFile)
  api.url.mockResolvedValueOnce({ url: 'https://video.test/old' }).mockResolvedValueOnce({ url: 'https://video.test/fresh' })
  deps.fetchSource.mockImplementationOnce(forwardBrowser.fetchSource)
  await render()
  await click('转发')
  expect(fetchFile.mock.calls.map(([url]) => url)).toEqual(['https://video.test/old', 'https://video.test/fresh'])
  expect(api.url).toHaveBeenCalledTimes(2)
  expect(deps.share).toHaveBeenCalledTimes(1)
})

it.each(['metadata', 'response header'])('rejects an oversized source from %s before composing', async origin => {
  consent()
  const tooLarge = 300 * 1024 * 1024 + 1
  const fetchFile = vi.fn(async () => new Response('body', { headers: { 'Content-Length': String(tooLarge) } }))
  vi.stubGlobal('fetch', fetchFile)
  // The metadata path rejects before asking the fetch dependency.
  if (origin === 'response header') deps.fetchSource.mockImplementationOnce(forwardBrowser.fetchSource)
  await render({ ...video, size_bytes: origin === 'metadata' ? tooLarge : 0 })
  await click('转发')
  expect(fetchFile).toHaveBeenCalledTimes(origin === 'metadata' ? 0 : 1)
  expect(button('重试')).toBeDefined()
  expect(deps.compose).not.toHaveBeenCalled()
  expect(deps.share).not.toHaveBeenCalled()
})
