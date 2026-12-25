import { rowSetGridSignature, type ExerciseRow, type ImportDoubt, type Week } from '../types'

// Legacy snapshots retain their wire shape; only these kinds require editor review.
export function activeImportDoubts(doubts?: readonly ImportDoubt[]) {
  return doubts?.filter(kind => kind === 'inferred' || kind === 'empty_week' || kind === 'left_blank') ?? []
}

export const countImportDoubts = (weeks: Week[]): number => weeks.reduce((count, week) => count
  + week.days.reduce((n, day) => n + day.rows.filter(row => activeImportDoubts(row.importDoubts).length).length, 0)
  + (activeImportDoubts(week.importDoubts).length && !week.days.some(day => day.rows.length) ? 1 : 0), 0)

function tempoChanged(before: ExerciseRow, row: ExerciseRow) {
  return before.tempoRaw !== row.tempoRaw
    || before.tempo?.length !== row.tempo?.length
    || before.tempo?.some(({ phase, seconds }, i) =>
      phase !== row.tempo?.[i].phase || seconds !== row.tempo?.[i].seconds)
    || before.tempoDraft?.length !== row.tempoDraft?.length
    || before.tempoDraft?.some((phase, i) => phase !== row.tempoDraft?.[i])
}

/** Content edits clear inherited review flags; loading a snapshot supplies its own flags. */
export function clearEditedDoubts(previous: Week[], next: Week[], tempoSource?: string): Week[] {
  // Ordinary editor changes keep their object identity; only imported metadata needs work.
  if (!next.some(week => activeImportDoubts(week.importDoubts).length || week.days.some(day => day.rows.some(row => activeImportDoubts(row.importDoubts).length)))) return next
  return next.map(week => {
    const old = previous.find(w => w.num === week.num)
    const rows = new Map(old?.days.flatMap(d => d.rows.map(r => [r.id, r] as const)))
    return { ...week,
      importDoubts: week.days.some(d => d.rows.length) ? week.importDoubts?.filter(d => d !== 'empty_week') : week.importDoubts,
      days: week.days.map(day => ({ ...day, rows: day.rows.map(row => {
        const before = rows.get(row.id)
        const changed = before && (before.name !== row.name || before.exerciseId !== row.exerciseId || before.note !== row.note
          || ((tempoSource === undefined || tempoSource === row.id) && tempoChanged(before, row))
          || before.isMain !== row.isMain || rowSetGridSignature(before) !== rowSetGridSignature(row))
        return changed && row.importDoubts === before.importDoubts ? { ...row, importDoubts: undefined } : row
      }) })),
    }
  })
}
