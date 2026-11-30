import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser } from './api/types'

const auth = vi.hoisted(() => ({ currentUser: vi.fn(), logout: vi.fn() }))

vi.mock('./api/auth', () => ({ currentUser: auth.currentUser, logout: auth.logout, clearSession: vi.fn() }))
vi.mock('./features/auth/LoginScreen', () => ({ LoginScreen: ({ onLogin }: { onLogin: (user: AuthUser) => void }) => <button data-testid="login" onClick={() => onLogin(auth.currentUser())}>login</button> }))
vi.mock('./features/workspace/PlanWorkspace', () => ({ PlanWorkspace: ({ onLogout }: { onLogout: () => void }) => <button data-testid="coach" onClick={onLogout}>logout</button> }))
vi.mock('./features/admin/AdminWorkspace', () => ({ AdminWorkspace: () => <div data-testid="admin">admin</div> }))
vi.mock('./features/plan-editor/PlanEditor', () => ({ PlanEditor: () => <div>sample</div> }))

import App from './App'
import { ACCOUNT_SUSPENDED_EVENT, ApiException } from './api/client'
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

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    chatOutbox.reset()
    vi.clearAllMocks()
    history.replaceState(null, '', '/')
  })

  it.each([['admin', 'admin'], ['coach', 'coach']] as const)('routes %s to its independent workspace', async (role, testId) => {
    auth.currentUser.mockReturnValue(user(role))
    await act(async () => { root.render(<App/>); await Promise.resolve() })
    expect(host.querySelector(`[data-testid="${testId}"]`)).not.toBeNull()
  })

  it.each([['admin', 'admin'], ['coach', 'coach']] as const)('requires explicit login then restores the %s workspace URL', async (role, testId) => {
    auth.currentUser.mockReturnValue(user(role))
    history.replaceState(null, '', '/coach/login')
    await act(async () => root.render(<App />))
    expect(host.querySelector(`[data-testid="${testId}"]`)).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="login"]')!.click())
    expect(host.querySelector(`[data-testid="${testId}"]`)).not.toBeNull()
    expect(location.pathname).toBe('/')
  })

  it('holds unsent messages and blocked drafts for the coach after suspension', async () => {
    auth.currentUser.mockReturnValue(user('coach'))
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
    expect(host.querySelector('[data-testid="login"]')).not.toBeNull()
    expect(send).toHaveBeenCalledTimes(2)
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="login"]')!.click())
    expect(chatOutbox.itemsFor('c').map(item => [item.body, item.status.state])).toEqual([
      ['first', 'failed'], ['second', 'failed'],
    ])
    expect(chatOutbox.takeBlockedDraft('c')).toBe(' blocked ')
    chatOutbox.reset()
  })

  it('isolates a suspended coach’s unsent work while another coach signs in and out', async () => {
    auth.currentUser.mockReturnValue(user('coach'))
    vi.mocked(sendTextMessage).mockRejectedValueOnce(new ApiException(422, 'CONTENT_BLOCKED'))
      .mockRejectedValueOnce(new Error('offline'))
    await act(async () => root.render(<App/>))
    await act(async () => chatOutbox.enqueue('c', 'blocked'))
    await act(async () => chatOutbox.enqueue('c', 'retry me'))
    act(() => { window.dispatchEvent(new Event(ACCOUNT_SUSPENDED_EVENT)) })

    const login = () => act(async () => host.querySelector<HTMLButtonElement>('[data-testid="login"]')!.click())
    auth.currentUser.mockReturnValue({ ...user('coach'), id: 'other' })
    await login()
    expect(chatOutbox.itemsFor('c')).toEqual([])
    expect(chatOutbox.takeBlockedDraft('c')).toBeUndefined()
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="coach"]')!.click())
    auth.currentUser.mockReturnValue(user('coach'))
    await login()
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
      auth.currentUser.mockReturnValue(user(role))
      await act(async () => { root.render(<App/>); await Promise.resolve() })
      expect(auth.logout).toHaveBeenCalled()
      expect(host.querySelector('[data-testid="login"]')).not.toBeNull()
      expect(host.querySelector('[data-testid="coach"], [data-testid="admin"]')).toBeNull()
    },
  )
})
