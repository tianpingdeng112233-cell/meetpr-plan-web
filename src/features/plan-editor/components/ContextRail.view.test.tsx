import { PlanWorkspace } from '../../workspace/PlanWorkspace'
import type { OneRmUpdate } from '../../../api/overviewAlerts'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { isReloadBlocked } from '../../../reloadSafety'
import { CoachMeetResultsProvider } from './CoachMeetResults'
import { StudentProfileCard } from './StudentProfile'
import { ContextRailView, Profile } from './ContextRail'
import { RequestsPanel } from '../../workspace/RequestsPage'
import { setLocale } from '../../../i18n/strings'
import type { DayCol } from '../types'
import type { AuthUser, CoachStudent, ExerciseStatsOverview, StudentOnboardingProfile } from '../../../api/types'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const profile = {
  gender: 'male', training_years: 3, training_days: [1, 2, 3],
  squat_stance: 'high_bar', deadlift_style: 'sumo', bench_grip: 'standard',
  squat_1rm_kg: '240', bench_1rm_kg: '100', deadlift_1rm_kg: '270',
  injury_areas: [], injury_notes: '', is_competing: false,
  competition_date: null, target_weight_class: null, note_to_coach: '',
} as unknown as StudentOnboardingProfile

const overview = {
  exercises: [], one_rm: { squat: '240', bench: '100', deadlift: '270' },
  e1rm: {
    squat: { value: '221.50', computed_at: '2026-07-27' },
    bench: null,
    deadlift: { value: '228.50', computed_at: '2026-07-27' },
  },
  last_trained_at: null,
  recent_4w: { trained_days: 0, total_planned_days: 0, completion_rate: 0 },
} as ExerciseStatsOverview

const day: DayCol = { dow: 0, dowLabel: '周一', dateLabel: '8/3', rest: false, rows: [] }

describe('context rail view at day level', () => {
  it('leads the band with rolling e1RMs and labels training 1RMs in the profile', () => {
    const host = document.createElement('div')
    const root = createRoot(host)

    act(() => root.render(
      <ContextRailView studentName="史俊义" day={day} row={null}
        profile={profile} detail={null} overview={overview} onClose={() => {}} />,
    ))

    const band = host.querySelector('[data-metric-band]')!
    expect(band.textContent).toContain('221.5')
    expect(band.textContent).toContain('深蹲 e1RM')
    expect(band.textContent).toContain('硬拉 e1RM')
    // Untrained family reads a dash instead of the training baseline.
    expect(band.textContent).toContain('—')
    expect(band.textContent).not.toContain('100')

    // The profile row names the training baseline.
    const body = host.querySelector('.rail-body')!
    expect([...body.querySelectorAll('dt')].map(term => term.textContent)).toContain('训练 1RM')
    expect(body.textContent).toContain('深蹲240卧推100硬拉270')

    act(() => root.unmount())
  })
})

const meet = {
  id: 'meet-1', meet_date: '2026-12-05', name: '全国力量举锦标赛', federation: 'IPF',
  weight_class: '83', equipment: 'raw', place: 3, entry_mode: 'best', squat_best_kg: '245.00',
  bench_best_kg: '100.00', deadlift_best_kg: '275.00', total_kg: '620.00', gl_points: '94.26', is_total_pr: true,
}
const items = [meet, { ...meet, id: 'meet-2', meet_date: '2026-06-14', name: '公开赛', place: null, total_kg: null, gl_points: null }]
const meetPath = '/api/coach/students/student-1/meet-results'

function StudentHistory({ studentId }: { studentId: string }) {
  return <CoachMeetResultsProvider studentId={studentId}>
    {/* Spec 042: the profile (with meet results) moved from the history tab to the top-bar card. */}
    <StudentProfileCard student={{ id: studentId, display_name: '李同学', alias: null, bond_status: 'active', service_until: null, ended_at: null } as unknown as CoachStudent}
      studentName="李同学" profile={profile} />
  </CoachMeetResultsProvider>
}

describe('student profile and meet results', () => {
  const fetchMock = vi.fn<typeof fetch>()
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    vi.stubGlobal('localStorage', { getItem: () => null })
    vi.stubGlobal('fetch', fetchMock.mockReset())
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    setLocale('zh')
    vi.unstubAllGlobals()
  })
  const showRail = async (studentId = 'student-1') => {
    await act(async () => root.render(
      <StudentHistory key={studentId} studentId={studentId} />,
    ))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
  }
  const button = (name: string) => [...document.body.querySelectorAll('button')].find(el => el.textContent === name)

  const change = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const press = (input: HTMLInputElement, key: string) => act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  const edit = (label: string) => {
    act(() => button(label)!.click())
    return document.body.querySelector<HTMLInputElement>('.training-rm input')!
  }

  describe('top-bar profile in the workspace', () => {
    const student = { id: 'student-1', display_name: '林可', bond_status: 'active', status: 'active' }
    const toggle = () => act(() => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
    const write = vi.fn<() => Promise<Response>>()
    const read = vi.fn<(path: string) => Promise<Response>>()
    const delayResponse = (request: typeof read | typeof write) => {
      let finish!: (response: Response) => void
      request.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve }))
      return (response: Response) => act(async () => finish(response))
    }
    const update = { id: 'u', student_id: student.id, lift: 'squat', from_kg: '152.50', to_kg: '155.00',
      source: 'training', source_date: '2026-12-29', created_at: '2026-12-29T12:00:00Z' } as const
    let updates: OneRmUpdate[] = []
    const poll = async (next: OneRmUpdate[] = [update]) => {
      updates = next
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    }
    const dismissed: (string | null)[] = []
    const view = async () => {
      if (!document.querySelector('.training-alert-action')) {
        await act(async () => host.querySelector<HTMLButtonElement>('.training-alert-bell')!.click())
      }
      await act(async () => document.querySelector<HTMLButtonElement>('[data-kind=one_rm] .training-alert-action')!.click())
    }
    const start = async (initial = profile, students = [student], unreadStudent?: typeof student) => {
      read.mockImplementation(async () => Response.json(initial))
      sessionStorage.setItem('meetpr.workspace.coach', JSON.stringify({ login: null, view: 'editor', studentId: student.id }))
      vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn(), length: 0 })
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
      fetchMock.mockImplementation(async (url, init) => {
        const path = String(url).split('?')[0]
        if (path.endsWith('/alert-states') && init?.method === 'POST') {
          const { action, keys } = JSON.parse(String(init.body))
          if (action === 'dismissed' && keys.includes('onerm:u')) {
            dismissed.push(document.querySelector('.student-profile-card button.flash')?.textContent ?? null)
          }
          return new Response(null, { status: 204 })
        }
        if (path.endsWith('/one-rm')) return write()
        if (path.endsWith('/conversations') && unreadStudent) return Response.json({ conversations: [{
          id: 'chat', other_party: unreadStudent, unread_count: 1, last_message: null, last_message_at: null,
          my_last_read: null, other_last_read: null,
        }] })
        if (path.endsWith('/onboarding')) return read(path)
        if (path.endsWith('/exercise-stats')) return Response.json(overview)
        if (path.endsWith('/overview-alerts')) return Response.json({ training: [], plan_ending: [], one_rm_updates: updates })
        if (path.endsWith('/plan-templates')) return Response.json(init?.method === 'POST'
          ? { id: 't', name: '模板 A', weeks_count: 1, content: { weeks: [{ days: [] }] } } : [])
        if (path.endsWith('/warmup-templates')) return Response.json([])
        return Response.json({ students, plans: [], exercises: [], stats: [], bind_requests: [], states: [],
          items: [], videos: [], conversations: [], current_plan_id: null })
      })
      await act(async () => root.render(<PlanWorkspace me={{ id: 'coach', role: 'coach' } as AuthUser} onLogout={() => {}} />))
      toggle()
    }
    afterEach(() => {
      sessionStorage.clear()
      vi.restoreAllMocks()
      write.mockReset()
      read.mockReset()
      updates = []
      dismissed.length = 0
    })
    it('shows three disabled cells only for a missing onboarding record', async () => {
      read.mockResolvedValueOnce(Response.json({ error: 'ONBOARDING_NOT_FOUND' }, { status: 404 }))
      await start()
      expect(read).toHaveBeenCalledWith('/api/students/student-1/onboarding')
      expect(document.querySelectorAll('.training-rm-cell:disabled')).toHaveLength(3)
      expect(document.querySelector('.panel-profile')?.textContent).toContain('学员未填写画像')
    })

    it.each([[404, 'OTHER'], [503, 'ONBOARDING_NOT_FOUND']] as const)('shows a load failure for %s %s', async (status, error) => {
      read.mockResolvedValueOnce(Response.json({ error }, { status }))
      await start()
      expect(document.querySelector('.panel-profile')?.textContent).toContain('记录载入失败')
      expect(document.querySelectorAll('.training-rm-cell')).toHaveLength(0)
    })

    it('reloads after the last update is withdrawn, even with a stale poll read in flight', async () => {
      const initial = { ...profile, squat_1rm_kg: '152.5' }
      await start(initial)
      read.mockResolvedValueOnce(Response.json({ ...profile, squat_1rm_kg: '155' }))
      await poll()
      expect(button('深蹲155')).toBeDefined()
      await poll([])
      expect(button('深蹲152.5')).toBeDefined()
      const finish = delayResponse(read)
      await poll()
      await poll([])
      await finish(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(button('深蹲152.5')).toBeDefined()
    })

    it('tracks changed and removed updates below an unchanged newest alert', async () => {
      await start()
      const older = { ...update, id: 'old', lift: 'bench', to_kg: '105', created_at: '2026-12-29T11:00:00Z' } as const
      read.mockResolvedValueOnce(Response.json({ ...profile, bench_1rm_kg: '105' }))
      await poll([update, older])
      expect(button('卧推105')).toBeDefined()
      read.mockResolvedValueOnce(Response.json({ ...profile, bench_1rm_kg: '110' }))
      await poll([update, { ...older, to_kg: '110' }])
      expect(button('卧推110')).toBeDefined()
      await poll()
      expect(button('卧推100')).toBeDefined()
    })

    it('keeps View actionable on failed reads and dismisses only once the current value flashes', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      read.mockImplementation(async () => Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      await poll()
      await view()
      expect(dismissed).toEqual([])
      expect(document.querySelector('.training-alert-count')?.textContent).toBe('1')
      expect(document.querySelector('.training-rm .flash')).toBeNull()
      expect(document.querySelector('dialog[open]')?.textContent).toContain('记录载入失败')
      await act(async () => button('知道了')!.click())
      toggle()
      read.mockImplementation(async () => Response.json({ ...profile, squat_1rm_kg: '157.5' }))
      await view()
      expect(dismissed).toEqual(['深蹲157.5'])
      expect(document.querySelector('.training-alert-count')).toBeNull()
    })

    it('keeps the alert while the cell is covered or the tab is hidden, then flashes and dismisses', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      read.mockImplementation(async () => Response.json({ ...profile, squat_1rm_kg: '155' }))
      const cover = document.body.appendChild(document.createElement('div'))
      const hit = vi.fn(() => cover as Element)
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hit })
      onTestFinished(() => {
        delete (document as { elementFromPoint?: unknown }).elementFromPoint
        cover.remove()
      })
      vi.useFakeTimers()
      onTestFinished(() => { vi.useRealTimers() })
      await poll()
      await view()
      await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
      expect(hit).toHaveBeenCalled()
      expect(dismissed).toEqual([])
      expect(document.querySelector('.training-alert-count')?.textContent).toBe('1')
      hit.mockImplementation(() => button('深蹲155')!)
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })
      expect(dismissed).toEqual(['深蹲155'])
    })

    it('blocks a build reload and a browser refresh while a 1RM draft is unsaved, saving or failed', async () => {
      // The browser's own refresh or tab close asks first, like the plan editor does.
      const leaving = () => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }
      await start(profile)
      expect([isReloadBlocked(), leaving()]).toEqual([false, false])
      const input = edit('卧推100')
      change(input, '105')
      expect([isReloadBlocked(), leaving()]).toEqual([true, true])
      write.mockImplementation(async () => Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      await press(input, 'Enter')
      toggle()
      expect([isReloadBlocked(), leaving()]).toEqual([true, true])
      toggle()
      await press(document.querySelector<HTMLInputElement>('.training-rm input')!, 'Escape')
      expect([isReloadBlocked(), leaving()]).toEqual([false, false])
    })

    it('reaches the cells from the student button with Tab and returns with Shift+Tab', async () => {
      await start(profile)
      const trigger = host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!
      const tab = (shiftKey = false) => act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }))
      })
      act(() => trigger.focus())
      tab()
      expect(document.activeElement).toBe(button('深蹲240'))
      tab()
      expect(document.activeElement).toBe(button('卧推100'))
      tab(true)
      tab(true)
      expect(document.activeElement).toBe(trigger)
    })

    it('reads again before flashing when a slow save of the same lift returns after an automatic raise', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      const finish = delayResponse(write)
      const input = edit('深蹲152.5')
      change(input, '153')
      await press(input, 'Enter')
      read.mockImplementation(async () => Response.json({ ...profile, squat_1rm_kg: '155' }))
      await poll([{ ...update, from_kg: '153.00' }])
      await view()
      expect(dismissed).toEqual([])
      // The save answers with what it wrote, which the raise has since replaced.
      await finish(Response.json({ ...profile, squat_1rm_kg: '153' }))
      expect(dismissed).toEqual(['深蹲155'])
      expect(button('深蹲155')).toBeDefined()
    })

    it('does not view an update that was withdrawn while its profile was loading', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      await poll()
      const finishRead = delayResponse(read)
      await view()
      await poll([])
      await finishRead(Response.json({ ...profile, squat_1rm_kg: '152.5' }))
      expect(dismissed).toEqual([])
      expect(document.querySelector('.student-profile-card button.flash')).toBeNull()
    })

    it('keeps the alert and draft while viewing an edited lift, then flashes the actual cell', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      const draft = edit('深蹲152.5')
      change(draft, '160')
      read.mockImplementation(async () => Response.json({ ...profile, squat_1rm_kg: '155' }))
      await poll()
      await view()
      expect(draft.value).toBe('160')
      expect(document.querySelector('.training-rm [role=status]')?.textContent).toContain('深蹲 155')
      expect(dismissed).toEqual([])
      await press(draft, 'Escape')
      expect(dismissed).toEqual(['深蹲155'])
      expect(document.activeElement).toBe(button('深蹲155'))
    })

    it('isolates an in-flight save from another athlete reached via View', async () => {
      const other = { ...student, id: 'student-2', display_name: '张可' }
      await start(profile, [student, other])
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      await poll([{ ...update, student_id: other.id }])
      await view()
      expect(dismissed).toEqual(['深蹲240'])
      expect(document.querySelector('.student-profile-card')?.textContent).toContain('张可')
      const second = edit('卧推100')
      change(second, '110')
      await finish(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      expect(second.value).toBe('110')
      expect(document.querySelector('.training-rm [role=alert]')).toBeNull()
      await poll([{ ...update, id: 'return' }])
      await view()
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('105')
      expect(document.querySelector('.training-rm [role=alert]')?.textContent).toBe('没保存上，再试一次')
    })

    it('ignores a stale polling GET delivered after a successful PUT and a fresh read', async () => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      const finishWrite = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      const finishRead = delayResponse(read)
      await poll()
      read.mockResolvedValueOnce(Response.json({ ...profile, squat_1rm_kg: '155', bench_1rm_kg: '105' }))
      await finishWrite(Response.json({ ...profile, bench_1rm_kg: '105' }))
      await finishRead(Response.json(profile))
      expect(button('深蹲155')).toBeDefined()
      expect(button('卧推105')).toBeDefined()
    })

    it('keeps polling the student selected via unread chat after abandoning a pending View', async () => {
      const other = { ...student, id: 'student-2', display_name: '张可' }
      await start(profile, [student, other], other)
      toggle()
      await poll()
      const finish = delayResponse(read)
      await view()
      await act(async () => host.querySelector<HTMLButtonElement>('.student-rail-row.unread')!.click())
      await finish(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(document.querySelector('.student-profile-card')).toBeNull()
      expect(dismissed).toEqual([])
      toggle()
      expect(document.querySelector('.student-profile-card')?.textContent).toContain('张可')
      expect(button('深蹲240')).toBeDefined()
      read.mockResolvedValueOnce(Response.json({ ...profile, squat_1rm_kg: '245' }))
      await poll([update, { ...update, id: 'b', student_id: other.id, from_kg: '240', to_kg: '245' }])
      expect(button('深蹲245')).toBeDefined()
    })

    it('does not reuse an abandoned View after switching away and back', async () => {
      const other = { ...student, id: 'student-2', display_name: '张可' }
      await start(profile, [student, other], other)
      toggle()
      await poll()
      const finish = delayResponse(read)
      await view()
      await act(async () => host.querySelector<HTMLButtonElement>('.student-rail-row.unread')!.click())
      read.mockImplementation(async () => Response.json({ ...profile, squat_1rm_kg: '157.5' }))
      await view()
      await finish(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(dismissed).toEqual(['深蹲157.5'])
      expect(document.querySelector('dialog[open]')).toBeNull()
    })

    it.each(['×', '全部清除'])('cancels pending View on %s and reports dismissal only once', async action => {
      await start()
      toggle()
      await poll([update, { ...update, id: 'older', lift: 'bench', created_at: '2026-12-28T12:00:00Z' }])
      const finish = delayResponse(read)
      await view()
      await act(async () => host.querySelector<HTMLButtonElement>('.training-alert-bell')!.click())
      await act(async () => button(action)!.click())
      expect(dismissed).toEqual([null])
      await finish(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(dismissed).toEqual([null])
      expect(document.querySelector('.student-profile-card')).toBeNull()
      expect(document.querySelector('dialog[open]')).toBeNull()
    })

    it('cancels View on clear all even if the original alert disappeared during a poll', async () => {
      await start()
      toggle()
      await poll()
      const finishOld = delayResponse(read)
      await view()
      const finishNew = delayResponse(read)
      await poll([{ ...update, id: 'v' }, { ...update, id: 'w' }])
      await act(async () => host.querySelector<HTMLButtonElement>('.training-alert-bell')!.click())
      await act(async () => button('全部清除')!.click())
      await finishNew(Response.json({ ...profile, squat_1rm_kg: '157.5' }))
      await finishOld(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(dismissed).toEqual([])
      expect(document.querySelector('.student-profile-card')).toBeNull()
      toggle()
      expect(button('深蹲157.5')).toBeDefined()
    })

    it('respects dismissal while View is still switching students', async () => {
      const other = { ...student, id: 'student-2', display_name: '张可' }
      await start(profile, [student, other])
      toggle()
      await poll([{ ...update, student_id: other.id }])
      const finishSwitch = delayResponse(read)
      await view()
      await act(async () => host.querySelector<HTMLButtonElement>('.training-alert-bell')!.click())
      await act(async () => button('×')!.click())
      await finishSwitch(Response.json(profile))
      expect(dismissed).toEqual([null])
      expect(document.querySelector('.student-profile-card')).toBeNull()
    })

    it('does not let a poll supersede a delayed cross-student View read', async () => {
      const other = { ...student, id: 'student-2', display_name: '张可' }
      await start(profile, [student, other])
      const target = { ...update, student_id: other.id }
      await poll([target])
      read.mockClear()
      const finishSwitch = delayResponse(read)
      const finishView = delayResponse(read)
      const finishDuplicate = delayResponse(read)
      await view()
      await finishSwitch(Response.json(profile))
      expect(read).toHaveBeenCalledTimes(2)
      expect(dismissed).toEqual([])
      await poll([target])
      await finishView(Response.json({ ...profile, squat_1rm_kg: '155' }))
      await finishDuplicate(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      expect(document.querySelector('dialog[open]')).toBeNull()
      expect(dismissed).toEqual(['深蹲155'])
      expect(read).toHaveBeenCalledTimes(2)
    })

    it.each(['View', 'open profile'])('applies a slow %s read despite three identical polls', async mode => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      if (mode === 'View') {
        toggle()
        await poll()
      }
      read.mockClear()
      const pending: ((response: Response) => void)[] = []
      read.mockImplementation(() => new Promise(resolve => { pending.push(resolve) }))
      if (mode === 'View') await view()
      else await poll()
      expect(pending).toHaveLength(1)
      for (let i = 0; i < 3; i++) {
        const previous = pending.shift()
        await poll()
        if (previous) await act(async () => previous(Response.json({ ...profile, squat_1rm_kg: '155' })))
      }
      expect(button('深蹲155')).toBeDefined()
      expect(dismissed).toEqual(mode === 'View' ? ['深蹲155'] : [])
      expect(read).toHaveBeenCalledOnce()
    })

    it('shares an in-flight poll with View across reordered updates and other students', async () => {
      await start()
      toggle()
      const older = { ...update, id: 'older', lift: 'bench', created_at: '2026-12-28T12:00:00Z' } as const
      read.mockClear()
      const finish = delayResponse(read)
      await poll([update, older])
      await view()
      await poll([{ ...update, id: 'other', student_id: 'student-2' }, older, { ...update, source: 'meet' }])
      await finish(Response.json({ ...profile, squat_1rm_kg: '155' }))
      expect(dismissed).toEqual(['深蹲155'])
      expect(read).toHaveBeenCalledOnce()
    })

    it.each(['View', 'automatic'])('retries a failed %s read on the next identical poll', async mode => {
      await start({ ...profile, squat_1rm_kg: '152.5' })
      if (mode === 'View') await poll()
      read.mockClear()
      read.mockResolvedValueOnce(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      if (mode === 'View') {
        await view()
        await act(async () => button('知道了')!.click())
      } else await poll()
      expect(read).toHaveBeenCalledOnce()
      read.mockResolvedValueOnce(Response.json({ ...profile, squat_1rm_kg: '155' }))
      await poll()
      expect(button('深蹲155')).toBeDefined()
      expect(read).toHaveBeenCalledTimes(2)
      expect(dismissed).toEqual([])
    })

    it('keeps a newer squat from polling when a delayed bench PUT returns old values', async () => {
      const initial = { ...profile, squat_1rm_kg: '152.5' }
      await start(initial)
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      read.mockResolvedValueOnce(Response.json({ ...initial, squat_1rm_kg: '155' }))
      await poll()
      expect(button('深蹲155')).toBeDefined()
      read.mockResolvedValueOnce(Response.json({ ...initial, squat_1rm_kg: '155', bench_1rm_kg: '105' }))
      await finish(Response.json({ ...initial, bench_1rm_kg: '105' }))
      await poll()
      expect(button('深蹲155')).toBeDefined()
      expect(button('卧推105')).toBeDefined()
      expect(read).toHaveBeenCalledTimes(3)
    })

    it.each([200, 503])('leaves focus in student search when saving returns %i', async status => {
      await start()
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      input.setSelectionRange(3, 3)
      await press(input, 'Enter')
      act(() => host.querySelector<HTMLButtonElement>('.student-rail header button')!.click())
      const search = host.querySelector<HTMLInputElement>('.student-rail input[type=search]')!
      act(() => search.focus())
      expect(document.activeElement).toBe(search)
      await finish(Response.json(status === 200 ? { ...profile, bench_1rm_kg: '105' } : { error: 'UNAVAILABLE' }, { status }))
      expect(document.activeElement === search).toBe(true)
      if (status === 200) expect(button('卧推105')).toBeDefined()
      else {
        expect(document.querySelector('.training-rm [role=alert]')).toBeTruthy()
        expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['105', 3, 3])
      }
    })

    it('restores the draft and 503 error after closing and reopening the card', async () => {
      await start()
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '102.5')
      await press(input, 'Enter')
      toggle()
      toggle()
      await finish(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      const draft = () => document.querySelector<HTMLInputElement>('.training-rm input')
      expect(draft()?.value).toBe('102.5')
      expect(document.querySelector('.training-rm [role=alert]')?.textContent).toBe('没保存上，再试一次')
      toggle()
      toggle()
      expect(draft()?.value).toBe('102.5')
      expect(document.querySelector('.training-rm [role=alert]')).toBeTruthy()
      write.mockResolvedValueOnce(Response.json({ ...profile, bench_1rm_kg: '102.50' }))
      await act(async () => button('保存')!.click())
      expect(button('卧推102.5')).toBeDefined()
    })

    it('keeps the write locked through a round trip to the template editor', async () => {
      await start()
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      for (const name of ['模板', '＋ 新建模板', '新建空白模板']) {
        await act(async () => button(name)!.click())
      }
      await act(async () => host.querySelector<HTMLButtonElement>('.template-page header button')!.click())
      toggle()
      expect(button('深蹲240')?.disabled).toBe(true)
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('105')
      act(() => button('保存')!.click())
      expect(write).toHaveBeenCalledOnce()
      await finish(Response.json({ ...profile, bench_1rm_kg: '105' }))
      expect(document.activeElement).toBe(button('卧推105'))
    })

    it('selects one baseline, validates decimals and cancels without writing or closing the card', async () => {
      await start()
      const squat = edit('深蹲240')
      expect(squat.getAttribute('aria-label')).toBe('深蹲 训练 1RM')
      expect([document.activeElement === squat, squat.selectionStart, squat.selectionEnd]).toEqual([true, 0, 3])
      for (const value of ['0', '-1', '701', '', '1e2', '100.123', '600.01']) {
        change(squat, value)
        expect(button('保存')?.disabled).toBe(true)
        await press(squat, 'Enter')
      }
      for (const value of ['0.01', '152.25', '600']) {
        change(squat, value)
        expect(button('保存')?.disabled).toBe(false)
      }
      act(() => {
        squat.blur()
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      })
      expect(squat.isConnected).toBe(true)
      expect(squat.value).toBe('600')
      const bench = edit('卧推100')
      expect(button('深蹲240')).toBeDefined()
      change(bench, '99')
      await press(bench, 'Escape')
      expect(document.activeElement).toBe(button('卧推100'))
      change(edit('硬拉270'), '285')
      act(() => button('取消')!.click())
      expect(document.activeElement).toBe(button('硬拉270'))
      expect(write).not.toHaveBeenCalled()
    })

    it('sends only the edited lift, locks while saving and updates just that cell and the receipt', async () => {
      await start()
      const complete = delayResponse(write)
      const toast = vi.fn()
      window.addEventListener('meetpr:toast', toast)
      try {
        const squat = edit('深蹲240')
        change(squat, '155')
        act(() => {
          squat.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
          button('保存')!.click()
        })
        expect(write).toHaveBeenCalledOnce()
        expect(squat.disabled && button('保存')?.disabled && button('取消')?.disabled).toBe(true)
        const [url, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/one-rm'))!
        expect([url, init?.method, JSON.parse(String(init?.body))]).toEqual([
          '/api/coach/students/student-1/one-rm', 'PUT', { squat_1rm_kg: '155' },
        ])
        toggle()
        toggle()
        expect(document.querySelector<HTMLInputElement>('.training-rm input')?.disabled).toBe(true)
        await complete(Response.json({ squat_1rm_kg: '155.00', bench_1rm_kg: '101.25', deadlift_1rm_kg: null }))
        expect(document.querySelector('.training-rm')?.textContent).toContain('深蹲155卧推100硬拉270')
        expect(button('深蹲155')?.classList.contains('flash')).toBe(true)
        expect(button('保存')).toBeUndefined()
        expect(toast).toHaveBeenCalledWith(expect.objectContaining({ detail: '已保存 · 深蹲 155' }))
      } finally {
        window.removeEventListener('meetpr:toast', toast)
      }
    })

    it.each([
      ['zh', '卧推', '训练 1RM', '保存', '没保存上，再试一次'],
      ['en', 'Bench press', 'Training 1RM', 'Save', "Couldn't save. Try again."],
    ] as const)('keeps the typed weight after a failed save and can retry in %s', async (locale, lift, label, save, error) => {
      setLocale(locale)
      await start({ ...profile, bench_1rm_kg: null })
      const input = edit(lift + '—')
      expect(input.getAttribute('aria-label')).toBe(lift + ' ' + label)
      change(input, '62.25')
      act(() => button(save)!.focus())
      write.mockRejectedValueOnce(new TypeError('offline'))
      await act(async () => button(save)!.click())
      expect(document.querySelector('.training-rm [role="alert"]')?.textContent).toBe(error)
      expect(input.value).toBe('62.25')
      expect(document.activeElement).toBe(input)
      write.mockResolvedValueOnce(Response.json({ squat_1rm_kg: '240', bench_1rm_kg: '62.25', deadlift_1rm_kg: '270' }))
      await act(async () => button(save)!.click())
      expect(document.querySelector('.training-rm [role="alert"]')).toBeNull()
      expect(button(lift + '62.25')).toBeDefined()
    })

  })

  it('renders three read-only training baselines for ended athletes and no edit controls without a profile', () => {
    const ended = { id: 'student-1', display_name: '林可', bond_status: 'ended' } as CoachStudent
    act(() => root.render(<StudentProfileCard student={ended} studentName="林可"
      profile={{ ...profile, squat_1rm_kg: '152.50', bench_1rm_kg: null, deadlift_1rm_kg: '181.25' }} />))
    act(() => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
    for (const label of ['深蹲152.5', '卧推—', '硬拉181.25']) expect(button(label)?.disabled).toBe(true)
    act(() => root.render(<Profile profile={null} studentId="student-1" />))
    expect(host.querySelector('button:enabled, input')).toBeNull()
    expect(host.textContent).toContain('训练 1RM深蹲—卧推—硬拉—')
  })

  it.each([
    ['zh', 'bench', ' · 卧推'],
    ['zh-Hant', 'deadlift', ' · 硬舉'],
    ['en', 'bench', ' · Bench'],
    ['zh', 'three_lift', ''],
    ['zh', undefined, ''],
  ] as const)('142 C1/C3 shows the same competition event in the profile and expanded request (%s, %s)', (locale, event, suffix) => {
    setLocale(locale)
    const target = { ...profile, is_competing: true, competition_date: '2027-01-09', target_weight_class: 'IPF · 76 kg', competition_event: event }
    const request = {
      id: 'request', student_id: 'student-1', display_name: '李同学',
      submitted_at: '2026-12-28T10:00:00Z', expired_at: '2027-01-04T10:00:00Z',
      onboarding: { ...target, completed: true, upload_count: 0 },
    }
    act(() => root.render(<>
      <Profile profile={target} compact />
      <RequestsPanel requests={[request]} onRequestsChanged={() => {}} onAccepted={() => {}} />
    </>))
    act(() => host.querySelector<HTMLElement>('[role="button"][aria-expanded="false"]')!.click())
    const detail = ` · IPF · 76 kg${suffix}`
    expect([...host.querySelectorAll('dd')].map(el => el.textContent)).toContain((locale === 'en' ? 'Jan 9' : '01/09') + detail)
    expect([...host.querySelectorAll('b')].map(el => el.textContent)).toContain((locale === 'en' ? 'Jan 9, 2027' : '2027年1月9日') + detail)
  })

  it.each([
    ['zh', '卧推', '硬拉'],
    ['zh-Hant', '臥推', '硬舉'],
    ['en', 'Bench', 'Deadlift'],
  ] as const)('142 C1 labels only single-lift meets and shows their result and available GL in %s', async (locale, bench, deadlift) => {
    setLocale(locale)
    const single = { total_kg: null, gl_points: null, place: null }
    fetchMock.mockResolvedValueOnce(Response.json({ items: [
      { ...single, id: 'b', name: 'Open', meet_date: '2026-12-05', event: 'bench', place: 2, result_kg: '105.00', result_gl: '80.87' },
      { ...single, id: 'd', name: 'Cup', meet_date: '2026-09-19', event: 'deadlift', result_kg: '222.50', result_gl: null },
      { ...meet, event: 'three_lift', meet_date: '2026-06-14', place: null, result_kg: '620.00', result_gl: '94.26' },
      { ...single, id: 'miss', name: 'Classic', meet_date: '2026-03-28', event: 'bench', result_kg: null, result_gl: null },
    ] }))
    await showRail()
    const rows = document.body.querySelectorAll('[role="dialog"] li')
    expect([...rows].map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['12/05', `Open · ${locale === 'en' ? '#2' : '第 2'}${bench}`, '105', 'GL 80.87'],
      ['09/19', `Cup${deadlift}`, '222.5'],
      ['06/14', '全国力量举锦标赛', '620', 'GL 94.26'],
      ['03/28', `Classic${bench}`, '—'],
    ])
  })

  it('C1 shows dated read-only scores after competition status, including a meet without a total', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ items }))
    await showRail()
    expect(fetchMock).toHaveBeenCalledWith(meetPath, expect.objectContaining({ method: 'GET' }))
    const list = document.body.querySelector('section[aria-label="比赛成绩"]')!
    expect(list.textContent).toContain('2 场')
    const [latest, older] = list.querySelectorAll('li')
    expect(latest.querySelector('time')?.textContent).toBe('12/05')
    expect(latest.textContent).toContain('全国力量举锦标赛 · 第 3')
    expect(latest.textContent).toContain('620')
    expect(latest.textContent).toContain('GL 94.3')
    expect(older.textContent).toContain('06/14公开赛—')
    expect(older.textContent).not.toMatch(/GL|第/)
    expect(list.querySelector('button, input, a')).toBeNull()
    expect(document.body.textContent!.indexOf('备赛')).toBeLessThan(document.body.textContent!.indexOf('比赛成绩'))
  })

  it.each([200, 404])('C3 quietly hides the entire meet section for an empty or unavailable list (HTTP %i)', async (status) => {
    fetchMock.mockResolvedValueOnce(Response.json({ items: [] }, { status }))
    await showRail()
    expect(fetchMock).toHaveBeenCalledWith(meetPath, expect.objectContaining({ method: 'GET' }))
    expect(document.body.textContent).not.toContain('比赛成绩')
    expect(document.body.querySelector('[role="alert"]')).toBeNull()
    expect(document.body.textContent).toContain('深蹲240卧推100硬拉270')
  })

})
