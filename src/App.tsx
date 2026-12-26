import { resumeAnalytics } from './analytics/coach'
import { confirmLoginTerms, consentSession, receiptKey } from './features/auth/consent'
import { VipProvider } from './features/vip/VipWorkspace'
import { CoachApplicationPage } from './features/onboarding/OnboardingPages'
import { InviteLandingPage } from './features/onboarding/InviteLandingPage'
import { SetCoachPasswordPage } from './features/onboarding/SetCoachPasswordPage'
import { CoachLoginPage } from './features/auth/CoachLoginPage'
import { CoachAccessPage } from './features/auth/CoachAccessPage'
import { coachSelfSignupEnabled } from './api/coachSignupConfig'
import { ACCOUNT_SUSPENDED_EVENT, listenForSuspensionInOtherTabs, ApiException, PHONE_STATUS_EVENT, request } from './api/client'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { LoginScreen } from './features/auth/LoginScreen'
import { PlanWorkspace } from './features/workspace/PlanWorkspace'
import { PlanEditor } from './features/plan-editor/PlanEditor'
import { buildWeeks } from './features/plan-editor/sampleData'
import { clearSession, currentUser, logout, setLoginNotice } from './api/auth'
import type { AuthUser } from './api/types'
import { chatOutbox, resumeChatOutbox, suspendChatOutbox } from './features/chat/chatOutbox'
import { S } from './i18n/strings'
import { BuildUpdateGuard } from './BuildUpdateGuard'

type Navigate = (to: string, suspended?: boolean) => void
type EntryProps = { path: string; navigate: Navigate; suspended: boolean }

type View = 'login' | 'workspace' | 'sample'

const AdminWorkspace = lazy(() => import('./features/admin/AdminWorkspace').then(({ AdminWorkspace }) => ({ default: AdminWorkspace })))
const Claim = lazy(() => import('./features/referral/Claim'))
const MyReferral = lazy(() => import('./features/referral/MyReferral'))
const Campaign = lazy(() => import('./features/referral/Campaign'))

export default function App() {
  const [navigation, setNavigation] = useState({ suspended: false })
  const navigate = useCallback((to: string, suspended = false) => {
    window.history.replaceState(null, '', to)
    setNavigation({ suspended })
  }, [])
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return <Redirect to={'/coach' + window.location.search + window.location.hash} navigate={navigate} />
  if (path === '/coach/welcome') return <Redirect to="/coach" navigate={navigate} />
  if (path === '/coach/set-password') return <WorkspaceApp path={path} navigate={navigate} suspended={false} enabled={false} />
  if (/^\/r\/[^/]+$/.test(path)) return <Suspense fallback={null}><Claim key={path} code={path.slice(3).toUpperCase()} /></Suspense>
  if (path === '/referral/me') return <Suspense fallback={null}><MyReferral /></Suspense>
  if (path === '/referral') return <Suspense fallback={null}><Campaign /></Suspense>
  if (path.startsWith('/i/')) return <InviteLandingPage code={path.slice(3).toUpperCase()} />
  return <CoachEntry path={path} navigate={navigate} suspended={navigation.suspended} />
}

function Redirect({ to, navigate }: { to: string; navigate: (to: string) => void }) {
  useEffect(() => navigate(to), [to, navigate])
  return null
}

const signupCacheKey = 'mpw.coachSelfSignup'

function cachedSignupFlag(): boolean | null {
  try {
    const value = sessionStorage.getItem(signupCacheKey)
    if (value === 'true') return true
    if (value === 'false') return false
  } catch { /* Storage can be unavailable in restricted browser sessions. */ }
  return null
}

function CoachEntry({ path, navigate, suspended }: EntryProps) {
  const [enabled, setEnabled] = useState(cachedSignupFlag)
  useEffect(() => {
    let active = true
    void coachSelfSignupEnabled().then(value => {
      if (!active) return
      setEnabled(value)
      try { sessionStorage.setItem(signupCacheKey, String(value)) } catch { /* Use the in-memory state. */ }
    })
    return () => { active = false }
  }, [])
  if (enabled === null) return <p role="status">{S.common.loadingEllipsis}</p>
  if (path === '/coach/register' && !enabled) return <CoachApplicationPage />
  if (enabled) {
    const enter = (user: AuthUser) => { confirmLoginTerms(); navigate(user.needsPhone ? '/coach/phone' : '/coach') }
    if (path === '/coach/register') return <CoachAccessPage purpose="register" onLogin={enter} />
    if (path === '/coach/phone' && !currentUser()) return <Redirect to="/coach/login" navigate={navigate} />
    if (path === '/coach/reset') return <CoachAccessPage purpose="reset" onBack={() => navigate('/coach/login')}
      onReset={() => { setLoginNotice('密码已重置，请登录。'); navigate('/coach/login') }} />
  }
  return <WorkspaceApp key={path} enabled={enabled} path={path} navigate={navigate} suspended={suspended} />
}

function WorkspaceApp({ enabled, path, navigate, suspended }: EntryProps & { enabled: boolean }) {
  const requireCoachLogin = path === '/coach/login'
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (requireCoachLogin || path === '/coach/set-password') return null
    const cached = currentUser()
    if (!cached) return null
    if (cached.role === 'coach' || cached.role === 'admin') return consentSession() ? cached : null
    // A referral login can belong to a student. Preserve the coach's unsynced drafts.
    logout({ preserveDrafts: true })
    return null
  })
  const [view, setView] = useState<View>(() => (user?.role === 'coach' || user?.role === 'admin' ? 'workspace' : 'login'))

  useEffect(() => {
    if (!user || user.role === 'coach' || user.role === 'admin') return
    logout({ preserveDrafts: true })
    setUser(null)
    setView('login')
  }, [user])

  useEffect(() => {
    const session = consentSession()
    function onReceiptChange(e: StorageEvent) {
      if (user && (!e.key || [receiptKey, 'mpw.sessionId', 'mpw.accessToken'].includes(e.key)) && session !== consentSession()) {
        suspendChatOutbox(user.id)
        setUser(null)
        setView('login')
        navigate('/coach/login')
      }
    }
    window.addEventListener('storage', onReceiptChange)
    function onSuspended() {
      suspendChatOutbox(user?.id)
      clearSession()
      setUser(null)
      setView('login')
      navigate('/coach/login', true)
    }
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
    const stopListening = listenForSuspensionInOtherTabs()
    return () => {
      window.removeEventListener('storage', onReceiptChange)
      stopListening()
      window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
    }
  }, [user, navigate])

  const onLogin = (next: AuthUser) => {
    confirmLoginTerms()
    resumeChatOutbox(next.id)
    const destination = next.role === 'admin' ? '/' : '/coach'
    if (window.location.pathname !== destination) window.history.replaceState(null, '', destination)
    setUser(next)
    setView('workspace')
  }
  if (path === '/coach/set-password') return <SetCoachPasswordPage onSuspended={() => navigate('/coach/login', true)} />

  let content
  if (view === 'sample') {
    content = (
      <div style={{ position: 'relative', height: '100vh' }}>
        <PlanEditor
          initialWeeks={buildWeeks()}
          weeksCount={12}
          studentName={S.app.sampleStudent}
          planName={S.app.samplePlan}
        />
        <button
          onClick={() => setView('login')}
          style={{ position: 'absolute', left: 12, bottom: 12, zIndex: 70, background: 'var(--card-bg)', color: 'var(--txt)', border: '1px solid var(--bd)', borderRadius: 'var(--r-sm)', padding: '7px 12px', fontSize: 12, cursor: 'pointer' }}
        >
          {S.app.exitSample}
        </button>
      </div>
    )
  } else if (view === 'workspace' && user) {
    const onLogout = () => {
      chatOutbox.reset()
      logout()
      setUser(null)
      setView('login')
      navigate('/coach')
    }
    if (user.role === 'admin') content = <Suspense fallback={null}><AdminWorkspace onLogout={onLogout} /></Suspense>
    else if (user.role === 'coach') content = <CoachSession key={user.id} enabled={enabled} me={user} onLogout={onLogout} />
    else content = null
  } else if (path === '/coach' || requireCoachLogin) {
    content = <CoachLoginPage key={String(suspended)} initiallySuspended={suspended} smsEnabled={enabled} onLogin={onLogin} />
  } else {
    content = (
      <LoginScreen
        selfSignup={enabled}
        onLogin={onLogin}
        onSampleMode={() => setView('sample')}
      />
    )
  }
  return (
    <>
      {content}
      <BuildUpdateGuard />
    </>
  )
}

function CoachSession({ enabled, me, onLogout }: { enabled: boolean; me: AuthUser; onLogout: () => void }) {
  useEffect(() => {
    resumeAnalytics()
    window.addEventListener('online', resumeAnalytics)
    return () => window.removeEventListener('online', resumeAnalytics)
  }, [])
  const [profile, setProfile] = useState<{ phone: string | null; tourPending?: boolean } | null>(null)
  const [needsPhone, setNeedsPhone] = useState(me.needsPhone === true)
  const [failure, setFailure] = useState<'load' | 'expired' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    function onStatus(event: Event) {
      if ((event as CustomEvent<boolean>).detail) setNeedsPhone(true)
      else if (needsPhone) setAttempt(n => n + 1)
    }
    window.addEventListener(PHONE_STATUS_EVENT, onStatus)
    return () => window.removeEventListener(PHONE_STATUS_EVENT, onStatus)
  }, [enabled, needsPhone])

  useEffect(() => {
    if (!enabled) return
    let active = true
    setFailure(null)
    request<{ user: NonNullable<typeof profile> }>('/me').then(({ user }) => {
      if (!active) return
      setProfile(user)
      setNeedsPhone(user.phone === null)
    }).catch(error => {
      if (active) setFailure(error instanceof ApiException && error.status === 401 ? 'expired' : 'load')
    })
    return () => { active = false }
  }, [enabled, attempt])

  useEffect(() => {
    if (!enabled) return
    if (needsPhone) window.history.replaceState(null, '', '/coach/phone')
    else if (profile && window.location.pathname === '/coach/phone') window.history.replaceState(null, '', '/coach')
  }, [enabled, profile, needsPhone])

  if (enabled && failure === 'expired') return <p role="alert">登录已过期，<button onClick={onLogout}>重新登录</button></p>
  if (enabled && failure) return <p role="alert">加载失败，<button onClick={() => setAttempt(n => n + 1)}>重试</button></p>
  if (enabled && needsPhone) return <CoachAccessPage purpose="bind" onBound={() => {
    setProfile(null)
    setNeedsPhone(false)
    setAttempt(n => n + 1)
  }} />
  if (enabled && !profile) return <p role="status">{S.common.loadingEllipsis}</p>
  return <VipProvider><PlanWorkspace me={me} onLogout={onLogout} tourPending={enabled ? profile?.tourPending : undefined} /></VipProvider>
}
