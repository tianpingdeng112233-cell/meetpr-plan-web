import { useState, useEffect, type ReactNode } from 'react'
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
export function Phone({
  children,
  logout,
}: {
  children: ReactNode
  logout?: () => void
}) {
  return (
    <main className="rf rf-phone" lang="zh-CN">
      <div className="in">
        <img className="logo" src="/meetpr-wordmark.svg" alt="MeetPR" />
        {logout && (
          <button className="logout" onClick={logout}>
            退出登录
          </button>
        )}
        {children}
      </div>
    </main>
  )
}
export function LoadFailure({ retry, logout }: { retry: () => void; logout?: () => void }) {
  return (
    <Phone logout={logout}>
      <p className="rf-notice" role="alert">
        加载失败 <button className="link" onClick={retry}>重试</button>
      </p>
    </Phone>
  )
}
export function Timeline({ steps, margin }: { steps: [string, string][]; margin?: number }) {
  return (
    <div className="tl" style={{ marginTop: margin }}>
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
