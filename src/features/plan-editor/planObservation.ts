import { useCallback, useEffect, useRef } from 'react'
import type { DayProgress } from './blockGridModel'
import { captureCoach, type CoachFields, type CoachSource } from '../../analytics/coach'
import { beginOperation } from '../workspace/coachOperation'

// Fresh plans may become template or previous-cycle plans on the first edit.
// Keep the original visible time, but do not guess the source on mount.
export function beginPlan(student_id: string | undefined, source: CoachSource, plan_id?: string, draft = true) {
  const operation = beginOperation({ student_id })
  if (!operation) return
  let started = false
  let retry = false
  let closed = false
  const edited = new Set<string>()
  const fields = () => ({ source, plan_id })
  const start = (firstChange?: CoachSource) => {
    if (started || closed) return
    if (firstChange) source = firstChange
    started = true
    if (draft) operation.record('plan_start', 'click', fields())
  }
  return {
    get planId() { return plan_id },
    get closed() { return closed },
    created(id: string, origin?: 'template') {
      plan_id = id
      if (origin) source = origin
    },
    import(stage: 'click' | 'failed' | 'success' | 'blocked' | 'shown', extra?: CoachFields) {
      start('excel')
      operation.record('import', stage, { ...fields(), ...extra })
    },
    modify(counts: Pick<CoachFields, 'unmatched' | 'incomplete'>, row?: string, firstChange?: CoachSource) {
      start(firstChange)
      const repeated = row ? Number(edited.has(row)) : undefined
      if (row) edited.add(row)
      operation.record('modify', 'success', { ...fields(), ...counts, changes: 1, repeated })
    },
    undo() {
      start()
      operation.record('undo', 'success', { ...fields(), undos: 1 })
    },
    publish(stage: 'click' | 'failed' | 'blocked' | 'success', extra?: CoachFields) {
      start()
      operation.record('publish', stage === 'click' && retry ? 'retry' : stage, { ...fields(), ...extra })
      retry = stage === 'failed' || stage === 'blocked'
      if (stage === 'success') draft = false
    },
    recover() {
      start()
      operation.record('recover', 'success', fields())
    },
    saveFailed() { operation.record('autosave', 'failed', fields()) },
    close(explicit = false) {
      if (closed) return
      if (draft && (started || explicit || (source !== 'existing' && plan_id))) {
        start()
        operation.record('abandon', 'exit', fields())
      }
      closed = true
      edited.clear()
      operation.close()
    },
  }
}

export type PlanObservation = ReturnType<typeof beginPlan>

export function usePlanCreation(traineeId: string | undefined, source: 'blank' | 'excel', creation?: React.MutableRefObject<PlanObservation>) {
  const local = useRef<PlanObservation>()
  const active = creation ?? local
  useEffect(() => {
    if (!traineeId) return
    const session = beginPlan(traineeId, source)
    active.current = session
    return () => {
      // The editor takes over a successfully created plan's observation.
      if (!creation || !session?.planId) session?.close()
    }
  }, [traineeId, source, active, creation])
  return active
}

// Object identity only. No clipboard content is read or retained. A paste
// after reload, across accounts or from the OS has no proven origin.
const copiedFrom = new WeakMap<object, { id: string; owner: ReturnType<typeof captureCoach> }>()

export function usePlanObservation(
  studentId: string | undefined, planId: string | undefined, draft: boolean,
  creation: PlanObservation, enabled: boolean,
) {
  const observation = useRef<PlanObservation>()
  const pending = useRef(false)
  const focused = useRef<Element | null>(null)
  const row = useRef<string>()
  const source = useRef<CoachSource>()
  useEffect(() => {
    if (!enabled || !planId) return
    const current = creation && !creation.closed && creation.planId === planId
      ? creation : beginPlan(studentId, 'existing', planId, draft)
    observation.current = current
    if (!current) return
    // One focus/edit interval is one change even when React updates on each key.
    const blur = () => { focused.current = null }
    document.addEventListener('focusout', blur)
    return () => {
      document.removeEventListener('focusout', blur)
      observation.current = undefined
      // StrictMode replays the mount and can re-adopt the pending creation.
      queueMicrotask(() => { if (observation.current !== current) current.close() })
    }
  }, [studentId, planId, enabled])
  const copied = useCallback((item: object | null) => {
    if (!planId || !item) return
    const owner = captureCoach()
    if (owner.id()) copiedFrom.set(item, { id: planId, owner })
  }, [planId])
  const pasted = useCallback((item: object | null) => {
    if (!observation.current || !item) return
    const origin = copiedFrom.get(item)
    if (origin && origin.id !== planId && origin.owner.id()) source.current = 'copy'
  }, [planId])
  return {
    observation, row, source, pending, copied, pasted,
    changed(counts: Pick<CoachFields, 'unmatched' | 'incomplete'>) {
      if (!pending.current || !observation.current) return
      pending.current = false
      const entry = document.activeElement
      const field = entry instanceof HTMLInputElement || entry instanceof HTMLTextAreaElement
      if (!field || focused.current !== entry || source.current) {
        observation.current.modify(counts, row.current, source.current)
      }
      focused.current = field ? entry : null
      row.current = undefined
      source.current = undefined
    },
  }
}

// Only a day actually opened with loaded progress or a targeted server
// alert counts. An ordinary untouched/future day cannot imply missing sets.
export function useProgressShown(
  student_id: string | undefined, plan_id: string | undefined, day: string | null | undefined,
  progress: DayProgress | undefined, incompleteAlert: number | undefined,
) {
  const shown = useRef<string>()
  useEffect(() => {
    if (!day) { shown.current = undefined; return }
    if (!student_id || !plan_id || (!progress && incompleteAlert === undefined)) return
    const key = [student_id, plan_id, day, incompleteAlert].join('|')
    if (shown.current === key) return
    const tracker = captureCoach()
    const operation_id = tracker.id()
    if (!operation_id) return
    const show = () => {
      if (document.hidden || shown.current === key) return
      shown.current = key
      const scope = { operation_id, student_id, plan_id }
      tracker.track('progress', 'shown', scope)
      if (incompleteAlert !== undefined || progress?.kind === 'partial') {
        tracker.track('incomplete', 'shown', { ...scope,
          incomplete: incompleteAlert !== undefined ? 1 : progress?.kind === 'partial' ? progress.total - progress.count : undefined,
        })
      }
    }
    show()
    if (document.hidden) document.addEventListener('visibilitychange', show)
    return () => document.removeEventListener('visibilitychange', show)
  }, [student_id, plan_id, day, progress, incompleteAlert])
}
