import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { VipProvider, WorkspaceVipEntry } from './VipWorkspace'
import { api } from '../../api/client'
import { useVip } from './context'
import { installLocalStorageMock } from '../../test/localStorageMock'

const measurement = vi.hoisted(() => vi.fn())
vi.mock('../../analytics/coach', () => ({ captureCoach: () => ({ track: measurement, id: () => 'operation' }) }))

it.each(['expired', 'trial'] as const)('opens checkout with expiry copy over the preserved workspace on a %s video 402', async status => {
  measurement.mockClear()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/url'))
        return new Response(
          JSON.stringify({ error: 'ENTITLEMENT_REQUIRED', reason: 'video_requires_vip', status }),
          { status: 402 },
        )
      if (url.endsWith('/tiers'))
        return Response.json({ tiers: [{ tier: 'growth', listCents: 44900, studentLimit: 25 }] })
      if (url.endsWith('/entitlement')) return Response.json({ billingEnforced: true, status, daysLeft: status === 'trial' ? 16 : 0, boundStudents: 6 })
      return Response.json({ listCents: 44900, payableCents: 44900 })
    }),
  )
  try {
    await act(async () =>
      root.render(
        <VipProvider>
          <WorkspaceVipEntry />
          <input defaultValue="教练正在编辑的计划" />
        </VipProvider>,
      ),
    )
    if (status === 'trial') expect(host.textContent).toContain('试用 · 剩 16 天')
    await act(async () => {
      await api.get('/uploads/v/url').catch(() => {})
    })
    const dialog = host.querySelector('dialog')?.textContent
    expect(dialog).not.toContain('试用期不含视频')
    expect(dialog).toContain('试用已结束')
    expect(dialog).toContain('开通后可继续看视频')
    expect(measurement.mock.calls).toEqual([['limit', 'blocked']])
    expect(host.querySelector('input')?.value).toBe('教练正在编辑的计划')
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})

it.each(['empty expired', 'trial', 'failed request'] as const)('keeps the workspace free of billing UI for %s, even after a 402', async mode => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  const host = document.createElement('div')
  const root = createRoot(host)
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement')) {
      if (mode === 'failed request') return new Response(null, { status: 503 })
      return Response.json({
        billingEnforced: false, status: mode === 'trial' ? 'trial' : 'expired', daysLeft: 0,
        lastDates: { trialUntil: null, vipUntil: null, legacyFreeUntil: null }, lastTier: null,
      })
    }
    if (url.endsWith('/uploads/v/url')) return Response.json({ error: 'ENTITLEMENT_REQUIRED', reason: 'video_requires_vip', status: 'expired' }, { status: 402 })
    if (url.endsWith('/tiers')) return Response.json({ tiers: [] })
    return Response.json({ listCents: 44900, payableCents: 44900 })
  })
  vi.stubGlobal('fetch', fetch)
  try {
    await act(async () => root.render(<VipProvider><WorkspaceVipEntry /><WorkspaceVipEntry banner /><main>工作台</main></VipProvider>))
    expect(host.textContent).toBe('工作台')
    await act(async () => { await api.get('/uploads/v/url').catch(() => {}) })
    expect(host.textContent).toBe('工作台')
    expect(host.querySelector('.vip-pill, .vip-banner, dialog')).toBeNull()
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it.each([true, false])('waits for the initial billing flag (%s) before handling an early video 402', async billingEnforced => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  const host = document.createElement('div')
  const root = createRoot(host)
  let finish!: (r: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement')) return pending
    if (url.endsWith('/uploads/v/url')) return Response.json({ error: 'ENTITLEMENT_REQUIRED', reason: 'video_requires_vip', status: 'expired' }, { status: 402 })
    if (url.endsWith('/tiers')) return Response.json({ tiers: [] })
    return Response.json({ listCents: 44900, payableCents: 44900 })
  }))
  try {
    await act(async () => root.render(<VipProvider><WorkspaceVipEntry /></VipProvider>))
    await act(async () => { await api.get('/uploads/v/url').catch(() => {}) })
    expect(host.textContent).toBe('')
    await act(async () => finish(Response.json({ billingEnforced, status: 'expired', boundStudents: 0 })))
    expect(Boolean(host.querySelector('dialog'))).toBe(billingEnforced)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it.each(['disabled', 'unavailable'] as const)('dismisses an open billing dialog if the next entitlement read is %s', async mode => {
  const host = document.createElement('div')
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  let enabled = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement')) return !enabled && mode === 'unavailable'
      ? new Response(null, { status: 503 })
      : Response.json({ billingEnforced: enabled, status: 'trial', boundStudents: 0 })
    if (url.endsWith('/tiers')) return Response.json({ tiers: [] })
    return Response.json({ listCents: 44900, payableCents: 44900 })
  }))
  function Workspace() {
    const { refresh } = useVip()
    return <><button onClick={() => refresh()}>刷新工作台</button><WorkspaceVipEntry /><WorkspaceVipEntry banner /></>
  }
  try {
    await act(async () => root.render(<VipProvider><Workspace /></VipProvider>))
    await act(async () => host.querySelector<HTMLButtonElement>('.vip-pill')!.click())
    expect(host.querySelector('dialog')).not.toBeNull()
    enabled = false
    await act(async () => host.querySelector('button')!.click())
    expect(host.textContent).toBe('刷新工作台')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it.each(['workspace', 'accept endpoint'] as const)('keeps accept available before billing enforcement, then preserves a full-tier application through paid upgrade (limit from %s)', async (limitSource) => {
  const { RequestsPanel } = await import('../workspace/RequestsPage')
  const { useState } = await import('react')
  const makeRequest = () => ({
    id: 'req',
    display_name: '学员 G',
    masked_phone: '',
    submitted_at: '2026-12-03T08:00:00Z',
    onboarding: {},
  })
  type Request = import('../../api/types').CoachBindRequest
  function Workspace() {
    const [rows, setRows] = useState([makeRequest() as Request])
    return (
      <>
        <WorkspaceVipEntry />
        <WorkspaceVipEntry banner />
        <RequestsPanel requests={rows} onRequestsChanged={setRows} onAccepted={() => {}} />
      </>
    )
  }
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  vi.useFakeTimers()
  let boundStudents = limitSource === 'workspace' ? 10 : 9
  let enforced = false,
    paid = false,
    accepts = 0
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/entitlement'))
        return Response.json({
          billingEnforced: enforced,
          status: enforced ? 'vip' : 'expired',
          tier: paid ? 'growth' : 'starter',
          studentLimit: paid ? 25 : 10,
          boundStudents,
          daysLeft: 15,
          until: '2026-12-18',
          lastDates: { vipUntil: '2026-12-18' },
          lastTier: 'starter',
        })
      if (url.endsWith('/quote'))
        return Response.json({
          listCents: 44900,
          creditDays: 15,
          creditCents: 12450,
          discountCents: 0,
          payableCents: 32450,
          until: '2027-01-03',
          couponPercentOff: null,
        })
      if (url.endsWith('/orders'))
        return Response.json({
          orderId: 'one',
          wechatCodeUrl: 'weixin://test',
          expiresAt: new Date(Date.now() + 900000).toISOString(),
          payableCents: 32450,
        })
      if (url.endsWith('/orders/one')) {
        paid = true
        return Response.json({
          status: 'paid',
          tier: 'growth',
          kind: 'upgrade',
          until: '2027-01-03',
          needsRefund: false,
        })
      }
      if (url.endsWith('/accept')) {
        if (!paid && enforced && limitSource === 'accept endpoint') {
          boundStudents = 10
          return Response.json({ error: 'ENTITLEMENT_REQUIRED', reason: 'student_limit', status: 'vip', limit: 10 }, { status: 402 })
        }
        accepts++
        return Response.json({})
      }
      throw Error(url)
    }),
  )
  const click = async (label: string) =>
    act(async () => {
      ;[...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click()
    })
  try {
    await act(async () =>
      root.render(
        <VipProvider key="off">
          <Workspace />
        </VipProvider>,
      ),
    )
    expect(host.querySelector('.vip-banner')).toBeNull()
    await click('接受')
    expect(accepts).toBe(1)
    enforced = true
    await act(async () =>
      root.render(
        <VipProvider key="on">
          <Workspace />
        </VipProvider>,
      ),
    )
    await click('接受')
    expect(host.querySelector('.request-card')).not.toBeNull()
    expect(host.querySelector('.pm-reason')?.textContent).toContain('升档后可接受学员 G，申请会保留')
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(host.textContent).toContain('已升到成长版')
    await click('好的')
    await click('接受')
    expect(accepts).toBe(2)
    expect(host.querySelector('.request-card')).toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
