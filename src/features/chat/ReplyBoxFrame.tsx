import { useContext, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { S } from '../../i18n/strings'
import { ReplyVideoLayout } from './ReplyVideoLayout'
import {
  buildDropZones, clamp, directions, fitBelowVideo, fitFloating, hitDropZone, inRail, readReplyLayout, resizeBox, resolveDock, writeReplyLayout,
  type Direction, type Point, type Rect, type ReplyLayout,
} from './replyBoxLayout'
import { usePointerDrag } from './usePointerDrag'

type Drag = { rect: Rect; zones: ReturnType<typeof buildDropZones>; target: ReturnType<typeof hitDropZone> }

export function ReplyBoxFrame({ children, visible }: { children: ReactNode; visible: boolean }) {
  const frame = useRef<HTMLDivElement>(null)
  const [pref, setPref] = useState(readReplyLayout)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [resize, setResize] = useState<Rect | null>(null)
  const [bounds, setBounds] = useState(() => ({ width: window.innerWidth, height: window.innerHeight, panelHeight: window.innerHeight, workspaceLeft: 0, railLeft: window.innerWidth }))
  const { video, reserve } = useContext(ReplyVideoLayout)
  const startDrag = usePointerDrag(visible)
  useLayoutEffect(() => {
    const panel = frame.current!.closest('.chat-main-panel')
    const blocked = panel?.querySelector('.chat-blocked')
    const sidebar = panel?.closest('.unified-rail')
    const workspace = sidebar?.closest('.block-layout')
    const measure = () => setBounds({
      width: window.innerWidth, height: window.innerHeight,
      workspaceLeft: workspace?.getBoundingClientRect().left ?? 0,
      railLeft: sidebar?.getBoundingClientRect().left ?? window.innerWidth,
      panelHeight: (panel?.getBoundingClientRect().height ?? window.innerHeight) - (blocked?.getBoundingClientRect().height ?? 0),
    })
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    if (panel) observer?.observe(panel)
    if (blocked) observer?.observe(blocked)
    if (sidebar) observer?.observe(sidebar)
    if (workspace) observer?.observe(workspace)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [visible])

  const leftSpace = video ? video.left - video.workspaceLeft - 8 : 0
  const dock = resolveDock(pref.dock, !!video, leftSpace)
  const rail = inRail(dock)
  const size = resize ?? (dock === 'float' ? pref.floating : pref.sizes[dock])
  const maxRailHeight = Math.max(110, bounds.panelHeight - 80)
  const maxBelowHeight = Math.max(120, (video?.fullHeight ?? bounds.height) - 360 - 8)
  const belowHeight = clamp(size?.height ?? 190, 120, maxBelowHeight)
  const reservation = visible && dock === 'video-below' ? belowHeight + 8 : 0
  useLayoutEffect(() => { reserve(reservation); return () => reserve(0) }, [reserve, reservation])

  const center = video ? video.left + video.width / 2 : bounds.width / 2
  const belowVideo = { center, railLeft: bounds.railLeft, workspaceLeft: bounds.workspaceLeft }
  let style: CSSProperties
  if (drag) style = { ...drag.rect, position: 'fixed' }
  else if (rail) style = { height: size && clamp(size.height, 110, maxRailHeight), maxHeight: maxRailHeight }
  else if (dock === 'video-below' && video) {
    style = { position: 'fixed', ...fitBelowVideo(size?.width ?? 400, belowVideo), top: video.top + video.height + 8, height: belowHeight }
  } else if (dock === 'video-left' && video) {
    const width = clamp(size?.width ?? 400, 280, leftSpace)
    const bottom = video.top + video.height
    const height = clamp(size?.height ?? 190, 120, bottom)
    style = { position: 'fixed', left: video.left - 8 - width, top: bottom - height, width, height }
  } else style = { position: 'fixed', ...fitFloating(resize ?? pref.floating, bounds) }

  function commit(next: ReplyLayout) {
    setPref(next)
    writeReplyLayout(next)
  }
  const focus = () => frame.current?.querySelector('textarea')?.focus({ preventScroll: true })

  function moveBox(event: PointerEvent<HTMLElement>) {
    const box = frame.current!
    const panel = box.closest('.chat-main-panel')!
    const sidebar = box.closest('.unified-rail')
    if (!sidebar) return
    startDrag(event, 'grabbing', origin => {
      const start = box.getBoundingClientRect()
      const zones = buildDropZones(sidebar.getBoundingClientRect(), panel.getBoundingClientRect().top, video, video?.workspaceLeft, video?.undockedLeft)
      const floating = fitFloating(pref.floating, bounds)
      // Preserve the grab point even when the saved floating size differs from the rail.
      const offset = { x: clamp(origin.x - start.left, 0, start.width) / Math.max(1, start.width) * floating.width, y: origin.y - start.top }
      const rectAt = (point: Point) => fitFloating({ ...floating, left: point.x - offset.x, top: point.y - offset.y }, bounds)
      setDrag({ rect: rectAt(origin), zones, target: hitDropZone(zones, origin) })
      return {
        move: point => setDrag({ rect: rectAt(point), zones, target: hitDropZone(zones, point) }),
        finish: point => {
          setDrag(null)
          if (point.x !== origin.x || point.y !== origin.y) {
            const target = hitDropZone(zones, point)
            const { left, top } = rectAt(point)
            commit(target ? { ...pref, dock: target } : { ...pref, dock: 'float', floating: { ...pref.floating, left, top } })
          }
          focus()
        },
        cancel: () => setDrag(null),
      }
    })
  }

  function resizeBoxFrom(event: PointerEvent<HTMLElement>, dir: Direction) {
    startDrag(event, dir + '-resize', origin => {
      const start = frame.current!.getBoundingClientRect()
      let maxWidth = dir.includes('w') ? start.right : bounds.width - start.left
      let maxHeight = dir.includes('n') ? start.bottom : bounds.height - start.top
      if (rail) maxHeight = maxRailHeight
      if (dock === 'video-left') maxWidth = leftSpace
      const limits = dock === 'video-below' ? { belowVideo, maxHeight: maxBelowHeight } : { maxWidth, maxHeight }
      const rectAt = (point: Point) => resizeBox(dock, dir, start, { x: point.x - origin.x, y: point.y - origin.y }, limits)
      return {
        move: point => setResize(rectAt(point)),
        finish: point => {
          const rect = rectAt(point)
          const horizontal = rect.width !== start.width
          const vertical = rect.height !== start.height
          if (horizontal || vertical) {
            // A vertical resize on a narrow screen must keep the saved width for a wider screen.
            if (dock === 'float') {
              const floating = { ...pref.floating }
              if (horizontal) { floating.left = rect.left; floating.width = rect.width }
              if (vertical) { floating.top = rect.top; floating.height = rect.height }
              commit({ ...pref, floating })
            } else {
              const previous = pref.sizes[dock] ?? { width: 400, height: 190 }
              const size = { width: horizontal ? rect.width : previous.width, height: vertical ? rect.height : previous.height }
              commit({ ...pref, sizes: { ...pref.sizes, [dock]: size } })
            }
          }
          setResize(null)
          focus()
        },
        cancel: () => setResize(null),
      }
    })
  }

  return <>
    <div ref={frame} className="reply-box-frame" data-dock={dock} data-detached={!!drag || !rail || undefined}
      data-sized={!!size || !!drag || !rail || undefined} style={style}>
      <div className="reply-box-grip" aria-hidden="true" onPointerDown={moveBox} onDoubleClick={() => {
        const sizes = { ...pref.sizes }
        delete sizes['rail-bottom']
        commit({ ...pref, dock: 'rail-bottom', sizes })
        focus()
      }}>⋯⋯</div>
      {children}
      {directions[dock].map(dir => <div key={dir} className="reply-box-edge" data-edge={dir} aria-hidden="true"
        style={{ cursor: dir + '-resize' }} onPointerDown={event => resizeBoxFrom(event, dir)} />)}
    </div>
    {drag?.zones.map(({ dock: target, ...rect }) => <div key={target} className="reply-drop-zone"
      data-active={target === drag.target || undefined} style={rect}>{S.chat.dropZone[target]}</div>)}
  </>
}
