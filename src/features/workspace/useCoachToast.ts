import { useCallback, useEffect, useState } from 'react'

// Keep actions (notably paste undo) in their owning editor. An empty
// meetpr:toast clears the previous receipt before a local one takes its place.
// Chat and video send text instead, which CoachShell renders itself.
export function useCoachToast<T = string>(defaultDuration: number) {
  const [receipt, setReceipt] = useState<{ value: T; duration: number } | null>(null)
  const clear = useCallback(() => setReceipt(null), [])
  useEffect(() => {
    window.addEventListener('meetpr:toast', clear)
    return () => window.removeEventListener('meetpr:toast', clear)
  }, [clear])
  const show = useCallback((value: T, duration = defaultDuration) => {
    window.dispatchEvent(new CustomEvent('meetpr:toast'))
    setReceipt({ value, duration })
  }, [defaultDuration])
  useEffect(() => {
    if (!receipt) return
    const timer = window.setTimeout(clear, receipt.duration)
    return () => window.clearTimeout(timer)
  }, [receipt, clear])
  return [receipt?.value, show, clear] as const
}
