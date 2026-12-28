import { ApiException } from '../../api/client'
import { batchDays, getPlan } from '../../api/plans'
import type { BatchPlanDaysBody, PlanResponse } from '../../api/types'
import { loadDraftMirror } from './draftMirror'

export class DraftChanged extends Error {}

// Only a successful response to our own batch can advance this checkpoint.
// A GET after an interrupted write might already contain another window's edits.
export class CreationDraft {
  private updatedAt: string
  constructor(private readonly draft: PlanResponse) {
    this.updatedAt = draft.updated_at
  }

  check(plan: PlanResponse, allowSnapshot = false) {
    if (plan.id !== this.draft.id || plan.status !== 'draft' || !this.updatedAt
      || plan.updated_at !== this.updatedAt || (!allowSnapshot && plan.pending_revision_saved_at)
      || loadDraftMirror(plan.id)) throw new DraftChanged()
  }

  async write(body: BatchPlanDaysBody) {
    const id = this.draft.id
    this.check(await getPlan(id))
    try {
      const saved = await batchDays(id, {...body, expected_updated_at:this.updatedAt})
      this.updatedAt = saved.updated_at
      this.check(saved)
      return saved
    } catch (error) {
      if (error instanceof ApiException && error.status === 409) throw new DraftChanged()
      throw error
    }
  }
}
