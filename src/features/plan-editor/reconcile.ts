import { requiresEditorUpdate } from './saveFailure'
import { mapRows, remapReferences, withRowKeys } from './references'
import { planTarget } from './mapping'
import { planOverlapMessage } from './planOverlap'
// Save write-back for draft and published plans.
//
// Days without history keep the legacy whole-day replacement behavior. A day with
// even one logged exercise is reconciled exercise-by-exercise so the immutable rows
// and their set/history links are never touched.

import { warmupWrite } from './warmups'
import type { Week, DayCol, ExerciseRow, OpaqueSetSpec } from './types'
import { prescriptionRows, setCoachNote, isBoundNoSets, isContentfulUnbound, rowSetGridSignature, snapshotOpaqueSets } from './types'
import type {
  PlanWithChildren, PlanDayResponse, PlanExerciseResponse, CreatePlanSetBody,
  BatchPlanDayBody, BatchPlanDaysBody, SetType, Tempo,
} from '../../api/types'
import {
  getPlan, batchDays, deleteDay, createExercise, deleteExercise, createSet, patchPlan,
} from '../../api/plans'
import { ApiException } from '../../api/client'
import { addDays, mapExercise, planDayDate, resizeWeeksForCount, syncPlanScheduleToWeeks, type Catalog } from './mapping'
import { rangeAt } from './ranges'
import { isLegacyRpeRow, rowIntensity, rowWeightRange, rowIntensityBoxes, rowWeightBoxes } from './intensityModel'
import { S } from '../../i18n/strings'
import { STABLE_ZH } from '../../i18n/stable-zh'
import { isLegacyBodyweightSet } from './legacyBodyweight'

interface DesiredExercise {
  row_key?: string
  target?: string
  exercise_id: string
  is_main_lift: boolean
  tempo: Tempo | null
  notes: string | null
  sets: CreatePlanSetBody[]
}

interface DesiredEntry {
  row: ExerciseRow
  desired: DesiredExercise
}

export interface SaveResult {
  changedDays: number
  skippedRows: number
  degradedRows: number
  /** Row identity/lock/order and day schedule metadata from the live baseline. */
  weeks: Week[]
  /** Present when reconciliation also changed the plan calendar metadata. */
  planStartDate?: string
  planEndDate?: string
  planWeeks?: number
}

export interface ResizePlanResult {
  deletedDays: number
  deletedExercises: number
}

export interface ReconcileOptions {
  creationDraft?: import('./creationDraft').CreationDraft
  /** Used only for defensive published-import/calendar assertions. */
  published?: boolean
  /** Lets a scoped 409 restore the server row's display name as well as its wire content. */
  catalog?: Catalog
}

export class LockedRowMutationError extends Error {
  rowIds: string[]
  weeks: Week[]
  constructor(rowIds: string[], weeks: Week[]) {
    super('LOCKED_ROW_CHANGED')
    this.rowIds = rowIds
    this.weeks = weeks
  }
}

export class ReconcileConflict extends Error {
  code: string
  weeks: Week[]
  topMessage: string | null
  constructor(code: string, weeks: Week[], topMessage: string | null = null) {
    super(code)
    this.code = code
    this.weeks = weeks
    this.topMessage = topMessage
  }
}

export class ReconciliationError extends Error {
  constructor(public readonly code: 'PLAN_SET_SPEC_INCOMPLETE' | 'REST_DAYS_DISABLED' | 'DAY_HISTORY_IMMUTABLE') {
    super(code)
  }
}

function numStr(v: string | number): string {
  const n = Number(v)
  return Number.isNaN(n) ? String(v) : String(n)
}

function numNullable(v: string | number | null | undefined): string | null {
  return v == null || v === '' ? null : numStr(v)
}

function hasPctReference(set: Pick<CreatePlanSetBody, 'load_mode' | 'target_pct'>) {
  return set.load_mode === 'pct' || (set.load_mode !== 'free_weight' && set.target_pct != null)
}

function canonicalPctAnchor(anchor: PlanExerciseResponse['sets'][number]['pct_anchor']): 'e1rm' | 'top_set' | null {
  return anchor === 'e1rm' || anchor === 'top_set' ? anchor : null
}

function parseReps(reps: string): { reps: number; repsMax: number | null; amrap: boolean } {
  if (reps.trim() === STABLE_ZH.failureReps) return { reps: 1, repsMax: null, amrap: false }
  const range = reps.match(STABLE_ZH.patterns.repRange)
  if (range) {
    const lo = Math.min(Math.max(Number(range[1]), 1), 50)
    const hi = Math.min(Math.max(Number(range[2]), lo), 50)
    return { reps: lo, repsMax: hi, amrap: false }
  }
  const amrap = reps.includes('+')
  const n = parseInt(reps, 10)
  return { reps: Number.isFinite(n) ? Math.min(Math.max(n, 1), 50) : 1, repsMax: null, amrap }
}

function stripBodyweightMarker(note: string | null | undefined): string | null {
  return note?.replace(STABLE_ZH.patterns.bodyweight, '$1').trim() || null
}

/** Legacy bodyweight provenance can change protocol without losing set detail. */
function formalizeBodyweight(set: OpaqueSetSpec | CreatePlanSetBody) {
  if (!isLegacyBodyweightSet(set)) return set
  return {
    ...set, load_mode: 'bodyweight' as const, intensity_mode: undefined, target_value: undefined,
    target_weight: null, weight_low: null, weight_high: null,
    coach_note: stripBodyweightMarker(set.coach_note),
  }
}

function referenceFields(set: OpaqueSetSpec | CreatePlanSetBody) {
  return {
    ...(set.ref_row_key && set.ref_set_number ? { ref_row_key: set.ref_row_key, ref_set_number: set.ref_set_number } : {}),
    ...(set.pct_lift ? { pct_lift: set.pct_lift } : {}),
  }
}

function opaqueSetToDesired(source: OpaqueSetSpec): CreatePlanSetBody {
  const set = formalizeBodyweight(source)
  const noLoad = set.load_mode === 'bodyweight' || set.load_mode === 'free_weight'
  return {
    ...referenceFields(set),
    set_number: set.set_number,
    target_reps: set.target_reps,
    target_reps_max: set.target_reps_max,
    ...(!noLoad && set.intensity_mode !== undefined ? { intensity_mode: set.intensity_mode } : {}),
    ...(!noLoad && set.target_value !== undefined ? { target_value: set.target_value } : {}),
    // Even null-valued keys select the backend's new intensity validator.
    // Legacy non-bodyweight RPE sets must keep a pure legacy request shape.
    ...(set.load_mode != null || numNullable(set.target_weight) != null ? {
      load_mode: set.load_mode,
      target_pct: set.target_pct,
      ...(hasPctReference(set) ? { pct_anchor: canonicalPctAnchor(set.pct_anchor) } : {}),
      target_rpe: set.target_rpe,
      rir_target: numNullable(set.rir_target),
      rpe_low: set.rpe_low,
      rpe_high: set.rpe_high,
      weight_low: set.weight_low,
      weight_high: set.weight_high,
      target_weight: set.target_weight,
      ...(set.top_set_drop_kg != null ? { top_set_drop_kg: Number(set.top_set_drop_kg) } : {}),
    } : {}),
    set_type: set.set_type,
    rest_seconds: set.rest_seconds,
    coach_note: set.coach_note,
  }
}

function rememberServerSets(row: ExerciseRow, exercise: PlanExerciseResponse): void {
  row.opaqueSets = snapshotOpaqueSets(exercise.sets)
  row.opaqueSetBaseline = rowSetGridSignature(row)
}

function rememberDesiredSets(row: ExerciseRow, sets: CreatePlanSetBody[]): void {
  row.opaqueSets = sets.map((set) => ({
    ...set,
    target_reps_max: set.target_reps_max ?? null,
    rest_seconds: set.rest_seconds ?? null,
    coach_note: set.coach_note ?? null,
  }))
  row.opaqueSetBaseline = rowSetGridSignature(row)
}

function segmentSets(row: ExerciseRow): CreatePlanSetBody[] {
  const { reps, repsMax, amrap } = parseReps(row.reps)
  const setTypeAt = (index: number): SetType => row.reps.trim() === STABLE_ZH.failureReps
    ? 'failed' : amrap && index === row.boxes.length - 1 ? 'amrap' : 'working'
  const intensity = rowIntensity(row)
  const range = rowWeightRange(row)
  const weights = rowWeightBoxes(row)
  const legacyRpeValues = isLegacyRpeRow(row) ? rowIntensityBoxes(row) : null
  const intensityValues = rowIntensityBoxes(row)
  return row.boxes.map((_, i) => {
    if (legacyRpeValues) {
      return {
        set_number: i + 1,
        target_reps: reps,
        target_reps_max: repsMax,
        intensity_mode: 'rpe',
        target_value: numNullable(legacyRpeValues[i]?.val ?? '') ?? '',
        set_type: setTypeAt(i),
      }
    }
    const setIntensity = row.mixedEfforts ? row.mixedEfforts[i] : intensity
    const anchor = row.mixedEfforts ? row.mixedEfforts[i]?.pctAnchor : row.pctAnchor
    const bounds = range && rangeAt(range, i)
    const rpe = setIntensity?.mode === 'rpe_range' ? rangeAt(setIntensity, i) : null
    const setIntensityValue = row.mixedEfforts ? setIntensity?.value ?? '' : intensityValues[i] && !intensityValues[i].empty
      ? intensityValues[i].val
      : ''
    const targetWeight = weights[i] && !weights[i].empty ? numNullable(weights[i].val) : null
    return {
      set_number: i + 1,
      target_reps: reps,
      target_reps_max: repsMax,
      load_mode: row.mode === 'bodyweight' ? 'bodyweight'
        : row.topSetDrop || row.weightMode === 'free_weight' ? 'free_weight' : bounds ? 'weight_range' : setIntensity?.mode ?? null,
      ...(row.reference && (row.topSetDrop || (setIntensity?.mode === 'pct' && anchor === 'top_set'))
        ? { ref_row_key: row.reference.rowKey, ref_set_number: row.reference.setNumber } : {}),
      ...(row.pctLift && setIntensity?.mode === 'pct' && anchor !== 'top_set' && setIntensityValue !== ''
        ? { pct_lift: row.pctLift } : {}),
      target_pct: setIntensity?.mode === 'pct' ? numNullable(setIntensityValue) : null,
      ...(setIntensity?.mode === 'pct' && row.weightMode !== 'free_weight'
        && (setIntensityValue !== '' || (!bounds && row.mode !== 'bodyweight')) ? {
        pct_anchor: canonicalPctAnchor(anchor),
      } : {}),
      target_rpe: setIntensity?.mode === 'rpe' ? numNullable(setIntensityValue) : null,
      rir_target: setIntensity?.mode === 'rir' ? numNullable(setIntensityValue) : null,
      rpe_low: numNullable(rpe?.value),
      rpe_high: numNullable(rpe?.high),
      weight_low: numNullable(bounds?.value),
      weight_high: numNullable(bounds?.high),
      target_weight: bounds || row.topSetDrop ? null : targetWeight,
      ...(row.topSetDrop && targetWeight != null ? { top_set_drop_kg: Number(targetWeight) } : {}),
      set_type: setTypeAt(i),
    }
  })
}

/** A bound row -> desired backend exercise. Unbound rows (no exerciseId) -> null. */
export function rowToDesired(row: ExerciseRow): DesiredExercise | null {
  if (!row.exerciseId) return null
  let sets: CreatePlanSetBody[]
  const sourceSets = row.opaqueSets
  const opaqueUnchanged = sourceSets !== undefined
    && row.opaqueSetBaseline === rowSetGridSignature(row)
  if (opaqueUnchanged) {
    sets = sourceSets.map(opaqueSetToDesired)
  } else {
    sets = prescriptionRows(row).flatMap(segmentSets)
    sets.forEach((set, index) => { set.set_number = index + 1 })
  }
  if (!opaqueUnchanged && sourceSets) {
    // Keep real app notes/rest by set index; legacy bodyweight markers are protocol only.
    sets = sets.map((set, index) => {
      const oldNote = sourceSets[index]?.coach_note ?? null
      const source = sourceSets[index]
      const coachNote = source && isLegacyBodyweightSet(source)
        ? stripBodyweightMarker(oldNote) : oldNote
      return {
        ...set,
        rest_seconds: sourceSets[index]?.rest_seconds ?? null,
        coach_note: coachNote,
      }
    })
  }
  return {
    ...(row.rowKey ? { row_key: row.rowKey } : {}),
    ...(row.planTarget ? { target: row.planTarget } : {}),
    exercise_id: row.exerciseId,
    is_main_lift: row.isMain,
    tempo: row.tempoRaw ? null : row.tempo ?? null,
    notes: row.note || null,
    sets,
  }
}

function canonicalSet(source: CreatePlanSetBody | PlanExerciseResponse['sets'][number]): unknown[] {
  const set = formalizeBodyweight(source)
  const useNewShape = (
    set.load_mode != null
    || (set.intensity_mode === 'weight' && set.target_value !== undefined)
    // A desired new weight-only row explicitly carries load_mode:null and no
    // legacy projection. A server legacy RPE row also carries null, but keeps
    // intensity_mode/target_value and must stay in the legacy canonical branch.
    || (set.load_mode !== undefined && set.intensity_mode === undefined)
  )
  if (useNewShape) {
    const legacyWeight = set.load_mode == null && set.intensity_mode === 'weight'
      ? numNullable(set.target_value)
      : null
    return [
      set.set_number, set.target_reps, set.target_reps_max ?? null,
      set.load_mode ?? null,
      numNullable(set.target_pct), numNullable(set.target_rpe), numNullable(set.rir_target),
      numNullable(set.rpe_low), numNullable(set.rpe_high),
      numNullable(set.weight_low), numNullable(set.weight_high),
      hasPctReference(set) ? canonicalPctAnchor(set.pct_anchor) : null,
      numNullable(set.target_weight) ?? legacyWeight,
      set.ref_row_key ?? null, set.ref_set_number ?? null, set.pct_lift ?? null,
      numNullable(set.top_set_drop_kg), set.set_type, set.rest_seconds ?? null, setCoachNote(set),
    ]
  }
  return [
    set.set_number, set.target_reps, set.target_reps_max ?? null,
    set.intensity_mode, numNullable(set.target_value), set.set_type,
    set.rest_seconds ?? null, (set.coach_note ?? null),
  ]
}

function canonDesiredOne(e: DesiredExercise): string {
  return JSON.stringify({
    tempo: e.tempo?.map(({ seconds, phase }) => [seconds, phase]) ?? null,
    x: e.exercise_id, m: e.is_main_lift, n: e.notes ?? '', target: planTarget(e.target),
    s: e.sets.map(canonicalSet),
  })
}

function canonServerOne(e: PlanExerciseResponse): string {
  return JSON.stringify({
    tempo: e.tempo?.map(({ seconds, phase }) => [seconds, phase]) ?? null,
    x: e.exercise_id, m: e.is_main_lift, n: e.notes ?? '', target: planTarget(e.target),
    s: [...e.sets].sort((a, b) => a.set_number - b.set_number)
      .map(canonicalSet),
  })
}

function canonDesired(exs: DesiredExercise[]): string {
  return JSON.stringify(exs.map((e) => JSON.parse(canonDesiredOne(e)) as unknown))
}

function canonServer(exs: PlanExerciseResponse[]): string {
  return JSON.stringify([...exs].sort((a, b) => a.sort_order - b.sort_order)
    .map((e) => JSON.parse(canonServerOne(e)) as unknown))
}

const EMPTY = '[]'
const CHUNK_DAYS = 60

function fmtISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function cloneWeeks(weeks: Week[]): Week[] {
  return weeks.map((week) => ({
    ...week,
    days: week.days.map((day) => ({
      ...day,
      releasedSortOrders: day.releasedSortOrders ? [...day.releasedSortOrders] : undefined,
      rows: day.rows.map((row) => ({
        ...row,
        intensity: row.intensity ? { ...row.intensity } : row.intensity,
        intensityBoxes: row.intensityBoxes?.map((box) => ({ ...box })),
        boxes: row.boxes.map((box) => ({ ...box })),
        opaqueSets: row.opaqueSets?.map((set) => ({ ...set })),
      })),
    })),
  }))
}

function dayAt(weeks: Week[], weekNumber: number, dow: number): DayCol | undefined {
  return weeks.find((week) => week.num === weekNumber)?.days.find((day) => day.dow === dow)
}

function desiredEntries(
  day: DayCol | undefined, countSkipped: () => void, countDegraded: () => void,
  degradeIncomplete: boolean,
): DesiredEntry[] {
  if (!day) return []
  const entries: DesiredEntry[] = []
  for (const row of day.rows) {
    const desired = rowToDesired(row)
    if (desired) {
      if (isBoundNoSets(row)) {
        // Drafts degrade to a zero-set placeholder (spec 039); a published
        // update keeps the structural refusal — never rewrite the student's
        // live tree with a lossy projection.
        if (!degradeIncomplete) throw new ReconciliationError('PLAN_SET_SPEC_INCOMPLETE')
        desired.sets = []
        countDegraded()
      }
      entries.push({ row, desired })
    }
    else if (!row.hasLogs && isContentfulUnbound(row)) countSkipped()
  }
  return entries
}

/**
 * Two-stage identity reconciliation. Existing ids claim first; only then can a null/orphan
 * row content-match an unclaimed server row. This ordering is what makes duplicate canon
 * rows safe after a partial write.
 */
function claimBaseline(entries: DesiredEntry[], baseline: PlanExerciseResponse[]): Map<string, PlanExerciseResponse> {
  const byId = new Map(baseline.map((exercise) => [exercise.id, exercise]))
  const claimedIds = new Set<string>()
  const claims = new Map<string, PlanExerciseResponse>()

  for (const entry of entries) {
    const match = (entry.row.serverRowId && byId.get(entry.row.serverRowId))
      || (entry.row.rowKey && baseline.find(ex => ex.row_key === entry.row.rowKey))
    if (!match || claimedIds.has(match.id)) continue
    claims.set(entry.row.id, match)
    claimedIds.add(match.id)
  }

  const remaining = [...baseline].sort((a, b) => a.sort_order - b.sort_order)
  for (const entry of entries) {
    if (claims.has(entry.row.id)) continue
    const desiredCanon = canonDesiredOne(entry.desired)
    const match = remaining.find((exercise) => !claimedIds.has(exercise.id) && canonServerOne(exercise) === desiredCanon)
    if (!match) continue
    claims.set(entry.row.id, match)
    claimedIds.add(match.id)
  }
  return claims
}

// Claim before diffing any days. A dependent can live in a different batch,
// and a chain of references may become matchable one link at a time.
function prepareIdentities(weeks: Week[], server: PlanWithChildren): Week[] {
  let result = withRowKeys(cloneWeeks(weeks))
  const serverKeys = new Set(server.days.flatMap(day => day.exercises.map(ex => ex.row_key)))
  if (!server.days.some(day => day.exercises.some(ex => ex.row_key))) return result
  for (;;) {
    const renamed = new Map<string, string>()
    const occupied = new Set(result.flatMap(w => w.days.flatMap(d => d.rows.map(r => r.rowKey))))
    for (const original of server.days) {
      const day = dayAt(result, original.week_number, original.day_of_week - 1)
      if (!day) continue
      const entries = desiredEntries(day, () => {}, () => {}, true)
      const claims = claimBaseline(entries, original.exercises)
      for (const { row } of entries) {
        const key = claims.get(row.id)?.row_key
        if (key && !occupied.has(key) && !serverKeys.has(row.rowKey)) renamed.set(row.rowKey!, key)
      }
    }
    if (!renamed.size) return result
    result = mapRows(result, row => {
      const next = remapReferences(row, key => renamed.get(key) ?? key)
      return { ...next, rowKey: renamed.get(row.rowKey!) ?? row.rowKey }
    })
  }
}

function bindClaim(row: ExerciseRow, claim: PlanExerciseResponse): void {
  row.serverRowId = claim.id
  row.serverSortOrder = claim.sort_order
  row.hasLogs = claim.has_logs ?? false
}

function serverToRow(exercise: PlanExerciseResponse, local: ExerciseRow | undefined, catalog?: Catalog): ExerciseRow {
  // Conflict recovery uses the same load-mode / legacy projection as initial reads.
  const entry = catalog?.get(exercise.exercise_id) ?? (local?.exerciseId === exercise.exercise_id
    ? { name: local.name, nameEn: local.nameEn, custom: local.custom } : undefined)
  const row = mapExercise(exercise, new Map(entry ? [[exercise.exercise_id, entry]] : []))
  return {
    ...row,
    id: local?.id ?? row.id,
    conflictMessage: local?.conflictMessage ?? null,
  }
}

function errorDetails(error: ApiException): Record<string, unknown> {
  const nested = error.details.details
  return nested && typeof nested === 'object' ? nested as Record<string, unknown> : error.details
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  return typeof value === 'string' ? [value] : []
}

/** Rebind every surviving local row, then apply only the server-wins scope named by the 409. */
function merge409(
  localWeeks: Week[], fresh: PlanWithChildren, error: ApiException, options: ReconcileOptions,
): ReconcileConflict {
  const merged = prepareIdentities(localWeeks, fresh)
  const freshByKey = new Map(fresh.days.map((day) => [`${day.week_number}:${day.day_of_week}`, day]))
  // Snapshot pre-refetch lock state BEFORE any hasLogs refresh below: only rows that
  // just became frozen are server-wins candidates; rows locked before this save keep
  // local state untouched (their edits are impossible via UI).
  const previouslyLocked = new Set<string>()
  for (const week of merged) for (const day of week.days) for (const row of day.rows) {
    if (row.serverRowId && row.hasLogs) previouslyLocked.add(row.serverRowId)
  }

  for (const week of merged) for (const day of week.days) {
    const serverDay = freshByKey.get(`${week.num}:${day.dow + 1}`)
    if (!serverDay) {
      for (const row of day.rows) {
        row.serverRowId = null
        row.serverSortOrder = null
        row.hasLogs = false
      }
      continue
    }
    const serverById = new Map(serverDay.exercises.map((exercise) => [exercise.id, exercise]))
    for (const row of day.rows) {
      if (!row.serverRowId) continue
      const direct = serverById.get(row.serverRowId)
      if (!direct) continue
      // Refresh identity/lock metadata even when local content is temporarily unbound.
      // PLAN_HISTORY_IMMUTABLE is local-wins for row content, so this must not require canon.
      row.serverSortOrder = direct.sort_order
      row.hasLogs = direct.has_logs ?? false
    }
    const entries = desiredEntries(day, () => {}, () => {}, !options.published && fresh.status === 'draft')
    const claims = claimBaseline(entries, serverDay.exercises)
    for (const entry of entries) {
      const claim = claims.get(entry.row.id)
      if (claim) bindClaim(entry.row, claim)
      else if (entry.row.serverRowId && !serverById.has(entry.row.serverRowId)) {
        entry.row.serverRowId = null
        entry.row.serverSortOrder = null
        entry.row.hasLogs = false
      }
    }
    const claimedLocalRows = new Set(entries.filter((entry) => claims.has(entry.row.id)).map((entry) => entry.row.id))
    for (const row of day.rows) {
      if (claimedLocalRows.has(row.id) || !row.serverRowId || serverById.has(row.serverRowId)) continue
      row.serverRowId = null
      row.serverSortOrder = null
      row.hasLogs = false
    }
  }

  const details = errorDetails(error)
  const exerciseIds = new Set(stringList(details.exercise_ids))
  const dayIds = new Set([
    ...stringList(details.day_ids),
    ...stringList(details.day_id),
  ])
  const restoreExercise = error.code === 'EXERCISE_HISTORY_IMMUTABLE'
  const restoreDays = error.code === 'DAY_HISTORY_IMMUTABLE'
  // server-wins scope comes strictly from 409 details; when details are missing or
  // unparseable the scope must NOT widen to the whole plan — the newly-frozen check
  // below (existing?.hasLogs skip) is then the only selector.
  const hasScope = restoreExercise ? exerciseIds.size > 0 : dayIds.size > 0

  if (restoreExercise || restoreDays) {
    for (const freshDay of fresh.days) {
      if (restoreDays && hasScope && !dayIds.has(freshDay.id)) continue
      const localDay = dayAt(merged, freshDay.week_number, freshDay.day_of_week - 1)
      if (!localDay) continue
      for (const freshExercise of [...freshDay.exercises].sort((a, b) => a.sort_order - b.sort_order)) {
        if (!(freshExercise.has_logs ?? false)) continue
        if (restoreExercise && hasScope && !exerciseIds.has(freshExercise.id)) continue
        if (previouslyLocked.has(freshExercise.id)) continue
        const index = localDay.rows.findIndex((row) => row.serverRowId === freshExercise.id)
        const existing = index >= 0 ? localDay.rows[index] : undefined
        const restored = serverToRow(freshExercise, existing, options.catalog)
        restored.hasLogs = true
        restored.conflictMessage = S.editor.loggedRowRestored
        if (index >= 0) localDay.rows[index] = restored
        else {
          const insertAt = localDay.rows.findIndex((row) => (row.serverSortOrder ?? Number.MAX_SAFE_INTEGER) > freshExercise.sort_order)
          localDay.rows.splice(insertAt < 0 ? localDay.rows.length : insertAt, 0, restored)
        }
        localDay.rest = false
      }
    }
  }

  const topMessage = planOverlapMessage(error) ?? (error.code === 'PLAN_HISTORY_IMMUTABLE'
    ? S.editor.calendarHasLogs
    : null)
  return new ReconcileConflict(error.code, syncPlanScheduleToWeeks(merged, fresh), topMessage)
}

/** Per-day save progress. */
export type SaveProgress = (done: number, total: number) => void

/** Change a draft's duration. When shrinking, server days outside the new
 * range are deleted before plan_weeks is patched, matching import reconcile's
 * check-safe ordering. Published/paused/completed plans never enter this flow. */
export async function resizeServerPlanWeeks(planId: string, planWeeks: number): Promise<ResizePlanResult> {
  const server: PlanWithChildren = await getPlan(planId)
  if (server.status !== 'draft') throw new ApiException(409, 'PLAN_NOT_DRAFT')
  const removed = server.days.filter((day) => day.week_number > planWeeks)
  for (const day of removed) await deleteDay(day.id)
  await patchPlan(planId, { plan_weeks: planWeeks })
  return {
    deletedDays: removed.length,
    deletedExercises: removed.reduce((sum, day) => sum + day.exercises.length, 0),
  }
}

/** Imported dates/calendar fields are draft-only. Published plans never send plan_patch. */
export async function reconcileImportedPlan(
  planId: string, weeks: Week[], startDate: string, onProgress?: SaveProgress,
  options: ReconcileOptions = {},
): Promise<SaveResult> {
  const server: PlanWithChildren = await getPlan(planId)
  if (options.published || server.status === 'published') throw new ApiException(409, 'PUBLISHED_IMPORT_FORBIDDEN')
  const endDate = fmtISO(addDays(startDate, weeks.length * 7 - 1))
  // Frozen days must never enter a batch (the whole transaction would 409);
  // out-of-range days carrying logs go through the per-day endpoint instead,
  // keeping the pre-batch per-day server verdict semantics.
  const overrange = server.days.filter((day) => day.week_number > weeks.length)
  const dayFrozen = (day: PlanDayResponse) => day.exercises.some((exercise) => exercise.has_logs ?? false)
  for (const day of overrange.filter(dayFrozen)) await deleteDay(day.id)
  const result = await reconcileFromBaseline(planId, weeks, server, onProgress, options, {
    plan_patch: { plan_weeks: weeks.length, start_date: startDate, end_date: endDate },
    delete_day_ids: overrange.filter((day) => !dayFrozen(day)).map((day) => day.id),
  })
  return {
    ...result,
    planStartDate: startDate,
    planEndDate: endDate,
    planWeeks: weeks.length,
  }
}

interface DayWork {
  weekNumber: number
  dow: number
  day: DayCol | undefined
  original: PlanDayResponse | undefined
  entries: DesiredEntry[]
}

function validateMixedWork(work: DayWork, lockedMutationRows: string[]): void {
  const baseline = work.original?.exercises ?? []
  const claims = claimBaseline(work.entries, baseline)
  for (const entry of work.entries) {
    const claim = claims.get(entry.row.id)
    if (claim) bindClaim(entry.row, claim)
    if ((entry.row.hasLogs || (claim?.has_logs ?? false))
      && (!claim || canonDesiredOne(entry.desired) !== canonServerOne(claim))) {
      entry.row.conflictMessage = S.editor.loggedRowCannotChange
      lockedMutationRows.push(entry.row.id)
    }
  }
  const claimedIds = new Set([...claims.values()].map((exercise) => exercise.id))
  for (const baselineRow of baseline) {
    if ((baselineRow.has_logs ?? false) && !claimedIds.has(baselineRow.id)) lockedMutationRows.push(baselineRow.id)
  }
}

function planMixedWork(work: DayWork) {
  const baseline = work.original?.exercises ?? []
  const claims = claimBaseline(work.entries, baseline)
  const claimedIds = new Set([...claims.values()].map((exercise) => exercise.id))
  const changed = work.entries.filter((entry) => {
    const claim = claims.get(entry.row.id)
    return !!claim && !(claim.has_logs ?? false) && canonDesiredOne(entry.desired) !== canonServerOne(claim)
  })
  const additions = work.entries.filter((entry) => !claims.has(entry.row.id))
  const removals = baseline.filter((exercise) => !claimedIds.has(exercise.id) && !(exercise.has_logs ?? false))
  const changedIds = new Set(changed.map((entry) => claims.get(entry.row.id)!.id))
  const occupied = new Set(baseline
    .filter((exercise) => !changedIds.has(exercise.id) && !removals.some((removed) => removed.id === exercise.id))
    .map((exercise) => exercise.sort_order))
  const released = new Set(removals.map((exercise) => exercise.sort_order))
  for (const entry of additions) {
    const oldSlot = entry.row.serverSortOrder
    if (oldSlot != null && !occupied.has(oldSlot)) released.add(oldSlot)
  }
  const maxSort = baseline.reduce((max, exercise) => Math.max(max, exercise.sort_order), -1)
  let tail = maxSort + 1
  const assigned = new Map<string, number>()
  for (const entry of work.entries) {
    const claim = claims.get(entry.row.id)
    if (claim) assigned.set(entry.row.id, claim.sort_order)
  }
  const used = new Set(assigned.values())
  for (const entry of additions) {
    const requested = entry.row.serverSortOrder
    if (requested != null && released.has(requested) && !occupied.has(requested) && !used.has(requested)) {
      assigned.set(entry.row.id, requested)
      used.add(requested)
      tail = Math.max(tail, requested + 1)
    } else {
      while (used.has(tail)) tail++
      assigned.set(entry.row.id, tail)
      used.add(tail++)
    }
  }
  return { work, claims, changed, additions, removals, assigned, hasWrites: changed.length + additions.length + removals.length > 0 }
}

async function postExercise(dayId: string, entry: DesiredEntry, sortOrder: number): Promise<string> {
  const created = await createExercise(dayId, {
    row_key: entry.row.rowKey,
    exercise_id: entry.desired.exercise_id,
    is_main_lift: entry.desired.is_main_lift,
    sort_order: sortOrder,
    ...(entry.desired.target ? { target: entry.desired.target } : {}),
    notes: entry.desired.notes, tempo: entry.desired.tempo,
  })
  for (const set of entry.desired.sets) await createSet(created.id, set)
  return created.id
}

function workToBatchDay(work: DayWork): BatchPlanDayBody {
  return {
    week_number: work.weekNumber,
    day_of_week: work.dow + 1,
    sort_order: 0,
    exercises: work.entries.map((entry, sortOrder) => ({
      row_key: entry.row.rowKey,
      exercise_id: entry.desired.exercise_id,
      is_main_lift: entry.desired.is_main_lift,
      sort_order: sortOrder,
      ...(entry.desired.target ? { target: entry.desired.target } : {}),
      notes: entry.desired.notes, tempo: entry.desired.tempo,
      sets: entry.desired.sets.map((set) => ({
        ...referenceFields(set),
        set_number: set.set_number,
        target_reps: set.target_reps,
        target_reps_max: set.target_reps_max ?? null,
        ...(set.intensity_mode !== undefined ? { intensity_mode: set.intensity_mode } : {}),
        ...(set.target_value !== undefined ? { target_value: set.target_value } : {}),
        ...(set.load_mode !== undefined ? {
          load_mode: set.load_mode,
          target_pct: set.target_pct ?? null,
          ...(hasPctReference(set) ? { pct_anchor: set.pct_anchor ?? null } : {}),
          target_rpe: set.target_rpe ?? null,
          rir_target: set.rir_target ?? null,
          rpe_low: set.rpe_low ?? null,
          rpe_high: set.rpe_high ?? null,
          weight_low: set.weight_low ?? null,
          weight_high: set.weight_high ?? null,
          target_weight: set.target_weight ?? null,
          ...(set.top_set_drop_kg != null ? { top_set_drop_kg: set.top_set_drop_kg } : {}),
        } : {}),
        set_type: set.set_type,
        rest_seconds: set.rest_seconds ?? null,
        coach_note: set.coach_note ?? null,
      })),
    })),
  }
}

interface BatchPrelude {
  plan_patch?: BatchPlanDaysBody['plan_patch']
  delete_day_ids?: string[]
}

export async function reconcilePlan(
  planId: string, weeks: Week[], onProgress?: SaveProgress,
  options: ReconcileOptions = {},
): Promise<SaveResult> {
  const server: PlanWithChildren = await getPlan(planId)
  options.creationDraft?.check(server)
  // A pure extension is permitted even with history. Keep the start date out
  // of the request, and patch in the first batch before any new-week days.
  const extending = weeks.length > server.plan_weeks
  const historyLocked = options.published || server.status !== 'draft'
    || server.days.some(day => day.exercises.some(exercise => exercise.has_logs))
  const shrinking = !historyLocked && weeks.length < server.plan_weeks
  const planPatch = extending || shrinking ? {
    plan_weeks: weeks.length,
    end_date: fmtISO(addDays(server.start_date, weeks.length * 7 - 1)),
  } : undefined
  // Persisted locked calendars cannot shrink. Missing local weeks represent
  // undone content, so reconcile their empty shells against the live days too.
  const desiredWeeks = historyLocked && weeks.length < server.plan_weeks
    ? resizeWeeksForCount(weeks, server.plan_weeks, server.start_date) : weeks
  const result = await reconcileFromBaseline(planId, desiredWeeks, server, onProgress, options, {
    ...(planPatch ? { plan_patch: planPatch } : {}),
    // Draft undo removes the whole extension, including days absent locally.
    delete_day_ids: shrinking ? server.days.filter(day => day.week_number > weeks.length).map(day => day.id) : [],
  })
  // A retry may read an extension already committed by the previous attempt.
  // Return that acknowledged calendar even when this attempt needs no patch.
  return {
    ...result,
    planWeeks: planPatch?.plan_weeks ?? server.plan_weeks,
    planStartDate: server.start_date,
    planEndDate: planPatch?.end_date ?? server.end_date,
  }
}

// A missing badge alone can mean the athlete changed dates while the editor was open.
// Whole-day moves carry server row IDs across slots. Content copies drop those IDs.
function movedDateSlots(week: Week, baseline: ReadonlyMap<string, PlanDayResponse>, start: string): Set<number> {
  const origins = new Map<string, DayCol>()
  const cleared = new Set<DayCol>()
  for (const day of week.days) {
    const original = baseline.get(`${week.num}:${day.dow + 1}`)
    if (!original) continue
    for (const exercise of original.exercises) origins.set(exercise.id, day)
    const shifted = original.shifted_to_date && original.shifted_to_date !== fmtISO(planDayDate(start, week.num, day.dow))
    if (day.shiftBadge === null && (original.coach_date || shifted)) cleared.add(day)
  }

  const slots = new Set<number>()
  for (const target of week.days) for (const row of target.rows) {
    const source = row.serverRowId && origins.get(row.serverRowId)
    if (!source || source === target) continue
    // Swaps replace the marked slot. A vacated slot only gets a delete, so flag its destination.
    if (cleared.has(target)) slots.add(target.dow)
    if (cleared.has(source)) slots.add(source.rows.length || source.dayType ? source.dow : target.dow)
  }
  return slots
}

async function reconcileFromBaseline(
  planId: string, weeks: Week[], server: PlanWithChildren, onProgress: SaveProgress | undefined,
  options: ReconcileOptions, prelude: BatchPrelude = {},
): Promise<SaveResult> {
  const resultWeeks = prepareIdentities(weeks, server)
  const origByKey = new Map<string, PlanDayResponse>()
  for (const day of server.days) origByKey.set(`${day.week_number}:${day.day_of_week}`, day)

  let skippedRows = 0
  let degradedRows = 0
  const warmups: NonNullable<BatchPlanDaysBody['day_warmups']> = []
  const dayTypes: NonNullable<BatchPlanDaysBody['day_types']> = []
  const unlockedWorks: (DayWork & { resetDate: boolean })[] = []
  const mixedWorks: DayWork[] = []
  const lockedMutationRows: string[] = []

  for (const week of resultWeeks) {
    const resetSlots = movedDateSlots(week, origByKey, server.start_date)
    for (let dow = 0; dow < 7; dow++) {
      const day = week.days.find((candidate) => candidate.dow === dow)
      // Degrade needs BOTH signals to say draft: the caller's flag can be stale
      // (another device may have published since this page loaded), and the
      // fresh server status is the authority — never degrade into a live tree.
      const entries = desiredEntries(
        day, () => { skippedRows++ }, () => { degradedRows++ },
        day?.dayType === 'rest' || (!options.published && server.status === 'draft'),
      )
      const original = origByKey.get(`${week.num}:${dow + 1}`)
      // The web editor cannot edit a bound exercise's target. Keep concurrent
      // native edits, including a cleared target, while new rows own their copy.
      if (original) for (const { row, desired } of entries) {
        if (!row.serverRowId) continue
        const prior = original.exercises.find(ex => ex.id === row.serverRowId && ex.exercise_id === row.exerciseId)
        if (prior) {
          const target = planTarget(prior.target)
          row.planTarget = target
          if (target) desired.target = target
          else delete desired.target
        }
      }
      const desiredRest = day?.dayType === 'rest'
      const typeChanged = !!original && !!day?.dayType && (original.is_rest ?? false) !== desiredRest
      if ((typeChanged || (!original && desiredRest)) && !server.rest_days_enabled) throw new ReconciliationError('REST_DAYS_DISABLED')
      if (typeChanged && (original?.completed_at || original?.exercises.some(exercise => exercise.has_logs))) throw new ReconciliationError('DAY_HISTORY_IMMUTABLE')
      const mixed = !!original?.exercises.some((exercise) => exercise.has_logs ?? false)

      if (!mixed) {
        const originalCanon = original ? canonServer(original.exercises) : EMPTY
        const desiredCanon = entries.length ? canonDesired(entries.map((entry) => entry.desired)) : EMPTY
        const explicitEmpty = server.rest_days_enabled && !!day?.dayType && !entries.length
        // Hydration has already claimed server keys. Equal prescriptions may
        // still have traded places, changing which lift a later row points to.
        const keysMoved = original && [...original.exercises].sort((a,b) => a.sort_order - b.sort_order)
          .some((ex, i) => ex.row_key && ex.row_key !== entries[i]?.row.rowKey)
        const resetDate = resetSlots.has(dow)
        // Swapping identical prescriptions can still change the schedule.
        if (!keysMoved && originalCanon === desiredCanon && !(explicitEmpty && !original) && !resetDate) {
          const patch = warmupWrite(server, day?.warmupOverrides, original, day?.warmupBaseline)
          if (original && patch.warmup_overrides !== undefined) {
            warmups.push({ day_id: original.id, warmup_overrides: patch.warmup_overrides })
          }
          if (typeChanged) dayTypes.push({ day_id: original!.id, is_rest: desiredRest })
          if (original) {
            const claims = claimBaseline(entries, original.exercises)
            for (const entry of entries) {
              const claim = claims.get(entry.row.id)
              if (claim) {
                bindClaim(entry.row, claim)
                rememberServerSets(entry.row, claim)
              }
            }
          }
          continue
        }
        unlockedWorks.push({ weekNumber: week.num, dow, day, original, entries, resetDate })
        continue
      }

      const work = { weekNumber: week.num, dow, day, original, entries }
      validateMixedWork(work, lockedMutationRows)
      mixedWorks.push(work)
    }
  }

  if (lockedMutationRows.length > 0) {
    throw new LockedRowMutationError([...new Set(lockedMutationRows)], syncPlanScheduleToWeeks(resultWeeks, server))
  }

  // Decide mixed-day CRUD and slots before writing so progress is stable.
  let mixedPlans = mixedWorks.map(planMixedWork)

  const upsertWorks = unlockedWorks.filter(work => work.entries.length > 0 || !!work.day?.dayType)
  const upsertDays = upsertWorks.map(work => ({
    ...workToBatchDay(work),
    ...warmupWrite(server, work.day?.warmupOverrides, work.original, work.day?.warmupBaseline),
    ...(work.resetDate ? { reset_date: true } : {}),
    ...(server.rest_days_enabled ? { is_rest: work.day?.dayType === 'rest' } : {}),
  }))
  if (!server.rest_days_enabled && unlockedWorks.some(work => work.original?.is_rest)) throw new ReconciliationError('REST_DAYS_DISABLED')
  // Every changed unlocked day with a server original is delete+recreate —
  // batch upsert_days is pure INSERT, so leaving the old day would duplicate
  // it. Cleared days delete without a matching upsert. (spec 009 §3)
  const deleteDayIds = [...new Set([
    ...(prelude.delete_day_ids ?? []),
    ...unlockedWorks.filter((work) => work.original).map((work) => work.original!.id),
  ])]
  // Date transfer requires same-slot delete and insert in one request. Only defer
  // later replacements, keeping standalone deletes and the original order in batch one.
  const deleteChunk = new Map<string, number>()
  for (let i = CHUNK_DAYS; i < upsertWorks.length; i++) {
    const original = upsertWorks[i].original
    if (original) deleteChunk.set(original.id, Math.floor(i / CHUNK_DAYS))
  }
  const hasBatchPrelude = prelude.plan_patch !== undefined || deleteDayIds.length > 0 || dayTypes.length > 0
  const batchChunks: BatchPlanDaysBody[] = []
  for (let offset = 0; offset < Math.max(upsertDays.length, dayTypes.length, warmups.length); offset += CHUNK_DAYS) {
    batchChunks.push({
      ...(offset === 0 && prelude.plan_patch ? { plan_patch: prelude.plan_patch } : {}),
      ...(offset < warmups.length ? { day_warmups: warmups.slice(offset, offset + CHUNK_DAYS) } : {}),
      ...(offset < dayTypes.length ? { day_types: dayTypes.slice(offset, offset + CHUNK_DAYS) } : {}),
      delete_day_ids: deleteDayIds.filter(id => (deleteChunk.get(id) ?? 0) === batchChunks.length),
      upsert_days: upsertDays.slice(offset, offset + CHUNK_DAYS),
    })
  }
  if (batchChunks.length === 0 && hasBatchPrelude) {
    batchChunks.push({
      ...(prelude.plan_patch ? { plan_patch: prelude.plan_patch } : {}),
      ...(dayTypes.length ? { day_types: dayTypes } : {}),
      delete_day_ids: deleteDayIds,
      upsert_days: [],
    })
  }

  if (options.creationDraft && mixedPlans.some(plan => plan.hasWrites)) throw new ApiException(409, 'PLAN_NOT_DRAFT')
  let mixedWriteCount = mixedPlans.filter((plan) => plan.hasWrites).length
  const progressTotal = batchChunks.length + mixedWriteCount
  let done = 0
  let liveBaseline = server

  try {
    // Pure unlocked days are atomically upserted/deleted in bounded sequential chunks.
    for (const body of batchChunks) {
      liveBaseline = options.creationDraft ? await options.creationDraft.write(body) : await batchDays(planId, body)
      onProgress?.(++done, progressTotal)
    }

    // The final batch response is the new live tree and therefore the identity baseline.
    const liveByKey = new Map(liveBaseline.days.map((day) => [`${day.week_number}:${day.day_of_week}`, day]))
    for (const work of unlockedWorks) {
      for (const row of work.day?.rows ?? []) {
        row.serverRowId = null
        row.serverSortOrder = null
        row.hasLogs = false
      }
      const saved = liveByKey.get(`${work.weekNumber}:${work.dow + 1}`)
      if (saved) {
        const claims = claimBaseline(work.entries, saved.exercises)
        for (const entry of work.entries) {
          const claim = claims.get(entry.row.id)
          if (claim) {
            bindClaim(entry.row, claim)
            rememberServerSets(entry.row, claim)
          }
          entry.row.conflictMessage = null
        }
      }
    }

    // Batch returns the complete GET-shaped tree. Use the last chunk's tree as the
    // baseline for the row-level route that follows, including a second lock check.
    if (batchChunks.length > 0) {
      const refreshedLockedRows: string[] = []
      for (const work of mixedWorks) {
        work.original = liveByKey.get(`${work.weekNumber}:${work.dow + 1}`) ?? work.original
        validateMixedWork(work, refreshedLockedRows)
      }
      if (refreshedLockedRows.length > 0) {
        throw new LockedRowMutationError([...new Set(refreshedLockedRows)], syncPlanScheduleToWeeks(resultWeeks, liveBaseline))
      }
      mixedPlans = mixedWorks.map(planMixedWork)
      mixedWriteCount = mixedPlans.filter((plan) => plan.hasWrites).length
    }

    // Mixed days: all exercise DELETEs settle before any POST for that day.
    for (const plan of mixedPlans) {
      const { work, claims, changed, additions, removals, assigned } = plan
      if (!plan.hasWrites) continue
      for (const entry of changed) await deleteExercise(claims.get(entry.row.id)!.id)
      for (const exercise of removals) await deleteExercise(exercise.id)
      const toCreate = [...changed, ...additions]
        .sort((a, b) => assigned.get(a.row.id)! - assigned.get(b.row.id)!)
      for (const entry of toCreate) {
        const sortOrder = assigned.get(entry.row.id)!
        const id = await postExercise(work.original!.id, entry, sortOrder)
        entry.row.serverRowId = id
        entry.row.serverSortOrder = sortOrder
        entry.row.hasLogs = false
        entry.row.conflictMessage = null
        rememberDesiredSets(entry.row, entry.desired.sets)
      }
      for (const entry of work.entries) {
        const claim = claims.get(entry.row.id)
        if (claim && !changed.includes(entry)) {
          bindClaim(entry.row, claim)
          rememberServerSets(entry.row, claim)
        }
      }
      if (work.day) {
        const assignedRows = new Map(work.entries.map((entry) => [entry.row.id, assigned.get(entry.row.id)!]))
        work.day.rows.sort((a, b) => {
          const aOrder = assignedRows.get(a.id) ?? Number.MAX_SAFE_INTEGER
          const bOrder = assignedRows.get(b.id) ?? Number.MAX_SAFE_INTEGER
          return aOrder - bOrder
        })
      }
      onProgress?.(++done, progressTotal)
    }
  } catch (error) {
    if (error instanceof ApiException && error.status === 409 && !requiresEditorUpdate(error.code)) {
      const fresh = await getPlan(planId).catch(refreshError => {
        // A failed refresh must not hide the actionable overlap response.
        throw planOverlapMessage(error) ? error : refreshError
      })
      throw merge409(weeks, fresh, error, options)
    }
    throw error
  }

  for (const week of resultWeeks) for (const day of week.days) day.releasedSortOrders = []

  return {
    changedDays: new Set([...warmups, ...dayTypes].map(item => item.day_id)).size + unlockedWorks.length + mixedWriteCount, skippedRows, degradedRows,
    weeks: syncPlanScheduleToWeeks(resultWeeks, liveBaseline, true),
  }
}

// New import items have no server baseline, locks, deletions or warmup overrides.
export function importBatchDays(weeks: Week[]): BatchPlanDayBody[] {
  return weeks.flatMap(week => week.days.flatMap(day => {
    const entries = desiredEntries(day, () => {}, () => {}, true)
    return entries.length ? [workToBatchDay({ weekNumber: week.num, dow: day.dow, day, original: undefined, entries })] : []
  }))
}
