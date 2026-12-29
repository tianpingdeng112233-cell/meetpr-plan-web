import { api } from './client'
import type { ImportSheet, SheetCell, SheetRegion } from '../features/plan-editor/import/sheets'
import type { LiftFamily } from './types'

export interface ImportStatus { rule?: 'trial_total' | 'per_student_daily' | 'blocked'; enabled: boolean; daily_limit: number; remaining_today: number }
export interface OutlineWeek { index: number; label: string; start_date: string | null; training_days: number; region: SheetRegion & { sheet?: string } }
export interface ImportBlock { id: string; label: string; sheets: string[]; weeks: OutlineWeek[]; header_region_by_sheet: Record<string, SheetRegion | null> }
export interface ImportOutline { import_id: string; sheet: string; truncated_rows: number; header_region: SheetRegion | null; weeks: OutlineWeek[]; blocks?: ImportBlock[]; skipped_sheets?: string[] }
export type ImportFailureReason = 'SERVICE_UNAVAILABLE' | 'DAYS_UNCLEAR' | 'REGION_SUSPECT'
export type SourceCell = [row: number, col: number]
export type SourceLabel = { cell: SourceCell; text: string }
export type ImportTrack = 'weight' | 'intensity'
export type ParsedFields = { [K in keyof Omit<AIExercise, 'source_cells' | 'unparsed' | 'unbound' | 'leftBlank' | 'referencePrevious'>]: AIExercise[K] | null }
export type ImportSegment = { sets: number; reps: string; weight: string | null }
export type UnreadableExercise = {
  parsed: ParsedFields
  day_index: number
  weekday: number | null
  source_cells: SourceCell[]
} & (
  | { reason: 'SETS_VALUES_MISMATCH'; detail: { track: ImportTrack; sets: number; got: number } }
  | { reason: 'INVALID_NUMBER'; detail: { track: ImportTrack; value: string | number | null } }
  | { reason: 'INVALID_REPS'; detail: { value: string | null } }
  | { reason: 'MERGED_ROWS'; detail: { names: SourceLabel[]; exercises: (AIExercise | null)[] } }
  | { reason: 'UNSPLIT_SETS'; detail: { segments: ImportSegment[] } }
  | { reason: 'MISSING_NAME' | 'MISSING_SETS' | 'OTHER'; detail: Record<string, unknown> }
)
export interface AIExercise {
  // Local import decisions only. Never sent to recognition.
  unbound?: boolean
  leftBlank?: boolean
  referencePrevious?: boolean
  // Optional while the backend rollout is in progress.
  unparsed?: { field: 'reps' | 'intensity' | 'weight'; text: string }[]
  source_cells: SourceCell[]
  name: string; sets: number; reps: string
  intensity_kind: 'rpe' | 'rir' | 'pct' | null
  intensity_values: string[]
  weight_values: string[]
  note: string
  family_guess: LiftFamily | null
  flags: ('note_fallback' | 'inferred')[]
}
export interface AIDay {
  weekday: number | null
  day_index: number
  rest: boolean
  exercises: AIExercise[]
  label?: SourceLabel
  failed?: 'INCOMPLETE' | 'SERVICE_UNAVAILABLE'
  weekday_conflict?: number
}
export interface AIWeek { unreadable?: UnreadableExercise[]; index: number; start_date: string | null; days: AIDay[] }
export interface FailedAIWeek { index: number; error: 'PARSE_FAILED'; reason: ImportFailureReason; evidence?: SourceLabel }
export type AIWeekResult = AIWeek | FailedAIWeek
export const getImportStatus = (traineeId: string) => api.get<ImportStatus>(`/coach/plan-imports/status?trainee_id=${encodeURIComponent(traineeId)}`, { retryRateLimit: false })
// Build explicit bodies: file metadata must never cross this boundary.
export const outlineImport = (input: { trainee_id: string; source: 'file' | 'paste'; sheets: ImportSheet[] }) =>
  api.post<ImportOutline>('/coach/plan-imports', {
    trainee_id: input.trainee_id, source: input.source,
    sheets: input.sheets.map(({ name, cells }) => ({ name, cells })),
  }, { retryRateLimit: false })
export type SheetAxis = 'row' | 'col'
export interface WeekRequest {
  index: number
  sheet?: string
  cells: SheetCell[]
  start_date?: string
  day_starts?: { axis: SheetAxis; at: number[] }
  only_days?: number[]
}
export const recognizeImportWeeks = (id: string, input: { weeks: WeekRequest[]; header_cells: SheetCell[]; header_cells_by_sheet?: Record<string, SheetCell[]> }) =>
  api.post<{ weeks: AIWeekResult[] }>(`/coach/plan-imports/${encodeURIComponent(id)}/weeks`, {
    partial_weekdays: true, detailed_failures: true,
    weeks: input.weeks.map(({ index, sheet, cells, start_date, day_starts, only_days }) => ({
      index, ...(sheet && { sheet }), cells, ...(start_date && { start_date }), ...(day_starts && { day_starts }), ...(only_days && { only_days }),
    })), header_cells: input.header_cells,
    ...(input.header_cells_by_sheet ? { header_cells_by_sheet: input.header_cells_by_sheet } : {}),
  }, { retryRateLimit: false })
