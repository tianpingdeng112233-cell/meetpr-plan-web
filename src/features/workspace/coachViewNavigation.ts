import type { CoachStudent } from '../../api/types'
import type { CoachView } from './CoachShell'

// Retired persisted view names are accepted only at this compatibility boundary.
export function normalizeCoachView(value: string | null): CoachView {
  if (value === 'requests') return 'board'
  return value === 'board' || value === 'catalog' || value === 'tracking' ? value : 'editor'
}

export function legacyCoachLocation() {
  const params = new URLSearchParams(window.location.search || window.location.hash.slice(1))
  const view = params.get('view')
  const studentId = params.get('studentId') ?? params.get('student')
  if (!view && !studentId) return null
  // Retired messages and feedback links open the named student's editor.
  return { view: normalizeCoachView(view), studentId }
}

export function workspacePageSession(coachId: string) {
  const key = `meetpr.workspace.${coachId}`
  // A new login rotates this local identifier, including after logout in another tab.
  let login: string | null
  try { login = localStorage.getItem('mpw.sessionId') } catch { login = null }
  const clear = () => {
    try { sessionStorage.removeItem(key) } catch { /* Storage is optional. */ }
  }
  return {
    clear,
    read(active: CoachStudent[]): { view: CoachView; studentId?: string } | null {
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        if (saved?.login !== login) return null
        if (saved.view === 'board' || saved.view === 'catalog' || saved.view === 'tracking') {
          return { view: saved.view }
        }
        if (saved.view === 'editor') {
          // The sample has no selected student, even when the roster includes ended bonds.
          if (saved.studentId === null && !active.length) return { view: 'editor' }
          if (active.some(s => s.id === saved.studentId)) {
            return { view: 'editor', studentId: saved.studentId }
          }
        }
      } catch { /* Invalid or unavailable storage uses the normal landing page. */ }
      return null
    },
    save(view: CoachView, studentId: string | null) {
      try {
        sessionStorage.setItem(key, JSON.stringify({ login, view, studentId: view === 'editor' ? studentId : undefined }))
      } catch { clear() }
    },
  }
}

interface CoachViewNavigation {
  currentView: CoachView
  nextView: CoachView
  guardLeave?: () => Promise<boolean>
  refreshEditor: () => Promise<boolean>
  commitView: (view: CoachView) => void
}

/**
 * Keep workspace navigation ordered around editor persistence:
 * leave guard first, then (when returning) a fresh server snapshot, then commit.
 */
export async function navigateCoachView({
  currentView,
  nextView,
  guardLeave,
  refreshEditor,
  commitView,
}: CoachViewNavigation): Promise<boolean> {
  if (nextView === currentView) return true
  if (currentView === 'editor' && guardLeave && !(await guardLeave())) return false
  if (nextView === 'editor' && !(await refreshEditor())) return false
  commitView(nextView)
  return true
}
