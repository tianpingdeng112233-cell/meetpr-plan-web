import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { VipProvider, WorkspaceVipEntry } from './VipWorkspace'
import { api } from '../../api/client'
import { useVip } from './context'
import { installLocalStorageMock } from '../../test/localStorageMock'
import { TrainingAlertToasts } from '../workspace/TrainingAlertToasts'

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

it('prioritizes a video 402 over a stale background read, including another return while blocked', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  const host = document.createElement('div')
  const root = createRoot(host)
  let finishRefresh!: (r: Response) => void
  let finishGate!: (r: Response) => void
  const active = () => Response.json({ billingEnforced: true, status: 'trial', daysLeft: 1, until: '2026-12-26' })
  const entitlement = vi.fn().mockResolvedValueOnce(active())
    .mockReturnValueOnce(new Promise<Response>(resolve => { finishRefresh = resolve }))
    .mockReturnValueOnce(new Promise<Response>(resolve => { finishGate = resolve }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement')) return entitlement()
    if (url.endsWith('/url')) return Response.json({ error: 'ENTITLEMENT_REQUIRED', reason: 'video_requires_vip' }, { status: 402 })
    if (url.endsWith('/tiers')) return Response.json({ tiers: [] })
    return Response.json({ listCents: 44900, payableCents: 44900 })
  }))
  try {
    await act(async () => root.render(<VipProvider><WorkspaceVipEntry banner /></VipProvider>))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => { await api.get('/uploads/v/url').catch(() => {}) })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await act(async () => finishGate(Response.json({ billingEnforced: true, status: 'expired', boundStudents: 1 })))
    expect(host.querySelector('.pm-reason')?.textContent).toContain('开通后可继续看视频')
    await act(async () => finishRefresh(active()))
    expect(host.querySelector('.vip-banner')?.textContent).toContain('试用已结束')
    expect(entitlement).toHaveBeenCalledTimes(3)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('refreshes on return and every ten visible minutes, keeping the last entitlement on failure', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  vi.useFakeTimers()
  const host = document.createElement('div')
  const root = createRoot(host)
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const change = (value: DocumentVisibilityState) => act(async () => {
    visibility.mockReturnValue(value)
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const interval = 10 * 60_000
  const trial = (daysLeft: number) => Response.json({ billingEnforced: true, status: 'trial', until: '2026-12-26', daysLeft })
  const fetch = vi.fn().mockResolvedValueOnce(trial(3)).mockResolvedValueOnce(trial(2))
    .mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(trial(0))
    .mockResolvedValueOnce(Response.json({ billingEnforced: true, status: 'expired', daysLeft: 0 }))
  vi.stubGlobal('fetch', fetch)
  try {
    await act(async () => root.render(<VipProvider><WorkspaceVipEntry /><WorkspaceVipEntry banner /></VipProvider>))
    expect(host.textContent).toBe('试用 · 剩 3 天')
    await act(async () => vi.advanceTimersByTimeAsync(interval - 1))
    expect(fetch).toHaveBeenCalledOnce()
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(host.textContent).toBe('试用 · 剩 2 天')
    await change('hidden')
    await act(async () => vi.advanceTimersByTimeAsync(interval))
    expect(fetch).toHaveBeenCalledTimes(2)
    await change('visible')
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(host.textContent).toBe('试用 · 剩 2 天')
    await change('hidden')
    await change('visible')
    expect(host.textContent).toBe('试用今天到期')
    await act(async () => vi.advanceTimersByTimeAsync(interval))
    expect(host.querySelector('.vip-banner.locked')?.textContent).toContain('试用已结束')
    expect(host.querySelector('.vip-pill')).toBeNull()
  } finally {
    act(() => root.unmount())
    visibility.mockRestore()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it.each(['disabled', 'unavailable'] as const)('only dismisses a dialog on confirmed billing shutdown (refresh %s)', async mode => {
  const host = document.createElement('div')
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  let enabled = true
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement')) return !enabled && mode === 'unavailable'
      ? new Response(null, { status: 503 })
      : Response.json({ billingEnforced: enabled, status: 'trial', boundStudents: 0, daysLeft: 2, until: '2026-12-26' })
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
    const dialog = host.querySelector('dialog')
    expect(dialog).not.toBeNull()
    enabled = false
    await act(async () => host.querySelector('button')!.click())
    if (mode === 'disabled') expect(host.textContent).toBe('刷新工作台')
    else {
      expect(host.querySelector('.vip-pill')?.textContent).toBe('试用 · 剩 2 天')
      expect(host.querySelector('dialog')).toBe(dialog)
    }
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it.each([
  ['vip', 'success'], ['trial', 'success'], ['vip', 'offline'],
] as const)('keeps checkout open and clears the %s reminder on payment (refresh %s)', async (status, refresh) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  vi.useFakeTimers()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const until = '2027-01-26'
  let endDate = '2026-12-26'
  let daysLeft = 3
  let orders = 0
  let offline = refresh === 'offline'
  const renew = status === 'vip'
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/entitlement') && endDate === until && offline) return new Response(null, { status: 503 })
    if (url.endsWith('/entitlement')) return Response.json({
      billingEnforced: true, status: endDate === until ? 'vip' : status, daysLeft, until: endDate,
      tier: renew || endDate === until ? 'growth' : null, studentLimit: 25, boundStudents: 1,
      lastDates: { vipUntil: endDate },
    })
    if (url.endsWith('/tiers')) return Response.json({ tiers: [{ tier: 'growth', listCents: 44900, studentLimit: 25 }] })
    if (url.endsWith('/quote')) return Response.json({ listCents: 44900, payableCents: 44900, until })
    if (url.endsWith('/orders')) {
      orders++
      return Response.json({
        orderId: 'one', wechatCodeUrl: 'weixin://test', payableCents: 44900,
        expiresAt: new Date(Date.now() + 900000).toISOString(),
      })
    }
    if (url.endsWith('/orders/one')) {
      endDate = until
      daysLeft = 33
      return Response.json({ status: 'paid', tier: 'growth', kind: renew ? 'renew' : 'open', until, needsRefund: false })
    }
    throw Error(url)
  }))
  try {
    await act(async () => root.render(<VipProvider>
      <WorkspaceVipEntry />
      <TrainingAlertToasts coachId="coach" cards={[]} batch={[]} studentName={String} exerciseName={String}
        onView={vi.fn()} onPlanNext={vi.fn()} onDismiss={vi.fn()} onCollapse={vi.fn()} onClear={vi.fn()} />
    </VipProvider>))
    const action = document.querySelector<HTMLButtonElement>('.training-alert-action')!
    expect(action.textContent).toBe(renew ? '续费' : '开通 VIP')
    await act(async () => action.click())
    expect(host.querySelector('.pm--pick h3')?.textContent).toBe(action.textContent)
    await act(async () => host.querySelector<HTMLButtonElement>('.pm--pick .pm-btn')!.click())
    const qr = host.querySelector('.pm--pay .pm-qr')
    expect(qr).not.toBeNull()
    daysLeft = 2
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(host.querySelector('.pm--pay .pm-qr')).toBe(qr)
    expect(orders).toBe(1)
    expect(host.querySelector('.vip-pill.urgent')).not.toBeNull()
    expect(document.querySelector('.training-alert-card')?.textContent).toContain('还剩 2 天')
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(host.querySelector('.pm--res h3')?.textContent).toBe(renew ? '已续费' : 'VIP 已开通')
    expect(host.querySelector('.vip-pill.urgent, .training-alert-count')).toBeNull()
    expect(document.querySelector('.training-alert-stack')).toBeNull()
    if (offline) {
      offline = false
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    }
    expect(host.querySelector('.vip-pill')?.textContent).toBe('VIP · 成长版')
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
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
