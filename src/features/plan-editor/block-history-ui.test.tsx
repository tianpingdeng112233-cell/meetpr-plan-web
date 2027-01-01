import { answerPrompt } from '../../test/prompt'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import { relabelWeeksForStartDate } from './mapping'
import { setLocale } from '../../i18n/locale'
import type { Week } from './types'
import { readFileSync } from 'node:fs'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root, host: HTMLDivElement
const weeks: Week[] = relabelWeeksForStartDate([{ num: 1, num2: '01', range: '', isCurrent: false, vol: '', days: [
  { dow: 0, dowLabel: '', dateLabel: '', rest: false, rows: [{ id: 'r', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: 'sumo', name: '相扑硬拉', nameEn: 'Sumo deadlift', ku: true, custom: false, isMain: true, aux: false, reps: '3', mode: 'kg',
    boxes: Array.from({length: 4}, () => ({ val: '210', empty: false })), note: '' }] },
] }], '2026-10-19')
const session = { date: '2026-10-16', prescribed: { sets: 4, reps: 3 }, sets: [{set_index: 0, weight_kg: '210', reps: 3, rpe: '8', completed: true, failed: false, assumed: false, has_video: true, video_id: 'video-1'}] }
let requests: string[]
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) })
  requests = []
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    requests.push(url)
    return new Response(JSON.stringify(url.includes('/uploads/') ? { url: '/training.mp4' } : { recent_sessions: [{ ...session, date: '2026-10-01' }], filtered_sessions: [session], e1rm: {value: '236'}, rep_prs: [], by_set_count: {} }), {status: 200})
  }))
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); setLocale(undefined) })
const click = async (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await Promise.resolve() })
const button = (text: string) => [...host.querySelectorAll('button')].find(el => el.textContent === text)!

it('020 floats one video beside feedback, selects the historical video and restores history before closing the edit card', async () => {
  const style = document.createElement('style'); style.textContent = readFileSync('src/features/plan-editor/components/block-history.css', 'utf8')
  const second = { ...session, date: '2026-10-09', sets: [session.sets[0], { ...session.sets[0], set_index: 1, video_id: 'video-2', weight_kg: '190' }] }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/uploads/')
    ? { url: url.includes('video-2') ? '/second.mp4' : '/first.mp4' }
    : { recent_sessions: [session, second], filtered_sessions: [session, second], rep_prs: [], by_set_count: {} }), { status: 200 })))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  // React owns host; keep the stylesheet alongside the rendered editor.
  host.append(style)
  await click(host.querySelector('[data-block-week="1"]')!)
  const input = host.querySelector<HTMLInputElement>('[data-c="reps"] input')!
  await act(async () => { input.focus(); input.setSelectionRange(0, 1) })
  const rail = host.querySelector<HTMLElement>('[data-block-history]')!
  const width = getComputedStyle(rail).width
  const records = [...rail.querySelectorAll<HTMLElement>('.history-session')]
  const text = records.map(record => record.textContent)
  await click(records[0].querySelector('.history-video button')!)
  const player = host.querySelector<HTMLElement>('[role="dialog"][aria-label="训练视频"]')!
  expect(player).not.toBeNull()
  expect(rail.contains(player)).toBe(false)
  expect(getComputedStyle(player).position).toBe('fixed')
  expect(getComputedStyle(rail).width).toBe(width)
  expect(rail.hasAttribute('data-feedback-mode')).toBe(true)
  expect(rail.querySelectorAll('.history-session')).toHaveLength(0)
  expect(rail.querySelector('[data-feedback-video="video-1"]')?.classList.contains('selected')).toBe(true)
  expect(rail.querySelector('.video-feedback textarea')).not.toBeNull()
  expect(player.textContent).toContain('10/16 · 相扑硬拉 · 第 1 组')
  expect(player.textContent).toContain('210×3 @8')
  expect(player.querySelector('video')?.src).toContain('/first.mp4')
  await click(button('← 历史'))
  const restored = [...rail.querySelectorAll<HTMLElement>('.history-session')]
  expect(restored.map(record => record.textContent)).toEqual(text)
  await click(restored[1].querySelectorAll('.history-video button')[1])
  expect(host.querySelectorAll('[role="dialog"][aria-label="训练视频"]')).toHaveLength(1)
  const nextPlayer = host.querySelector('[role="dialog"]')!
  expect(nextPlayer.querySelector('video')?.src).toContain('/second.mp4')
  expect(nextPlayer.textContent).toContain('10/09 · 相扑硬拉 · 第 2 组')
  expect(nextPlayer.textContent).toContain('190×3 @8')
  expect(rail.querySelectorAll('[data-feedback-video].selected')).toHaveLength(1)
  expect(rail.querySelector('[data-feedback-video="video-2"]')?.classList.contains('selected')).toBe(true)
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('video')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe(1)
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('[data-feedback-mode]')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('.daygrid')).toBeNull()
})

it.each([
  ['zh', 1440, 900, '第 1 组', '视频进度', '下一帧'],
  ['en', 1024, 600, 'Set 1', 'Video progress', 'Next frame'],
] as const)('fits the %s player in the viewport and supports speed, frame, progress and time controls', async (locale, width, height, setTitle, progressLabel, frameLabel) => {
  setLocale(locale)
  vi.stubGlobal('innerWidth', width); vi.stubGlobal('innerHeight', height)
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="Athlete" planName="Block" planStartDate="2026-10-19" />))
  const style = document.createElement('style')
  style.textContent = readFileSync('src/features/plan-editor/components/block-history.css', 'utf8'); host.append(style)
  await click(host.querySelector('[data-block-week="1"]')!)
  const input = host.querySelector<HTMLInputElement>('[data-c="reps"] input')!
  await act(async () => input.focus())
  const rail = host.querySelector<HTMLElement>('[data-block-history]')!
  vi.spyOn(rail, 'getBoundingClientRect').mockImplementation(() => ({ left: window.innerWidth - 296, top: 56, width: 296 } as DOMRect))
  await click(rail.querySelector('.history-video button')!)
  const player = host.querySelector<HTMLElement>('[role="dialog"]')!
  const playerWidth = Number.parseFloat(player.style.width)
  expect(playerWidth).toBe(width === 1440 ? 405 : 237.375)
  expect(Number.parseFloat(player.style.left) + playerWidth).toBe(width - 296 - 8)
  expect(Number.parseFloat(player.style.left)).toBeGreaterThanOrEqual(8)
  expect(Number.parseFloat(player.style.top) + playerWidth * 16 / 9 + 104).toBeLessThanOrEqual(height - 8)
  expect(player.textContent).toContain(setTitle)
  const video = player.querySelector('video')!
  expect(video.autoplay).toBe(true)
  expect(getComputedStyle(video).objectFit).toBe('contain')
  expect(getComputedStyle(video).aspectRatio).toBe('9 / 16')
  expect([...player.querySelectorAll('.video-speeds button')].map(el => el.textContent)).toEqual(['0.25×', '0.5×', '1×', '2×'])
  await click(button('0.25×'))
  expect(video.playbackRate).toBe(0.25)
  expect(document.activeElement).toBe(input)
  Object.defineProperty(video, 'duration', { configurable: true, value: 6 })
  await act(async () => { video.dispatchEvent(new Event('loadedmetadata')); video.currentTime = 2; video.dispatchEvent(new Event('timeupdate')) })
  expect(player.querySelector('time')?.textContent).toBe('0:02 / 0:06')
  await click(player.querySelector(`[aria-label="${frameLabel}"]`)!)
  expect(pause).toHaveBeenCalled()
  expect(video.currentTime).toBeCloseTo(2 + 1 / 30)
  const progress = player.querySelector<HTMLInputElement>(`input[aria-label="${progressLabel}"]`)!
  expect(progress).not.toBeNull()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(progress, '4')
    progress.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(video.currentTime).toBe(4)
  expect(player.querySelector('time')?.textContent).toBe('0:04 / 0:06')
  await act(async () => { vi.stubGlobal('innerHeight', 900); window.dispatchEvent(new Event('resize')) })
  expect(player.style.width).toBe('405px')
  await click(player.querySelector('header button')!)
  expect(host.querySelector('video')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  expect(document.activeElement).toBe(input)
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('[data-feedback-mode]')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('.daygrid')).toBeNull()
})

it.each(['before', 'after', 'progress'])('closes the video before a name field can consume Escape (focus: %s)', async (focusMode) => {
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  await click(host.querySelector('[data-block-week="1"]')!)
  const input = host.querySelector<HTMLInputElement>('[data-c="name"] input')!
  await act(async () => (focusMode === 'after' ? host.querySelector<HTMLInputElement>('[data-c="reps"] input')! : input).focus())
  await click(host.querySelector('.history-session .history-video button')!)
  if (focusMode === 'after') await act(async () => input.focus())
  if (focusMode === 'progress') {
    const video = host.querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 6 })
    await act(async () => video.dispatchEvent(new Event('loadedmetadata')))
    await act(async () => host.querySelector<HTMLInputElement>('.history-progress')!.focus())
    expect(document.activeElement).not.toBe(input)
  }
  expect(host.querySelector('video')).not.toBeNull()
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('video')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  expect(document.activeElement).toBe(input)
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('[data-feedback-mode]')).toBeNull()
  expect(host.querySelector('.daygrid')).not.toBeNull()
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(host.querySelector('.daygrid')).toBeNull()
})

it('020 selects only the opened historical video among separate prescriptions on the same date', async () => {
  const sameDate = { ...session, sets: [{ ...session.sets[0], video_id: 'other-video' }] }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/uploads/') ? { url: '/training.mp4' }
    : { recent_sessions: [session, sameDate], filtered_sessions: [session, sameDate], rep_prs: [], by_set_count: {} }), { status: 200 })))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  await click(host.querySelector('[data-block-week="1"]')!)
  await act(async () => host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus())
  const records = host.querySelectorAll('.history-session')
  await click(records[1].querySelector('.history-video button')!)
  expect(host.querySelector('[data-feedback-mode]')).not.toBeNull()
  expect(host.querySelectorAll('[data-feedback-video].selected')).toHaveLength(1)
  expect(host.querySelector('[data-feedback-video="other-video"]')?.classList.contains('selected')).toBe(true)
  expect(host.querySelector('[data-feedback-video="video-1"].selected')).toBeNull()
})

it('keeps history open for a complete row, filters, caches and plays without closing the edit card', async () => {
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  expect(host.querySelector('[data-block-history]')).not.toBeNull()
  await click(host.querySelector('[data-block-week="1"]')!)
  const input = host.querySelector<HTMLInputElement>('[data-c="reps"] input')!
  await act(async () => input.focus())
  expect(requests.some(url => url.endsWith('exercise_id=sumo&sets=4&reps=3'))).toBe(true)
  expect(host.querySelector('[data-block-history]')?.textContent).toContain('4×3 · 近 5 次')
  expect(host.querySelector('.history-session')?.textContent).toContain('10/16')
  expect(host.querySelector('.history-session')?.textContent).not.toContain('10/01')
  await click(host.querySelector('[aria-label="播放训练视频"]')!)
  expect(host.querySelector('video')?.getAttribute('src')).toBe('/training.mp4')
  expect(host.querySelector('.daygrid')).not.toBeNull()
  await click(host.querySelector('[aria-label="关闭播放"]')!)
  expect(document.activeElement).toBe(input)
  await click(button('← 历史'))
  await click(button('4 组'))
  expect(requests.some(url => url.endsWith('exercise_id=sumo&sets=4'))).toBe(true)
  await act(async () => { input.focus(); input.dispatchEvent(new FocusEvent('focusin', { bubbles: true })) })
  expect(requests.filter(url => url.endsWith('exercise_id=sumo&sets=4&reps=3'))).toHaveLength(1)
  await click(host.querySelector('[aria-label="收起历史"]')!)
  expect(localStorage.getItem('meetpr.plan-editor.rail-mode')).toBe('collapsed')
})

it('reopens a four-by-four empty skeleton and persists settings and column weekday changes', async () => {
  const empty = relabelWeeksForStartDate(Array.from({length: 4}, (_, i) => ({num:i+1, num2:`0${i+1}`, range:'', isCurrent:false, vol:'', days: Array.from({length:7}, (_, dow) => ({dow, dowLabel:'', dateLabel:'', rest:true, rows:[]}))})), '2026-10-25')
  localStorage.setItem('meetpr.plan-editor.weekdays.empty', '[6,1,3,4]')
  const onChangePlanWeeks = vi.fn().mockResolvedValue(undefined)
  const render = async (key: string, count = 4) => act(async () => root.render(<PlanEditor key={key} currentPlanId="empty" initialWeeks={empty.slice(0,count)} weeksCount={count} studentName="学员" planName="Block" planStartDate="2026-10-25" onChangePlanWeeks={onChangePlanWeeks} />))
  await render('first')
  expect(host.querySelectorAll('[data-block-week]')).toHaveLength(16)
  expect([...host.querySelectorAll('.block-column')].map(el => el.textContent)).toEqual(['周日', '周二', '周四', '周五'])
  await click(host.querySelector('[data-plan-menu-trigger]')!)
  await click(document.querySelector('[aria-haspopup=menu][aria-label]')!)
  await click([...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent === '计划设置（第一练日期 · 周数 · 星期）')!)
  await click([...host.querySelectorAll('.block-week-options button')].find(b => b.textContent === '3')!)
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})))
  await answerPrompt(false)
  expect(onChangePlanWeeks).not.toHaveBeenCalled()
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})))
  await answerPrompt(true)
  expect(onChangePlanWeeks).toHaveBeenCalledWith(3)
  expect(host.querySelectorAll('[data-block-week]')).toHaveLength(12)
  await click(host.querySelectorAll('.block-column button')[1])
  const select = host.querySelector<HTMLSelectElement>('.block-column select')!
  act(() => { select.value = '2'; select.dispatchEvent(new Event('change', {bubbles:true})) })
  await render('reopened', 3)
  expect(host.querySelectorAll('[data-block-week]')).toHaveLength(12)
  expect(host.querySelectorAll('.block-column')[1].textContent).toBe('周三')
})

it('uses the unfiltered list and video-page fallback on an old backend without 051', async () => {
  const onVideos = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({recent_sessions:[{...session, sets:[{...session.sets[0], video_id:undefined}]}], rep_prs:[], by_set_count:{}}), {status:200})))
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" onOpenVideos={onVideos} />))
  await click(host.querySelector('[data-block-week="1"]')!)
  await act(async () => host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus())
  expect(host.querySelector('[data-block-history]')?.textContent).toContain('按组次筛选需更新后端')
  await click(host.querySelector('[aria-label="前往视频页"]')!)
  expect(onVideos).toHaveBeenCalledOnce()
  expect(host.querySelector('video')).toBeNull()
})

it('narrows immediately while typing and returns up a level when reps or sets are cleared', async () => {
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  await click(host.querySelector('[data-block-week="1"]')!)
  const reps = host.querySelector<HTMLInputElement>('[data-c="reps"] input')!
  const sets = host.querySelector<HTMLInputElement>('[data-c="sets"] input')!
  const input = async (el: HTMLInputElement, value: string) => act(async () => {
    el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', {bubbles:true}))
  })
  await input(reps, '')
  expect(host.querySelector('[data-block-history] h3')?.textContent).toContain('4 · 近 5 次')
  await input(sets, '')
  expect(host.querySelector('[data-block-history] h3')?.textContent).not.toContain('4 ·')
  expect(requests.some(url => url.endsWith('exercise_id=sumo'))).toBe(true)
  await input(sets, '2')
  expect(requests.some(url => url.endsWith('exercise_id=sumo&sets=2'))).toBe(true)
  await input(reps, '5')
  expect(requests.some(url => url.endsWith('exercise_id=sumo&sets=2&reps=5'))).toBe(true)
})

it('saves changed training dates when weeks and weekdays are applied together', async () => {
  vi.useFakeTimers()
  const initial = structuredClone(weeks)
  initial[0].days.push({...initial[0].days[0], dow:2, rows:[{...initial[0].days[0].rows[0], id:'second'}]})
  const onSave = vi.fn(async (snapshot: Week[]) => ({weeks:snapshot, skippedRows:0, degradedRows:0, changedDays:1}))
  const onChangePlanWeeks = vi.fn().mockResolvedValue(undefined)
  await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} studentName="学员" planName="Block" planStartDate="2026-10-19" onSave={onSave} onChangePlanWeeks={onChangePlanWeeks} />))
  await click(host.querySelector('[data-plan-menu-trigger]')!)
  await click(document.querySelector('[aria-haspopup=menu][aria-label]')!)
  await click([...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.startsWith('计划设置'))!)
  await click([...host.querySelectorAll('.block-week-options button')].find(b => b.textContent === '3')!)
  await click(host.querySelector('[data-training-weekday="2"]')!)
  await click(host.querySelector('[data-training-weekday="3"]')!)
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})))
  await act(async () => { await vi.advanceTimersByTimeAsync(2500) })
  expect(onChangePlanWeeks).toHaveBeenCalledWith(3)
  expect(onSave).toHaveBeenCalledOnce()
  expect(onSave.mock.calls[0][0][0].days.find(day => day.dow === 3)?.rows[0].id).toBe('second')
  expect(onSave.mock.calls[0][0]).toHaveLength(3)
  vi.useRealTimers()
})

it('rejects removing a populated Dx without writing metadata or losing its rows', async () => {
  const initial = structuredClone(weeks)
  initial[0].days.push({...initial[0].days[0], dow:2, rows:[{...initial[0].days[0].rows[0], id:'second'}]})
  const onChangePlanWeeks = vi.fn()
  await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} studentName="学员" planName="Block" planStartDate="2026-10-19" onChangePlanWeeks={onChangePlanWeeks} />))
  await click(host.querySelector('[data-plan-menu-trigger]')!)
  await click(document.querySelector('[aria-haspopup=menu][aria-label]')!)
  await click([...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.startsWith('计划设置'))!)
  await click(host.querySelector('[data-training-weekday="2"]')!)
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})))
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('移除仍有内容的 Dx')
  expect(host.querySelector('[data-rowid="second"]')).not.toBeNull()
  expect(onChangePlanWeeks).not.toHaveBeenCalled()
})

it('renders the new history and plan settings controls in English', async () => {
  setLocale('en')
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="Athlete" planName="Block" planStartDate="2026-10-19" />))
  expect(host.querySelector('[data-block-history]')?.textContent).toContain('History')
  await click(host.querySelector('[data-block-week="1"]')!)
  await act(async () => host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus())
  expect(host.querySelector('[data-block-history]')?.textContent).toContain('Sumo deadlift')
  expect(host.querySelector('[data-block-history]')?.textContent).toContain('Last 5 sessions')
  await click(host.querySelector('[data-plan-menu-trigger]')!)
  await click(document.querySelector('[aria-haspopup=menu][aria-label]')!)
  await click([...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.startsWith('Plan settings'))!)
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Training weekdays')
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('First training date')
})

it('applies a first-date change and weekday change together without retaining old date labels', async () => {
  const initial = structuredClone(weeks)
  initial[0].days.push({...initial[0].days[0], dow:2, rows:[{...initial[0].days[0].rows[0], id:'second'}]})
  const onChangeStartDate = vi.fn().mockResolvedValue(undefined)
  await act(async () => root.render(<PlanEditor initialWeeks={relabelWeeksForStartDate(initial, '2026-10-19')} weeksCount={1} studentName="学员" planName="Block" planStartDate="2026-10-19" onChangeStartDate={onChangeStartDate} />))
  await click(host.querySelector('[data-plan-menu-trigger]')!)
  await click(document.querySelector('[aria-haspopup=menu][aria-label]')!)
  await click([...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.startsWith('计划设置'))!)
  const date = host.querySelector<HTMLInputElement>('input[type="date"]')!
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(date, '2026-10-26'); date.dispatchEvent(new Event('change', {bubbles:true})) })
  await click(host.querySelector('[data-training-weekday="2"]')!)
  await click(host.querySelector('[data-training-weekday="3"]')!)
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})))
  expect(onChangeStartDate).toHaveBeenCalledWith('2026-10-26')
  expect(host.querySelector('.coach-toast')?.textContent).toContain('起始日期已更新为 2026-10-26')
  expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('草稿 · 已存')
  expect(host.querySelector('[data-dx="0"] .block-date')?.textContent).toBe('D1 · 10/26')
  expect(host.querySelector('[data-dx="1"] .block-date')?.textContent).toBe('D2 · 10/29')
})

it('applies the selected training weekdays to every week of an empty seven-day draft', async () => {
  const { blockWeeks } = await import('./blockGridTestUtils')
  localStorage.setItem('meetpr.plan-editor.weekdays.schedule', '[0,1,3,4]')
  const onSave = vi.fn(async (snapshot: Week[]) => ({ weeks: snapshot, changedDays: 8, skippedRows: 0, degradedRows: 0 }))
  await act(async () => root.render(<PlanEditor currentPlanId="schedule" initialWeeks={blockWeeks([[], []])} weeksCount={2}
    studentName="学员" planName="Block" planStartDate="2026-10-19" restDaysEnabled openSettingsRequest onSave={onSave} />))
  const form = host.querySelector('form')!
  expect([...form.querySelectorAll('[data-training-weekday][aria-pressed=true]')].map(el => el.getAttribute('data-training-weekday'))).toEqual(['0','1','3','4'])
  await click(form.querySelector('[type=submit]')!)
  for (const week of [1, 2]) {
    const cells = [...host.querySelectorAll(`[data-block-week="${week}"]`)]
    expect(cells.map(el => el.classList.contains('is-rest'))).toEqual([false,false,true,false,false,true,true])
    expect(cells[4].getAttribute('aria-label')).toBe(`W${week} D4`)
  }
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', {key:'s', metaKey:true, bubbles:true, cancelable:true})))
  expect(onSave.mock.calls.at(-1)?.[0][1].days.filter(day => day.dayType === 'training').map(day => day.dow)).toEqual([0,1,3,4])
})

// ---- Spec 042 §2 / §4: history entries with plan and actual rows ----
const planned = (set_number: number, fields: Record<string, unknown>) => ({ id: `ps-${set_number}`, plan_exercise_id: 'pe', set_number, target_reps: 5, target_reps_max: null,
  intensity_mode: 'weight', target_value: '0', load_mode: null, set_type: 'working', rest_seconds: null, coach_note: null, created_at: '2026-10-01T00:00:00Z', ...fields })
const logged = (set_index: number, weight_kg: string, reps = 5, extra: Record<string, unknown> = {}) => ({ set_index, weight_kg, reps, rpe: '7', completed: true, failed: false, assumed: false, has_video: false, video_id: null, ...extra })
const bricks = [
  // Same day, two blocks of one exercise: a single at RPE 8.5, then a weighted back-off.
  { date: '2026-11-25', plan_exercise_id: 'top', prescribed: { sets: 1, reps: 3 },
    planned_sets: [planned(1, { target_reps: 3, intensity_mode: 'rpe', target_value: '8.5', load_mode: 'rpe', target_rpe: '8.5' })],
    sets: [logged(0, '127.5', 3, { rpe: '8.5', has_video: true, video_id: 'top-video' })] },
  { date: '2026-11-25', plan_exercise_id: 'backoff', prescribed: { sets: 3, reps: 5 },
    planned_sets: [1, 2, 3].map(n => planned(n, { target_weight: '112.5', target_value: '112.5' })),
    sets: [logged(0, '110'), logged(1, '112.5'), logged(2, '112.5', 4, { rpe: '9' })] },
  { date: '2026-11-18', plan_exercise_id: 'volume', prescribed: { sets: 5, reps: 5 },
    planned_sets: [1, 2, 3, 4, 5].map(n => planned(n, { target_weight: '100', target_value: '100' })),
    sets: [logged(0, '100'), logged(1, '100'), logged(2, '100', 5, { completed: false }), logged(3, '100'), logged(4, '100'), logged(5, '90', 8, { actual_rir: 2, rpe: null })] },
  { date: '2026-11-11', plan_exercise_id: 'added', prescribed: null, planned_sets: [], sets: [logged(0, '80', 6), logged(1, '80', 6)] },
]
const stubStats = (body: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  requests.push(url)
  return new Response(JSON.stringify(url.includes('/uploads/') ? { url: '/training.mp4' } : { rep_prs: [], by_set_count: {}, e1rm: null, ...body }), { status: 200 })
}))
const openHistory = async (level: 'exercise' | 'filtered') => {
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  await click(host.querySelector('[data-block-week="1"]')!)
  await act(async () => host.querySelector<HTMLInputElement>('[data-c="reps"] input')!.focus())
  if (level === 'exercise') await click(button('相扑硬拉'))
  return host.querySelector<HTMLElement>('[data-block-history]')!
}
const rowText = (entry: Element, cls: string) => [...entry.querySelectorAll(`.${cls}`)].map(el => el.textContent)

it('137 shows actual bodyweight loads in history without filling an unlogged set', async () => {
  stubStats({ recent_sessions: [], recent_bricks: [{
    date: '2026-11-25', plan_exercise_id: 'pullup', prescribed: { sets: 4, reps: 5 },
    planned_sets: [planned(1, { intensity_mode: 'rpe', target_value: '10', coach_note: '自重' }),
      ...[2, 3, 4].map(n => planned(n, { load_mode: 'bodyweight' }))],
    sets: [logged(0, '0'), logged(1, '', 5, { weight_kg: null }), logged(2, '10.00')],
  }] })
  const rail = await openHistory('exercise')
  expect(rowText(rail, 'history-actual')).toEqual(['自重@7', '自重@7', '自重+10@7', ''])
  expect(rail.querySelector('.history-actual.off')).toBeNull()
})

it('042 shows "no exercise yet" instead of the student profile before any exercise is selected', async () => {
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentId="student" studentName="学员" planName="Block" planStartDate="2026-10-19" />))
  const rail = host.querySelector<HTMLElement>('[data-block-history]')!
  expect(rail.textContent).toContain('还没选动作')
  expect(rail.querySelector('.student-profile')).toBeNull()
  expect(rail.textContent).not.toContain('解绑')
  expect(rail.textContent).not.toContain('点开一天、选中一个动作')
})

it('042 renders one entry per block with plan and actual rows, deviations in red and no top set', async () => {
  stubStats({ recent_sessions: [], recent_bricks: bricks })
  const rail = await openHistory('exercise')
  expect(requests.some(url => url.endsWith('exercise_id=sumo'))).toBe(true)
  const entries = [...rail.querySelectorAll('.history-session')]
  expect(entries.map(entry => entry.querySelector('.history-entry-title')?.textContent)).toEqual(['11/25 · 1×3', '11/25 · 3×5', '11/18 · 5×5', '11/11 · 2 组'])
  expect(rail.querySelector('details')).toBeNull()
  expect(rail.textContent).not.toContain('顶组')
  // Two blocks on the same day are visually grouped.
  expect(entries[0].classList.contains('same-day')).toBe(true)
  expect(entries[1].classList.contains('same-day')).toBe(true)
  // RPE-only plan falls back to its intensity; the actual RPE follows in small type.
  expect(rowText(entries[0], 'history-plan')).toEqual(['@8.5'])
  expect(rowText(entries[0], 'history-actual')).toEqual(['127.5@8.5'])
  // Weight plan: weight shown; off-plan weight and short reps are red; reps shown only when they differ.
  expect(rowText(entries[1], 'history-plan')).toEqual(['112.5', '112.5', '112.5'])
  expect(rowText(entries[1], 'history-actual')).toEqual(['110@7', '112.5@7', '112.5×4@9'])
  expect([...entries[1].querySelectorAll('.history-actual')].map(el => el.classList.contains('off'))).toEqual([true, false, true])
  // Video button sits under the column of the set that has it, and plays it.
  const videos = [...entries[0].querySelectorAll('.history-video')]
  expect(videos).toHaveLength(1)
  expect(entries[1].querySelector('.history-video')).toBeNull()
  // Five planned sets + one extra: segments of at most four columns, each with both labels.
  const grids = [...entries[2].querySelectorAll('.history-grid')]
  expect(grids.map(grid => [...grid.querySelectorAll('.history-k')].map(k => k.textContent))).toEqual([['计划', '实际'], ['计划', '实际']])
  expect(grids.map(grid => grid.querySelectorAll('.history-actual').length)).toEqual([4, 2])
  expect(rowText(grids[1], 'history-plan')).toEqual(['100', '+1'])
  expect(grids[0].querySelectorAll('.history-actual')[2].classList.contains('missed')).toBe(true)
  const extra = grids[1].querySelectorAll('.history-actual')[1]
  expect(extra.classList.contains('added')).toBe(true)
  expect(extra.textContent).toBe('90×8RIR 2')
  // Student-added exercise: plan label kept, plan cells blank.
  expect(rowText(entries[3], 'history-k')).toEqual(['计划', '实际'])
  expect(rowText(entries[3], 'history-plan')).toEqual(['', ''])
  expect(rowText(entries[3], 'history-actual')).toEqual(['80×6@7', '80×6@7'])
  await click(videos[0].querySelector('button')!)
  expect(host.querySelector('[role="dialog"][aria-label="训练视频"]')).not.toBeNull()
  expect(host.querySelector('[data-feedback-video="top-video"]')?.classList.contains('selected')).toBe(true)
})

it('042 narrows with filtered_sessions and keeps the same entry layout', async () => {
  const backoff = bricks[1]
  stubStats({ recent_sessions: [], recent_bricks: bricks, filtered_sessions: [{ ...backoff, prescribed: { sets: 3, reps: 5 } }] })
  const rail = await openHistory('filtered')
  expect(requests.some(url => url.endsWith('exercise_id=sumo&sets=4&reps=3'))).toBe(true)
  const entries = [...rail.querySelectorAll('.history-session')]
  expect(entries).toHaveLength(1)
  expect(entries[0].querySelector('.history-entry-title')?.textContent).toBe('11/25 · 3×5')
  expect(rowText(entries[0], 'history-plan')).toEqual(['112.5', '112.5', '112.5'])
})

it('042 falls back to recent_sessions on an old backend: one entry per date with only the actual row', async () => {
  stubStats({ recent_sessions: [{ date: '2026-11-25', sets: [logged(0, '127.5', 3), logged(0, '110'), logged(1, '110')] }] })
  const rail = await openHistory('exercise')
  const entries = [...rail.querySelectorAll('.history-session')]
  expect(entries).toHaveLength(1)
  expect(rowText(entries[0], 'history-k')).toEqual(['实际'])
  expect(entries[0].querySelectorAll('.history-plan')).toHaveLength(0)
  expect(entries[0].querySelector('.history-entry-title')?.textContent).toBe('11/25 · 3 组')
  expect(rail.querySelector('[role="alert"]')).toBeNull()
})

it('042 §4.3 shows a system-filled set as the plan value in the 041 dashed style, never red', async () => {
  stubStats({ recent_sessions: [], recent_bricks: [{ date: '2026-11-25', plan_exercise_id: 'filled', prescribed: { sets: 2, reps: 5 },
    planned_sets: [1, 2].map(n => planned(n, { target_weight: '112.5', target_value: '112.5' })),
    sets: [logged(0, '112.5'), logged(1, '100', 5, { assumed: true, filled_by: 'hold', rpe: null })] }] })
  const rail = await openHistory('exercise')
  const cells = [...rail.querySelectorAll('.history-actual')]
  expect(cells.map(cell => cell.textContent)).toEqual(['112.5@7', '112.5'])
  expect(cells[1].classList.contains('filled')).toBe(true)
  expect(cells[1].classList.contains('off')).toBe(false)
  expect(cells[1].getAttribute('title')).toBe('系统补齐')
})

it('072 uses the plan for history, extras and playback without flagging reps as changed', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  stubStats({ recent_sessions: [], recent_bricks: [{
    date: '2026-11-25', plan_exercise_id: 'leg', prescribed: { sets: 3, reps: 1 },
    planned_sets: [1, 2, 3].map(n => planned(n, { set_type: 'failed', target_reps: 1, target_value: '45' })),
    sets: [logged(0, '45', 0), logged(1, '45', 1, { has_video: true, video_id: 'clip' }), logged(2, '45', 12),
      logged(5, '45', 1, { failed: true, completed: false })],
  }] })
  const rail = await openHistory('exercise')
  expect(rail.querySelector('.history-entry-title')?.textContent).toBe('11/25 · 3×力竭')
  expect(Array.from(rail.querySelectorAll('.history-grid'), grid => grid.querySelectorAll('.history-actual').length))
    .toEqual([2, 2])
  expect(rowText(rail, 'history-actual')).toEqual(['45×力竭@7', '45×力竭@7', '45×12@7', '45×力竭 失败'])
  expect(rail.querySelector('.history-actual.off')).toBeNull()
  await click(rail.querySelector('.history-video button')!)
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('45×力竭 @7')
})

it('072 honors optional history flags without guessing from a single rep', async () => {
  stubStats({ recent_sessions: [], filtered_sessions: [
    { ...session, prescribed: { sets: 1, reps: 1, to_failure: true }, sets: [logged(0, '45', 1, { to_failure: true })] },
    { ...session, date: '2026-10-15', prescribed: { sets: 1, reps: 1 }, sets: [logged(0, '45', 1)] },
  ] })
  const rail = await openHistory('filtered')
  expect(rowText(rail, 'history-entry-title')).toEqual(['10/16 · 1×力竭', '10/15 · 1×1'])
  expect(rowText(rail, 'history-actual')).toEqual(['45×力竭@7', '45×1@7'])
})
