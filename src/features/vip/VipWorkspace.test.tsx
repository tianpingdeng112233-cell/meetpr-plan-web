import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { VipProvider, WorkspaceVipEntry } from './VipWorkspace'
import { api } from '../../api/client'
import { installLocalStorageMock } from '../../test/localStorageMock'

it('opens checkout over the preserved workspace on a trial video 402', async () => {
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
          JSON.stringify({ error: 'ENTITLEMENT_REQUIRED', reason: 'video_requires_vip', status: 'trial' }),
          { status: 402 },
        )
      if (url.endsWith('/tiers'))
        return Response.json({ tiers: [{ tier: 'growth', listCents: 44900, studentLimit: 25 }] })
      if (url.endsWith('/entitlement')) return Response.json({ status: 'trial', daysLeft: 16, boundStudents: 6 })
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
    expect(host.textContent).toContain('试用 · 剩 16 天')
    await act(async () => {
      await api.get('/uploads/v/url').catch(() => {})
    })
    expect(host.querySelector('dialog')?.textContent).toContain('试用期不含视频')
    expect(host.querySelector('input')?.value).toBe('教练正在编辑的计划')
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})

it.each(['workspace', 'accept endpoint'] as const)('keeps accept available before billing enforcement, then preserves a full-tier application through paid upgrade (limit from %s)', async (limitSource) => {
  const { RequestsPanel } = await import('../workspace/RequestsPage')
  const { useVip } = await import('./context')
  const { useEffect, useState } = await import('react')
  const makeRequest = () => ({
    id: 'req',
    display_name: '学员 G',
    masked_phone: '',
    submitted_at: '2026-12-03T08:00:00Z',
    onboarding: {},
  })
  type Request = import('../../api/types').CoachBindRequest
  function Workspace() {
    const { observeStudent } = useVip()
    const [rows, setRows] = useState([makeRequest() as Request])
    useEffect(() => observeStudent('bound'), [observeStudent])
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
          status: enforced ? 'vip' : 'expired',
          tier: paid ? 'growth' : 'starter',
          studentLimit: paid ? 25 : 10,
          boundStudents,
          daysLeft: 15,
          until: '2026-12-18',
          lastDates: { vipUntil: '2026-12-18' },
          lastTier: 'starter',
        })
      if (url.includes('/plan-imports/status'))
        return Response.json({ enabled: true, ...(enforced && { rule: 'per_student_daily' }) })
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
    expect(host.querySelector('.request-dialog')).toBeTruthy()
    enforced = true
    await act(async () =>
      root.render(
        <VipProvider key="on">
          <Workspace />
        </VipProvider>,
      ),
    )
    await click('接受')
    if (limitSource === 'accept endpoint') {
      await act(async () => host.querySelector<HTMLFormElement>('.request-dialog form')!.requestSubmit())
      expect(host.querySelector('.request-dialog')).toBeNull()
    }
    expect(host.querySelector('.request-card')).not.toBeNull()
    expect(host.querySelector('.pm-reason')?.textContent).toContain('升档后可接受学员 G，申请会保留')
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(host.textContent).toContain('已升到成长版')
    await click('好的')
    await click('接受')
    await act(async () => host.querySelector<HTMLFormElement>('.request-dialog form')!.requestSubmit())
    expect(accepts).toBe(1)
    expect(host.querySelector('.request-card')).toBeNull()
  } finally {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
