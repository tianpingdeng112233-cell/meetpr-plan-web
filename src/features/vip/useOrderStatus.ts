import { useEffect, useRef, useState } from 'react'
import { lookupOrder, type Checkout, type Receipt } from '../../api/vip'

export function useOrderStatus(order: Checkout | null, hasQr: boolean, onResult: (r: Receipt) => void) {
  const [notice, setNotice] = useState('')
  const result = useRef(onResult)
  result.current = onResult
  const check = useRef<(active: boolean) => Promise<void>>()
  useEffect(() => {
    setNotice('')
    if (!order) return
    const end = Date.parse(order.expiresAt)
    let live = true,
      busy = false,
      finished = false,
      activeQueued = false
    let timer: number
    const schedule = () => {
      timer = window.setTimeout(() => void read(false), Math.min(2000, Math.max(0, end - Date.now())))
    }
    async function read(active: boolean) {
      if (!order || !live || finished) return
      if (busy) {
        if (active) activeQueued = true
        return
      }
      busy = true
      window.clearTimeout(timer)
      const atDeadline = Date.now() >= end
      try {
        const r = await lookupOrder(order.orderId, active)
        if (!live) return
        if (r.status !== 'pending') {
          finished = true
          // A lookup started before expiry can return after the refresh action appears.
          if (hasQr && r.status === 'closed' && Date.now() >= end) {
            setNotice('')
            return
          }
          result.current(r)
        } else if (active) setNotice('暂未查到付款结果')
      } catch {
        if (live && (active || atDeadline)) setNotice('暂时无法查询付款结果')
      } finally {
        busy = false
        if (live && !finished && activeQueued) {
          activeQueued = false
          void read(true)
        } else if (live && !finished && !atDeadline) schedule()
      }
    }
    check.current = read
    schedule()
    return () => {
      live = false
      window.clearTimeout(timer)
      check.current = undefined
    }
  }, [order, hasQr])
  return { notice, refresh: () => void check.current?.(true) }
}
