import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_SUSPENDED_EVENT, api, ApiException, clearTokens, setTokens } from './client'

function res(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

describe('request 429 retry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    })
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('uses target version 3 when deleting an import item', async () => {
    const { deleteItem } = await import('./batchImports')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(204, null))
    await deleteItem('a')
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('X-MeetPR-Targets')).toBe('3')
  })

  it('opts into nullable set weights and preserves null from the 065 fixture', async () => {
    const fixture = await import('../features/chat/fixtures/exercise-note.json')
    const fetchMock = vi.fn().mockResolvedValue(res(200, { logs: [fixture.default.set] }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await api.get<{ logs: { weight_kg: string | null }[] }>('/students/student/sets')
    expect(result.logs[0].weight_kg).toBeNull()
    expect(fetchMock.mock.calls[0][1].headers['X-MeetPR-Caps']).toBe('set-weight-nullable,tempo')
  })

  it('backs off on 429 then succeeds (write is not lost)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' }))
      .mockResolvedValueOnce(res(201, { id: 'set-1' }))
    vi.stubGlobal('fetch', fetchMock)

    const p = api.post<{ id: string }>('/plans/exercises/x/sets', { reps: 5 })
    await vi.runAllTimersAsync()
    await expect(p).resolves.toEqual({ id: 'set-1' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.every(([, init]) => init.headers['X-MeetPR-Targets'] === '3')).toBe(true)
  })

  it('stops a rate-limited message from retrying after suspension clears its session', async () => {
    setTokens({ accessToken: 'old', refreshToken: 'r1' })
    const fetcher = vi.fn(async (url: string) => url.endsWith('/me')
      ? res(401, { error: 'ACCOUNT_SUSPENDED' })
      : res(429, { error: 'rate_limited' }, { 'Retry-After': '1' }))
    vi.stubGlobal('fetch', fetcher)
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, clearTokens, { once: true })
    const pending = api.post('/conversations/c/messages', { body: 'hello' }).catch(error => error)
    await expect(api.get('/me')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' })
    await vi.runAllTimersAsync()
    expect(await pending).toBeInstanceOf(ApiException)
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/messages'))).toHaveLength(1)
  })

  it.each(['write', 'refresh'])('does not replay a write when login changes during the %s', async phase => {
    setTokens({ accessToken: 'old', refreshToken: 'r1' })
    const fetcher = vi.fn(async (url: string) => {
      if ((phase === 'refresh') === url.endsWith('/auth/refresh')) {
        setTokens({ accessToken: 'other', refreshToken: 'r2' })
      }
      if (url.endsWith('/auth/refresh')) return res(200, { accessToken: 'fresh', refreshToken: 'r3' })
      return res(401, { error: 'AUTH_INVALID_TOKEN' })
    })
    vi.stubGlobal('fetch', fetcher)
    await expect(api.post('/write', { value: 1 })).rejects.toMatchObject({ name: 'SessionReplacedError' })
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(
      phase === 'write' ? ['/api/write'] : ['/api/write', '/api/auth/refresh'],
    )
    expect(localStorage.getItem('mpw.accessToken')).toBe('other')
  })

  it('refreshes the token when a 401 surfaces after a 429 backoff', async () => {
    localStorage.setItem('mpw.accessToken', 'stale')
    localStorage.setItem('mpw.refreshToken', 'refresh-1')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' })) // limited
      .mockResolvedValueOnce(res(401, { error: 'AUTH_INVALID_TOKEN' }))                    // token expired mid-wait
      .mockResolvedValueOnce(res(200, { accessToken: 'fresh', refreshToken: 'refresh-2' })) // refresh
      .mockResolvedValueOnce(res(201, { id: 'set-1' }))                                     // retried write
    vi.stubGlobal('fetch', fetchMock)

    const p = api.post<{ id: string }>('/plans/exercises/x/sets', { reps: 5 })
    await vi.runAllTimersAsync()
    await expect(p).resolves.toEqual({ id: 'set-1' })
    expect(localStorage.getItem('mpw.accessToken')).toBe('fresh')
  })

  it.each([
    ['business', 'cleared', 1], ['refresh', 'cleared', 1],
    ['business', 'rotated', 1], ['refresh', 'rotated', 1],
    ['business', 'replaced', 0], ['refresh', 'replaced', 0],
  ] as const)('delivers %s suspension after tokens were %s in another tab', async (source, session, count) => {
    setTokens({ accessToken: 'old', refreshToken: 'r1' })
    const suspended = vi.fn()
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, suspended)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (source === 'refresh' && !url.endsWith('/auth/refresh')) return res(401, { error: 'AUTH_INVALID_TOKEN' })
      if (session === 'cleared') clearTokens()
      else if (session === 'rotated') {
        localStorage.setItem('mpw.accessToken', 'rotated')
        localStorage.setItem('mpw.refreshToken', 'r2')
      } else {
        // Even identical token strings do not make a subsequent login the owner.
        setTokens({ accessToken: 'old', refreshToken: 'r1' })
      }
      return res(401, source === 'refresh'
        ? { error: 'AUTH_INVALID_REFRESH', reason: 'ACCOUNT_SUSPENDED' }
        : { error: 'ACCOUNT_SUSPENDED' })
    }))
    try {
      await expect(api.get('/me')).rejects.toMatchObject(session === 'replaced'
        ? { name: 'SessionReplacedError' } : { code: 'ACCOUNT_SUSPENDED' })
      expect(suspended).toHaveBeenCalledTimes(count)
      if (session === 'replaced') expect(localStorage.getItem('mpw.accessToken')).toBe('old')
    } finally { window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, suspended) }
  })

  it('keeps an ordinary bearerless 401 distinct from a suspension', async () => {
    const notified = vi.fn()
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, notified)
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).has('Authorization')).toBe(false)
      return res(401, { error: 'AUTH_INVALID_TOKEN' })
    }))
    try {
      await expect(api.get('/me')).rejects.toMatchObject({ code: 'AUTH_INVALID_TOKEN' })
      expect(notified).not.toHaveBeenCalled()
    } finally { window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, notified) }
  })

  it('retries both tabs with the stored credentials when both refreshes succeed', async () => {
    vi.resetModules()
    const otherTab = await import('./client')
    setTokens({ accessToken: 'expired', refreshToken: 'r1' })
    let finishSlowRefresh!: (response: Response) => void
    let signalSlowRefresh!: () => void
    const slowRefreshStarted = new Promise<void>(resolve => { signalSlowRefresh = resolve })
    const slowRefresh = new Promise<Response>(resolve => { finishSlowRefresh = resolve })
    const refresh = vi.fn().mockImplementationOnce(() => {
      signalSlowRefresh()
      return slowRefresh
    }).mockResolvedValueOnce(res(200, { accessToken: 'fresh', refreshToken: 'r2' }))
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return refresh()
      const bearer = new Headers(init.headers).get('Authorization')
      return bearer === 'Bearer expired' ? res(401, { error: 'AUTH_INVALID_TOKEN' }) : res(200, bearer)
    })

    const pending = api.get('/me')
    await slowRefreshStarted
    await expect(otherTab.api.get('/me')).resolves.toBe('Bearer fresh')
    finishSlowRefresh(res(200, { accessToken: 'late', refreshToken: 'r3' }))
    await expect(pending).resolves.toBe('Bearer fresh')
    expect(localStorage.getItem('mpw.refreshToken')).toBe('r2')
  })

  it('shares one refresh across concurrent 401 responses', async () => {
    localStorage.setItem('mpw.accessToken', 'stale')
    localStorage.setItem('mpw.refreshToken', 'refresh-1')
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        return Promise.resolve(res(200, { accessToken: 'fresh', refreshToken: 'refresh-2' }))
      }
      const headers = init?.headers as Record<string, string> | undefined
      return Promise.resolve(headers?.Authorization === 'Bearer stale'
        ? res(401, { error: 'AUTH_INVALID_TOKEN' })
        : res(200, { ok: true }))
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(Promise.all([api.get('/coach/students'), api.get('/exercises')]))
      .resolves.toEqual([{ ok: true }, { ok: true }])

    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'))).toHaveLength(1)
    expect(localStorage.getItem('mpw.refreshToken')).toBe('refresh-2')
  })

  it('backs off when the refresh itself is rate-limited, then completes', async () => {
    localStorage.setItem('mpw.accessToken', 'stale')
    localStorage.setItem('mpw.refreshToken', 'refresh-1')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(401, { error: 'AUTH_INVALID_TOKEN' }))                    // write: token expired
      .mockResolvedValueOnce(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' }))  // refresh: limited
      .mockResolvedValueOnce(res(200, { accessToken: 'fresh', refreshToken: 'refresh-2' })) // refresh: ok
      .mockResolvedValueOnce(res(201, { id: 'set-1' }))                                     // retried write
    vi.stubGlobal('fetch', fetchMock)

    const p = api.post<{ id: string }>('/plans/exercises/x/sets', { reps: 5 })
    await vi.runAllTimersAsync()
    await expect(p).resolves.toEqual({ id: 'set-1' })
    expect(localStorage.getItem('mpw.accessToken')).toBe('fresh')
  })

  it('does not wipe a valid session when the refresh stays rate-limited', async () => {
    localStorage.setItem('mpw.accessToken', 'stale')
    localStorage.setItem('mpw.refreshToken', 'refresh-1')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(res(401, { error: 'AUTH_INVALID_TOKEN' })) // write: token expired
      .mockResolvedValue(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' })) // refresh: always limited
    vi.stubGlobal('fetch', fetchMock)

    const p = api.post('/plans/exercises/x/sets', { reps: 5 })
    const assertion = expect(p).rejects.toMatchObject({ status: 401 })
    await vi.runAllTimersAsync()
    await assertion
    expect(localStorage.getItem('mpw.refreshToken')).toBe('refresh-1') // session preserved, not logged out
  })

  it('gives up after the retry cap and throws the 429', async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(429, { error: 'rate_limited' }, { 'Retry-After': '1' }))
    vi.stubGlobal('fetch', fetchMock)

    const p = api.post('/plans/exercises/x/sets', { reps: 5 })
    const assertion = expect(p).rejects.toMatchObject({ status: 429 } satisfies Partial<ApiException>)
    await vi.runAllTimersAsync()
    await assertion
    expect(fetchMock).toHaveBeenCalledTimes(7) // 1 initial + 6 retries
  })

  it('does not expose an invalid Retry-After value as a directed retry delay', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      res(429, { error: 'rate_limited' }, { 'Retry-After': 'not-a-delay' }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const error = await api.put('/plans/plan/pending-revision', {}, { retryRateLimit: false })
      .catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(ApiException)
    expect(error).toMatchObject({ status: 429, retryAfterMs: undefined })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
