import { Agreement } from './Agreement'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AuthRoleError, clearLoginNotice, emailLogin, login, peekLoginNotice } from '../../api/auth'
import { ApiException } from '../../api/client'
import { isAccountSuspended } from '../../api/errors'
import type { AuthUser } from '../../api/types'
import { S } from '../../i18n/strings'
import { ForgotPasswordScreen } from './ForgotPasswordScreen'
import { CoachAccessFrame, Field } from './CoachAccessFrame'
import { CoachAccessPage } from './CoachAccessPage'
import { isValidLoginEmail } from './validation'

interface Props {
  onBusy?: (busy: boolean) => void
  switchMode?: (mode: 'login'|'register') => void
  embedded?: 'any' | 'coach'
  initiallySuspended?: boolean
  smsEnabled: boolean
  onLogin: (user: AuthUser) => void
}

export function CoachLoginPage({ smsEnabled, embedded, onBusy, switchMode, onLogin, initiallySuspended = false }: Props) {
  const [recovering, setRecovering] = useState(false)
  const [sms, setSms] = useState(false)
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initiallySuspended ? S.auth.suspended + ' ' + S.auth.suspendedContact : '')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(peekLoginNotice)
  const pending = useRef(false)
  useEffect(() => { clearLoginNotice() }, [])
  const header = (locked: boolean) => <>
    {!embedded && <h1>登录</h1>}
    {notice && <p role="status" className="au-note">{notice}</p>}
    {smsEnabled && <div className="au-tabs">
      {[false, true].map(mode => <button key={String(mode)} className={sms === mode ? 'on' : ''} type="button"
        aria-pressed={sms === mode} disabled={locked} onClick={() => { setSms(mode); setError('') }}>
        {mode ? '验证码登录' : '密码登录'}
      </button>)}
    </div>}
  </>

  if (!smsEnabled && recovering) return <ForgotPasswordScreen
    initialEmail={isValidLoginEmail(account) ? account : ''}
    onBack={() => setRecovering(false)}
    onSuccess={email => {
      setAccount(email)
      setPassword('')
      setError('')
      setNotice(S.auth.passwordUpdated)
      setRecovering(false)
    }}
  />

  if (smsEnabled && sms) return <CoachAccessPage embedded={switchMode} onBusy={onBusy} purpose="login" header={header} onLogin={onLogin} />

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!agreed || pending.current || !account || !password) return
    const email = account.includes('@')
    if (email ? !isValidLoginEmail(account) : !/^1\d{10}$/.test(account)) {
      setError('请输入正确的手机号或邮箱'); return
    }
    pending.current = true
    setBusy(true)
    onBusy?.(true)
    setError('')
    try {
      const expected = embedded === 'any' ? undefined : 'coach'
      if (email) onLogin(await emailLogin(account, password, expected, !embedded && smsEnabled))
      else {
        const phone = '+86' + account
        const user = await login(phone, password, expected).catch(failure => {
          if (embedded && failure instanceof ApiException && failure.status === 401 && !isAccountSuspended(failure))
            return login(phone, password, expected, 'student')
          throw failure
        })
        onLogin(user)
      }
    } catch (failure) {
      if (isAccountSuspended(failure)) setError(S.auth.suspended + ' ' + S.auth.suspendedContact)
      else if (failure instanceof AuthRoleError) setError('请使用教练账号登录')
      else if (failure instanceof ApiException && failure.status === 401) setError('账号或密码不正确')
      else setError('登录失败，请重试')
    } finally { pending.current = false; setBusy(false); onBusy?.(false) }
  }

  const accountLabel = embedded === 'any' ? '邮箱或手机号' : '手机号或邮箱'
  const form = <form className={embedded ? 'rf-auth' : 'au-card'} onSubmit={submit}>
      {header(busy)}
      <Field name="account" label={embedded === 'any' ? '账号' : accountLabel} placeholder={accountLabel} autoComplete="username" autoCapitalize="none"
        spellCheck={false} disabled={busy} value={account} onChange={e => { setAccount(e.target.value.replace(/\s/g, '')); setError('') }} />
      <Field name="password" label="密码" placeholder="密码" autoComplete="current-password" type="password"
        disabled={busy} value={password} onChange={e => { setPassword(e.target.value); setError('') }} />
      <Agreement compact={!!embedded} checked={agreed} disabled={busy} onChange={setAgreed} />
      {error && <p className="au-err" role="alert">{error}</p>}
      <button className="au-btn" disabled={!agreed || !account || !password || busy}>登录</button>
      {embedded ? <a className="au-link" href="/coach/reset" target="_blank" rel="noreferrer">忘记密码？</a> : smsEnabled
        ? <a className="au-link" href="/coach/reset">忘记密码？</a>
        : <button className="au-link" type="button" disabled={busy} onClick={() => setRecovering(true)}>忘记密码？</button>}
    </form>
  return embedded ? form : <CoachAccessFrame action="signup">{form}</CoachAccessFrame>
}
