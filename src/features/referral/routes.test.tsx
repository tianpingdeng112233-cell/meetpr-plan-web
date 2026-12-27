import { act } from 'react'
import { beforeAll, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import App from '../../App'
import { confirmLoginTerms, consentSession } from '../auth/consent'
import { setTokens } from '../../api/client'
import { ui, reply, failure } from './testUI'

const { render, wait, host, requests, fetcher, click, fill, input, button } = ui()
beforeAll(() => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/referral/referral.css', 'utf8')
  document.head.append(style)
  return () => style.remove()
})
const quota = { total: 23, left: 12 }
const campaign = { enabled: true, quota }
function session(role: string) {
  const data = {
    accessToken: crypto.randomUUID(),
    refreshToken: crypto.randomUUID(),
    user: { id: 'fixture', role },
  }
  setTokens(data)
  localStorage.setItem('mpw.user', JSON.stringify(data.user))
  confirmLoginTerms()
}
const approved = 'specs/065-referral-rebate/approved/'
async function visit(path: string, label: string) {
  window.history.replaceState(null, '', path)
  await render(<App key={path} />)
  await wait(label)
}
it.each(['', 'coached_student', 'coach'])('N3 公开详情仅取活动，按钮随登录态 %s', async (role) => {
  if (role) session(role)
  fetcher.mockResolvedValueOnce(reply(campaign))
  const label = role ? '看我的推荐码' : '获取我的推荐码'
  await visit('/referral', label)
  expect(button(label).getAttribute('href')).toBe('/referral/me')
  expect(host.textContent).toContain('上线限时 · 前 23 位')
  expect(host.textContent).toContain('还剩 12 个名额')
  expect(host.querySelectorAll('li')).toHaveLength(6)
  expect(host.textContent).toContain('教练享专属折扣，你享现金返现教练首次付费起，连续 3 次付费，你每次得实付金额的 10% 返现')
  expect(host.textContent).toContain('获取你的推荐码把链接发给教练教练付费后，返现打到你的收款码')
  // The mock is the wording source; only the place count is live.
  const board = readdirSync(approved).find((name) => name.includes('屏幕稿'))!
  const page = new DOMParser().parseFromString(readFileSync(approved + board, 'utf8'), 'text/html')
  const rules = [...page.querySelectorAll('.pm ol.rules li')].map((li) => li.textContent)
  expect(rules).toHaveLength(6)
  expect([...host.querySelectorAll('li')].map((li) => li.textContent!.replaceAll('23 位', '20 位'))).toEqual(rules)
  // The only amounts on the page are in rule 5.
  host.querySelectorAll('li').forEach((li) => li.remove())
  expect(host.textContent).not.toContain('¥')
  expect(requests.map((r) => r.path)).toEqual(['/public/referral'])
  expect(new Headers(requests[0].opts.headers).has('authorization')).toBe(false)
})
function expectPhoneNotice() {
  expect(host.querySelector('img[alt="MeetPR"]')?.getAttribute('src')).toBe('/meetpr-wordmark.svg')
  expect(parseFloat(getComputedStyle(host.querySelector('p')!).marginTop)).toBeGreaterThanOrEqual(30)
}
it('N3 请求失败可重试，关闭只留登录', async () => {
  fetcher.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(reply({ enabled: false }))
  await visit('/referral', '加载失败')
  expectPhoneNotice()
  expect(host.textContent).not.toContain('活动暂未开放')
  await click('重试')
  expect(host.textContent).toBe('活动暂未开放登录')
  expectPhoneNotice()
  expect(getComputedStyle(button('登录')).textDecoration).toContain('underline')
  expect(button('登录').getAttribute('href')).toBe('/referral/me')
})
it('/i 保持邀请落地页', async () => {
  fetcher.mockResolvedValue(reply({ valid: true }))
  await visit('/i/AB23CD4567', 'AB23 CD4 567')
  expect(requests.some((r) => r.path.includes('referral'))).toBe(false)
})

const account = 'fixture@example.invalid'
const phone = '1' + '0'.repeat(10)
const password = () => crypto.randomUUID()
const mine = {
  ...campaign,
  visible: true,
  code: 'AB23CD',
  link: 'https://example.invalid/r/AB23CD',
  payout: null,
  rewards: [],
  totals: { pendingCents: 0, paidCents: 0 },
}
function loginResponse(role: string) {
  return reply({
    user: { id: 'fixture', role },
    accessToken: crypto.randomUUID(),
    refreshToken: crypto.randomUUID(),
  })
}
const me = '/referral/me'
const codePath = '/coach/vip/code'
const refPath = '/public/referral/AB23CD'
const claim = '/r/AB23CD'
const invite = { valid: true, referrerName: '样例', quota }
const sendEmail = '/auth/email/register/code'
function mock(overrides: Record<string, () => Response> = {}) {
  fetcher.mockImplementation((path) => {
    if (overrides[path]) return overrides[path]()
    switch (path) {
      case '/app/config':
        return reply({ coachSelfSignup: true })
      case '/public/referral':
        return reply(campaign)
      case me:
        return reply(mine)
      case refPath:
        return reply(invite)
      case codePath:
        return reply({ type: 'referral', referrerName: '样例' })
      case '/coach/entitlement':
        return reply({ status: 'trial', until: '2027-01-25' })
      case '/auth/coach/sms':
        return reply({ trialAvailable: true })
      case sendEmail:
        return new Response(null, { status: 204 })
      case '/auth/email/register':
        return loginResponse('coached_student')
      default:
        return loginResponse('coach')
    }
  })
}
const calls = (path: string) => requests.filter((r) => r.path === path)
async function agree() {
  await act(async () => input('agreed').click())
}
async function loginAs(name: string) {
  await fill('account', name)
  await fill('password', password())
  expect(button('登录').disabled).toBe(true)
  await agree()
  await click('登录')
}
it.each(['coach', 'coached_student'])('N3b 邮箱登录不传角色 %s 直达 N5', async (role) => {
  mock({ '/auth/email/login': () => loginResponse(role) })
  await visit(me, '登录后获取你的推荐码')
  await loginAs(account)
  await wait('我的推荐码')
  expect(calls('/auth/email/login')[0].body.role).toBeUndefined()
  expect(consentSession()).toBeTruthy()
  expect(button('活动详情').getAttribute('href')).toBe('/referral')
  expect(new Headers(calls(me)[0].opts.headers).get('accept')).not.toBe('text/html')
  if (role === 'coach') expect(host.textContent).toContain('用电脑打开 app.meetpr.cn 开始排计划')
  else {
    expect(host.textContent).toContain('教练付费后，返现记在这里')
    await click('下载 App')
    expect(host.textContent).toContain('iPhone')
    expect(host.textContent).toContain('安卓')
  }
  await click('退出登录')
  await wait('登录后获取你的推荐码')
})
it('N5 学员展开 iPhone 安装步骤时序号内缩、按钮有间距并限宽', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone')
  vi.stubEnv('VITE_CN_TESTFLIGHT_URL', 'https://example.invalid/install')
  try {
    session('coached_student')
    mock()
    await visit(me, '下载 App')
    await click('下载 App')
    const list = host.querySelector('ol')!
    expect(parseFloat(getComputedStyle(list).paddingLeft)).toBeGreaterThanOrEqual(20)
    const options = button('下载 App').parentElement!.nextElementSibling!
    expect(parseFloat(getComputedStyle(options).marginTop)).toBeGreaterThanOrEqual(12)
    for (const action of list.querySelectorAll('a,button')) {
      expect(getComputedStyle(action).width).toBe('100%')
      expect(parseFloat(getComputedStyle(action).minHeight)).toBeGreaterThanOrEqual(44)
    }
    expect(list.querySelectorAll('a,button')).toHaveLength(2)
  } finally {
    vi.unstubAllEnvs()
  }
})
it.each(['coach', 'student', 'suspended', 'invalid'])('N3b 手机登录 %s', async (scenario) => {
  mock({
    '/auth/login': () => {
      if (scenario === 'suspended') return failure('ACCOUNT_SUSPENDED', 403)
      if (scenario === 'coach') return loginResponse('coach')
      if (scenario === 'student' && calls('/auth/login').length === 2) return loginResponse('coached_student')
      return failure('AUTH_INVALID_CREDENTIALS', 401)
    },
  })
  await visit(me, '登录后获取你的推荐码')
  await loginAs(phone)
  await wait(scenario === 'invalid' ? '账号或密码不正确' : scenario === 'suspended' ? '停用' : '我的推荐码')
  expect(calls('/auth/login').map((r) => r.body.role)).toEqual(
    ['coach', 'suspended'].includes(scenario) ? ['coach'] : ['coach', 'student'],
  )
})
it.each(['closed', 'failed'])('N3b 活动 %s 只留登录', async (state) => {
  mock({ '/public/referral': () => (state === 'closed' ? reply({ enabled: false }) : failure('OFF', 500)) })
  await visit(me, '登录后获取你的推荐码')
  expect(host.textContent).not.toContain('注册')
  expect(input('account')).toBeTruthy()
})
it('N5 名额条在返现高亮句上面', async () => {
  session('coached_student')
  mock({ '/referral/me': () => reply(mine) })
  await visit(me, '我的推荐码')
  expect(host.textContent).toMatch(/还剩 12 个名额共 23教练首次付费起，连续 3 次付费，你每次得实付金额的 10% 返现教练付费后，返现记在这里/)
})
it('N5 关闭无记录只有未开放', async () => {
  session('coached_student')
  mock({ [me]: () => reply({ visible: false }) })
  await visit(me, '活动暂未开放')
  expect(host.textContent).toBe('活动暂未开放')
  expectPhoneNotice()
})
it('N5 加载失败保留字标与间距，重试回到我的推荐', async () => {
  session('coached_student')
  mock({ [me]: () => (calls(me).length === 1 ? failure('OFF', 503) : reply(mine)) })
  await visit(me, '加载失败')
  expectPhoneNotice()
  await click('重试')
  await wait('我的推荐码')
  expect(calls(me)).toHaveLength(2)
})
it('学员随后打开 /coach 清会话不清草稿', async () => {
  mock()
  session('coached_student')
  const key = 'meetpr.planEditor.draftMirror.fixture'
  localStorage.setItem(key, 'draft')
  await visit(me, '我的推荐码')
  await visit('/coach', '忘记密码')
  expect(consentSession()).toBeNull()
  expect(localStorage.getItem(key)).toBe('draft')
})
async function registerFields(coach = false) {
  await fill(coach ? 'phone' : 'email', coach ? phone : account)
  await click('发送验证码')
  await fill('code', '000000')
  const pass = password()
  await fill('password', pass)
  await fill('confirmation', pass)
  await fill('displayName', ' 示例 ')
  await agree()
}
it('N4a 发码、改邮箱重置、注册学员后直达我的推荐', async () => {
  mock({ '/app/config': () => reply({ coachSelfSignup: false }) })
  await visit(me, '注册')
  await click('注册')
  expect(host.textContent).not.toContain('我是教练')
  await fill('email', 'another@example.invalid')
  await click('发送验证码')
  expect(host.textContent).toContain('60 秒后重发')
  await fill('code', '123456')
  await fill('email', account)
  expect(input('code').value).toBe('')
  expect(button('发送验证码').disabled).toBe(false)
  await registerFields()
  await click('注册')
  await wait('下载 App')
  expect(calls(sendEmail)[1].body).toEqual({ email: account })
  expect(calls('/auth/email/register')[0].body).toMatchObject({
    email: account,
    code: '000000',
    role: 'coached_student',
    displayName: '示例',
    timezone: expect.any(String),
  })
})
it.each([
  ['AUTH_INVALID_SIGNUP_CODE', '验证码不对或已过期，请重新获取'],
  ['AUTH_EMAIL_TAKEN', '这个邮箱已经注册过了，请直接登录'],
  ['CONTENT_BLOCKED', '这个称呼不能用，请换一个'],
])('N4a 学员注册拒绝 %s', async (code, message) => {
  mock({ '/auth/email/register': () => failure(code) })
  await visit(me, '注册')
  await click('注册')
  await registerFields()
  await click('注册')
  expect(host.textContent).toContain(message)
  if (code === 'AUTH_EMAIL_TAKEN') {
    await click('去登录')
    expect(input('account')).toBeTruthy()
  }
})
it('N4a 校验密码和确认密码', async () => {
  mock()
  await visit(me, '注册')
  await click('注册')
  await registerFields()
  await fill('password', 'x')
  await click('注册')
  expect(host.textContent).toContain('请输入 8–72 位密码')
  await fill('password', '字'.repeat(25))
  await click('注册')
  expect(host.textContent).toContain('请输入 8–72 位密码')
  await fill('password', password())
  await click('注册')
  expect(host.textContent).toContain('两次输入的密码不一致')
  expect(calls('/auth/email/register')).toHaveLength(0)
})
it('N4b 复用教练短信注册、协议及试用，直达我的推荐', async () => {
  mock()
  await visit(me, '注册')
  await click('注册')
  await click('我是教练')
  await registerFields(true)
  await click('注册并开始试用')
  await wait('复制网址')
  expect(calls('/auth/coach/register')[0].body).toMatchObject({
    phone: '+86' + phone,
    displayName: '示例',
    agreed: true,
  })
  expect(consentSession()).toBeTruthy()
})
const accept = '接受推荐，开始试用'
it.each(['教练示例', '学员示例', null])('8/9 领取页姓名 %s，已登录教练接受', async (referrerName) => {
  session('coach')
  mock({
    [refPath]: () => reply({ ...invite, referrerName }),
    [codePath]: () => reply({ type: 'referral', referrerName }),
  })
  await visit(claim, accept)
  expect(host.textContent).toContain((referrerName || '你的朋友') + ' 推荐你用 MeetPR')
  expect(calls(codePath)).toHaveLength(0)
  await click(accept)
  expect(host.textContent).toContain('✓')
  expect(host.textContent).toContain('已接受' + (referrerName || '你的朋友') + '的推荐')
  expect(host.textContent).toContain('首月，到 1 月 25 日免费次月8 折第三个月9 折')
  expect(host.textContent).not.toContain('¥')
  expect(calls(codePath)[0].body).toEqual({ code: 'AB23CD', source: 'link' })
})
it('10 满额仍确认关系，失败静默', async () => {
  session('coach')
  mock({
    [refPath]: () => reply({ ...invite, quota: { total: 23, left: 0 } }),
    [codePath]: () => failure('REFERRAL_ALREADY_SET', 409),
  })
  await visit(claim, '推荐折扣的 23 个名额已满')
  expect(host.textContent).toContain('首月免费之后原价')
  expect(host.textContent).not.toMatch(/¥|折(?!扣)/)
  await click('开始试用')
  expect(calls(codePath)).toHaveLength(1)
  expect(host.textContent).toContain('试用已开始')
  expect(host.textContent).toContain('✓')
  expect(host.textContent).not.toContain('8 折')
})
it.each(['invalid', 'offline'])('10 无效或关闭或失败按普通试用 %s', async (state) => {
  session('coach')
  mock({ [refPath]: () => (state === 'offline' ? failure('OFF', 503) : reply({ valid: false })) })
  await visit(claim, '开始试用')
  expect(host.textContent).not.toMatch(/推荐|名额|¥|折/)
  expect(host.textContent).toContain('首月免费之后原价')
  expect(parseFloat(getComputedStyle(host.querySelector('h1')!).marginTop)).toBeCloseTo(70, -1)
  await click('已有账号，登录')
  expect(calls(codePath)).toHaveLength(0)
})
it.each([
  ['REFERRAL_OWN_CODE', '不能接受自己的推荐'],
  ['REFERRAL_ALREADY_SET', '已有推荐人，不能更换'],
  ['REFERRAL_ALREADY_PAID', '已付过费，不能再接受推荐'],
])('9 拒绝 %s 不承诺折扣', async (reason, title) => {
  session('coach')
  mock({ [codePath]: () => failure(reason), '/coach/entitlement': () => reply({ status: 'vip' }) })
  await visit(claim, accept)
  await click(accept)
  expect(host.textContent).toContain(title)
  expect(host.textContent).not.toMatch(/8 折|试用到|✓/)
  const heading = host.querySelector('h1')!
  expect(heading.textContent).toBe(title)
  const marker = getComputedStyle(heading.previousElementSibling!)
  expect(marker.visibility).toBe('hidden')
  expect(marker.height).toBe('56px')
})
it('9 网络失败留页重试，免费月按权益显示', async () => {
  session('coach')
  mock({
    [codePath]: () => {
      if (calls(codePath).length === 1) throw new TypeError()
      return reply({ type: 'referral' })
    },
    '/coach/entitlement': () => reply({ status: 'legacy_free', until: '2027-02-11' }),
  })
  await visit(claim, accept)
  await click(accept)
  expect(host.textContent).not.toContain('已接受')
  await click('重试')
  expect(host.textContent).toContain('已接受')
  expect(host.textContent).toContain('首月，到 2 月 11 日免费')
})
it('8 注册教练直接接受', async () => {
  mock()
  await visit(claim, accept)
  await click(accept)
  await registerFields(true)
  await click('注册并开始试用')
  expect(host.textContent).toContain('已接受')
  expect(calls(codePath)[0].body.source).toBe('link')
})
it('8 手机号占用转登录不丢码，找回密码新标签', async () => {
  mock({ '/auth/coach/sms': () => failure('COACH_PHONE_TAKEN') })
  await visit(claim, accept)
  await click(accept)
  await fill('phone', phone)
  await click('发送验证码')
  await click('去登录')
  expect(button('忘记密码？').getAttribute('target')).toBe('_blank')
  await loginAs(account)
  expect(window.location.pathname).toBe(claim)
  expect(calls(codePath)[0].body.code).toBe('AB23CD')
})
it('8 学员登录不接受推荐', async () => {
  mock({ '/auth/email/login': () => loginResponse('coached_student') })
  await visit(claim, accept)
  await click('已有账号，登录后接受')
  await loginAs(account)
  expect(host.textContent).toContain('请使用教练账号登录')
  expect(calls(codePath)).toHaveLength(0)
})

it.each([me, claim])('登录请求中不能切换注册或返回 %s', async (path) => {
  mock()
  await visit(path, path === me ? '注册' : accept)
  if (path === claim) await click('已有账号，登录后接受')
  let resolve!: (response: Response) => void
  fetcher.mockReturnValueOnce(
    new Promise<Response>((done) => {
      resolve = done
    }),
  )
  await loginAs(account)
  expect(button('注册').disabled).toBe(true)
  if (path === claim) expect(button('‹').disabled).toBe(true)
  await act(async () => resolve(loginResponse('coach')))
  await wait(path === me ? '我的推荐码' : '已接受')
})
it('11 活动关闭后手机仍展示历史和收款入口', async () => {
  session('coached_student')
  mock({
    [me]: () =>
      reply({
        ...mine,
        enabled: false,
        rewards: [
          { id: 'ok', friend: '甲**', nth: 1, status: 'paid', paidOn: '2027-01-13', rewardCents: 6392 },
        ],
        totals: { pendingCents: 0, paidCents: 6392 },
      }),
  })
  await visit(me, '确认收款方式')
  expect(host.textContent).toContain('甲** · 第 1 次付费1 月 13 日已到账¥63.92')
  expect(host.textContent).not.toContain('还剩')
  expect(button('活动详情').getAttribute('href')).toBe('/referral')
})
it('8 手机学员登录只提示使用教练账号，不留学员会话', async () => {
  mock({
    '/auth/login': () =>
      calls('/auth/login').length === 1
        ? failure('AUTH_INVALID_CREDENTIALS', 401)
        : loginResponse('coached_student'),
  })
  await visit(claim, accept)
  await click('已有账号，登录后接受')
  await loginAs(phone)
  expect(host.textContent).toContain('请使用教练账号登录')
  expect(calls(codePath)).toHaveLength(0)
  expect(localStorage.getItem('mpw.accessToken')).toBeNull()
})

it.each(['确认', '权益'])('领取期间%s回包晚于切号，不显示旧结果', async (stage) => {
  session('coach')
  mock()
  await visit(claim, accept)
  let complete!: (r: Response) => void
  if (stage === '权益') fetcher.mockResolvedValueOnce(reply({ type: 'referral' }))
  fetcher.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      complete = resolve
    }),
  )
  await click(accept)
  session('coach')
  act(() => {
    window.dispatchEvent(new Event('storage'))
  })
  expect(button(accept).disabled).toBe(false)
  await act(async () => complete(reply({ type: 'referral', status: 'trial', until: '2027-02-02' })))
  expect(host.textContent).not.toMatch(/已接受|试用已开始|重试|复制网址/)
  expect(calls('/coach/entitlement')).toHaveLength(stage === '权益' ? 1 : 0)
  expect(button(accept).disabled).toBe(false)
})
it('领取重试点下前已切号，即使未收到 storage 也不替新账号确认', async () => {
  session('coach')
  mock({ [codePath]: () => failure('OFF', 503) })
  await visit(claim, accept)
  await click(accept)
  session('coach')
  await click('重试')
  expect(calls(codePath)).toHaveLength(1)
  expect(button(accept).disabled).toBe(false)
})
it('领取完成切号或退出清结果，同会话令牌轮换不清', async () => {
  session('coach')
  mock()
  await visit(claim, accept)
  await click(accept)
  localStorage.setItem('mpw.accessToken', crypto.randomUUID())
  act(() => {
    window.dispatchEvent(new Event('storage'))
  })
  expect(host.textContent).toContain('已接受')
  localStorage.clear()
  act(() => {
    window.dispatchEvent(new Event('storage'))
  })
  expect(button(accept).disabled).toBe(false)
  expect(host.textContent).not.toContain('已接受')
})

it.each([codePath, '/coach/entitlement'])('领取 %s 鉴权失效回登录，不显示领取成功', async (path) => {
  session('coach')
  mock({
    [path]: () => failure('AUTH_INVALID_TOKEN', 401),
    '/auth/refresh': () => failure('AUTH_INVALID_REFRESH', 401),
  })
  await visit(claim, accept)
  await click(accept)
  expect(input('account')).toBeTruthy()
  expect(host.textContent).not.toMatch(/已接受|复制网址|试用已开始/)
  expect(consentSession()).toBeNull()
})
it('领取已确认后权益失败只重试权益', async () => {
  session('coach')
  mock({
    '/coach/entitlement': () =>
      calls('/coach/entitlement').length === 1
        ? failure('OFF', 503)
        : reply({ status: 'trial', until: '2027-01-25' }),
  })
  await visit(claim, accept)
  await click(accept)
  expect(host.textContent).not.toMatch(/已接受|复制网址/)
  await click('重试')
  expect(calls(codePath)).toHaveLength(1)
  expect(host.textContent).toContain('已接受')
  expect(host.textContent).toContain('首月，到 1 月 25 日免费次月8 折第三个月9 折')
})
it.each(['trial', 'legacy_free', 'expired', 'vip'])('领取中码失效按权益显示普通完成页 %s', async (status) => {
  session('coach')
  mock({
    [codePath]: () => failure('INVALID_CODE'),
    '/coach/entitlement': () => reply({ status, until: '2027-02-20' }),
  })
  await visit(claim, accept)
  await click(accept)
  const trial = status === 'trial' || status === 'legacy_free'
  expect(host.querySelector('h1')?.textContent).toBe(trial ? '试用已开始' : '登录成功')
  expect(host.textContent).toContain('之后原价')
  expect(host.textContent).not.toMatch(/8 折|9 折|已接受/)
})
it('注册开关读取失败时仍在页内注册，不丢推荐码', async () => {
  mock({ '/app/config': () => new Response('{}', { status: 503 }) })
  await visit(claim, accept)
  await click(accept)
  expect(host.querySelector('#coach-phone')).toBeTruthy()
  expect(window.location.pathname).toBe(claim)
})
it.each([true, false])('自助注册关闭时开始试用及登录页注册走既有入口 valid=%s', async (valid) => {
  mock({
    '/app/config': () => reply({ coachSelfSignup: false }),
    [refPath]: () => reply(valid ? invite : { valid: false }),
  })
  await visit(claim, '开始试用')
  expect(button(valid ? accept : '开始试用').getAttribute('href')).toBe('/coach/register')
  await click(valid ? '已有账号，登录后接受' : '已有账号，登录')
  expect(button('注册').getAttribute('href')).toBe('/coach/register')
})

// jsdom has no viewport layout. Drive the actual media query and inspect the rendered controls and CSS.
function viewport(width: number) {
  const listeners = new Set<() => void>()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return width >= Number(query.match(/min-width:\s*(\d+)px/)?.[1])
    },
    addListener: (fn: () => void) => listeners.add(fn),
    removeListener: (fn: () => void) => listeners.delete(fn),
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }))
  return (next: number) =>
    act(() => {
      width = next
      ;[...listeners].forEach((fn) => fn())
    })
}
const styleOf = (selector: string) => getComputedStyle(host.querySelector(selector)!)
it.each([1000, 1280, 1440])('W1 桌面 %i 顶栏登录、双栏活动和双列规则，缩窄后保留一个主按钮', async (width) => {
  const resize = viewport(width)
  mock()
  await visit('/referral', '获取我的推荐码')
  expect(host.querySelector('header a:not(.home)')?.getAttribute('href')).toBe(me)
  expect(styleOf('header').height).toBe('64px')
  expect(styleOf('.w2').display).toBe('grid')
  expect(styleOf('.w2').gridTemplateColumns).toMatch(/440px$/)
  expect(styleOf('.w2').columnGap).toBe('64px')
  expect(styleOf('.w2').maxWidth).toBe('1100px')
  expect(styleOf('h1').fontSize).toBe('42px')
  expect(styleOf('.cash').marginTop).toBe('24px')
  expect(getComputedStyle(button('获取我的推荐码')).height).toBe('52px')
  expect(host.querySelectorAll('.wr .deal > div')).toHaveLength(3)
  expect(host.querySelectorAll('.wr .st')).toHaveLength(3)
  expect(host.querySelector('.wr')?.textContent).toContain('还剩 12 个名额')
  expect(styleOf('ol').columnCount).toBe('2')
  expect(host.querySelectorAll('ol li')).toHaveLength(6)
  resize(900)
  expect(styleOf('.in').maxWidth).toBe('375px')
  expect(host.querySelector('header a:not(.home)')).toBeNull()
  resize(375)
  expect(styleOf('h1').fontSize).toBe('27px')
  expect(host.querySelectorAll('a:not(.home)')).toHaveLength(1)
  expect(calls('/public/referral')).toHaveLength(1)
})
it('W1 登录后顶栏没有额外登录入口', async () => {
  viewport(1280)
  session('coached_student')
  mock()
  await visit('/referral', '看我的推荐码')
  expect(host.querySelector('header img')).toBeTruthy()
  expect(host.querySelectorAll('a:not(.home)')).toHaveLength(1)
  expect(button('看我的推荐码').getAttribute('href')).toBe(me)
})

it.each(['valid', 'full', 'invalid'])('W2 %s 登录入口只出现一次，随宽度移到顶栏或手机底部', async (state) => {
  const resize = viewport(1280)
  mock({
    [refPath]: () =>
      reply(
        state === 'invalid'
          ? { valid: false }
          : {
              ...invite,
              quota: { ...quota, left: state === 'full' ? 0 : 12 },
            },
      ),
  })
  const login = state === 'valid' ? '已有账号，登录后接受' : '已有账号，登录'
  await visit(claim, login)
  expect(button(login).closest('header')).toBeTruthy()
  expect(host.querySelector('.wl h1')?.textContent).toBe('带学员练力量举，首月免费')
  expect(host.querySelector('.wr .tl')?.textContent).toContain(state === 'valid' ? '次月8 折' : '之后原价')
  expect(host.querySelector('.wa')?.textContent).toContain('开始试用')
  if (state === 'full') expect(host.querySelector('.wr')?.textContent).toContain('名额已满')
  if (state === 'invalid') expect(host.textContent).not.toContain('推荐你用')
  const loginCount = () => [...host.querySelectorAll('button')].filter((el) => el.textContent === login).length
  expect(loginCount()).toBe(1)
  resize(375)
  expect(loginCount()).toBe(1)
  expect(button(login).closest('header')).toBeNull()
  expect(styleOf('h1').fontSize).toBe('30px')
  resize(1000)
  await click(login)
  expect(input('account')).toBeTruthy()
})
it.each(['accepted', 'rejected', 'retry'])('W2 %s 状态保留双栏和单一动作', async (state) => {
  viewport(1440)
  session('coach')
  mock({
    [codePath]: () =>
      state === 'retry'
        ? failure('OFF', 503)
        : state === 'rejected'
          ? failure('REFERRAL_OWN_CODE')
          : reply({ type: 'referral' }),
  })
  await visit(claim, accept)
  await click(accept)
  expect(host.querySelector('.wl h1')?.textContent).toContain(
    state === 'retry' ? '首月免费' : state === 'rejected' ? '不能接受自己的推荐' : '已接受',
  )
  expect(host.querySelector('.wr .tl')).toBeTruthy()
  expect(host.querySelector('.wa')?.textContent).toContain(state === 'retry' ? '重试' : '进入工作台')
  if (state === 'rejected') expect(host.textContent).not.toMatch(/✓|8 折|9 折/)
})

it.each([claim, me])('W3 %s 登录注册共用 400px 卡片，跨断点保留输入和协议', async (path) => {
  const resize = viewport(1280)
  mock()
  await visit(path, path === claim ? accept : '登录后获取你的推荐码')
  if (path === claim) await click('已有账号，登录后接受')
  const accountInput = input('account')
  expect(accountInput.closest('.wcard')).toBeTruthy()
  expect(styleOf('.wcard').width).toBe('400px')
  expect(styleOf('.wcard').borderRadius).toBe('20px')
  expect(styleOf('.wcard').paddingTop).toBe('28px')
  if (path === me) expect(styleOf('h1').fontSize).toBe('24px')
  await fill('account', account)
  await agree()
  resize(900)
  expect(input('account')).toBe(accountInput)
  expect(input('account').value).toBe(account)
  expect(input('agreed').checked).toBe(true)
  expect(styleOf('.in').maxWidth).toBe('375px')
  resize(1000)
  await click('注册')
  expect(input(path === claim ? 'phone' : 'email').closest('.wcard')).toBeTruthy()
  expect(host.querySelectorAll('form')).toHaveLength(1)
  if (path === me) {
    await click('我是教练')
    expect(input('phone').closest('.wcard')).toBeTruthy()
  }
})
it.each(['/referral', me])('电脑未开放和加载失败 %s 有顶栏、居中且可重试', async (path) => {
  viewport(1440)
  if (path === me) session('coach')
  fetcher
    .mockRejectedValueOnce(new TypeError())
    .mockResolvedValueOnce(reply({ enabled: false, visible: false }))
  await visit(path, '加载失败')
  expect(host.querySelector('header img')).toBeTruthy()
  expect(styleOf('.rf-notice').textAlign).toBe('center')
  const nav = path === me ? '返回工作台活动详情退出登录' : '登录'
  expect(host.querySelector('header')?.textContent).toBe(nav)
  await click('重试')
  await wait('活动暂未开放')
  expect(host.querySelector('header')?.textContent).toBe(nav)
  expect(styleOf('header').height).toBe('64px')
  expect(styleOf('.rf-notice').textAlign).toBe('center')
  if (path === '/referral') {
    expect(button('登录').getAttribute('href')).toBe(me)
    expect(host.querySelectorAll('a')).toHaveLength(2)
  }
  expect(host.querySelector('header .logo')?.closest('a')?.getAttribute('href')).toBe('https://meetpr.cn/')
})

// Switching layouts moves the QR image and starts a fresh async SVG render.
async function resizeWithQr(resize: (width: number) => void, width: number) {
  await act(async () => {
    resize(width)
  })
}

it.each(['coach', 'coached_student'])('W4 %s 推荐卡内看规则和海报，按角色显示底部操作', async (role) => {
  const resize = viewport(1440)
  session(role)
  mock()
  await visit(me, '我的推荐码')
  expect(host.querySelector('dialog')).toBeNull()
  expect(styleOf('.wcard').width).toBe('640px')
  expect(host.querySelector('header .logo')?.closest('a')?.getAttribute('href')).toBe('https://meetpr.cn/')
  expect(button('活动详情').closest('header')).toBeTruthy()
  expect(button('退出登录').closest('header')).toBeTruthy()
  expect(host.querySelectorAll('a[href="/referral"]')).toHaveLength(1)
  expect(host.querySelector('.wcard .rf-code')?.textContent).toBe(mine.code)
  expect(host.querySelectorAll('img[alt="推荐二维码"]')).toHaveLength(1)
  expect(host.querySelector('.wcard .cash')?.textContent).toContain('10%')
  expect(host.querySelectorAll('.wcard .deal > div')).toHaveLength(3)
  expect(host.querySelector('.wcard .quota')?.textContent).toContain('还剩 12 个名额')
  expect(host.textContent).not.toMatch(/用电脑打开|复制网址|保存海报/)
  expect(host.textContent).not.toContain('进入工作台')
  if (role === 'coach') {
    expect(button('返回工作台').getAttribute('href')).toBe('/coach')
    expect(button('返回工作台').closest('header')).toBeTruthy()
    expect(host.querySelector('.wcard .bottom')).toBeNull()
  } else expect(host.textContent).not.toContain('返回工作台')
  if (role === 'coached_student') {
    expect(host.textContent).toContain('用同一个账号登录 App')
    await click('下载 App')
    expect(host.textContent).toContain('iPhone')
    expect(host.textContent).toContain('安卓')
  } else expect(host.textContent).not.toContain('下载 App')
  await click('活动规则')
  expect(styleOf('.wcard').width).toBe('520px')
  expect(host.querySelectorAll('.wcard li')).toHaveLength(6)
  await click('‹')
  await click('二维码海报')
  expect(styleOf('.wcard').width).toBe('460px')
  await click('‹')
  await resizeWithQr(resize, 375)
  expect(host.textContent).toContain('保存海报')
  if (role === 'coach') expect(host.textContent).toContain('用电脑打开 app.meetpr.cn 开始排计划')
  expect(host.querySelectorAll('a[href="/referral"]')).toHaveLength(1)
  expect(host.querySelector('header a:not(.home)')).toBeNull()
  expect(calls(me)).toHaveLength(1)
})
const payoutAccount = {
  ...mine,
  payout: { type: 'alipay', nameInitial: '示' },
  rewards: [
    {
      id: 'reward',
      friend: '甲**',
      nth: 1,
      rewardCents: 3592,
      paidCents: 35920,
      payableOn: '2027-01-20',
      status: 'pending',
    },
  ],
}

it('W4 历史表、合计与收款卡共用数据，跨断点保留未保存的姓名', async () => {
  const resize = viewport(1000)
  session('coach')
  mock({
    [me]: () =>
      reply({
        ...payoutAccount,
        payout: null,
        enabled: false,
        totals: { pendingCents: 3592, paidCents: 6392 },
      }),
  })
  await visit(me, '确认收款方式')
  expect(host.querySelector('.rf-h')?.textContent).toContain('待发放¥35.92已到账¥63.92')
  expect(host.querySelector('tbody')?.textContent).toContain('甲**第 1 次¥359.20¥35.921 月 20 日发放')
  expect(host.textContent).not.toMatch(/还剩|首月免费/)
  await click('确认收款方式')
  await wait('上传收款码')
  expect(styleOf('.wcard').width).toBe('440px')
  await fill('与收款码实名一致', '示例')
  resize(900)
  expect(input('与收款码实名一致').value).toBe('示例')
  resize(1280)
  expect(input('与收款码实名一致').value).toBe('示例')
  await click('‹')
  expect(host.querySelectorAll('table')).toHaveLength(1)
  await resizeWithQr(resize, 375)
  expect(host.querySelector('table')).toBeNull()
  expect(host.querySelector('.m-row')?.textContent).toContain('1 月 20 日发放')
})
it('W2 无试用的拒绝只留标题和进入工作台，不出空的右栏', async () => {
  viewport(960)
  session('coach')
  mock({
    [codePath]: () => failure('REFERRAL_ALREADY_PAID'),
    '/coach/entitlement': () => reply({ status: 'vip' }),
  })
  await visit(claim, accept)
  await click(accept)
  expect(host.querySelector('.wa')?.textContent).toBe('进入工作台')
  expect(button('进入工作台').getAttribute('href')).toBe('/coach')
  expect(host.textContent).not.toMatch(/用电脑打开|复制网址/)
  expect(host.querySelector('.wr')).toBeNull()
  expect(host.textContent).not.toMatch(/免费|8 折|9 折|✓/)
})

it('W4 保存中两端禁用导航，失败和重试成功后恢复', async () => {
  const resize = viewport(1280)
  session('coach')
  fetcher.mockResolvedValueOnce(reply(payoutAccount))
  await visit(me, '修改')
  fetcher.mockResolvedValueOnce(reply({ type: 'alipay', realName: '示例', imageUrl: '/fixture' }))
  await click('修改')
  await wait('换一张')
  await fill('与收款码实名一致', '占位')
  for (const success of [false, true]) {
    let finish!: (response: Response) => void
    fetcher.mockReturnValueOnce(new Promise<Response>((resolve) => (finish = resolve)))
    await click('保存')
    expect(button('退出登录').disabled).toBe(true)
    const details = button('活动详情')
    expect(details.hasAttribute('href')).toBe(false)
    details.focus()
    expect(document.activeElement).not.toBe(details)
    expect(button('返回工作台').hasAttribute('href')).toBe(false)
    expect(host.querySelector('header .logo')?.closest('a')?.hasAttribute('href')).toBe(false)
    await click('活动详情')
    resize(375)
    expect(button('退出登录').disabled).toBe(true)
    expect(host.querySelector('a[href="/referral"]')).toBeNull()
    await click('退出登录')
    expect(input('与收款码实名一致').value).toBe('占位')
    await act(async () => finish(success ? new Response(null, { status: 204 }) : failure('INVALID')))
    await wait(success ? '已保存' : '请求失败，请重试')
    expect(button('退出登录').disabled).toBe(false)
    if (success) expect(button('活动详情').getAttribute('href')).toBe('/referral')
    await resizeWithQr(resize, 1280)
    expect(button('退出登录').disabled).toBe(false)
    expect(button('活动详情').getAttribute('href')).toBe('/referral')
  }
})

it('W1 已登录但活动未开放时顶栏仍提供登录链接', async () => {
  const resize = viewport(1280)
  session('coach')
  fetcher.mockResolvedValueOnce(reply({ enabled: false }))
  await visit('/referral', '活动暂未开放')
  expect(host.querySelector('header')?.textContent).toBe('返回工作台登录')
  expect(button('登录').getAttribute('href')).toBe(me)
  resize(375)
  expect(host.textContent).toBe('活动暂未开放登录')
  expect(button('登录').getAttribute('href')).toBe(me)
})

it('W2 跨 960px 保持登录焦点，不抢主按钮焦点', async () => {
  const resize = viewport(960)
  mock()
  const login = '已有账号，登录后接受'
  await visit(claim, login)
  button(login).focus()
  resize(959)
  expect(document.activeElement).toBe(button(login))
  resize(960)
  expect(document.activeElement).toBe(button(login))
  button(accept).focus()
  resize(375)
  expect(document.activeElement).toBe(button(accept))
})

it.each([
  ['复制链接', '复制链接'],
  ['二维码海报', '保存海报'],
  ['复制推荐码', '复制推荐码'],
  ['确认收款方式', '确认收款方式'],
  ['修改', '修改'],
  ['退出登录', '退出登录'],
])('W4 跨 960px 保持%s焦点', async (desktop, mobile) => {
  const resize = viewport(960)
  session('coach')
  const payout = desktop === '确认收款方式' ? null : payoutAccount.payout
  fetcher.mockResolvedValueOnce(reply({ ...payoutAccount, payout }))
  await visit(me, desktop)
  button(desktop).focus()
  await resizeWithQr(resize, 959)
  expect(document.activeElement).toBe(button(mobile))
  await resizeWithQr(resize, 960)
  expect(document.activeElement).toBe(button(desktop))
})

it.each([
  ['coach', 1440, true],
  ['coach', 375, false],
  ['coached_student', 1440, false],
  [null, 1440, false],
] as const)('活动详情 %s 在 %i 宽时能离开：字标回官网，教练可返回工作台', async (role, width, workspace) => {
  viewport(width)
  if (role) session(role)
  mock()
  await visit('/referral', '活动规则')
  expect(host.querySelector('.logo')?.closest('a')?.getAttribute('href')).toBe('https://meetpr.cn/')
  if (workspace) expect(button('返回工作台').getAttribute('href')).toBe('/coach')
  else expect(host.textContent).not.toContain('返回工作台')
})
