import { expect, it } from 'vitest'
import { placeWallPopover, meetMarkerWidth } from './wallLayout'

it('right-aligns to the anchor on overflow and keeps the panel inside the viewport', () => {
  const size = { width: 290, height: 160 }
  const viewport = { width: 1280, height: 800 }
  const anchor = { left: 1210, right: 1260, top: 80, bottom: 104 }
  expect(placeWallPopover(anchor, size, viewport)).toEqual({ left: 970, top: 108 })
  expect(placeWallPopover({ ...anchor, right: 1280 }, size, viewport).left).toBe(982)
})

it('reserves space for the date below a two-character name and for longer names', () => {
  expect(meetMarkerWidth('小王', '12月20日', 8).preferred).toBeGreaterThanOrEqual(6 * 12)
  expect(meetMarkerWidth('一二三四五六', '12月20日', 16).preferred).toBeGreaterThanOrEqual(6 * 14 + 16)
})
