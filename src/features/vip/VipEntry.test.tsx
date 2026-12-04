import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { VipEntry } from './VipEntry'
import { VipContext } from './context'
import { WorkspaceVipEntry } from './VipWorkspace'
import type { Entitlement } from '../../api/vip'

const base: Entitlement = {
  status: 'vip',
  tier: 'growth',
  until: '2026-12-10',
  studentLimit: 25,
  boundStudents: 14,
  graceUntil: '2026-12-13',
  daysLeft: 16,
  trialImports: null,
  lastDates: { trialUntil: '2026-12-10', vipUntil: null, legacyFreeUntil: '2026-12-10' },
  lastTier: null,
}
describe('工作台 VIP 入口', () => {
  it('only admits paid VIP grace in the entitlement contract', () => {
    expectTypeOf<Extract<Entitlement['status'], `${string}_grace`>>().toEqualTypeOf<'vip_grace'>()
  })

  it('opens tier selection from the locked banner when the free month ends', () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    const onOpen = vi.fn()
    const expired: Entitlement = {
      ...base, status: 'expired', tier: null, until: null, graceUntil: null, daysLeft: 0,
      lastDates: { trialUntil: null, vipUntil: null, legacyFreeUntil: '2026-12-10' },
    }
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    try {
      act(() => root.render(<VipEntry entitlement={expired} banner onOpen={onOpen} />))
      const banner = host.querySelector('.vip-banner.locked')
      expect(banner?.querySelector('strong')?.textContent).toBe('免费期已结束')
      expect(banner?.querySelector('span')?.textContent).toBe('免费期已结束 · 已暂停新建、发布计划和看视频')
      const open = banner?.querySelector('button')
      expect(open?.textContent).toBe('开通 VIP')
      act(() => open!.click())
      expect(onOpen).toHaveBeenCalledWith('pick')
    } finally {
      act(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })

  it.each([
    [{ status: 'trial', tier: null }, '试用 · 剩 16 天', false],
    [{}, 'VIP · 成长版', false],
    [{ daysLeft: 7 }, '12/10 到期', false],
    [{ status: 'legacy_free', daysLeft: 28 }, '免费 · 剩 28 天', false],
    [{ status: 'vip_grace' }, '12 月 14 日起暂停新建、发布计划和看视频', true],
    [
      {
        status: 'expired',
        lastTier: 'growth',
        lastDates: { trialUntil: null, legacyFreeUntil: null, vipUntil: '2026-12-10' },
      },
      'VIP 已到期',
      true,
    ],
    [
      {
        status: 'expired',
        tier: null,
        lastDates: { trialUntil: '2026-12-10', vipUntil: null, legacyFreeUntil: null },
      },
      '试用已结束',
      true,
    ],
    [
      {
        status: 'expired',
        tier: null,
        until: null,
        graceUntil: null,
        lastDates: { trialUntil: null, legacyFreeUntil: '2026-12-10', vipUntil: null },
      },
      '免费期已结束',
      true,
    ],
  ] as const)('renders the server state %j', (patch, label, banner) => {
    const e = { ...base, ...patch }
    expect(renderToStaticMarkup(<VipEntry entitlement={e} banner={banner} onOpen={() => {}} />)).toContain(label)
    expect(renderToStaticMarkup(<VipEntry entitlement={e} banner={!banner} onOpen={() => {}} />)).toBe('')
  })
})

it.each([
  [{ status: 'trial' }, '试用 · 剩 16 天'],
  [{ status: 'legacy_free' }, '免费 · 剩 16 天'],
  [{ status: 'vip' }, 'VIP · 成长版'],
  [{ status: 'vip', daysLeft: 7 }, '12/10 到期'],
] as const)('keeps voluntary payment available before enforcement for %j', (patch, label) => {
  const value = {
    state: { ...base, ...patch },
    enforced: false,
    observeStudent: () => {},
    open: () => {},
    refresh: () => {},
    paidVersion: 0,
    overviewVersion: 0,
  }
  expect(renderToStaticMarkup(
    <VipContext.Provider value={value}><WorkspaceVipEntry /></VipContext.Provider>
  )).toContain(label)
})
