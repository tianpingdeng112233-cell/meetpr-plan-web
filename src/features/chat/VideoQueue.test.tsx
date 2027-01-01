import { installLocalStorageMock } from '../../test/localStorageMock'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { VipProvider } from '../vip/VipWorkspace'
import { VideoQueue, videoDate } from './VideoQueue'
import { blockWeeks } from '../plan-editor/blockGridTestUtils'
import { deriveVideoFeedback, type FeedbackEntry } from '../plan-editor/feedbackModel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('videoDate in Shanghai', () => {
  beforeAll(() => {
    vi.stubEnv('TZ', 'Asia/Shanghai')
    return () => vi.unstubAllEnvs()
  })

  it.each([
    ['06:57', '2026-12-21T22:57:00Z', '2026-12-22'],
    ['03:59', '2026-12-21T19:59:00Z', '2026-12-21'],
    ['04:00', '2026-12-21T20:00:00Z', '2026-12-22'],
    ['created_at fallback', null, '2026-12-22'],
    ['date only', '2026-12-21', '2026-12-21'],
  ])('returns the training day for %s', (_, logged_at, expected) => {
    expect(videoDate({ inPlan: false, video: {
      id: 'v1', filename: '', set_log_id: null, plan_exercise_id: null, content_type: 'video/mp4', size_bytes: 1,
      logged_at, created_at: '2026-12-21T22:57:00Z',
    } })).toBe(expected)
  })
})

it.each([true, false])('shows locks only when billing is enabled (%s), expands on hover, and pages by date', async billingEnforced => {
  installLocalStorageMock()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ billingEnforced, status: 'trial' })))
  const entries: FeedbackEntry[] = Array.from({ length: 9 }, (_, i) => ({ inPlan: true, week: 3, day: 1, video: {
    id: `v${i}`, filename: '', set_log_id: null, plan_exercise_id: null, content_type: 'video/mp4', size_bytes: 1,
    created_at: i === 8 ? '2026-11-08' : '2026-11-09', logged_at: null, exercise_name: '深蹲', set_index: i,
    viewed_at: i === 0 ? '2026-11-10' : null, video_locked: i === 1,
  } }))
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const open = vi.fn()
  try {
    await act(async () => root.render(<VipProvider><VideoQueue entries={entries} activeId="v0" onOpen={open} /></VipProvider>))
    expect(host.querySelectorAll('[data-feedback-video]')).toHaveLength(2)
    expect(host.querySelector('[data-feedback-video="v0"]')?.textContent).toContain('已看')
    const badge = host.querySelector('[data-feedback-video="v1"] em')!
    expect(badge.textContent).toBe(billingEnforced ? 'VIP' : '待看')
    expect(Boolean(badge.querySelector('svg'))).toBe(billingEnforced)
    const expand = host.querySelector('.video-queue-expand')!
    await act(async () => expand.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
    expect(host.querySelectorAll('[data-feedback-video]')).toHaveLength(8)
    await act(async () => host.querySelector<HTMLButtonElement>('[data-feedback-video="v3"]')!.click())
    expect(open).toHaveBeenCalledWith(entries[3])
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="前一天"]')!.click())
    expect(host.querySelectorAll('[data-feedback-video]')).toHaveLength(1)
    expect(host.querySelector('[data-feedback-video="v8"]')).not.toBeNull()
  } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() }
})

it('072 formats video reps from the linked plan first and from video metadata outside the plan', () => {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0], { serverRowId: 'pe', reps: '力竭' })
  const clip = { filename: '', set_log_id: null, content_type: 'video/mp4', size_bytes: 1,
    created_at: '2026-11-09', logged_at: null, weight_kg: '45', set_index: 1, reps: 1 }
  const { entries } = deriveVideoFeedback(weeks, [
    { ...clip, id: 'extra', plan_exercise_id: 'pe', to_failure: false },
    { ...clip, id: 'past', plan_exercise_id: 'past', to_failure: true },
  ])
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    act(() => root.render(<VideoQueue entries={entries} onOpen={vi.fn()} />))
    expect(Array.from(host.querySelectorAll('[data-feedback-video] span > small'), el => el.textContent))
      .toEqual(['45 kg × 力竭', '45 kg × 力竭'])
  } finally { act(() => root.unmount()) }
})
