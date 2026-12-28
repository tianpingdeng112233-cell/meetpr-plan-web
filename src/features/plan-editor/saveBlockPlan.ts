import { ApiException } from '../../api/client'
import { batchDays, getPlan } from '../../api/plans'
import type { BatchPlanDayBody, PlanWithChildren } from '../../api/types'
import { warmupWrite } from './warmups'
import { syncPlanScheduleToWeeks } from './mapping'
import { reconcilePlan, type ReconcileOptions, type SaveProgress, type SaveResult } from './reconcile'
import type { Week } from './types'

export interface BlockSaveOptions extends ReconcileOptions {
  /** IDs explicitly removed with Delete / Delete day in this editor session. */
  deletedDayIds?: readonly string[]
}

/** Keep reconciliation unchanged: it owns prescriptions, while this adapter persists
 * explicit empty day cards through the same batch endpoint after reconciliation.
 * A fresh version check prevents an empty-card write from racing another editor.
 */
export async function saveBlockPlan(planId: string, weeks: Week[], onProgress?: SaveProgress, options: BlockSaveOptions = {}): Promise<SaveResult> {
  const hasEmptyCard = weeks.some(week => week.days.some(day => !day.rows.length && !day.rest))
  if (hasEmptyCard) {
    const fresh = await getPlan(planId)
    options.creationDraft?.check(fresh)
    // The page may still show draft after another client has published it.
    if (!options.published && fresh.status === 'published') throw new ApiException(409, 'PLAN_NOT_DRAFT')
    // An older server would deliver empty training days to the student; refuse before any write.
    if (fresh.status === 'published' && !fresh.partial_plan_publication_enabled) throw new ApiException(409, 'PARTIAL_PUBLICATION_UNAVAILABLE')
  }
  const result = await reconcilePlan(planId, weeks, onProgress, options)
  const hasSavedEmptyCard = result.weeks.some(week => week.days.some(day => !day.rows.length && day.serverDayId))
  if (!hasEmptyCard && !hasSavedEmptyCard && !options.deletedDayIds?.length) return result
  const server = await getPlan(planId)
  options.creationDraft?.check(server)
  if (hasEmptyCard && !options.published && server.status === 'published') throw new ApiException(409, 'PLAN_NOT_DRAFT')
  const upsertDays: BatchPlanDayBody[] = []
  for (const week of weeks) for (const day of week.days) {
    // A retained server identity can belong to a moved-away day; only an
    // explicit empty card requests creation at an otherwise missing slot.
    if (day.rows.length || day.rest) continue
    if (!server.days.some(saved => saved.week_number === week.num && saved.day_of_week === day.dow + 1)) {
      upsertDays.push({ ...warmupWrite(server, day.warmupOverrides), week_number: week.num, day_of_week: day.dow + 1, sort_order: day.dow, exercises: [] })
    }
  }
  const explicitDeletes = new Set(options.deletedDayIds)
  const deleteDayIds = server.days.filter(saved => explicitDeletes.has(saved.id)
    && !saved.completed_at && saved.exercises.length === 0).map(day => day.id)
  if (!upsertDays.length && !deleteDayIds.length) return { ...result, weeks: syncEmptyCards(result.weeks, server) }
  let live = server
  // Match the existing backend's bounded batch size. Each retry re-reads the tree.
  for (let offset = 0; offset < Math.max(1, upsertDays.length); offset += 100) {
    const body = {
      expected_updated_at: live.updated_at,
      delete_day_ids: offset === 0 ? deleteDayIds : [],
      upsert_days: upsertDays.slice(offset, offset + 100),
    }
    live = options.creationDraft ? await options.creationDraft.write(body) : await batchDays(planId, body)
  }
  return { ...result, changedDays: result.changedDays + upsertDays.length + deleteDayIds.length,
    weeks: syncEmptyCards(result.weeks, live) }
}

// A retained server placeholder stays editable at its original calendar position.
function syncEmptyCards(weeks: Week[], server: PlanWithChildren): Week[] {
  const emptyIds = new Set(server.days.filter(day => day.exercises.length === 0 && !day.is_rest).map(day => day.id))
  return syncPlanScheduleToWeeks(weeks, server, true).map(week => ({ ...week,
    days: week.days.map(day => day.serverDayId && emptyIds.has(day.serverDayId) ? { ...day, rest: false } : day),
  }))
}
