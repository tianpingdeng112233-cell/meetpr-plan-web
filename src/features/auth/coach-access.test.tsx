import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../../App'

vi.mock('../admin/AdminWorkspace', () => ({ AdminWorkspace: () => <main>管理后台</main> }))
vi.mock('../workspace/PlanWorkspace', () => ({
  PlanWorkspace: ({ tourPending, onLogout }: { tourPending?: boolean; onLogout: () => void }) => <main>
    工作台{tourPending ? ' · 首次总览' : ''}<button aria-label="退出登录" onClick={onLogout} />
  </main>,
}))

let host: HTMLDivElement
let root: Root
let enabled: boolean
const config = vi.fn<() => Response | Promise<Response>>()
const api = vi.fn<(path: string, body: Record<string, unknown>) => Response | Promise<Response>>()
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const entitlement = vi.fn(() => json({
  billingEnforced: true,
  status: 'trial', tier: null, until: '2026-12-19', graceUntil: null, daysLeft: 12,
  studentLimit: null, boundStudents: 0, trialImports: { used: 0, limit: 10 },
  lastDates: { trialUntil: '2026-12-19', vipUntil: null, legacyFreeUntil: null }, lastTier: null,
}))
const phone = '+8613800138000'
const session = { accessToken: 'access', refreshToken: 'refresh', user: { role: 'coach', id: 'coach', phone } }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  enabled = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  for (const key of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>()
    vi.stubGlobal(key, { getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) })
  }
  config.mockReset().mockImplementation(() => json({ coachSelfSignup: enabled }))
  api.mockReset()
  entitlement.mockClear()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace(/^\/api/, '')
    if (path === '/app/config') return config()
    if (path === '/coach/entitlement') return entitlement()
    return api(path, JSON.parse(String(init.body ?? '{}')))
  })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function open(path: string) {
  history.replaceState(null, '', path)
  await act(async () => root.render(<App />))
}
function field(name: string) { return host.querySelector<HTMLInputElement>(`[name="${name}"]`)! }
function fill(name: string, value: string) {
  const el = field(name)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  act(() => el.dispatchEvent(new Event('input', { bubbles: true })))
}
function button(text: string) { return [...host.querySelectorAll('button')].find(b => b.textContent === text)! }
async function click(text: string) { await act(async () => button(text).click()) }

it('shows the new login at the signed-out coach workspace', async () => {
  await open('/coach')
  expect(host.querySelector('h1')?.textContent).toBe('登录')
  expect(host.querySelector('a[href="/coach/register"]')?.textContent).toBe('免费试用')
})

it('keeps the original application when self-signup is closed', async () => {
  enabled = false
  await open('/coach/register')
  expect(host.querySelector('h1')?.textContent).toBe('申请成为 MeetPR 内测教练')
  expect(host.querySelector('a[href="/coach/login"]')?.textContent).toBe('已有账号？登录网页')
})

it('serves the legacy coach application when config is offline', async () => {
  config.mockRejectedValue(new TypeError('offline'))
  await open('/coach/register')
  expect(host.querySelector('h1')?.textContent).toBe('申请成为 MeetPR 内测教练')
})

it.each(['/', '/coach', '/coach/login'])('serves legacy login at %s when config returns 503', async path => {
  config.mockImplementation(() => json({}, 503))
  await open(path)
  expect(host.querySelector('#login-account')).not.toBeNull()
})

it('opens the existing coach workspace when config is offline', async () => {
  localStorage.setItem('mpw.user', JSON.stringify(session.user))
  localStorage.setItem('mpw.accessToken', session.accessToken)
  config.mockRejectedValue(new TypeError('offline'))
  await open('/coach')
  expect(host.textContent).toBe('工作台')
  expect(api).not.toHaveBeenCalledWith('/me', expect.anything())
  expect(entitlement).toHaveBeenCalledOnce()
})

// Reload the document's React tree while keeping this browser tab's storage.
async function reloadWithPendingConfig(path: string) {
  act(() => root.unmount())
  root = createRoot(host)
  let finish!: (response: Response) => void
  config.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve }))
  await open(path)
  return (response: Response) => act(async () => finish(response))
}

it.each([
  ['/', false, '#login-account'],
  ['/coach/login', true, 'input[name=account]'],
] as const)('shows cached login at %s while rechecking config', async (path, flag, selector) => {
  enabled = flag
  await open(path)
  const finish = await reloadWithPendingConfig(path)
  expect(host.querySelector(selector)).not.toBeNull()
  await finish(json({}, 503))
  expect(host.querySelector('#login-account')).not.toBeNull()
})

it('keeps the cached coach workspace mounted if rechecking config fails', async () => {
  localStorage.setItem('mpw.user', JSON.stringify(session.user))
  localStorage.setItem('mpw.accessToken', session.accessToken)
  api.mockImplementation(() => json({ user: session.user }))
  await open('/')
  const finish = await reloadWithPendingConfig('/')
  const workspace = host.querySelector('main')
  expect(workspace?.textContent).toBe('工作台')
  await finish(json({}, 503))
  expect(host.querySelector('main')).toBe(workspace)
})

it('registers with consent and opens the new coach overview', async () => {
  api.mockImplementation(path => {
    if (path === '/auth/coach/sms') return json({ trialAvailable: true })
    if (path === '/auth/coach/register') return json(session, 201)
    if (path === '/me') return json({ user: { ...session.user, tourPending: true } })
    throw Error(path)
  })
  await open('/coach/register')
  expect(host.querySelector('h1')?.textContent).toBe('注册教练账号')
  fill('phone', '138 0013 8000')
  await click('获取验证码')
  fill('code', '123456')
  fill('password', 'test-password')
  fill('confirmation', 'test-password')
  fill('displayName', ' 周砚 ')
  expect(button('注册并开始试用').disabled).toBe(true)
  act(() => field('agreed').click())
  await click('注册并开始试用')
  expect(api).toHaveBeenCalledWith('/auth/coach/register', {
    phone, code: '123456', password: 'test-password', displayName: '周砚', agreed: true,
  })
  expect(location.pathname).toBe('/coach')
  expect(host.textContent).toContain('工作台 · 首次总览')
})

function registration(password = 'test-password', confirmation = password) {
  fill('phone', '138 0013 8000')
  fill('code', '123456')
  fill('password', password)
  fill('confirmation', confirmation)
  fill('displayName', '周砚')
  act(() => field('agreed').click())
}

it('sends one code, counts down 60 seconds and allows resend afterwards', async () => {
  vi.useFakeTimers()
  api.mockImplementation(() => json({ trialAvailable: true }))
  await open('/coach/register')
  fill('phone', '138 0013 8000')
  await act(async () => { const send = button('获取验证码'); send.click(); send.click() })
  expect(api.mock.calls).toEqual([['/auth/coach/sms', { phone, purpose: 'register' }]])
  expect(button('60 秒后重发').disabled).toBe(true)
  await act(async () => vi.advanceTimersByTime(8000))
  expect(button('52 秒后重发').disabled).toBe(true)
  await act(async () => vi.advanceTimersByTime(52000))
  expect(button('重新获取').disabled).toBe(false)
})
it.each([
  ['COACH_PHONE_TAKEN', 409, 'phone', '这个手机号已注册教练账号。去登录'],
  ['SMS_RATE_LIMITED', 429, 'code', '发送太频繁，请稍后再试'],
] as const)('shows %s beneath the relevant field without repeating the SMS', async (error, status, name, message) => {
  api.mockImplementation(() => json({ error }, status))
  await open('/coach/register')
  fill('phone', phone.slice(3))
  await click('获取验证码')
  expect(document.getElementById(field(name).getAttribute('aria-describedby')!)?.textContent).toBe(message)
  expect(api).toHaveBeenCalledTimes(1)
  if (status === 409) expect(host.querySelector('[role=alert] a')?.getAttribute('href')).toBe('/coach/login')
})
it('releases resend immediately when the submitted code was rejected', async () => {
  api.mockImplementation(path => path.endsWith('/sms') ? json({ trialAvailable: true }) : json({ error: 'INVALID_OTP' }, 422))
  await open('/coach/register')
  registration()
  await click('获取验证码')
  await click('注册并开始试用')
  expect(host.textContent).toContain('验证码不正确或已过期')
  expect(button('重新获取').disabled).toBe(false)
})
it.each([
  ['short', 'short', 'password', '密码至少 8 位'],
  ['test-password', 'different', 'confirmation', '两次输入的密码不一致'],
])('validates %s on submit', async (password, confirmation, name, error) => {
  api.mockImplementation(() => json({ trialAvailable: true }))
  await open('/coach/register')
  registration(password, confirmation)
  await click('获取验证码')
  expect(host.textContent).not.toContain(error)
  await click('注册并开始试用')
  expect(document.getElementById(field(name).getAttribute('aria-describedby')!)?.textContent).toBe(error)
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/auth/coach/sms'])
})
it('explains a spent trial and still submits registration once', async () => {
  api.mockImplementation(path => {
    if (path.endsWith('/sms')) return json({ trialAvailable: false })
    return path === '/me' ? json({ user: session.user }) : json(session, 201)
  })
  await open('/coach/register')
  registration()
  await click('获取验证码')
  expect(host.textContent).toContain('这个手机号已用过免费试用。注册后需开通 VIP 才能新建和发布计划。')
  expect(host.textContent).not.toContain('免费试用一个月')
  await act(async () => { const submit = button('注册'); submit.click(); submit.click() })
  expect(api.mock.calls.filter(([path]) => path.endsWith('/register'))).toHaveLength(1)
})

it.each([
  ['/coach', '138 0013 8000', '/auth/login', { phone }],
  ['/coach/login', 'coach@example.test', '/auth/email/login', { email: 'coach@example.test' }],
] as const)('signs in from %s and explicitly selects coach', async (path, account, endpoint, identity) => {
  api.mockImplementation(path => path === '/me' ? json({ user: { ...session.user, tourPending: false } }) : json(session))
  await open(path)
  fill('account', account)
  fill('password', 'test-password')
  await click('登录')
  expect(api).toHaveBeenCalledWith(endpoint, { ...identity, password: 'test-password', role: 'coach' })
  expect(host.textContent).toBe('工作台')
  expect(location.pathname).toBe('/coach')
})
it('signs in by SMS and links a missing coach to free registration', async () => {
  let found = false
  api.mockImplementation(path => {
    if (path === '/auth/coach/sms') return found ? new Response(null, { status: 204 }) : json({ error: 'COACH_NOT_FOUND' }, 404)
    return path === '/me' ? json({ user: session.user }) : json(session)
  })
  await open('/coach/login')
  await click('验证码登录')
  fill('phone', phone.slice(3))
  await click('获取验证码')
  expect(host.querySelector('[role=alert]')?.textContent).toBe('这个手机号还没有教练账号。免费注册')
  expect(host.querySelector('[role=alert] a')?.getAttribute('href')).toBe('/coach/register')
  found = true
  fill('phone', '13900138000')
  await click('获取验证码')
  fill('code', '123456')
  await click('登录')
  expect(api).toHaveBeenCalledWith('/auth/coach/sms', { phone: '+8613900138000', purpose: 'login' })
  expect(api).toHaveBeenCalledWith('/auth/coach/sms-login', { phone: '+8613900138000', code: '123456', role: 'coach' })
  expect(location.pathname).toBe('/coach')
})
it('uses the existing email recovery flow and returns from SMS reset to login with confirmation', async () => {
  api.mockImplementation(() => new Response(null, { status: 204 }))
  await open('/coach/reset')
  await click('用邮箱找回')
  expect(host.querySelector('#reset-email')).not.toBeNull()
  await click('返回登录')
  expect(host.querySelector('h1')?.textContent).toBe('登录')
  await open('/coach/reset')
  fill('phone', phone.slice(3))
  await click('获取验证码')
  fill('code', '123456')
  fill('password', 'new-password')
  fill('confirmation', 'new-password')
  await click('重置密码')
  expect(api).toHaveBeenCalledWith('/auth/coach/sms', { phone, purpose: 'reset' })
  expect(api).toHaveBeenCalledWith('/auth/coach/reset-password', { phone, code: '123456', password: 'new-password' })
  expect(location.pathname).toBe('/coach/login')
  expect(host.querySelector('[role=status]')?.textContent).toContain('密码已重置')
})

it('blocks a phone-less email coach until binding succeeds, including after reloading the root', async () => {
  let bound = false
  let taken = true
  api.mockImplementation(path => {
    if (path === '/auth/email/login') return json({ ...session, user: { ...session.user, phone: null }, needsPhone: true })
    if (path === '/me') return json({ user: { ...session.user, phone: bound ? phone : null, tourPending: false } })
    if (path === '/auth/coach/sms') return new Response(null, { status: 204 })
    if (path === '/coach/phone' && taken) return json({ error: 'COACH_PHONE_TAKEN' }, 409)
    bound = true
    return json({ needsPhone: false })
  })
  await open('/coach/login')
  fill('account', 'coach@example.test')
  fill('password', 'test-password')
  await click('登录')
  expect(location.pathname).toBe('/coach/phone')
  expect(host.textContent).not.toContain('工作台')
  act(() => root.unmount())
  root = createRoot(host)
  await open('/')
  expect(host.querySelector('h1')?.textContent).toBe('绑定手机号')
  expect(entitlement).not.toHaveBeenCalled()
  fill('phone', '13900138000')
  await click('获取验证码')
  expect(api).toHaveBeenCalledWith('/auth/coach/sms', { phone: '+8613900138000', purpose: 'bind' })
  fill('code', '123456')
  await click('绑定并继续')
  expect(host.querySelector('[role=alert]')?.textContent).toBe('这个手机号已注册教练账号，请换一个。')
  taken = false
  fill('phone', phone.slice(3))
  fill('code', '654321')
  await click('绑定并继续')
  expect(api).toHaveBeenCalledWith('/coach/phone', { phone, code: '654321' })
  expect(entitlement).toHaveBeenCalledOnce()
  expect(location.pathname).toBe('/coach')
  expect(host.textContent).toBe('工作台')
  act(() => root.unmount())
  root = createRoot(host)
  await open('/coach/phone')
  expect(location.pathname).toBe('/coach')
  expect(host.textContent).toBe('工作台')
})

it('shows coach login after signing out of a workspace restored from the binding URL', async () => {
  localStorage.setItem('mpw.accessToken', session.accessToken)
  localStorage.setItem('mpw.user', JSON.stringify(session.user))
  api.mockImplementation(() => json({ user: session.user }))
  await open('/coach/phone')
  expect(location.pathname).toBe('/coach')
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="退出登录"]')!.click())
  expect(location.pathname).toBe('/coach')
  expect(button('验证码登录')).toBeDefined()
})

it('requires binding when a rotated session reports needsPhone', async () => {
  localStorage.setItem('mpw.accessToken', 'access')
  localStorage.setItem('mpw.refreshToken', 'refresh')
  localStorage.setItem('mpw.user', JSON.stringify(session.user))
  api.mockImplementation(path => path === '/auth/refresh'
    ? json({ accessToken: 'fresh', refreshToken: 'next', needsPhone: true })
    : path === '/expired' && localStorage.getItem('mpw.accessToken') === 'access'
      ? json({ error: 'AUTH_INVALID_TOKEN' }, 401) : json({ user: session.user }))
  await open('/')
  expect(host.textContent).toBe('工作台')
  const { request } = await import('../../api/client')
  await act(async () => { await request('/expired') })
  expect(host.querySelector('h1')?.textContent).toBe('绑定手机号')
})

it('keeps the spent-trial decision and cooldown for the same phone after editing and reload', async () => {
  api.mockImplementation(() => json({ trialAvailable: false }))
  await open('/coach/register')
  fill('phone', phone.slice(3))
  await click('获取验证码')
  fill('phone', '13900000000')
  expect(host.textContent).not.toContain('已用过免费试用')
  fill('phone', phone.slice(3))
  expect(host.textContent).toContain('已用过免费试用')
  act(() => root.unmount())
  root = createRoot(host)
  await open('/coach/register')
  fill('phone', phone.slice(3))
  expect(host.textContent).toContain('已用过免费试用')
  expect(button('60 秒后重发').disabled).toBe(true)
})
it('keeps a verified workspace mounted during a normal token rotation', async () => {
  localStorage.setItem('mpw.accessToken', 'access')
  localStorage.setItem('mpw.refreshToken', 'refresh')
  localStorage.setItem('mpw.user', JSON.stringify(session.user))
  api.mockImplementationOnce(() => json({ user: session.user }))
    .mockImplementationOnce(() => json({ error: 'AUTH_INVALID_TOKEN' }, 401))
    .mockImplementationOnce(() => json({ accessToken: 'fresh', refreshToken: 'next', needsPhone: false }))
    .mockImplementation(path => path === '/expired' ? json({}) : json({}, 502))
  await open('/')
  const workspace = host.querySelector('main')
  const { request } = await import('../../api/client')
  await act(async () => { await request('/expired') })
  expect(host.querySelector('main')).toBe(workspace)
  expect(api.mock.calls.filter(([path]) => path === '/me')).toHaveLength(1)
})
it('opens a student invitation directly without loading coach configuration', async () => {
  api.mockImplementation(() => json({ valid: true, coach_display_name: '周教练' }))
  await open('/i/abcd234567')
  expect(host.querySelector('h1')?.textContent).toBe('周教练 邀请你加入 MeetPR')
  expect(location.pathname).toBe('/i/abcd234567')
  expect(config).not.toHaveBeenCalled()
})

it('removes a one-use setup token even if configuration is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  await open('/coach/set-password#email=coach%40example.test&token=' + 'a'.repeat(64))
  expect(location.hash).toBe('')
  expect(host.querySelector('input[name=password]')).not.toBeNull()
})

it('waits for the current number’s trial decision before accepting a registration code from another session', async () => {
  await open('/coach/register')
  registration()
  expect(button('注册并开始试用').disabled).toBe(true)
  expect(button('获取验证码').disabled).toBe(false)
})

it('sends a signed-out visitor at the protected binding URL to coach login', async () => {
  await open('/coach/phone')
  expect(location.pathname).toBe('/coach/login')
  expect(host.querySelector('h1')?.textContent).toBe('登录')
})

it.each([
  ['13800138000', '/auth/login'], ['admin@example.test', '/auth/email/login'],
])('honors an admin session returned by the enabled coach login for %s', async (account, endpoint) => {
  api.mockImplementation(() => json({ ...session, user: { ...session.user, role: 'admin' } }))
  await open('/coach/login')
  fill('account', account)
  fill('password', 'test-password')
  await click('登录')
  expect(api).toHaveBeenCalledWith(endpoint, expect.objectContaining({ role: 'coach' }))
  expect(host.textContent).toBe('管理后台')
  expect(location.pathname).toBe('/')
})

it('groups phone digits as the coach types and sends the unspaced number', async () => {
  api.mockImplementation(() => json({ trialAvailable: true }))
  await open('/coach/register')
  const input = field('phone')
  for (const digit of '1380') fill('phone', input.value + digit)
  expect(input.value).toBe('138 0')
  for (const digit of '0138000') fill('phone', input.value + digit)
  expect(input.value).toBe('138 0013 8000')
  expect(input.maxLength).toBe(13)
  await click('获取验证码')
  expect(api).toHaveBeenCalledWith('/auth/coach/sms', { phone: '+8613800138000', purpose: 'register' })
})

it('keeps the caret next to the edited digit and backspaces through either grouping space', async () => {
  await open('/coach/reset')
  const input = field('phone')
  function edit(value: string, caret: number, inputType: string) {
    // jsdom dispatches input but does not perform the browser's native editing step.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.setSelectionRange(caret, caret)
    act(() => input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType })))
  }
  fill('phone', '1380138000')
  edit('138 00138 000', 6, 'insertText')
  expect([input.value, input.selectionStart]).toEqual(['138 0013 8000', 6])
  function backspace(start: number, end = start) {
    input.setSelectionRange(start, end)
    input.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: 'deleteContentBackward' }))
    const from = input.selectionStart === input.selectionEnd ? input.selectionStart! - 1 : input.selectionStart!
    edit(input.value.slice(0, from) + input.value.slice(input.selectionEnd!), from, 'deleteContentBackward')
  }
  backspace(9)
  expect([input.value, input.selectionStart]).toEqual(['138 0018 000', 7])
  backspace(3, 4)
  expect(input.value).toBe('138 0018 000')
  backspace(4)
  expect([input.value, input.selectionStart]).toEqual(['130 0180 00', 2])
})

it('pastes a phone over the selection, preserves the suffix and submits E.164 on code login', async () => {
  api.mockImplementation(path => json(path === '/me' ? { user: session.user } : session))
  await open('/coach/login')
  await click('验证码登录')
  const input = field('phone')
  function paste(text: string) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
    act(() => input.dispatchEvent(event))
  }
  paste(' 138 1111 8000 ')
  expect(input.value).toBe('138 1111 8000')
  input.setSelectionRange(4, 8)
  paste('00 13')
  expect([input.value, input.selectionStart]).toEqual(['138 0013 8000', 8])
  fill('code', '123456')
  await click('登录')
  expect(api).toHaveBeenCalledWith('/auth/coach/sms-login', { phone: '+8613800138000', code: '123456', role: 'coach' })
})
