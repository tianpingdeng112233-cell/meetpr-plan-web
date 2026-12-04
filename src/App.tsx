import { VipProvider } from './features/vip/VipWorkspace'
import { CoachApplicationPage } from './features/onboarding/OnboardingPages'
import { InviteLandingPage } from './features/onboarding/InviteLandingPage'
import { SetCoachPasswordPage } from './features/onboarding/SetCoachPasswordPage'
import { CoachLoginPage } from './features/auth/CoachLoginPage'
import { CoachAccessPage } from './features/auth/CoachAccessPage'
import { coachSelfSignupEnabled } from './api/coachSignupConfig'
import { ApiException, PHONE_STATUS_EVENT, request } from './api/client'
import { useCallback, useEffect, useState } from 'react'
import { LoginScreen } from './features/auth/LoginScreen'
import { PlanWorkspace } from './features/workspace/PlanWorkspace'
import { AdminWorkspace } from './features/admin/AdminWorkspace'
import { PlanEditor } from './features/plan-editor/PlanEditor'
import { buildWeeks } from './features/plan-editor/sampleData'
import { currentUser, logout, setLoginNotice } from './api/auth'
import type { AuthUser } from './api/types'
import { chatOutbox } from './features/chat/chatOutbox'
import { S } from './i18n/strings'
import { BuildUpdateGuard } from './BuildUpdateGuard'

type View = 'login' | 'workspace' | 'sample'

export default function App() {
  const [, setNavigation] = useState(0)
  const navigate = useCallback((to: string) => {
    window.history.replaceState(null, '', to)
    setNavigation(n => n + 1)
  }, [])
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return <Redirect to={'/coach' + window.location.search + window.location.hash} navigate={navigate} />
  if (path === '/coach/welcome') return <Redirect to="/coach" navigate={navigate} />
  if (path === '/coach/set-password') return <SetCoachPasswordPage />
  if (path.startsWith('/i/')) return <InviteLandingPage code={path.slice(3).toUpperCase()} />
  return <CoachEntry path={path} navigate={navigate} />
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

function CoachEntry({ path, navigate }: { path: string; navigate: (to: string) => void }) {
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
    const enter = (user: AuthUser) => navigate(user.needsPhone ? '/coach/phone' : '/coach')
    if (path === '/coach/register') return <CoachAccessPage purpose="register" onLogin={enter} />
    if (path === '/coach/phone' && !currentUser()) return <Redirect to="/coach/login" navigate={navigate} />
    if (path === '/coach/reset') return <CoachAccessPage purpose="reset" onBack={() => navigate('/coach/login')}
      onReset={() => { setLoginNotice('密码已重置，请登录。'); navigate('/coach/login') }} />
  }
  return <WorkspaceApp key={path} enabled={enabled} path={path} navigate={navigate} />
}

function WorkspaceApp({ enabled, path, navigate }: { enabled: boolean; path: string; navigate: (to: string) => void }) {
  const requireCoachLogin = path === '/coach/login'
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (requireCoachLogin) return null
    const cached = currentUser()
    if (!cached || cached.role === 'coach' || cached.role === 'admin') return cached
    // Clear a stale student session written by an older client version rather
    // than entering the coach workspace with an unusable token.
    logout()
    return null
  })
  const [view, setView] = useState<View>(() => (user?.role === 'coach' || user?.role === 'admin' ? 'workspace' : 'login'))

  useEffect(() => {
    if (!user || user.role === 'coach' || user.role === 'admin') return
    logout()
    setUser(null)
    setView('login')
  }, [user])

  const onLogin = (next: AuthUser) => {
    const destination = next.role === 'admin' ? '/' : '/coach'
    if (window.location.pathname !== destination) window.history.replaceState(null, '', destination)
    setUser(next)
    setView('workspace')
  }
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
    if (user.role === 'admin') content = <AdminWorkspace onLogout={onLogout} />
    else if (user.role === 'coach') content = <CoachSession key={user.id} enabled={enabled} me={user} onLogout={onLogout} />
    else content = null
  } else if (enabled && (path === '/coach' || requireCoachLogin)) {
    content = <CoachLoginPage onLogin={onLogin} />
  } else {
    content = (
      <LoginScreen
        selfSignup={enabled}
        onLogin={onLogin}
        onSampleMode={requireCoachLogin ? undefined : () => setView('sample')}
        coachOnboarding={requireCoachLogin}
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
