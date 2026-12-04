import { expect, it, vi } from 'vitest'
import { api } from './client'
import { installLocalStorageMock } from '../test/localStorageMock'

it.each([
  ['video_requires_vip', 'trial', '/uploads/v/url', 'video'],
  ['trial_import_limit', 'trial', '/coach/plan-imports', 'import'],
  ['student_limit', 'vip', '/coach/bind-requests/r/accept', 'capacity'],
  ['expired', 'expired', '/plans', 'plan'],
  ['video_requires_vip', 'expired', '/uploads/v/url', 'video'],
  ['expired', 'expired', '/coach/bind-requests/r/accept', 'accept'],
])('routes 402 %s on %s %s to the payment dialog', async (reason, status, path, action) => {
  installLocalStorageMock()
  const listener = vi.fn()
  window.addEventListener('meetpr:vip-required', listener)
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response(JSON.stringify({ error: 'ENTITLEMENT_REQUIRED', reason, status }), { status: 402 }),
    ),
  )
  try {
    await expect(api.post(path)).rejects.toMatchObject({ code: 'ENTITLEMENT_REQUIRED' })
    expect(listener.mock.calls[0]?.[0].detail).toMatchObject({ action, status })
  } finally {
    window.removeEventListener('meetpr:vip-required', listener)
    vi.unstubAllGlobals()
  }
})
