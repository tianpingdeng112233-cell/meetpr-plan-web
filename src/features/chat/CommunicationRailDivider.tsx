import { useLayoutEffect, useRef, type RefObject } from 'react'
import { S } from '../../i18n/strings'
import { displayRailWidth, readRailWidth, writeRailWidth } from './replyBoxLayout'
import { usePointerDrag } from './usePointerDrag'

export function CommunicationRailDivider({ rail, collapsed }: { rail: RefObject<HTMLElement>; collapsed: boolean }) {
  const saved = useRef<number | null>(null)
  const startDrag = usePointerDrag(!collapsed)
  const available = () => rail.current?.closest('.block-layout')?.getBoundingClientRect().width || window.innerWidth
  const display = (width: number | null) => displayRailWidth(width, window.innerWidth, available())
  const apply = (width: number) => rail.current?.style.setProperty('--communication-width', width + 'px')

  useLayoutEffect(() => {
    saved.current = readRailWidth()
    const refresh = () => apply(display(saved.current))
    refresh()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refresh)
    const layout = rail.current?.closest('.block-layout')
    if (layout) observer?.observe(layout)
    window.addEventListener('resize', refresh)
    return () => { observer?.disconnect(); window.removeEventListener('resize', refresh) }
  }, [rail])

  if (collapsed) return null
  return <div className="communication-rail-divider" role="separator" aria-label={S.block.communication} aria-orientation="vertical"
    onPointerDown={event => startDrag(event, 'ew-resize', origin => {
      const start = rail.current!.getBoundingClientRect().width
      const widthAt = (x: number) => display(start + origin.x - x)
      return {
        move: point => apply(widthAt(point.x)),
        finish: point => {
          if (point.x === origin.x) { apply(display(saved.current)); return }
          saved.current = widthAt(point.x)
          apply(saved.current)
          writeRailWidth(saved.current)
        },
        cancel: () => apply(display(saved.current)),
      }
    })}
    onDoubleClick={() => { saved.current = null; apply(display(null)); writeRailWidth(null) }} />
}
