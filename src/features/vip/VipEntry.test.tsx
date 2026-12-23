import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import { VipEntry } from './VipEntry'
import type { Entitlement } from '../../api/vip'

const base: Entitlement = {
  billingEnforced: true,
  status: 'vip',
  tier: 'growth',
  until: '2026-12-10',
  studentLimit: 25,
  boundStudents: 14,
  graceUntil: null,
  daysLeft: 16,
  trialImports: null,
  lastDates: { trialUntil: '2026-12-10', vipUntil: null, legacyFreeUntil: '2026-12-10' },
  lastTier: null,
}
describe('工作台 VIP 入口', () => {
  it('uses the locked banner immediately after the last active day', () => {
    expectTypeOf<Entitlement['status']>().toEqualTypeOf<'vip' | 'trial' | 'legacy_free' | 'expired'>()
    expectTypeOf<Entitlement['graceUntil']>().toBeNull()
    const expired: Entitlement = {
      ...base, status: 'expired', until: null, daysLeft: 0, tier: null, lastTier: 'growth',
      lastDates: { ...base.lastDates, vipUntil: base.until },
    }
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(<VipEntry entitlement={expired} banner onOpen={vi.fn()} />)
    expect(host.querySelector('.vip-banner.locked')?.textContent).toBe('VIP 已到期 · 已暂停新建、发布计划和看视频续费')
  })

  it.each([
    ['vip', 7, 'VIP 12/10 到期 续费', 'warn'],
    ['vip', 4, 'VIP 12/10 到期 续费', 'warn'],
    ['vip', 3, 'VIP 12/10 到期 续费', 'urgent'],
    ['vip', 1, 'VIP 12/10 到期 续费', 'urgent'],
    ['vip', 0, 'VIP 12/10 到期 续费', 'urgent'],
    ['trial', 4, '试用 · 剩 4 天', ''],
    ['trial', 2, '试用 · 剩 2 天', 'urgent'],
    ['trial', 0, '试用今天到期', 'urgent'],
    ['legacy_free', 3, '免费 · 剩 3 天', 'urgent'],
    ['legacy_free', 0, '免费期今天到期', 'urgent'],
  ] as const)('shows the %s pill at %i days without a banner', (status, daysLeft, label, tone) => {
    const e = { ...base, status, daysLeft }
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(<VipEntry entitlement={e} banner={false} onOpen={vi.fn()} />)
    const pill = host.querySelector('button')
    expect(pill?.textContent).toBe(label)
    expect(pill?.className).toBe(('vip-pill ' + tone).trim())
    expect(renderToStaticMarkup(<VipEntry entitlement={e} banner onOpen={vi.fn()} />)).toBe('')
  })

  it('keeps the regular renewal warning when the free month lasts longer', () => {
    const e = { ...base, daysLeft: 2, lastDates: { ...base.lastDates, legacyFreeUntil: '2027-06-10' } }
    const markup = renderToStaticMarkup(<VipEntry entitlement={e} banner={false} onOpen={vi.fn()} />)
    expect(markup).toContain('vip-pill warn')
  })

  it('hides the pill and locked banner with billing disabled', () => {
    const e = { ...base, billingEnforced: false, daysLeft: 2 }
    expect(renderToStaticMarkup(<VipEntry entitlement={e} banner={false} onOpen={vi.fn()} />)).toBe('')
    expect(renderToStaticMarkup(<VipEntry entitlement={{ ...e, status: 'expired' }} banner onOpen={vi.fn()} />)).toBe('')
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
