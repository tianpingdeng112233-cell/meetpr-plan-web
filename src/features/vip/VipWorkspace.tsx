import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getImportStatus } from '../../api/planImports'
import { expiredVip, getEntitlement, type Entitlement } from '../../api/vip'
import { vipGateEvent, type VipGate } from '../../api/vipGate'
import { useVip, VipContext } from './context'
import { VipDialog, type VipStart } from './VipDialog'
import { VipEntry } from './VipEntry'

type Intent = { initial: VipStart; gate?: VipGate; entitlement: Entitlement }
export function VipProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Entitlement | null>(null)
  const [enforced, setEnforced] = useState<boolean | null>(null)
  const observeStudent = useCallback((id: string) => {
    if (!id) return
    let live = true
    // 074 includes rule only while billing is enforced. An unbackfilled account can also be expired.
    void getImportStatus(id)
      .then((quota) => {
        if (live) setEnforced(!!quota.rule)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const [intent, setIntent] = useState<Intent | null>(null)
  const [paidVersion, paid] = useState(0)
  const [overviewVersion, overview] = useState(0)
  const [error, setError] = useState(false)
  const [retryGate, setRetryGate] = useState<VipGate | null>(null)
  const sequence = useRef(0)
  const load = useCallback(async (gate?: VipGate) => {
    const n = ++sequence.current
    try {
      const e = await getEntitlement()
      if (n !== sequence.current) return
      setState(e)
      setError(false)
      setRetryGate(null)
      if (gate) {
        const upgrade =
          gate.action === 'capacity' && e.status === 'vip' && (e.tier === 'starter' || e.tier === 'growth')
        const initial =
          gate.action === 'capacity' && (e.studentLimit ?? 0) >= 50 && e.boundStudents >= 50
            ? 'capacity'
            : upgrade
              ? 'upgrade'
              : 'pick'
        setIntent({ initial, gate, entitlement: e })
      }
    } catch {
      if (n === sequence.current) {
        setError(true)
        setRetryGate(gate ?? null)
      }
    }
  }, [])
  useEffect(() => {
    void load()
    const blocked = (ev: Event) => {
      setEnforced(true)
      void load((ev as CustomEvent<VipGate>).detail)
    }
    window.addEventListener(vipGateEvent, blocked)
    return () => {
      sequence.current++
      window.removeEventListener(vipGateEvent, blocked)
    }
  }, [load])
  const open = (initial: 'pick' | 'account') => {
    if (state) setIntent({ initial, entitlement: state })
  }
  return (
    <VipContext.Provider
      value={{ state, enforced, observeStudent, open, refresh: load, paidVersion, overviewVersion }}
    >
      {children}
      {error && (
        <div className="vip-retry" role="alert">
          权益加载失败 <button onClick={() => void load(retryGate ?? undefined)}>重试</button>
        </div>
      )}
      {intent && (
        <VipDialog
          entitlement={intent.entitlement}
          initial={intent.initial}
          gate={intent.gate}
          onClose={() => setIntent(null)}
          onPaid={() => {
            setState(null)
            void load()
            paid((n) => n + 1)
          }}
          onDone={() => {
            if (expiredVip(intent.entitlement) || intent.entitlement.status === 'vip_grace') overview((n) => n + 1)
            setIntent(null)
          }}
        />
      )}
    </VipContext.Provider>
  )
}
export function WorkspaceVipEntry({ banner = false }: { banner?: boolean }) {
  const { state, enforced, open } = useVip()
  if (
    (enforced === false && banner) ||
    (state?.status === 'expired' && enforced === null && !Object.values(state.lastDates ?? {}).some(Boolean))
  )
    return null
  return state && <VipEntry entitlement={state} banner={banner} onOpen={open} />
}
