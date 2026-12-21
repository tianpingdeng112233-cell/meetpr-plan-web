import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { Point } from './replyBoxLayout'

interface Gesture {
  move: (point: Point) => void
  finish: (point: Point) => void
  cancel: () => void
}

// Listeners stay on the original capturing handle. A release consumes its own
// coordinates even when the last move is still waiting for an animation frame.
export function usePointerDrag(enabled = true) {
  const stop = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => stop.current?.(), [enabled])
  return (event: ReactPointerEvent<HTMLElement>, cursor: string, start: (origin: Point) => Gesture) => {
    if (!enabled || event.button !== 0 || event.isPrimary === false || stop.current) return
    event.preventDefault()
    event.stopPropagation()
    const target = event.currentTarget, id = event.pointerId
    const point = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY })
    target.setPointerCapture(id)
    const gesture = start(point(event))
    // Pointer capture keeps the handle as the target even outside its bounds.
    // Changing inherited styles at the document root restyles the whole workbench.
    const previousCursor = target.style.cursor
    target.style.cursor = cursor
    let frame = 0
    let latest = point(event)
    function move(e: PointerEvent) {
      if (e.pointerId !== id) return
      latest = point(e)
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0
        gesture.move(latest)
      })
    }
    function cleanup() {
      cancelAnimationFrame(frame)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', finish)
      target.removeEventListener('pointercancel', cancel)
      target.removeEventListener('lostpointercapture', cancel)
      window.removeEventListener('blur', blur)
      if (target.hasPointerCapture?.(id)) target.releasePointerCapture(id)
      target.style.cursor = previousCursor
      stop.current = null
    }
    function finish(e: PointerEvent) {
      if (e.pointerId !== id) return
      cleanup()
      gesture.finish(point(e))
    }
    function cancel(e?: PointerEvent) {
      if (e && e.pointerId !== id) return
      cleanup()
      gesture.cancel()
    }
    const blur = () => cancel()
    window.addEventListener('blur', blur)
    stop.current = cancel
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', finish)
    target.addEventListener('pointercancel', cancel)
    target.addEventListener('lostpointercapture', cancel)
  }
}
