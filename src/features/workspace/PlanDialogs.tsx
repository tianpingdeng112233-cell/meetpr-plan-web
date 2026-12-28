import { prepareBlocks, TemplateReadError, UnfinishedBlocks, type TemplateBlocks } from './createTemplateBlocks'
import { usePlanCreation, type PlanObservation } from '../plan-editor/planObservation'
import type { GroupBlock } from '../../api/plans'
import { BlockTemplatePicker, BlockThumbnail, useBlockTemplates } from './BlockTemplatePicker'
import type { PlanTemplateSummary, PlanResponse } from '../../api/types'
import { afterPlan, overlapWeeks, scheduleBlocks, type BlockRow } from './blockDates'
import { ApiException } from '../../api/client'
import { useVip } from '../vip/context'
import { planOverlapMessage } from '../plan-editor/planOverlap'
import { WeekdayPicker } from '../plan-editor/import/WeekdayPicker'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { calendarFieldLabel, calendarInputStyle, mmdd, nearestWeekdayISO, planEndISO, weekdayIndex } from '../plan-editor/components/PlanCalendarControls'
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

export function NewPlanDialog({ creation, plans = [], competitionDate, onCreateTemplates, onCreateGroup, open, studentName, onClose, onCreate, settings, initialStartDate, traineeId, calendarLocked = false, calendarLockedHint, weeksLocked = false }: {
  open: boolean
  studentName: string
  onClose: () => void
  onCreate: (name: string, weeks: number, startDate: string, anchorWeekday: number, weekdays: number[]) => Promise<void>
  plans?: PlanResponse[]
  competitionDate?: string | null
  creation?: React.MutableRefObject<PlanObservation>
  onCreateTemplates?: (job: TemplateBlocks) => Promise<void>
  onCreateGroup?: (name: string, blocks: GroupBlock[], weekdays: number[]) => Promise<void>
  traineeId?: string
  initialStartDate?: string
  settings?: BlockPlanSettings
  calendarLockedHint?: string
  calendarLocked?: boolean
  weeksLocked?: boolean
}) {
  const { enforced } = useVip()
  const active = usePlanCreation(open && !settings ? traineeId : undefined, 'blank', creation)
  const cancel = () => { if (!settings) active.current?.close(true); onClose() }
  const copy = S.workspace.blocks
  const published = plans.filter(plan => plan.status === 'published')
  const latest = published.reduce<PlanResponse | undefined>((last, plan) => !last || plan.end_date > last.end_date ? plan : last, undefined)
  const templates = useBlockTemplates(open && !settings)
  const [target, setTarget] = useState(0)
  const [rows, setRows] = useState<(BlockRow & { template?: PlanTemplateSummary })[]>([])
  const [groupName, setGroupName] = useState('')
  const [backwards, setBackwards] = useState(false)
  const [manualMeet, setManualMeet] = useState<string | undefined>()
  const meet = manualMeet ?? competitionDate ?? ''
  const changeRow = (i: number, patch: Partial<typeof rows[number]>) => setRows(prev => prev.map((r,j) => i === j ? { ...r, ...patch } : r))
  const [name, setName] = useState(S.workspace.dialogs.newPlan)
  const [weeks, setWeeks] = useState(4)
  const [days, setDays] = useState<number[]>([0, 2, 4, 5])
  const [first, setFirst] = useState(0)
  const [manualStart, setManualStart] = useState(false)
  const [startDate, setStartDate] = useState(defaultFirstDate(0))
  const [retry, setRetry] = useState<TemplateBlocks>()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const reloadBlockedRef = useRef(false)
  reloadBlockedRef.current = open || creating
  useEffect(() => registerReloadBlocker(() => reloadBlockedRef.current), [])
  useEffect(() => {
    if (!open) return
    setName(settings?.name ?? copy.initial)
    setRetry(undefined)
    setManualStart(false)
    setTarget(0)
    setRows([{ name: copy.initial, weeks: 4 }]); setGroupName(''); setBackwards(false); setManualMeet(undefined)
    setWeeks(settings?.weeks ?? 4)
    const firstDay = initialStartDate ? weekdayIndex(initialStartDate) : 0
    setDays(settings?.weekdays ?? [0, 2, 4, 5].map(day => (day + firstDay) % 7))
    setFirst(settings?.weekdays[0] ?? firstDay)
    setStartDate(settings?.startDate ?? initialStartDate ?? (latest ? afterPlan(latest.end_date, 0) : defaultFirstDate(0)))
    setCreating(false); setError('')
  }, [open])
  if (!open) return null
  const locked = creating || !!retry
  const ordered = orderedWeekdays(days, first)
  const total = rows.reduce((sum,row) => sum + row.weeks, 0)
  const usingTemplates = rows.some(row => row.template)
  const blank = !!settings || rows.some(row => !row.template)
  const schedule = rows.map(row => {
    const pattern = row.template?.training_days
    const training = pattern && Array.from({length:row.weeks}, (_,w) => pattern[Math.min(w,pattern.length-1)])
    const weekdays = training ? [0,1,2,3,4,5,6].filter(d => training.some(week => week?.[d])) : ordered
    const sessions = training ? training.reduce((n,week) => n + week.filter(Boolean).length,0) : row.weeks * days.length
    return { ...row, weekdays, sessions, first: weekdays[0] ?? 0 }
  })
  const origin = rows[0]?.template && !initialStartDate && !manualStart
    ? latest ? afterPlan(latest.end_date,schedule[0].first) : defaultFirstDate(schedule[0].first)
    : startDate
  const blocks = scheduleBlocks(backwards ? meet : origin, usingTemplates || backwards ? schedule : rows, backwards)
  const start = blocks[0]?.start_date ?? ''
  const sessions = schedule.reduce((sum,row) => sum + row.sessions,0)
  const conflicts = blocks.map((block,i) => published.flatMap(plan => {
    // Backend 102 reserves the gap too. Attribute it to the following block.
    const weeks = overlapWeeks(block, plan, blocks[i-1])
    return weeks ? [copy.clash(plan.name, weeks)] : []
  }))
  const valid = !settings ? !!blocks.length && (!blank || days.length > 0) && (usingTemplates || backwards || weekdayIndex(startDate) === first)
    && rows.every(row => row.name.trim()) && (rows.length === 1 || (!!groupName.trim() && !!onCreateGroup)) && conflicts.every(list => !list.length)
    : name.trim().length > 0 && days.length > 0 && !!startDate
    && (calendarLocked || weekdayIndex(startDate) === first || (settings?.startDate === startDate && settings.weekdays[0] === first))
  const title = settings ? S.block.settings : copy.title
  const removingTemplate = (index: number) => {
    if (rows[index].template && !rows.some((row,i) => i !== index && row.template) && startDate) {
      setStartDate(nearestWeekdayISO(first,startDate))
    }
  }
  const chooseFirst = (value: number) => {
    setFirst(value)
    if (calendarLocked || rows[0]?.template) return
    setManualStart(false)
    setStartDate(!settings && latest ? afterPlan(latest.end_date, value) : defaultFirstDate(value))
  }
  return <div onMouseDown={() => { if (!creating) cancel() }} style={overlay}>
    <form role="dialog" aria-modal="true" aria-label={title} className={templates.length ? 'block-plan-dialog has-templates' : 'block-plan-dialog'} onMouseDown={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key === 'Escape' && !creating) cancel() }}
      onSubmit={event => {
        event.preventDefault()
        if ((!valid && !retry) || creating) return
        setCreating(true); setError('')
        const submitTemplates = async () => {
          const job = retry ?? await prepareBlocks(groupName.trim(),blocks,schedule)
          try { await onCreateTemplates!(job) }
          catch (error) {
            if (!job.drafts) throw error
            setRetry(job)
            setError(error instanceof UnfinishedBlocks ? copy.unfinished(error.message) : S.workspace.plan.openPlanFailed)
          }
        }
        const request = settings ? onCreate(name.trim(), weeks, startDate, weekdayIndex(startDate) + 1, ordered)
          : usingTemplates ? submitTemplates()
          : rows.length === 1 ? onCreate(blocks[0].name, total, start, first + 1, ordered)
          : onCreateGroup!(groupName.trim(), blocks, ordered)
        void request.catch((reason: unknown) => {
          if (enforced && reason instanceof ApiException && reason.code === 'ENTITLEMENT_REQUIRED') return
          if (reason instanceof TemplateReadError) return setError(copy.readFailed)
          setError(planOverlapMessage(reason) ?? (reason instanceof Error && reason.message === 'PATTERN_CONFLICT' ? S.block.patternConflict : reason instanceof Error && reason.message === 'PATTERN_STORAGE_FAILED' ? S.block.patternFailed : settings ? S.block.settingsFailed : S.workspace.dialogs.createFailed))
        }).finally(() => setCreating(false))
      }} style={{ ...panel, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto', width: settings ? 540 : templates.length ? 640 : 620, borderRadius: 14 }}>
      <h3 style={{ margin: 0, fontSize: 20 }}>{title}</h3>
      <div style={{ color: 'var(--fg-tertiary)', fontSize: 12 }}>{S.workspace.dialogs.studentPrefix}{studentName}</div>
      {settings ? <div className="block-plan-name-weeks" style={{ display: 'grid', gridTemplateColumns: '1fr' }}>
        <label><span style={calendarFieldLabel}>{S.workspace.dialogs.planName}</span>
          <input autoFocus value={name} disabled={!!settings || creating} onChange={event => setName(event.target.value)} style={calendarInputStyle} /></label>
        <fieldset disabled={creating || weeksLocked}><legend>{S.block.weeks}</legend>
          <div className="block-week-options">{Array.from({ length: 10 }, (_, i) => i + 3).map(value => <button type="button" key={value} aria-pressed={weeks === value} onClick={() => setWeeks(value)}>{value}</button>)}</div>
          {settings && (weeks < 3 || weeks > 12) && <small>{S.common.countWeeks(weeks)}</small>}
        </fieldset>
      </div> : <>
        {!!templates.length && <BlockTemplatePicker items={templates} selected={rows[target]?.template?.id}
          number={rows.length > 1 ? target+1 : undefined} disabled={locked} choose={template => {
            const row = rows[target]
            const auto = !row.name.trim() || row.name === copy.initial || row.name === row.template?.name
            if (!template) removingTemplate(target)
            changeRow(target,{ template, weeks:template?.weeks_count ?? 4,
              name:auto ? template?.name ?? (target ? '' : copy.initial) : row.name })
          }} />}
        {rows.length > 1 && <label>{copy.group}<input required maxLength={60} value={groupName} disabled={locked} onChange={e => setGroupName(e.target.value)} style={calendarInputStyle} /></label>}
        <fieldset disabled={locked}><legend>{rows.length > 1 ? copy.list(rows.length) : S.block.cycle}</legend>
          {rows.map((row,i) => <div className="cycle-row" key={i}><small aria-current={!!templates.length && rows.length>1 && target===i}>{i+1}</small>
            <input aria-label={copy.name + ' ' + (i+1)} placeholder={copy.name} maxLength={60} required value={row.name} onChange={e => changeRow(i,{name:e.target.value})} style={calendarInputStyle} />
            {!!templates.length && (rows.length > 1 || row.template ? <button type="button"
              className={row.template ? 'block-use selected' : 'block-use'} onClick={() => setTarget(i)}>
              {row.template && <BlockThumbnail item={row.template} compact />}
              <span>{row.template?.name ?? '▦ ' + copy.use}</span></button> : <span />)}
            <div className="cycle-step"><button type="button" disabled={row.weeks <= (row.template ? 1 : 3)} onClick={() => changeRow(i,{weeks:row.weeks-1})}>−</button>
              <span>{S.common.countWeeks(row.weeks)}{row.template && row.weeks !== row.template.weeks_count && <small>{copy.original(row.template.weeks_count)}</small>}</span>
              <button type="button" disabled={row.weeks >= Math.max(12,row.template?.weeks_count ?? 0)} onClick={() => changeRow(i,{weeks:row.weeks+1})}>＋</button></div>
            {rows.length > 1 && <button type="button" aria-label={S.common.delete + ' ' + (i+1)} onClick={() => {
              removingTemplate(i)
              setRows(rows.filter((_,j) => i !== j))
              setTarget(Math.min(target > i ? target-1 : target,rows.length-2))
            }}>×</button>}
          </div>)}
          <button type="button" className="cycle-add" disabled={!onCreateGroup || rows.length >= 6} onClick={() => { setTarget(rows.length); setRows([...rows,{name:'',weeks:4}]) }}>{copy.add}{rows.length === 1 && <small>{copy.hint}</small>}</button>
        </fieldset>
      </>}
      {blank && usingTemplates && <div className="blank-days-label">{copy.blankDays}</div>}
      {blank && <WeekdayPicker days={days} first={first} disabled={locked} onDaysChange={setDays} onFirstChange={chooseFirst} />}
      {!settings && <fieldset disabled={locked}><legend>{blank ? copy.first : copy.first.replace(/^③ /,'')}</legend>
        <div className="block-first-days">{latest && <button type="button" aria-pressed={!backwards} onClick={() => setBackwards(false)}>{copy.after(latest.name)}</button>}
          <button type="button" aria-pressed={backwards} onClick={() => setBackwards(latest ? true : !backwards)}>{copy.backwards}</button></div></fieldset>}
      {backwards ? <label>{copy.meet}<input type="date" value={meet} disabled={locked} onChange={e => setManualMeet(e.target.value)} style={calendarInputStyle} /></label> : <label className="block-first-date">{settings && <span style={calendarFieldLabel}>{S.block.firstDate}</span>}
        <input type="date" aria-label={S.block.firstDate} value={usingTemplates ? start : startDate} title={calendarLocked ? calendarLockedHint : undefined} disabled={calendarLocked || locked}
          onChange={event => { setManualStart(true); setStartDate(event.target.value); setError('') }} style={calendarInputStyle} />
      </label>}
      {!usingTemplates && !backwards && startDate && !calendarLocked && !valid && weekdayIndex(startDate) !== first && <p role="alert">{S.block.invalidDate}</p>}
      {settings ? <><p className="block-schedule-hint">{S.block.dateHint}<br />{S.block.ends(mmdd(planEndISO(startDate, weeks)), weeks, weeks * days.length)}</p>
      <div className="block-pattern-preview">{ordered.map((day, index) => <span key={day}>D{index + 1} {S.common.weekdaysMondayFirst[day]}</span>)}</div>
      </> : <>
        <div className="cycle-preview">{blocks.map((block,i) => <span className={conflicts[i].length ? 'bad' : ''} key={i}><b>{block.name || copy.unnamed}</b> {block.start_date.slice(5)} → {block.end_date.slice(5)}</span>)}{backwards && meet && <strong>{copy.meetBadge} {meet.slice(5)}</strong>}</div>
        {[...new Set(conflicts.flat())].map(message => <p className="cycle-warning" role="alert" key={message}>{message}</p>)}
        <p className="block-schedule-hint">{copy.summary(rows.length,total,sessions)}</p>
      </>}
      {error && <div role="alert" style={{ color: 'var(--brand-red)', fontSize: 12 }}>{error}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button type="button" disabled={creating} onClick={cancel} style={secondaryButton}>{S.common.cancel}</button>
        <button type="submit" disabled={(!valid && !retry) || creating} style={{ ...primaryButton, opacity: !valid || creating ? 0.55 : 1 }}>{creating ? S.editor.saving : retry ? S.common.retry : settings ? S.editor.apply : copy.create(rows.length)}</button>
      </div>
    </form>
  </div>
}

export function DeletePlanDialog({ open, history, name, weeks, trainingDays, deleting, error, onClose, onDelete }: {
  open: boolean
  name: string
  weeks: number
  history?: boolean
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
          <h3 id="delete-plan-title" style={{ margin: 0, fontSize: 18 }}>{history ? S.batch.deleteTitle : S.workspace.dialogs.deleteDraftTitle}</h3>
          <div style={{ marginTop: 8, color: 'var(--fg-secondary)', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            {name} · {history ? S.batch.weeks(weeks) : S.workspace.dialogs.draftSummary(weeks, trainingDays)}
          </div>
        </div>
        <p style={{ margin: 0, color: 'var(--fg-secondary)', lineHeight: 1.6 }}>
          {history ? S.batch.warning : S.workspace.dialogs.deleteDraftWarning}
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
