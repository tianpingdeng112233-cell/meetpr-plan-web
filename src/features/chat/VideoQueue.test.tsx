import { installLocalStorageMock } from '../../test/localStorageMock'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { VipProvider } from '../vip/VipWorkspace'
import { VideoQueue } from './VideoQueue'
import type { FeedbackEntry } from '../plan-editor/feedbackModel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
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
