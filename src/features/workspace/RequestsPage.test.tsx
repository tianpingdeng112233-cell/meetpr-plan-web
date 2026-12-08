// SPEC 019 moves the former request-page invitation controls into the overview.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestsPanel } from './RequestsPage'
import type { CoachBindRequest } from '../../api/types'
import { setLocale } from '../../i18n/strings'
import { OverviewInvite } from './OverviewInvite'
import { invitationMessage } from '../onboarding/CoachWelcomePage'
const boundary = vi.hoisted(() => ({ request: vi.fn(), getInviteCodes: vi.fn(), getPublicInvite: vi.fn() }))
vi.mock('../../api/client', async original => ({ ...await original<typeof import('../../api/client')>(), request: boundary.request }))
vi.mock('../../api/invite', async original => ({ ...await original<typeof import('../../api/invite')>(), getInviteCodes: boundary.getInviteCodes }))
vi.mock('../../api/onboarding', () => ({ getPublicInvite: boundary.getPublicInvite }))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Overview invitation (moved from RequestsPage)', () => {
  let host: HTMLDivElement, root: Root
  beforeEach(() => {
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
    boundary.request.mockResolvedValue({ user: { email: 'coach@example.test', role: 'coach' } })
    boundary.getInviteCodes.mockResolvedValue([{ code: 'YLS72NJERE', type: 'personal_permanent', revoked_at: null }])
    boundary.getPublicInvite.mockResolvedValue({ valid: true, coach_display_name: '李教练' })
  })
  afterEach(() => { act(() => root.unmount()); host.remove(); setLocale('zh'); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'clipboard') })
  async function render(preview = false) { await act(async () => { root.render(<OverviewInvite preview={preview} />); for (let i = 0; i < 20; i++) await Promise.resolve() }) }
  function copy(label = '复制邀请消息') { return [...host.querySelectorAll('button')].find(button => button.textContent === label)! }
  it.each([false, true])('copies the complete invitation and its link (preview %s)', async preview => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await render(preview)
    await act(async () => copy().click())
    const link = `${location.origin}/i/YLS72NJERE`
    expect(writeText).toHaveBeenCalledWith(invitationMessage(link, 'YLS72NJERE', '李教练'))
    expect(host.querySelector('[role="status"]')?.textContent).toContain('邀请消息已复制')
    await act(async () => copy('复制链接').click())
    expect(writeText).toHaveBeenLastCalledWith(link)
    expect(host.querySelector('img[alt="学员邀请二维码"]')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(host.querySelector('a[download]')?.getAttribute('download')).toBe(preview ? undefined : 'meetpr-invite.svg')
  })
  it.each([
    ['zh', '复制链接', '链接已复制'],
    ['en', 'Copy link', 'Link copied'],
    ['zh-Hant', '複製連結', '連結已複製'],
  ] as const)('019 R1 gives link-specific copy feedback in %s', async (locale, label, feedback) => {
    setLocale(locale)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await render()
    await act(async () => copy(label).click())
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/i/YLS72NJERE`)
    expect(host.querySelector('[role="status"]')?.textContent).toBe(feedback)
  })
  it.each(['missing', 'rejected'] as const)('shows the manual-copy fallback when Clipboard API is %s', async mode => {
    const writeText = vi.fn().mockRejectedValue(new Error('clipboard blocked'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: mode === 'missing' ? undefined : { writeText } })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) })
    await render()
    await act(async () => copy().click())
    const message = invitationMessage(`${location.origin}/i/YLS72NJERE`, 'YLS72NJERE', '李教练')
    if (mode === 'rejected') expect(writeText).toHaveBeenCalledWith(message)
    else expect(writeText).not.toHaveBeenCalled()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('无法自动复制')
    expect(host.querySelector('details')?.textContent).toContain(message)
  })
})


describe('RequestsPanel', () => {
  it('019 R1 hides the zero count and updates it as requests arrive and leave', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const request: CoachBindRequest = {
      id: 'request', student_id: 'student', display_name: '学员',
      submitted_at: '2026-10-22T10:00:00Z', expired_at: '2026-10-29T10:00:00Z',
      masked_phone: '139****0000', invite_code: 'INVITE',
      onboarding: { completed: true, upload_count: 0, deadlift_style: null },
    }
    const render = async (requests: CoachBindRequest[]) => {
      await act(async () => root.render(<RequestsPanel requests={requests} onRequestsChanged={() => {}} onAccepted={() => {}} />))
    }
    try {
      await render([])
      expect(host.querySelector('.requests-count')).toBeNull()
      expect(host.textContent).toContain('暂无新申请')
      await render([request])
      expect(host.querySelector('.requests-count')?.textContent).toBe('1 条')
      await render([])
      expect(host.querySelector('.requests-count')).toBeNull()
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })
})

describe('024 accept with an optional service term', () => {
  let host: HTMLDivElement, root: Root
  const request: CoachBindRequest = { id: 'term-request', student_id: 'student', display_name: '王明',
    submitted_at: '2026-11-04T10:00:00Z', expired_at: '2026-11-11T10:00:00Z', previously_ended_at: '2026-10-01T10:00:00Z',
    onboarding: { completed: true, upload_count: 0, deadlift_style: null } }
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 0, 31)) })
  afterEach(() => { act(() => root.unmount()); host.remove(); setLocale('zh'); vi.restoreAllMocks(); vi.useRealTimers() })
  const click = async (scope: Element, label: string) => act(async () =>
    [...scope.querySelectorAll('button')].find(button => button.textContent === label)!.click())
  it.each([
    ['zh', '接受', '先不设', '自定'], ['zh-Hant', '接受', '先不設', '自定'], ['en', 'Accept', 'Skip for now', 'Custom'],
  ] as const)('accepts with an optional term in %s', async (locale, accept, skip, custom) => {
    const { api } = await import('../../api/client')
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    const changed = vi.fn(), accepted = vi.fn()
    setLocale(locale)
    await act(async () => root.render(<RequestsPanel requests={[request]} onRequestsChanged={changed} onAccepted={accepted} />))
    expect(host.querySelector('input[type=date]')).toBeNull()
    await click(host, accept)
    const dialog = () => host.querySelector('[role=dialog]')!
    expect(dialog().querySelector('[aria-pressed=true]')?.textContent).toBe(skip)
    expect(dialog().querySelectorAll('[aria-pressed]')).toHaveLength(4)
    expect(post).not.toHaveBeenCalled()
    await click(dialog(), accept)
    expect(post).toHaveBeenLastCalledWith('/coach/bind-requests/term-request/accept', { skip_evaluation: true }, { vipStudent:request.display_name })
    expect(accepted).toHaveBeenCalledWith(request)
    await click(host, accept)
    await click(dialog(), custom)
    const input = dialog().querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2026-11-07')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(dialog(), accept)
    expect(post).toHaveBeenLastCalledWith('/coach/bind-requests/term-request/accept', { skip_evaluation: true, service_until: '2026-11-07' }, { vipStudent:request.display_name })
    expect(changed).toHaveBeenCalledWith([])
  })
  it('keeps the application available after a rejected accept when billing UI is off', async () => {
    const { api, ApiException } = await import('../../api/client')
    vi.spyOn(api, 'post').mockRejectedValue(new ApiException(402, 'ENTITLEMENT_REQUIRED', { reason: 'student_limit' }))
    const changed = vi.fn()
    await act(async () => root.render(<RequestsPanel requests={[request]} onRequestsChanged={changed} onAccepted={vi.fn()} />))
    await click(host, '接受')
    await click(host.querySelector('[role=dialog]')!, '接受')
    expect(host.querySelector('[role=alert]')?.textContent).toBe('服务器未接受')
    expect(host.textContent).not.toContain('ENTITLEMENT_REQUIRED')
    expect(changed).not.toHaveBeenCalled()
  })
  it('shows month-end presets and confirms rejection in the workspace', async () => {
    const { api } = await import('../../api/client')
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    const changed = vi.fn()
    await act(async () => root.render(<RequestsPanel requests={[request]} onRequestsChanged={changed} onAccepted={vi.fn()} />))
    await click(host, '接受')
    const dialog = () => host.querySelector('[role=dialog]')!
    await click(dialog(), '1 个月')
    expect(dialog().textContent).toContain('2026 年 2 月 28 日')
    await click(dialog(), '3 个月')
    expect(dialog().textContent).toContain('2026 年 4 月 30 日')
    await click(dialog(), '取消')
    await click(host, '拒绝')
    expect(dialog().textContent).toContain('王明')
    expect(post).not.toHaveBeenCalled()
    await click(dialog(), '拒绝')
    expect(post).toHaveBeenCalledWith('/coach/bind-requests/term-request/reject', {})
    expect(changed).toHaveBeenCalledWith([])
  })
})
