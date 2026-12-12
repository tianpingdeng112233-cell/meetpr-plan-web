import { afterEach, expect, it, vi } from 'vitest'
import {
  buildDropZones, defaultReplyLayout, displayRailWidth, fitBelowVideo, fitFloating, hitDropZone, readRailWidth, readReplyLayout, resizeBox,
  resolveDock, writeRailWidth, writeReplyLayout, type Dock, type Direction,
} from './replyBoxLayout'

afterEach(() => vi.unstubAllGlobals())

it.each(['video-below', 'video-left'] as const)('restores %s when a video opens again', dock => {
  expect(resolveDock(dock, false)).toBe('rail-bottom')
  expect(resolveDock(dock, true)).toBe(dock)
})
it('temporarily returns to the rail when the left-side box cannot fit', () => {
  expect(resolveDock('video-left', true, 279)).toBe('rail-bottom')
  expect(resolveDock('video-left', true, 280)).toBe('video-left')
})
it('keeps a non-video preference when the player closes', () => {
  expect(resolveDock('float', false)).toBe('float')
  expect(resolveDock('rail-top', false)).toBe('rail-top')
})

const start = { left: 300, top: 200, width: 400, height: 200 }
const limits = { maxWidth: 900, maxHeight: 320 }
it.each<[Dock, Direction, number, number, number[]]>([
  ['rail-bottom', 'n', 80, 160, [300, 290, 400, 110]],
  ['rail-top', 's', 80, 240, [300, 200, 400, 320]],
  ['video-below', 'nw', -80, -30, [220, 170, 560, 230]],
  ['video-below', 'e', -200, 0, [360, 200, 280, 200]],
  ['video-left', 'nw', -40, 40, [260, 240, 440, 160]],
  ['float', 'se', 25, -150, [300, 200, 425, 120]],
  ['float', 'nw', 1000, 1000, [420, 280, 280, 120]],
  ['float', 'sw', -50, 70, [250, 200, 450, 270]],
  ['float', 'ne', 90, -30, [300, 170, 490, 230]],
  ['float', 'w', 30, 40, [330, 200, 370, 200]],
  ['float', 'e', 30, 40, [300, 200, 430, 200]],
  ['float', 's', 30, 40, [300, 200, 400, 240]],
  ['float', 'n', 30, 40, [300, 240, 400, 160]],
  ['rail-bottom', 'w', 100, 0, [300, 200, 400, 200]],
])('%s resized from %s by (%i, %i) respects the anchored edges', (dock, dir, x, y, expected) => {
  const [left, top, width, height] = expected
  expect(resizeBox(dock, dir, start, { x, y }, limits)).toEqual({ left, top, width, height })
})

it('uses the existing responsive widths until the coach sets a width', () => {
  expect(displayRailWidth(null, 1280)).toBe(340)
  expect(displayRailWidth(null, 1281)).toBe(370)
  expect(displayRailWidth(820, 1440, 1110)).toBe(690)
})

const below = { center: 1266.5, workspaceLeft: 240, railLeft: 1401 }
it('centers below the video until the box needs to shift left of the rail', () => {
  expect(fitBelowVideo(496, { ...below, center: 1000 })).toEqual({ left: 752, width: 496 })
  expect(fitBelowVideo(496, below)).toEqual({ left: 897, width: 496 })
  expect(fitBelowVideo(496, { center: 492, workspaceLeft: 80, railLeft: 604 })).toEqual({ left: 100, width: 496 })
})
it('fits the saved width between the workspace and the rail and restores it when space returns', () => {
  const narrow = { center: 492, workspaceLeft: 240, railLeft: 604 }
  expect(fitBelowVideo(496, narrow)).toEqual({ left: 240, width: 356 })
  expect(fitBelowVideo(496, below).width).toBe(496)
})
it('grows symmetrically up to the rail gap, then grows only to the left', () => {
  const belowVideo = { center: 1193, workspaceLeft: 840, railLeft: 1401 }
  const bounds = { maxHeight: 320, belowVideo }
  const centered = { ...start, left: 1013, width: 360 }
  const pinned = { ...start, left: 953, width: 440 }
  expect(resizeBox('video-below', 'e', centered, { x: 60, y: 0 }, bounds)).toEqual(pinned)
  expect(resizeBox('video-below', 'nw', pinned, { x: -40, y: -10 }, bounds))
    .toEqual({ left: 913, top: 190, width: 480, height: 210 })
  expect(resizeBox('video-below', 'e', pinned, { x: 500, y: 0 }, bounds))
    .toEqual({ ...start, left: 840, width: 553 })
  expect(resizeBox('video-below', 'w', pinned, { x: 60, y: 0 }, bounds)).toEqual(centered)
})
it('clamps the rail for display and restores the saved width when space returns', () => {
  expect([1920, 1000, 1920].map(width => displayRailWidth(820, width))).toEqual([820, 580, 820])
  expect(displayRailWidth(99, 1920)).toBe(300)
  expect(displayRailWidth(1000, 1920)).toBe(900)
})

it('fits floating coordinates and dimensions for display without changing the saved frame', () => {
  const saved = { left: 620, top: 510, width: 720, height: 360 }
  expect(fitFloating(saved, { width: 600, height: 540 })).toEqual({ left: 0, top: 180, width: 600, height: 360 })
  expect(fitFloating(saved, { width: 1440, height: 900 })).toEqual({ left: 620, top: 510, width: 720, height: 360 })
})

const rail = { left: 1070, top: 100, width: 370, height: 800 }
const video = { left: 660, top: 110, width: 400, height: 760 }
it('offers eligible targets and hits each zone at its center', () => {
  const zones = buildDropZones(rail, 330, video)
  expect(zones.map(z => z.dock).sort()).toEqual(['rail-bottom', 'rail-top', 'video-below', 'video-left'])
  for (const z of zones) {
    expect(hitDropZone(zones, { x: z.left + z.width / 2, y: z.top + z.height / 2 })).toBe(z.dock)
  }
  expect(hitDropZone(zones, { x: 100, y: 100 })).toBeNull()
})
it('omits unavailable player targets', () => {
  expect(buildDropZones(rail, 330, video, 400).map(z => z.dock)).not.toContain('video-left')
  expect(buildDropZones(rail, 330, null).map(z => z.dock).sort()).toEqual(['rail-bottom', 'rail-top'])
  expect(buildDropZones(rail, 330, { ...video, left: 279 }).map(z => z.dock)).not.toContain('video-left')
})
it('round-trips per-dock sizes and floating coordinates', () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) })
  const pref = { ...defaultReplyLayout, dock: 'float' as const, floating: start, sizes: { 'video-left': { width: 345, height: 145 } } }
  writeReplyLayout(pref)
  expect(readReplyLayout()).toEqual(pref)
})
it('uses defaults for malformed storage', () => {
  vi.stubGlobal('localStorage', { getItem: () => '{' })
  expect(readReplyLayout()).toEqual(defaultReplyLayout)
})
it('writes whole pixels for dock sizes, the floating frame and rail width', () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { setItem: (key: string, value: string) => storage.set(key, value) })
  writeReplyLayout({
    dock: 'video-below',
    sizes: { 'video-below': { width: 496.000244140625, height: 189.8 }, 'rail-top': { width: 370.2, height: 120.5 } },
    floating: { left: 88.2, top: 99.9, width: 400.6, height: 190.3 },
  })
  writeRailWidth(518.9998779296875)
  expect(JSON.parse(storage.get('mpw.reply-box-layout')!)).toEqual({
    dock: 'video-below',
    sizes: { 'video-below': { width: 496, height: 190 }, 'rail-top': { width: 370, height: 121 } },
    floating: { left: 88, top: 100, width: 401, height: 190 },
  })
  expect(storage.get('mpw.communication-rail-width')).toBe('519')
})
it('works when browser storage is unavailable', () => {
  const denied = () => { throw new Error('storage denied') }
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied })
  expect(readReplyLayout()).toEqual(defaultReplyLayout)
  expect(() => writeReplyLayout(defaultReplyLayout)).not.toThrow()
  expect(readRailWidth()).toBeNull()
  expect(() => writeRailWidth(570)).not.toThrow()
})
