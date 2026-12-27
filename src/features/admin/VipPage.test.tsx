import { act, StrictMode } from 'react'
import { expect, it } from 'vitest'
import { setTokens } from '../../api/client'
import { failure, reply, ui } from '../referral/testUI'
import { VipPage } from './VipPage'

const { render, host, requests, fetcher, click, button, fill, input } = ui()
const order = {
  id: 'order-1',
  coach_user_id: 'c1',
  out_trade_no: 'rw-22',
  status: 'paid',
  tier: 'growth',
  channel: 'wechat',
  payable_cents: 19920,
}
const orders = [
  order,
  { ...order, id: 'order-2', coach_user_id: 'c2', out_trade_no: 'rw-23', channel: 'alipay', payable_cents: 5000 },
]
const listPath = '/admin/vip/orders?offset=0'
const refundPath = '/admin/vip/orders/order-1/refund'

async function openOrders() {
  setTokens({ accessToken: crypto.randomUUID(), refreshToken: crypto.randomUUID() })
  fetcher.mockImplementation((path) => {
    if (path === '/admin/users') return reply({ users: [{ id: 'c1', displayName: '王教练', role: 'coach' }] })
    if (path === listPath) return reply({ orders })
    if (path === refundPath) return new Response(null, { status: 204 })
    throw new Error('Unexpected request ' + path)
  })
  await render(<StrictMode><VipPage /></StrictMode>)
  await click('订单')
  return [...host.querySelectorAll<HTMLButtonElement>('tbody button')].filter((b) => b.textContent === '标记已退款')
}

it('19 弹窗核对教练、金额和订单号，聚焦必填备注，空白不可提交', async () => {
  const [trigger] = await openOrders()
  await act(async () => trigger.click())
  const dialog = host.querySelector('dialog[open]')
  expect(dialog).not.toBeNull()
  expect(dialog!.querySelector('h2')?.textContent).toBe('标记已退款')
  expect([...dialog!.querySelectorAll('dt,dd')].map((el) => el.textContent)).toEqual([
    '教练', '王教练', '金额', '¥199.20 · 微信支付', '订单号', 'rw-22',
  ])
  expect(dialog!.textContent).toContain('请先在商户后台原路退款。这里只改订单状态，权益需单独修改。')
  const note = input('note')
  expect(document.activeElement).toBe(note)
  expect(note.required).toBe(true)
  expect(note.maxLength).toBe(1000)
  expect(button('确认标记').disabled).toBe(true)
  await fill('note', '  　')
  expect(button('确认标记').disabled).toBe(true)
  await click('确认标记')
  expect(requests.some((r) => r.path === refundPath)).toBe(false)
})

it.each(['Esc', '取消'])('19 遮罩点击不关，%s 关闭后焦点回到所选订单按钮', async (action) => {
  const [, trigger] = await openOrders()
  await act(async () => trigger.click())
  const dialog = host.querySelector('dialog')!
  expect([...dialog.querySelectorAll('dd')].map((el) => el.textContent)).toEqual(['c2', '¥50.00 · 支付宝', 'rw-23'])
  await act(async () => dialog.click())
  expect(dialog.open).toBe(true)
  expect(dialog.isConnected).toBe(true)
  if (action === 'Esc') {
    await act(async () => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })) })
  } else await click('取消')
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement === trigger).toBe(true)
})

it('19 去掉备注两端空白提交，成功关弹窗并重读订单', async () => {
  const [trigger] = await openOrders()
  await act(async () => trigger.click())
  await fill('note', '  已原路退回  ')
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(reply({ orders: [{ ...order, status: 'refunded' }] }))
  await click('确认标记')
  expect(requests.slice(-2).map((r) => [r.path, r.opts.method, r.body])).toEqual([
    [refundPath, 'POST', { note: '已原路退回' }],
    [listPath, 'GET', {}],
  ])
  expect(host.querySelector('dialog')).toBeNull()
  expect(host.querySelector('tbody')?.textContent).toContain('已退款')
  expect(host.textContent).toContain('已保存')
})

const errorMessage = '操作失败，请核对输入后重试'
it('19b 失败仅在弹窗提示，保留备注，取消后换单不残留', async () => {
  const [first, second] = await openOrders()
  await act(async () => first.click())
  await fill('note', '微信已原路退回')
  fetcher.mockResolvedValueOnce(failure('REFUND_FAILED'))
  await click('确认标记')
  expect(host.querySelector('dialog[open] [role=alert]')?.textContent).toBe(errorMessage)
  expect(host.textContent?.split(errorMessage)).toHaveLength(2)
  expect(input('note').value).toBe('微信已原路退回')
  expect(button('确认标记').disabled).toBe(false)
  await click('取消')
  expect(host.textContent).not.toContain(errorMessage)
  await act(async () => second.click())
  expect(host.querySelector('dialog')?.textContent).toContain('rw-23')
  expect(host.textContent).not.toContain(errorMessage)
  expect(input('note').value).toBe('')
  expect(button('确认标记').disabled).toBe(true)
})

it('19 提交中防重入，取消、连续 Esc 和浏览器强制关闭都不能丢失弹窗', async () => {
  const [trigger] = await openOrders()
  await act(async () => trigger.click())
  await fill('note', '商户已退款')
  let finish!: (reply: Response) => void
  fetcher.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve }))
  const dialog = host.querySelector('dialog')!
  const confirm = button('确认标记')
  await act(async () => {
    confirm.click()
    confirm.click()
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
  })
  expect(requests.filter((r) => r.path === refundPath)).toHaveLength(1)
  expect(dialog.isConnected).toBe(true)
  expect(confirm.disabled).toBe(true)
  expect(button('取消').disabled).toBe(true)
  await click('取消')
  const cancel = new Event('cancel', { cancelable: true })
  await act(async () => { dialog.dispatchEvent(cancel) })
  expect(cancel.defaultPrevented).toBe(true)
  expect(host.querySelector('dialog[open]')).toBe(dialog)
  // 模拟浏览器在第二次 Esc 发出不可取消的 cancel 后直接关掉原生弹窗。
  await act(async () => {
    dialog.dispatchEvent(new Event('cancel'))
    dialog.open = false
    dialog.dispatchEvent(new Event('close'))
  })
  expect(dialog.open).toBe(true)
  expect(dialog.isConnected).toBe(true)
  await act(async () => finish(failure('REFUND_FAILED')))
  expect(dialog.querySelector('[role=alert]')?.textContent).toBe(errorMessage)
  expect(input('note').value).toBe('商户已退款')
  await click('确认标记')
  expect(requests.filter((r) => r.path === refundPath)).toHaveLength(2)
  expect(host.querySelector('dialog')).toBeNull()
})
