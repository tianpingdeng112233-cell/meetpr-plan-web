import { useEffect, useRef, useState } from 'react'
import { S } from '../../../../i18n/strings'
import type { ImportItem } from '../../../../api/batchImports'
import { getItem } from '../../../../api/batchImports'
import { getPlan } from '../../../../api/plans'
import type { ExerciseIndex } from '../../exerciseIndex'
import { planEndISO, weekdayIndex } from '../../components/PlanCalendarControls'
import { BlockGrid } from '../../components/BlockGrid'
import type { Week } from '../../types'
import { mapExercise, mapPlanToWeeks, resizeWeeksForCount, type Catalog } from '../../mapping'
import { Avatar } from './BatchDialog'
import { BatchQuestions, DateQuestion } from './BatchQuestions'
import type { Row } from './groups'
import type { BatchQueue } from './queue'
import { Assignment, type BatchSession } from './session'

interface RowProps {
  row: Row
  multiple: boolean
  queue?: BatchQueue
  index: ExerciseIndex
  onRemove?: () => void
  onOpen: (item: ImportItem) => void
}
export function CycleRow({ row: r, multiple, queue, index, onRemove, onOpen }: RowProps) {
  const t = S.batch
  const state = r.state
  const label =
    state === 'questions'
      ? t.questions(r.pending)
      : state === 'failed'
        ? r.error
        : state === 'duplicate'
          ? t.duplicate(r.duplicate ?? '')
          : t[state]
  return (
    <>
      <div
        className="batch-cycle"
        data-state={state}
        data-answer={['failed', 'empty'].includes(state) ? '' : undefined}
      >
        <div>
          <b>{r.name}</b>
          {multiple && r.filename && r.filename !== r.name && <small> {r.filename}</small>}
          {r.overlap && <small className="bi-warn">{t.overlap(r.overlap)}</small>}
        </div>
        <span>
          {r.start && (
            <>
              {r.estimated ? t.estimated : ''}
              {r.start} – {planEndISO(r.start, r.weeks)}
            </>
          )}
        </span>
        <span>{r.weeks ? t.weeks(r.weeks) : ''}</span>
        <span className="bi-state">
          {state === 'reading' ? (
            <span role="status" className="bi-spin">
              <span className="sr-only">{label}</span>
            </span>
          ) : (
            label
          )}
        </span>
        <div>
          {state === 'failed' ? (
            <button className="bi-btn" onClick={() => queue?.retry(r.id)}>
              {S.common.retry}
            </button>
          ) : state === 'duplicate' ? (
            <button className="bi-btn" onClick={() => queue?.force(r.id)}>
              {t.force}
            </button>
          ) : (
            (state === 'history' || state === 'draft') && (
              <button className="bi-btn" onClick={() => r.item && onOpen(r.item)}>
                {state === 'draft' && r.item?.plan_id ? t.open : t.view}
              </button>
            )
          )}
        </div>
        {onRemove && (
          <button className="bi-remove" aria-label={t.remove} onClick={onRemove}>
            ×
          </button>
        )}
      </div>
      {queue && r.detail && r.part && (state === 'questions' || !!r.part.retries?.length) && (
        <BatchQuestions row={r} queue={queue} index={index} />
      )}
    </>
  )
}

async function preview(item: ImportItem, catalog: Catalog): Promise<Week[]> {
  if (item.plan_id) return mapPlanToWeeks(await getPlan(item.plan_id), catalog)
  const detail = await getItem(item.id)
  if (detail.plan_id) return mapPlanToWeeks(await getPlan(detail.plan_id), catalog)
  if (detail.review) return detail.review.content.weeks
  if (!detail.content) throw new Error('IMPORT_ITEM_NOT_FOUND')
  const weeks = resizeWeeksForCount([], detail.plan_weeks, detail.start_date)
  for (const day of detail.content.upsert_days) {
    const target = weeks[day.week_number - 1].days[day.day_of_week - 1]
    target.rows = day.exercises.map((e, i) =>
      mapExercise(
        {
          ...e,
          id: day.week_number + '-' + day.day_of_week + '-' + i,
          target: e.target ?? null,
          notes: e.notes ?? null,
        },
        catalog,
      ),
    )
    target.rest = !target.rows.length
  }
  return weeks
}
const noop = () => {}
function Preview({ item, catalog, close }: { item: ImportItem; catalog: Catalog; close: () => void }) {
  const [weeks, setWeeks] = useState<Week[]>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    void preview(item, catalog).then(
      (w) => {
        if (live) setWeeks(w)
      },
      () => {
        if (live) setError(true)
      },
    )
    return () => {
      live = false
    }
  }, [item, catalog])
  const anchor = weekdayIndex(item.start_date)
  const weekdays = [
    ...new Set(weeks?.flatMap((w) => w.days.filter((d) => d.rows.length).map((d) => (anchor + d.dow) % 7))),
  ]
  return (
    <div className="import-overlay" onMouseDown={close}>
      <section
        className="import-dialog block-layout batch-preview"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <header>
          <h3>{item.name}</h3>
          {item.date_estimated && S.batch.estimated}
          {item.start_date} · {S.batch.weeks(item.plan_weeks)} · {item.ended ? S.batch.history : S.batch.draft}
          <button autoFocus className="bi-btn" onClick={close}>
            {S.common.close}
          </button>
        </header>
        {error ? (
          S.sheetImport.failedRetry
        ) : !weeks ? (
          S.common.loadingEllipsis
        ) : (
          <BlockGrid
            weeks={weeks}
            startDate={item.start_date}
            layout="by-week"
            readOnly
            weekdays={weekdays}
            extraWeekdays={[]}
            editing={null}
            selection={[]}
            selectedRows={new Set()}
            selectedDays={new Set()}
            videoGroups={new Map()}
            rowTier={(r) => (r.isMain ? 'main' : 'aux')}
            renderCapacity={() => null}
            renderDay={() => null}
            canCopyWeekToNext={() => false}
            onLayout={noop}
            onOpenVideo={noop}
            onOpen={noop}
            onClose={noop}
            onSelectRow={noop}
            onReorderRow={noop}
            onRowDragState={noop}
            onSelectRectangle={noop}
            onInsert={noop}
            onFill={noop}
            onWeekday={noop}
            onCopyWeekToNext={noop}
            onContext={noop}
          />
        )}
      </section>
    </div>
  )
}

export function ImportPage({
  session,
  catalog,
  index,
  open,
}: {
  session: BatchSession
  catalog: Catalog
  index: ExerciseIndex
  open: (item: ImportItem) => void
}) {
  const { queue, groups } = session
  const t = S.batch
  const [item, setItem] = useState<ImportItem>()
  const root = useRef<HTMLDivElement>(null)
  const cursor = useRef<HTMLElement>()
  function next() {
    const targets = [...root.current!.querySelectorAll<HTMLElement>('[data-answer],.weekday-question')]
    const target = targets[(targets.indexOf(cursor.current!) + 1) % targets.length]
    cursor.current = target
    target?.scrollIntoView({ block: 'center' })
  }
  useEffect(() => {
    if (session.target) document.getElementById('import-' + session.target)?.scrollIntoView({ block: 'start' })
  }, [session.target])
  const rows = groups.flatMap((g) => g.rows)
  const done = rows.filter((r) => r.item || r.state === 'duplicate').length
  const pending = groups.reduce((n, g) => n + g.pending, 0)
  return (
    <div className="batch-scroll" ref={root}>
      <div className="batch-page">
        <header>
          <h2>{t.title}</h2>
          {!!pending && (
            <button className="bi-btn bi-warn" onClick={next}>
              {t.next(pending)}
            </button>
          )}
          {session.readOnly ? (
            <small>{t.elsewhere}</small>
          ) : (
            <button className="bi-btn" onClick={session.launch}>
              ↑ {t.more}
            </button>
          )}
        </header>
        <small>{t.progress(done, rows.length)}</small>
        <progress value={done} max={rows.length || 1} />
        {groups.map((g) => {
          const multiple = new Set(g.rows.map((x) => x.fileId)).size > 1
          return (
            <article key={g.key} className="batch-group" id={'import-' + g.key}>
              <header>
                <Avatar owner={g} />
                <b>{session.name(g)}</b>
                {g.unbound && <small className="bi-dash">{t.unbound}</small>}
                {g.total > 0 && <small>{t.plans(g.total)}</small>}
                {!session.readOnly && g.total > 0 && g.unbound && !!session.students.length && (
                  <Assignment session={session} group={g} />
                )}
              </header>
              {queue && !!g.dates.length && <DateQuestion group={g} queue={queue} />}
              {g.rows.map((r) => (
                <CycleRow
                  key={r.id}
                  row={r}
                  multiple={multiple}
                  queue={queue}
                  index={session.indexFor?.(g.trainee_id) ?? index}
                  onRemove={session.readOnly ? undefined : () => session.remove(r.id)}
                  onOpen={(item) => (item.plan_id && !item.ended ? open(item) : setItem(item))}
                />
              ))}
            </article>
          )
        })}
        {item && <Preview item={item} catalog={catalog} close={() => setItem(undefined)} />}
      </div>
    </div>
  )
}
