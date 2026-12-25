import type { ExerciseRow, Week } from './types'
import { mapRows } from './references'
import type { ExerciseIndex, ExerciseHit } from './exerciseIndex'
import { S } from '../../i18n/strings'
import type { LiftFamily, Tempo, TempoHistoryItem } from '../../api/types'

function isPhase(value: unknown) {
  return value === null || (typeof value === 'string' && [...value].length <= 24 && !/[\p{Cc}\p{Cs}]/u.test(value))
}

export function isTempoDraft(value: unknown): value is (string | null)[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 5 && value.every(isPhase)
}

export function isTempo(value: unknown): value is Tempo {
  return Array.isArray(value) && value.length > 0 && value.length <= 5 && value.every(step =>
    step && Object.keys(step).length === 2 && Number.isInteger(step.seconds) && step.seconds >= 0 && step.seconds <= 60
    && isPhase(step.phase))
}

export function tempoLabel(tempo: Tempo) {
  return tempo.map(step => step.seconds).join('-')
}

export function tempoText(tempo: Tempo) {
  const chinese = tempo.some(({ phase }) => phase && /\p{Script=Han}/u.test(phase))
  const pauseEnd = /(?:[暂暫]停|停[顿頓住留]?)$/
  return tempo.map(({ phase, seconds }) => {
    if (!phase) return null
    if (seconds) return chinese ? phase + seconds + '秒' : phase + ' ' + seconds + 's'
    if (!chinese) return /^pause/i.test(phase) ? phase.replace(/^pause/i, 'no pause') : phase.replace(/^controlled /i, '')
    return pauseEnd.test(phase) ? phase.replace(pauseEnd, '不停') : phase.replace(/^控制(?=.)/u, '')
  }).filter(Boolean).join(chinese ? '，' : ', ') || null
}

type Movement = {
  name: string
  name_en?: string | null
  nameEn?: string | null
  main_lift_family?: LiftFamily | null
}

const namesOf = (ex: Movement) => [ex.name, ex.name_en ?? ex.nameEn].join(' ')

export function tempoKind(ex: Movement) {
  const names = namesOf(ex)
  if (/[暂暫]停|\bpaused?\b/i.test(names)) return 'pause'
  if (/[节節]奏|\btempo\b/i.test(names)) return 'tempo'
  if (/(?<![无無])[离離]心|\beccentric\b/i.test(names.replace(/\b(?:no|without)\s+eccentric\b/gi, ""))) return 'eccentric'
  return null
}

export function tempoFamily(ex: Movement) {
  if (ex.main_lift_family) return ex.main_lift_family
  const names = namesOf(ex)
  if (/硬[拉舉]|deadlift|\bR?DL\b/i.test(names)) return 'deadlift'
  if (/蹲|squat/i.test(names)) return 'squat'
  if (/[卧臥]推|bench/i.test(names)) return 'bench'
  return null
}

export function presetPhases(ex: Movement, count: number): string[] {
  const family = tempoFamily(ex)
  const kind = tempoKind(ex)
  if (!kind || (family !== 'squat' && family !== 'bench')) return []
  const t = S.editor.tempoPhases
  const names = namesOf(ex)
  const squat = family === 'squat'
  if (squat && kind === 'pause') {
    if (/半程下|halfway down/i.test(names)) return [t.halfwayDown]
    if (/半程上|halfway up/i.test(names)) return [t.halfwayUp]
    if (/上升|ascent/i.test(names)) return [t.ascent]
  }
  const pause = squat ? t.bottom : /spoto/i.test(names) ? t.spoto : t.chest
  if (kind === 'tempo' || count === 3) return [t.down, pause, squat ? t.stand : t.press]
  return [kind === 'eccentric' ? t.down : pause]
}

// [] means clear, null means preserve the invalid raw input for review.
export function parseTempo(raw: string, phaseCount: number): number[] | null {
  const value = raw.normalize('NFKC').replace(/\s/g, '').replace(/[–—−./]/g, '-')
  if (!value) return []
  let numbers: number[]
  if (/^\d{1,2}秒$/.test(value)) numbers = [Number(value.slice(0,-1))]
  else if (/^\d{1,2}(-\d{1,2}){1,4}$/.test(value)) numbers = value.split('-').map(Number)
  else if (value === '10' && phaseCount <= 1) return [10]
  else if (/^\d{1,5}$/.test(value)) return Array.from(value, Number)
  else return null
  return numbers.every(n => n <= 60) ? numbers : null
}

export function phasesFor(ex: Movement & { id: string }, count: number, history: TempoHistoryItem[]) {
  const same = history.filter(item => item.exercise_id === ex.id)
  const exact = same.find(item => item.count === count)
  if (exact) return exact.phases
  const tempo = tempoKind(ex) === 'tempo'
  const longer = tempo && same.find(item => item.count >= count)
  if (longer) return longer.phases.slice(0,count)
  const preset = presetPhases(ex,count)
  return preset.length || tempo ? preset : same[0]?.phases.slice(0,count) ?? []
}

export function makeTempo(numbers: number[], phases: (string | null)[]): Tempo {
  return numbers.map((seconds,i) => ({ seconds, phase: phases[i]?.trim() || null }))
}

export function readTempo(ex: Movement & {id:string}, raw: string, history: TempoHistoryItem[] = []) {
  const previous = history.find(item => item.exercise_id === ex.id)
  const count = previous?.count ?? (tempoKind(ex) === 'tempo' ? 3 : 1)
  const numbers = parseTempo(raw,count)
  return numbers?.length ? makeTempo(numbers,phasesFor(ex,numbers.length,history)) : undefined
}

export function splitTempoName(input: string, index: Pick<ExerciseIndex, 'resolveExact'>, history: TempoHistoryItem[] = []) {
  const exact = index.resolveExact(input)
  if (exact) return { exercise:exact }
  const suffix = input.trim().match(/^(.+?)\s*([0-9０-９][0-9０-９.－–—−/\s-]*秒?)$/)
  if (!suffix) return null
  const exercise = index.resolveExact(suffix[1])
  if (!exercise || !tempoKind(exercise)) return null
  const tempo = readTempo(exercise,suffix[2],history)
  return tempo ? { exercise, tempo } : null
}

export function splitTempoNote(note: string, ex: Movement & {id:string}, history: TempoHistoryItem[] = []) {
  if (!tempoKind(ex)) return null
  const part = /(^|[;；,，、·\n。]|\s+)\s*(?:[节節]奏|tempo)\s*([0-9０-９][0-9０-９.－–—−/-]*秒?)(?=$|[;；,，、·。\s])/i.exec(note)
  if (!part) return null
  const tempo = readTempo(ex,part[2],history)
  if (!tempo) return null
  const before = note.slice(0,part.index).trimEnd()
  const after = note.slice(part.index + part[0].length).trimStart()
  const rest = before ? before + (/^[;；,，、·。]/.test(after) || !after ? '' : ' ') + after
    : after.replace(/^[;；,，、·。]\s*/, '')
  return { note:rest, tempo }
}

export function tempoDisplay(tempo: Tempo) {
  return tempoLabel(tempo) + (tempo.length === 1 ? ' ' + S.editor.tempo.seconds : '')
}

export function tempoMovement(row: ExerciseRow, index?: ExerciseIndex | null) {
  const id = row.exerciseId ?? ''
  return {
    id, name: row.name, nameEn: row.nameEn ?? index?.namesById?.(id)?.name_en,
    main_lift_family: index?.classificationById?.(id)?.mainLiftFamily,
  }
}

type PhaseHistory = TempoHistoryItem & { family?: LiftFamily | null }

export function localPhases(weeks: Week[], index?: ExerciseIndex | null) {
  const editable: PhaseHistory[] = []
  const logged: PhaseHistory[] = []
  for (const week of weeks) for (const day of week.days) for (const row of day.rows) {
    const phases = row.tempo?.map(step => step.phase) ?? row.tempoDraft
    if (!row.exerciseId || !phases?.some(Boolean)) continue
    const history = row.hasLogs ? logged : editable
    history.push({ exercise_id: row.exerciseId, count: phases.length, phases, family: tempoFamily(tempoMovement(row,index)) })
  }
  return editable.reverse().concat(logged.reverse())
}

export function deadliftChoices(history: PhaseHistory[], index?: ExerciseIndex | null) {
  const choices = new Map<string, TempoHistoryItem>()
  for (const item of history) {
    const meta = index?.namesById?.(item.exercise_id)
    const family = item.family ?? tempoFamily({
      name: meta?.name ?? '', name_en: meta?.name_en,
      main_lift_family: index?.classificationById?.(item.exercise_id)?.mainLiftFamily,
    })
    if (family !== 'deadlift') continue
    const label = item.phases.filter(Boolean).join(' · ')
    if (label && !choices.has(label)) choices.set(label, item)
  }
  return choices
}

export type TempoChange =
  | { kind:'numbers'; tempo?: Tempo; raw?: string }
  | { kind:'rename' | 'remove' | 'add'; index:number; tempo:Tempo }
  | { kind:'reuse'; tempo:Tempo }

/** One immutable plan edit. Never copy the source row's seconds to its peers. */
export function changeTempo(weeks: Week[], source: ExerciseRow, edit: TempoChange) {
  return mapRows(weeks, row => {
    if (row.hasLogs) return row
    if (row.id === source.id) {
      if (edit.kind !== 'numbers' && !row.tempo) return { ...row, tempoDraft:edit.tempo.map(step => step.phase) }
      return { ...row, tempo:edit.tempo, tempoRaw:edit.kind === 'numbers' ? edit.raw : undefined, tempoDraft:undefined }
    }
    if (edit.kind === 'numbers' || !source.exerciseId || row.exerciseId !== source.exerciseId) return row
    const tempo = row.tempo?.slice() ?? row.tempoDraft?.map(phase => ({ seconds:0, phase }))
    if (!tempo) return row
    if (edit.kind === 'reuse') {
      edit.tempo.forEach(({phase},i) => {
        if (tempo[i]) tempo[i] = { ...tempo[i], phase }
      })
    } else {
      const i = edit.index
      if (edit.kind === 'add') {
        if (tempo.length >= 5) return row
        while (tempo.length < i) tempo.push({ seconds:0, phase:null })
        tempo.splice(i,0,{seconds:0,phase:null})
      } else if (!tempo[i]) return row
      else if (edit.kind === 'remove') tempo.splice(i,1)
      else tempo[i] = { ...tempo[i], phase:edit.tempo[i].phase }
    }
    if (row.tempo) return { ...row, tempo:tempo.length ? tempo : undefined }
    return { ...row, tempoDraft:tempo.length ? tempo.map(step => step.phase) : undefined }
  })
}

export function tempoAfterBinding(row: ExerciseRow, next: Movement & {id:string}, index: ExerciseIndex | null | undefined, history: TempoHistoryItem[]) {
  if (!tempoKind(next)) return { tempo: undefined, tempoRaw: undefined, tempoDraft: undefined }
  const phases = row.tempo?.map(step => step.phase) ?? row.tempoDraft
  if (row.exerciseId === next.id && phases?.some(Boolean)) {
    history = [{ exercise_id: next.id, count: phases.length, phases }, ...history]
  }
  const match = index && splitTempoName(row.name,index,history)
  if (match?.tempo && match.exercise.id === next.id) return { tempo:match.tempo,tempoRaw:undefined,tempoDraft:undefined }
  if (row.exerciseId === next.id) return {}
  if (!row.tempo) return { tempoDraft:undefined }
  const ex = { ...next, main_lift_family:index?.classificationById?.(next.id)?.mainLiftFamily }
  return { tempo: makeTempo(row.tempo.map(step => step.seconds),phasesFor(ex,row.tempo.length,history)) }
}

// The editor picker, Enter and Tab must agree with exact binding on blur.
export function editorHits(index: ExerciseIndex | null | undefined, query: string): ExerciseHit[] {
  if (!index) return []
  if (/[0-9０-９]秒?$/.test(query.trim())) {
    const match = splitTempoName(query,index)
    if (match && (match.tempo || tempoKind(match.exercise))) {
      const { id, name, name_en, created_by_coach_id } = match.exercise
      return [{ id, name, name_en, custom:created_by_coach_id != null }]
    }
  }
  return index.search(query)
}
