import { usePlanCreation, type PlanObservation } from '../planObservation'
import { registerReloadBlocker } from '../../../reloadSafety'
import { useVip } from '../../vip/context'
import { useEffect, useRef, useState } from 'react'
import { outlineImport, recognizeImportWeeks, type AIWeekResult, type WeekRequest, type ImportOutline, type ImportBlock, type ImportStatus } from '../../../api/planImports'
import type { PlanWithChildren, PlanResponse, ExerciseResponse } from '../../../api/types'
import type { ExerciseIndex } from '../exerciseIndex'
import type { Week } from '../types'
import { S } from '../../../i18n/strings'
import { pastedToSheets, readWorkbook, regionCells, type SheetRegion, type ImportSheet } from './sheets'
import { createPlan, getPlan } from '../../../api/plans'
import { createCustomExercise } from '../../../api/exercises'
import { createDraftMirror, saveDraftMirror } from '../draftMirror'
import { putPendingRevision } from '../../../api/pendingRevision'
import { reconcileImportedPlan } from '../reconcile'
import { aiWeeksToParsed, defaultImportWeekdays, placeAIWeekdays } from './aiWeeks'
import { getTempoPhases } from '../../../api/tempo'
import { tempoKind } from '../tempo'
import { resolveImportName, buildWeeks, importStartDate } from './index'
import { mmdd, planEndISO, weekdayIndex } from '../components/PlanCalendarControls'
import { shiftISODate } from '../mapping'
import { ApiException } from '../../../api/client'
import { mergeDays, recoverWeeks, sourceBounds, type Recovery, type RecoveryAction, type Decision, type Retry } from './weekRecovery'
import { defaultFirstDate, orderedWeekdays } from '../../workspace/blockPlanSettings'
import { useWeekdayQuestions } from './WeekdayQuestions.tsx'
import { WeekdayPicker } from './WeekdayPicker'
import { ImportQuestions } from './ImportQuestions.tsx'
import { answerQuestion, clearAnswers, importQuestions, type Answer } from './importQuestions'
import './import.css'

function defaultWeekSelection(weeks: ImportOutline['weeks']): number[] {
  let end = weeks.length
  while (end > 0 && !(weeks[end - 1].training_days > 0)) end--
  let start = end
  while (start > 0 && end - start < 12 && weeks[start - 1].training_days > 0) start--
  return weeks.slice(start, end).map(w => w.index)
}

function outlineBlocks(outline: ImportOutline, isFile: boolean): ImportBlock[] {
  if (outline.blocks?.length && (isFile || outline.blocks.length === 1)) return outline.blocks
  return [{ id: 'default', label: outline.sheet, sheets: [outline.sheet], weeks: outline.weeks,
    header_region_by_sheet: { [outline.sheet]: outline.header_region } }]
}
function blockDates(block: ImportBlock): string[] {
  return block.weeks.flatMap(w => w.start_date ? [w.start_date] : []).sort()
}
function latestBlock(blocks: ImportBlock[]): ImportBlock {
  return blocks.reduce((latest, block) => (blockDates(block).at(-1) ?? '') > (blockDates(latest).at(-1) ?? '') ? block : latest)
}
function blockDateRange(block: ImportBlock): string {
  const dates = blockDates(block)
  return dates.length ? `${mmdd(dates[0]).replace('-', '/')} – ${mmdd(shiftISODate(dates.at(-1)!, 6)).replace('-', '/')}` : S.sheetImport.noDate
}
function blockTrainingDays(block: ImportBlock): string {
  const days = block.weeks.map(w => w.training_days)
  const min = Math.min(...days), max = Math.max(...days)
  return days.length ? min === max ? String(min) : `${min}–${max}` : '0'
}

function importError(error: unknown): string {
  const code = error instanceof Error ? error.message : ''
  if (code in S.sheetImport.errors) return S.sheetImport.errors[code as keyof typeof S.sheetImport.errors]
  if (error instanceof ApiException && error.code === 'PARSE_FAILED') return S.sheetImport.reasons[error.details.reason as keyof typeof S.sheetImport.reasons] ?? S.sheetImport.failedRetry
  return S.sheetImport.failedRetry
}
export interface ImportedPlan { plan: PlanWithChildren; weeks: Week[]; exercises: ExerciseResponse[]; weekdays: number[] }
export interface ImportPlanDialogProps {
  creation?: React.MutableRefObject<PlanObservation>
  traineeId: string; studentName: string; status: ImportStatus; exerciseIndex: ExerciseIndex
  onCreated: (result: ImportedPlan) => void | Promise<void>; onClose: () => void; onRemainingChange?: (remaining: number) => void
}
export function ImportPlanDialog(p: ImportPlanDialogProps) {
  const creation = usePlanCreation(p.traineeId, 'excel', p.creation)
  useEffect(() => registerReloadBlocker(() => true), [])
  const [sheets, setSheets] = useState<ImportSheet[]>([])
  const [filename, setFilename] = useState('')
  const [paste, setPaste] = useState('')
  const [error, setError] = useState('')
  const [stage, setStage] = useState<'source' | 'blocks' | 'weeks' | 'summary'>('source')
  const [busy, setBusy] = useState('')
  const { enforced } = useVip()
  const [remaining, setRemaining] = useState(p.status.remaining_today)
  useEffect(() => setRemaining(p.status.remaining_today), [p.status.remaining_today, p.status.rule])
  const [outline, setOutline] = useState<ImportOutline | null>(null)
  const [blockId, setBlockId] = useState('')
  const blocks = outline ? outlineBlocks(outline, !!filename) : []
  const block = blocks.find(b => b.id === blockId)
  const multiBlock = blocks.length > 1
  const [selected, setSelected] = useState<number[]>([])
  const [name, setName] = useState(S.sheetImport.defaultName)
  const resetRecognition = () => {
    weekday.reset()
    setDayStarts({})
    setResults([]); setAnswers(new Map()); setRegions({}); setDecisions(new Map()); createdRef.current = null; addedRef.current = []
    setFirstDate(defaultFirstDate(0)); setInferredConfirmed(false); setChosenDays(null); setFirst(0)
  }
  const selectBlock = (next: ImportBlock, multiple: boolean) => {
    resetRecognition(); setError(''); setBlockId(next.id); setSelected(defaultWeekSelection(next.weeks))
    const baseName = filename.replace(/\.[^.]+$/, '').trim() || S.sheetImport.defaultName
    setName(multiple ? `${baseName} · ${next.label}` : baseName)
  }
  const start = async () => {
    if (busy) return
    const operation = creation.current
    operation?.import('click')
    if (!remaining) return
    setBusy(S.sheetImport.reading); setError('')
    try {
      const result = await outlineImport({ trainee_id: p.traineeId, source: filename ? 'file' : 'paste', sheets })
      const nextBlocks = outlineBlocks(result, !!filename)
      setLimit(false); setOutline(result); selectBlock(latestBlock(nextBlocks), nextBlocks.length > 1)
      setRemaining(Math.max(0, remaining - 1)); p.onRemainingChange?.(Math.max(0, remaining - 1))
      setStage(nextBlocks.length > 1 ? 'blocks' : 'weeks')
    } catch (e) {
      operation?.import(e instanceof ApiException && e.code === 'ENTITLEMENT_REQUIRED' ? 'blocked' : 'failed')
      if (enforced && e instanceof ApiException && e.code === 'ENTITLEMENT_REQUIRED') return
      setError(e instanceof ApiException && e.status === 400 && e.code === 'VALIDATION_ERROR' ? S.sheetImport.invalidFormat : importError(e))
      if (e instanceof ApiException && e.code === 'IMPORT_DAILY_LIMIT') { setRemaining(0); p.onRemainingChange?.(0) }
    }
    finally { setBusy('') }
  }
  const toggleWeek = (index: number) => {
    const next = selected.includes(index) ? selected.filter(i => i !== index) : [...selected, index]
    const positions = block!.weeks.flatMap((w, i) => next.includes(w.index) ? [i] : [])
    if (next.length > 12 || (positions.length && positions.at(-1)! - positions[0] + 1 !== positions.length)) { setError(S.sheetImport.selectionError); return }
    setSelected(block!.weeks.filter(w => next.includes(w.index)).map(w => w.index)); setError('')
  }
  const [answers, setAnswers] = useState(new Map<string, Answer>())
  const [results, setResults] = useState<AIWeekResult[]>([])
  const [decisions, setDecisions] = useState(new Map<number, Decision>())
  const [regions, setRegions] = useState<Record<number, SheetRegion>>({})
  const [dayStarts, setDayStarts] = useState<Record<number, WeekRequest['day_starts']>>({})
  const [reading, setReading] = useState(new Set<number>())
  const [limit, setLimit] = useState(false)
  const [inferredConfirmed, setInferredConfirmed] = useState(false)
  const [firstDate, setFirstDate] = useState(defaultFirstDate(0))
  const [chosenDays, setChosenDays] = useState<number[] | null>(null)
  const [first, setFirst] = useState(0)
  const cells = sheets.find(sheet => sheet.name === block?.sheets[0])?.cells ?? []
  const cellsFor = (index: number, range?: SheetRegion) => {
    const { sheet, current } = sourceBounds(block!, index)
    return regionCells(sheets.find(s => s.name === sheet)?.cells ?? [], range ?? regions[index] ?? current)
  }
  const recognize = async (indexes: number[], retry?: Retry) => {
    if (!outline || !block || busy || indexes.some(i => reading.has(i))) return
    setError('')
    if (retry) setReading(prev => new Set([...prev, ...indexes]))
    else if (indexes.length) setInferredConfirmed(false)
    const operation = creation.current
    try {
      // Retain completed batches. Only the unresolved weeks need another request.
      for (let offset = 0; offset < indexes.length; offset += 4) {
        if (!retry) setBusy(S.sheetImport.progress(offset + 1, indexes.length))
        const batch = indexes.slice(offset, offset + 4)
        const weeks: WeekRequest[] = batch.map(index => {
          const start_date = block.weeks.find(w => w.index === index)?.start_date
          return {
            index, cells: cellsFor(index, retry?.region),
            ...(start_date && { start_date }),
            day_starts: retry?.region ? undefined : retry?.day_starts ?? dayStarts[index],
            ...(retry?.only_days && { only_days: retry.only_days }),
          }
        })
        const response = await recognizeImportWeeks(outline.import_id, {
          weeks,
          header_cells: regionCells(cells, block.header_region_by_sheet[block.sheets[0]] ?? null),
          ...(outline.blocks?.length ? { header_cells_by_sheet: Object.fromEntries(block.sheets.map(sheet => [sheet,
            regionCells(sheets.find(s => s.name === sheet)?.cells ?? [], block.header_region_by_sheet[sheet] ?? null),
          ])) } : {}),
        })
        setResults(prev => {
          const received = batch.map(index => {
            const current = prev.find(w => w.index === index)
            const incoming = response.weeks.find(w => w.index === index)
              ?? { index, error: 'PARSE_FAILED' as const, reason: 'SERVICE_UNAVAILABLE' as const }
            return retry?.only_days && current && !('error' in current) ? mergeDays(current, incoming, retry.only_days) : incoming
          })
          return [...prev.filter(w => !batch.includes(w.index)), ...received]
        })
        if (retry?.region) setRegions(prev => ({ ...prev, [batch[0]]: retry.region! }))
        if (retry?.day_starts || retry?.region) setDayStarts(prev => ({ ...prev, [batch[0]]: retry.day_starts }))
        if (retry) {
          setAnswers(prev => clearAnswers(prev, batch, retry.only_days))
          setInferredConfirmed(false)
        }
      }
      setStage('summary')
    } catch (e) {
      operation?.import('failed')
      if (e instanceof ApiException && e.status === 409 && e.code === 'IMPORT_WEEK_CALL_LIMIT') {
        setLimit(true)
        if (!retry) {
          setResults(prev => [...prev, ...indexes.filter(i => !prev.some(w => w.index === i))
            .map(index => ({ index, error: 'PARSE_FAILED' as const, reason: 'SERVICE_UNAVAILABLE' as const }))])
          setStage('summary')
        }
      } else setError(importError(e))
    } finally {
      if (retry) setReading(prev => new Set([...prev].filter(i => !indexes.includes(i))))
      else setBusy('')
    }
  }
  function recover(q: Recovery, action: RecoveryAction) {
    if (typeof action === 'object') return void recognize(q.indexes, action)
    setDecisions(prev => {
      const next = new Map(prev)
      for (const index of q.indexes) {
        if (action) next.set(index, action)
        else next.delete(index)
      }
      return next
    })
  }
  const active = selected.map(index => results.find(w => w.index === index)).filter((w): w is AIWeekResult => !!w)
  const recovered = recoverWeeks(active, block, decisions)
  const { emptyWeeks, omitted } = recovered
  const included = selected.filter(i => !omitted.has(i))
  const weekday = useWeekdayQuestions(recovered.weeks)
  const recovery = recovered.questions.filter(q => q.decision || !weekday.questions.some(w => w.answer === undefined &&
    w.members.some(m => m.week.index === q.indexes[0] && q.days.includes(m.day))))
  const { weeks: goodWeeks, questions } = importQuestions(weekday.weeks, answers, cellsFor)
  const pending = weekday.pending + questions.filter(q => !q.members[0].answer).length + recovery.filter(q => !q.decision).length
  const hasQuestions = weekday.questions.length + questions.length + recovery.length > 0
  const ordinalWeeks = goodWeeks.filter(w => w.days.length && w.days.every(d => d.weekday === null))
  const trainingDayCount = ordinalWeeks[0]?.days.filter(d => !d.rest).length ?? 0
  const days = chosenDays ?? defaultImportWeekdays(trainingDayCount)
  useEffect(() => {
    setChosenDays(null); setFirst(0)
    if (trainingDayCount) setFirstDate(defaultFirstDate(0))
  }, [trainingDayCount])
  const weekdayCountValid = ordinalWeeks.every(w => w.days.filter(d => !d.rest).length === days.length)
  const exercises = goodWeeks.flatMap(w => w.days.flatMap(d => d.exercises))
  const newNames = [...new Set(exercises.filter(e => !e.unbound && !resolveImportName(e.name,p.exerciseIndex).exercise).map(e => e.name.trim()))]
  // One snapshot per recognition result. Resolving the same expression in
  // six exercises affects six prescriptions but must never reveal the text.
  useEffect(() => {
    if (stage !== 'summary') return
    const operation = creation.current
    if (!operation) return
    const incomplete = exercises.filter(e => e.unparsed?.some(item => item.field === 'reps') || !e.sets || !e.reps).length
    operation.import('shown', { unmatched: newNames.length, incomplete })
  }, [stage, results])
  const counts = {
    new_exercise: newNames.length,
    note_fallback: exercises.filter(e => e.flags.includes('note_fallback')).length,
    inferred: exercises.filter(e => e.flags.includes('inferred')).length,
    no_date: goodWeeks.filter(w => !w.start_date).length,
    left_blank: exercises.filter(e => e.leftBlank).length,
    empty_week: selected.filter(index => emptyWeeks.has(index)).length,
  }
  const needsFirstDate = counts.no_date > 0 || ordinalWeeks.length > 0
  const summaryStartDate = needsFirstDate || weekday.pending ? goodWeeks[0]?.start_date ?? firstDate
    : importStartDate(aiWeeksToParsed(goodWeeks)) ?? firstDate
  const dateMatchesFirst = !ordinalWeeks.length || (!!firstDate && days.includes(first) && weekdayIndex(firstDate) === first)
  const createdRef = useRef<PlanResponse | null>(null)
  const addedRef = useRef<ExerciseResponse[]>([])
  const creatingRef = useRef(false)
  const canCreate = !pending && !reading.size && !!exercises.length && goodWeeks.length === included.length
    && weekdayCountValid && dateMatchesFirst && !!firstDate
  const create = async () => {
    if (busy || creatingRef.current || !canCreate) return
    const operation = creation.current
    creatingRef.current = true; setBusy(S.editor.saving); setError('')
    try {
      const placed = placeAIWeekdays(goodWeeks, days, first).map(w => decisions.get(w.index) === 'skip'
        ? { ...w, days: w.days.filter(d => !d.failed) } : w)
      // Undated/ordinal weeks keep the coach's anchor and selected week slots.
      // Dated weeks retain the source calendar for buildWeeks to regroup.
      const scheduled = needsFirstDate ? placed.map(w => ({ ...w, start_date: null,
        days: w.days.map(d => ({ ...d, weekday: (d.weekday! - weekdayIndex(firstDate) + 7) % 7 })),
      })) : placed
      const parsed = aiWeeksToParsed(scheduled, emptyWeeks, inferredConfirmed)
      let index = addedRef.current.reduce((idx, exercise) => idx.withAdded(exercise), p.exerciseIndex)
      let built = buildWeeks(parsed, index, firstDate)
      const startDate = built.startDate
      const anchor = weekdayIndex(startDate)
      if (!createdRef.current) createdRef.current = await createPlan({
        trainee_id: p.traineeId, name: name.trim(), plan_weeks: built.weeks.length, start_date: startDate,
        end_date: planEndISO(startDate, built.weeks.length), anchor_weekday: anchor + 1, source: 'coach', kind: 'regular',
      })
      for (const exercise of exercises) {
        if (exercise.unbound || resolveImportName(exercise.name,index).exercise) continue
        const created = await createCustomExercise({ name: exercise.name.trim(), ...(exercise.family_guess ? { exerciseType: 'main_lift_variation' as const, mainLiftFamily: exercise.family_guess } : {}) })
        addedRef.current.push(created); index = index.withAdded(created)
      }
      // Rebind after custom exercises are created, including those retained by a retry.
      const history = exercises.some(e => tempoKind(resolveImportName(e.name,index).exercise ?? e))
        ? await getTempoPhases() : []
      built = buildWeeks(parsed, index, startDate, history)
      const planId = createdRef.current.id
      const content = { weeks: built.weeks, planStartDate: startDate, weeksCount: built.weeks.length }
      // Persist the review metadata independently from the plan tree, including recovery after a partial save.
      saveDraftMirror(planId, content)
      await putPendingRevision(planId, createDraftMirror(planId, content))
      const result = await reconcileImportedPlan(planId, built.weeks, startDate)
      const saved = { ...content, weeks: result.weeks }
      saveDraftMirror(planId, saved)
      await putPendingRevision(planId, createDraftMirror(planId, saved))
      const plan = await getPlan(planId)
      const weekdays = ordinalWeeks.length ? orderedWeekdays(days, first) : orderedWeekdays(placed.flatMap(w => w.days.filter(d => !d.rest).map(d => d.weekday!)), anchor)
      operation?.created(planId)
      operation?.import('success', { unmatched: newNames.length, incomplete: pending })
      await p.onCreated({ plan, weeks: result.weeks, weekdays, exercises: addedRef.current })
    } catch (e) { operation?.import('failed'); setError(`${importError(e)}${createdRef.current ? ` · ${S.sheetImport.createdRetry}` : ''}`) }
    finally { creatingRef.current = false; setBusy('') }
  }
  const fileRef = useRef<HTMLInputElement>(null)
  const chooseFile = async (file: File) => {
    if (busy) return
    setBusy(S.sheetImport.readingFile); setFilename(''); setSheets([]); setError('')
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('WORKBOOK_TOO_LARGE')
      const contentSheets = readWorkbook(await file.arrayBuffer())
      setSheets(contentSheets); setFilename(file.name); setPaste('')
      if (!contentSheets.length) setError(S.sheetImport.noContent)
    } catch (e) {
      setError(e instanceof Error && e.message in S.sheetImport.errors ? importError(e) : file.name.toLowerCase().endsWith('.et') ? S.sheetImport.etHint : S.sheetImport.invalidFile)
    } finally { setBusy('') }
  }
  const acceptPaste = (text: string, html = '') => {
    if (busy) return
    setPaste(text); setFilename(''); setError('')
    try { setSheets(pastedToSheets(text, html)) }
    catch (e) { setSheets([]); setError(importError(e)) }
  }
  const cancel = () => {
    if (busy) return
    creation.current?.close(true)
    p.onClose()
  }
  const title = stage === 'blocks' ? S.sheetImport.selectBlock(blocks.length)
    : stage === 'weeks' ? S.sheetImport.selectWeeks
    : stage === 'summary' ? S.sheetImport.done : S.sheetImport.title
  return <div className="import-overlay" onMouseDown={cancel}><section role="dialog" aria-modal="true" aria-label={title} className="import-dialog" onKeyDown={e => { if (e.key === 'Escape') cancel() }} onMouseDown={e => e.stopPropagation()}>
    <h3 className="import-title">{title}</h3>
    {busy && <p role="status">{busy}</p>}
    <fieldset disabled={!!busy} className="import-fields">
    {stage === 'source' && <>
    <div className="import-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) void chooseFile(file) }}>
      <span aria-hidden="true">↑</span><div>{S.sheetImport.drop}<button onClick={() => fileRef.current?.click()}>{S.sheetImport.chooseFile}</button></div>
      <small>{filename || S.sheetImport.formats}</small><input type="file" ref={fileRef} hidden accept=".xlsx,.xls,.csv,.et" onChange={e => { const file = e.target.files?.[0]; if (file) void chooseFile(file); e.target.value = '' }} />
    </div>
    <div className="import-divider">{S.sheetImport.orPaste}</div>
    <label>{S.sheetImport.paste}<textarea aria-label={S.sheetImport.paste} value={paste} placeholder={S.sheetImport.pasteHint}
      onChange={e => acceptPaste(e.target.value)}
      onPaste={e => { e.preventDefault(); acceptPaste(e.clipboardData.getData('text/plain'), e.clipboardData.getData('text/html')) }} /></label>
    <div className="import-footnote"><span>ⓘ {S.sheetImport.privacy}</span><span>{S.sheetImport.remaining(p.studentName, remaining)}</span></div>
    {error && <p role="alert">{error}</p>}
    <footer><button onClick={cancel}>{S.common.cancel}</button><button className="primary" onClick={() => void start()} disabled={!sheets.some(s => s.cells.length) || remaining === 0}>{remaining === 0 ? S.sheetImport.exhausted : S.sheetImport.start}</button></footer>
    </>}
    {stage === 'blocks' && outline && <>
      <small>{S.sheetImport.blockHint}</small>
      <div className="import-blocks">{blocks.map(candidate => <label key={candidate.id} className={candidate.id === blockId ? 'selected' : ''}>
        <input type="radio" name="import-block" aria-label={candidate.label} checked={candidate.id === blockId} onChange={() => selectBlock(candidate, multiBlock)} />
        <span className="import-block-name"><b>{candidate.label}</b><small>{S.sheetImport.blockSheets(candidate.sheets)}</small></span>
        <span className="import-block-details"><span>{S.sheetImport.blockWeeks(candidate.weeks.length, blockTrainingDays(candidate))}</span><small>{blockDateRange(candidate)}</small></span>
      </label>)}</div>
      {!!outline.skipped_sheets?.length && <small className="import-skipped-sheets">{S.sheetImport.skippedSheets(outline.skipped_sheets)}</small>}
      <footer className="import-picker-footer"><button className="import-back" onClick={() => { setStage('source'); setError('') }}>{S.sheetImport.changeSource}</button><button className="primary" onClick={() => setStage('weeks')}>{S.sheetImport.chooseBlock}</button></footer>
    </>}
    {stage === 'weeks' && outline && block && <>
      <small>{filename || S.sheetImport.pasted} · {outline.blocks?.length ? S.sheetImport.foundBlock(block.label, block.weeks.length) : S.sheetImport.found(filename ? outline.sheet : S.sheetImport.pasted, block.weeks.length)}</small>
      <label>{S.workspace.dialogs.planName}<input value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="import-footnote"><span>{S.sheetImport.selectionHint}</span><span>{S.sheetImport.selected(selected.length)}</span></div>
      {outline.truncated_rows > 0 && <small>{S.sheetImport.truncated}</small>}
      <div className="import-weeks">{block.weeks.map(w => <label key={w.index} className={selected.includes(w.index) ? 'selected' : ''}>
        <input type="checkbox" checked={selected.includes(w.index)} onChange={() => toggleWeek(w.index)} aria-label={w.label} />
        <b title={w.label}>W{w.index + 1}</b><span>{w.start_date ? `${mmdd(w.start_date).replace('-', '/')} – ${mmdd(shiftISODate(w.start_date, 6)).replace('-', '/')}` : S.sheetImport.noDate}</span><small>{S.sheetImport.trainingDays(w.training_days)}</small>
      </label>)}</div>
      {error && <p role="alert">{error}</p>}
      <footer className="import-picker-footer"><button className="import-back" onClick={() => { setStage(multiBlock ? 'blocks' : 'source'); setError('') }}>{multiBlock ? S.sheetImport.changeBlock : S.sheetImport.changeSource}</button><button className="primary" onClick={() => void recognize(selected.filter(index => !results.some(result => result.index === index)))} disabled={!selected.length || !name.trim()}>{S.sheetImport.recognize(selected.length)}</button></footer>
    </>}
    {stage === 'summary' && outline && <>
      <small>{name} · W{(selected[0] ?? 0) + 1}–W{(selected.at(-1) ?? 0) + 1} · {mmdd(summaryStartDate)}</small>
      <div className="import-summary">{S.sheetImport.summary(included.length, goodWeeks.reduce((n,w) => n + w.days.filter(d => !d.rest && !(d.failed && decisions.get(w.index) === 'skip')).length, 0), exercises.length).split(' · ').map((stat, index) => <span key={index}>{index > 0 && <span className="import-stat-divider"> · </span>}{stat}</span>)}</div>
      <ImportQuestions exerciseIndex={p.exerciseIndex} weekday={weekday} exercises={questions} cellsFor={cellsFor} block={filename ? block : undefined}
        pending={pending} recovery={{ questions: recovery, block: block!, reading, limit, recover, regions }}
        onAnswer={(q, values) => setAnswers(prev => answerQuestion(prev, q, values))} />
      <div className="import-footnote"><b>{S.sheetImport.attention}</b><small>{counts.left_blank ? S.importQuestions.attention : S.sheetImport.attentionHint}</small></div>
      <div className="import-doubts">{(Object.keys(counts) as (keyof typeof counts)[]).filter(kind => (kind !== 'empty_week' && kind !== 'no_date' && kind !== 'left_blank') || counts[kind]).map(kind => <div key={kind} data-doubt-count={kind}>
        <span className="import-doubt-label">{kind === 'left_blank' ? S.importQuestions.blank : S.sheetImport.doubts[kind]}</span><span>{kind !== 'left_blank' && S.sheetImport.doubtHints[kind]}
          {kind === 'inferred' && counts.inferred > 0 && <button type="button" className="import-confirm-all" aria-pressed={inferredConfirmed} onClick={() => setInferredConfirmed(value => !value)}>{inferredConfirmed ? S.sheetImport.undoConfirmAll : S.sheetImport.confirmAll}</button>}
        </span><b>{counts[kind]}</b>
        {kind === 'new_exercise' && <small>{newNames.join(' · ')}</small>}
      </div>)}</div>
      {ordinalWeeks.length > 0 && <div className="block-plan-dialog import-weekday-picker">
        <p>{S.sheetImport.noWeekdays(trainingDayCount)}</p>
        <WeekdayPicker days={days} first={first} onDaysChange={setChosenDays} onFirstChange={value => { setFirst(value); setFirstDate(defaultFirstDate(value)) }} />
      </div>}
      {needsFirstDate && <label>{S.block.firstDate}<input type="date" aria-label={S.block.firstDate} value={firstDate} onChange={e => setFirstDate(e.target.value)} /></label>}
      {firstDate && !dateMatchesFirst && <p role="alert">{S.block.invalidDate}</p>}
      {error && <p role="alert">{error}</p>}
      {!exercises.length && (!pending || recovery.every(q => q.reason === 'EMPTY_WEEK') && !questions.length) && <p role="alert">{S.sheetImport.noTrainingContent}</p>}
      <footer className={hasQuestions ? 'weekday-footer' : undefined}>
        <button className={hasQuestions ? 'import-back' : undefined} disabled={!!createdRef.current || !!reading.size} onClick={() => { setStage('weeks'); setError('') }}>{S.sheetImport.reselect}</button>
        {pending > 0 && <span className="weekday-pending">{S.weekdayQuestions.pending}</span>}
        <button className="primary" onClick={() => void create()} disabled={!canCreate}>{S.sheetImport.create}</button>
      </footer>
    </>}
    </fieldset>
  </section></div>
}
