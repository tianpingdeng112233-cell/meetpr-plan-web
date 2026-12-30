import { localDate } from './serviceTerm'
import { w } from '../../i18n/strings-wall'
import type { MeetPrompt } from '../../api/overviewAlerts'
import type { CoachBindRequest } from '../../api/types'
import type { RosterDataByStudent } from './rosterOverview'
import type { CoachStudent, DaySkip, PlanResponse, PlanWithChildren } from '../../api/types'
import { isoDate, planDayDate } from '../plan-editor/mapping'

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000
export function priority(
  plans: readonly Pick<PlanResponse, 'status' | 'end_date' | 'imported_history'>[] | undefined,
  term: string | null | undefined,
  today: string,
) {
  const last = plans
    ?.filter((p) => !p.imported_history && (p.status === 'published' || p.status === 'completed'))
    .map((p) => p.end_date)
    .sort()
    .at(-1)
  const remaining = last ? daysBetween(today, last) : Infinity
  if (plans && !last) return { kind: 'new', rank: 0, value: 0, last } as const
  if (remaining <= 7) return { kind: 'gap', rank: 1, value: remaining, last } as const
  if (!term) return { kind: 'missing', rank: 3, value: 0, last } as const
  const service = daysBetween(today, term)
  if (service <= 7) return { kind: 'service', rank: 2, value: service, last } as const
  return { kind: 'normal', rank: 4, value: remaining, last } as const
}
/** The draft that arranging this student should continue; undefined means start a new block. */
export function draftToOpen(
  plans: readonly Pick<PlanResponse, 'id' | 'status' | 'start_date' | 'end_date' | 'imported_history'>[] | undefined,
  today: string,
) {
  const lastPublished = plans
    ?.filter((p) => p.status === 'published')
    .map((p) => p.end_date)
    .sort()
    .at(-1)
  // An old draft behind the published block is a leftover, not the next block.
  const drafts = (plans ?? [])
    .filter((p) => p.status === 'draft' && !p.imported_history && (!lastPublished || p.end_date > lastPublished))
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
  return drafts.find((p) => p.end_date >= today) ?? drafts.at(-1)
}
export function trainingDays(plan: PlanWithChildren) {
  return plan.days
    .filter((d) => !d.is_placeholder && !d.is_rest)
    .map((day) => ({
      day,
      date: day.shifted_to_date ?? isoDate(planDayDate(plan.start_date, day.week_number, day.day_of_week - 1)),
    }))
}
export function weekCells(plan: PlanWithChildren, today: string, skips?: ReadonlyMap<string, DaySkip>) {
  const monday = Date.parse(today) - ((new Date(today).getUTCDay() + 6) % 7) * 86400000
  // The workspace can have newer decisions than the cached plan. Keep original D numbers in trainingDays.
  const days = trainingDays(plan).filter(({ day }) =>
    (skips ? skips.get(day.id) : day.skip)?.status !== 'approved',
  )
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday + i * 86400000).toISOString().slice(0, 10)
    const day = days.find((d) => d.date === date)?.day
    const state = !day
      ? 'rest'
      : day.completed_at
        ? 'done'
        : date < today
          ? 'miss'
          : date === today
            ? 'due'
            : 'plan'
    return { date, day, state } as const
  })
}

export function wallModel(
  students: CoachStudent[],
  plans: Record<string, PlanResponse[]>,
  data: RosterDataByStudent,
  today: string,
  acceptedId?: string,
) {
  const rows = students
    .map((student) => {
      const profile = data[student.id]?.profile
      const status = priority(
        plans[student.id] ?? (student.id === acceptedId ? [] : undefined),
        student.service_until,
        today,
      )
      return {
        student,
        status,
        name: student.alias || student.display_name,
        meet: profile?.is_competing ? profile.competition_date : null,
        section:
          student.bond_status === 'ended'
            ? ('ended' as const)
            : status.kind === 'normal'
              ? ('normal' as const)
              : ('attention' as const),
      }
    })
    .sort(
      (a, b) =>
        Number(b.student.id === acceptedId) - Number(a.student.id === acceptedId) ||
        a.status.rank - b.status.rank ||
        (a.section === 'normal' && b.section === 'normal'
          ? (data[a.student.id]?.currentPlan?.end_date ?? a.status.last ?? '9999').localeCompare(
              data[b.student.id]?.currentPlan?.end_date ?? b.status.last ?? '9999',
            )
          : a.status.value - b.status.value),
    )
  const active = rows.filter((r) => r.section !== 'ended'),
    stable = active.length >= 3
  const meets = new Map<string, { id: string; name: string }[]>()
  for (const r of active)
    if (r.meet) {
      const list = meets.get(r.meet) ?? []
      list.push({ id: r.student.id, name: r.name })
      meets.set(r.meet, list)
    }
  return { rows, active, stable, meets }
}

export function relativeDay(date: string, today: string) {
  const days = daysBetween(date, today)
  return days <= 0 ? w('dayToday') : days === 1 ? w('yesterday') : w('ago', days)
}
export function cycleTag(plan?: Pick<PlanResponse, 'name' | 'group'> | null) {
  return plan ? `${plan.name} ${plan.group?.position ?? 1}/${plan.group?.size ?? 1}` : ''
}
export const categories = ['request', 'schedule', 'term', 'result', 'missing'] as const
export type Category = (typeof categories)[number]
export type WallRow = ReturnType<typeof wallModel>['active'][number]
export interface TodoRow {
  id: string
  name: string
  reason: string
  tone?: 'org' | 'red'
  prompt?: MeetPrompt
  last?: string
}
export function todoModel(rows: WallRow[], requests: CoachBindRequest[], prompts: MeetPrompt[], today: string) {
  const schedule: TodoRow[] = [],
    term: TodoRow[] = [],
    missing: TodoRow[] = []
  for (const { student, name, status } of rows) {
    const base = { id: student.id, name }
    if (status.kind === 'new' || status.kind === 'gap') {
      const n = status.value
      schedule.push({
        ...base,
        last: status.last,
        tone: 'org',
        reason:
          status.kind === 'new' ? w('noPlan') : n > 0 ? w('remaining', n) : n < 0 ? w('endedAgo', -n) : w('ending'),
      })
    }
    if (!student.service_until) missing.push({ ...base, reason: '' })
    else {
      const n = daysBetween(today, student.service_until)
      if (n <= 7)
        term.push({
          ...base,
          tone: n <= 0 ? 'red' : 'org',
          reason: n < 0 ? w('overdue', -n) : n === 0 ? w('expires') : w('remaining', n),
        })
    }
  }
  const byId = new Map(rows.map((row) => [row.student.id, row]))
  term.sort((a, b) => byId.get(a.id)!.student.service_until!.localeCompare(byId.get(b.id)!.student.service_until!))
  const result: TodoRow[] = [...prompts]
    .sort((a, b) => b.meet_date.localeCompare(a.meet_date))
    .flatMap((prompt) => {
      const row = byId.get(prompt.student_id)
      return row
        ? [{ id: prompt.student_id, name: row.name, reason: relativeDay(prompt.meet_date, today), prompt }]
        : []
    })
  const request = [...requests].sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at))
  const pending = new Set(
    [...schedule, ...term, ...result, ...missing].map((row) => row.id).concat(request.map((r) => r.student_id)),
  )
  const training = [...rows].sort((a, b) => Number(pending.has(a.student.id)) - Number(pending.has(b.student.id)))
  return { request, schedule, term, result, missing, training }
}
export const requestAge = (submitted: string, today: string) => relativeDay(localDate(new Date(submitted)), today)

type WeekState = ReturnType<typeof weekCells>[number]['state']
export function weeklySummary(states: WeekState[] | null) {
  const group = !states ? 'noPlan' : states.includes('miss') ? 'behind' : 'onTrack'
  return {
    group,
    done: states?.filter((s) => s === 'done').length ?? 0,
    total: states?.filter((s) => s !== 'rest').length ?? 0,
  } as const
}
