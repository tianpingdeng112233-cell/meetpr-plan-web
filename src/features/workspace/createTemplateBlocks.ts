import { ApiException } from '../../api/client'
import { planTemplates } from '../../api/planTemplates'
import { CreationDraft, DraftChanged } from '../plan-editor/creationDraft'
import { getPendingRevision, putPendingRevision } from '../../api/pendingRevision'
import { createDraftMirror, editorMirrorContent, needsReviewMirror, type DraftMirror } from '../plan-editor/draftMirror'
import { resizeWeeksForCount, type Catalog } from '../plan-editor/mapping'
import { saveBlockPlan } from '../plan-editor/saveBlockPlan'
import { saveBlockWeekdays } from './blockPlanSettings'
import { createPlan, createPlanGroup, getPlan, getStudentPlans, type GroupBlock } from '../../api/plans'
import type { PlanWithChildren, PlanResponse, PlanTemplateSummary, PlanTemplate } from '../../api/types'
import { placeTemplate, templateTrainingDays } from '../plan-editor/planTemplates'

export interface TemplateBlocks {
  name: string
  blocks: GroupBlock[]
  rows: { weekdays: number[]; template?: PlanTemplate; weekdaysSaved?: boolean; snapshot?: DraftMirror; guard?: CreationDraft }[]
  drafts?: PlanResponse[]
}

export class TemplateReadError extends Error {}

export async function prepareBlocks(name: string, blocks: GroupBlock[], rows: {
  weekdays: number[]; template?: PlanTemplateSummary
}[]): Promise<TemplateBlocks> {
  const loaded = new Map<string, PlanTemplate>()
  try {
    for (const {template} of rows) {
      if (!template || loaded.has(template.id)) continue
      const detail = await planTemplates.get(template.id)
      // A concurrent weekday edit invalidates the dates confirmed in the dialog.
      if (JSON.stringify(templateTrainingDays(detail.content)) !== JSON.stringify(template.training_days)) {
        throw new TemplateReadError()
      }
      loaded.set(template.id,detail)
    }
  } catch { throw new TemplateReadError() }
  return {name, blocks, rows:rows.map(({weekdays,template}) => ({weekdays,template:template && loaded.get(template.id)}))}
}

export class UnconfirmedCreation extends Error {}

async function recoverCreation(job: TemplateBlocks, student: string, previous: Set<string>) {
  const added = (await getStudentPlans(student)).filter(p => !previous.has(p.id) && p.trainee_id === student)
  const matches = job.blocks.map(block => {
    const candidates = added.filter(p => p.name === block.name && p.start_date === block.start_date
      && p.plan_weeks === block.plan_weeks && p.status === 'draft')
    if (candidates.length !== 1) throw new UnconfirmedCreation()
    return candidates[0]
  })
  // Verify the entire group before touching even its first member.
  for (const [i,plan] of matches.entries()) {
    const group = plan.group
    if (matches.length === 1 ? !!group : !group || group.id !== matches[0].group?.id
      || group.size !== matches.length || group.position !== i+1 || group.name !== job.name) {
      throw new UnconfirmedCreation()
    }
    const full = await getPlan(plan.id)
    new CreationDraft(plan).check(full)
    if (full.days.length || plan.pending_revision_saved_at) throw new UnconfirmedCreation()
  }
  return matches
}

function templateWeeks(block: GroupBlock, template: PlanTemplate, catalog: Catalog) {
  const content = {weeks:template.content.weeks.slice(0,block.plan_weeks)}
  const weeks = resizeWeeksForCount([],block.plan_weeks,block.start_date)
  const placed = placeTemplate(content,weeks,1,{startDate:block.start_date,rowPrefix:'new',catalog})
  if (!placed.allowed) throw new Error('TEMPLATE_PLACEMENT_FAILED')
  const last = placed.weeks[content.weeks.length-1]
  for (const week of placed.weeks.slice(content.weeks.length)) {
    for (const day of week.days) {
      if (!last.days[day.dow].rest) {
        day.rest = false
        day.dayType = 'training'
      }
    }
  }
  return placed.weeks
}

// This object lives for one open dialog. Acknowledged writes are checkpoints:
// retrying a snapshot must not replay the plan creation or the tree write.
export async function saveTemplateBlocks(job: TemplateBlocks, trainee_id: string, catalog: Catalog, previous: Set<string>,
  prepareBlank: (id: string, weekdays:number[], guard:CreationDraft) => Promise<PlanWithChildren>,
  created: (drafts: PlanResponse[]) => void) {
  const {name,blocks,rows} = job
  if (!job.drafts) {
    try {
      job.drafts = blocks.length === 1
        ? [await createPlan({trainee_id,...blocks[0],kind:'regular',source:'coach'})]
        : (await createPlanGroup({trainee_id,name,plans:blocks})).plans.sort((a,b) => a.start_date.localeCompare(b.start_date))
    } catch (reason) {
      if (reason instanceof ApiException && reason.status >= 400 && reason.status < 500) throw reason
      try { job.drafts = await recoverCreation(job,trainee_id,previous) }
      catch { throw new UnconfirmedCreation() }
    }
    created(job.drafts)
  }
  const drafts = job.drafts
  const pending: string[] = []
  for (const [i,draft] of drafts.entries()) {
    const row = rows[i]
    if (row.weekdaysSaved !== undefined) continue
    const guard = row.guard ??= new CreationDraft(draft)
    try {
      if (!row.snapshot) {
        if (row.template) {
          const weeks = templateWeeks(blocks[i],row.template,catalog)
          const result = await saveBlockPlan(draft.id,weeks,undefined,{catalog,published:false,creationDraft:guard})
          if (needsReviewMirror(result.weeks)) {
            row.snapshot = createDraftMirror(draft.id,editorMirrorContent(result.weeks,draft.start_date))
          }
        } else {
          const full = await prepareBlank(draft.id,row.weekdays,guard)
          if (full.rest_days_enabled && !full.days.length) throw new Error('EMPTY_DRAFT')
        }
      }
      if (row.snapshot) {
        const existing = await getPendingRevision(draft.id)
        if (existing && existing.content_hash !== row.snapshot.contentHash) throw new DraftChanged()
        guard.check(await getPlan(draft.id),!!existing)
        if (!existing) await putPendingRevision(draft.id,row.snapshot)
        row.snapshot = undefined
      }
      row.weekdaysSaved = saveBlockWeekdays(draft.id,row.weekdays)
    } catch (error) {
      if (error instanceof DraftChanged || (error instanceof ApiException && error.status === 409)) throw new DraftChanged()
      pending.push(`${i+1}. ${draft.name}`)
    }
  }
  if (pending.length) throw new UnfinishedBlocks(pending.join('、'))
  return getPlan(drafts[0].id)
}

export class UnfinishedBlocks extends Error {}
