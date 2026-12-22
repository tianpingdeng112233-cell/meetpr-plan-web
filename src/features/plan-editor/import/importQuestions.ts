import type { AIExercise, AIWeek, ImportSegment, ImportTrack, SourceCell, UnreadableExercise } from '../../../api/planImports'
import { STABLE_ZH } from '../../../i18n/stable-zh'
import type { SheetCell } from './sheets'

export type IntensityKind = NonNullable<AIExercise['intensity_kind']>
type Field = 'reps' | ImportTrack
export type Prompt =
  | { kind: 'mismatch'; track: ImportTrack; sets: number; got: number; mode: IntensityKind; values: string[] }
  | { kind: 'field'; field: Field; text: string | null }
  | { kind: 'name'; raw: string; other: boolean }
  | { kind: 'sets' | 'warmup' }
  | { kind: 'merged'; names: string[] }
  | { kind: 'segments'; segments: ImportSegment[] }

export type Answer = {
  choice: 'fill' | 'repeat' | 'resize' | 'trim' | 'blank' | 'skip' | 'none' | 'failure' | 'both' | 'first'
  value?: string
  mode?: IntensityKind
  reps?: string
}
export type Answers = ReadonlyMap<string, Answer>
export type Place = { index: number; hits: SourceCell[]; key: string }
export type ExerciseMember = Place & { name: string; prompt: Prompt; answer?: Answer }
export interface ExerciseQuestion { members: ExerciseMember[]; related: Set<string> }

function answerPrefix(week: number, day: number) { return `${week}:${day}:` }

export function clearAnswers(answers: Answers, weeks: number[], days?: number[]) {
  const prefixes = weeks.flatMap(w => days ? days.map(d => answerPrefix(w,d)) : [w + ':'])
  return new Map([...answers].filter(([key]) => !prefixes.some(prefix => key.startsWith(prefix))))
}

export function answerQuestion(answers: Answers, q: ExerciseQuestion, values?: Answer[]) {
  const next = new Map(answers)
  // Include identical expressions that are behind an earlier unanswered field.
  for (const key of q.related) {
    if (!values && answers.get(key) === q.members[0].answer) next.delete(key)
    else if (values && !next.has(key)) next.set(key, values[0])
  }
  q.members.forEach((m, i) => values ? next.set(m.key, values[i]) : next.delete(m.key))
  return next
}

export function segmentText(s: ImportSegment) {
  return [s.sets > 1 || !s.weight ? s.sets : '', s.weight, s.reps].filter(Boolean).join('×')
}
function prescription(ex: AIExercise) {
  const effort = ex.intensity_values[0]
  return [[ex.sets, ex.reps].filter(Boolean).join('×'), effort && '@' + effort, ex.weight_values.join('/')].filter(Boolean).join(' ')
}
function appendNote(ex: AIExercise, ...parts: (string | null)[]) {
  let note = ex.note
  for (const part of parts) if (part && !note.includes(part)) note = [note, part].filter(Boolean).join(' · ')
  return { ...ex, note }
}
export function leftBlank(ex: AIExercise, raw: string): AIExercise {
  const weights = ex.weight_values.length > ex.sets ? ex.weight_values.join('/') + ' kg' : ''
  const efforts = ex.intensity_values.length > ex.sets
    ? [ex.intensity_kind?.toUpperCase(), ex.intensity_values.join('/')].filter(Boolean).join(' ') : ''
  return { ...appendNote(ex, raw, weights, efforts, ...(ex.unparsed ?? []).map(u => u.text)),
    name: ex.name || raw, unbound: !ex.name, leftBlank: true }
}

function parsedExercise(item: UnreadableExercise): AIExercise {
  const p = item.parsed
  return {
    source_cells: item.source_cells, name: p?.name?.trim() ?? '', sets: p?.sets ?? 0, reps: p?.reps ?? '',
    weight_values: p?.weight_values ?? [], intensity_values: p?.intensity_values ?? [],
    intensity_kind: p?.intensity_kind ?? null, flags: p?.flags ?? [], note: p?.note ?? '', family_guess: p?.family_guess ?? null,
  }
}

function sharesSource(left: SourceCell[], right: SourceCell[]) {
  return left.some(([r, c]) => right.some(([row, col]) => row === r && col === c))
}

function groupKey(name: string, p: Prompt) {
  if (p.kind === 'field' && p.text) return [p.field, p.text]
  if (p.kind === 'mismatch') return [p.kind, name, p.track, p.sets, p.got, p.track === 'intensity' && p.mode]
  if (p.kind === 'segments') return [p.kind, name, p.segments.length]
  return [name, p]
}

function fixMismatch(ex: AIExercise, p: Extract<Prompt, { kind: 'mismatch' }>, a: Answer): AIExercise {
  const key = p.track === 'weight' ? 'weight_values' : 'intensity_values'
  if (a.choice === 'resize') {
    const sets = p.got
    return { ...ex, sets, weight_values: ex.weight_values.slice(0, sets), intensity_values: ex.intensity_values.slice(0, sets) }
  }
  if (a.choice === 'trim') return { ...ex, [key]: p.values.slice(0, p.sets) }
  const extra = a.choice === 'repeat' ? Array(p.sets - p.got).fill(p.values.at(-1))
    : a.value!.split('/').map(v => v.trim())
  return { ...ex, [key]: [...p.values, ...extra] }
}

function fixField(ex: AIExercise, field: Field, a: Answer): AIExercise {
  const values = a.choice === 'none' ? [] : Array(ex.sets).fill(a.value)
  switch (field) {
    case 'reps': return { ...ex, reps: a.choice === 'failure' ? STABLE_ZH.failureReps : a.value! }
    case 'weight': return { ...ex, weight_values: values }
    case 'intensity': return { ...ex, intensity_kind: a.mode ?? null, intensity_values: values }
  }
}

function topPercent(text: string) {
  const value = text.trim().match(/^(\d+(?:\.\d+)?)\s*[%％]\s*(?:top(?:\s*(?:组|set))?|顶\s*组|頂\s*組)$/i)?.[1]
  return value && Number(value) > 0 && Number(value) <= 200 ? value : null
}

function removeNotePart(note: string, text: string) {
  const parts = note.split(/([ \t]*[；;·\n][ \t]*)/)
  if (!parts.some((part, i) => i % 2 === 0 && part.trim() === text)) return note
  let result = ''
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i].trim() === text || !parts[i].trim()) continue
    if (result) result += parts[i - 1]
    result += parts[i]
  }
  return result.trim()
}

function missingFields(ex: AIExercise, item?: UnreadableExercise) {
  const missing = new Map<Field, string | null>()
  for (const u of ex.unparsed ?? []) missing.set(u.field, u.text)
  if (item?.reason === 'INVALID_NUMBER') {
    const { track, value } = item.detail
    const text = typeof value === 'string' ? value.trim() || null : typeof value === 'number' ? String(value) : null
    if (track === 'weight' || track === 'intensity') missing.set(track, text)
    else missing.set('weight', null)
  }
  if (item?.reason === 'INVALID_REPS') missing.set('reps', item.detail.value)
  return missing
}

type Ask = (ex: AIExercise, prompt: Prompt, hits: SourceCell[], id: string) => Answer | undefined
function resolveRow(initial: AIExercise, id: string, cells: SheetCell[], ask: Ask, item?: UnreadableExercise, fromUnreadable = !!item): AIExercise[] {
  if (initial.leftBlank || (!fromUnreadable && !initial.unparsed?.length)) return [initial]
  const efforts = initial.unparsed?.filter(u => u.field === 'intensity')
  const text = efforts?.length === 1 ? efforts[0].text.trim() : ''
  const pct = topPercent(text)
  if (!pct) return resolveFields(initial, id, cells, ask, item, fromUnreadable)

  // Other answers can resize the row or leave it blank. Apply the percentage last.
  const row = { ...initial, intensity_kind: null, intensity_values: [],
    unparsed: initial.unparsed?.filter(u => u.field !== 'intensity') }
  return resolveFields(row, id, cells, ask, item, fromUnreadable).map(resolved => {
    const note = removeNotePart(resolved.note, text)
    // Keep one uniform value when the coach defers the set count.
    return { ...resolved, referencePrevious: true, intensity_kind: 'pct', intensity_values: Array(resolved.sets || 1).fill(pct), note,
      flags: note ? resolved.flags : resolved.flags.filter(flag => flag !== 'note_fallback') }
  })
}

function resolveFields(initial: AIExercise, id: string, cells: SheetCell[], ask: Ask, item: UnreadableExercise | undefined, fromUnreadable: boolean): AIExercise[] {
  let ex = initial
  const source = ex.source_cells ?? []
  const textAt = ([r,c]: SourceCell) => cells.find(cell => cell[0] === r && cell[1] === c)?.[2] ?? ''
  function mismatchHits(values: string[]) {
    const ordered = [...source].sort(([r,c], [row,col]) => r - row || c - col)
    // Match the complete sequence, including repeats, without matching 8 inside 8.5.
    const lists = ordered.filter(cell => {
      const text = textAt(cell).replace(/^\d+\s*[×*x]\s*\d+/i, '')
      const numbers = text.match(/\d+(?:\.\d+)?/g) ?? []
      return numbers.some((_, i) => values.every((v, j) => Number(numbers[i+j]) === Number(v)))
    })
    if (lists.length !== 1) return ordered
    const count = ordered.find(cell => Number(textAt(cell).match(/^(\d+)\s*(?:[组組×*x]|sets?\b|$)/i)?.[1]) === ex.sets)
    return ordered.filter(cell => cell === lists[0] || cell === count)
  }
  const original = source.map(textAt).filter(Boolean).join(' ')
  const other = item?.reason === 'OTHER'
  const raw = (other || source.length === 1 && /[×*x@]/i.test(original) ? original : prescription(ex)) || original || prescription(ex)
  // The other track can still change the coach's set count. Expand only when emitting the row.
  function withFinalSetCount() {
    if (initial.sets || !ex.sets) return ex
    const fillSingle = (values: string[]) => values.length === 1 ? Array<string>(ex.sets).fill(values[0]) : values
    return { ...ex, weight_values: fillSingle(ex.weight_values), intensity_values: fillSingle(ex.intensity_values) }
  }
  // Stop at the first unanswered field. A terminal decision covers the whole row.
  function stop(a: Answer | undefined, ...notes: (string | null)[]) {
    if (!a) return item ? [] : [ex]
    if (a.choice === 'skip') return []
    if (a.choice === 'blank') return [leftBlank(appendNote(withFinalSetCount(), ...notes), ex.name ? original || raw : raw)]
    return null
  }
  if (item?.reason === 'MERGED_ROWS') {
    const { names, exercises } = item.detail
    const a = ask(ex, { kind: 'merged', names: names.map(n => n.text) }, names.map(n => n.cell), id)
    const secondRow = cells.filter(c => c[0] === names[1].cell[0]).map(c => c[2]).join(' ')
    const second = secondRow.includes(names[1].text) ? secondRow : [names[1].text, secondRow].filter(Boolean).join(' ')
    const end = stop(a, second)
    if (end || !a) return end ?? []
    return names.slice(0, a.choice === 'both' ? 2 : 1).flatMap((name, i) => {
      const row = exercises[i] ?? { name: name.text, sets: 0, reps: '', weight_values: [], intensity_values: [],
        note: '', flags: [], intensity_kind: null, family_guess: null, source_cells: [name.cell] }
      const result = a.choice === 'first' ? appendNote(row, second) : row
      return resolveRow(result, id + '.' + i, cells, ask, undefined, true)
    })
  }
  if (!ex.name || other || item?.reason === 'MISSING_NAME') {
    const a = ask(ex, { kind: 'name', raw, other }, source, id)
    const end = stop(a, raw)
    if (end || !a) return end ?? []
    ex = { ...ex, name: a.value! }
  }
  if (item?.reason === 'UNSPLIT_SETS') {
    const { segments } = item.detail
    const a = ask(ex, { kind: 'segments', segments }, source, id)
    const end = stop(a, segments.map(segmentText).join(' / '))
    if (end || !a) return end ?? []
    const first = a.choice === 'first'
    let offset = 0
    return segments.slice(0, first ? 1 : undefined).map(s => {
      const row = { ...ex, sets: s.sets, reps: s.reps, weight_values: s.weight ? Array(s.sets).fill(s.weight) : [],
        intensity_values: ex.intensity_values.slice(offset, offset + s.sets) }
      offset += s.sets
      return first ? appendNote(row, segments.slice(1).map(segmentText).join(' / ')) : row
    })
  }
  const missing = missingFields(ex,item)
  if (!ex.sets) {
    const warmup = !ex.reps && !missing.has('reps')
    const a = ask(ex, { kind: warmup ? 'warmup' : 'sets' }, source, id)
    const end = stop(a)
    if (end || !a) return end ?? []
    ex = { ...ex, sets: Number(a.value), reps: a.reps ?? ex.reps }
  }
  if (fromUnreadable && !ex.reps && !missing.has('reps')) missing.set('reps', null)
  const fields: Field[] = ['reps', 'weight', 'intensity']
  for (const field of fields) {
    if (missing.has(field)) {
      const text = missing.get(field) ?? null
      const hits = text ? source.filter(cell => textAt(cell).includes(text)) : []
      const a = ask(ex, { kind: 'field', field, text }, hits.length ? hits : source, id)
      const end = stop(a, text)
      if (end || !a) return end ?? []
      ex = fixField(appendNote(ex, text), field, a)
    } else if (field !== 'reps') {
      const values = field === 'weight' ? ex.weight_values : ex.intensity_values
      if (!values.length || values.length === ex.sets || (!initial.sets && values.length === 1)) continue
      const p = { kind: 'mismatch', track: field, mode: ex.intensity_kind ?? 'rpe', sets: ex.sets, got: values.length, values } as const
      const a = ask(ex, p, mismatchHits(values), id)
      const end = stop(a, values.join('/'))
      if (end || !a) return end ?? []
      ex = fixMismatch(ex, p, a)
      // Choosing more sets for intensity can leave the previously checked weights short.
      if (!initial.sets && field === 'intensity' && ex.sets > p.sets && ex.weight_values.length > 1 && !missing.has('weight')) {
        fields.push('weight')
      }
    }
  }
  return [withFinalSetCount()]
}

// Replay answers on immutable recognition results. Occurrences keep their own
// parsed fields, even across a week retry or a change to an earlier answer.
export function importQuestions(source: AIWeek[], answers: Answers, cellsFor: (index: number) => SheetCell[]) {
  const groups = new Map<string, ExerciseQuestion>()
  const expressions = new Map<string, Set<string>>()
  function related(group: string) {
    if (!expressions.has(group)) expressions.set(group, new Set())
    return expressions.get(group)!
  }
  const weeks = source.map(week => {
    const cells = week.unreadable?.length || week.days.some(d => d.exercises.some(ex => ex.unparsed?.length))
      ? cellsFor(week.index) : []
    const days = week.days.map(day => {
      const keyFor = (id: string, group: string) => answerPrefix(week.index, day.day_index) + id + ':' + group
      const ask: Ask = (ex, prompt, hits, id) => {
        const group = JSON.stringify(groupKey(ex.name, prompt))
        const key = keyFor(id, group)
        const answer = answers.get(key)
        const groupId = group + (prompt.kind === 'mismatch' ? answer?.choice : JSON.stringify(answer))
        const question = groups.get(groupId) ?? { members: [], related: related(group) }
        question.members.push({ index: week.index, key, name: ex.name, hits, prompt, answer })
        groups.set(groupId, question)
        return answer
      }
      const failed = week.unreadable?.filter(item => item.day_index === day.day_index) ?? []
      const rows = day.exercises.filter(ex => !failed.some(item => sharesSource(ex.source_cells ?? [], item.source_cells)))
      const items = [
        ...rows.map((ex,i) => ({ ex, id: 'e'+i, item: undefined })),
        ...failed.map((item,i) => ({ ex: parsedExercise(item), id: 'u'+i, item })),
      ]
      if (failed.length) items.sort((a,b) => (a.ex.source_cells?.[0]?.[0] ?? 0) - (b.ex.source_cells?.[0]?.[0] ?? 0))
      for (const { ex, id, item } of items) {
        for (const [field,text] of missingFields(ex,item)) {
          if (!text) continue
          const group = JSON.stringify(groupKey(ex.name, { kind:'field', field, text }))
          related(group).add(keyFor(id,group))
        }
      }
      const exercises = items.flatMap(({ ex, id, item }) => resolveRow(ex, id, cells, ask, item))
      return { ...day, exercises }
    })
    return { ...week, days }
  })
  const questions = [...groups.values()]
  for (const { members } of questions) members.sort((a,b) =>
    a.index - b.index || (a.hits[0]?.[0] ?? 0) - (b.hits[0]?.[0] ?? 0) || (a.hits[0]?.[1] ?? 0) - (b.hits[0]?.[1] ?? 0))
  return { weeks, questions }
}
