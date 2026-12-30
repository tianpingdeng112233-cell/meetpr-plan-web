import type { ImportBlock } from '../../../../api/planImports'
import { nearestWeekdayISO, planEndISO } from '../../components/PlanCalendarControls'
import { shiftISODate } from '../../mapping'
import { defaultImportWeekdays } from '../aiWeeks'

import type { CoachStudent } from '../../../../api/types'

export type Student = Pick<CoachStudent, 'id' | 'display_name' | 'alias' | 'bond_status'>
export interface Owner {
  trainee_id: string | null
  student_label: string
}
export const ownerKey = (owner: Owner) => owner.trainee_id ?? 'name:' + owner.student_label
export function assigned(s: Student): Owner {
  return { trainee_id: s.id, student_label: s.alias || s.display_name }
}
const stem = (filename: string) => filename.replace(/\.[^.]+$/, '').trim()
const separators = /[\s_.()（）【】\-—]+/g
function filenameWords(value: string) {
  return value
    .replace(/\d+[年月日号]?|训练|訓練|计划|計劃|表格?|最新[版]?|training|plan|block|sheet|latest/gi, '')
    .replace(separators, ' ')
    .trim()
}

export function guessStudent(filename: string, students: Student[]): Owner {
  const base = stem(filename)
  const match = students
    .filter((s) => s.bond_status !== 'ended')
    .flatMap((s) => [s.alias, s.display_name].flatMap((n) => (n && base.includes(n) ? [{ s, length: n.length }] : [])))
    .sort((a, b) => b.length - a.length)[0]
  if (match) return assigned(match.s)
  const label = filenameWords(base).split(' ', 1)[0]
  return { trainee_id: null, student_label: label }
}

// One cycle per block. It is split only when saved, once its real calendar is known.
export function nameBlocks(filename: string, blocks: ImportBlock[], studentLabel = '', nickname?: string) {
  const base = stem(filename)
  const matched =
    nickname && base.includes(nickname) && (!base.includes(studentLabel) || nickname.length > studentLabel.length)
      ? nickname
      : studentLabel
  // Use the same noise filter as student matching only to decide if a title exists.
  // Keep dates, numbers and punctuation inside meaningful titles.
  const remainder = base.replace(matched, '')
  const title = filenameWords(remainder)
    ? remainder.replace(separators, (run, offset) =>
        offset === 0 || offset + run.length === remainder.length ? '' : run,
      )
    : ''
  return blocks.flatMap((block) =>
    block.weeks.length
      ? [
          {
            block,
            indexes: block.weeks.map((w) => w.index),
            name: cut(blocks.length === 1 && title ? title : block.label.trim()),
          },
        ]
      : [],
  )
}
const cut = (name: string, suffix = '') =>
  Array.from(name)
    .slice(0, 60 - suffix.length)
    .join('') + suffix
export const splitName = (name: string, i: number, parts: number) =>
  parts > 1 ? cut(name, '（' + (i + 1) + '）') : name

// Balance calendar weeks, empty ones included: 14 → 7+7, 26 → 9+9+8.
export function splitWeeks(total: number) {
  const parts = Math.ceil(total / 12)
  return Array.from({ length: parts }, (_, i) => Math.floor(total / parts) + Number(i < total % parts))
}
// A gap can only wait in an editor draft, which takes one unfinished plan of a bound student.
export const canLeaveBlank = (bound: boolean, start: string, weeks: number) =>
  bound && weeks <= 12 && !mayHaveEnded(start, weeks)
// We do not know the student's timezone. UTC+14 is the first to reach a new day.
export function mayHaveEnded(start: string, weeks: number) {
  return planEndISO(start, weeks) < new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10)
}
const natural = new Intl.Collator('zh', { numeric: true })
export const fileOrder = (a: string, b: string) => natural.compare(a, b)
export function orderedParts<T extends { filename: string; fileId?: string; name: string }>(parts: T[]) {
  const files = new Map<string, T[]>()
  for (const p of [...parts].sort((a, b) => fileOrder(a.filename, b.filename))) {
    const file = p.fileId ?? p.filename
    if (!files.has(file)) files.set(file, [])
    files.get(file)!.push(p)
  }
  return [...files.values()].flatMap((group) => {
    const ranks = group.map(({ name }) => {
      const month = name.match(/(?:(\d{4})年)?(\d{1,2})月/)
      if (month) return { year: Number(month[1] || 0), number: Number(month[2]) }
      return { year: 0, number: Number((name.match(/第(\d+)周期/) ?? name.match(/(\d+)/))?.[1]) }
    })
    const useYear = ranks.every((r) => r.year)
    const rank = (i: number) => (useYear ? ranks[i].year * 12 : 0) + ranks[i].number
    if (rank(0) > rank(group.length - 1) && group.every((_, i) => !i || rank(i) <= rank(i - 1))) {
      return group
        .map((p, i) => ({ p, value: rank(i) }))
        .sort((a, b) => a.value - b.value)
        .map((x) => x.p)
    }
    return group
  })
}

export interface Undated {
  id: string
  weeks: number
  count: number
  days: number[]
}
export function backdate(parts: Undated[], latest: string, date: string, chosen: number[]) {
  const last = parts.find((p) => p.id === latest)!
  const earlier = parts.filter((p) => p !== last)
  const schedule = (p: Undated) =>
    p.days.length ? p.days : p.count === chosen.length ? chosen : defaultImportWeekdays(p.count)
  const anchor = nearestWeekdayISO(schedule(last)[0] ?? 0, date)
  let start = shiftISODate(anchor, -7 * earlier.reduce((sum, p) => sum + p.weeks, 0))
  return [...earlier, last].map((p) => {
    const result = { id: p.id, start, estimated: p !== last, days: schedule(p) }
    start = shiftISODate(start, 7 * p.weeks)
    return result
  })
}

interface Signature {
  name?: string
  start_date: string
  plan_weeks: number
  content_hash: string
}
export function duplicateOf<T extends Signature>(p: Signature, others: T[]) {
  return others.find(
    (o) => o.start_date === p.start_date && o.plan_weeks === p.plan_weeks && o.content_hash === p.content_hash,
  )
}

export function overviewRows(groups: { key: string; pending: number; unbound: boolean; total: number }[]) {
  return {
    unfinished: groups.filter((g) => g.pending).map((g) => ({ key: g.key, count: g.pending })),
    unbound: groups.filter((g) => g.unbound && g.total > 0).map((g) => ({ key: g.key, count: g.total })),
  }
}
