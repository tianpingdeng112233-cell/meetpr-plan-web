import { PlanWorkspace } from '../../workspace/PlanWorkspace'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isReloadBlocked } from '../../../reloadSafety'
import { StudentProfileCard } from './StudentProfile'
import { Profile } from './ContextRail'
import { setLocale } from '../../../i18n/strings'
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

const meet = {
  id: 'meet-1', meet_date: '2026-12-05', name: '全国力量举锦标赛', federation: 'IPF',
  weight_class: '83', equipment: 'raw', place: 3, entry_mode: 'best', squat_best_kg: '245.00',
  bench_best_kg: '100.00', deadlift_best_kg: '275.00', total_kg: '620.00', gl_points: '94.26', is_total_pr: true,
}

describe('training 1RM editing', () => {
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
    const onLogout = vi.fn()
    let meets: object = { items: [] }
    const suggested = { student_id: student.id, lift: 'squat', current_kg: '240.00', kg: '245.00', source: 'meet',
      source_id: meet.id, source_date: meet.meet_date, at: '2026-12-05T12:00:00Z', seen_through: '2026-12-05T13:00:00Z' }
    let pending = false
    const start = async (initial = profile, students = [student], unreadStudent?: typeof student) => {
      // The fake server: reads answer with what the writes below left behind.
      let server: object = initial
      read.mockImplementation(async () => Response.json(server))
      sessionStorage.setItem('meetpr.workspace.coach', JSON.stringify({ login: null, view: 'editor', studentId: student.id }))
      vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn(), length: 0 })
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
      vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
      fetchMock.mockImplementation(async (url, init) => {
        const path = String(url).split('?')[0]
        if (path.endsWith('/one-rm-suggestions/squat')) {
          pending = false
          server = { ...server, squat_1rm_kg: '245.00' }
          return Response.json({ ...server, updated_at: suggested.seen_through })
        }
        if (path.endsWith('/meet-results')) return Response.json(meets)
        if (path.endsWith('/one-rm')) {
          const response = await write()
          if (response.ok) server = { ...server, ...JSON.parse(String(init?.body)) }
          return response
        }
        if (path.endsWith('/conversations') && unreadStudent) return Response.json({ conversations: [{
          id: 'chat', other_party: unreadStudent, unread_count: 1, last_message: null, last_message_at: null,
          my_last_read: null, other_last_read: null,
        }] })
        if (path.endsWith('/onboarding')) return read(path)
        if (path.endsWith('/exercise-stats')) return Response.json(overview)
        if (path.endsWith('/overview-alerts')) return Response.json({ training: [], plan_ending: [], one_rm_suggestions: pending ? [suggested] : [] })
        if (path.endsWith('/plan-templates')) return Response.json(init?.method === 'POST'
          ? { id: 't', name: '模板 A', weeks_count: 1, content: { weeks: [{ days: [] }] } } : [])
        if (path.endsWith('/warmup-templates')) return Response.json([])
        return Response.json({ students, plans: [], exercises: [], stats: [], bind_requests: [], states: [],
          items: [], videos: [], conversations: [], current_plan_id: null })
      })
      await act(async () => root.render(<PlanWorkspace me={{ id: 'coach', role: 'coach' } as AuthUser} onLogout={onLogout} />))
      toggle()
    }
    afterEach(() => {
      sessionStorage.clear()
      vi.restoreAllMocks()
      write.mockReset()
      read.mockReset()
      onLogout.mockReset()
      pending = false
      meets = { items: [] }
    })
    it.each([true, false])('071 adopts into the open profile before the re-read, preserving a draft (%s)', async editing => {
      pending = true
      meets = { items: [meet] }
      await start()
      const finish = delayResponse(read)
      if (editing) change(edit('深蹲240'), '251')
      const adopt = button('采用 245')!
      act(() => adopt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
      await act(async () => adopt.click())
      expect(document.querySelector('.student-profile-card .rail-meets')?.textContent).toContain(meet.name)
      expect(document.querySelector('.training-rm .flash')?.textContent).toContain('深蹲')
      if (editing) expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('251')
      else expect(button('深蹲245')).toBeDefined()
      expect(button('采用 245')).toBeUndefined()
      await finish(Response.json({ ...profile, squat_1rm_kg: '247.50' }))
      if (editing) {
        expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('251')
        act(() => button('取消')!.click())
      }
      expect(button('深蹲247.5')).toBeDefined()
      expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/meet-results'))).toHaveLength(1)
    })

    it('071 P18 takes the suggestion away as soon as a typed number is saved, without waiting for the refresh', async () => {
      pending = true
      await start()
      const original = fetchMock.getMockImplementation()!
      const stalled: (() => void)[] = []
      fetchMock.mockImplementation(async (url, init) => String(url).includes('/overview-alerts')
        ? new Promise(resolve => { stalled.push(() => resolve(original(url, init))) }) : original(url, init))
      write.mockResolvedValueOnce(Response.json({}))
      const input = edit('深蹲240')
      change(input, '255')
      expect(button('采用 245')).toBeDefined()
      await act(async () => button('保存')!.click())
      expect(button('深蹲255')).toBeDefined()
      expect(stalled.length).toBeGreaterThan(0)
      expect(button('采用 245')).toBeUndefined()
      await act(async () => stalled.forEach(finish => finish()))
    })

    it('071 S16 drops an unsaved number when the athlete is accepted again', async () => {
      await start()
      const original = fetchMock.getMockImplementation()!
      fetchMock.mockImplementation(async (url, init) => {
        const path = String(url).split('?')[0]
        if (path.endsWith('/coach/bind-requests')) return Response.json({ bind_requests: [{ id: 'request', student_id: student.id,
          display_name: student.display_name, status: 'pending', submitted_at: '2026-12-30T00:00:00Z', expired_at: '2027-01-06T00:00:00Z',
          onboarding: { completed: true, upload_count: 0, deadlift_style: null } }] })
        return original(url, init)
      })
      change(edit('深蹲240'), '251')
      const nav = (label: string) => act(async () => {
        [...host.querySelectorAll<HTMLButtonElement>('.coach-nav-item')].find(b => b.textContent?.includes(label))!.click()
      })
      await nav('总览')
      await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
      const accept = document.querySelector<HTMLButtonElement>('.request-actions button.accept')!
      expect(accept).toBeTruthy()
      await act(async () => accept.click())
      await nav('计划工作台')
      if (!document.querySelector('.training-rm')) toggle()
      expect(document.querySelector('.training-rm input')).toBeNull()
      expect(button('深蹲240')).toBeDefined()
      expect(write).not.toHaveBeenCalled()
    })

    it('071 S14 preserves the open draft while the overview refreshes after a conflict', async () => {
      pending = true
      await start()
      const input = edit('深蹲240')
      change(input, '251')
      const original = fetchMock.getMockImplementation()!
      let finish!: () => void
      fetchMock.mockImplementation(async (url, init) => {
        if (String(url).endsWith('/one-rm-suggestions/squat'))
          return Response.json({ error: 'ONE_RM_SUGGESTION_CHANGED' }, { status: 409 })
        if (String(url).endsWith('/exercise-stats'))
          return new Promise(resolve => { finish = () => resolve(Response.json(overview)) })
        return original(url, init)
      })
      read.mockResolvedValueOnce(Response.json({ ...profile, squat_1rm_kg: '249' }))
      await act(async () => button('采用 245')!.click())
      expect(button('采用 245')?.getAttribute('aria-disabled')).toBe('false')
      await act(async () => finish())
      expect(button('采用 245')?.getAttribute('aria-disabled')).toBe('false')
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('251')
      act(() => button('取消')!.click())
      expect(button('深蹲249')).toBeDefined()
    })

    it('071 treats the onboarding 404 as missing and keeps the read-only meet list', async () => {
      meets = { items: [meet] }
      read.mockResolvedValueOnce(Response.json({ error: 'ONBOARDING_NOT_FOUND' }, { status: 404 }))
      await start()
      const card = document.querySelector('.student-profile-card')!
      expect(card.textContent).toContain('学员未填写画像')
      expect(card.querySelector('.rail-meets')?.textContent).toContain(meet.name)
      expect(card.querySelector('.training-rm, form')).toBeNull()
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

    it('asks before signing out over an unsaved number and leaves Escape to the account menu', async () => {
      await start(profile)
      change(edit('卧推100'), '105')
      const avatar = host.querySelector<HTMLButtonElement>('.coach-avatar')!
      await act(async () => avatar.click())
      // Escape belongs to the menu in front, not to the card kept open behind it.
      await act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      })
      expect(document.querySelector('[role="menuitem"]')).toBeNull()
      expect(document.querySelector<HTMLInputElement>('.student-profile-card .training-rm input')?.value).toBe('105')
      await act(async () => avatar.click())
      await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === '退出')!.click())
      expect(onLogout).not.toHaveBeenCalled()
      expect(document.body.textContent).toContain('训练 1RM 还没保存')
      await act(async () => button('离开')!.click())
      expect(onLogout).toHaveBeenCalledTimes(1)
    })

    it('does not write back a number the coach never changed', async () => {
      await start(profile)
      const input = edit('卧推100')
      await press(input, 'Enter')
      expect(write).not.toHaveBeenCalled()
      expect(button('卧推100')).toBeDefined()
      expect(isReloadBlocked()).toBe(false)
    })

    it('shows what the server holds when an older response arrives after a newer write', async () => {
      await start(profile)
      // The typed 105 reached the server first; its response is slow.
      const finishSave = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      // Meanwhile the number was changed again elsewhere.
      read.mockImplementation(async () => Response.json({ ...profile, bench_1rm_kg: '110' }))
      await finishSave(Response.json({ ...profile, bench_1rm_kg: '105' }))
      expect(button('卧推110')).toBeDefined()
    })

    it('071 S6 keeps both writes when an older profile arrives and the repeat fails', async () => {
      pending = true
      await start()
      const finish = delayResponse(read)
      write.mockResolvedValueOnce(Response.json({ ...profile, bench_1rm_kg: '105' }))
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      await act(async () => button('采用 245')!.click())
      expect(button('深蹲245')).toBeDefined()
      read.mockResolvedValueOnce(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      await finish(Response.json({ ...profile, bench_1rm_kg: '105' }))
      expect(read).toHaveBeenCalledTimes(3)
      expect(button('深蹲245')).toBeDefined()
      expect(button('卧推105')).toBeDefined()
    })

    it('keeps the profile on screen when the read after a save fails', async () => {
      await start(profile)
      const input = edit('卧推100')
      change(input, '105')
      write.mockResolvedValueOnce(Response.json({ ...profile, bench_1rm_kg: '105' }))
      read.mockResolvedValueOnce(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      await press(input, 'Enter')
      expect(button('卧推105')).toBeDefined()
      expect(button('深蹲240')?.disabled).toBe(false)
    })

    it('ignores Enter and Escape with a modifier key, and does not take focus or keys under a modal', async () => {
      await start(profile)
      const finishSave = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      const key = (init: KeyboardEventInit) => act(async () => {
        document.querySelector('.training-rm input')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
      })
      await key({ key: 'Enter', ctrlKey: true })
      expect(write).not.toHaveBeenCalled()
      await key({ key: 'Escape', altKey: true })
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('105')
      // A modal opens while the save is in flight, then the save fails.
      await press(input, 'Enter')
      const modal = document.createElement('div')
      modal.setAttribute('aria-modal', 'true')
      const field = document.createElement('input')
      modal.append(field)
      document.body.append(modal)
      act(() => field.focus())
      act(() => field.blur())
      await finishSave(Response.json({ error: 'UNAVAILABLE' }, { status: 503 }))
      expect(document.activeElement).toBe(document.body)
      await key({ key: 'Escape' })
      // 071: typing into the background input must not edit the draft either.
      change(document.querySelector<HTMLInputElement>('.training-rm input')!, '999')
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('105')
      // Shift+Tab out of a modal without a focus trap can land on these buttons.
      const writes = write.mock.calls.length
      act(() => button('保存')!.click())
      act(() => button('取消')!.click())
      expect(write).toHaveBeenCalledTimes(writes)
      modal.remove()
      expect(document.querySelector<HTMLInputElement>('.training-rm input')?.value).toBe('105')
      expect(document.querySelector('.training-rm [role=alert]')).not.toBeNull()
    })

    it('leaves Escape to an open menu or modal even when focus has left it', async () => {
      await start(profile)
      change(edit('卧推100'), '105')
      const escape = () => act(async () => {
        ;(document.activeElement as HTMLElement | null)?.blur()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      })
      const avatar = host.querySelector<HTMLButtonElement>('.coach-avatar')!
      await act(async () => avatar.click())
      await escape()
      expect(document.querySelector('.student-profile-card .training-rm input')).not.toBeNull()
      // A modal layer in front, focus fallen back to the page.
      const modal = document.createElement('div')
      modal.setAttribute('aria-modal', 'true')
      document.body.append(modal)
      await escape()
      await escape()
      modal.remove()
      expect(document.querySelector<HTMLInputElement>('.student-profile-card .training-rm input')?.value).toBe('105')
    })

    it('071 S8 scrolls only the profile card to reveal controls in both Tab directions', async () => {
      await start()
      const card = document.querySelector<HTMLElement>('.student-profile-card')!
      const trigger = host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!
      const rect = (top: number, bottom: number) => ({ top, bottom } as DOMRect)
      vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect(100, 260))
      vi.spyOn(button('深蹲240')!, 'getBoundingClientRect').mockImplementation(() => rect(110 - card.scrollTop, 140 - card.scrollTop))
      vi.spyOn(button('卧推100')!, 'getBoundingClientRect').mockImplementation(() => rect(280 - card.scrollTop, 310 - card.scrollTop))
      const tab = (shiftKey = false) => act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }))
      })
      act(() => trigger.focus())
      tab()
      expect(card.scrollTop).toBe(0)
      tab()
      expect(button('卧推100')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(260)
      tab(true)
      expect(button('深蹲240')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(100)
      expect(window.scrollY).toBe(0)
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

    it('071 P5 shows one shared receipt for adoption and manual save across the template editor', async () => {
      pending = true
      await start()
      const finish = delayResponse(write)
      const input = edit('卧推100')
      change(input, '105')
      await press(input, 'Enter')
      await act(async () => button('采用 245')!.click())
      const receipts = () => [...document.querySelectorAll('.coach-toast')].map(el => el.textContent)
      expect(receipts()).toEqual(['已采用 · 林可 深蹲 245'])
      for (const name of ['模板', '＋ 新建模板', '新建空白模板']) {
        await act(async () => button(name)!.click())
      }
      await finish(Response.json({ ...profile, bench_1rm_kg: '105' }))
      expect(receipts()).toEqual(['已保存 · 卧推 105'])
      await act(async () => host.querySelector<HTMLButtonElement>('.template-page header button')!.click())
      expect(receipts()).toEqual(['已保存 · 卧推 105'])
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
      expect([...document.querySelectorAll('.coach-toast')].map(el => el.textContent)).toEqual(['已保存 · 深蹲 155'])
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

  it('renders three read-only training 1RMs for ended athletes and no cells without a profile', () => {
    const ended = { id: 'student-1', display_name: '林可', bond_status: 'ended' } as CoachStudent
    act(() => root.render(<StudentProfileCard student={ended} studentName="林可"
      profile={{ ...profile, squat_1rm_kg: '152.50', bench_1rm_kg: null, deadlift_1rm_kg: '181.25' }} />))
    act(() => host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!.click())
    for (const label of ['深蹲152.5', '卧推—', '硬拉181.25']) expect(button(label)?.disabled).toBe(true)
    // Without an onboarding record there is nothing to edit yet.
    act(() => root.render(<Profile profile={null} studentId="student-1" />))
    expect(host.querySelector('.training-rm')).toBeNull()
  })

})
