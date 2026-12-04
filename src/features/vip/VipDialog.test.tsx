import QRCode from 'qrcode'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installLocalStorageMock } from '../../test/localStorageMock'
import type { Entitlement } from '../../api/vip'
import { VipDialog } from './VipDialog'

const trial: Entitlement = {
  billingEnforced: true,
  status: 'trial',
  tier: null,
  studentLimit: null,
  boundStudents: 6,
  daysLeft: 16,
  until: '2026-12-19',
  graceUntil: '2026-12-22',
  trialImports: { used: 4, limit: 10 },
  lastTier: null,
  lastDates: { trialUntil: '2026-12-19', vipUntil: null, legacyFreeUntil: null },
}
let host: HTMLDivElement, root: Root
const paid = vi.fn()
let status = 'pending',
  sequence = 0,
  alreadyPaid = false
let supportQuote = false,
  quotedUntil = '2027-01-03',
  settledKind = 'upgrade'
let holdCheckout: Promise<void> | null = null
let holdPoll: Promise<void> | null = null
const requests: { path: string; body: Record<string, string> }[] = []
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  installLocalStorageMock()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  status = 'pending'
  sequence = 0
  alreadyPaid = false
  holdPoll = null
  holdCheckout = null
  requests.length = 0
  paid.mockClear()
  supportQuote = false
  quotedUntil = '2027-01-03'
  settledKind = 'upgrade'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, opts: RequestInit) => {
      const path = url.replace('/api', ''),
        body = JSON.parse(String(opts.body || '{}'))
      requests.push({ path, body })
      const list = ({ starter: 24900, growth: 44900, senior: 79900 } as Record<string, number>)[body.tier]
      const cents = body.coupon ? 27611 : body.kind === 'upgrade' ? 32450 : list
      const reply = (data: unknown, http = 200) => new Response(JSON.stringify(data), { status: http })
      if (path.endsWith('/tiers'))
        return reply({
          tiers: [
            { tier: 'starter', studentLimit: 10, listCents: 24800 },
            { tier: 'growth', studentLimit: 25, listCents: 44900 },
            { tier: 'senior', studentLimit: 50, listCents: 79900 },
          ],
        })
      if (body.coupon === 'OLD') return reply({ error: 'INVALID_COUPON', couponValid: false }, 422)
      if (path.endsWith('/quote') && supportQuote) return reply({ error: 'UPGRADE_NEEDS_SUPPORT' }, 422)
      if (path.endsWith('/quote'))
        return reply({
          listCents: list,
          creditCents: body.kind === 'upgrade' ? 12450 : 0,
          creditDays: 15,
          discountCents: body.coupon ? 4839 : 0,
          payableCents: cents,
          until: quotedUntil,
          couponValid: true,
          couponPercentOff: body.coupon ? 20 : null,
        })
      if (path.includes('?status=paid,refunded'))
        return reply({
          orders: [
            {
              id: 'a',
              tier: 'growth',
              kind: 'renew',
              status: 'paid',
              paid_at: '2026-12-03T05:00:00Z',
              payable_cents: 41234,
              channel: 'wechat',
            },
          ],
        })
      if (path.endsWith('/capacity-requests')) return reply({}, 201)
      if (path.endsWith('/orders') && holdCheckout) await holdCheckout
      if (path.endsWith('/orders') && alreadyPaid) return reply({ error: 'PAYMENT_ALREADY_RECEIVED' }, 409)
      if (path.includes('/orders/order') && holdPoll) await holdPoll
      if (path.endsWith('/orders'))
        return reply({
          orderId: 'order' + ++sequence,
          payableCents: cents,
          expiresAt: new Date(Date.now() + 15000).toISOString(),
          wechatCodeUrl: 'weixin://test/' + sequence,
          alipayPayUrl: 'https://stub.invalid/test',
        })
      if (path.includes('/orders/order'))
        return reply({ status, tier: 'growth', kind: settledKind, until: '2027-01-04', needsRefund: false })
      throw Error(path)
    }),
  )
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const render = async (e = trial, initial: 'pick' | 'upgrade' | 'account' = 'pick') => {
  await act(async () =>
    root.render(<VipDialog entitlement={e} initial={initial} onClose={() => {}} onPaid={paid} />),
  )
}
const button = (text: string) => [...host.querySelectorAll('button')].find((el) => el.textContent?.includes(text))!
const click = async (text: string) => {
  await act(async () => button(text).click())
}
it('locks lower renewal tiers and follows the quote for the selected higher tier', async () => {
  await render({ ...trial, status: 'vip', tier: 'growth', studentLimit: 25 })
  expect(button('入门版').disabled).toBe(true)
  expect(button('入门版').textContent).toContain('248')
  expect(requests.some((r) => r.path.endsWith('/quote') && r.body.tier === 'starter')).toBe(false)
  expect(button('入门版').textContent).toContain('有效期内不可降档')
  expect(button('去付款').textContent).toContain('449')
  await click('资深版')
  expect(button('去付款').textContent).toContain('324.50')
  expect(requests.at(-1)?.body).toMatchObject({ tier: 'senior', kind: 'upgrade' })
})

const starter: Entitlement = { ...trial, tier: 'starter', studentLimit: 10, status: 'vip' }
async function fillCoupon(value: string) {
  await act(async () => {
    const input = host.querySelector<HTMLInputElement>('input[aria-label="优惠码"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () =>
    host
      .querySelector<HTMLFormElement>('.pm-cp')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  )
}
it('fills the WeChat image with the payable code and leaves the white margin to its frame', async () => {
  await render()
  await click('去付款')
  const image = host.querySelector<HTMLImageElement>('img[alt="微信付款二维码"]')!
  const svg = new DOMParser().parseFromString(atob(image.src.split(',')[1]), 'image/svg+xml')
  const modules = QRCode.create('weixin://test/1', { errorCorrectionLevel: 'M' }).modules.size
  expect(svg.documentElement.getAttribute('viewBox')).toBe(`0 0 ${modules} ${modules}`)
})
it('shows backend credit, rejects an invalid coupon and replaces the QR and amount for a valid coupon', async () => {
  await render(starter, 'upgrade')
  expect(host.textContent).toContain('入门版剩 15 天抵扣')
  expect(host.textContent).toContain('324.50')
  const old = host.querySelector('.pm-qr img')?.getAttribute('src')
  expect(old).toBeTruthy()
  await click('使用优惠码')
  await fillCoupon('OLD')
  expect(host.textContent).toContain('优惠码无效或已过期')
  await fillCoupon('MEETPR20')
  expect(host.textContent).toContain('276.11')
  expect(host.textContent).toContain('48.39')
  expect(host.textContent).toContain('8 折')
  expect(host.querySelector('.pm-qr img')?.getAttribute('src')).not.toBe(old)
})
it('polls after two seconds and displays the actual paid period', async () => {
  vi.useFakeTimers()
  await render(starter, 'upgrade')
  status = 'paid'
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(host.textContent).toContain('已升到成长版')
  expect(host.textContent).toContain('2027 年 1 月 4 日')
  expect(paid).toHaveBeenCalledTimes(1)
})
it('expires a WeChat code, stops polling and replaces it on refresh', async () => {
  vi.useFakeTimers()
  await render()
  await click('去付款')
  expect(host.textContent).toContain('00:15 后失效')
  await act(async () => vi.advanceTimersByTimeAsync(15000))
  expect(host.textContent).toContain('二维码已失效')
  const calls = requests.length
  await act(async () => vi.advanceTimersByTimeAsync(6000))
  expect(requests.length).toBe(calls)
  await click('刷新二维码')
  expect(sequence).toBe(2)
  expect(host.textContent).toContain('00:15 后失效')
})
it('opens Alipay on selection and actively checks the order on 已完成付款', async () => {
  const replace = vi.fn()
  vi.stubGlobal(
    'open',
    vi.fn(() => ({ location: { replace } })),
  )
  await render()
  await click('去付款')
  expect(button('微信支付').querySelector('img')?.getAttribute('src')).toBe('/payments/wechat-pay.png')
  expect(button('支付宝').querySelector('img')?.getAttribute('src')).toBe('/payments/alipay.png')
  await click('支付宝')
  expect(replace).toHaveBeenCalledWith('https://stub.invalid/test')
  status = 'closed'
  await click('已完成付款')
  expect(requests.at(-1)?.path).toMatch(/\?refresh=true$/)
  expect(host.textContent).toContain('付款没有完成')
  await click('换微信付款')
  expect(host.textContent).toContain('微信扫码付款')
})

it('shows actual history and omits upgrade at the highest public tier', async () => {
  await render({ ...starter, tier: 'senior', studentLimit: 50 }, 'account')
  expect(host.textContent).toContain('我的 VIP')
  expect(host.textContent).toContain('续费成长版')
  expect(host.textContent).toContain('412.34')
  expect(button('升档')).toBeUndefined()
})
it('accepts a capacity request above 50 and confirms after submission', async () => {
  await render()
  await click('50 人以上？')
  const form = host.querySelector('form')!
  expect(form.checkValidity()).toBe(false)
  const [wechat, count] = [...form.querySelectorAll('input')]
  wechat.value = 'coach'
  count.value = '50'
  expect(form.checkValidity()).toBe(false)
  count.value = '80'
  await act(async () => form.requestSubmit())
  expect(requests.at(-1)?.body).toEqual({ wechat: 'coach', requestedStudents: 80 })
  expect(host.textContent).toContain('我们会在 3 个工作日内联系你')
})

it('quotes renewal from historical VIP dates after grace without inferring the kind from an order', async () => {
  await render({
    ...trial,
    status: 'expired',
    tier: null,
    until: null,
    lastTier: 'starter',
    lastDates: { trialUntil: null, legacyFreeUntil: null, vipUntil: '2026-11-28' },
  })
  expect(host.textContent).toContain('VIP 已于 11 月 28 日到期')
  expect(requests.filter((r) => r.path.endsWith('/quote')).map((r) => r.body.kind)).toEqual(['renew'])
})

it('settles the preceding order if changing channel discovers it was already paid', async () => {
  vi.stubGlobal(
    'open',
    vi.fn(() => null),
  )
  await render(starter, 'upgrade')
  status = 'paid'
  alreadyPaid = true
  await click('支付宝')
  expect(host.textContent).toContain('已升到成长版')
  expect(paid).toHaveBeenCalledTimes(1)
  expect(sequence).toBe(1)
})
it('queues the active check if an automatic lookup is in flight', async () => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'open',
    vi.fn(() => null),
  )
  await render()
  await click('去付款')
  await click('支付宝')
  let release!: () => void
  holdPoll = new Promise((resolve) => {
    release = resolve
  })
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  await click('已完成付款')
  await act(async () => {
    holdPoll = null
    release()
  })
  expect(requests.at(-1)?.path).toMatch(/\?refresh=true$/)
})
it('keeps the applied coupon when retrying a closed order', async () => {
  vi.useFakeTimers()
  await render(starter, 'upgrade')
  await click('使用优惠码')
  await fillCoupon('MEETPR20')
  status = 'closed'
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  status = 'pending'
  await click('重新付款')
  expect(requests.at(-1)?.body.coupon).toBe('MEETPR20')
})

it('shows the full-tier reason as well as the active renewal lock', async () => {
  await render({ ...starter, tier: 'growth', studentLimit: 25, boundStudents: 14 })
  expect(button('入门版').textContent).toContain('已带 14 位')
  expect(button('入门版').textContent).toContain('有效期内不可降档')
})
it('opens the single-screen upgrade from My VIP without a back arrow', async () => {
  await render(starter, 'account')
  await click('升档')
  expect(host.querySelector('h3')?.textContent).toBe('升档')
  expect(host.querySelector('[aria-label="返回"]')).toBeNull()
  expect(host.querySelector('[aria-label="关闭"]')).not.toBeNull()
})
it('does not generate an order when upgrade credit needs support', async () => {
  supportQuote = true
  await render(starter, 'upgrade')
  expect(host.textContent).toContain('这次升档需要客服处理，请联系 support@meetpr.cn')
  expect(sequence).toBe(0)
  expect(host.querySelector('.pm-qr')).toBeNull()
  expect(host.textContent).not.toContain('使用优惠码')
  expect(host.textContent).not.toContain('支付宝')
})
it.each([
  ['trial', 'open', '2027-02-28', '从今天起一个月', 'VIP 已开通'],
  ['vip', 'renew', '2027-03-28', '在原有效期后顺延一个月', '已续费'],
  ['vip_grace', 'renew', '2027-02-28', '从今天起一个月', '已续费'],
  ['expired', 'renew', '2027-02-28', '从今天起一个月', '已续费'],
] as const)(
  'uses the quoted period for %s and the settled period for success',
  async (state, kind, until, note, title) => {
    vi.useFakeTimers()
    quotedUntil = until
    settledKind = kind
    await render({
      ...trial,
      status: state,
      tier: state === 'vip' || state === 'vip_grace' ? 'growth' : null,
      studentLimit: state === 'vip' ? 25 : null,
      lastTier: state === 'trial' ? null : 'growth',
      lastDates: { vipUntil: state === 'trial' ? null : '2027-02-28', trialUntil: null, legacyFreeUntil: null },
    })
    await click('去付款')
    expect(host.textContent).toContain(note)
    expect(host.textContent).toContain(until === '2027-03-28' ? '2027 年 3 月 28 日' : '2027 年 2 月 28 日')
    expect(requests.at(-1)?.body.kind).toBe(kind)
    status = 'paid'
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(host.querySelector('h3')?.textContent).toBe(title)
    expect(host.textContent).toContain('2027 年 1 月 4 日')
  },
)
it('keeps the checkout price consistent after returning to the tiers with an applied coupon', async () => {
  await render()
  await click('去付款')
  await click('使用优惠码')
  await fillCoupon('MEETPR20')
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="返回"]')!.click())
  await click('资深版')
  expect(button('去付款').textContent).toContain('276.11')
  expect(requests.at(-1)?.body).toMatchObject({ coupon: 'MEETPR20', tier: 'senior' })
})
it('does not create a second renewal if a notification settled the visible order before switching channels', async () => {
  vi.stubGlobal(
    'open',
    vi.fn(() => null),
  )
  await render({ ...starter, tier: 'growth', studentLimit: 25 })
  await click('去付款')
  settledKind = 'renew'
  status = 'paid'
  await click('支付宝')
  expect(host.textContent).toContain('已续费')
  expect(sequence).toBe(1)
})

it('stops queued channel changes when a superseded request discovers a settled renewal', async () => {
  vi.stubGlobal(
    'open',
    vi.fn(() => null),
  )
  await render({ ...starter, tier: 'growth', studentLimit: 25 })
  await click('去付款')
  let release!: () => void
  holdCheckout = new Promise((resolve) => {
    release = resolve
  })
  await click('支付宝')
  await click('微信支付')
  settledKind = 'renew'
  status = 'paid'
  alreadyPaid = true
  await act(async () => {
    holdCheckout = null
    release()
  })
  expect(requests.filter((r) => r.path.endsWith('/orders'))).toHaveLength(2)
  expect(host.textContent).toContain('已续费')
})
