import type { ImportItem } from '../../../../api/batchImports'
import type { Job } from './queue'
import { planEndISO } from '../../components/PlanCalendarControls'
import { ownerKey, orderedParts, fileOrder, type Owner } from './model'
import { review, type Part } from './plan'
import type { ImportSheet } from '../sheets'

export interface Row {
  id: string
  name: string
  filename: string
  fileId?: string
  bound?: boolean
  start: string
  weeks: number
  estimated: boolean
  state: 'queued' | 'reading' | 'questions' | 'date' | 'failed' | 'history' | 'draft' | 'duplicate' | 'empty'
  error?: string
  pending: number
  overlap?: string
  duplicate?: string
  item?: ImportItem
  part?: Part
  detail?: ReturnType<typeof review>
}
export function cycleCount(rows: Row[]) {
  return rows.filter((r) => {
    if (r.item) return true
    // A duplicate only adds a plan after the optional second import succeeds.
    if (!r.part || r.state === 'empty') return false
    return r.detail?.exercises.length || r.detail?.questions.length
  }).length
}
export interface Group extends Owner {
  key: string
  rows: Row[]
  pending: number
  unbound: boolean
  total: number
  dates: ReturnType<typeof datesFor>
}
export interface Origin {
  order: number
  filename: string
  fileId: string
}
function datesFor(rows: Row[]) {
  if (rows.some((r) => r.state === 'queued' || r.state === 'reading' || (!r.start && r.state === 'questions')))
    return []
  return orderedParts(
    rows.flatMap((r) =>
      !r.start && r.detail && r.state === 'date'
        ? [
            {
              id: r.id,
              fileId: r.fileId,
              name: r.name,
              filename: r.filename,
              weeks: r.weeks,
              days: r.detail.days,
              count: r.detail.count,
            },
          ]
        : [],
    ),
  )
}
export function status(p: Part, r: ReturnType<typeof review> | undefined, fileError?: string): Row['state'] {
  if (p.duplicate) return 'duplicate'
  if (!r) return fileError ? 'failed' : 'reading'
  if (p.error) return 'failed'
  if (p.retries?.length || p.results.length < p.indexes.length) return 'reading'
  if (!r.exercises.length && !r.questions.length && r.recovery.every((q) => q.decision || q.reason === 'EMPTY_WEEK'))
    return 'empty'
  if (r.pending) return 'questions'
  if (!r.start) return 'date'
  return r.exercises.length ? 'reading' : 'empty'
}
export function groupRows(
  jobs: Job[],
  items: ImportItem[],
  origins: Map<string, Origin>,
  sources: Map<string, ImportSheet[]>,
  running: Set<string>,
  hidden = new Set<string>(),
) {
  const groups = new Map<string, Group>()
  const order = new Map<string, number>()
  function append(owner: Owner, row: Row, origin: Origin) {
    if (hidden.has(row.id) || hidden.has(origin.fileId)) return
    const key = ownerKey(owner)
    if (!groups.has(key))
      groups.set(key, {
        student_label: owner.student_label,
        trainee_id: owner.trainee_id,
        key,
        rows: [],
        pending: 0,
        unbound: !owner.trainee_id,
        total: 0,
        dates: [],
      })
    row.bound = !!owner.trainee_id
    row.fileId = origin.fileId
    groups.get(key)!.rows.push(row)
    order.set(row.id, origin.order)
  }
  for (const j of jobs) {
    const base = { filename: j.filename, estimated: false, pending: 0, start: '', weeks: 0 }
    if (!j.parts)
      append(
        j,
        {
          ...base,
          id: j.id,
          name: j.filename,
          error: j.error,
          state: j.error ? 'failed' : running.has(j.id) ? 'reading' : 'queued',
        },
        j,
      )
    for (const entry of j.prepared ?? []) {
      const { body, duplicate } = entry
      append(
        j,
        {
          ...base,
          id: body.client_key,
          name: body.name,
          start: body.start_date,
          weeks: body.plan_weeks,
          estimated: body.date_estimated,
          state: duplicate ? 'duplicate' : entry.error ? 'failed' : 'reading',
          error: entry.error,
          duplicate: duplicate && (origins.get(duplicate.client_key)?.filename || duplicate.name),
        },
        j,
      )
    }
    for (const p of j.parts ?? []) {
      const sheets = sources.get(j.id)
      const detail = sheets && review(p, sheets)
      const state = status(p, detail, j.error)
      const duplicate = p.duplicate && (origins.get(p.duplicate.client_key)?.filename || p.duplicate.name)
      append(
        j,
        {
          ...base,
          id: p.id,
          name: p.name,
          part: p,
          detail,
          duplicate,
          state,
          error: p.error || j.error,
          pending: detail?.pending ?? 0,
          start: detail?.start ?? p.duplicate?.start_date ?? '',
          weeks: detail?.weeks ?? p.duplicate?.plan_weeks ?? p.indexes.length,
          estimated: !!p.schedule?.estimated,
        },
        j,
      )
    }
  }
  for (const item of items) {
    const id = item.client_key
    const origin = origins.get(id) ?? { order: Date.parse(item.created_at), filename: '', fileId: id }
    append(
      item,
      {
        id,
        item,
        name: item.name,
        filename: origin.filename,
        start: item.start_date,
        weeks: item.plan_weeks,
        estimated: item.date_estimated,
        state: item.ended ? 'history' : 'draft',
        pending: 0,
      },
      origin,
    )
  }
  const first = (g: Group) => Math.min(...g.rows.map((r) => order.get(r.id)!))
  for (const group of groups.values()) {
    const rows = group.rows
    group.dates = datesFor(rows)
    group.total = cycleCount(rows)
    group.pending =
      Number(!!group.dates.length) +
      rows.reduce(
        (n, r) => n + (r.state === 'questions' ? r.pending : Number(['failed', 'empty'].includes(r.state))),
        0,
      )
    const complete = rows.every((r) => r.start && !['queued', 'reading', 'date'].includes(r.state))
    rows.sort((a, b) => (complete ? a.start.localeCompare(b.start) : fileOrder(a.filename, b.filename)))
    // One example per row suffices. Avoid rechecking all pairs on every checkpoint.
    const plans = rows.filter((r) => r.item)
    if (!complete) plans.sort((a, b) => a.start.localeCompare(b.start))
    let furthest: Row | undefined
    let end = ''
    for (const row of plans) {
      if (furthest && row.start <= end) {
        row.overlap = furthest.name
        furthest.overlap ??= row.name
      }
      const until = planEndISO(row.start, row.weeks)
      if (until > end) {
        furthest = row
        end = until
      }
    }
  }
  return [...groups.values()].sort((a, b) => first(a) - first(b))
}
