import { useEffect, useState } from 'react'
import { registerStudent } from '../../api/auth'
import { request, ApiException } from '../../api/client'
import type { AuthUser } from '../../api/types'
import { Agreement } from '../auth/Agreement'
import { Field } from '../auth/CoachAccessFrame'
import { isValidLoginEmail } from '../auth/validation'

export default function StudentRegistration({
  onLogin,
  login,
  onBusy,
}: {
  onLogin: (user: AuthUser) => void
  login: () => void
  onBusy: (busy: boolean) => void
}) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [name, setName] = useState('')
  const [agreed, agree] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const counting = seconds > 0
  useEffect(() => {
    if (!counting) return
    const end = Date.now() + 60000
    const tick = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 1000)
    return () => clearInterval(tick)
  }, [counting])
  const displayName = name.trim()
  const ready =
    isValidLoginEmail(email) &&
    code.length === 6 &&
    password &&
    confirmation &&
    displayName &&
    Array.from(displayName).length <= 100 &&
    agreed
  const taken = '这个邮箱已经注册过了，请直接登录'
  async function run(send: boolean) {
    if (busy) return
    if (!send) {
      if (!ready) return
      if (password.length < 8 || new TextEncoder().encode(password).length > 72)
        return setError('请输入 8–72 位密码')
      if (password !== confirmation) return setError('两次输入的密码不一致')
    }
    setError('')
    setBusy(true)
    onBusy(true)
    try {
      if (send) {
        await request('/auth/email/register/code', {
          auth: false,
          method: 'POST',
          body: { email },
          retryRateLimit: false,
        })
        setSeconds(60)
      } else onLogin(await registerStudent({ email, password, code, displayName }))
    } catch (err) {
      const errors: Record<string, string> = {
        AUTH_EMAIL_TAKEN: taken,
        AUTH_INVALID_SIGNUP_CODE: '验证码不对或已过期，请重新获取',
        CONTENT_BLOCKED: '这个称呼不能用，请换一个',
      }
      setError((err instanceof ApiException && errors[err.code]) || '请求失败，请重试')
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }
  return (
    <form
      className="rf-auth"
      onSubmit={(e) => {
        e.preventDefault()
        void run(false)
      }}
      onChange={() => setError('')}
    >
      <Field
        name="email"
        label="邮箱"
        placeholder="邮箱"
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        disabled={busy}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value.trim())
          setCode('')
          setSeconds(0)
        }}
      />
      <Field
        name="code"
        label="验证码"
        placeholder="6 位验证码"
        autoComplete="one-time-code"
        inputMode="numeric"
        disabled={busy}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        action={
          <button
            type="button"
            className="au-ghost"
            disabled={busy || counting || !isValidLoginEmail(email)}
            onClick={() => void run(true)}
          >
            {seconds ? seconds + ' 秒后重发' : '发送验证码'}
          </button>
        }
      />
      <Field
        name="password"
        type="password"
        label="密码"
        placeholder="至少 8 位"
        autoComplete="new-password"
        disabled={busy}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Field
        name="confirmation"
        type="password"
        label="确认密码"
        placeholder="再输入一次密码"
        autoComplete="new-password"
        disabled={busy}
        value={confirmation}
        onChange={(e) => setConfirmation(e.target.value)}
      />
      <Field
        name="displayName"
        label="称呼"
        placeholder="教练看到的名字"
        autoComplete="nickname"
        disabled={busy}
        value={name}
        onChange={(e) => setName(Array.from(e.target.value).slice(0, 100).join(''))}
      />
      <Agreement compact checked={agreed} disabled={busy} onChange={agree} />
      {error && (
        <p role="alert" className="au-err">
          {error}
          {error === taken && (
            <button className="link" type="button" onClick={login}>
              去登录
            </button>
          )}
        </p>
      )}
      <button className="au-btn" disabled={busy || !ready}>
        注册
      </button>
    </form>
  )
}
