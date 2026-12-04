import { CoachApplicationPage } from './features/onboarding/OnboardingPages'
import { InviteLandingPage } from './features/onboarding/InviteLandingPage'
import { SetCoachPasswordPage } from './features/onboarding/SetCoachPasswordPage'
import { CoachWelcomePage } from './features/onboarding/CoachWelcomePage'
import { useEffect, useState } from 'react'
import { LoginScreen } from './features/auth/LoginScreen'
import { PlanWorkspace } from './features/workspace/PlanWorkspace'
import { AdminWorkspace } from './features/admin/AdminWorkspace'
import { PlanEditor } from './features/plan-editor/PlanEditor'
import { buildWeeks } from './features/plan-editor/sampleData'
import { ACCOUNT_SUSPENDED_EVENT, listenForSuspensionInOtherTabs } from './api/client'
import { clearSession, currentUser, logout } from './api/auth'
import type { AuthUser } from './api/types'
import { chatOutbox, resumeChatOutbox, suspendChatOutbox } from './features/chat/chatOutbox'
import { S } from './i18n/strings'
import { BuildUpdateGuard } from './BuildUpdateGuard'

type View = 'login' | 'workspace' | 'sample'

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (path === '/coach') return <CoachApplicationPage />
  if (path.startsWith('/i/')) return <InviteLandingPage code={path.slice(3).toUpperCase()} />
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const requireCoachLogin = path === '/coach/login'
  const onboarding = path === '/coach/welcome' || path === '/coach/set-password'
  const [user, setUser] = useState<AuthUser | null>(() => {
    if (requireCoachLogin || onboarding) return null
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

  const [suspended, setSuspended] = useState(false)
  useEffect(() => {
    const onSuspended = () => {
      suspendChatOutbox(user?.id)
      clearSession()
      if (onboarding) window.history.replaceState(null, '', '/coach/login')
      setUser(null)
      setSuspended(true)
      setView('login')
    }
    window.addEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
    const stopListening = listenForSuspensionInOtherTabs()
    return () => {
      stopListening()
      window.removeEventListener(ACCOUNT_SUSPENDED_EVENT, onSuspended)
    }
  }, [onboarding, user])

  if (path === '/coach/set-password') return <SetCoachPasswordPage onSuspended={() => {
    window.history.replaceState(null, '', '/coach/login')
    setSuspended(true)
  }} />
  if (path === '/coach/welcome') return <CoachWelcomePage />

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
    const onLogout = () => { chatOutbox.reset(); logout(); setUser(null); setView('login') }
    if (user.role === 'admin') content = <AdminWorkspace onLogout={onLogout} />
    else if (user.role === 'coach') content = <PlanWorkspace onLogout={onLogout} me={user} />
    else content = null
  } else {
    content = (
      <LoginScreen
        initiallySuspended={suspended}
        onLogin={(u) => {
          if (requireCoachLogin) window.history.replaceState(null, '', '/')
          resumeChatOutbox(u.id)
          setSuspended(false); setUser(u); setView('workspace')
        }}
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
