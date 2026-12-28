import { captureCoach, type CoachTracker } from '../../analytics/coach'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { expiredVip, getEntitlement, type Entitlement } from '../../api/vip'
import { vipGateEvent, type VipGate } from '../../api/vipGate'
import { useVisiblePolling } from '../chat/useVisiblePolling'
import { expiringPeriod, useVipEntry, VipContext } from './context'
import { VipDialog, type VipStart } from './VipDialog'
import { VipEntry } from './VipEntry'

type Intent = { initial: VipStart; gate?: VipGate; entitlement: Entitlement }
export function VipProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Entitlement | null>()
  const enforced = state?.billingEnforced === true
  const [intent, setIntent] = useState<Intent | null>(null)
  const [paidVersion, paid] = useState(0)
  const [paidAwaitingRefresh, setPaidAwaitingRefresh] = useState(false)
  const [overviewVersion, overview] = useState(0)
  const loading = useRef<{ gate?: VipGate; tracker?: CoachTracker; background: boolean } | null>(null)
  const load = useCallback(async (gate?: VipGate, background = false) => {
    // A poll started before a 402 may still report the old entitlement.
    if (gate && loading.current && !loading.current.background) {
      loading.current.gate = gate
      loading.current.tracker = captureCoach()
      return
    }
    const current = { gate: gate ?? loading.current?.gate, tracker: gate ? captureCoach() : loading.current?.tracker, background }
    loading.current = current
    try {
      const e = await getEntitlement()
      if (current !== loading.current) return
      setState(e)
      setPaidAwaitingRefresh(false)
      if (e.billingEnforced !== true) {
        setIntent(null)
      } else if (current.gate) {
        const gate = current.gate
        const upgrade =
          gate.action === 'capacity' && e.status === 'vip' && (e.tier === 'starter' || e.tier === 'growth')
        const initial =
          gate.action === 'capacity' && (e.studentLimit ?? 0) >= 50 && e.boundStudents >= 50
            ? 'capacity'
            : upgrade
              ? 'upgrade'
              : 'pick'
        current.tracker?.track('limit', 'blocked')
        setIntent({ initial, gate, entitlement: e })
      }
    } catch {
      if (current === loading.current) setState(previous => previous ?? null)
    } finally {
      if (current === loading.current) loading.current = null
    }
  }, [])
  useEffect(() => {
    void load()
    return () => { loading.current = null }
  }, [load])
  useVisiblePolling(async () => {
    if (!loading.current) await load(undefined, true)
  }, 10 * 60_000, { immediate: false })
  const canReceiveGate = state === undefined || enforced
  useEffect(() => {
    if (!canReceiveGate) return
    const blocked = (ev: Event) => void load((ev as CustomEvent<VipGate>).detail)
    window.addEventListener(vipGateEvent, blocked)
    return () => window.removeEventListener(vipGateEvent, blocked)
  }, [canReceiveGate, load])
  const open = (initial: 'pick' | 'account') => {
    if (state?.billingEnforced === true) setIntent({ initial, entitlement: state })
  }
  return (
    <VipContext.Provider
      value={{ state: state ?? null, loading: state === undefined, dialogOpen: enforced && !!intent, enforced, open, refresh: load, paidVersion, paidAwaitingRefresh, overviewVersion }}
    >
      {children}
      {enforced && intent && (
        <VipDialog
          entitlement={intent.entitlement}
          initial={intent.initial}
          gate={intent.gate}
          onClose={() => setIntent(null)}
          onPaid={() => {
            if (expiringPeriod(state ?? null)) setPaidAwaitingRefresh(true)
            void load()
            paid((n) => n + 1)
          }}
          onDone={() => {
            if (expiredVip(intent.entitlement)) overview((n) => n + 1)
            setIntent(null)
          }}
        />
      )}
    </VipContext.Provider>
  )
}
export function WorkspaceVipEntry({ banner = false }: { banner?: boolean }) {
  const { state, open } = useVipEntry()
  return state ? <VipEntry entitlement={state} banner={banner} onOpen={open} /> : null
}
