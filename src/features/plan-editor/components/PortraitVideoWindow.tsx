import { useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { S } from '../../../i18n/strings'
import { ReplyVideoLayout } from '../../chat/ReplyVideoLayout'

/** One anchored portrait window for history playback and feedback. */
export function PortraitVideoWindow({ title, label = S.video.trainingVideo, positionLabel, anchor, onClose, children }: {
  title: string; label?: string; positionLabel?: string; anchor: RefObject<HTMLElement>; onClose: () => void; children: ReactNode
}) {
  const player = useRef<HTMLDivElement>(null)
  const { reserved, reportVideo } = useContext(ReplyVideoLayout)
  const [position, setPosition] = useState({ top: 66, right: 413, fullWidth: 405, workspaceLeft: 0, availableHeight: 800 })
  useLayoutEffect(() => {
    const place = () => {
      const rect = anchor.current?.getBoundingClientRect()
      const top = Math.max(8, Math.min((rect?.top ?? 56) + 10, window.innerHeight - 120))
      const right = Math.max(16, Math.min((rect?.left ?? window.innerWidth) - 8, window.innerWidth - 8))
      const fullWidth = Math.max(1, Math.min(405, right - 8, (window.innerHeight - top - 112) * 9 / 16))
      const workspaceLeft = anchor.current?.closest('.block-layout')?.getBoundingClientRect().left ?? 0
      setPosition({ top, right, fullWidth, workspaceLeft, availableHeight: window.innerHeight - top - 8 })
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    if (anchor.current) observer?.observe(anchor.current)
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [anchor])
  const { top, right, fullWidth, workspaceLeft, availableHeight } = position
  // The header and transport each occupy 40px outside the 9:16 stage.
  const fullHeight = Math.min(availableHeight, fullWidth * 16 / 9 + 80)
  const height = reserved ? Math.max(1, Math.min(availableHeight - reserved, Math.max(360, fullHeight - reserved))) : undefined
  const width = height === undefined ? fullWidth : Math.min(fullWidth, Math.max(1, (height - 80) * 9 / 16))
  const left = right - width
  const undockedLeft = right - fullWidth
  useLayoutEffect(() => {
    const element = player.current!
    const report = () => {
      const rect = element.getBoundingClientRect()
      reportVideo({ left: rect.left, top: rect.top, width: rect.width, height: rect.height, fullHeight, workspaceLeft, undockedLeft })
    }
    report()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(report)
    observer?.observe(element)
    return () => observer?.disconnect()
  }, [top, left, width, height, fullHeight, workspaceLeft, undockedLeft, reportVideo])
  useLayoutEffect(() => () => reportVideo(null), [reportVideo])
  return <div ref={player} className="history-player" role="dialog" aria-label={label}
    style={{ top, left, width, height, maxHeight: `calc(100vh - ${top + 8}px)`, overflowY: 'auto' }}
    onMouseDown={event => {
      if ((event.target as HTMLElement).closest('button')) event.preventDefault()
      event.stopPropagation()
    }}>
    <header><b>{title}</b>{positionLabel && <small>{positionLabel}</small>}<button onClick={onClose} aria-label={S.video.closePlayer}><kbd>Esc</kbd> ×</button></header>
    {children}
  </div>
}
