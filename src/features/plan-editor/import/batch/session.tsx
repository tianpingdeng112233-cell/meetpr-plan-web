import { ApiException, captureSessionGuard } from '../../../../api/client'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { S } from '../../../../i18n/strings'
import { registerReloadBlocker } from '../../../../reloadSafety'
import { assignItems, batchOutline, batchStatus, deleteItem, listItems, postItem } from '../../../../api/batchImports'
import { recognizeImportWeeks } from '../../../../api/planImports'
import { getStudentOnboarding } from '../../../../api/plans'
import { probeImport, runImportSession, waitForRetry } from './lifecycle'
import { createCustomExercise, listExercises } from '../../../../api/exercises'
import { getTempoPhases } from '../../../../api/tempo'
import type { ExerciseResponse, PlanResponse } from '../../../../api/types'
import { ExerciseIndex } from '../../exerciseIndex'
import { BatchQueue, type Picked } from './queue'
import { browserStore, parse } from './browser'
import { batchError } from './errors'
import { overviewRows, type Student } from './model'
import { groupRows, type Group } from './groups'

interface Options {
  probe: boolean
  deferProbe: boolean
  coach: string
  index: ExerciseIndex | null
  // The workspace library. A new array means it was edited.
  exercises: ExerciseResponse[]
  students: Student[]
  plans: Record<string, PlanResponse[]>
  refresh: (id: string, deleted?: string) => Promise<void>
  created: (e: ExerciseResponse) => void
  // Hand a reloaded library back, so previews and the editor know every bound exercise.
  reloaded: (exercises: ExerciseResponse[]) => void
  board: () => Promise<boolean>
  blocked: () => boolean
  onClose: () => void
  onBoard: boolean
}
export type BatchSession = NonNullable<ReturnType<typeof useBatch>>
export const BatchContext = createContext<BatchSession | null>(null)
export const useImports = () => useContext(BatchContext)

async function importProfile(id: string, live: () => boolean) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getStudentOnboarding(id)
    } catch (e) {
      if (e instanceof ApiException && e.status === 404 && e.code === 'ONBOARDING_NOT_FOUND') return null
      // The API client already backs off on 429. Bound other retries so one student cannot stall the queue.
      if (attempt >= 2 || !(e instanceof TypeError || (e instanceof ApiException && e.status >= 500))) throw e
      await waitForRetry(1000 * 2 ** attempt)
      if (!live()) throw e
    }
  }
}

export function useBatch(options: Options) {
  const { coach, index, onBoard } = options
  const ref = useRef(options)
  ref.current = options
  const [queue, setQueue] = useState<BatchQueue>()
  const [watching, setWatching] = useState<Group[]>()
  const indexFor = useRef<(id: string | null) => ExerciseIndex>()
  const [, update] = useState(0)
  const [target, show] = useState<string>()
  const [dialog, setDialog] = useState(false)
  const [notice, notify] = useState('')
  const [removed, setRemoved] = useState<string[]>([])
  // Each removal has its own undo window.
  const undoable = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const synced = useRef<ExerciseResponse[]>()
  const [attempt, retry] = useState(0)
  // Once started, the queue outlives editor view changes and student switches.
  const [started, setStarted] = useState('')
  useEffect(() => {
    if (!options.probe || !index || started === coach) return
    // Give the editor's own status request priority, even when that request later fails.
    if (!options.deferProbe) return setStarted(coach)
    const timer = setTimeout(() => setStarted(coach), 1500)
    return () => clearTimeout(timer)
  }, [options.probe, options.deferProbe, index, coach, started])
  const ready = started === coach
  useEffect(() => {
    if (!onBoard) show(undefined)
  }, [onBoard])
  useEffect(() => {
    setQueue(undefined)
    setWatching(undefined)
    setRemoved([])
    setDialog(false)
    if (!ready) return
    const controller = new AbortController()
    const current = captureSessionGuard()
    const live = () => !controller.signal.aborted && current()
    let owns = false
    let clear: (() => void) | undefined
    // Only the pause deadlift alias depends on style. Two indexes serve every student.
    const sumo = new Map<string | null, boolean>()
    const load = async () => {
      let exercises: ExerciseResponse[], before: ExerciseResponse[]
      do {
        before = ref.current.exercises
        exercises = await listExercises()
        // Read again if the coach edited the library meanwhile. Never undo that edit.
      } while (live() && before !== ref.current.exercises)
      if (JSON.stringify(exercises) === JSON.stringify(before)) exercises = before
      synced.current = exercises
      const base = new ExerciseIndex(exercises)
      const other = new ExerciseIndex(exercises, { deadliftStyle: 'sumo' })
      const pick = (id: string | null) => (sumo.get(id) ? other : base)
      if (live()) {
        indexFor.current = pick
        if (exercises !== before) ref.current.reloaded(exercises)
      }
      return pick
    }
    const watch = async () => {
      let seen = ''
      setWatching([])
      while (live() && !owns) {
        try {
          const items = await listItems()
          // The other tab may have created exercises for what it has just saved.
          const ids = items.map((i) => i.id).join()
          if (ids !== seen) await load()
          seen = ids
          if (live() && !owns) setWatching(groupRows([], items, new Map(), new Map(), new Set()))
        } catch {
          /* Keep the last visible list until the next refresh. */
        }
        await waitForRetry(15000)
      }
    }
    const own = async () => {
      owns = true
      while (live()) {
        try {
          let catalog = load()
          await catalog
          if (!live()) return
          // Styles are as fresh as the library. A student may have filled in the profile since.
          let styles = new Map<string, Promise<void>>()
          const studentIndex = async (id: string | null, reload: boolean) => {
            if (reload) {
              catalog = load()
              styles = new Map()
            }
            if (id && !styles.has(id))
              styles.set(
                id,
                importProfile(id, live).then((profile) => void sumo.set(id, profile?.deadlift_style === 'sumo')),
              )
            const [pick] = await Promise.all([catalog, id && styles.get(id)])
            return pick(id)
          }
          const q = new BatchQueue(
            {
              parse,
              list: listItems,
              outline: batchOutline,
              read: recognizeImportWeeks,
              post: postItem,
              exercise: createCustomExercise,
              tempo: getTempoPhases,
              remove: deleteItem,
              assign: async (label, id) => (await assignItems(label, id)).items,
            },
            browserStore(coach),
            studentIndex,
            (item, deleted) => {
              if (live() && item.trainee_id)
                void ref.current
                  .refresh(item.trainee_id, deleted ? (item.plan_id ?? undefined) : undefined)
                  .catch(() => {
                    if (live()) notify(S.workspace.plan.reloadFailed)
                  })
            },
            (ex) => {
              if (live()) ref.current.created(ex)
            },
            live,
          )
          const unsafe = () => q.unsafe
          const unload = (e: BeforeUnloadEvent) => {
            if (unsafe()) {
              e.preventDefault()
              e.returnValue = ''
            }
          }
          window.addEventListener('beforeunload', unload)
          const release = registerReloadBlocker(unsafe)
          const unsubscribe = q.subscribe(() => update((n) => n + 1))
          clear = () => {
            q.stop()
            unsubscribe()
            release()
            window.removeEventListener('beforeunload', unload)
          }
          await q.start()
          if (live()) {
            setQueue(q)
            setWatching(undefined)
          }
          return
        } catch (e) {
          clear?.()
          clear = undefined
          if (live()) notify(batchError(e))
          await waitForRetry(3000)
        }
      }
    }
    void probeImport(batchStatus, live)
      .then((enabled) => {
        if (enabled && live())
          return runImportSession(
            coach,
            controller.signal,
            () => void own(),
            () => void watch(),
          )
      })
      .catch((e) => {
        if (live()) notify(batchError(e))
      })
    return () => {
      controller.abort()
      clear?.()
      undoable.current.forEach(clearTimeout)
      undoable.current.clear()
    }
  }, [coach, ready, attempt])
  useEffect(() => {
    if (options.exercises !== synced.current) queue?.catalogChanged()
  }, [queue, options.exercises])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])
  if ((!queue && !watching) || !ready) return null
  const students = options.students
    .filter((s) => s.bond_status !== 'ended')
    .sort((a, b) => Number(!!options.plans[a.id]?.length) - Number(!!options.plans[b.id]?.length))
  const groups = queue?.groups ?? watching ?? []
  function name(g: Group) {
    const s = students.find((s) => s.id === g.trainee_id)
    return s?.alias || s?.display_name || g.student_label
  }
  const go = async (key = '') => {
    if (await options.board()) show(key)
  }
  const launch = () => {
    if (!queue) return void go()
    if (options.blocked()) return
    setDialog(true)
  }
  const start = async (files: Picked[]) => {
    if (!queue || options.blocked() || !(await options.board())) return
    options.onClose()
    setDialog(false)
    show('')
    await queue.add(
      files.map((file) => ({
        ...file,
        nickname: students.find((s) => s.id === file.trainee_id)?.display_name,
      })),
    )
  }
  const assign = async (group: Group, s: Student) => {
    try {
      if (!queue) return
      const count = await queue.assign(group.student_label, s.id)
      notify(S.batch.assigned(count, s.alias || s.display_name))
      await options.refresh(s.id)
    } catch (e) {
      notify(batchError(e))
    }
  }
  const rows = overviewRows(groups)
  return {
    readOnly: !queue,
    indexFor: (id: string | null) => indexFor.current?.(id),
    hide: () => show(undefined),
    queue,
    groups,
    students,
    hasPlans: (id: string) => !!options.plans[id]?.length,
    name,
    go,
    target,
    launch,
    start,
    assign,
    dialog,
    close: () => setDialog(false),
    remove: (id: string) => {
      if (!queue) return
      queue.pause(id)
      setRemoved((ids) => [...ids, id])
      const expire = () => {
        // Undo ends here. The queue keeps the row hidden until it is gone or restored.
        undoable.current.delete(id)
        setRemoved((ids) => ids.filter((x) => x !== id))
        void queue.remove(id).catch((e) => {
          queue.resume([id])
          notify(batchError(e))
        })
      }
      undoable.current.set(id, setTimeout(expire, 5000))
    },
    unfinished: rows.unfinished,
    unbound: rows.unbound,
    toast:
      removed.length || notice || queue?.error ? (
        <div role="status" className="batch-toast">
          {removed.length ? (
            <>
              {S.batch.removed}
              <button
                onClick={() => {
                  undoable.current.forEach(clearTimeout)
                  queue?.resume([...undoable.current.keys()])
                  undoable.current.clear()
                  setRemoved([])
                }}
              >
                {S.batch.undo}
              </button>
            </>
          ) : (
            notice || (
              <>
                {queue?.error}
                <button onClick={() => retry((n) => n + 1)}>{S.common.retry}</button>
              </>
            )
          )}
        </div>
      ) : null,
  }
}

export function Assignment({ session, group }: { session: BatchSession; group: Group }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  if (session.readOnly) return <small>{S.batch.elsewhere}</small>
  return (
    <div
      className="bi-assign"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button className="bi-btn" disabled={busy} aria-expanded={open} onClick={() => setOpen(!open)}>
        {S.batch.assign}
      </button>
      {open && (
        <div className="batch-list">
          {session.students.map((s) => (
            <button
              key={s.id}
              onClick={async () => {
                setBusy(true)
                setOpen(false)
                await session.assign(group, s)
                setBusy(false)
              }}
            >
              {s.alias || s.display_name}
              {!session.hasPlans(s.id) && <small>{S.batch.noPlan}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ImportButton() {
  const batch = useImports()
  return batch ? (
    <button className="btn bi-btn" onClick={batch.launch}>
      {batch.readOnly ? S.batch.elsewhere : '↑ ' + S.batch.title}
    </button>
  ) : null
}

export function ImportStrip() {
  const b = useImports()
  if (!b) return null
  const n = b.groups.filter((g) => g.rows.some((r) => r.item)).length
  return (
    <div className="batch-strip">
      {!!n && <span>{S.batch.imported(n)}</span>}
      {!!b.groups.length && (
        <button className="bi-btn" onClick={() => void b.go()}>
          {S.batch.view}
        </button>
      )}
      <ImportButton />
    </div>
  )
}
