import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { setTokens } from '../../api/client'
import { ui, reply, failure } from '../referral/testUI'
import { VipPage } from './VipPage'

const { render, wait, host, requests, fetcher, click, button } = ui()
const root = '/admin/referral/rewards'
const reward = {
  id: 'due',
  nth: 1,
  kind: 'open',
  tier: 'growth',
  paidCents: 35920,
  rewardCents: 3592,
  paidAt: '2027-01-04T17:00:00Z',
  payableOn: '2027-01-20',
  status: 'pending',
  coachDisplayName: '甲示例',
}
const group = {
  referrer: { id: 'a', displayName: '教练示例', role: 'coach' },
  payout: { type: 'wechat', realName: '占位' },
  totalCents: 3592,
  hasAttention: false,
  rewards: [reward],
}
const paid = { ...reward, status: 'paid', rewardPaidAt: '2027-01-19T20:00:00Z' }
const batch = {
  batchDate: '2027-01-20',
  dueCents: 3592,
  payeeCount: 1,
  quota: { used: 9, total: 20 },
  groups: [
    { ...group, referrer: { id: 'b', displayName: '乙示例', role: 'coached_student' }, payout: null },
    {
      ...group,
      hasAttention: true,
      rewards: [reward, { ...paid, id: 'paid' }, { ...reward, id: 'manual', status: 'needs_attention' }],
    },
  ],
}
async function open(conflict = false) {
  setTokens({ accessToken: crypto.randomUUID(), refreshToken: crypto.randomUUID() })
  fetcher.mockImplementation((path) => {
    if (path === root)
      return reply(
        requests.filter((r) => r.path === root).length === 1
          ? batch
          : { ...batch, dueCents: 0, payeeCount: 0, groups: [{ ...group, rewards: [paid] }] },
      )
    if (path.endsWith('/mark-paid'))
      return conflict ? failure('REWARD_NOT_PAYABLE', 409) : new Response(null, { status: 204 })
    if (path.endsWith('/image'))
      return reply({ url: 'https://private.invalid/view', type: 'alipay', realName: '替换示例' })
    if (path.endsWith('/export')) return new Response('csv')
    return reply({ users: [] })
  })
  await render(<VipPage />)
  await click('返现')
  await wait('标记已打款')
}
it('18 人工组置顶、脱敏、点开才取图、只标记可打款项', async () => {
  await open()
  expect(host.textContent).toContain('1 月 20 日应发¥35.92收款人1名额9 / 20')
  expect(host.textContent).not.toMatch(/甲示例|乙示例/)
  expect(host.textContent).toContain('学员 乙**还没传收款码，留到下一批')
  expect(host.textContent).toContain('甲**第 1 次 · 开通成长版1 月 5 日')
  expect(host.textContent!.indexOf('需人工处理')).toBeLessThan(host.textContent!.indexOf('学员 乙**'))
  expect(host.textContent?.match(/标记已打款/g)).toHaveLength(1)
  expect(requests.some((r) => r.path.endsWith('/image'))).toBe(false)
  await click('微信收款码 · 占位 · 点开扫码')
  await wait('收起')
  expect(host.querySelector('img')?.src).toBe('https://private.invalid/view')
  await click('标记已打款')
  expect(requests.find((r) => r.path === root + '/mark-paid')?.body).toEqual({
    referrerUserId: 'a',
    rewardIds: ['due'],
  })
  await wait('已打款 · 1 月 20 日')
  expect(host.textContent).toContain('应发¥0.00')
})
it('18 冲突提示并重载批次', async () => {
  await open(true)
  await click('标记已打款')
  await wait('数据已变化，请刷新后再试')
  expect(requests.filter((r) => r.path === root)).toHaveLength(2)
})
it('18 授权导出 CSV', async () => {
  await open()
  let filename = ''
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download
  })
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL() {
        return 'blob:fixture'
      }
      static revokeObjectURL() {}
    },
  )
  await click('导出本批')
  expect(
    new Headers(requests.find((r) => r.path === root + '/export')?.opts.headers).has('authorization'),
  ).toBe(true)
  expect(filename).toBe('referral-2027-01-20.csv')
})

const scanLabel = '微信收款码 · 占位 · 点开扫码'
it('扫码区展示和图片同时返回的类型和实名', async () => {
  await open()
  await click(scanLabel)
  expect(host.querySelector('.scan')?.textContent).toContain('支付宝收款码 · 替换示例')
  expect(host.querySelector('.scan')?.textContent).not.toContain('微信收款码')
})
it.each(['updated', 'gone', 'paid'])('重载中禁止扫码打款，重载后按收款人 ID 核对扫码区 %s', async (state) => {
  await open()
  await click(scanLabel)
  let finish!: (value: Response) => void
  fetcher.mockResolvedValueOnce(failure('REWARD_NOT_PAYABLE', 409)).mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  await click('标记已打款')
  expect(button(scanLabel).disabled).toBe(true)
  expect(button('标记已打款').disabled).toBe(true)
  expect(host.querySelector('.scan img')).toBeNull()
  const next = { ...group, totalCents: 2700, rewards: state === 'paid' ? [paid] : [reward] }
  await act(async () => finish(reply({ ...batch, groups: state === 'gone' ? [] : [next] })))
  if (state === 'updated') {
    expect(host.querySelector('.scan')?.textContent).toContain('¥27.00')
    expect(host.querySelector('.scan')?.textContent).toContain('支付宝收款码 · 替换示例')
  } else expect(host.querySelector('.scan')).toBeNull()
})
it.each(['rotate', 'switch'])('导出前续签，下载时允许轮换但拦截切号 %s', async (operation) => {
  await open()
  const clickLink = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL() {
        return 'blob:csv'
      }
      static revokeObjectURL() {}
    },
  )
  const pair = () => ({ accessToken: crypto.randomUUID(), refreshToken: crypto.randomUUID() })
  const renewed = pair()
  let expire = true
  fetcher.mockImplementation((path) => {
    if (path === root && expire) {
      expire = false
      return failure('AUTH_INVALID_TOKEN', 401)
    }
    if (path === '/auth/refresh') return reply(renewed)
    if (path === root) return reply(batch)
    if (operation === 'switch') setTokens(pair())
    else localStorage.setItem('mpw.accessToken', crypto.randomUUID())
    return new Response('csv')
  })
  await click('导出本批')
  expect(requests.slice(-4).map((r) => r.path)).toEqual([root, '/auth/refresh', root, root + '/export'])
  expect(new Headers(requests.at(-1)?.opts.headers).get('authorization')).toBe('Bearer ' + renewed.accessToken)
  expect(clickLink).toHaveBeenCalledTimes(operation === 'rotate' ? 1 : 0)
})

it('导出预取期间隐藏扫码区，已无待发不再显示旧收款码', async () => {
  await open()
  await click(scanLabel)
  expect(host.querySelector('.scan img')).toBeTruthy()
  let finish!: (value: Response) => void
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  fetcher.mockResolvedValueOnce(failure('EXPORT_ERROR', 503))
  await click('导出本批')
  expect(host.querySelector('.scan')).toBeNull()
  await act(async () => finish(reply({ ...batch, groups: [{ ...group, rewards: [paid] }] })))
  expect(host.querySelector('.scan')).toBeNull()
  expect(host.textContent).toContain('已打款 · 1 月 20 日')
})
