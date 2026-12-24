import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { confirmLoginTerms } from '../auth/consent'
import { api } from '../../api/client'
import App from '../../App'
import { CoachApplicationPage } from './OnboardingPages'
import { setLocale } from '../../i18n/locale'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLDivElement
let root: Root
beforeEach(() => { const store = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }); host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); setLocale('zh'); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); history.replaceState(null, '', '/') })
function input(name: string, value: string) {
  const el = host.querySelector<HTMLInputElement>(`[name="${name}"]`)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  act(() => el.dispatchEvent(new Event('input', { bubbles: true })))
}
it.each([
  ['zh', '学员主要用什么手机', ['iPhone', '安卓', '都有']],
  ['en', 'What phones do most of your athletes use?', ['iPhone', 'Android', 'Both']],
] as const)('asks about athletes’ phones in %s with the existing device choices', async (locale, question, choices) => {
  setLocale(locale)
  await act(async () => root.render(<CoachApplicationPage />))
  const select = host.querySelector<HTMLSelectElement>('select[name="device"]')!
  expect(select.labels?.[0].textContent).toBe(question + choices.join(''))
  expect([...select.options].map(option => option.value)).toEqual(['iphone', 'android', 'both'])
  expect(select.value).toBe('iphone')
})
it('submits a public application and shows the email receipt even if delivery failed', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'app-1', status: 'pending', receipt_email_sent: false }), { status: 201 }))
  vi.stubGlobal('fetch', fetcher)
  await act(async () => root.render(<CoachApplicationPage />))
  input('name', '测试教练'); input('email', 'coach@example.test'); input('student_count', '12')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(host.textContent).toContain('1 个工作日')
  expect(host.textContent).toContain('coach@example.test')
  expect(host.textContent).toContain('确认邮件暂未送达')
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ name: '测试教练', email: 'coach@example.test', contact: '', student_count: 12, device: 'iphone' })
})

it('never offers installation for a revoked invite', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ valid: false, coach_display_name: null }))))
  const { InviteLandingPage } = await import('./InviteLandingPage')
  await act(async () => root.render(<InviteLandingPage code="ABCD234567" />))
  expect(host.textContent).toContain('这个邀请已经失效')
  expect(host.textContent).not.toContain('复制邀请码并去安装')
  expect(host.querySelector('.onboarding-qr img')).toBeNull()
})
it('sets the password using a fragment token, signs in, and removes the token from the address', async () => {
  history.replaceState(null, '', `/coach/set-password#email=coach%40example.test&token=${'a'.repeat(64)}`)
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('/auth/email/reset')) return new Response(null, { status: 204 })
    if (url.endsWith('/auth/email/login')) return new Response(JSON.stringify({ user: { id: 'coach', role: 'coach' }, accessToken: 'synthetic-access', refreshToken: 'synthetic-refresh' }))
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetcher)
  const { SetCoachPasswordPage } = await import('./SetCoachPasswordPage')
  const navigate = vi.fn()
  await act(async () => root.render(<SetCoachPasswordPage navigate={navigate} />))
  expect(location.hash).toBe('')
  input('password', 'SyntheticPass093!'); input('confirm', 'SyntheticPass093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(JSON.parse(fetcher.mock.calls.find(([url]) => url.endsWith('/auth/email/reset'))![1]!.body as string)).toEqual({ email: 'coach@example.test', token: 'a'.repeat(64), newPassword: 'SyntheticPass093!' })
  expect(navigate).not.toHaveBeenCalled()
  input('signInPassword', 'SyntheticPass093!')
  act(() => host.querySelector<HTMLInputElement>('[name=agreed]')!.click())
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(navigate).toHaveBeenCalledWith('/coach')
  history.replaceState(null, '', '/')
})
it.each(['welcome-401', 'welcome-403', 'welcome-refresh', 'set-password-403', 'set-password-reset', 'set-password-retry', 'set-password-resend'])(
  'shows suspension with support contact and clears only the authenticated session at %s', async scenario => {
    const welcome = scenario.startsWith('welcome')
    history.replaceState(null, '', welcome ? '/coach/welcome' : `/coach/set-password#email=coach%40example.test&token=${'a'.repeat(64)}`)
    localStorage.setItem('mpw.accessToken', 'old')
    localStorage.setItem('mpw.refreshToken', 'refresh')
    localStorage.setItem('mpw.sessionId', 'test')
    confirmLoginTerms()
    localStorage.setItem('mpw.user', JSON.stringify({ id: 'c', role: 'coach' }))
    let logins = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/auth/email/reset')) {
        if (scenario.endsWith('resend')) return Response.json({ error: 'AUTH_INVALID_RESET_CODE' }, { status: 400 })
        if (scenario.endsWith('reset')) return Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: 403 })
        return new Response(null, { status: 204 })
      }
      if (url.endsWith('/events')) return new Response(null, { status: 204 })
      if (url.endsWith('/coach/invite-codes')) return Response.json({ invite_codes: [] })
      if (url.endsWith('/auth/email/login') && ++logins === 1 && scenario.endsWith('retry')) throw new Error('offline')
      if (scenario.endsWith('refresh')) return Response.json(url.endsWith('/auth/refresh')
        ? { error: 'AUTH_INVALID_REFRESH', reason: 'ACCOUNT_SUSPENDED' } : { error: 'AUTH_INVALID_TOKEN' }, { status: 401 })
      return Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: scenario.endsWith('401') ? 401 : 403 })
    }))
    await act(async () => root.render(<App />))
    if (!welcome) {
      input('password', 'SyntheticPass093!'); input('confirm', 'SyntheticPass093!')
      const submit = () => act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
      await submit()
      if (scenario.endsWith('resend')) {
        const resend = [...host.querySelectorAll('button')].find(button => button.textContent === '重新发送')!
        await act(async () => resend.click())
      }
      if (host.querySelector('[name=signInPassword]')) {
        act(() => host.querySelector<HTMLInputElement>('[name=agreed]')!.click())
        input('signInPassword', 'SyntheticPass093!')
        await submit()
      }
      if (scenario.endsWith('retry')) { input('signInPassword', 'SyntheticPass093!'); await submit() }
    }
    expect(location.pathname).toBe('/coach/login')
    expect(host.textContent).toContain('账号已停用')
    expect(host.textContent).toContain('support@meetpr.cn')
    expect(localStorage.getItem('mpw.accessToken')).toBe(welcome ? null : 'old')
    expect(localStorage.getItem('mpw.refreshToken')).toBe(welcome ? null : 'refresh')
    expect(localStorage.getItem('mpw.user')).toBe(welcome ? null : JSON.stringify({ id: 'c', role: 'coach' }))
  },
)

it.each(['/coach/login', '/coach/welcome'])('preserves another session on rejected sign-in at %s', async path => {
  history.replaceState(null, '', path)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ coachSelfSignup: false })))
  await act(async () => root.render(<App />))
  input('account', 'coach@example.test')
  input('password', 'SyntheticPass093!')
  act(() => host.querySelector<HTMLInputElement>('[name=agreed]')!.click())
  // A second tab signs in while this login form is open.
  localStorage.setItem('mpw.accessToken', 'other')
  localStorage.setItem('mpw.refreshToken', 'other-refresh')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: 403 })))
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(host.textContent).toContain('账号已停用')
  expect(host.textContent).toContain('support@meetpr.cn')
  expect(localStorage.getItem('mpw.accessToken')).toBe('other')
  expect(localStorage.getItem('mpw.refreshToken')).toBe('other-refresh')
})

it('shows the current permanent invite and copies the full invitation with the coach name', async () => {
  localStorage.setItem('mpw.accessToken', 'synthetic-access')
  localStorage.setItem('mpw.user', JSON.stringify({ id: 'coach', role: 'coach' }))
  const copy = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/me')) return new Response(JSON.stringify({ user: { role: 'coach', email: 'coach@example.test' } }))
    if (url.endsWith('/coach/invite-codes')) return new Response(JSON.stringify({ invite_codes: [{ id: 'invite', code: 'ABCD234567', type: 'personal_permanent', revoked_at: null }] }))
    return new Response(JSON.stringify({ valid: true, coach_display_name: '测试教练' }))
  }))
  const { OverviewInvite } = await import('../workspace/OverviewInvite')
  await act(async () => root.render(<OverviewInvite />))
  expect(host.querySelector('a')?.href).toBe(location.origin + '/i/ABCD234567')
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === '复制邀请消息')!
  await act(async () => button.click())
  expect(copy).toHaveBeenCalledWith(expect.stringContaining('1. 点这个链接安装 App：'))
  expect(copy).toHaveBeenCalledWith(expect.stringContaining('ABCD 234 567'))
  expect(copy).toHaveBeenCalledWith(expect.stringContaining('—— 测试教练'))
})
it('shows duplicate-application errors without losing the entered fields', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'COACH_APPLICATION_EXISTS' }), { status: 409 })))
  await act(async () => root.render(<CoachApplicationPage />))
  input('name', '测试教练'); input('email', 'duplicate@example.test'); input('student_count', '2')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('这个邮箱已经提交过申请')
  expect(host.querySelector<HTMLInputElement>('[name="email"]')?.value).toBe('duplicate@example.test')
})
it('offers a resend after an expired setup token and reports the request', async () => {
  history.replaceState(null, '', `/coach/set-password#email=coach%40example.test&token=${'b'.repeat(64)}`)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/resend') ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ error: 'AUTH_INVALID_RESET_CODE' }), { status: 401 })))
  const { SetCoachPasswordPage } = await import('./SetCoachPasswordPage')
  await act(async () => root.render(<SetCoachPasswordPage />))
  input('password', 'SyntheticPass093!'); input('confirm', 'SyntheticPass093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(host.textContent).toContain('设密码链接已过期或已使用')
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '重新发送')!.click())
  expect(host.textContent).toContain('已请求重新发送')
  history.replaceState(null, '', '/')
})
it('rejects mismatched and over-byte-limit passwords without posting', async () => {
  history.replaceState(null, '', `/coach/set-password#email=coach%40example.test&token=${'c'.repeat(64)}`)
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
  const { SetCoachPasswordPage } = await import('./SetCoachPasswordPage')
  await act(async () => root.render(<SetCoachPasswordPage />))
  input('password', 'SyntheticPass093!'); input('confirm', 'DifferentPass093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(host.textContent).toContain('两次输入的密码不一致')
  input('password', '密'.repeat(25)); input('confirm', '密'.repeat(25))
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(host.textContent).toContain('最多 72 字节')
  expect(fetcher).not.toHaveBeenCalled()
  history.replaceState(null, '', '/')
})
it.each([
  ['iPhone', '打开测试邀请，安装 MeetPR', 0],
  ['Android', '复制邀请码并去安装', 0],
  ['Desktop', 'iPhone', 2],
  ['iPhone MicroMessenger', '在浏览器打开', 0],
])('routes %s visitors without leaking other device buttons', async (ua, visible, expectedQrCount) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  vi.stubEnv('VITE_CN_TESTFLIGHT_URL', 'https://example.test/ios')
  vi.stubEnv('VITE_CN_ANDROID_URL', 'https://example.test/android')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ valid: true, coach_display_name: '测试教练' }))))
  const { InviteLandingPage } = await import('./InviteLandingPage')
  await act(async () => root.render(<InviteLandingPage code="ABCD234567" />))
  expect(host.textContent).toContain(visible)
  const qrImages = host.querySelectorAll<HTMLImageElement>('.onboarding-qr img')
  expect(qrImages).toHaveLength(expectedQrCount)
  if (expectedQrCount === 2) expect(qrImages[0].src).not.toBe(qrImages[1].src)
  if (ua.includes('MicroMessenger')) expect(host.querySelector('button')).toBeNull()
})
it('still offers installation when the invite API is unreachable', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android')
  vi.stubEnv('VITE_CN_ANDROID_URL', 'https://example.test/android')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  const { InviteLandingPage } = await import('./InviteLandingPage')
  await act(async () => root.render(<InviteLandingPage code="ABCD234567" />))
  expect(host.textContent).toContain('暂时无法确认教练信息')
  expect(host.textContent).toContain('复制邀请码并去安装')
})
it('does not navigate on clipboard failure and offers manual recovery', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android')
  vi.stubEnv('VITE_CN_ANDROID_URL', 'https://example.test/android')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn().mockReturnValue(false) })
  const { InstallOptions } = await import('./install')
  await act(async () => root.render(<InstallOptions code="ABCD234567" />))
  await act(async () => host.querySelector('button')!.click())
  expect(host.textContent).toContain('无法自动复制')
  expect(host.querySelector('a')?.textContent).toBe('我已手动复制，继续安装')
})
it('uses the HTTP clipboard fallback from an explicit gesture', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
  const command = vi.fn().mockReturnValue(true)
  Object.defineProperty(document, 'execCommand', { configurable: true, value: command })
  const { copyText } = await import('./install')
  await copyText('ABCD234567')
  expect(command).toHaveBeenCalledWith('copy')
  expect(document.querySelector('textarea')).toBeNull()
})
it('does not turn unsafe configuration into an install link', async () => {
  vi.stubEnv('VITE_CN_TESTFLIGHT_URL', 'javascript:alert(1)')
  vi.stubEnv('VITE_CN_ANDROID_URL', 'http://example.test/untrusted')
  const { installationLinks } = await import('./install')
  expect(installationLinks()).toEqual({ iphone: null, android: null })
})
it.each(['coach', 'admin'])('reauthenticates the target email after setup succeeds but login fails over an old %s session', async (role) => {
  localStorage.setItem('mpw.accessToken', 'synthetic-old-access')
  localStorage.setItem('mpw.user', JSON.stringify({ id: 'old-user-a', role }))
  history.replaceState(null, '', `/coach/set-password#email=newcoach%40example.test&token=${'d'.repeat(64)}`)
  let loginAttempts = 0
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('/auth/email/reset')) return new Response(null, { status: 204 })
    if (url.endsWith('/auth/email/login')) {
      if (++loginAttempts === 1) throw new Error('network interrupted')
      return new Response(JSON.stringify({ user: { id: 'new-user-b', role: 'coach', email: 'newcoach@example.test' }, accessToken: 'synthetic-new-access', refreshToken: 'synthetic-new-refresh' }))
    }
    return new Response(null, { status: 204 })
  })
  vi.stubGlobal('fetch', fetcher)
  const { SetCoachPasswordPage } = await import('./SetCoachPasswordPage')
  const navigate = vi.fn()
  await act(async () => root.render(<SetCoachPasswordPage navigate={navigate} />))
  input('password', 'SyntheticOnly093!'); input('confirm', 'SyntheticOnly093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(navigate).not.toHaveBeenCalled()
  expect(host.querySelector('a[href="/coach/welcome"]')).toBeNull()
  expect(host.textContent).toContain('newcoach@example.test')
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/auth/email/login'))).toHaveLength(0)
  act(() => host.querySelector<HTMLInputElement>('[name=agreed]')!.click())
  input('signInPassword', 'SyntheticOnly093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(navigate).not.toHaveBeenCalled()
  input('signInPassword', 'SyntheticOnly093!')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(navigate).toHaveBeenCalledWith('/coach')
  expect(JSON.parse(localStorage.getItem('mpw.user')!).id).toBe('new-user-b')
  const resets = fetcher.mock.calls.filter(([url]) => url.endsWith('/auth/email/reset'))
  expect(resets).toHaveLength(1)
  const logins = fetcher.mock.calls.filter(([url]) => url.endsWith('/auth/email/login'))
  expect(logins).toHaveLength(2)
  expect(logins.map(([, init]) => JSON.parse(init!.body as string).email)).toEqual(['newcoach@example.test', 'newcoach@example.test'])
})

it('guides iPhone visitors to install TestFlight before returning to the invitation', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone')
  vi.stubEnv('VITE_CN_TESTFLIGHT_URL', 'https://example.test/ios')
  const { InstallOptions } = await import('./install')
  await act(async () => root.render(<InstallOptions code="ABCD234567" />))
  const storeLink = host.querySelector('a[href="https://apps.apple.com/cn/app/testflight/id899247664"]')
  expect(storeLink?.textContent).toContain('App Store')
  expect(host.textContent).toContain('安装后回到本页')
  expect(host.textContent).toContain('已安装 TestFlight 可直接进行第 2 步')
  expect(host.querySelector('button')?.textContent).toContain('打开测试邀请，安装 MeetPR')
})

it('does not put the invite code on the iPhone clipboard before opening TestFlight', async () => {
  // TestFlight reads the clipboard on launch and reports any code there as an invalid redeem code.
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone')
  vi.stubEnv('VITE_CN_TESTFLIGHT_URL', 'https://example.test/ios')
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const assign = vi.fn()
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
  const { InstallOptions } = await import('./install')
  await act(async () => root.render(<InstallOptions code="ABCD234567" />))
  const buttons = [...host.querySelectorAll('button')]
  await act(async () => buttons.find(b => b.textContent === '打开测试邀请，安装 MeetPR')!.click())
  expect(assign).toHaveBeenCalledWith('https://example.test/ios')
  expect(writeText).not.toHaveBeenCalled()
  await act(async () => buttons.find(b => b.textContent === '复制邀请码')!.click())
  expect(writeText).toHaveBeenCalledWith('ABCD234567')
  expect(host.textContent).toContain('邀请码已复制')
})

it('keeps explicit flag-off login available to coaches with a cached session', async () => {
  localStorage.setItem('mpw.accessToken', 'synthetic-access')
  localStorage.setItem('mpw.user', JSON.stringify({ id: 'coach', role: 'coach' }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ coachSelfSignup: false }))))
  const { default: App } = await import('../../App')
  history.replaceState(null, '', '/coach/login')
  await act(async () => root.render(<App />))
  expect(host.querySelector('input[name=account]')).not.toBeNull()
  expect(host.querySelector('h1')?.textContent).toBe('登录')
  expect(host.textContent).not.toContain('用样例数据预览')
  expect(host.querySelector('canvas')).toBeNull()
})

it('notifies an idle workspace of suspension through shared storage', async () => {
  const signIn = () => {
    localStorage.setItem('mpw.accessToken', 'authenticated')
    localStorage.setItem('mpw.refreshToken', 'refresh')
    localStorage.setItem('mpw.sessionId', 'test')
    confirmLoginTerms()
    localStorage.setItem('mpw.user', JSON.stringify({ id: 'c', role: 'coach' }))
  }
  history.replaceState(null, '', '/coach/welcome')
  signIn()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/suspended')
    ? Response.json({ error: 'ACCOUNT_SUSPENDED' }, { status: 401 })
    : Response.json({ training: [], plan_ending: [], coachSelfSignup: false, invite_codes: [], bind_requests: [], students: [], exercises: [] })))
  await act(async () => root.render(<App />))
  await act(async () => { await expect(api.get('/suspended')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' }) })
  const key = 'mpw.accountSuspended'
  const marker = localStorage.getItem(key)
  expect(marker).toBeTruthy()
  expect(localStorage.getItem('mpw.accessToken')).toBeNull()
  // Render the other tab as it stood before the first tab cleared shared storage.
  act(() => root.render(null))
  history.replaceState(null, '', '/coach/welcome')
  signIn()
  await act(async () => root.render(<App />))
  expect(host.textContent).not.toContain('账号已停用')
  // A delayed marker must not sign out a currently authenticated browser.
  await act(async () => window.dispatchEvent(new StorageEvent('storage', { key, newValue: marker })))
  expect(localStorage.getItem('mpw.accessToken')).toBe('authenticated')
  expect(location.pathname).toBe('/coach')
  localStorage.removeItem('mpw.accessToken')
  localStorage.removeItem('mpw.refreshToken')
  await act(async () => window.dispatchEvent(new StorageEvent('storage', { key, newValue: marker })))
  expect(location.pathname).toBe('/coach/login')
  expect(host.textContent).toContain('账号已停用')
  expect(host.textContent).toContain('support@meetpr.cn')
})
