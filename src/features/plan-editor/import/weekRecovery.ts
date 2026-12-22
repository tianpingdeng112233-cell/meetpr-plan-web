import type { AIDay, AIWeek, AIWeekResult, ImportBlock, ImportFailureReason, SheetAxis, SourceLabel, WeekRequest } from '../../../api/planImports'
import { S } from '../../../i18n/strings'
import type { SheetRegion } from './sheets'
import { leftBlank } from './importQuestions'

export type Decision = 'blank' | 'skip'
export interface Recovery {
  reason: ImportFailureReason | 'EMPTY_WEEK' | 'days'
  indexes: number[]
  days: AIDay[]
  evidence?: SourceLabel
  decision?: Decision
}
export type Retry = Pick<WeekRequest, 'day_starts' | 'only_days'> & { region?: SheetRegion }
export type RecoveryAction = Decision | Retry | undefined

export function dayName(d: AIDay) {
  return d.label?.text.trim() || S.weekdayQuestions.trainingDay(d.day_index)
}

export function sourceBounds(block: ImportBlock, index: number) {
  const pos = block.weeks.findIndex(w => w.index === index)
  const current = block.weeks[pos].region
  const sheet = current.sheet ?? block.sheets[0]
  const neighbors = block.weeks.slice(Math.max(0,pos-1),pos+2).map(w => w.region).filter(r => (r.sheet ?? block.sheets[0]) === sheet)
  const axis: SheetAxis = neighbors.some(r => r.c2 < current.c1 || r.c1 > current.c2) ? 'col' : 'row'
  const around = {
    r1: Math.min(...neighbors.map(r => r.r1)), r2: Math.max(...neighbors.map(r => r.r2)),
    c1: Math.min(...neighbors.map(r => r.c1)), c2: Math.max(...neighbors.map(r => r.c2)),
  }
  return { current, around, sheet, axis }
}

function includeUnreadableDays(week: AIWeek): AIWeek {
  if (!week.unreadable?.length) return week
  const days = [...week.days]
  for (const { day_index, weekday } of week.unreadable) {
    if (!days.some(d => d.day_index === day_index)) days.push({ day_index, weekday, rest: false, exercises: [] })
  }
  return { ...week, days: days.sort((a,b) => a.day_index - b.day_index) }
}

export function recoverWeeks(results: AIWeekResult[], block: ImportBlock | undefined, decisions: Map<number, Decision>) {
  const questions: Recovery[] = []
  const weeks: AIWeek[] = []
  const emptyWeeks = new Set<number>()
  const omitted = new Set<number>()
  for (const result of results) {
    const w = 'error' in result ? result : includeUnreadableDays(result)
    const index = w.index
    const decision = decisions.get(index)
    if ('error' in w || (!w.unreadable?.length && !w.days.some(d => d.failed || d.exercises.length))) {
      const reason = 'error' in w ? w.reason : 'EMPTY_WEEK'
      const service = reason === 'SERVICE_UNAVAILABLE' && questions.find(q => q.reason === reason && q.decision === decision)
      if (service) service.indexes.push(index)
      else questions.push({ reason, indexes: [index], days: [], evidence: 'error' in w ? w.evidence : undefined, decision })
      if (decision === 'skip') omitted.add(index)
      if (decision === 'blank') {
        emptyWeeks.add(index)
        weeks.push({ index, start_date: block?.weeks.find(o => o.index === index)?.start_date ?? null, days: [] })
      }
      continue
    }
    const failed = w.days.filter(day => day.failed)
    if (!failed.length) { weeks.push(w); continue }
    questions.push({ reason: 'days', days: failed, indexes: [index], decision })
    const days = w.days.flatMap(day => {
      if (!day.failed || !decision) return [day]
      // Ordinal schedules still need this slot when placing the later days.
      if (decision === 'skip') return w.days.every(d => d.weekday === null) ? [day] : []
      const label = dayName(day)
      const exercise = leftBlank({
        name: '', sets: 0, reps: '', intensity_kind: null, intensity_values: [], weight_values: [],
        family_guess: null, flags: [], note: label, source_cells: day.label ? [day.label.cell] : [],
      }, S.importQuestions.unreadDay(label))
      return [{ ...day, rest: false, exercises: [exercise] }]
    })
    weeks.push({ ...w, days })
  }
  return { weeks, questions, emptyWeeks, omitted }
}

// only_days may return a subset or a full week. Never replace a good day.
export function mergeDays(previous: AIWeek, incoming: AIWeekResult, only: number[]): AIWeek {
  const occupied = new Map(previous.days.flatMap(d => d.weekday === null || d.rest ? [] : [[d.weekday, d.day_index] as const]))
  const days = previous.days.map(day => {
    if (!only.includes(day.day_index)) return day
    if ('error' in incoming) return incoming.reason === 'SERVICE_UNAVAILABLE' ? { ...day, failed: incoming.reason } : day
    const read = incoming.days.find(d => d.day_index === day.day_index)
    if (!read) return day
    const label = read.label ?? day.label
    // Keep an established slot. A newly identified weekday must not replace
    // another training day in buildWeeks' weekday map.
    const weekday = day.weekday ?? read.weekday
    const conflict = weekday === null ? undefined : occupied.get(weekday)
    if (conflict !== undefined && conflict !== day.day_index) {
      return { ...read, label, weekday: null, weekday_conflict: conflict }
    }
    if (!read.rest && weekday !== null) occupied.set(weekday, day.day_index)
    return { ...read, label, weekday }
  })
  const unreadable = [
    ...previous.unreadable?.filter(u => !only.includes(u.day_index)) ?? [],
    ...('error' in incoming ? [] : incoming.unreadable?.filter(u => only.includes(u.day_index)) ?? []),
  ]
  // A retry can resolve a weekday without going through applyWeekdayAnswers.
  // Remove the corresponding rest placeholder before buildWeeks indexes days.
  const merged = days.filter(d => !d.rest || d.weekday === null || !occupied.has(d.weekday))
  return { ...previous, days: merged, unreadable }
}
