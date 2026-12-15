import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { confirmLoginTerms } from '../features/auth/consent'
import { captureCoach, resumeAnalytics } from './coach'
import { trackOnboarding } from '../features/onboarding/telemetry'

const http = vi.fn<(url: string, options: RequestInit) => Promise<Response>>()
function login(id: string, agreed = true) {
  localStorage.setItem('mpw.sessionId', id)
  localStorage.setItem('mpw.accessToken', 'token' + id)
  localStorage.setItem('mpw.user', JSON.stringify({ role: 'coach', id }))
  if (agreed) confirmLoginTerms()
}
beforeEach(() => {
  for (const key of ['localStorage', 'sessionStorage']) {
    const data = new Map<string, string>()
    vi.stubGlobal(key, {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    })
  }
  document.head.innerHTML = '<meta name="meetpr-build-id" content="1787824347672">'
  vi.stubGlobal(
    'fetch',
    http
      .mockReset()
      .mockImplementation(async (url) =>
        url.endsWith('config')
          ? Response.json({ enabled: true, sample_rate: 1 })
          : new Response(null, { status: 204 }),
      ),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

it.each([null, '2.3:A'])('does not collect or replay before fresh consent (stored: %s) or across accounts', async previous => {
  login('A', false)
  if (previous) localStorage.setItem('mpw.acceptedTerms', previous)
  const random = vi.spyOn(crypto, 'getRandomValues')
  const before = captureCoach()
  expect(before.id()).toBeUndefined()
  before.track('ready', 'success')
  trackOnboarding('install_clicked', { device: 'android' })
  resumeAnalytics()
  await settle()
  expect(random).not.toHaveBeenCalled()
  expect(http).not.toHaveBeenCalled()
  expect(sessionStorage.getItem('mpw.operations')).toBeNull()
  confirmLoginTerms()
  before.track('ready', 'success')
  const a = captureCoach()
  login('B')
  a.track('publish', 'success')
  await settle()
  expect(http).not.toHaveBeenCalled()
})
it('replays the original batch with the original build on reconnect, never to another user', async () => {
  login('C')
  http.mockImplementation(async (url) =>
    url.endsWith('config')
      ? Response.json({ enabled: true, sample_rate: 1 })
      : Promise.reject(new Error('offline')),
  )
  const a = captureCoach()
  a.track('publish', 'success', { source: 'excel', changes: 2, plan_id: 'secret' })
  await settle()
  const posts = () => http.mock.calls.filter(([path]) => path.endsWith('/events'))
  const body = () => JSON.parse(String(posts().at(-1)?.[1].body))
  expect(body()).toMatchObject({
    build: '1787824347672',
    events: [{ schema_version: 2, props: { action: 'publish', stage: 'success', source: 'excel', changes: 2 } }],
  })
  expect(JSON.stringify(body())).not.toContain('secret')
  const first = body().events[0].event_id
  document.head.innerHTML = '<meta name="meetpr-build-id" content="1787824347673">'
  resumeAnalytics()
  await settle()
  expect(body().build).toBe('1787824347672')
  expect(body().events[0].event_id).toBe(first)
  const sent = posts().length
  login('D')
  resumeAnalytics()
  await settle()
  expect(posts()).toHaveLength(sent)
  expect(sessionStorage.getItem('mpw.operations') ?? '').not.toContain('tokenC')
})
it('sends a public invite without auth, referrer, or account identifiers', async () => {
  login('E')
  trackOnboarding('invite_landing_open', { device: 'desktop', in_wechat: false })
  await settle()
  const req = http.mock.calls.find(([path]) => path.endsWith('/events'))![1]
  expect(req).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
  expect(JSON.stringify(req)).not.toContain('tokenE')
  expect(req.headers).not.toHaveProperty('Authorization')
})

it('retains one account-bound operation across a delayed acknowledgement and does not erase a newer session', async () => {
  login('F')
  let ack!: (r: Response) => void
  http.mockImplementation(async (path) =>
    path.endsWith('config')
      ? Response.json({ enabled: true, sample_rate: 1 })
      : new Promise((resolve) => {
          ack = resolve
        }),
  )
  captureCoach().track('ready', 'success')
  await settle()
  const first = ack
  login('G')
  captureCoach().track('invite_copy', 'click')
  await settle()
  first(new Response(null, { status: 204 }))
  await settle()
  expect(sessionStorage.getItem('mpw.operations')).toContain('invite_copy')
  expect(sessionStorage.getItem('mpw.operations')).not.toContain('ready')
  ack(new Response(null, { status: 204 }))
  await settle()
  expect(sessionStorage.getItem('mpw.operations')).not.toContain('invite_copy')
})

it('records an encoder fixture for isolated ingestion replay only when requested', async () => {
  login('H')
  const tracker = captureCoach()
  const operation_id = tracker.id()
  tracker.track('plan_start', 'click', { source: 'excel', operation_id })
  tracker.track('publish', 'success', { source: 'excel', operation_id, active_ms: 230, changes: 3, unmatched: 0 })
  await settle()
  const post = http.mock.calls.find(([path]) => path.endsWith('/events'))
  const body = JSON.parse(String(post?.[1].body))
  expect(body.events).toHaveLength(2)
  if (process.env.MPR049_FIXTURE === '1') {
    const { writeFileSync } = await import('node:fs')
    writeFileSync('/tmp/mpr126-web.json', JSON.stringify(body))
  }
})

it('does not refetch configuration on every click or change the sample within a session', async () => {
  login('J')
  const tracker = captureCoach()
  tracker.track('video', 'click')
  await settle()
  tracker.track('video', 'first_frame')
  await settle()
  expect(http.mock.calls.filter(([url]) => url.endsWith('config'))).toHaveLength(1)
  expect(http.mock.calls.filter(([url]) => url.endsWith('/events'))).toHaveLength(2)
})
it('suppresses the send when consent expires while the configuration fetch is in flight', async () => {
  login('K')
  let resolveConfig!: (response: Response) => void
  http.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveConfig = resolve
      }),
  )
  const tracker = captureCoach()
  tracker.track('video', 'click')
  localStorage.removeItem('mpw.acceptedTerms')
  resolveConfig(Response.json({ enabled: true, sample_rate: 1 }))
  await settle()
  expect(http.mock.calls.filter(([url]) => url.endsWith('/events'))).toHaveLength(0)
})
