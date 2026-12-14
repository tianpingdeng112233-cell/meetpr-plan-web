import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from './api/types'

const auth = vi.hoisted(() => ({ logout: vi.fn() }))
vi.mock('./api/auth', async importOriginal => {
  const actual = await importOriginal<typeof import('./api/auth')>()
  return { ...actual, logout: auth.logout.mockImplementation(actual.logout) }
})

vi.mock('./features/workspace/PlanWorkspace', () => ({ PlanWorkspace: ({ onLogout }: { onLogout: () => void }) => <button data-testid="coach" onClick={onLogout}>logout</button> }))
vi.mock('./features/admin/AdminWorkspace', () => ({ AdminWorkspace: () => <div data-testid="admin">admin</div> }))
vi.mock('./features/plan-editor/PlanEditor', () => ({ PlanEditor: () => <div>sample</div> }))

import App from './App'
import { ACCOUNT_SUSPENDED_EVENT, ApiException, api, setTokens } from './api/client'
import { chatOutbox } from './features/chat/chatOutbox'
import { sendTextMessage } from './api/chat'
vi.mock('./api/chat', () => ({ sendTextMessage: vi.fn() }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function user(role: AuthUser['role']): AuthUser {
  return { id: role, phone: '+8613900000001', role, createdAt: '2026-07-18T00:00:00Z' }
}

describe('App role routing', () => {
  let host: HTMLDivElement
  let root: Root

  let loginUser: AuthUser
  function cachedUser(value: AuthUser) {
    setTokens({ accessToken: 'access', refreshToken: 'refresh' })
    localStorage.setItem('mpw.user', JSON.stringify(value))
    localStorage.setItem('mpw.acceptedTerms', '2.3:' + localStorage.getItem('mpw.sessionId'))
    loginUser = value
  }
  async function submitLogin() {
    for (const [name, value] of [['account', '13900000001'], ['password', 'password']]) {
      const el = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
      act(() => el.dispatchEvent(new Event('input', { bubbles: true })))
    }
    act(() => host.querySelector<HTMLInputElement>('[name=agreed]')!.click())
    await act(async () => host.querySelector<HTMLButtonElement>('button.au-btn')!.click())
  }

  beforeEach(() => {
    for (const key of ['localStorage', 'sessionStorage']) {
      const values = new Map<string, string>()
      vi.stubGlobal(key, { getItem: (k: string) => values.get(k) ?? null,
        setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) })
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.endsWith('/auth/login')
      ? { user: loginUser, accessToken: 'access', refreshToken: 'refresh' } : { coachSelfSignup: false })))
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    chatOutbox.reset()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    history.replaceState(null, '', '/')
  })

  it('replaces the root entry and preserves the workspace query and hash', async () => {
    cachedUser(user('coach'))
    history.replaceState(null, '', '/?view=messages&studentId=abc#inbox')
    const length = history.length
    await act(async () => root.render(<App />))
    expect(location.pathname + location.search + location.hash).toBe('/coach?view=messages&studentId=abc#inbox')
    expect(history.length).toBe(length)
    expect(host.querySelector('[data-testid="coach"]')).not.toBeNull()
  })

  it('redirects the retired welcome page to the coach workspace', async () => {
    cachedUser(user('coach'))
    history.replaceState(null, '', '/coach/welcome')
    await act(async () => root.render(<App />))
    expect(location.pathname).toBe('/coach')
    expect(host.querySelector('[data-testid="coach"]')).not.toBeNull()
  })

  it.each([['admin', 'admin'], ['coach', 'coach']] as const)('routes %s to its independent workspace', async (role, testId) => {
    cachedUser(user(role))
    await act(async () => { root.render(<App/>); await Promise.resolve() })
    expect(host.querySelector(`[data-testid="${testId}"]`)).not.toBeNull()
  })

  it.each([['admin', 'admin'], ['coach', 'coach']] as const)('requires explicit login then restores the %s workspace URL', async (role, testId) => {
    cachedUser(user(role))
    history.replaceState(null, '', '/coach/login')
    await act(async () => root.render(<App />))
    expect(host.querySelector(`[data-testid="${testId}"]`)).toBeNull()
    await submitLogin()
    expect(host.querySelector(`[data-testid="${testId}"]`)).not.toBeNull()
    expect(location.pathname).toBe(role === 'admin' ? '/' : '/coach')
  })

  it('shows the suspension notice when the coach login returns 403', async () => {
    history.replaceState(null, '', '/coach/login')
    await act(async () => root.render(<App />))
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: 403 }))
    await submitLogin()
    expect(host.textContent).toContain('账号已停用')
    expect(host.textContent).toContain('support@meetpr.cn')
    expect(host.querySelector('[data-testid="coach"]')).toBeNull()
  })

  it('returns a suspended workspace session to login on a bearer 401', async () => {
    cachedUser(user('coach'))
    await act(async () => root.render(<App />))
    expect(host.querySelector('[data-testid="coach"]')).not.toBeNull()
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: 401 }))
    await act(async () => { await expect(api.get('/me')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' }) })
    expect(location.pathname).toBe('/coach/login')
    expect(localStorage.getItem('mpw.accessToken')).toBeNull()
    expect(host.textContent).toContain('账号已停用')
    expect(host.textContent).toContain('support@meetpr.cn')
    expect(host.querySelector('[data-testid="coach"]')).toBeNull()
  })

  it('holds unsent messages and blocked drafts for the coach after suspension', async () => {
    cachedUser(user('coach'))
    const send = vi.mocked(sendTextMessage)
    let fail!: (error: Error) => void
    send.mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    await act(async () => root.render(<App />))
    await act(async () => chatOutbox.enqueue('c', ' blocked '))
    chatOutbox.enqueue('c', 'first')
    chatOutbox.enqueue('c', 'second')
    await act(async () => {
      window.dispatchEvent(new Event(ACCOUNT_SUSPENDED_EVENT))
      fail(new ApiException(409, 'CHAT_SEQUENCE_CONFLICT'))
    })
    expect(host.querySelector('input[name="account"]')).not.toBeNull()
    expect(send).toHaveBeenCalledTimes(2)
    await submitLogin()
    expect(chatOutbox.itemsFor('c').map(item => [item.body, item.status.state])).toEqual([
      ['first', 'failed'], ['second', 'failed'],
    ])
    expect(chatOutbox.takeBlockedDraft('c')).toBe(' blocked ')
    chatOutbox.reset()
  })

  it('isolates a suspended coach’s unsent work while another coach signs in and out', async () => {
    cachedUser(user('coach'))
    vi.mocked(sendTextMessage).mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
      .mockRejectedValueOnce(new Error('offline'))
    await act(async () => root.render(<App/>))
    await act(async () => chatOutbox.enqueue('c', 'blocked'))
    await act(async () => chatOutbox.enqueue('c', 'retry me'))
    act(() => { window.dispatchEvent(new Event(ACCOUNT_SUSPENDED_EVENT)) })

    loginUser = { ...user('coach'), id: 'other' }
    await submitLogin()
    expect(chatOutbox.itemsFor('c')).toEqual([])
    expect(chatOutbox.takeBlockedDraft('c')).toBeUndefined()
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="coach"]')!.click())
    loginUser = user('coach')
    await submitLogin()
    expect(chatOutbox.takeBlockedDraft('c')).toBe('blocked')
    const [held] = chatOutbox.itemsFor('c')
    expect(held.body).toBe('retry me')
    expect(sendTextMessage).toHaveBeenCalledTimes(2)
    await act(async () => chatOutbox.retry(held.clientId))
    expect(sendTextMessage).toHaveBeenLastCalledWith('c', 'retry me', held.clientId)
  })

  it.each(['coached_student', 'self_train_student'] as const)(
    'clears a stale %s session instead of opening either workspace',
    async (role) => {
      cachedUser(user(role))
      localStorage.removeItem('mpw.acceptedTerms')
      await act(async () => { root.render(<App/>); await Promise.resolve() })
      expect(auth.logout).toHaveBeenCalled()
      expect(host.querySelector('input[name="account"]')).not.toBeNull()
      expect(host.querySelector('[data-testid="coach"], [data-testid="admin"]')).toBeNull()
    },
  )
})
