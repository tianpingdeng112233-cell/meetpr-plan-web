import { Agreement } from './Agreement'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { registerCoach, smsLogin } from '../../api/auth'
import { ApiException, request } from '../../api/client'
import { isAccountSuspended } from '../../api/errors'
import { S } from '../../i18n/strings'
import type { AuthUser } from '../../api/types'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'
import { readReceipt, saveReceipt, type SmsReceipt } from './smsReceipt'
import { CoachPhoneField } from './CoachPhoneField'
import { CoachAccessFrame, Field } from './CoachAccessFrame'

type FormError = { field: 'phone' | 'code' | 'password' | 'confirmation' | 'form'; message: ReactNode; soft?: boolean }

type Props =
  | { purpose: 'register'; onLogin: (user: AuthUser) => void }
  | { purpose: 'login'; onLogin: (user: AuthUser) => void; header: (busy: boolean) => ReactNode }
  | { purpose: 'bind'; onBound: () => void }
  | { purpose: 'reset'; onReset: () => void; onBack: () => void }

export function CoachAccessPage(props: Props & { embedded?: (mode: 'login' | 'register') => void; onBusy?: (busy: boolean) => void }) {
  const { purpose, embedded } = props
  const registering = purpose === 'register'
  const passwordFields = registering || purpose === 'reset'
  const [emailRecovery, setEmailRecovery] = useState(false)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [receipt, setReceipt] = useState<SmsReceipt>()
  const trialAvailable = receipt?.trialAvailable !== false
  const deadline = receipt?.retryAt ?? 0
  const [now, setNow] = useState(Date.now)
  const sent = receipt?.sent === true
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  const validPhone = /^1\d{10}$/.test(phone)
  const ready = (purpose !== 'login' || agreed) && validPhone && code.length === 6 && (!passwordFields || (password && confirmation))
    && (!registering || (displayName.trim() && agreed && receipt?.trialAvailable !== undefined))
  const fieldError = (field: FormError['field']) => error?.field === field && error.message

  useEffect(() => {
    if (!deadline) return
    const timer = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      if (time >= deadline) window.clearInterval(timer)
    }, 250)
    return () => window.clearInterval(timer)
  }, [deadline])

  function remember(next: SmsReceipt) {
    saveReceipt(purpose, phone, next)
    setReceipt(next)
    setNow(Date.now())
  }

  function switchAction(mode: 'register' | 'login', label: string) {
    return embedded
      ? <button type="button" onClick={() => embedded(mode)}>{label}</button>
      : <a href={'/coach/' + mode}>{label}</a>
  }

  function report(failure: unknown) {
    if (purpose === 'login' && isAccountSuspended(failure)) {
      setError({ field: 'form', message: S.auth.suspended + ' ' + S.auth.suspendedContact })
      return
    }
    if (failure instanceof ApiException) {
      switch (failure.code) {
        case 'COACH_PHONE_TAKEN':
          if (purpose === 'bind') {
            setError({ field: 'phone', message: '这个手机号已注册教练账号，请换一个。' })
            return
          }
          setError({ field: 'phone', message: <>这个手机号已注册教练账号。{switchAction('login', '去登录')}</> })
          return
        case 'COACH_PHONE_ALREADY_BOUND':
          if (props.purpose === 'bind') { props.onBound(); return }
          break
        case 'COACH_NOT_FOUND':
          setError({ field: 'phone', message: <>这个手机号还没有教练账号。{purpose === 'login' && switchAction('register', '免费注册')}</> })
          return
        case 'INVALID_OTP':
          remember({ ...receipt, sent: true, retryAt: 0, expiresAt: Date.now() + 300000 })
          setError({ field: 'code', message: '验证码不正确或已过期' })
          return
        case 'SMS_RATE_LIMITED':
          {
            const retryAt = Date.now() + (failure.retryAfterMs ?? 60000)
            remember({ ...receipt, sent, retryAt, expiresAt: Math.max(receipt?.expiresAt ?? 0, retryAt) })
          }
          setError({ field: 'code', message: '发送太频繁，请稍后再试', soft: true })
          return
        case 'SMS_SEND_FAILED':
          setError({ field: 'code', message: '验证码发送失败，请重试' })
          return
      }
    }
    setError({ field: 'form', message: '请求失败，请重试' })
  }

  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    props.onBusy?.(true)
    setError(null)
    try { await action() } catch (failure) { report(failure) }
    finally { pending.current = false; setBusy(false); props.onBusy?.(false) }
  }

  function sendCode() {
    if (!validPhone || seconds) return
    void run(async () => {
      const response = await request<{ trialAvailable: boolean } | undefined>('/auth/coach/sms', {
        auth: false, method: 'POST', retryRateLimit: false, body: { phone: '+86' + phone, purpose },
      })
      const time = Date.now()
      remember({ sent: true, retryAt: time + 60000, expiresAt: time + 300000, trialAvailable: response?.trialAvailable })
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready || pending.current) return
    if (passwordFields && password.length < 8) { setError({ field: 'password', message: '密码至少 8 位' }); return }
    if (passwordFields && new TextEncoder().encode(password).length > 72) { setError({ field: 'password', message: '密码最多 72 字节' }); return }
    if (passwordFields && password !== confirmation) { setError({ field: 'confirmation', message: '两次输入的密码不一致' }); return }
    void run(async () => {
      const verification = { phone: '+86' + phone, code }
      switch (props.purpose) {
        case 'register':
          props.onLogin(await registerCoach({ ...verification, password, displayName: displayName.trim(), agreed: true }))
          break
        case 'login':
          props.onLogin(await smsLogin(verification))
          break
        case 'bind':
          await request('/coach/phone', { method: 'POST', retryRateLimit: false, body: verification })
          props.onBound()
          break
        case 'reset':
          await request('/auth/coach/reset-password', { auth: false, method: 'POST', retryRateLimit: false, body: { ...verification, password } })
          props.onReset()
          break
      }
    })
  }

  function updatePhone(next: string) {
    if (next === phone) return
    setPhone(next)
    setCode('')
    setError(null)
    setReceipt(readReceipt(purpose, next))
    setNow(Date.now())
  }

  if (props.purpose === 'reset' && emailRecovery) {
    return <ForgotPasswordScreen initialEmail="" onBack={props.onBack} onSuccess={props.onReset} />
  }
  const screens = {
    register: { title: '注册教练账号', submit: trialAvailable ? '注册并开始试用' : '注册', action: 'login' },
    login: { title: '登录', submit: '登录', action: 'signup' },
    reset: { title: '重置密码', submit: '重置密码', action: 'login' },
    bind: { title: '绑定手机号', submit: '绑定并继续', action: undefined },
  } as const
  const screen = screens[purpose]
  const sendLabel = sent && seconds > 0 ? `${seconds} 秒后重发` : sent ? '重新获取' : embedded ? '发送验证码' : '获取验证码'

  const form = <form className={embedded ? 'rf-auth' : 'au-card'} onSubmit={submit}>
      {props.purpose === 'login' ? props.header(busy) : !embedded && <h1>{screen.title}</h1>}
      {purpose === 'bind' && <p className="au-sub">以后用手机号登录和找回密码。</p>}
      {!embedded && registering && trialAvailable && <p className="au-sub">免费试用一个月</p>}
      <CoachPhoneField digits={phone} onChange={updatePhone} disabled={busy} error={fieldError('phone')} />
      <Field name="code" label="验证码" placeholder={embedded ? '6 位验证码' : '6 位数字'} inputMode="numeric" autoComplete="one-time-code"
        error={fieldError('code')} soft={error?.soft} disabled={busy} value={code}
        onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null) }}
        action={<button className="au-ghost" type="button" disabled={!validPhone || busy || !!seconds || error?.field === 'phone'} onClick={sendCode}>{sendLabel}</button>} />
      {passwordFields && <>
        <Field name="password" label={registering ? '密码' : '新密码'} placeholder={registering ? '设置密码' : '设置新密码'} type="password" autoComplete="new-password"
        error={fieldError('password')} disabled={busy} value={password} onChange={e => { setPassword(e.target.value); setError(null) }} />
        <Field name="confirmation" label="确认密码" placeholder="再输入一次密码" type="password" autoComplete="new-password"
        error={fieldError('confirmation')} disabled={busy} value={confirmation} onChange={e => { setConfirmation(e.target.value); setError(null) }} />
      </>}
      {registering && <>
        <Field name="displayName" label="称呼" placeholder="学员看到的名字" maxLength={100} autoComplete="nickname"
        disabled={busy} value={displayName} onChange={e => setDisplayName(e.target.value)} />
        {!trialAvailable && <p className="au-note">这个手机号已用过免费试用。注册后需开通 VIP 才能新建和发布计划。</p>}
      </>}
      {(registering || purpose === 'login') && <Agreement compact={!!embedded} checked={agreed} disabled={busy} onChange={setAgreed} />}
      {fieldError('form') && <p className="au-err" role="alert">{fieldError('form')}</p>}
      <button className="au-btn" disabled={!ready || busy}>{screen.submit}</button>
      {registering && <p className="au-own"><span>根据隐私政策，计划只归你所有，</span><span>我们和其他教练都无权查看</span></p>}
      {purpose === 'reset' && <button className="au-link" type="button" disabled={busy} onClick={() => setEmailRecovery(true)}>用邮箱找回</button>}
    </form>
  return embedded ? form : <CoachAccessFrame action={screen.action}>{form}</CoachAccessFrame>
}
