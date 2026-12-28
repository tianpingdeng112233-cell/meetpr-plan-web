import type { AIDay, AIWeek } from '../../../api/planImports'

type Occurrence = { key: string; week: AIWeek; day: AIDay }
export type WeekdayQuestion = {
  key: string
  members: Occurrence[]
  options: number[]
  answer?: number
}

const weekdays = [0, 1, 2, 3, 4, 5, 6]

function groupDays(weeks: AIWeek[], answers: Map<string, number>) {
  const groups = new Map<string, Occurrence[]>()
  for (const week of weeks) {
    if (week.days.every(d => d.weekday === null)) continue
    for (const day of week.days) {
      if (day.weekday !== null) continue
      const label = day.label?.text.trim() || day.day_index
      // A repeated label in one week needs separate slots. Keep the day identity
      // on retry even if the other occurrence has since been resolved or renamed.
      const repeated = week.days.some(d => d !== day && d.weekday === null && d.label?.text.trim() === label)
      const dayKey = JSON.stringify([week.index, label, day.day_index])
      const key = repeated || answers.has(dayKey) ? dayKey : JSON.stringify([week.index, label])
      const group = JSON.stringify([label, repeated ? day.day_index : null])
      const members = groups.get(group) ?? []
      members.push({ key, week, day })
      groups.set(group, members)
    }
  }
  return groups
}

export function conflictingDay({ week, day }: Occurrence) {
  return week.days.find(d => d.day_index === day.weekday_conflict)
}

function orderedOptions(free: number[], source: Occurrence, assigned: Map<AIDay, number>) {
  const { week, day } = source
  const previous = conflictingDay(source) ?? week.days.filter(d => !d.rest && d.day_index < day.day_index).at(-1)
  const after = previous ? previous.weekday ?? assigned.get(previous) : undefined
  const next = free.find(d => d > (after ?? -1))
  const preferred = /周末|週末|weekend/i.test(day.label?.text ?? '') ? [5, 6] : [next]
  return [...free.filter(d => preferred.includes(d)), ...free.filter(d => !preferred.includes(d))]
}

export function weekdayQuestions(weeks: AIWeek[], answers = new Map<string, number>()): WeekdayQuestion[] {
  const groups = [...groupDays(weeks, answers).values()]
  const assigned = new Map<AIDay, number>()
  function freeDays(members: Occurrence[]) {
    return weekdays.filter(d => members.every(({ week, day }) =>
      !week.days.some(other => other !== day && ((!other.rest && other.weekday === d) || assigned.get(other) === d))))
  }

  // Reserve individual answers first. A later card may be the reason an
  // earlier one had to split, even when both were answered with the same day.
  for (const members of groups) for (const member of members) {
    const value = answers.get(member.key)
    if (value !== undefined && freeDays([member]).includes(value)) assigned.set(member.day, value)
  }

  const questions: WeekdayQuestion[] = []
  function add(members: Occurrence[], answer?: number) {
    if (answer !== undefined) for (const m of members) assigned.set(m.day, answer)
    questions.push({ key: members[0].key, members, answer, options: [] })
  }
  for (const members of groups) {
    const choices = new Set(members.map(m => assigned.get(m.day)).filter(n => n !== undefined))
    const free = freeDays(members)
    if (choices.size > 1 || !free.length) {
      for (const m of members) add([m], assigned.get(m.day))
    } else {
      // A single answer covers a formerly split group once all weeks allow it.
      const value = free.find(d => choices.has(d))
      if (value === undefined) for (const m of members) assigned.delete(m.day)
      add(members, value)
    }
  }

  return questions.flatMap(q => {
    if (q.answer !== undefined) return [q]
    const free = freeDays(q.members)
    if (free.length) return [{ ...q, options: orderedOptions(free, q.members[0], assigned) }]
    return q.members.map(m => ({
      key: m.key, members: [m], options: orderedOptions(freeDays([m]), m, assigned),
    }))
  })
}

export function applyWeekdayAnswers(weeks: AIWeek[], questions: WeekdayQuestion[]): AIWeek[] {
  const byWeek = new Map<number, Map<number, number>>()
  for (const { answer, members } of questions) {
    if (answer === undefined) continue
    for (const { week, day } of members) {
      const assigned = byWeek.get(week.index) ?? new Map<number, number>()
      assigned.set(day.day_index, answer)
      byWeek.set(week.index, assigned)
    }
  }
  return weeks.map(week => {
    const assigned = byWeek.get(week.index)
    if (!assigned) return week
    const apply = <T extends { day_index: number; weekday: number | null }>(item: T) =>
      ({ ...item, weekday: assigned.get(item.day_index) ?? item.weekday })
    // buildWeeks indexes undated days by weekday. A later rest placeholder
    // must not overwrite the training day the coach just put in that slot.
    const replaced = new Set(assigned.values())
    const days = week.days.filter(d => !d.rest || d.weekday === null || !replaced.has(d.weekday))
    return { ...week, days: days.map(apply), unreadable: week.unreadable?.map(apply) }
  })
}

export function resolvedWeekdays(source:AIWeek[], answers:Map<string,number>) {
  const questions = weekdayQuestions(source, answers)
  const pending = questions.filter(q => q.answer === undefined).length
  // Record all covered weeks so a later retry can split or rejoin questions.
  const retained = new Map<string, number>()
  for (const q of questions) {
    if (q.answer !== undefined) for (const m of q.members) retained.set(m.key, q.answer)
  }
  return {questions,pending,retained,weeks:applyWeekdayAnswers(source,questions)}
}

export function answerWeekday(answers:Map<string,number>,question:WeekdayQuestion,value?:number) {
    const next = new Map(answers)
    for (const { key } of question.members) {
      if (value === undefined) next.delete(key)
      else next.set(key, value)
    }
  return next
}
