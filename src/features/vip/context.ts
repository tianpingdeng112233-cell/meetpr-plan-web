import { createContext, useContext } from 'react'
import type { Entitlement } from '../../api/vip'
import { showVipGate, type VipGate } from '../../api/vipGate'

export const VipContext = createContext<{
  state: Entitlement | null
  enforced: boolean | null
  observeStudent: (studentId: string) => (() => void) | void
  open: (page: 'account' | 'pick') => void
  refresh: () => void
  paidVersion: number
  overviewVersion: number
}>({
  state: null,
  enforced: null,
  observeStudent: () => {},
  open: () => {},
  refresh: () => {},
  paidVersion: 0,
  overviewVersion: 0,
})
export const useVip = () => useContext(VipContext)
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
