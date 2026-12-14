import { beginPlan, type PlanObservation } from '../plan-editor/planObservation'
import type { GroupBlock } from '../../api/plans'
import type { PlanResponse } from '../../api/types'
import { afterPlan, meetStart, overlapWeeks, scheduleBlocks, type BlockRow } from './blockDates'
import { ApiException } from '../../api/client'
import { useVip } from '../vip/context'
import { planOverlapMessage } from '../plan-editor/planOverlap'
import { WeekdayPicker } from '../plan-editor/import/WeekdayPicker'
import { getImportStatus, type ImportStatus } from '../../api/planImports'
import { ImportPlanDialog, type ImportedPlan } from '../plan-editor/import/ImportPlanDialog'
import type { ExerciseIndex } from '../plan-editor/exerciseIndex'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { calendarFieldLabel, calendarInputStyle, mmdd, planEndISO, weekdayIndex } from '../plan-editor/components/PlanCalendarControls'
import { defaultFirstDate, orderedWeekdays } from './blockPlanSettings'
import { S } from '../../i18n/strings'
import { registerReloadBlocker } from '../../reloadSafety'

const overlay: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 140,
  display: 'grid',
  placeItems: 'center',
  background: 'color-mix(in srgb, var(--bg) 68%, transparent)',
}

const panel: CSSProperties = {
  width: 430,
  maxWidth: 'calc(100vw - 32px)',
  boxSizing: 'border-box',
  borderRadius: 'var(--r-md)',
  border: '1px solid var(--border-strong)',
  background: 'var(--surface-2)',
  boxShadow: 'var(--elev-modal)',
  padding: 22,
  display: 'grid',
  gap: 'var(--sp-base)',
}

const secondaryButton: CSSProperties = {
  height: 36,
  padding: '0 14px',
  borderRadius: 'var(--r-md)',
  border: '1px solid var(--border-strong)',
  background: 'transparent',
  color: 'var(--fg-secondary)',
  font: 'inherit',
  fontWeight: 600,
  cursor: 'pointer',
}

const primaryButton: CSSProperties = {
  ...secondaryButton,
  borderColor: 'var(--ink)',
  background: 'var(--ink)',
  color: 'var(--white)',
}

export interface BlockPlanSettings { name: string; weeks: number; startDate: string; weekdays: number[] }

export function NewPlanDialog({ creation, plans = [], competitionDate, onCreateGroup, open, studentName, onClose, onCreate, settings, initialStartDate, traineeId, exerciseIndex, onImported, calendarLocked = false, calendarLockedHint, weeksLocked = false }: {
  open: boolean
  studentName: string
  onClose: () => void
  onCreate: (name: string, weeks: number, startDate: string, anchorWeekday: number, weekdays: number[]) => Promise<void>
  plans?: PlanResponse[]
  competitionDate?: string | null
  creation?: React.MutableRefObject<PlanObservation>
  onCreateGroup?: (name: string, blocks: GroupBlock[], weekdays: number[]) => Promise<void>
  traineeId?: string
  exerciseIndex?: ExerciseIndex | null
  onImported?: (result: ImportedPlan) => void | Promise<void>
  initialStartDate?: string
  settings?: BlockPlanSettings
  calendarLockedHint?: string
  calendarLocked?: boolean
  weeksLocked?: boolean
}) {
  const { enforced, paidVersion } = useVip()
  const [importStatus, setImportStatus] = useState<ImportStatus | null>(null)
  const [method, setMethod] = useState<'manual' | 'import'>('manual')
  const localCreation = useRef<PlanObservation>()
  const active = creation ?? localCreation
  useEffect(() => {
    if (!open || settings || !traineeId) return
    const session = beginPlan(traineeId, method === 'manual' ? 'blank' : 'excel')
    active.current = session
    return () => {
      if (!creation || !session?.planId) session?.close()
    }
  }, [open, traineeId, method, !!settings, active])
  const cancel = () => { if (!settings) active.current?.close(true); onClose() }
  useEffect(() => {
    setMethod('manual'); setImportStatus(null)
  }, [open, traineeId, !!settings])
  useEffect(() => {
    if (!open || settings || !traineeId) return
    let live = true
    void getImportStatus(traineeId).then(status => { if (live) setImportStatus(status) }).catch(() => {})
    return () => { live = false }
  }, [open, traineeId, !!settings, paidVersion])
  const copy = S.workspace.blocks
  const published = plans.filter(plan => plan.status === 'published')
  const latest = published.reduce<PlanResponse | undefined>((last, plan) => !last || plan.end_date > last.end_date ? plan : last, undefined)
  const [rows, setRows] = useState<BlockRow[]>([])
  const [groupName, setGroupName] = useState('')
  const [backwards, setBackwards] = useState(false)
  const [manualMeet, setManualMeet] = useState<string | undefined>()
  const meet = manualMeet ?? competitionDate ?? ''
  const changeRow = (i: number, patch: Partial<BlockRow>) => setRows(prev => prev.map((r,j) => i === j ? { ...r, ...patch } : r))
  const [name, setName] = useState(S.workspace.dialogs.newPlan)
  const [weeks, setWeeks] = useState(4)
  const [days, setDays] = useState<number[]>([0, 2, 4, 5])
  const [first, setFirst] = useState(0)
  const [startDate, setStartDate] = useState(defaultFirstDate(0))
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const reloadBlockedRef = useRef(false)
  reloadBlockedRef.current = open || creating
  useEffect(() => registerReloadBlocker(() => reloadBlockedRef.current), [])
  useEffect(() => {
    if (!open) return
    setName(settings?.name ?? copy.initial)
    setRows([{ name: copy.initial, weeks: 4 }]); setGroupName(''); setBackwards(false); setManualMeet(undefined)
    setWeeks(settings?.weeks ?? 4)
    const firstDay = initialStartDate ? weekdayIndex(initialStartDate) : 0
    setDays(settings?.weekdays ?? [0, 2, 4, 5].map(day => (day + firstDay) % 7))
    setFirst(settings?.weekdays[0] ?? firstDay)
    setStartDate(settings?.startDate ?? initialStartDate ?? (latest ? afterPlan(latest.end_date, 0) : defaultFirstDate(0)))
    setCreating(false); setError('')
  }, [open])
  if (!open) return null
  const tabs = importStatus?.enabled && <div className="import-tabs" role="group" aria-label={S.workspace.dialogs.newPlanTitle}>
    <button type="button" aria-pressed={method === 'manual'} onClick={() => setMethod('manual')}>{S.sheetImport.manual}</button>
    <button type="button" aria-pressed={method === 'import'} onClick={() => setMethod('import')}>{S.sheetImport.title}</button>
  </div>
  if (method === 'import' && importStatus && traineeId && exerciseIndex && onImported) return <ImportPlanDialog
    traineeId={traineeId} studentName={studentName} status={importStatus} exerciseIndex={exerciseIndex}
    creation={active} onCreated={onImported} onClose={cancel} tabs={tabs} onRemainingChange={remaining => setImportStatus(prev => prev ? { ...prev, remaining_today: remaining } : prev)} />
  const ordered = orderedWeekdays(days, first)
  const total = rows.reduce((sum,row) => sum + row.weeks, 0)
  const start = backwards ? (meet ? meetStart(meet, first, total) : '') : startDate
  const blocks = scheduleBlocks(start, rows)
  const conflicts = blocks.map(block => published.flatMap(plan => {
    const weeks = overlapWeeks(block, plan)
    return weeks ? [copy.clash(plan.name, weeks)] : []
  }))
  const valid = !settings ? !!blocks.length && days.length > 0 && weekdayIndex(start) === first
    && rows.every(row => row.name.trim()) && (rows.length === 1 || (!!groupName.trim() && !!onCreateGroup)) && conflicts.every(list => !list.length)
    : name.trim().length > 0 && days.length > 0 && !!startDate
    && (calendarLocked || weekdayIndex(startDate) === first || (settings?.startDate === startDate && settings.weekdays[0] === first))
  const title = settings ? S.block.settings : copy.title
  const chooseFirst = (value: number) => { setFirst(value); if (!calendarLocked) setStartDate(!settings && latest ? afterPlan(latest.end_date, value) : defaultFirstDate(value)) }
  return <div onMouseDown={() => { if (!creating) cancel() }} style={overlay}>
    <form role="dialog" aria-modal="true" aria-label={title} className="block-plan-dialog" onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key === 'Escape' && !creating) cancel() }}
      onSubmit={event => {
        event.preventDefault()
        if (!valid || creating) return
        setCreating(true); setError('')
        const request = settings ? onCreate(name.trim(), weeks, startDate, weekdayIndex(startDate) + 1, ordered)
          : rows.length === 1 ? onCreate(blocks[0].name, total, start, first + 1, ordered)
          : onCreateGroup!(groupName.trim(), blocks, ordered)
        void request.catch((reason: unknown) => {
          if (enforced && reason instanceof ApiException && reason.code === 'ENTITLEMENT_REQUIRED') return
          setError(planOverlapMessage(reason) ?? (reason instanceof Error && reason.message === 'PATTERN_CONFLICT' ? S.block.patternConflict : reason instanceof Error && reason.message === 'PATTERN_STORAGE_FAILED' ? S.block.patternFailed : settings ? S.block.settingsFailed : S.workspace.dialogs.createFailed))
        }).finally(() => setCreating(false))
      }} style={{ ...panel, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto', width: settings ? 540 : 620, borderRadius: 14 }}>
      <div className="import-title"><h3 style={{ margin: 0, fontSize: 20 }}>{title}</h3>{tabs}</div>
      <div style={{ color: 'var(--fg-tertiary)', fontSize: 12 }}>{S.workspace.dialogs.studentPrefix}{studentName}</div>
      {settings ? <div className="block-plan-name-weeks" style={{ display: 'grid', gridTemplateColumns: '1fr' }}>
        <label><span style={calendarFieldLabel}>{S.workspace.dialogs.planName}</span>
          <input autoFocus value={name} disabled={!!settings || creating} onChange={event => setName(event.target.value)} style={calendarInputStyle} /></label>
        <fieldset disabled={creating || weeksLocked}><legend>{S.block.weeks}</legend>
          <div className="block-week-options">{Array.from({ length: 10 }, (_, i) => i + 3).map(value => <button type="button" key={value} aria-pressed={weeks === value} onClick={() => setWeeks(value)}>{value}</button>)}</div>
          {settings && (weeks < 3 || weeks > 12) && <small>{S.common.countWeeks(weeks)}</small>}
        </fieldset>
      </div> : <>
        {rows.length > 1 && <label>{copy.group}<input required maxLength={60} value={groupName} disabled={creating} onChange={e => setGroupName(e.target.value)} style={calendarInputStyle} /></label>}
        <fieldset disabled={creating}><legend>{rows.length > 1 ? copy.list(rows.length) : S.block.cycle}</legend>
          {rows.map((row,i) => <div className="cycle-row" key={i}><small>{i+1}</small>
            <input aria-label={copy.name + ' ' + (i+1)} placeholder={copy.name} maxLength={60} required value={row.name} onChange={e => changeRow(i,{name:e.target.value})} style={calendarInputStyle} />
            <div className="cycle-step"><button type="button" disabled={row.weeks <= 3} onClick={() => changeRow(i,{weeks:row.weeks-1})}>−</button>{S.common.countWeeks(row.weeks)}<button type="button" disabled={row.weeks >= 12} onClick={() => changeRow(i,{weeks:row.weeks+1})}>＋</button></div>
            {rows.length > 1 && <button type="button" aria-label={S.common.delete + ' ' + (i+1)} onClick={() => setRows(rows.filter((_,j) => i !== j))}>×</button>}
          </div>)}
          <button type="button" className="cycle-add" disabled={!onCreateGroup || rows.length >= 6} onClick={() => setRows([...rows,{name:'',weeks:4}])}>{copy.add}{rows.length === 1 && <small>{copy.hint}</small>}</button>
        </fieldset>
      </>}
      <WeekdayPicker days={days} first={first} disabled={creating} onDaysChange={setDays} onFirstChange={chooseFirst} />
      {!settings && <fieldset disabled={creating}><legend>{copy.first}</legend>
        <div className="block-first-days">{latest && <button type="button" aria-pressed={!backwards} onClick={() => setBackwards(false)}>{copy.after(latest.name)}</button>}
          <button type="button" aria-pressed={backwards} onClick={() => setBackwards(latest ? true : !backwards)}>{copy.backwards}</button></div></fieldset>}
      {backwards ? <label>{copy.meet}<input type="date" value={meet} disabled={creating} onChange={e => setManualMeet(e.target.value)} style={calendarInputStyle} /></label> : <label className="block-first-date">{settings && <span style={calendarFieldLabel}>{S.block.firstDate}</span>}
        <input type="date" aria-label={S.block.firstDate} value={startDate} title={calendarLocked ? calendarLockedHint : undefined} disabled={calendarLocked || creating}
          onChange={event => { setStartDate(event.target.value); setError('') }} style={calendarInputStyle} />
      </label>}
      {!backwards && startDate && !calendarLocked && !valid && weekdayIndex(startDate) !== first && <p role="alert">{S.block.invalidDate}</p>}
      {settings ? <><p className="block-schedule-hint">{S.block.dateHint}<br />{S.block.ends(mmdd(planEndISO(startDate, weeks)), weeks, weeks * days.length)}</p>
      <div className="block-pattern-preview">{ordered.map((day, index) => <span key={day}>D{index + 1} {S.common.weekdaysMondayFirst[day]}</span>)}</div>
      </> : <>
        <div className="cycle-preview">{blocks.map((block,i) => <span className={conflicts[i].length ? 'bad' : ''} key={i}><b>{block.name || copy.unnamed}</b> {block.start_date.slice(5)} → {block.end_date.slice(5)}</span>)}{backwards && meet && <strong>{copy.meetBadge} {meet.slice(5)}</strong>}</div>
        {[...new Set(conflicts.flat())].map(message => <p className="cycle-warning" role="alert" key={message}>{message}</p>)}
        <p className="block-schedule-hint">{copy.summary(rows.length,total,total*days.length)}</p>
      </>}
      {error && <div role="alert" style={{ color: 'var(--brand-red)', fontSize: 12 }}>{error}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" disabled={creating} onClick={cancel} style={secondaryButton}>{S.common.cancel}</button>
        <button type="submit" disabled={!valid || creating} style={{ ...primaryButton, opacity: !valid || creating ? 0.55 : 1 }}>{creating ? S.editor.saving : settings ? S.editor.apply : copy.create(rows.length)}</button>
      </div>
    </form>
  </div>
}

export function DeletePlanDialog({ open, name, weeks, trainingDays, deleting, error, onClose, onDelete }: {
  open: boolean
  name: string
  weeks: number
  trainingDays: number
  deleting: boolean
  error: string
  onClose: () => void
  onDelete: () => void
}) {
  if (!open) return null
  return (
    <div onMouseDown={() => { if (!deleting) onClose() }} style={overlay}>
      <div role="dialog" aria-modal="true" aria-labelledby="delete-plan-title" onMouseDown={(event) => event.stopPropagation()} style={{ ...panel, width: 390 }}>
        <div>
          <h3 id="delete-plan-title" style={{ margin: 0, fontSize: 18 }}>{S.workspace.dialogs.deleteDraftTitle}</h3>
          <div style={{ marginTop: 8, color: 'var(--fg-secondary)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            {name} · {S.workspace.dialogs.draftSummary(weeks, trainingDays)}
          </div>
        </div>
        <p style={{ margin: 0, color: 'var(--fg-secondary)', lineHeight: 1.6 }}>
          {S.workspace.dialogs.deleteDraftWarning}
        </p>
        {error && <div role="alert" style={{ color: 'var(--brand-red)', fontSize: 12 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--sp-sm)' }}>
          <button type="button" disabled={deleting} onClick={onClose} style={secondaryButton}>{S.common.cancel}</button>
          <button type="button" disabled={deleting} onClick={onDelete} style={{ ...primaryButton, background: 'var(--bad)', borderColor: 'var(--bad)', color: 'var(--white)', opacity: deleting ? 0.55 : 1 }}>
            {deleting ? S.workspace.dialogs.deleting : S.workspace.dialogs.deletePlan}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CompletePlanDialog({ open, name, weeks, completing, error, onClose, onComplete }: {
  open: boolean
  name: string
  weeks: number
  completing: boolean
  error: string
  onClose: () => void
  onComplete: () => void
}) {
  if (!open) return null
  return (
    <div onMouseDown={() => { if (!completing) onClose() }} style={overlay}>
      <div role="dialog" aria-modal="true" aria-labelledby="complete-plan-title" onMouseDown={(event) => event.stopPropagation()} style={{ ...panel, width: 390 }}>
        <div>
          <h3 id="complete-plan-title" style={{ margin: 0, fontSize: 18 }}>{S.workspace.dialogs.completeTitle}</h3>
          <div style={{ marginTop: 8, color: 'var(--fg-secondary)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            {name} · {S.common.countWeeks(weeks)}
          </div>
        </div>
        <p style={{ margin: 0, color: 'var(--fg-secondary)', lineHeight: 1.6 }}>
          {S.workspace.dialogs.completeWarning}
        </p>
        {error && <div role="alert" style={{ color: 'var(--brand-red)', fontSize: 12 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--sp-sm)' }}>
          <button type="button" disabled={completing} onClick={onClose} style={secondaryButton}>{S.common.cancel}</button>
          <button type="button" disabled={completing} onClick={onComplete} style={{ ...primaryButton, background: 'var(--green)', borderColor: 'var(--green)', color: 'var(--white)', opacity: completing ? 0.55 : 1 }}>
            {completing ? S.workspace.dialogs.processing : S.workspace.dialogs.markCompleted}
          </button>
        </div>
      </div>
    </div>
  )
}

export function BackfillHistoryDialog({ open, name, weeks, busy, error, onClose, onConfirm }: {
  open: boolean
  name: string
  weeks: number
  busy: boolean
  error: string
  onClose: () => void
  onConfirm: () => void
}) {
  if (!open) return null
  return (
    <div onMouseDown={() => { if (!busy) onClose() }} style={overlay}>
      <div role="dialog" aria-modal="true" aria-labelledby="backfill-history-title" onMouseDown={(event) => event.stopPropagation()} style={{ ...panel, width: 400 }}>
        <div>
          <h3 id="backfill-history-title" style={{ margin: 0, fontSize: 18 }}>{S.workspace.dialogs.backfillTitle}</h3>
          <div style={{ marginTop: 8, color: 'var(--fg-secondary)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            {name} · {S.common.countWeeks(weeks)}
          </div>
        </div>
        <p style={{ margin: 0, color: 'var(--fg-secondary)', lineHeight: 1.6 }}>
          {S.workspace.dialogs.backfillWarning}
        </p>
        {error && <div role="alert" style={{ color: 'var(--brand-red)', fontSize: 12 }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--sp-sm)' }}>
          <button type="button" disabled={busy} onClick={onClose} style={secondaryButton}>{S.common.cancel}</button>
          <button type="button" disabled={busy} onClick={onConfirm} style={{ ...primaryButton, opacity: busy ? 0.55 : 1 }}>
            {busy ? S.workspace.dialogs.backfilling : S.workspace.dialogs.backfill}
          </button>
        </div>
      </div>
    </div>
  )
}
