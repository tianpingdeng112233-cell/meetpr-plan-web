import { Wordmark } from '../../../components/Wordmark'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CoachStudent, ExerciseStatsOverview, PlanShiftSummary, PlanStatus, StudentOnboardingProfile } from '../../../api/types'
import { StudentProfileCard, type StudentProfileProps } from './StudentProfile'
import { planShiftNoticeText, type StudentPlanCursor } from '../mapping'
import { mmdd, todayISO } from './PlanCalendarControls'
import { S } from '../../../i18n/strings'

export type PlanAction = 'settings' | 'rename' | 'backfill' | 'complete' | 'delete'
interface Option { id: string; label: string; tag?: string; sub?: string; status?: PlanStatus; startDate?: string }

interface Props {
  samplePreview?: boolean
  feedbackOpen?: boolean
  pendingVideoCount?: number
  onToggleFeedback?: () => void
  showActuals?: boolean
  onToggleActuals?: () => void
  studentName: string
  planName: string
  published: boolean
  publishedDirty?: boolean
  readOnly?: boolean
  studentEnded?: boolean
  statusText: string
  onPublish: () => void
  // optional switchers (connected mode)
  students?: Option[]
  currentStudentId?: string
  onSwitchStudent?: (id: string) => void | Promise<void>
  plans?: Option[]
  studentProgress?: string
  onOpenStudentCurrent?: () => Promise<void>
  handoffLabel?: string
  onRetryHandoff?: () => void
  currentPlanId?: string
  onSwitchPlan?: (id: string) => void | Promise<void>
  weeksCount?: number
  onPlanSettings?: () => void
  onNewPlan?: () => void | Promise<void>
  onBackToBoard?: () => void | Promise<void>
  currentPlanStatus?: PlanStatus
  onDeleteCurrentDraft?: () => void | Promise<void>
  onMarkComplete?: () => void | Promise<void>
  /** Backfill past, unlogged sessions of the current plan as assumed-complete. */
  onBackfillHistory?: () => void | Promise<void>
  /** Rename the current plan (plan dropdown's ✎ row). */
  onRenamePlan?: () => void
  onSave?: () => void
  saving?: boolean
  submitDisabled?: boolean
  draftSaveFailed?: boolean
  onPlanAction?: (id: string, action: PlanAction) => void | Promise<void>
  planStartDate?: string
  calendarLocked?: boolean
  calendarLockedHint?: string
  onChangeStartDate?: (startDate: string) => Promise<void>
  onNewExercise?: () => void
  /** Rows needing attention (unbound / no sets); click cycles to the next one. */
  issueCount?: number
  issueHint?: string
  onJumpIssue?: () => void
  totalShiftDays?: number
  latestShift?: PlanShiftSummary | null
  undoingShift?: boolean
  undoNeedsRefresh?: boolean
  onUndoShift?: () => void | Promise<void>
  studentPlanCursor?: StudentPlanCursor | null
  /** Spec 042 §1: profile card behind the student name. */
  student?: CoachStudent
  onStudentChanged?: StudentProfileProps['onChanged']
  onBeforeUnbind?: StudentProfileProps['onBeforeUnbind']
  onboardingProfile?: StudentOnboardingProfile | null
  exerciseStatsOverview?: ExerciseStatsOverview | null
}


export function TopBar(p: Props) {
  const [menu, setMenu] = useState<'plan' | null>(null)
  const [actions, setActions] = useState<{ option: Option; top: number; left: number } | null>(null)
  const planAnchor = useRef<HTMLButtonElement>(null)
  const close = () => { setMenu(null); setActions(null) }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(null); setActions(null) } }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  const anchor = planAnchor.current
  const rect = anchor?.getBoundingClientRect()
  const options: Option[] = p.plans?.length ? p.plans : [{ id: p.currentPlanId ?? 'current', label: p.planName, status: p.currentPlanStatus, startDate: p.planStartDate }]
  const currentId = p.currentPlanId
  const action = (label: string, callback?: () => void | Promise<void>, danger = false, disabled = false) => callback && <button type="button" role="menuitem" className={danger ? 'danger' : ''} disabled={disabled} onClick={() => { close(); void callback() }}>{label}</button>
  const callback = (option: Option, kind: PlanAction) => {
    if (p.onPlanAction) return () => p.onPlanAction!(option.id, kind)
    if (option.id !== (p.currentPlanId ?? 'current')) return undefined
    return { settings: p.onPlanSettings, rename: p.onRenamePlan, backfill: p.onBackfillHistory, complete: p.onMarkComplete, delete: p.onDeleteCurrentDraft }[kind]
  }
  const actionStatus = actions?.option.status ?? (actions?.option.id === (p.currentPlanId ?? 'current') ? p.currentPlanStatus : undefined)
  const editableAction = actionStatus === 'draft' || actionStatus === 'published' || actionStatus === undefined
  return <>
    <div className="plan-context-bar block-topbar" data-plan-context-bar="" aria-label={S.editor.planContext}
      style={{ height:56, flex:'0 0 56px', flexWrap:'nowrap', overflowX:'auto', overflowY:'hidden', whiteSpace:'nowrap' }}>
      <Wordmark /><span className="plan-context-divider" />
      {p.samplePreview ? <span className="block-student-name" title={p.studentName}><small>{S.block.student}</small> {p.studentName}<small className="sample-label">{S.workspace.overview.sampleLabel}</small></span>
        : <StudentProfileCard student={p.student} studentName={p.studentName} onChanged={p.onStudentChanged} onBeforeUnbind={p.onBeforeUnbind}
          profile={p.onboardingProfile} overview={p.exerciseStatsOverview} />}
      <button ref={planAnchor} data-plan-menu-trigger="" title={p.planName} aria-expanded={menu === 'plan'} aria-haspopup="menu" onClick={() => setMenu(menu === 'plan' ? null : 'plan')}><small>{S.block.cycle}</small> {p.planName}{p.planStartDate ? ` · ${mmdd(p.planStartDate)}` : ''}{p.weeksCount ? ` · ${S.common.countWeeks(p.weeksCount)}` : ''} ▾</button>
      {p.handoffLabel && <small role="status" data-plan-handoff="" title={p.handoffLabel}>{p.handoffLabel}</small>}
      {p.studentProgress && <button type="button" data-student-progress="" disabled={!p.onOpenStudentCurrent} onClick={() => void p.onOpenStudentCurrent?.()} title={S.workspace.handoff.openCurrent}>
        {p.studentProgress}{p.studentPlanCursor?.kind === 'day' ? ` · W${p.studentPlanCursor.weekNumber}D${p.studentPlanCursor.dayOrdinal}` : ''}
      </button>}
      {p.onRetryHandoff && <button type="button" onClick={p.onRetryHandoff}>{S.workspace.handoff.retry}</button>}
      <span className="plan-context-spacer" />
      {(p.issueCount ?? 0) > 0 && <button title={p.issueHint} onClick={p.onJumpIssue}>{S.editor.issuesToReview(p.issueCount!)}</button>}
      <button type="button" className="feedback-toggle" data-feedback-toggle="" aria-label={S.block.feedback} aria-pressed={p.feedbackOpen ?? false} onClick={p.onToggleFeedback}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><path d="M3 2h10v8H7l-4 3V2Z" /></svg>
        {S.block.feedback}{!!p.pendingVideoCount && <span data-feedback-count="">{p.pendingVideoCount}</span>}
      </button>
      <button type="button" className="show-actuals" role="switch" aria-label={S.block.showActuals} aria-checked={p.showActuals ?? false} onClick={p.onToggleActuals}>{S.block.showActuals}<i aria-hidden="true" /></button>
      {!p.samplePreview && <span className={`plan-autosave-status${p.publishedDirty ? ' published-dirty' : ''}`} data-testid="plan-save-status" role="status" title={p.statusText}><span className={p.published ? 'published' : ''} aria-hidden="true" />{p.statusText}</span>}
      {!p.published && !p.readOnly && p.draftSaveFailed && p.onSave && <button type="button" disabled={p.saving || p.submitDisabled} onClick={p.onSave}>{S.block.retrySave}</button>}
      {!p.samplePreview && <button className="block-primary" disabled={p.studentEnded || p.readOnly || p.saving || p.submitDisabled || (p.published && !p.onSave)} onClick={p.published ? p.onSave : p.onPublish} title={p.studentEnded ? S.workspace.studentRail.readOnlyHint : p.readOnly ? S.editor.historicalReadOnlyHint : undefined}>
        {p.studentEnded ? S.workspace.studentRail.readOnly : p.readOnly ? S.editor.historicalReadOnly : p.saving ? S.editor.saving : p.published ? S.editor.updatePlan : S.editor.publishToStudent}
      </button>}

    </div>
    {menu && rect && createPortal(<>
      <div className="block-menu-backdrop" onClick={close} />
      <div role="menu" className="block-plan-menu" style={{ top:rect.bottom + 6, left:Math.min(rect.left, window.innerWidth - 316) }}>
        {menu === 'plan' && <header>{S.block.switchPlan}</header>}
        {options.map(option => <div key={option.id} className={`plan-menu-row${option.id === currentId ? ' current' : ''}`}>
          <button type="button" role="menuitem" onClick={() => { close(); void p.onSwitchPlan?.(option.id) }}><span>{option.label}</span><small>{option.startDate ? `${mmdd(option.startDate)} · ` : ''}{option.tag}</small></button>
          {!p.studentEnded && menu === 'plan' && <button type="button" aria-label={S.sheetImport.planActions(option.label)} aria-haspopup="menu" aria-expanded={actions?.option.id === option.id} onClick={event => {
            const bounds = event.currentTarget.getBoundingClientRect()
            setActions(actions?.option.id === option.id ? null : { option, top: Math.min(bounds.top, window.innerHeight - 260), left: Math.min(bounds.right + 6, window.innerWidth - 316) })
          }}>⋯</button>}
        </div>)}
        <hr />
        {p.onNewPlan && <button type="button" role="menuitem" className="plan-menu-new" disabled={p.studentEnded}
          onClick={() => { close(); p.onNewPlan?.() }}>{S.editor.newPlan}</button>}

      </div>
      {!p.studentEnded && actions && menu === 'plan' && <div role="menu" data-plan-actions="" className="block-plan-menu plan-row-actions" style={{ top: Math.max(8, actions.top), left: Math.max(8, actions.left) }}>
        {editableAction && action(S.block.settingsMenu, callback(actions.option, 'settings'), false, p.saving)}
        {editableAction && action(S.editor.renameCurrentPlan, callback(actions.option, 'rename'), false, p.saving)}
        {actionStatus !== 'draft' && (actions.option.startDate ?? p.planStartDate ?? '') < todayISO() && action(S.editor.backfillPastTraining, callback(actions.option, 'backfill'), false, p.saving)}
        {actionStatus === 'published' && action(S.editor.markCompleted, callback(actions.option, 'complete'), false, p.saving)}
        {actionStatus === 'draft' && <><hr />{action(S.editor.deleteCurrentDraft, callback(actions.option, 'delete'), true, p.saving)}</>}
      </div>}
    </>, document.body)}
    <PlanShiftNotice {...p} />
  </>
}


export function PlanShiftNotice(p: Pick<Props, 'totalShiftDays' | 'latestShift' | 'onUndoShift' | 'undoingShift' | 'undoNeedsRefresh'>) {
  const notice = planShiftNoticeText(p.totalShiftDays ?? 0, p.latestShift ?? null)
  return notice ? <div className="block-shift-notice" data-plan-shift-notice="">{notice}
    {p.latestShift && p.onUndoShift && <button type="button" data-plan-shift-undo="" disabled={p.undoingShift} onClick={() => { void p.onUndoShift?.() }}>{p.undoNeedsRefresh ? S.editor.retryShiftRefresh : S.editor.undoShift}</button>}
  </div> : null
}
