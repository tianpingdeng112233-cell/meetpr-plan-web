import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { setStudentOneRm } from '../../../api/coach'
import type { LiftFamily, StudentOnboardingProfile } from '../../../api/types'
import { S } from '../../../i18n/strings'
import { registerReloadBlocker } from '../../../reloadSafety'
import { trainingKg } from '../../workspace/WorkspaceCommon'

interface Draft {
  lift: LiftFamily
  value: string
  /** What the cell showed when the coach started typing. */
  from: string
  status: 'editing' | 'saving' | 'failed'
}

/**
 * A menu or modal is open in front of the page. Judged by what is open, not by
 * where focus is: focus falls back to the page while those layers are still up.
 */
export const frontLayerOpen = () => !!document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]')

// Keep an open profile or wall detail visible through a suggestion decision.
export const isSuggestionTarget = (target: EventTarget | null) => target instanceof Element &&
  !!target.closest('.training-alert-card[data-kind=one_rm], .training-alert-bell[data-has-suggestions]')

const validWeight = (value: string) =>
  /^\d+(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 600

// PlanWorkspace stays mounted even when the template editor replaces the entire shell.
export function useTrainingOneRm(onSaved: (id: string, lift: LiftFamily, kg: string) => void, notify: (message: string) => void) {
  const [adoption, setAdoption] = useState<{ id: string; lift: LiftFamily }>()
  function adopt(id: string, lift: LiftFamily, kg: string) {
    onSaved(id, lift, kg)
    setAdoption({ id, lift })
  }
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
    const current = latest.current[id]
    if (current?.status === 'saving') return
    replace(id, { lift, value, from: current?.lift === lift ? current.from : value, status: 'editing' })
  }
  function cancel(id: string) {
    if (latest.current[id]?.status !== 'saving') replace(id)
  }
  async function save(id: string) {
    const draft = latest.current[id]
    if (!draft || draft.status === 'saving') return
    const { lift, value } = draft
    // Nothing typed: saving would only write back a number that may have
    // changed underneath meanwhile.
    if (value.trim() === draft.from.trim() || (validWeight(value) && Number(value) === Number(draft.from))) return replace(id)
    if (!validWeight(value)) return
    replace(id, { ...draft, status: 'saving' })
    try {
      const result = await setStudentOneRm(id, lift, String(Number(value)))
      // The workspace is gone (signed out, another account): nothing to update.
      if (!alive.current) return
      const kg = result[`${lift}_1rm_kg`] ?? value
      onSaved(id, lift, kg)
      replace(id)
      notify(S.stats.oneRmSaved(S.common.liftFamily[lift], trainingKg(kg)))
    } catch {
      if (alive.current) replace(id, { ...draft, status: 'failed' })
    }
  }
  /** The coach can no longer edit this athlete (unbound meanwhile): let go of the draft. */
  function release(id: string) {
    if (latest.current[id] && latest.current[id]?.status !== 'saving') replace(id)
  }
  return { drafts, edit, cancel, save, release, adopt, adoption }
}

export const TrainingOneRmContext = createContext<ReturnType<typeof useTrainingOneRm> & {
  /** Opens the top-bar profile card of this student; a new token opens it again. */
  openProfile?: { studentId: string; token: number }
  /** The card took the request: forget it, so a remount does not open it again. */
  onProfileOpened?: () => void
} | null>(null)
export const TrainingOneRmProvider = TrainingOneRmContext.Provider

// Only a row already open when the coach adopts a suggestion should flash.
export function useTrainingOneRmFlash(studentId?: string) {
  const adoption = useContext(TrainingOneRmContext)?.adoption
  const previous = useRef(adoption)
  const [flash, setFlash] = useState<LiftFamily | null>(null)
  useLayoutEffect(() => {
    if (adoption && previous.current !== adoption && adoption.id === studentId) setFlash(adoption.lift)
    previous.current = adoption
  }, [adoption, studentId])
  return [flash, setFlash] as const
}

export function TrainingOneRmRow({ profile, studentId }: {
  profile: StudentOnboardingProfile | null
  studentId?: string
}) {
  const workspace = useContext(TrainingOneRmContext)
  const draft = studentId ? workspace?.drafts[studentId] : undefined
  const saving = draft?.status === 'saving'
  const previous = useRef(draft)
  const row = useRef<HTMLElement>(null)
  const buttons = useRef<Partial<Record<LiftFamily, HTMLButtonElement | null>>>({})
  const input = useRef<HTMLInputElement>(null)
  const [flash, setFlash] = useTrainingOneRmFlash(studentId)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = draft
    const active = document.activeElement
    // Never pull focus out from under a menu or modal opened meanwhile.
    const restoreFocus = !frontLayerOpen() && (active === document.body || row.current?.contains(active))
    if (before && !draft) {
      if (restoreFocus) buttons.current[before.lift]?.focus()
      if (before.status === 'saving') setFlash(before.lift)
    } else if (restoreFocus && draft?.status === 'failed') input.current?.focus()
  }, [draft])
  const label = S.stats.context.trainingOneRm

  return <>
    <dt className="training-rm-label">{label}</dt>
    <dd ref={row} className="training-rm" onKeyDown={event => {
      if (!draft || !studentId || saving || event.nativeEvent.isComposing) return
      // Shortcuts are the app's, and with a menu or modal in front the keys are theirs.
      if (event.ctrlKey || event.metaKey || event.altKey || frontLayerOpen()) return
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
          if (draft?.lift === lift && studentId) return <label key={lift}
            className={`training-rm-cell editing${flash === lift ? ' flash' : ''}`} onAnimationEnd={() => setFlash(null)}>
            <small>{name}</small>
            <input ref={input} disabled={saving} autoFocus inputMode="decimal" aria-label={`${name} ${label}`} value={draft.value}
              onFocus={event => event.target.select()} onChange={event => !frontLayerOpen() && workspace?.edit(studentId, lift, event.target.value)} />
          </label>
          return <button type="button" key={lift} ref={el => { buttons.current[lift] = el }}
            className={`training-rm-cell${flash === lift ? ' flash' : ''}`}
            onAnimationEnd={() => setFlash(null)} disabled={!workspace || !studentId || !profile || saving}
            onClick={() => studentId && !frontLayerOpen() && workspace?.edit(studentId, lift, current == null ? '' : trainingKg(current))}>
            <small>{name}</small><b>{trainingKg(current)}</b>
          </button>
        })}
      </div>
      {draft?.status === 'failed' && <p role="alert">{S.stats.oneRmFailed}</p>}
      {draft && studentId && workspace && <div className="training-rm-actions">
        {/* Reachable by Shift+Tab from a modal without a focus trap: its keys must not act here. */}
        <button type="button" disabled={saving} onClick={() => !frontLayerOpen() && workspace.cancel(studentId)}>{S.common.cancel}</button>
        <button type="button" disabled={saving || !validWeight(draft.value)} onClick={() => !frontLayerOpen() && void workspace.save(studentId)}>{S.common.save}</button>
      </div>}
    </dd>
  </>
}
