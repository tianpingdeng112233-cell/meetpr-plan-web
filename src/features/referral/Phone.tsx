import { useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { currentUser, clearSession } from '../../api/auth'
import { consentSession } from '../auth/consent'
import { ACCOUNT_SUSPENDED_EVENT } from '../../api/client'
import './referral.css'

function activeUser() {
  if (!consentSession()) return null
  return currentUser()
}
export function useAccount() {
  const [user, setUser] = useState(activeUser)
  const logout = () => {
    clearSession()
    setUser(null)
  }
  useEffect(() => {
    const sync = () => setUser(activeUser())
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', sync)
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, logout)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, logout)
    }
  }, [])
  return { user, logout, setUser }
}
export function ReferralPage({
  children,
  logout,
  saving = false,
  closed = false,
  tools,
  login,
  workspace = false,
}: {
  children: ReactNode | ((desktop: boolean) => ReactNode)
  logout?: () => void
  saving?: boolean
  closed?: boolean
  tools?: ReactNode
  login?: { label: string; disabled: boolean; onClick: () => void }
  /** Coaches plan on a computer, so the way back only shows on wide screens. */
  workspace?: boolean
}) {
  const [media] = useState(() => window.matchMedia?.('(min-width: 960px)'))
  const [desktop, setDesktop] = useState(() => !!media?.matches)
  const loginRef = useRef<HTMLButtonElement>(null)
  const restoreLoginFocus = useRef(false)
  useEffect(() => {
    if (!media) return
    const sync = () => {
      // The login button moves between the header and the end of the page.
      restoreLoginFocus.current = loginRef.current === document.activeElement
      setDesktop(media.matches)
    }
    // Older embedded WebKit only supports addListener.
    media.addListener(sync)
    sync()
    return () => media.removeListener(sync)
  }, [media])
  useLayoutEffect(() => {
    if (restoreLoginFocus.current) loginRef.current?.focus()
    restoreLoginFocus.current = false
  }, [desktop])

  const loginButton = login && (
    <button
      ref={loginRef}
      className={desktop ? 'btn sm ghost' : 'alt'}
      disabled={login.disabled}
      onClick={login.onClick}
    >
      {login.label}
    </button>
  )
  return (
    <main className={desktop ? 'rf rf-web' : 'rf rf-phone'} lang="zh-CN">
      <div className="in">
        <header className="wtop">
          <a className="home" href={saving ? undefined : 'https://meetpr.cn/'} aria-disabled={saving || undefined}>
            <img className="logo" src="/meetpr-wordmark.svg" alt="MeetPR" />
          </a>
          {desktop && workspace && (
            <a
              className={logout ? 'btn sm' : 'btn sm ghost'}
              href={saving ? undefined : '/coach'}
              aria-disabled={saving || undefined}
            >
              返回工作台
            </a>
          )}
          {desktop && tools}
          {desktop && logout && (
            <a className="btn sm ghost" href={saving ? undefined : '/referral'} aria-disabled={saving || undefined}>
              活动详情
            </a>
          )}
          {desktop && loginButton}
          {logout && (desktop || !closed) && (
            <button className={desktop ? 'btn sm ghost' : 'logout'} disabled={saving} onClick={logout}>
              退出登录
            </button>
          )}
        </header>
        {typeof children === 'function' ? children(desktop) : children}
        {!desktop && loginButton}
      </div>
    </main>
  )
}
export function AccessCard({ children }: { children: ReactNode }) {
  return (
    <ReferralPage>
      <div className="wcard access">{children}</div>
    </ReferralPage>
  )
}
export function LoadFailure({
  retry,
  logout,
  tools,
  workspace,
}: {
  retry: () => void
  logout?: () => void
  tools?: ReactNode
  workspace?: boolean
}) {
  return (
    <ReferralPage logout={logout} tools={tools} workspace={workspace}>
      <p className="rf-notice" role="alert">
        加载失败{' '}
        <button className="link" onClick={retry}>
          重试
        </button>
      </p>
    </ReferralPage>
  )
}
export function Timeline({ steps }: { steps: [string, string][] }) {
  return (
    <div className="tl">
      {steps.map(([label, value], i) => (
        <div className={i ? 'st' : 'st on'} key={label}>
          <i />
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
