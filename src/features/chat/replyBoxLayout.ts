export type Dock = 'rail-bottom' | 'rail-top' | 'video-below' | 'video-left' | 'float'
export type Direction = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Rect = Size & { left: number; top: number }
type DropZone = Rect & { dock: Exclude<Dock, 'float'> }

export interface ReplyLayout {
  dock: Dock
  sizes: Partial<Record<Exclude<Dock, 'float'>, Size>>
  floating: Rect
}
export const defaultReplyLayout: ReplyLayout = {
  dock: 'rail-bottom', sizes: {}, floating: { left: 0, top: 0, width: 400, height: 190 },
}
export const directions: Record<Dock, readonly Direction[]> = {
  'rail-bottom': ['n'], 'rail-top': ['s'],
  'video-below': ['n', 'e', 'w', 'nw', 'ne'], 'video-left': ['n', 'w', 'nw'],
  float: ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'],
}
export const clamp = (value: number, min: number, max: number) => Math.max(0, Math.min(max, Math.max(min, value)))
export const inRail = (dock: Dock) => dock === 'rail-bottom' || dock === 'rail-top'

export function resolveDock(dock: Dock, videoOpen: boolean, leftSpace = Infinity): Dock {
  if (dock === 'video-left' && leftSpace < 280) return 'rail-bottom'
  return !videoOpen && (dock === 'video-below' || dock === 'video-left') ? 'rail-bottom' : dock
}

export function fitFloating(rect: Rect, viewport: { width: number; height: number }): Rect {
  const width = clamp(rect.width, 280, viewport.width)
  const height = clamp(rect.height, 120, viewport.height)
  return { width, height, left: clamp(rect.left, 0, viewport.width - width), top: clamp(rect.top, 0, viewport.height - height) }
}

type BelowVideoBounds = { center: number; workspaceLeft: number; railLeft: number }
const railGap = 8

export function fitBelowVideo(requestedWidth: number, { center, workspaceLeft, railLeft }: BelowVideoBounds) {
  const right = railLeft - railGap
  const width = clamp(requestedWidth, 280, right - workspaceLeft)
  return { left: Math.min(Math.max(workspaceLeft, center - width / 2), right - width), width }
}

type ResizeLimits = { maxHeight: number } & ({ maxWidth: number } | { belowVideo: BelowVideoBounds })

export function resizeBox(dock: Dock, dir: Direction, start: Rect, delta: Point, limits: ResizeLimits): Rect {
  if (!directions[dock].includes(dir)) return start
  const west = dir.includes('w'), north = dir.includes('n')
  const horizontal = west || dir.includes('e')
  const travel = west ? -delta.x : delta.x
  const height = north || dir.includes('s') ? clamp(start.height + (north ? -delta.y : delta.y), inRail(dock) ? 110 : 120, limits.maxHeight) : start.height
  const top = start.top + (north ? start.height - height : 0)
  if ('belowVideo' in limits) {
    if (!horizontal) return { left: start.left, width: start.width, top, height }
    const { railLeft, center } = limits.belowVideo
    const roomOnRight = railLeft - railGap - center
    // The left edge travels half the width while centered, then takes all further growth.
    const leftReach = Math.max(start.width / 2, start.width - roomOnRight) + travel
    const width = Math.min(2 * leftReach, leftReach + roomOnRight)
    return { ...fitBelowVideo(width, limits.belowVideo), top, height }
  }
  const symmetric = dock === 'video-below'
  const width = horizontal ? clamp(start.width + travel * (symmetric ? 2 : 1), 280, limits.maxWidth) : start.width
  return { left: start.left + (symmetric ? (start.width - width) / 2 : west ? start.width - width : 0), top, width, height }
}

// availableWidth excludes open navigation/student columns; the breakpoint uses the full viewport.
export function displayRailWidth(saved: number | null, viewportWidth: number, availableWidth = viewportWidth) {
  if (saved === null) return viewportWidth <= 1280 ? 340 : 370
  return clamp(saved, 300, Math.max(300, Math.min(900, availableWidth - 420)))
}

export function buildDropZones(rail: Rect, chatTop: number, video: Rect | null, workspaceLeft = 0, undockedLeft = video?.left): DropZone[] {
  const bottom = rail.top + rail.height - 6
  const top = Math.min(chatTop + 4, bottom)
  const half = Math.max(0, (bottom - top) / 2)
  const railZone = { left: rail.left + 6, width: Math.max(0, rail.width - 12) }
  const zones: DropZone[] = [
    { ...railZone, dock: 'rail-top', top, height: Math.min(96, half) },
    { ...railZone, dock: 'rail-bottom', top: bottom - Math.min(124, half), height: Math.min(124, half) },
  ]
  if (video) {
    const bottom = video.top + video.height
    zones.push({ dock: 'video-below', left: video.left, top: Math.min(bottom - 80, rail.top + rail.height - 160), width: video.width, height: 160 })
    const leftEdge = (undockedLeft ?? video.left) - 8
    const width = Math.min(340, leftEdge - workspaceLeft)
    if (width >= 280) zones.push({ dock: 'video-left', left: leftEdge - width, width, top: bottom - 220, height: 220 })
  }
  return zones
}

export function hitDropZone(zones: DropZone[], point: Point) {
  return zones.find(z => point.x >= z.left && point.x <= z.left + z.width && point.y >= z.top && point.y <= z.top + z.height)?.dock ?? null
}

const replyKey = 'mpw.reply-box-layout'
const railKey = 'mpw.communication-rail-width'
const validSize = (size?: Size) => !!size && Number.isFinite(size.width) && size.width > 0 && Number.isFinite(size.height) && size.height > 0
export function readReplyLayout(): ReplyLayout {
  try {
    const value = JSON.parse(window.localStorage.getItem(replyKey) ?? 'null')
    if (!value || !Object.hasOwn(directions, value.dock)) return defaultReplyLayout
    const sizes: ReplyLayout['sizes'] = {}
    for (const dock of ['rail-top', 'rail-bottom', 'video-left', 'video-below'] as const) {
      if (validSize(value.sizes?.[dock])) sizes[dock] = value.sizes[dock]
    }
    const floating = value.floating
    return { dock: value.dock, sizes, floating: validSize(floating) && Number.isFinite(floating.left) && Number.isFinite(floating.top) ? floating : defaultReplyLayout.floating }
  } catch { return defaultReplyLayout }
}
export function writeReplyLayout(layout: ReplyLayout) {
  try {
    const json = JSON.stringify(layout, (_key, value) => typeof value === 'number' ? Math.round(value) : value)
    window.localStorage.setItem(replyKey, json)
  } catch { /* Use the in-memory layout. */ }
}
export function readRailWidth() {
  try {
    const width = Number(window.localStorage.getItem(railKey))
    return Number.isFinite(width) && width > 0 ? width : null
  } catch { return null }
}
export function writeRailWidth(width: number | null) {
  try {
    if (width === null) window.localStorage.removeItem(railKey)
    else window.localStorage.setItem(railKey, String(Math.round(width)))
  } catch { /* Use the in-memory width. */ }
}
