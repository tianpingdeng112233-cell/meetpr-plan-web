import { createContext, useCallback, useRef, useState } from 'react'
import { ApiException } from '../api/client'
import { decideDaySkip, getPlan } from '../api/plans'
import { S } from '../i18n/strings'
import type { DaySkip, PlanWithChildren } from '../api/types'
import type { SkipRequest } from '../api/overviewAlerts'

type Entry = DaySkip & { planId: string }
export const DaySkipContext = createContext<{
  byDay: ReadonlyMap<string, Entry>
  studentName: string
  busy: ReadonlySet<string>
  decide: (dayId: string, decision: 'approve' | 'decline') => void
} | null>(null)

// Server state lives outside the editable weeks, including the embedded previous cycle.
// A poll replaces all pending requests. Only plan detail can clear an approval.
export function useDaySkips(notify: (text: string) => void, refreshAlerts: () => Promise<void>) {
  const [byDay, setByDay] = useState(new Map<string, Entry>())
  const inFlight = useRef(new Set<string>())
  const [busy, setBusy] = useState(new Set<string>())
  // A poll started before the POST may finish after it. Reapplications have a new ID.
  const resolved = useRef(new Set<string>())
  const readRequests = useCallback((requests: SkipRequest[]) => {
    setByDay(previous => {
      const next = new Map([...previous].filter(([, entry]) => entry.status === 'approved'))
      for (const request of requests) {
        if (resolved.current.has(request.request_id)) continue
        next.set(request.plan_day_id, {
          planId: request.plan_id, id: request.request_id, status: 'pending',
          reason: request.reason, requested_at: request.requested_at, decided_at: null,
        })
      }
      return next
    })
  }, [])
  const readSkips = useCallback((plan: PlanWithChildren) => {
    setByDay(previous => {
      const next = new Map(previous)
      for (const { id, skip } of plan.days) {
        if (skip === undefined || (skip?.status === 'pending' && resolved.current.has(skip.id))) continue
        if (!skip || skip.status === 'declined') next.delete(id)
        else next.set(id, { ...skip, planId: plan.id })
      }
      return next
    })
  }, [])
  async function decide(dayId: string, decision: 'approve' | 'decline', name: string) {
    const entry = byDay.get(dayId)
    if (entry?.status !== 'pending' || inFlight.current.has(dayId)) return
    inFlight.current.add(dayId)
    setBusy(new Set(inFlight.current))
    const copy = S.workspace.trainingAlerts
    try {
      const { skip } = await decideDaySkip(dayId, entry.id, decision)
      resolved.current.add(entry.id)
      setByDay(previous => {
        if (previous.has(dayId) && previous.get(dayId)?.id !== entry.id) return previous
        const next = new Map(previous)
        if (skip.status === 'approved') next.set(dayId, { ...skip, planId: entry.planId })
        else next.delete(dayId)
        return next
      })
      notify(skip.status === 'approved' ? copy.approvedSkip(name) : copy.declinedSkip(name))
    } catch (error) {
      if (error instanceof ApiException && error.status === 409 && error.code === 'SKIP_REQUEST_CHANGED') {
        notify(copy.skipChanged)
        resolved.current.add(entry.id)
        setByDay(previous => {
          if (previous.get(dayId)?.id !== entry.id) return previous
          const next = new Map(previous)
          next.delete(dayId)
          return next
        })
        // Read only skip metadata. Never remount the editor or replace local weeks.
        await Promise.allSettled([refreshAlerts(), getPlan(entry.planId).then(readSkips)])
      } else notify(S.editor.updateFailedRetry)
    } finally {
      inFlight.current.delete(dayId)
      setBusy(new Set(inFlight.current))
    }
  }
  return { byDay, readRequests, readSkips, busy, decide }
}
