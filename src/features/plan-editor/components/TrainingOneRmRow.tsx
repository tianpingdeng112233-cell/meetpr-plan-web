import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { setStudentOneRm } from '../../../api/coach'
import type { OneRmUpdate } from '../../../api/overviewAlerts'
import type { LiftFamily, StudentOnboardingProfile } from '../../../api/types'
import { S } from '../../../i18n/strings'
import { registerReloadBlocker } from '../../../reloadSafety'
import { trainingKg } from '../../workspace/WorkspaceCommon'

interface Draft {
  lift: LiftFamily
  value: string
  status: 'editing' | 'saving' | 'failed'
}

const validWeight = (value: string) =>
  /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 600

// PlanWorkspace stays mounted even when the template editor replaces the entire shell.
export function useTrainingOneRm(onSaved: (id: string, lift: LiftFamily, kg: string) => void) {
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({})
  // Event handlers must see the same snapshot immediately, even before React
  // commits disabled controls (e.g. Enter followed by a click in one batch).
  const latest = useRef(drafts)
  // A new build must not reload the page over a number the coach has typed,
  // is saving, or failed to save (even with the profile card closed).
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    const dirty = () => Object.values(latest.current).some(Boolean)
    // Same two layers as the plan editor: our own reload, and the browser's.
    const release = registerReloadBlocker(dirty)
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty()) return
      event.preventDefault()
      event.returnValue = '' // Chrome still needs returnValue for the native leave prompt
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      alive.current = false
      release()
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [])
  function replace(id: string, draft?: Draft) {
    latest.current = { ...latest.current, [id]: draft }
    setDrafts(latest.current)
  }
  function edit(id: string, lift: LiftFamily, value: string) {
    if (latest.current[id]?.status !== 'saving') replace(id, { lift, value, status: 'editing' })
  }
  function cancel(id: string) {
    if (latest.current[id]?.status !== 'saving') replace(id)
  }
  async function save(id: string) {
    const draft = latest.current[id]
    if (!draft || draft.status === 'saving' || !validWeight(draft.value)) return
    const { lift, value } = draft
    replace(id, { ...draft, status: 'saving' })
    try {
      const result = await setStudentOneRm(id, lift, String(Number(value)))
      // The workspace is gone (signed out, another account): nothing to update.
      if (!alive.current) return
      const kg = result[`${lift}_1rm_kg`] ?? value
      onSaved(id, lift, kg)
      replace(id)
      const detail = S.stats.oneRmSaved(S.common.liftFamily[lift], trainingKg(kg))
      window.dispatchEvent(new CustomEvent('meetpr:toast', { detail }))
    } catch {
      if (alive.current) replace(id, { ...draft, status: 'failed' })
    }
  }
  /** The coach can no longer edit this athlete (unbound meanwhile): let go of the draft. */
  function release(id: string) {
    if (latest.current[id] && latest.current[id]?.status !== 'saving') replace(id)
  }
  return { drafts, edit, cancel, save, release }
}

export const TrainingOneRmContext = createContext<ReturnType<typeof useTrainingOneRm> & {
  profileError?: boolean
  openUpdate?: OneRmUpdate
  /** Opens the top-bar profile card of this student; a new token opens it again. */
  openProfile?: { studentId: string; token: number }
  /** The card took the request: forget it, so a remount does not open it again. */
  onProfileOpened?: () => void
  onDisplayed: (update: OneRmUpdate) => void
} | null>(null)
export const TrainingOneRmProvider = TrainingOneRmContext.Provider

export function TrainingOneRmRow({ profile, studentId, highlight }: {
  profile: StudentOnboardingProfile | null
  studentId?: string
  highlight?: OneRmUpdate
}) {
  const workspace = useContext(TrainingOneRmContext)
  const draft = studentId ? workspace?.drafts[studentId] : undefined
  const saving = draft?.status === 'saving'
  const previous = useRef(draft)
  const row = useRef<HTMLElement>(null)
  const buttons = useRef<Partial<Record<LiftFamily, HTMLButtonElement | null>>>({})
  const input = useRef<HTMLInputElement>(null)
  const [flash, setFlash] = useState<LiftFamily | null>(null)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = draft
    const active = document.activeElement
    const restoreFocus = active === document.body || row.current?.contains(active)
    if (before && !draft) {
      if (restoreFocus) buttons.current[before.lift]?.focus()
      if (before.status === 'saving') setFlash(before.lift)
    } else if (restoreFocus && draft?.status === 'failed') input.current?.focus()
  }, [draft])
  const viewingDraft = highlight && draft?.lift === highlight.lift
  useLayoutEffect(() => {
    if (highlight && !viewingDraft) setFlash(highlight.lift)
  }, [highlight, viewingDraft])
  const displayed = useRef<OneRmUpdate>()
  const [uncovered, setUncovered] = useState(0)
  useEffect(() => {
    if (!highlight || highlight === displayed.current || viewingDraft || !workspace) return
    // The alert is dismissed only once the coach can actually see the cell
    // flash: not in a background tab, not underneath a dialog opened meanwhile.
    const visible = () => {
      const cell = buttons.current[highlight.lift]
      if (!cell?.isConnected || document.visibilityState === 'hidden') return false
      cell.scrollIntoView?.({ block: 'nearest' })
      const box = cell.getBoundingClientRect()
      const front = document.elementFromPoint?.(box.left + box.width / 2, box.top + box.height / 2)
      return !front || cell.contains(front)
    }
    if (visible()) {
      // The first flash may have played out of sight. Replay it, then report.
      if (flash !== highlight.lift) return setFlash(highlight.lift)
      displayed.current = highlight
      workspace.onDisplayed(highlight)
      return
    }
    const timer = window.setInterval(() => {
      if (!visible()) return
      window.clearInterval(timer)
      setUncovered(n => n + 1)
    }, 400)
    return () => window.clearInterval(timer)
  }, [highlight, viewingDraft, workspace, flash, uncovered])
  const label = S.stats.context.trainingOneRm

  return <>
    <dt className="training-rm-label">{label}</dt>
    <dd ref={row} className="training-rm" onKeyDown={event => {
      if (!draft || !studentId || saving || event.nativeEvent.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        workspace?.cancel(studentId)
      } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
        event.preventDefault()
        void workspace?.save(studentId)
      }
    }}>
      <div className="training-rm-cells">
        {(['squat', 'bench', 'deadlift'] as const).map(lift => {
          const name = S.common.liftFamily[lift]
          const current = profile?.[`${lift}_1rm_kg`]
          if (draft?.lift === lift && studentId) return <label key={lift} className="training-rm-cell editing">
            <small>{name}</small>
            <input ref={input} disabled={saving} autoFocus inputMode="decimal" aria-label={`${name} ${label}`} value={draft.value}
              onFocus={event => event.target.select()} onChange={event => workspace?.edit(studentId, lift, event.target.value)} />
          </label>
          return <button type="button" key={lift} ref={el => { buttons.current[lift] = el }}
            className={`training-rm-cell${flash === lift ? ' flash' : ''}`}
            onAnimationEnd={() => setFlash(null)} disabled={!workspace || !studentId || !profile || saving}
            onClick={() => studentId && workspace?.edit(studentId, lift, current == null ? '' : trainingKg(current))}>
            <small>{name}</small><b>{trainingKg(current)}</b>
          </button>
        })}
      </div>
      {viewingDraft && <div role="status">
        {S.workspace.trainingAlerts.oneRmUpdated} · {S.common.liftFamily[highlight.lift]} {trainingKg(profile?.[`${highlight.lift}_1rm_kg`])}
      </div>}
      {draft?.status === 'failed' && <p role="alert">{S.stats.oneRmFailed}</p>}
      {draft && studentId && workspace && <div className="training-rm-actions">
        <button type="button" disabled={saving} onClick={() => workspace.cancel(studentId)}>{S.common.cancel}</button>
        <button type="button" disabled={saving || !validWeight(draft.value)} onClick={() => void workspace.save(studentId)}>{S.common.save}</button>
      </div>}
    </dd>
  </>
}
