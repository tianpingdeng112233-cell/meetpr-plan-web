import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { dateLabel, type Entitlement } from '../../api/vip'
import { showVipGate, type VipGate } from '../../api/vipGate'

export const VipContext = createContext<{
  state: Entitlement | null
  loading?: boolean
  dialogOpen?: boolean
  enforced: boolean
  open: (page: 'account' | 'pick') => void
  refresh: () => void
  paidVersion: number
  paidAwaitingRefresh?: boolean
  overviewVersion: number
}>({
  state: null,
  enforced: false,
  open: () => {},
  refresh: () => {},
  paidVersion: 0,
  overviewVersion: 0,
})
export const useVip = () => useContext(VipContext)

export function useVipEntry() {
  const { state, open, paidAwaitingRefresh } = useVip()
  // A receipt supersedes the old expiry notice, but only the server can replace the gate entitlement.
  return { state: paidAwaitingRefresh ? null : state, open }
}

export function expiringPeriod(e: Entitlement | null) {
  if (e?.billingEnforced !== true || e.status === 'expired' || !e.until || ![3, 2, 1, 0].includes(e.daysLeft)) return null
  const until = e.until.slice(0, 10)
  const midnight = Date.parse(until + 'T00:00:00Z')
  if (!Number.isFinite(midnight)) return null
  if (Object.values(e.lastDates ?? {}).some(day => day && day.slice(0, 10) > until)) return null
  return { status: e.status, until, daysLeft: e.daysLeft, next: new Date(midnight + 86400000).toISOString() }
}

type Delivery = { key: string; mode: 'auto' | 'collapsed' | 'dismissed' }

function useReminderDelivery(key: string | null) {
  const [delivery, setDelivery] = useState<Delivery>()
  const collapse = useCallback(() => {
    setDelivery(current => current?.mode === 'auto' ? { ...current, mode: 'collapsed' } : current)
  }, [])
  useEffect(() => {
    if (!key) return collapse()
    const show = () => {
      if (document.visibilityState !== 'visible') return
      let mode: Delivery['mode'] = 'auto'
      try {
        const saved = localStorage.getItem(key)
        if (saved === 'dismissed') mode = 'dismissed'
        else if (saved === 'shown') mode = 'collapsed'
        else localStorage.setItem(key, 'shown')
      } catch { /* Keep delivery in memory when storage is unavailable. */ }
      setDelivery(current => current?.key === key && mode !== 'dismissed' ? current : { key, mode })
    }
    const sync = (event: StorageEvent) => {
      if (event.key === key && event.newValue === 'dismissed') setDelivery({ key, mode: 'dismissed' })
    }
    show()
    document.addEventListener('visibilitychange', show)
    window.addEventListener('storage', sync)
    return () => {
      document.removeEventListener('visibilitychange', show)
      window.removeEventListener('storage', sync)
    }
  }, [key, collapse])
  const dismiss = () => {
    if (!key) return
    setDelivery({ key, mode: 'dismissed' })
    try { localStorage.setItem(key, 'dismissed') } catch { /* Keep the in-memory dismissal. */ }
  }
  return { mode: delivery?.key === key ? delivery.mode : null, collapse, dismiss }
}

export function useVipReminder(coachId: string) {
  const { state, open } = useVipEntry()
  const period = expiringPeriod(state)
  const key = period && `meetpr:vip-expiry:${coachId}:${period.until}:${period.daysLeft}`
  const { mode, collapse, dismiss } = useReminderDelivery(key)
  if (!period || !key || !mode || mode === 'dismissed') return { reminder: null, collapse }
  const { status, daysLeft, next } = period
  const label = { vip: 'VIP ', trial: '试用', legacy_free: '免费期' }[status]
  const reminder = {
    key, dismiss, automatic: mode === 'auto',
    title: label + (daysLeft === 0 ? '今天到期' : `还剩 ${daysLeft} 天`),
    detail: (daysLeft === 0 ? '明天' : dateLabel(next)) + '起暂停新建、发布计划和看视频',
    action: status === 'vip' ? '续费' : '开通 VIP',
    open: () => { collapse(); open('pick') },
  }
  return { reminder, collapse }
}

export function blockPlan(e: Entitlement | null) {
  if (e?.status !== 'expired') return false
  showVipGate({ action: 'plan', status: e.status })
  return true
}
export function blockVideo(video?: { video_locked?: boolean }) {
  if (!video?.video_locked) return false
  showVipGate({ action: 'video' })
  return true
}
export function acceptGate(e: Entitlement | null, student: string): VipGate | null {
  if (!e) return null
  if (e.status === 'expired') return { action: 'accept', status: e.status, student }
  if (e.studentLimit && e.boundStudents >= e.studentLimit)
    return { action: 'capacity', status: e.status, student, limit: e.studentLimit }
  return null
}
