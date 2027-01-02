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
  isMac: vi.fn(() => false), isWindows: vi.fn(() => false), openShareSettings: vi.fn(),
  share: vi.fn(async (_file: File) => {}), download: vi.fn(), isActive: vi.fn(() => true),
}
const refresh = vi.fn()
const close = vi.fn()
let root: Root
let host: HTMLElement
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text)
const helpLink = () => host.querySelector<HTMLAnchorElement>('a[href$="help/forward-wechat.html"]')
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
  deps.isMac.mockReturnValue(false)
  deps.isWindows.mockReturnValue(false)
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
  expect(helpLink()).toBeNull()
  await render({ ...video, id: 'locked', video_locked: true })
  expect(button('转发')).toBeUndefined()
  expect(helpLink()).toBeNull()
  await render()
  expect(button('转发')?.closest('.video-portrait')).toBeTruthy()
  expect(helpLink()).not.toBeNull()
  expect(host.querySelector('.history-player header b')?.textContent).toBe('深蹲 @7.5')
  expect(deps.fetchSource).not.toHaveBeenCalled()
  await render(video, false)
  vi.stubGlobal('VideoEncoder', class { static isConfigSupported = async () => ({ supported: false }) })
  await render()
  expect(button('转发')).toBeUndefined()
  expect(helpLink()).toBeNull()
})

it.each([['zh', '怎么发到微信'], ['en', 'How to send to WeChat']] as const)(
  'opens help in a new tab without starting a forward on hover or click (%s)', async (locale, name) => {
    setLocale(locale)
    await render()
    const link = helpLink()
    expect(link?.getAttribute('aria-label')).toBe(name)
    expect(link!.textContent).toBe('?')
    expect(link!.target).toBe('_blank')
    expect(link!.relList.contains('noopener')).toBe(true)
    await act(async () => { link!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    await act(async () => link!.click())
    expect(deps.fetchSource).not.toHaveBeenCalled()
    expect(deps.compose).not.toHaveBeenCalled()
    expect(deps.share).not.toHaveBeenCalled()
    expect(deps.download).not.toHaveBeenCalled()
    expect(host.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull()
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
  expect(helpLink()).not.toBeNull()
  await act(async () => helpLink()!.click())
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
  expect(helpLink()).toBeNull()
  await act(async () => composed(bytes))
  expect(deps.share).toHaveBeenCalledTimes(1)
  await click('取消')
  expect(helpLink()).not.toBeNull()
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

it.each([true, false])('独立视频放不了时直接下载原片，不依赖编码探测或系统分享 (Windows=%s)', async windows => {
  vi.stubGlobal('VideoEncoder', class { static isConfigSupported = () => new Promise(() => {}) })
  deps.isWindows.mockReturnValue(windows)
  deps.fetchSource.mockResolvedValueOnce(new Blob(['mov'], { type: 'video/quicktime' }))
  const renewChatUrl = vi.fn(async () => 'https://video.test/original')
  await act(async () => root.render(<VideoWorkbench studentId="s" forwardDeps={deps} embedded={{
    video: { id: 'clip', created_at: '2026-12-22T01:01:00', logged_at: null, plan_exercise_id: null, set_log_id: null },
    renewChatUrl, studentName: '陈/屿', title: '聊天视频', anchor: { current: host }, onClose: close,
  }} />))
  act(() => host.querySelector('video')!.dispatchEvent(new Event('loadedmetadata')))
  expect(helpLink()).toBeNull()
  expect(button('转发')).toBeUndefined()
  await click('下载')
  expect(host.querySelector('.forward-dialog')).toBeNull()
  expect(api.url).not.toHaveBeenCalled()
  expect(renewChatUrl).toHaveBeenCalledTimes(2)
  expect(deps.compose).not.toHaveBeenCalled()
  expect(deps.share).not.toHaveBeenCalled()
  expect(deps.download).toHaveBeenCalledOnce()
  expect(deps.download.mock.calls[0][0]).toMatchObject({ name: '陈屿-2026-12-22.mov', type: 'video/quicktime', size: 3 })
  expect(host.textContent).not.toContain(windowsDownloaded)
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

const windowsDownloaded = '已下载 · 从右上角的下载栏拖进微信'

it('downloads directly on Windows and keeps the directions until the coach clicks them', async () => {
  consent()
  deps.isWindows.mockReturnValue(true)
  vi.useFakeTimers()
  await render()
  await click('转发')
  expect(deps.share).not.toHaveBeenCalled()
  expect(deps.isActive).not.toHaveBeenCalled()
  expect(navigator.canShare).not.toHaveBeenCalled()
  expect(deps.download).toHaveBeenCalledOnce()
  expect(deps.download.mock.calls[0][0].name).toBe('陈-屿-竞技深蹲-162.5x4.mp4')
  expect(button('去开启')).toBeUndefined()
  act(() => vi.advanceTimersByTime(4000))
  expect(host.textContent).toContain(windowsDownloaded)
  act(() => vi.advanceTimersByTime(60_000))
  const directions = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(windowsDownloaded))
  expect(directions).toBeDefined()
  await act(async () => directions!.click())
  expect(host.textContent).not.toContain(windowsDownloaded)
})

it('clears the Windows directions before immediately downloading the cached file again', async () => {
  consent()
  deps.isWindows.mockReturnValue(true)
  await render()
  await click('转发')
  expect(host.textContent).toContain(windowsDownloaded)
  let textAtDownload: string | null = null
  deps.download.mockImplementationOnce(() => { textAtDownload = host.textContent })
  act(() => {
    button('转发')!.click()
    expect(deps.download).toHaveBeenCalledTimes(2)
  })
  expect(textAtDownload).not.toContain(windowsDownloaded)
  expect(deps.download.mock.calls[1][0]).toBe(deps.download.mock.calls[0][0])
  expect(deps.fetchSource).toHaveBeenCalledOnce()
  expect(deps.compose).toHaveBeenCalledOnce()
  expect(host.textContent).toContain(windowsDownloaded)
})

it.each(['switch', 'close'])('dismisses the Windows directions on player %s', async mode => {
  consent()
  deps.isWindows.mockReturnValue(true)
  await render()
  await click('转发')
  expect(host.textContent).toContain(windowsDownloaded)
  if (mode === 'switch') await render({ ...video, id: 'v2' })
  else await render(video, false)
  expect(host.textContent).not.toContain(windowsDownloaded)
  await render()
  expect(host.textContent).not.toContain(windowsDownloaded)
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
  expect(helpLink()).not.toBeNull()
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

it.each([true, false])('shows the WeChat hint at the share call only on macOS (isMac=%s)', async mac => {
  consent()
  deps.isMac.mockReturnValue(mac)
  let hintAtShare: string | null | undefined
  deps.share.mockImplementationOnce(async () => {
    hintAtShare = button('去开启')?.parentElement?.textContent
  })
  await render()
  expect(button('去开启')).toBeUndefined()
  await click('转发')
  expect(deps.share).toHaveBeenCalledOnce()
  expect(hintAtShare).toBe(mac ? '面板里没有微信？去开启' : undefined)
})

const cancelShare = () => new DOMException('cancel', 'AbortError')

it.each(['success', 'cancel'])('keeps the hint until 8 seconds after share %s', async outcome => {
  consent()
  deps.isMac.mockReturnValue(true)
  vi.useFakeTimers()
  let settle!: () => void
  deps.share.mockImplementationOnce(() => new Promise((resolve, reject) => {
    settle = () => outcome === 'success' ? resolve() : reject(cancelShare())
  }))
  await render()
  await click('转发')
  act(() => vi.advanceTimersByTime(20_000))
  expect(button('去开启')).toBeDefined()
  await act(async () => settle())
  act(() => vi.advanceTimersByTime(7999))
  expect(button('去开启')).toBeDefined()
  act(() => vi.advanceTimersByTime(1))
  expect(button('去开启')).toBeUndefined()
})

it.each(['expired', 'unsupported', 'share error'])('only shows the download toast on macOS for %s', async reason => {
  consent()
  deps.isMac.mockReturnValue(true)
  if (reason === 'expired') deps.isActive.mockReturnValue(false)
  if (reason === 'unsupported') vi.mocked(navigator.canShare).mockReturnValue(false)
  if (reason === 'share error') deps.share.mockRejectedValueOnce(Error('unavailable'))
  await render()
  await click('转发')
  expect(deps.download).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('已下载 · 拖进微信发送')
  expect(button('去开启')).toBeUndefined()
})

it('dismisses the prior hint as soon as Forward is clicked again, before consent', async () => {
  consent()
  deps.isMac.mockReturnValue(true)
  deps.share.mockRejectedValueOnce(cancelShare())
  await render()
  await click('转发')
  expect(button('去开启')).toBeDefined()
  localStorage.removeItem('mpw.videoForward.consent.a')
  await click('转发')
  expect(button('确认并转发')).toBeDefined()
  expect(button('去开启')).toBeUndefined()
})

const findWechat = '往下滑，打开「发送到微信」'

it.each([
  ['zh', '转发', '去开启', findWechat],
  ['zh-Hant', '轉發', '去開啟', '往下滑，打開「傳送到WeChat」'],
  ['en', 'Forward', 'Turn it on', 'Scroll down and turn on “Send to Chat”'],
] as const)('shows the system extension name for 15 seconds from the settings click in %s', async (locale, forward, settings, message) => {
  setLocale(locale)
  consent()
  deps.isMac.mockReturnValue(true)
  vi.useFakeTimers()
  let dismissPanel!: () => void
  deps.share.mockImplementationOnce(() => new Promise((_, reject) => {
    dismissPanel = () => reject(cancelShare())
  }))
  await render()
  await click(forward)
  await click(settings)
  const hint = () => host.querySelector('.forward-toast')
  expect(hint()?.textContent).toBe(message)
  expect(hint()?.querySelector('button')).toBeNull()
  act(() => vi.advanceTimersByTime(1000))
  await act(async () => dismissPanel())
  act(() => vi.advanceTimersByTime(13_999))
  expect(hint()?.textContent).toBe(message)
  act(() => vi.advanceTimersByTime(1))
  expect(hint()).toBeNull()
})

it('clears the settings instructions before opening the next share panel', async () => {
  consent()
  deps.isMac.mockReturnValue(true)
  deps.share.mockRejectedValueOnce(cancelShare())
  await render()
  await click('转发')
  await click('去开启')
  expect(host.textContent).toContain(findWechat)
  let hintAtShare: Element | null | undefined
  deps.share.mockImplementationOnce(async () => { hintAtShare = host.querySelector('.forward-toast') })
  await click('转发')
  expect(hintAtShare).toBeNull()
  expect(host.querySelector('.forward-toast')).toBeNull()
})

it.each(['settings', 'shared', 'three cancellations'])('remembers %s across player sessions for that coach only', async reason => {
  consent()
  deps.isMac.mockReturnValue(true)
  await render()
  const attempts = reason === 'three cancellations' ? 3 : 1
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (reason !== 'shared') deps.share.mockRejectedValueOnce(cancelShare())
    await click('转发')
    expect(button('去开启')).toBeDefined()
  }
  if (reason === 'settings') {
    await click('去开启')
    expect(deps.openShareSettings).toHaveBeenCalledOnce()
    expect(host.querySelector('.forward-toast')?.textContent).toBe(findWechat)
    expect(button('去开启')).toBeUndefined()
  }
  await render(video, false)
  await render()
  await click('转发')
  expect(deps.share).toHaveBeenCalledTimes(attempts + 1)
  expect(host.querySelector('.forward-toast')).toBeNull()
  expect(button('去开启')).toBeUndefined()

  api.user.mockReturnValue({ id: 'b' })
  await click('转发')
  await click('确认并转发')
  expect(button('去开启')).toBeDefined()
})

it.each(['missing user', 'storage denied'])('shows the WeChat hint on every successful share with %s', async reason => {
  deps.isMac.mockReturnValue(true)
  await render()
  if (reason === 'missing user') api.user.mockReturnValue(null)
  else {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw Error('denied') })
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw Error('denied') })
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    await click('转发')
    await click('确认并转发')
    expect(button('去开启')).toBeDefined()
  }
})

it('finishes a share while drawing without showing or using up a hint', async () => {
  consent()
  deps.isMac.mockReturnValue(true)
  deps.share.mockRejectedValueOnce(cancelShare())
  let composed!: (blob: Blob) => void
  deps.compose.mockImplementationOnce(() => new Promise(resolve => { composed = resolve }))
  await render()
  await click('转发')
  const player = host.querySelector('video')!
  Object.defineProperties(player, { duration: { value: 8 }, videoWidth: { value: 320 }, videoHeight: { value: 480 } })
  await act(async () => { player.dispatchEvent(new Event('loadedmetadata')) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  await act(async () => host.querySelector<HTMLButtonElement>('.video-annotate')!.click())
  await act(async () => composed(bytes))
  expect(deps.share).toHaveBeenCalledOnce()
  expect(button('去开启')).toBeUndefined()
  await click('取消')
  expect(button('去开启')).toBeUndefined()
  for (let i = 0; i < 3; i++) {
    deps.share.mockRejectedValueOnce(cancelShare())
    await click('转发')
    expect(button('去开启')).toBeDefined()
  }
})

it('opens the macOS sharing extensions list from the hint in the current tab', async () => {
  consent()
  deps.isMac.mockImplementationOnce(forwardBrowser.isMac)
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  deps.openShareSettings.mockImplementationOnce(forwardBrowser.openShareSettings)
  let destination: string | undefined
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    destination = this.href
    expect(this.target).toBe('')
  })
  await render()
  await click('转发')
  await click('去开启')
  expect(destination).toBe('x-apple.systempreferences:com.apple.ExtensionsPreferences?extensionPointIdentifier=com.apple.share-services')
})

it('072 refreshes a cached export when a single is identified as a set to failure', async () => {
  consent()
  deps.isWindows.mockReturnValue(true)
  await render({ ...video, reps: 1 })
  await click('转发')
  await render({ ...video, reps: 1, to_failure: true })
  await click('转发')
  expect(deps.download.mock.calls.map(([file]) => file.name.split('-').at(-1))).toEqual(['162.5x1.mp4', '162.5x力竭.mp4'])
  expect(deps.compose.mock.calls[1][1]).toMatchObject({ reps: 1, to_failure: true })
})
