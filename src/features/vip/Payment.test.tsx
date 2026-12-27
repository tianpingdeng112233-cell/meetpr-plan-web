import { act, useRef, useState } from 'react'
import { expect, it, vi } from 'vitest'
import { Payment, type CheckoutSession } from './Payment'
import type { Channel, Entitlement, Receipt } from '../../api/vip'
import { ui, reply, failure } from '../referral/testUI'

const { host, requests, fetcher, render, click, input, fill } = ui()
const base = {
  listCents: 44900,
  payableCents: 44900,
  until: '2099-02-20',
  periodStart: '2099-01-20',
  nth: 1,
  referralState: 'none',
}
const applied = {
  ...base,
  referralState: 'applied',
  referralPercentOff: 20,
  referralDiscountCents: 8980,
  payableCents: 35920,
}
const stacked = { ...applied, couponPercentOff: 20, discountCents: 7184, payableCents: 28736 }
function Pay({
  channel = 'wechat',
  result = () => {},
  status = 'trial',
  upgrade = false,
  tier = 'growth',
  initialCoupon = '',
}: {
  channel?: Channel
  result?: (receipt: Receipt) => void
  status?: Entitlement['status']
  upgrade?: boolean
  tier?: 'growth' | 'senior'
  initialCoupon?: string
}) {
  const [coupon, set] = useState(initialCoupon)
  const session = useRef<CheckoutSession>({ lastId: null, settled: null })
  const e = {
    status,
    until: '2099-02-20',
    tier: upgrade ? 'starter' : 'growth',
    studentLimit: upgrade ? 10 : 25,
  } as Entitlement
  return (
    <Payment
      tier={tier}
      e={e}
      channel={channel}
      session={session}
      coupon={coupon}
      applyCoupon={set}
      switchChannel={() => {}}
      onReceived={() => {}}
      onResult={result}
    />
  )
}
function pricing(quote: Record<string, unknown>, conflicts = 0, code?: Response) {
  fetcher.mockImplementation((path, body) => {
    if (path.endsWith('/code') && code) return code
    if (path.endsWith('/quote')) return reply(quote)
    if (path.endsWith('/orders')) {
      if (conflicts-- > 0) return failure('QUOTE_CHANGED', 409)
      return reply({
        orderId: 'order',
        payableCents: quote.payableCents,
        wechatCodeUrl: 'weixin://fixture',
        expiresAt: new Date(Date.now() + 60000),
      })
    }
    return reply({ status: 'pending', coupon: body.coupon })
  })
}
const orders = () => requests.filter((r) => r.path.endsWith('/orders'))
it('4 首付按报价展示推荐减额与试用顺延，锁定应付', async () => {
  pricing(applied)
  await render(<Pay />)
  expect(host.textContent).toContain(
    '成长版 一个月¥449.00好友推荐 · 第 1 次付费 8 折− ¥89.80使用优惠码应付¥359.20',
  )
  expect(host.textContent).toContain('开通后，VIP 有效期至2099 年 2 月 20 日试用 1 月 20 日结束')
  expect(orders()[0].body.expectedPayableCents).toBe(35920)
})
it('4b 推荐叠优惠码并可移除', async () => {
  pricing(applied)
  await render(<Pay />)
  await click('使用优惠码')
  await fill('优惠码', 'save20')
  pricing(stacked)
  await click('使用')
  expect(host.textContent).toContain('− ¥71.84应付¥287.36')
  pricing(applied)
  await click('×')
  expect(orders().at(-1)?.body.coupon).toBeUndefined()
})
it('5 先用优惠码再填推荐码，保留优惠码重新报价', async () => {
  pricing({ ...base, referralCodeAllowed: true })
  await render(<Pay status="legacy_free" />)
  expect(host.textContent).toContain('免费期 1 月 20 日结束')
  await fill('推荐码或优惠码', 'save20')
  pricing(
    { ...base, referralCodeAllowed: true, payableCents: 35920, discountCents: 8980, couponPercentOff: 20 },
    0,
    reply({ type: 'coupon' }),
  )
  await click('使用')
  await fill('推荐码', 'ab23cd')
  pricing(stacked, 0, reply({ type: 'referral' }))
  await click('使用')
  expect(requests.filter((r) => r.path === '/coach/vip/code').map((r) => r.body)).toEqual([
    { code: 'SAVE20' },
    { code: 'AB23CD' },
  ])
  expect(orders().at(-1)?.body).toMatchObject({ coupon: 'SAVE20', expectedPayableCents: 28736 })
  expect(input('推荐码')).toBeNull()
})
it.each([
  ['INVALID_CODE', '推荐码或优惠码无效'],
  ['REFERRAL_OWN_CODE', '不能填自己的推荐码'],
  ['REFERRAL_ALREADY_SET', '已有推荐人，不能更换'],
  ['REFERRAL_ALREADY_PAID', '已付过费，不能再填推荐码'],
])('5 填码拒绝 %s', async (code, reason) => {
  pricing({ ...base, referralCodeAllowed: true }, 0, failure(code))
  await render(<Pay />)
  await fill('推荐码或优惠码', 'bad')
  await click('使用')
  expect(host.textContent).toContain(reason)
  expect(orders()).toHaveLength(code === 'REFERRAL_ALREADY_SET' ? 2 : 1)
})
it('6 二次续费只显示一次当前有效期', async () => {
  pricing({ ...applied, nth: 2, referralPercentOff: 10, referralDiscountCents: 4490, payableCents: 40410 })
  await render(<Pay status="vip" />)
  expect(host.textContent).toContain('第 2 次付费 9 折− ¥44.90使用优惠码应付¥404.10')
  expect(host.textContent?.match(/原到期日/g)).toHaveLength(1)
  expect(host.textContent).toContain('续费后，VIP 有效期至')
  expect(host.textContent).toContain('原到期日 2 月 20 日')
  expect(host.textContent).not.toMatch(/顺延|一个月后|加一个月|当前有效期/)
})
it('升档先抵扣再展示推荐与优惠', async () => {
  pricing({
    ...stacked,
    creditDays: 3,
    creditCents: 1000,
    referralDiscountCents: 8780,
    discountCents: 7024,
    payableCents: 28096,
  })
  await render(<Pay status="vip" upgrade initialCoupon="SAVE20" />)
  expect(host.textContent).toContain('剩 3 天抵扣− ¥10.00好友推荐')
  expect(host.textContent).toContain('− ¥87.80优惠码')
  expect(host.textContent).toContain('− ¥70.24应付¥280.96')
})
it('资深版首付叠优惠码按报价显示 ¥511.36', async () => {
  pricing({
    ...stacked,
    listCents: 79900,
    referralDiscountCents: 15980,
    discountCents: 12784,
    payableCents: 51136,
  })
  await render(<Pay tier="senior" initialCoupon="SAVE20" />)
  expect(host.textContent).toContain('资深版 一个月¥799.00')
  expect(host.textContent).toContain('− ¥127.84应付¥511.36')
})
it('7 QUOTE_CHANGED 自动重报满额原价并换码', async () => {
  pricing({ ...base, referralState: 'quota_full', quotaTotal: 20 }, 1)
  fetcher.mockReturnValueOnce(reply(applied))
  await render(<Pay />)
  expect(orders().map((r) => r.body.expectedPayableCents)).toEqual([35920, 44900])
  expect(host.textContent).toContain('好友推荐20 个名额已满使用优惠码应付¥449.00')
  expect(host.textContent).toContain('微信扫码付款')
})
it('QUOTE_CHANGED 连续两次停止并允许手动重试', async () => {
  pricing(applied, 2)
  await render(<Pay />)
  expect(orders()).toHaveLength(2)
  await click('重试')
  expect(host.textContent).toContain('微信扫码付款')
})
it.each([undefined, 1])('老后端或双关保留旧付款 nth=%s', async (nth) => {
  pricing({ ...base, nth, periodStart: undefined })
  await render(<Pay status="expired" />)
  expect(host.textContent).toContain('使用优惠码应付¥449.00')
  expect(host.textContent).toContain('今天起生效')
  expect(host.textContent).not.toContain('推荐')
  expect(orders()[0].body.expectedPayableCents).toBe(nth ? 44900 : undefined)
})

it('填码结果不明隐藏旧付款码，重试先重新报价', async () => {
  pricing({ ...base, referralCodeAllowed: true })
  await render(<Pay />)
  await fill('推荐码或优惠码', 'ab23cd')
  fetcher.mockRejectedValueOnce(new TypeError())
  await click('使用')
  expect(host.textContent).not.toContain('微信扫码付款')
  pricing(applied)
  await click('重试')
  expect(host.textContent).toContain('应付¥359.20')
  expect(host.textContent).toContain('微信扫码付款')
})
it('已有优惠码时再填优惠码提示推荐码无效', async () => {
  const quote = { ...base, referralCodeAllowed: true }
  pricing(quote, 0, reply({ type: 'coupon' }))
  await render(<Pay />)
  await fill('推荐码或优惠码', 'save20')
  await click('使用')
  await fill('推荐码', 'save30')
  pricing(quote, 0, reply({ type: 'coupon' }))
  await click('使用')
  expect(host.textContent).toContain('推荐码无效')
  expect(orders().at(-1)?.body.coupon).toBe('SAVE20')
})
it('首张付款码尚未返回时禁止并发绑定', async () => {
  pricing(base)
  let complete!: (response: Response) => void
  fetcher.mockReturnValueOnce(reply({ ...base, referralCodeAllowed: true })).mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      complete = resolve
    }),
  )
  await render(<Pay />)
  expect(host.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(true)
  await act(async () =>
    complete(
      reply({
        orderId: 'order',
        payableCents: 44900,
        wechatCodeUrl: 'weixin://fixture',
        expiresAt: new Date(Date.now() + 60000),
      }),
    ),
  )
  expect(host.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(false)
})

it('首报未返回时禁用提交，返回后按推荐码处理', async () => {
  let complete!: (response: Response) => void
  pricing({ ...base, referralCodeAllowed: true }, 0, reply({ type: 'referral' }))
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      complete = resolve
    }),
  )
  await render(<Pay />)
  await click('使用优惠码')
  await fill('优惠码', 'ab23cd')
  expect(host.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(true)
  await act(async () => host.querySelector('form')!.requestSubmit())
  expect(requests).toHaveLength(1)
  await act(async () => complete(reply({ ...base, referralCodeAllowed: true })))
  await click('使用')
  expect(requests.find((r) => r.path.endsWith('/code'))?.body).toEqual({ code: 'AB23CD' })
})
it.each([undefined, 1])('首报后老后端或双关不必等付款码才可用优惠码 nth=%s', async (nth) => {
  let complete!: (response: Response) => void
  fetcher.mockResolvedValueOnce(reply({ ...base, nth })).mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      complete = resolve
    }),
  )
  await render(<Pay />)
  await click('使用优惠码')
  expect(host.querySelector<HTMLButtonElement>('form button')?.disabled).toBe(false)
  await act(async () => complete(failure('STOP', 503)))
})

it('QUOTE_CHANGED 后重报前前单到账，只展示到账结果', async () => {
  const result = vi.fn()
  pricing(applied)
  await render(<Pay result={result} />)
  await click('使用优惠码')
  await fill('优惠码', 'save20')
  const settled = { status: 'paid', until: '2099-02-20' }
  fetcher.mockImplementation((path) => {
    if (path.endsWith('/orders/order'))
      return reply(requests.filter((r) => r.path === path).length === 1 ? { status: 'pending' } : settled)
    if (path.endsWith('/orders')) return failure('QUOTE_CHANGED', 409)
    return reply(stacked)
  })
  await click('使用')
  expect(result).toHaveBeenCalledWith(settled)
  expect(orders()).toHaveLength(2)
  expect(requests.at(-1)?.path).toBe('/coach/vip/orders/order')
})

const quotes = () => requests.filter((r) => r.path.endsWith('/quote'))
const foreground = async () => {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
}
it('回前台核价时挡住旧码，报价相同保留同一张码且不重复下单', async () => {
  pricing(applied)
  await render(<Pay />)
  const original = host.querySelector('.pm-qr img')
  expect(original).toBeTruthy()
  let finish!: (r: Response) => void
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  await foreground()
  expect(quotes()).toHaveLength(2)
  expect(host.querySelector('.pm-qr')?.getAttribute('aria-hidden')).toBe('true')
  expect(getComputedStyle(original!.closest('.pm-qr')!).filter).toContain('blur(')
  expect(host.querySelector('.pm-qr img')).toBe(original)
  await act(async () => finish(reply(applied)))
  expect(host.querySelector('.pm-qr')?.hasAttribute('aria-hidden')).toBe(false)
  expect(host.querySelector('.pm-qr img')).toBe(original)
  expect(orders()).toHaveLength(1)
})
it('回前台发现更便宜就按新报价换码', async () => {
  pricing(base)
  await render(<Pay />)
  const original = host.querySelector('.pm-qr img')
  pricing(applied)
  await foreground()
  expect(orders().map((o) => o.body.expectedPayableCents)).toEqual([44900, 35920])
  expect(host.querySelector('.pm-qr img')).toBeTruthy()
  expect(host.querySelector('.pm-qr img')).not.toBe(original)
})
it.each([
  ['已保留的八折遇到活动关闭', applied, base],
  ['同价只是名额状态变了', base, { ...base, referralState: 'quota_full', quotaTotal: 20 }],
])('回前台不比原单便宜就保留原码 %s', async (_, first, next) => {
  pricing(first)
  await render(<Pay />)
  const original = host.querySelector('.pm-qr img')
  pricing(next)
  await foreground()
  expect(orders()).toHaveLength(1)
  expect(host.querySelector('.pm-qr img')).toBe(original)
  expect(host.querySelector('.pm-qr')?.hasAttribute('aria-hidden')).toBe(false)
  expect(host.textContent).toContain('应付¥' + (first.payableCents / 100).toFixed(2))
})
it('回前台核价失败保留原单和原码，继续查单并展示到账结果', async () => {
  vi.useFakeTimers()
  try {
    pricing(base)
    const result = vi.fn()
    await render(<Pay result={result} />)
    const original = host.querySelector('.pm-qr img')
    // The payment settled in another window, so the old order kind is no longer quotable.
    fetcher.mockImplementation((path) =>
      path.endsWith('/quote') ? failure('INVALID_ORDER_KIND') : reply({ status: 'paid', tier: 'growth', kind: 'open' }),
    )
    await foreground()
    expect(host.querySelector('.pm-qr img')).toBe(original)
    expect(host.textContent).not.toContain('暂时无法获取付款信息')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(result).toHaveBeenCalledWith(expect.objectContaining({ status: 'paid' }))
    expect(orders()).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})
it.each(['换券', '到账'])('出码后优惠码被用完，回前台遮住旧码并查单不停：%s', async (then) => {
  vi.useFakeTimers()
  try {
    let paid = false
    fetcher.mockImplementation((path, body) => {
      if (path.endsWith('/quote'))
        return body.coupon === 'GONE' && orders().length ? failure('INVALID_COUPON') : reply(stacked)
      if (path.endsWith('/orders'))
        return reply({
          orderId: 'order',
          payableCents: 28736,
          wechatCodeUrl: 'weixin://fixture',
          expiresAt: new Date(Date.now() + 60000),
        })
      return reply(paid ? { status: 'paid', tier: 'growth', kind: 'open' } : { status: 'pending' })
    })
    const result = vi.fn()
    await render(<Pay initialCoupon="GONE" result={result} />)
    await foreground()
    await foreground()
    expect(host.textContent).toContain('优惠码无效或已过期')
    expect(host.querySelector('.pm-qr')?.getAttribute('aria-hidden')).toBe('true')
    if (then === '到账') {
      paid = true
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100)
      })
      expect(result).toHaveBeenCalledWith(expect.objectContaining({ status: 'paid' }))
      expect(orders()).toHaveLength(1)
    } else {
      await fill('优惠码', 'fresh')
      await click('使用')
      expect(orders().at(-1)?.body.coupon).toBe('FRESH')
      expect(host.querySelector('.pm-qr')?.hasAttribute('aria-hidden')).toBe(false)
    }
  } finally {
    vi.useRealTimers()
  }
})
it('回前台核价卡住 5 秒后重新露出原码', async () => {
  vi.useFakeTimers()
  try {
    pricing(base)
    await render(<Pay />)
    fetcher.mockImplementation((path) => (path.endsWith('/quote') ? new Promise<Response>(() => {}) : reply({ status: 'pending' })))
    await foreground()
    expect(host.querySelector('.pm-qr')?.getAttribute('aria-hidden')).toBe('true')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(host.querySelector('.pm-qr')?.hasAttribute('aria-hidden')).toBe(false)
    expect(orders()).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})
it('回前台时原单已在别处关闭，不自动换单', async () => {
  pricing(base)
  await render(<Pay />)
  fetcher.mockImplementation((path) =>
    path.endsWith('/quote') ? reply(applied) : reply({ status: 'closed', tier: 'growth', kind: 'open' }),
  )
  await foreground()
  expect(orders()).toHaveLength(1)
})
it('连续两次回前台只认最后一次核价', async () => {
  pricing(base)
  await render(<Pay />)
  let finish!: (r: Response) => void
  fetcher.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve }))
  await foreground()
  pricing(applied)
  await foreground()
  await act(async () => finish(reply(base)))
  expect(orders().map((o) => o.body.expectedPayableCents)).toEqual([44900, 35920])
})
it.each([undefined, 1])('已用的优惠码失效后可以换一张 nth=%s', async (nth) => {
  fetcher.mockImplementation((path, body) => {
    if (path.endsWith('/quote'))
      return body.coupon === 'GONE' ? failure('INVALID_COUPON') : reply({ ...base, nth, couponPercentOff: 20 })
    return reply({ orderId: 'order', payableCents: 44900, wechatCodeUrl: 'weixin://fixture', expiresAt: new Date(Date.now() + 60000) })
  })
  await render(<Pay initialCoupon="GONE" />)
  expect(host.textContent).toContain('优惠码无效或已过期')
  await fill('优惠码', 'fresh')
  await click('使用')
  expect(orders().at(-1)?.body.coupon).toBe('FRESH')
  expect(host.querySelector('.pm-qr img')).toBeTruthy()
})
it('老后端回前台不重新报价', async () => {
  pricing({ ...base, nth: undefined })
  await render(<Pay />)
  await foreground()
  expect(quotes()).toHaveLength(1)
  expect(orders()).toHaveLength(1)
})
it('已有推荐人重报时隐藏旧码，保留拒绝提示并按折扣出码', async () => {
  pricing({ ...base, referralCodeAllowed: true })
  await render(<Pay />)
  await fill('推荐码或优惠码', 'ab23cd')
  pricing(applied, 0, failure('REFERRAL_ALREADY_SET', 409))
  await click('使用')
  expect(host.textContent).toContain('已有推荐人，不能更换')
  expect(host.textContent).toContain('应付¥359.20')
  expect(orders().map((o) => o.body.expectedPayableCents)).toEqual([44900, 35920])
})

it('填码中回前台，即使原请求被拒也先核价再出码', async () => {
  pricing({ ...base, referralCodeAllowed: true })
  await render(<Pay />)
  await fill('推荐码或优惠码', 'bad')
  let finishCode!: (r: Response) => void
  let finishQuote!: (r: Response) => void
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finishCode = resolve
    }),
  )
  await click('使用')
  await foreground()
  pricing(applied)
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finishQuote = resolve
    }),
  )
  await act(async () => finishCode(failure('INVALID_CODE')))
  expect(quotes()).toHaveLength(2)
  expect(host.querySelector('.pm-qr:not([aria-hidden])')).toBeNull()
  await act(async () => finishQuote(reply(applied)))
  expect(orders().map((o) => o.body.expectedPayableCents)).toEqual([44900, 35920])
})

it('支付宝核价期间暂停桌面付款链接，未变价保留原 iframe', async () => {
  const url = 'https://example.invalid/pay'
  fetcher.mockResolvedValueOnce(reply(base)).mockResolvedValueOnce(
    reply({
      orderId: 'order',
      payableCents: 44900,
      expiresAt: new Date(Date.now() + 60000),
      alipayPayUrl: url,
      alipayQrUrl: 'https://example.invalid/scan',
    }),
  )
  await render(<Pay channel="alipay" />)
  const frame = host.querySelector('iframe')
  expect(frame).toBeTruthy()
  let finish!: (r: Response) => void
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  await foreground()
  expect(host.querySelector('a[href]')).toBeNull()
  expect(frame!.tabIndex).toBe(-1)
  await act(async () => finish(reply(base)))
  expect(host.querySelector('iframe')).toBe(frame)
  expect(host.querySelector('a')?.href).toBe(url)
  expect(orders()).toHaveLength(1)
})
