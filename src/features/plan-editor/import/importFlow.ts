import type {
  AIWeek,
  AIWeekResult,
  ImportBlock,
  ImportOutline,
  WeekRequest,
  recognizeImportWeeks,
} from '../../../api/planImports'
import type { ExerciseResponse } from '../../../api/types'
import type { ExerciseIndex } from '../exerciseIndex'
import { S } from '../../../i18n/strings'
import { ApiException } from '../../../api/client'
import { regionCells, type SheetRegion, type ImportSheet } from './sheets'
import { mergeDays, sourceBounds, type Decision, type Retry, type recoverWeeks } from './weekRecovery'
import { importQuestions, type Answer } from './importQuestions'
import { defaultImportWeekdays, placeAIWeekdays, aiWeeksToParsed } from './aiWeeks'
import { resolveImportName, buildWeeks } from './index'
import { weekdayIndex } from '../components/PlanCalendarControls'
import { tempoKind } from '../tempo'
import type { WeekdayQuestion } from './weekdayQuestions'

export function outlineBlocks(outline: ImportOutline, isFile: boolean): ImportBlock[] {
  if (outline.blocks?.length && (isFile || outline.blocks.length === 1)) return outline.blocks
  return [
    {
      id: 'default',
      label: outline.sheet,
      sheets: [outline.sheet],
      weeks: outline.weeks,
      header_region_by_sheet: { [outline.sheet]: outline.header_region },
    },
  ]
}

export function importError(error: unknown): string {
  const code = error instanceof Error ? error.message : ''
  if (code in S.sheetImport.errors) return S.sheetImport.errors[code as keyof typeof S.sheetImport.errors]
  if (error instanceof ApiException && error.code === 'PARSE_FAILED')
    return (
      S.sheetImport.reasons[error.details.reason as keyof typeof S.sheetImport.reasons] ?? S.sheetImport.failedRetry
    )
  return S.sheetImport.failedRetry
}

export function sourceCells(
  sheets: ImportSheet[],
  block: ImportBlock | undefined,
  regions: Record<number, SheetRegion>,
) {
  const cells = sheets.find((sheet) => sheet.name === block?.sheets[0])?.cells ?? []
  const cache = new Map<number, { key: string; cells: ReturnType<typeof regionCells> }>()
  const cellsFor = (index: number, range?: SheetRegion) => {
    const { sheet, current } = sourceBounds(block!, index)
    const area = range ?? regions[index] ?? current
    const key = JSON.stringify([sheet, area.r1, area.c1, area.r2, area.c2])
    const last = cache.get(index)
    if (last?.key === key) return last.cells
    const selected = regionCells(sheets.find((s) => s.name === sheet)?.cells ?? [], area)
    cache.set(index, { key, cells: selected })
    return selected
  }
  return { cells, cellsFor }
}

export async function readWeeks(
  read: typeof recognizeImportWeeks,
  outline: ImportOutline,
  block: ImportBlock,
  sheets: ImportSheet[],
  regions: Record<number, SheetRegion>,
  dayStarts: Record<number, WeekRequest['day_starts']>,
  batch: number[],
  retry?: Retry,
) {
  const { cells, cellsFor } = sourceCells(sheets, block, regions)
  const weeks: WeekRequest[] = batch.map((index) => {
    // The server picks the year of a yearless date by the whole workbook. Later reads must agree with it.
    const start_date = block.weeks.find((w) => w.index === index)?.start_date
    return {
      index,
      // The header differs per sheet. One-sheet requests stay as they were.
      ...(block.sheets.length > 1 && { sheet: sourceBounds(block, index).sheet }),
      cells: cellsFor(index, retry?.region),
      ...(start_date && { start_date }),
      day_starts: retry?.region ? undefined : (retry?.day_starts ?? dayStarts[index]),
      ...(retry?.only_days && { only_days: retry.only_days }),
    }
  })
  const response = await read(outline.import_id, {
    weeks,
    header_cells: regionCells(cells, block.header_region_by_sheet[block.sheets[0]] ?? null),
    ...(outline.blocks?.length
      ? {
          header_cells_by_sheet: Object.fromEntries(
            block.sheets.map((sheet) => [
              sheet,
              regionCells(
                sheets.find((s) => s.name === sheet)?.cells ?? [],
                block.header_region_by_sheet[sheet] ?? null,
              ),
            ]),
          ),
        }
      : {}),
  })
  return (prev: AIWeekResult[]) => {
    const received = batch.map((index) => {
      const current = prev.find((w) => w.index === index)
      const incoming = response.weeks.find((w) => w.index === index) ?? {
        index,
        error: 'PARSE_FAILED' as const,
        reason: 'SERVICE_UNAVAILABLE' as const,
      }
      return retry?.only_days && current && !('error' in current)
        ? mergeDays(current, incoming, retry.only_days)
        : incoming
    })
    return [...prev.filter((w) => !batch.includes(w.index)), ...received]
  }
}

export interface WeekdayState {
  weeks: AIWeek[]
  questions: WeekdayQuestion[]
  pending: number
}
export function reviewWeeks(
  recovered: ReturnType<typeof recoverWeeks>,
  weekday: WeekdayState,
  answers: Map<string, Answer>,
  cellsFor: ReturnType<typeof sourceCells>['cellsFor'],
) {
  const recovery = recovered.questions.filter(
    (q) =>
      q.decision ||
      !weekday.questions.some(
        (w) => w.answer === undefined && w.members.some((m) => m.week.index === q.indexes[0] && q.days.includes(m.day)),
      ),
  )
  const { weeks: goodWeeks, questions } = importQuestions(weekday.weeks, answers, cellsFor)
  const pending =
    weekday.pending + questions.filter((q) => !q.members[0].answer).length + recovery.filter((q) => !q.decision).length
  const hasQuestions = weekday.questions.length + questions.length + recovery.length > 0
  return { recovery, goodWeeks, questions, pending, hasQuestions }
}

export function prepareImport(
  goodWeeks: AIWeek[],
  days: number[],
  first: number,
  decisions: Map<number, Decision>,
  needsFirstDate: boolean,
  firstDate: string,
  emptyWeeks: Set<number>,
  inferredConfirmed = false,
) {
  const placed = goodWeeks
    .map((week) => {
      const n = week.days.filter((d) => !d.rest).length
      return placeAIWeekdays([week], n === days.length ? days : defaultImportWeekdays(n), first)[0]
    })
    .map((w) => (decisions.get(w.index) === 'skip' ? { ...w, days: w.days.filter((d) => !d.failed) } : w))
  // Undated/ordinal weeks keep the coach's anchor and selected week slots.
  // Dated weeks retain the source calendar for buildWeeks to regroup.
  const scheduled = needsFirstDate
    ? placed.map((w) => ({
        ...w,
        start_date: null,
        days: w.days.map((d) => ({ ...d, weekday: (d.weekday! - weekdayIndex(firstDate) + 7) % 7 })),
      }))
    : placed
  const parsed = aiWeeksToParsed(scheduled, emptyWeeks, inferredConfirmed)
  return { placed, parsed }
}

export async function bindImport(
  parsed: ReturnType<typeof aiWeeksToParsed>,
  exercises: AIWeek['days'][number]['exercises'],
  index: ExerciseIndex,
  startDate: string,
  createCustomExercise: typeof import('../../../api/exercises').createCustomExercise,
  getTempoPhases: typeof import('../../../api/tempo').getTempoPhases,
  added: (exercise: ExerciseResponse) => void,
) {
  for (const exercise of exercises) {
    if (exercise.unbound || resolveImportName(exercise.name, index).exercise) continue
    const created = await createCustomExercise({
      name: exercise.name.trim(),
      ...(exercise.family_guess
        ? { exerciseType: 'main_lift_variation' as const, mainLiftFamily: exercise.family_guess }
        : {}),
    })
    added(created)
    index = index.withAdded(created)
  }
  // Rebind after custom exercises are created, including those retained by a retry.
  const history = exercises.some((e) => tempoKind(resolveImportName(e.name, index).exercise ?? e))
    ? await getTempoPhases()
    : []
  return buildWeeks(parsed, index, startDate, history)
}
