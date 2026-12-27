import { pixels } from './testPixels'
import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { ui, reply, failure } from './testUI'
import ReferralEntry from './ReferralEntry'
import { readFileSync } from 'node:fs'

const { host, render, click, wait, fetcher, requests, button, fill, input } = ui()
const empty = {
  visible: true,
  enabled: true,
  code: 'AB23CD',
  link: 'https://example.invalid/r/AB23CD',
  quota: { total: 23, left: 14 },
  totals: { pendingCents: 0, paidCents: 0 },
  rewards: [],
  payout: null,
}
const history = {
  ...empty,
  totals: { pendingCents: 5584, paidCents: 6392 },
  rewards: ['pending', 'paid', 'voided'].map((status, id) => ({
    id,
    friend: '甲**',
    nth: id + 1,
    paidCents: 35920,
    rewardCents: 3592,
    payableOn: '2027-01-20',
    paidOn: '2027-01-13',
    status,
  })),
}
async function open(data: object) {
  fetcher.mockResolvedValueOnce(reply(data))
  await render(<ReferralEntry />)
  await act(async () => host.querySelector('button')!.click())
  await wait('我的推荐码')
}
it('顶栏开关弹层时 VIP 胶囊不抢入口的自动边距', async () => {
  fetcher.mockResolvedValueOnce(reply(empty))
  await render(
    <header>
      <style>{readFileSync('src/features/vip/vip.css', 'utf8')}</style>
      <style>{readFileSync('src/features/referral/entry.css', 'utf8')}</style>
      <ReferralEntry />
      <button className="vip-pill">VIP</button>
    </header>,
  )
  const margin = () => getComputedStyle(button('VIP')).marginLeft
  expect(margin()).toBe('0px')
  await act(async () => host.querySelector('button')!.click())
  await wait('我的推荐码')
  expect(margin()).toBe('0px')
  await click('×')
  expect(margin()).toBe('0px')
})
it('1/2 空态复制、规则动态名额与 Esc', async () => {
  const writeText = vi.fn()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await open(empty)
  expect(host.textContent).toContain('每位最高 ¥215.73')
  expect(host.textContent).toContain('教练首次付费起，连续 3 次付费，你每次得实付金额的 10% 返现教练首月免费次月8 折第三个月9 折')
  expect(host.textContent).toContain('教练付费后，返现记在这里')
  expect(host.querySelector('img')?.src).toMatch(/^data:image\/svg/)
  await click('复制链接')
  expect(writeText).toHaveBeenCalledWith(empty.link)
  expect(host.textContent).toContain('链接已复制')
  await click('复制推荐码')
  expect(writeText).toHaveBeenCalledWith(empty.code)
  await click('活动规则')
  expect(host.querySelectorAll('li')).toHaveLength(6)
  expect(host.textContent).toContain('满 23 位即结束')
  act(() => {
    host.querySelector('dialog')!.dispatchEvent(new Event('cancel'))
  })
  expect(host.querySelector('dialog')).toBeNull()
})
it.each([true, false])('1b/3 返现三态与合计 enabled=%s', async (enabled) => {
  await open({ ...history, enabled })
  expect(host.textContent).toContain('待发放 ¥55.84')
  expect(host.textContent).toContain('已到账¥63.92')
  expect(host.textContent).toContain('1 月 20 日发放')
  expect(host.textContent).toContain('1 月 13 日已到账')
  expect(host.textContent).toContain('已退款')
  expect(host.textContent?.includes('还剩')).toBe(enabled)
  expect(host.textContent).not.toContain('教练首月')
})
it.each([reply({ ...empty, visible: false }), failure('OFF', 503)])(
  '入口隐藏或请求失败不影响工作台 %#',
  async (response) => {
    fetcher.mockResolvedValueOnce(response)
    await render(<ReferralEntry />)
    expect(host.textContent).toBe('')
  },
)

function images(text: string) {
  vi.stubGlobal(
    'Image',
    class {
      naturalHeight = 200
      naturalWidth = 200
      onload!: () => void
      set src(_: string) {
        this.onload()
      }
    },
  )
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL() {
        return 'blob:fixture'
      }
      static revokeObjectURL() {}
    },
  )
  const ctx = {
    drawImage: vi.fn(),
    getImageData: () => pixels(text),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: () => ({ width: 156 }),
    scale: vi.fn(),
    beginPath: vi.fn(),
    arcTo: vi.fn(),
    moveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  )
  return ctx
}
async function select(file: File) {
  const picker = host.querySelector('input[type=file]')!
  Object.defineProperty(picker, 'files', { configurable: true, value: [file] })
  await act(async () => {
    picker.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
it('14 拒绝非图片、超限、普通二维码且不上传', async () => {
  images('https://example.invalid')
  await open(history)
  await click('确认收款方式')
  await wait('上传收款码')
  await select(new File(['test'], 'a', { type: 'text/plain' }))
  expect(host.textContent).toContain('只支持 JPG 或 PNG')
  await select(new File([new ArrayBuffer(5242881)], 'b', { type: 'image/png' }))
  expect(host.textContent).toContain('图片不能超过 5MB')
  await select(new File(['test'], 'c', { type: 'image/jpeg' }))
  await wait('这不是微信或支付宝的收款码')
  expect(requests).toHaveLength(1)
  expect(button('保存').disabled).toBe(true)
})
it('15/16 保存才上传、失败保留重试、返回脱敏姓名', async () => {
  images('wxp://fixture')
  await open(history)
  await click('确认收款方式')
  await wait('上传收款码')
  await select(new File(['test'], 'c', { type: 'image/png' }))
  await wait('微信收款码')
  expect(button('保存').disabled).toBe(true)
  await fill('与收款码实名一致', '示例')
  expect(requests).toHaveLength(1)
  const upload = { url: 'https://private.invalid/upload', objectKey: 'fixture', uploadId: 'part' }
  fetcher.mockResolvedValueOnce(failure('UNAVAILABLE', 503))
  await click('保存')
  expect(input('与收款码实名一致').value).toBe('示例')
  fetcher
    .mockResolvedValueOnce(reply(upload))
    .mockResolvedValueOnce(new Response(null, { headers: { ETag: 'tag' } }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  await click('保存')
  expect(requests[2].body).toEqual({ contentType: 'image/png', sizeBytes: 4 })
  expect(requests[3].path).toBe(upload.url)
  expect(requests[3].opts.method).toBe('PUT')
  expect(new Headers(requests[3].opts.headers).has('content-type')).toBe(false)
  expect((requests[3].opts.body as Blob).type).toBe('')
  expect(requests[4].body).toEqual({
    realName: '示例',
    type: 'wechat',
    upload: { objectKey: 'fixture', uploadId: 'part', etag: 'tag' },
  })
  expect(host.textContent).toContain('微信收款码 · 示*')
  expect(host.textContent).toContain('已保存')
})
it('换图格式不对或超限保留刚选好的收款码', async () => {
  images('wxp://fixture')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await open(history)
  await click('确认收款方式')
  await wait('上传收款码')
  await select(new File(['test'], 'a.png', { type: 'image/png' }))
  await wait('微信收款码')
  await fill('与收款码实名一致', '示例')
  await select(new File(['test'], 'b.txt', { type: 'text/plain' }))
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('只支持 JPG 或 PNG')
  expect(host.querySelector('img')?.src).toBe('blob:fixture')
  await select(new File([new ArrayBuffer(5242881)], 'c.png', { type: 'image/png' }))
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('图片不能超过 5MB')
  expect(host.textContent).toContain('微信收款码')
  expect(button('保存').disabled).toBe(false)
  expect(revoke).not.toHaveBeenCalled()
  expect(requests).toHaveLength(1)
})
it('换图识别失败保留已有收款码并可继续只改名', async () => {
  images('https://example.invalid')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await open({ ...history, payout: { type: 'alipay', nameInitial: '示' } })
  const original = 'https://private.invalid/view'
  fetcher.mockResolvedValueOnce(reply({ type: 'alipay', realName: '示例', imageUrl: original }))
  await click('修改')
  await wait('换一张')
  await select(new File(['test'], 'b.jpg', { type: 'image/jpeg' }))
  await wait('这不是微信或支付宝的收款码')
  expect(revoke).toHaveBeenCalledWith('blob:fixture')
  expect(host.querySelector('img')?.src).toBe(original)
  expect(host.textContent).toContain('支付宝收款码')
  await fill('与收款码实名一致', '占位')
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }))
  await click('保存')
  expect(requests).toHaveLength(3)
  expect(requests[2].body).toEqual({ type: 'alipay', realName: '占位' })
})
it('修改只改名不重传', async () => {
  await open({ ...history, payout: { type: 'alipay', nameInitial: '示' } })
  fetcher.mockResolvedValueOnce(
    reply({ type: 'alipay', realName: '示例', imageUrl: 'https://private.invalid/view' }),
  )
  await click('修改')
  await wait('换一张')
  expect(input('与收款码实名一致').value).toBe('示例')
  expect(host.querySelector('img')?.src).toContain('private.invalid')
  await fill('与收款码实名一致', '占位')
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }))
  await click('保存')
  expect(requests.map((r) => r.path)).toEqual(['/referral/me', '/referral/payout', '/referral/payout'])
  expect(requests[2].body).toEqual({ type: 'alipay', realName: '占位' })
})
it('12 海报预览和下载共用 1125×1407 PNG，无称呼省署名', async () => {
  const ctx = images('wxp://fixture')
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    return 'data:image/png;base64,' + this.width + 'x' + this.height
  })
  await open(empty)
  fetcher.mockResolvedValueOnce(reply({ valid: true, referrerName: null, quota: empty.quota }))
  await click('二维码海报')
  await wait('保存图片')
  const img = host.querySelector('img')!
  expect(img.src).toBe('data:image/png;base64,1125x1407')
  expect(ctx.fillText.mock.calls.some(([line]) => line.endsWith(' 推荐'))).toBe(false)
  const save = button('保存图片')
  expect(save.getAttribute('href')).toBe(img.src)
  expect(save.getAttribute('download')).toMatch(/\.png$/)
})
it('保存期间防止并行改收款方式，切号终止后续写入', async () => {
  images('https://qr.alipay.com/test')
  await open(history)
  await click('确认收款方式')
  await wait('上传收款码')
  await select(new File(['test'], 'c', { type: 'image/png' }))
  await wait('支付宝收款码')
  await fill('与收款码实名一致', '示例')
  let resolve!: (response: Response) => void
  fetcher
    .mockResolvedValueOnce(
      reply({ url: 'https://private.invalid/upload', objectKey: 'fixture', uploadId: 'part' }),
    )
    .mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done
      }),
    )
  await click('保存')
  expect(button('‹').disabled).toBe(true)
  expect(button('×').disabled).toBe(true)
  localStorage.setItem('mpw.sessionId', 'changed')
  await act(async () => resolve(new Response(null, { headers: { ETag: 'tag' } })))
  expect(requests.some((r) => r.path === '/referral/payout')).toBe(false)
})

it('W4 复用不改变工作台弹层的标题、关闭按钮与各页宽度', async () => {
  await open(empty)
  const dialog = host.querySelector('dialog')!
  expect(dialog.style.width).toBe('640px')
  expect(dialog.querySelector('header')?.textContent).toBe('推荐返现×')
  expect(dialog.querySelector('.wcard')).toBeNull()
  await click('活动规则')
  expect(dialog.style.width).toBe('520px')
  await click('‹')
  await click('二维码海报')
  expect(dialog.style.width).toBe('460px')
  await click('×')
  expect(host.querySelector('dialog')).toBeNull()
})
