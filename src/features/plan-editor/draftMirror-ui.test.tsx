import { acknowledge, answerPrompt, promptDialog, promptText } from '../../test/prompt'
const measured = vi.hoisted(() => vi.fn())
vi.mock('../../analytics/coach', () => ({ captureCoach: () => ({ track: measured, id: () => 'operation' }) }))

import { isReloadBlocked } from '../../reloadSafety'
import { blockKey, openBlockDay } from './blockGridTestUtils'
import { StrictMode, act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { warmupTemplates } from '../../api/warmups'
import { ACCOUNT_SUSPENDED_EVENT } from '../../api/client'
import { PlanEditor } from './PlanEditor'
import { createDraftMirror, loadDraftMirror, saveDraftMirror } from './draftMirror'
import type { ExerciseRow, Week } from './types'
import { ReconciliationError } from './reconcile'
import { relabelWeeksForStartDate } from './mapping'

const pendingApi = vi.hoisted(() => ({
  getPendingRevision: vi.fn(),
  putPendingRevision: vi.fn(),
  deletePendingRevision: vi.fn(),
}))

vi.mock('../../api/pendingRevision', () => pendingApi)

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function row(note: string): ExerciseRow {
  return {
    id: `row-${note}`, serverRowId: 'server-row', serverSortOrder: 0, hasLogs: false, conflictMessage: null,
    exerciseId: 'exercise', name: '深蹲', ku: true, custom: false, isMain: true,
    aux: false, reps: '5', mode: 'kg', boxes: [{ val: '100', empty: false }], note,
  }
}

function weeks(note: string): Week[] {
  return [{
    num: 1, num2: '01', range: '', isCurrent: false, vol: '',
    days: Array.from({ length: 7 }, (_, dow) => ({
      dow, dowLabel: `周${dow + 1}`, dateLabel: '', rest: dow !== 0,
      rows: dow === 0 ? [row(note)] : [],
    })),
  }]
}

function click(host: HTMLElement, label: string): void {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent === label)
  if (!button) throw new Error(`button not found: ${label}`)
  button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

function setInput(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

function offerRemoteCandidate(note = 'remote candidate'): void {
  const candidate = createDraftMirror('plan', {
    weeks: weeks(note), planStartDate: '2026-01-01', weeksCount: 1,
  })
  pendingApi.getPendingRevision.mockResolvedValue({
    plan_id: candidate.planId, version: candidate.version, content_hash: candidate.contentHash,
    content: candidate.content, saved_at: candidate.savedAt,
  })
}

describe('PlanEditor local draft recovery', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    pendingApi.getPendingRevision.mockReset().mockResolvedValue(null)
    pendingApi.putPendingRevision.mockReset().mockImplementation(async (_planId, mirror) => ({
      plan_id: mirror.planId,
      version: mirror.version,
      content_hash: mirror.contentHash,
      saved_at: '2026-08-22T10:15:00.000Z',
    }))
    pendingApi.deletePendingRevision.mockReset().mockResolvedValue(undefined)
    const stored = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => { stored.set(key, value) },
        removeItem: (key: string) => { stored.delete(key) },
        clear: () => stored.clear(),
        key: (index: number) => [...stored.keys()][index] ?? null,
        get length() { return stored.size },
      } satisfies Storage,
    })
    localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    if (root) act(() => root.unmount())
    host?.remove()
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('058 offers recovery when only the back-offs differ and keeps both identical prescriptions', async () => {
    const snapshot = weeks('same')
    const part = { mode: 'kg' as const, reps: '5', topSetDrop: true, boxes: [{ val: '10', empty: false }] }
    snapshot[0].days[0].rows[0].backoffs = [part, part]
    saveDraftMirror('plan', { weeks: snapshot, weeksCount: 1, planStartDate: '2026-01-01' }, localStorage)
    await act(async () => root.render(<PlanEditor currentPlanId="plan" initialWeeks={weeks('same')}
      weeksCount={1} studentName="学员" planName="周期" planStartDate="2026-01-01" />))
    act(() => click(host, '恢复'))
    expect(host.querySelector('.block-brick code')?.textContent).toContain('1×5 顶组−10\n1×5 顶组−10')
  })

  it.each([true,false])('139 还原热身后不触发保存或离开保护，已发布 %s',async published => {
    vi.useFakeTimers()
    vi.spyOn(warmupTemplates,'list').mockResolvedValue([{ id:'g',name:'通用热身',families:['all'],
      content:{items:[]},updated_at:'v1',created_at:'a' }])
    const server = weeks('server')
    server[0].days[0].rows.unshift({...row('aux'),isMain:false,aux:true,serverRowId:'aux'})
    const onSave = vi.fn()
    await act(async () => root.render(<PlanEditor coachId="me" initialWeeks={server} weeksCount={1} planStartDate="2026-01-01"
      studentName="A" planName="计划" currentPlanId="plan" initialPublished={published} onSave={onSave}/>))
    const card = openBlockDay(host)
    const toggle = () => act(() => card.querySelector<HTMLButtonElement>('.warmup-chip')!.click())
    toggle()
    expect(isReloadBlocked()).toBe(true)
    toggle()
    await act(async () => vi.advanceTimersByTimeAsync(3100))
    expect(isReloadBlocked()).toBe(false)
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()
    expect(loadDraftMirror('plan')).toBeNull()
    await act(async () => root.render(null))
    expect(onSave).not.toHaveBeenCalled()
  })

  it.each(['empty','404','failed'])('139 已发布历史计划 %s 无热身界面，打开收起无本地或远端写入',async scenario => {
    vi.useFakeTimers()
    const list = vi.spyOn(warmupTemplates,'list').mockResolvedValue([])
    if (scenario !== 'empty') list.mockRejectedValueOnce({status:scenario === '404' ? 404 : 503})
    const server = weeks('server')
    server[0].days[0].rows[0].hasLogs = true
    if (scenario === 'failed') server[0].days[0].warmupOverrides = {added:['m'],removed:[],order:null}
    const onSave = vi.fn()
    await act(async () => root.render(<PlanEditor coachId="me" initialWeeks={server} weeksCount={1} planStartDate="2026-01-01"
      studentName="A" planName="计划" currentPlanId="plan" initialPublished onSave={onSave}/>))
    expect(openBlockDay(host).querySelector('.warmup-day')).toBeNull()
    await blockKey('Escape')
    await act(async () => vi.advanceTimersByTimeAsync(4000))
    expect(isReloadBlocked()).toBe(false)
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
    expect(loadDraftMirror('plan')).toBeNull()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('139 发布计划只暂存热身，切学员回来恢复，更新保留辅助在前的服务端行序', async () => {
    vi.useFakeTimers()
    vi.spyOn(warmupTemplates,'list').mockResolvedValue([{ id:'g',name:'通用热身',families:['all'],
      content:{items:[]},updated_at:'v1',created_at:'a' }])
    const server = weeks('server')
    const first = server[0].days[0]
    first.warmupOverrides = null
    first.rows.unshift({...row('aux'),isMain:false,aux:true,serverRowId:'aux',serverSortOrder:0})
    first.rows[1].serverSortOrder = 1
    const onSave = vi.fn(async (saved: Week[]) => ({weeks:saved,changedDays:1,skippedRows:0,degradedRows:0}))
    const mount = (id: string) => act(async () => root.render(<PlanEditor key={id} coachId="me" initialWeeks={server}
      weeksCount={1} planStartDate="2026-01-01" studentName={id} planName="计划" currentPlanId={id} initialPublished onSave={onSave}/>))
    await mount('plan')
    const card = openBlockDay(host)
    act(() => card.querySelector<HTMLButtonElement>('.warmup-chip')!.click())
    await act(async () => vi.advanceTimersByTimeAsync(3100))
    expect(onSave).not.toHaveBeenCalled()
    const mirror = pendingApi.putPendingRevision.mock.calls[0][1]
    expect(mirror.content.warmupAware).toBe(true)
    expect(mirror.content.weeks[0].days[0].warmupOverrides.removed).toEqual(['g'])
    await mount('other')
    expect(host.querySelector('.warmup-summary')).not.toBeNull()
    await mount('plan')
    act(() => click(host,'恢复'))
    expect(host.querySelector('.warmup-summary')).toBeNull()
    await act(async () => click(host,'更新计划'))
    expect(onSave).toHaveBeenCalledOnce()
    const day = onSave.mock.calls[0][0][0].days[0]
    expect(day.warmupOverrides?.removed).toEqual(['g'])
    expect(day.rows.map(r => r.serverRowId)).toEqual(['aux','server-row'])
    expect(loadDraftMirror('plan')).toBeNull()
  })

  it('138 marks snapshots without changing the shipped v3 hash', () => {
    const mirror = createDraftMirror('plan', { weeks: weeks('shipped'), weeksCount: 1, planStartDate: '2026-01-01' })
    expect(mirror.content).toMatchObject({ tempoAware: true })
    expect(mirror.contentHash).toBe('fnv1a32:e3fda0b6')
  })

  it('restores a shipped v3 snapshot and recognizes the same content after a server reload', async () => {
    const content = { weeks: weeks('shipped'), weeksCount: 1, planStartDate: '2026-01-01' }
    // Golden bytes from 94ee22c. Do not compute this signature with the implementation under test.
    const stored = JSON.stringify({ version: 3, planId: 'golden', savedAt: '2026-12-08T12:00:00Z',
      contentHash: 'fnv1a32:e3fda0b6', content })
    const key = 'meetpr.planEditor.draftMirror.golden'
    const mount = async (note: string) => {
      localStorage.setItem(key, stored)
      await act(async () => root.render(<PlanEditor key={note} currentPlanId="golden" initialWeeks={weeks(note)}
        weeksCount={1} studentName="学员" planName="周期" planStartDate="2026-01-01" />))
    }
    await mount('server')
    measured.mockClear()
    act(() => click(host, '恢复'))
    expect(measured).toHaveBeenCalledWith('recover', 'success', expect.objectContaining({plan_id:'golden'}))
    expect(openBlockDay(host).querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('shipped')
    await mount('shipped')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('offers a non-blocking banner and restores weeks through the undoable history path', async () => {
    saveDraftMirror('plan', {
      weeks: weeks('镜像里的未保存备注'),
      planStartDate: '2026-01-01',
      weeksCount: 1,
    }, localStorage, () => new Date('2026-07-18T09:30:00Z'))

    await act(async () => {
      root.render(
        <PlanEditor
          initialWeeks={weeks('服务端备注')}
          weeksCount={1}
          planStartDate="2026-01-01"
          studentName="学员"
          planName="已发布计划"
          currentPlanId="plan"
          initialPublished
          onSave={vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))}
        />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')?.textContent)
      .toContain('未保存本地草稿')
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('服务端备注')

    act(() => click(host, '恢复'))
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('镜像里的未保存备注')

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('服务端备注')
  })

  it('restores published prescription content without restoring an obsolete shift schedule', async () => {
    const oldWeeks = weeks('recovered prescription')
    oldWeeks[0].range = '1/1 – 1/7'
    oldWeeks[0].days[0] = {
      ...oldWeeks[0].days[0], dateLabel: '1/1', dowLabel: '周四',
      serverDayId: 'old-day', completedAt: null, shiftedToDate: null, shiftBadge: null,
      releasedSortOrders: [2],
    }
    saveDraftMirror('plan', {
      weeks: oldWeeks, planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage)
    const currentWeeks = weeks('current prescription')
    currentWeeks[0].range = '1/4 – 1/7'
    currentWeeks[0].days[0] = {
      ...currentWeeks[0].days[0], dateLabel: '1/4', dowLabel: '周日',
      serverDayId: 'current-day', completedAt: '2026-01-04T08:00:00Z',
      shiftedToDate: '2026-01-04', shiftBadge: { originalDate: '2026-01-01', days: 3 },
    }
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={currentWeeks} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" planStatus="published"
          initialPublished totalShiftDays={3} onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => click(host, '恢复'))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('recovered prescription')
    expect(host.querySelector('.day[data-dow="0"] [data-day-calendar-label]')?.textContent).toContain('1/4')
    expect(host.querySelector('.day[data-dow="0"] [data-shift-badge]')?.getAttribute('title'))
      .toBe('原定 1/1 · 已后移 3 天')
    await act(async () => { click(host, '更新计划'); await Promise.resolve() })
    expect(onSave).toHaveBeenCalledOnce()
    const saved = onSave.mock.calls[0][0]
    expect(saved[0].range).toBe('1/4 – 1/7')
    expect(saved[0].days[0]).toMatchObject({
      serverDayId: 'current-day', completedAt: '2026-01-04T08:00:00Z',
      shiftedToDate: '2026-01-04', shiftBadge: { originalDate: '2026-01-01', days: 3 },
      releasedSortOrders: [2],
    })
  })

  it.each([1, 2])('freezes the published calendar across undo and redo of a restored %s-week draft', async (publishedWeeks) => {
    const original = relabelWeeksForStartDate(weeks('server prescription'), '2026-01-01')
    const recovered = relabelWeeksForStartDate(Array.from({ length: publishedWeeks }, (_, index) => ({
      ...weeks(index === 0 ? 'recovered prescription' : 'second week')[0], num: index + 1, num2: `0${index + 1}`,
    })), '2026-02-02')
    saveDraftMirror('plan', { weeks: recovered, planStartDate: '2026-02-02', weeksCount: publishedWeeks }, localStorage)
    const onSave = vi.fn(async (saved: Week[], start?: string | null) => ({
      changedDays: 1, degradedRows: 0, skippedRows: 0, planStartDate: start ?? '2026-02-02',
      weeks: relabelWeeksForStartDate(saved, start ?? '2026-02-02').map(week => ({
        ...week, days: week.days.map(day => ({ ...day, serverDayId: day.dow === 0 ? 'published-day' : null })),
      })),
    }))
    function EditorSession() {
      const [status, setStatus] = useState<'draft' | 'published'>('draft')
      return <PlanEditor initialWeeks={original} weeksCount={status === 'published' ? publishedWeeks : 1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" planStatus={status}
        onSave={onSave} onPublish={async () => setStatus('published')} />
    }
    await act(async () => root.render(<EditorSession />))
    openBlockDay(host)
    const undo = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    const redo = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true, bubbles: true }))
    const calendar = () => host.querySelector('.day[data-dow="0"] [data-day-calendar-label]')?.textContent
    const note = () => host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => click(host, '恢复'))
    act(undo)
    expect(calendar()).toContain('1/1')
    expect(note().value).toBe('server prescription')
    act(redo)
    expect(calendar()).toContain('2/2')
    act(() => setInput(note(), 'first edit'))
    act(() => setInput(note(), 'second edit'))
    act(undo)
    await act(async () => click(host, '发布给学员'))
    expect(onSave.mock.calls[0][1]).toBe('2026-02-02')

    act(undo)
    expect(note().value).toBe('recovered prescription')
    expect(calendar()).toContain('2/2')
    act(undo)
    expect(note().value).toBe('server prescription')
    expect(calendar()).toContain('2/2')
    expect(host.querySelectorAll('[data-week-slot]')).toHaveLength(publishedWeeks)
    act(() => click(host, 'Esc 收起'))
    act(() => host.querySelector<HTMLButtonElement>('[data-block-week="1"][data-dow="0"] [aria-label="后移…"]')!.click())
    expect(document.querySelector('[data-plan-shift-panel]')?.textContent).toContain('从 2/2（W1D1）起后移')
    act(() => click(document.body, '取消'))
    openBlockDay(host)
    act(redo)
    expect(note().value).toBe('recovered prescription')
    expect(calendar()).toContain('2/2')
    act(redo)
    expect(note().value).toBe('first edit')
    act(redo)
    expect(note().value).toBe('second edit')
    expect(calendar()).toContain('2/2')
    await act(async () => click(host, '更新计划'))
    expect(onSave.mock.calls[1][1]).toBeNull()
    expect(onSave.mock.calls[1][0][0].days[0].serverDayId).toBe('published-day')
  })

  it('discards the mirror without replacing the server snapshot', () => {
    saveDraftMirror('plan', {
      weeks: weeks('local'), planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage)
    act(() => root.render(
      <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" />,
    ))
    openBlockDay(host)


    act(() => click(host, '丢弃'))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('server')
    expect(localStorage.length).toBe(0)
  })

  it('does not offer recovery when a legacy missing anchor matches the mapped 1RM default', () => {
    const legacyWeeks = weeks('same')
    legacyWeeks[0].days[0].rows[0].intensity = { mode: 'pct', value: '75', high: '' }
    const mappedWeeks = structuredClone(legacyWeeks)
    mappedWeeks[0].days[0].rows[0].pctAnchor = 'one_rm'
    saveDraftMirror('plan', {
      weeks: legacyWeeks, planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage)

    act(() => root.render(
      <PlanEditor initialWeeks={mappedWeeks} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" />,
    ))
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
  })

  it('flushes the latest local edit before suspension unmounts the editor', async () => {
    vi.useFakeTimers()
    await act(async () => root.render(
      <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" initialPublished />,
    ))
    openBlockDay(host)
    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'last edit'))
    expect(loadDraftMirror('plan')).toBeNull()
    act(() => { window.dispatchEvent(new Event(ACCOUNT_SUSPENDED_EVENT)); root.render(null) })
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('last edit')
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()
  })

  it('clears the mirror after an explicit save covers the same published edit', async () => {
    vi.useFakeTimers()
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'saved edit'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('saved edit')

    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(loadDraftMirror('plan')).toBeNull()
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it('wipes the mirror when undo returns the editor to the server baseline', async () => {
    vi.useFakeTimers()
    act(() => root.render(
      <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" />,
    ))
    openBlockDay(host)

    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'edited'))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('edited')

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('server')
    expect(loadDraftMirror('plan')).toBeNull()
  })

  it('autosaves degraded draft rows and schedules their full content to the remote snapshot', async () => {
    vi.useFakeTimers()
    const draftWeeks = weeks('server')
    draftWeeks[0].days[0].rows[0].boxes = []
    draftWeeks[0].days[0].rows.push({
      ...row('second'),
      id: 'row-second',
      reps: '12',
      boxes: Array.from({ length: 5 }, () => ({ val: '', empty: true })),
    })
    const onSave = vi.fn(async (saved: Week[]) => ({
      changedDays: 1, degradedRows: 2, skippedRows: 0, weeks: saved,
    }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={draftWeeks} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="草稿计划" currentPlanId="plan" onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, '半填内容'))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(pendingApi.putPendingRevision).toHaveBeenCalledTimes(1)
    expect(pendingApi.putPendingRevision.mock.calls[0][1].content.weeks[0].days[0].rows)
      .toHaveLength(2)
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
    expect(host.querySelector<HTMLButtonElement>('button[title*="暂存为占位"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent)
      .toContain('已自动保存 · 2 个动作待填全或需修正（内容已云端暂存）')
  })

  it.each(['local','remote','transition','clear'] as const)('139 恢复 %s 旧快照补回热身，新快照允许清空', async source => {
    const server = weeks('server')
    server[0].days[0].warmupOverrides = { added:['manual'],removed:['auto'],order:['manual'] }
    const candidate = createDraftMirror('plan', { weeks:weeks('restored'), weeksCount:1, planStartDate:'2026-01-01' })
    if (source === 'clear') candidate.content.weeks[0].days[0].warmupOverrides = null
    if (source === 'local' || source === 'remote') Reflect.deleteProperty(candidate.content,'warmupAware')
    if (source === 'remote') pendingApi.getPendingRevision.mockResolvedValue({
      plan_id:'plan',version:candidate.version,content_hash:candidate.contentHash,content:candidate.content,saved_at:candidate.savedAt,
    })
    else localStorage.setItem('meetpr.planEditor.draftMirror.plan',JSON.stringify(candidate))
    await act(async () => root.render(<PlanEditor initialWeeks={server} weeksCount={1}
      planStartDate="2026-01-01" planUpdatedAt="2025-01-01" currentPlanId="plan"
      studentName="A" planName="B" initialPublished={source !== 'remote'}/>))
    if (source !== 'remote') act(() => click(host, '恢复'))
    const restored = loadDraftMirror('plan')!.content
    expect(restored.warmupAware).toBe(true)
    expect(restored.weeks[0].days[0].warmupOverrides).toEqual(source === 'clear' ? null : server[0].days[0].warmupOverrides)
  })

  it.each(['local', 'remote'] as const)('138 restores unmarked %s tempo on unlocked and logged rows', async source => {
    const server = weeks('server')
    const snapshot = weeks('restored')
    const tempo = [{ seconds: 2, phase: '停' }]
    for (const data of [server, snapshot]) {
      const rows = data[0].days[0].rows
      Object.assign(rows[0], { name: '暂停深蹲', rowKey: 'stable', serverRowId: data === server ? 'new' : 'old' })
      rows.push({ ...row('locked'), name: '暂停深蹲', hasLogs: true })
      rows.push({ ...row('changed'), serverRowId: 'changed', rowKey: 'changed', exerciseId: data === server ? 'another' : 'exercise' })
    }
    const live = server[0].days[0].rows
    live[0].tempo = tempo
    live[1].tempo = [{ seconds: 4, phase: '慢停' }]
    live[2].tempo = tempo
    const candidate = createDraftMirror('plan', { weeks: snapshot, weeksCount: 1, planStartDate: '2026-01-01' })
    Reflect.deleteProperty(candidate.content, 'tempoAware')
    if (source === 'local') localStorage.setItem('meetpr.planEditor.draftMirror.plan', JSON.stringify(candidate))
    else pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: 'plan', version: candidate.version, content_hash: candidate.contentHash,
      content: candidate.content, saved_at: candidate.savedAt,
    })
    await act(async () => root.render(<PlanEditor initialWeeks={server} weeksCount={1}
      planStartDate="2026-01-01" planUpdatedAt="2025-01-01" currentPlanId="plan"
      studentName="A" planName="B" initialPublished={source === 'local'}/>))
    if (source === 'local') act(() => click(host, '恢复'))
    const restored = loadDraftMirror('plan')!.content.weeks[0].days[0].rows
    expect(restored[0]).toMatchObject({ note: 'restored', tempo })
    expect(restored[1]).toMatchObject({ hasLogs: true, tempo: live[1].tempo })
    expect(restored[2].tempo).toBeUndefined()
  })

  it('138 matches a generated local key to an unkeyed server row without a false recovery', async () => {
    const server = weeks('server')
    const snapshot = weeks('server')
    Object.assign(server[0].days[0].rows[0], { name: '暂停深蹲', tempo: [{ seconds: 2, phase: '停' }] })
    Object.assign(snapshot[0].days[0].rows[0], { name: '暂停深蹲', rowKey: 'local-only' })
    const candidate = createDraftMirror('plan', { weeks: snapshot, weeksCount: 1, planStartDate: '2026-01-01' })
    Reflect.deleteProperty(candidate.content, 'tempoAware')
    localStorage.setItem('meetpr.planEditor.draftMirror.plan', JSON.stringify(candidate))
    await act(async () => root.render(<PlanEditor initialWeeks={server} weeksCount={1}
      planStartDate="2026-01-01" currentPlanId="plan" studentName="A" planName="B"/>))
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
  })

  it('138 restores an explicit tempo clear from a marked snapshot', async () => {
    const server = weeks('server')
    Object.assign(server[0].days[0].rows[0], { name: '暂停深蹲', tempo: [{ seconds: 2, phase: '停' }] })
    const snapshot = weeks('server')
    snapshot[0].days[0].rows[0].name = '暂停深蹲'
    saveDraftMirror('plan', { weeks: snapshot, weeksCount: 1, planStartDate: '2026-01-01' })
    expect(loadDraftMirror('plan')?.content).toMatchObject({ tempoAware: true })
    await act(async () => root.render(<PlanEditor initialWeeks={server} weeksCount={1}
      planStartDate="2026-01-01" currentPlanId="plan" studentName="A" planName="B"/>))
    act(() => click(host, '恢复'))
    expect(openBlockDay(host).querySelector<HTMLInputElement>('.tempo-box')!.value).toBe('')
    expect(loadDraftMirror('plan')!.content.weeks[0].days[0].rows[0].tempo).toBeUndefined()
  })

  it('138 flush after undo keeps the published tempo review baseline', async () => {
    vi.useFakeTimers()
    const original = weeks('baseline')
    Object.assign(original[0].days[0].rows[0], { name: '节奏深蹲', tempoDraft: ['慢下'] })
    await act(async () => root.render(<PlanEditor initialWeeks={original} weeksCount={1}
      planStartDate="2026-01-01" currentPlanId="plan" studentName="A" planName="B" initialPublished onSave={vi.fn()}/>))
    openBlockDay(host)
    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'undone'))
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    await act(async () => { window.dispatchEvent(new Event('beforeunload')) })
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0]).toMatchObject({
      note: 'baseline', tempoDraft: ['慢下'],
    })
  })

  it('138 protects newer local and remote edits during a tempo review save', async () => {
    vi.useFakeTimers()
    const original = weeks('first')
    original[0].days[0].rows[0].name = '节奏深蹲'
    const first = deferred<void>()
    const next = deferred<void>()
    const onSave = vi.fn(async (saved: Week[]) => {
      await (onSave.mock.calls.length === 1 ? first : next).promise
      return { weeks: saved, changedDays: 1, degradedRows: 0, skippedRows: 0 }
    })
    await act(async () => root.render(<PlanEditor initialWeeks={original} weeksCount={1}
      planStartDate="2026-01-01" currentPlanId="plan" studentName="A" planName="B" onSave={onSave}/>))
    openBlockDay(host)
    const field = host.querySelector<HTMLInputElement>('.tempo-box')!
    act(() => setInput(field, '310x'))
    await act(async () => vi.advanceTimersByTimeAsync(1500))
    expect(onSave).toHaveBeenCalledOnce()
    act(() => setInput(field, '410x'))
    await act(async () => vi.advanceTimersByTimeAsync(900))
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].tempoRaw).toBe('410x')
    await act(async () => first.resolve())
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].tempoRaw).toBe('410x')
    await act(async () => vi.advanceTimersByTimeAsync(4000))
    expect(pendingApi.putPendingRevision.mock.calls.at(-1)?.[1].content.weeks[0].days[0].rows[0].tempoRaw).toBe('410x')
  })

  it('138 keeps invalid tempo across a successful save and remount, then clears the snapshot on correction', async () => {
    vi.useFakeTimers()
    const original = weeks('untouched')
    original[0].days[0].rows[0].name = '节奏深蹲'
    const onSave = vi.fn(async (saved: Week[]) => ({weeks:saved,changedDays:1,degradedRows:0,skippedRows:0}))
    const mount = async (key:string) => {
      await act(async () => root.render(<PlanEditor key={key} initialWeeks={original} weeksCount={1}
        planStartDate="2026-01-01" planUpdatedAt="2026-10-01T00:00:00Z" currentPlanId="plan" studentName="A" planName="B" onSave={onSave}/>))
      openBlockDay(host)
      return host.querySelector<HTMLInputElement>('.tempo-box')!
    }
    const field = await mount('first')
    act(() => { field.focus(); setInput(field,'310x'); field.blur() })
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(onSave).toHaveBeenCalledOnce()
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].tempoRaw).toBe('310x')
    const restored = await mount('second')
    expect(restored.value).toBe('310x')
    act(() => { restored.focus(); setInput(restored,'310'); restored.blur() })
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(loadDraftMirror('plan')).toBeNull()
  })

  it('labels degraded draft content as locally stashed when the remote PUT is unavailable', async () => {
    vi.useFakeTimers()
    pendingApi.putPendingRevision.mockRejectedValue({ status: 404 })
    const draftWeeks = weeks('server')
    draftWeeks[0].days[0].rows[0].boxes = []
    const onSave = vi.fn(async (saved: Week[]) => ({
      changedDays: 1, degradedRows: 1, skippedRows: 0, weeks: saved,
    }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={draftWeeks} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="草稿计划" currentPlanId="plan" onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, '本地半填内容'))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })

    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent)
      .toContain('已自动保存 · 1 个动作待填全或需修正（内容已本地暂存）')
  })

  it('marks a draft snapshot covered after a complete tree save', async () => {
    vi.useFakeTimers()
    const onSave = vi.fn(async (saved: Week[]) => ({
      changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved,
    }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="草稿计划" currentPlanId="plan" onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, '完整修改'))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it('leaves no stale mirror after restoring a metadata-mismatched published candidate and saving', async () => {
    vi.useFakeTimers()
    // Draft-era mirror: different start date than the now-published plan.
    saveDraftMirror('plan', {
      weeks: weeks('draft-era edit'),
      planStartDate: '2025-12-01',
      weeksCount: 1,
    }, localStorage, () => new Date('2026-07-18T09:30:00Z'))
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => click(host, '恢复'))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('draft-era edit')
    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(loadDraftMirror('plan')).toBeNull()
  })

  it('keeps published rest recovery when delivery degrades retained rows', async () => {
    vi.useFakeTimers()
    const initial = weeks('retained partial value')
    initial[0].days[0].dayType = 'rest'
    initial[0].days[0].rest = true
    Object.assign(initial[0].days[2], { dayType: 'training', rest: false, rows: [row('ready')] })
    saveDraftMirror('plan', { weeks: initial, planStartDate: '2026-01-01', weeksCount: 1 })
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 1, skippedRows: 0, weeks: saved }))
    await act(async () => root.render(<PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
      studentName="学员" planName="计划" currentPlanId="plan" initialPublished restDaysEnabled onSave={onSave} />))
    act(() => click(host, '恢复'))
    pendingApi.deletePendingRevision.mockClear()
    await act(async () => { click(host, '更新计划'); await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(onSave).toHaveBeenCalledOnce()
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('retained partial value')
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
  })

  it('restores legacy mixed-day content without erasing the server day type', async () => {
    const initial = weeks('locked')
    initial[0].days[0].dayType = 'training'
    initial[0].days[0].rows[0].hasLogs = true
    initial[0].days[0].rows.push({ ...row('editable'), id: 'editable', serverRowId: 'editable' })
    const legacy = structuredClone(initial)
    delete legacy[0].days[0].dayType
    legacy[0].days[0].rows[1].note = 'legacy edit'
    saveDraftMirror('plan', { weeks: legacy, planStartDate: '2026-01-01', weeksCount: 1 })
    await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} planStartDate="2026-01-01"
      studentName="学员" planName="计划" currentPlanId="plan" initialPublished restDaysEnabled />))
    act(() => click(host, '恢复'))
    openBlockDay(host)
    expect([...host.querySelectorAll<HTMLTextAreaElement>('[data-c="note"] textarea')].map(input => input.value)).toContain('legacy edit')
  })

  it('retains a newer mirror when the coach edits during an in-flight save', async () => {
    vi.useFakeTimers()
    let resolveSave!: () => void
    const onSave = vi.fn((saved: Week[]) => new Promise<{ changedDays: number; degradedRows: number; skippedRows: number; weeks: Week[] }>((resolve) => {
      resolveSave = () => resolve({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved })
    }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    const note = host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!
    act(() => setInput(note, 'save snapshot'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    act(() => click(host, '更新计划'))
    expect(onSave).toHaveBeenCalledTimes(1)

    act(() => setInput(note, 'newer edit'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    await act(async () => {
      resolveSave()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('newer edit')
  })

  it('chooses the newer remote candidate over local and labels its source', async () => {
    saveDraftMirror('plan', {
      weeks: weeks('older local'), planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage, () => new Date('2026-08-22T09:00:00Z'))
    const remote = createDraftMirror('plan', {
      weeks: weeks('newer remote'), planStartDate: '2026-01-01', weeksCount: 1,
    }, () => new Date('2026-08-22T10:00:00Z'))
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: remote.planId, version: remote.version, content_hash: remote.contentHash,
      content: remote.content, saved_at: remote.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')?.textContent).toContain('云端暂存')
    act(() => click(host, '恢复'))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('newer remote')
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it.each(['known','unknown'])('066 keeps a %s cloud copy safe while it cannot be read', async kind => {
    vi.useFakeTimers()
    const remote = createDraftMirror('plan',{weeks:weeks('cloud'),weeksCount:1,planStartDate:'2026-01-01'})
    let offline = true
    pendingApi.getPendingRevision.mockImplementation(async () => {
      if (offline) throw Error('offline')
      return {plan_id:'plan',version:remote.version,content_hash:remote.contentHash,content:remote.content,
        saved_at:'2026-08-22T10:00:00Z'}
    })
    const onSave = vi.fn(async (next: Week[]) => ({changedDays:1,degradedRows:0,skippedRows:0,weeks:next}))
    await act(async () => root.render(<PlanEditor initialWeeks={weeks('tree')} weeksCount={1} onSave={onSave}
      pendingRevisionSavedAt={kind === 'known' ? '2026-08-22T10:00:00Z' : null}
      planStartDate="2026-01-01" planUpdatedAt="2026-08-22T09:00:00Z" studentName="A" planName="B" currentPlanId="plan"/>))
    const locked = () => host.querySelector('.block-layout')!.hasAttribute('inert')
    expect(locked()).toBe(kind === 'known')
    if (kind === 'unknown') return
    for (const init of [{key:'ArrowUp'},{key:'d',ctrlKey:true},{key:'Delete'},{key:'s',metaKey:true}]) {
      await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown',{...init,bubbles:true,cancelable:true})) })
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(20000) })
    expect(locked()).toBe(true)
    expect(onSave).not.toHaveBeenCalled()
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
    offline = false
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(locked()).toBe(false)
    openBlockDay(host)
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!.value).toBe('cloud')
  })

  it('067 locks an imported draft until its snapshot is read, then holds back the incomplete rows', async () => {
    vi.useFakeTimers()
    // 3×5 without a load: the plan holds a free weight, the snapshot what the sheet said.
    const read: ExerciseRow = {...row('慢放'),intensity:null,weightMode:'uniform',boxes:Array.from({length:3},() => ({val:'',empty:true}))}
    const holding = (exercise: ExerciseRow) => weeks('').map(w => ({...w,days:w.days.map(d => d.rows.length ? {...d,rows:[exercise]} : d)}))
    const remote = createDraftMirror('plan',{weeks:holding(read),weeksCount:1,planStartDate:'2026-01-01'})
    pendingApi.getPendingRevision.mockRejectedValueOnce(Error('offline')).mockResolvedValue({plan_id:'plan',version:remote.version,
      content_hash:remote.contentHash,content:remote.content,saved_at:'2026-08-22T09:00:00.001Z'})
    const onPublish = vi.fn(async () => {}), onSave = vi.fn(async (next: Week[]) => ({changedDays:0,degradedRows:0,skippedRows:0,weeks:next}))
    await act(async () => root.render(<PlanEditor initialWeeks={holding({...read,weightMode:'free_weight'})} weeksCount={1}
      onSave={onSave} onPublish={onPublish} pendingRevisionSavedAt="2026-08-22T09:00:00.001Z" planUpdatedAt="2026-08-22T09:00:00Z"
      planStartDate="2026-01-01" studentName="A" planName="B" currentPlanId="plan"/>))
    const locked = () => host.querySelector('.block-layout')!.hasAttribute('inert')
    expect(locked()).toBe(true)
    await act(async () => host.querySelector<HTMLButtonElement>('.block-primary')!.click())
    expect(promptText()).toContain('云端')
    await acknowledge()
    expect(onPublish).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(locked()).toBe(false)
    await act(async () => host.querySelector<HTMLButtonElement>('.block-primary')!.click())
    expect(promptText()).toContain('还不能发布：有 1 个动作')
    await acknowledge()
    expect(onPublish).not.toHaveBeenCalled()
  })

  it.each([
    ['incomplete', {boxes:[{val:'',empty:true}]}, true], ['unbound', {exerciseId:null}, true],
    ['doubtful', {importDoubts:['inferred' as const]}, true], ['complete', {note:'改过'}, false],
  ] as const)('067 does not publish past a recovery notice whose copy is %s', async (_, change, blocked) => {
    const copy = weeks('')
    copy[0].days[0].rows = [{...row('x'),...change} as ExerciseRow]
    // Stored here after the plan was first opened, so it is newer than both the plan and the cloud copy.
    saveDraftMirror('plan',{weeks:copy,weeksCount:1,planStartDate:'2026-01-01'},localStorage,() => new Date('2026-08-22T10:00:00Z'))
    const remote = createDraftMirror('plan',{weeks:copy,weeksCount:1,planStartDate:'2026-01-01'})
    pendingApi.getPendingRevision.mockResolvedValue({plan_id:'plan',version:remote.version,content_hash:remote.contentHash,
      content:remote.content,saved_at:'2026-08-22T09:00:00.001Z'})
    const onPublish = vi.fn(async () => {}), onSave = vi.fn(async (next: Week[]) => ({changedDays:0,degradedRows:0,skippedRows:0,weeks:next}))
    await act(async () => root.render(<PlanEditor initialWeeks={weeks('')} weeksCount={1} onSave={onSave} onPublish={onPublish}
      pendingRevisionSavedAt="2026-08-22T09:00:00.001Z" planUpdatedAt="2026-08-22T09:00:00Z"
      planStartDate="2099-01-01" studentName="A" planName="B" currentPlanId="plan"/>))
    expect(host.querySelector('[data-testid=draft-mirror-banner]')).not.toBeNull()
    const publish = () => act(async () => host.querySelector<HTMLButtonElement>('.block-primary')!.click())
    await publish()
    if (!blocked) return expect(onPublish).toHaveBeenCalledOnce()
    expect(promptText()).toContain('先处理上面的恢复提示，再发布。')
    await acknowledge()
    expect(onPublish).not.toHaveBeenCalled()
    act(() => click(host,'丢弃'))
    await publish()
    expect(onPublish).toHaveBeenCalledOnce()
  })

  it('066 reads the cloud copy when a read-only plan becomes editable', async () => {
    const request = deferred<void>()
    pendingApi.getPendingRevision.mockImplementation(async () => { await request.promise; return null })
    const view = (readOnly:boolean) => <PlanEditor initialWeeks={weeks('tree')} weeksCount={1} readOnly={readOnly}
      pendingRevisionSavedAt="2026-08-22T10:00:00Z" planStartDate="2026-01-01" planUpdatedAt="2026-08-22T09:00:00Z" studentName="A" planName="B" currentPlanId="plan"/>
    await act(async () => root.render(view(true)))
    expect(pendingApi.getPendingRevision).not.toHaveBeenCalled()
    await act(async () => root.render(view(false)))
    expect(pendingApi.getPendingRevision).toHaveBeenCalledOnce()
    expect(host.querySelector('.block-layout')!.hasAttribute('inert')).toBe(true)
    await act(async () => request.resolve())
    expect(host.querySelector('.block-layout')!.hasAttribute('inert')).toBe(false)
  })

  it('066 reads the cloud copy again after the plan was read-only for a while', async () => {
    vi.useFakeTimers()
    pendingApi.getPendingRevision.mockResolvedValue(null)
    const onSave = vi.fn(async (next: Week[]) => ({changedDays:1,degradedRows:0,skippedRows:0,weeks:next}))
    const view = (readOnly:boolean) => <PlanEditor initialWeeks={weeks('tree')} weeksCount={1} readOnly={readOnly} onSave={onSave}
      planStartDate="2026-01-01" planUpdatedAt="2026-08-22T09:00:00Z" studentName="A" planName="B" currentPlanId="plan"/>
    await act(async () => root.render(view(false)))
    await act(async () => root.render(view(true)))
    const remote = createDraftMirror('plan',{weeks:weeks('other device'),weeksCount:1,planStartDate:'2026-01-01'})
    pendingApi.getPendingRevision.mockResolvedValue({plan_id:'plan',version:remote.version,content_hash:remote.contentHash,
      content:remote.content,saved_at:'2026-08-22T10:00:00Z'})
    await act(async () => root.render(view(false)))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(pendingApi.getPendingRevision).toHaveBeenCalledTimes(2)
    for (const [saved] of onSave.mock.calls) expect(saved[0].days[0].rows[0].note).toBe('other device')
  })

  it('066 reads the cloud copy once, not again after its own saves', async () => {
    pendingApi.getPendingRevision.mockResolvedValue(null)
    const view = (at:string) => <PlanEditor initialWeeks={weeks('tree')} weeksCount={1}
      planStartDate="2026-01-01" planUpdatedAt={at} studentName="A" planName="B" currentPlanId="plan"/>
    await act(async () => root.render(view('2026-08-22T09:00:00Z')))
    await act(async () => root.render(view('2026-08-22T09:05:00Z')))
    expect(pendingApi.getPendingRevision).toHaveBeenCalledTimes(1)
  })

  it('066 does not upload local review flags over an unread remote snapshot when GET fails', async () => {
    vi.useFakeTimers()
    const candidate = weeks('tree')
    candidate[0].days[0].rows[0].importDoubts = ['inferred']
    saveDraftMirror('plan',{weeks:candidate,weeksCount:1,planStartDate:'2026-01-01'},
      localStorage,() => new Date('2026-08-22T10:00:00Z'))
    pendingApi.getPendingRevision.mockRejectedValue(Error('offline'))
    await act(async () => root.render(<PlanEditor initialWeeks={weeks('tree')} weeksCount={1}
      planStartDate="2026-01-01" planUpdatedAt="2026-08-22T09:00:00Z"
      studentName="A" planName="B" currentPlanId="plan"/>))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()
    expect(host.querySelector('[data-testid=draft-mirror-banner]')).not.toBeNull()
  })

  it('silently applies a draft remote snapshot that is newer than the plan tree', async () => {
    const remote = createDraftMirror('plan', {
      weeks: weeks('远端半填内容'), planStartDate: '2026-01-01', weeksCount: 1,
    }, () => new Date('2026-08-22T10:00:00Z'))
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: remote.planId, version: remote.version, content_hash: remote.contentHash,
      content: remote.content, saved_at: remote.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('服务端计划树')} weeksCount={1} planStartDate="2026-01-01"
          planUpdatedAt="2026-08-22T09:00:00Z" studentName="学员" planName="草稿"
          currentPlanId="plan" onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('远端半填内容')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
  })

  it('keeps a newer draft plan tree and deletes its stale remote snapshot', async () => {
    const remote = createDraftMirror('plan', {
      weeks: weeks('过期远端内容'), planStartDate: '2026-01-01', weeksCount: 1,
    }, () => new Date('2026-08-22T10:00:00Z'))
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: remote.planId, version: remote.version, content_hash: remote.contentHash,
      content: remote.content, saved_at: remote.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('较新的计划树')} weeksCount={1} planStartDate="2026-01-01"
          planUpdatedAt="2026-08-22T11:00:00Z" studentName="学员" planName="草稿"
          currentPlanId="plan" onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('较新的计划树')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it('does not offer a local stash older than the plan tree when the snapshot GET fails', async () => {
    pendingApi.getPendingRevision.mockRejectedValue(new Error('offline'))
    saveDraftMirror('plan', {
      weeks: weeks('过期本地稿'), planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage, () => new Date('2026-08-22T08:00:00Z'))

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('较新的计划树')} weeksCount={1} planStartDate="2026-01-01"
          planUpdatedAt="2026-08-22T09:00:00Z" studentName="学员" planName="草稿"
          currentPlanId="plan" onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('较新的计划树')
  })

  it('keeps the remote snapshot on the latest editor content across an in-flight degraded save', async () => {
    vi.useFakeTimers()
    const draftWeeks = weeks('第一版')
    draftWeeks[0].days[0].rows[0].boxes = []
    const firstSave = deferred<void>()
    const onSave = vi.fn((saved: Week[]) => {
      const res = { changedDays: 1, degradedRows: 1, skippedRows: 0, weeks: saved }
      // The follow-up save stays pending: the only refresh that can run is the
      // one riding the FIRST save's return, so the assertion below proves that
      // refresh carries the newer content, not the save's stale input.
      return onSave.mock.calls.length === 1
        ? firstSave.promise.then(() => res)
        : new Promise<typeof res>(() => {})
    })
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={draftWeeks} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="草稿计划" currentPlanId="plan" onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, '半填第一版'))
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(onSave).toHaveBeenCalledTimes(1)
    // The coach keeps typing while the save round-trip is in flight.
    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, '半填第二版'))
    await act(async () => { firstSave.resolve(); await vi.advanceTimersByTimeAsync(6000) })

    const putCalls = pendingApi.putPendingRevision.mock.calls
    expect(putCalls.length).toBeGreaterThan(0)
    const lastContent = putCalls[putCalls.length - 1][1].content
    // The refresh riding the save's return must never re-upload the stale input.
    expect(lastContent.weeks[0].days[0].rows[0].note).toBe('半填第二版')
  })

  it('deletes a draft remote snapshot whose content already matches the plan tree', async () => {
    const remote = createDraftMirror('plan', {
      weeks: weeks('相同内容'), planStartDate: '2026-01-01', weeksCount: 1,
    }, () => new Date('2026-08-22T12:00:00Z'))
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: remote.planId, version: remote.version, content_hash: remote.contentHash,
      content: remote.content, saved_at: remote.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('相同内容')} weeksCount={1} planStartDate="2026-01-01"
          planUpdatedAt="2026-08-22T11:00:00Z" studentName="学员" planName="草稿"
          currentPlanId="plan" onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it('keeps the newer local candidate when the remote candidate is older', async () => {
    saveDraftMirror('plan', {
      weeks: weeks('newer local'), planStartDate: '2026-01-01', weeksCount: 1,
    }, localStorage, () => new Date('2026-08-22T11:00:00Z'))
    const remote = createDraftMirror('plan', {
      weeks: weeks('older remote'), planStartDate: '2026-01-01', weeksCount: 1,
    }, () => new Date('2026-08-22T10:00:00Z'))
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: remote.planId, version: remote.version, content_hash: remote.contentHash,
      content: remote.content, saved_at: remote.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    expect(host.querySelector('[data-testid="draft-mirror-banner"]')?.textContent).toContain('本地草稿')
    act(() => click(host, '恢复'))
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('newer local')
  })

  it('ignores baseline mirrors and deletes damaged or already-covered remote data', async () => {
    const baseline = createDraftMirror('plan', {
      weeks: weeks('server'), planStartDate: '2026-01-01', weeksCount: 1,
    })
    saveDraftMirror('plan', baseline.content, localStorage)
    pendingApi.getPendingRevision.mockResolvedValue({
      plan_id: baseline.planId, version: baseline.version, content_hash: baseline.contentHash,
      content: baseline.content, saved_at: baseline.savedAt,
    })

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(loadDraftMirror('plan')).toBeNull()
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')

    act(() => root.unmount())
    host.remove()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    pendingApi.deletePendingRevision.mockClear()
    pendingApi.getPendingRevision.mockResolvedValue({
      ...baseline, plan_id: 'plan', content_hash: 'fnv1a32:damaged', saved_at: baseline.savedAt,
    })
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it('shows the warn stashed state and clears remote state after a successful update', async () => {
    vi.useFakeTimers()
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'cloud edit'))
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toContain('暂存中')
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    const status = host.querySelector<HTMLElement>('[data-testid="plan-save-status"]')!
    expect(status.textContent).toContain('已暂存 11:15')
    expect(status.classList.contains('published-dirty')).toBe(true)
    expect([...host.querySelectorAll('button')].find((button) => button.textContent === '更新计划')?.classList.contains('block-primary')).toBe(true)

    pendingApi.deletePendingRevision.mockClear()
    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('已发布给 学员')
    expect(host.querySelector('.coach-toast')?.textContent).toBe('已更新 学员 的计划')
    expect(host.querySelector('[data-testid="plan-save-status"]')?.classList.contains('published-dirty')).toBe(false)
  })

  it('recreates the remote writer during StrictMode effect replay and still PUTs edits', async () => {
    vi.useFakeTimers()
    await act(async () => {
      root.render(
        <StrictMode>
          <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
            studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />
        </StrictMode>,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'strict edit'))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })

    expect(pendingApi.putPendingRevision).toHaveBeenCalledTimes(1)
    expect(pendingApi.putPendingRevision.mock.calls[0][1].content.weeks[0].days[0].rows[0].note)
      .toBe('strict edit')
  })

  it('updates from the current page and clears an open recovery candidate', async () => {
    offerRemoteCandidate()
    const onSave = vi.fn(async (saved: Week[]) => ({
      changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved,
    }))

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    pendingApi.deletePendingRevision.mockClear()

    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(promptDialog()).toBeNull()
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0][0].days[0].rows[0].note).toBe('server')
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).toBeNull()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent).toBe('已发布给 学员')
    expect(host.querySelector('.coach-toast')?.textContent).toBe('已更新 学员 的计划')
  })

  it('keeps the recovery candidate when updating the current page fails', async () => {
    offerRemoteCandidate()
    const onSave = vi.fn().mockRejectedValue(new ReconciliationError('PLAN_SET_SPEC_INCOMPLETE'))

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    pendingApi.deletePendingRevision.mockClear()

    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="plan-save-status"]')?.textContent)
      .not.toContain('已更新 学员 的计划')
  })

  it('blocks update while the remote recovery GET is still pending', () => {
    const request = deferred<ReturnType<typeof createDraftMirror>>()
    pendingApi.getPendingRevision.mockImplementation(() => request.promise)
    const onSave = vi.fn()

    act(() => root.render(
      <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
    ))
    openBlockDay(host)

    act(() => click(host, '更新计划'))

    expect(promptText()).toContain('正在检查云端暂存')
    expect(promptDialog()?.querySelectorAll('button')).toHaveLength(1)
    expect(onSave).not.toHaveBeenCalled()
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()
  })

  it('keeps edits protected while the recovery GET is in flight', async () => {
    vi.useFakeTimers()
    const request = deferred<ReturnType<typeof createDraftMirror>>()
    pendingApi.getPendingRevision.mockImplementation(() => request.promise.then((mirror) => ({
      plan_id: mirror.planId, version: mirror.version, content_hash: mirror.contentHash,
      content: mirror.content, saved_at: mirror.savedAt,
    })))
    act(() => root.render(
      <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
        studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
    ))
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'edit during GET'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    expect(loadDraftMirror('plan')?.content.weeks[0].days[0].rows[0].note).toBe('edit during GET')
    expect(pendingApi.putPendingRevision).not.toHaveBeenCalled()

    const candidate = createDraftMirror('plan', {
      weeks: weeks('remote candidate'), planStartDate: '2026-01-01', weeksCount: 1,
    })
    await act(async () => {
      request.resolve(candidate)
      await request.promise
      await Promise.resolve()
    })
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('edit during GET')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).not.toBeNull()

    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(pendingApi.putPendingRevision.mock.calls.at(-1)?.[1].content.weeks[0].days[0].rows[0].note)
      .toBe('edit during GET')
  })

  it.each(['恢复', '丢弃'] as const)(
    '%s followed by immediate unmount still DELETEs after an in-flight PUT',
    async (decision) => {
      vi.useFakeTimers()
      const candidate = createDraftMirror('plan', {
        weeks: weeks('remote candidate'), planStartDate: '2026-01-01', weeksCount: 1,
      })
      pendingApi.getPendingRevision.mockResolvedValue({
        plan_id: candidate.planId, version: candidate.version, content_hash: candidate.contentHash,
        content: candidate.content, saved_at: candidate.savedAt,
      })
      const putRequest = deferred<{
        plan_id: string; version: number; content_hash: string; saved_at: string
      }>()
      pendingApi.putPendingRevision.mockImplementationOnce(() => putRequest.promise)
      await act(async () => {
        root.render(
          <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
            studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()} />,
        )
        await Promise.resolve()
      })
    openBlockDay(host)

      act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'PUT in flight'))
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      expect(pendingApi.putPendingRevision).toHaveBeenCalledTimes(1)
      act(() => click(host, decision))
      act(() => root.unmount())
      root = createRoot(host)
      expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()

      await act(async () => {
        putRequest.resolve({
          plan_id: 'plan', version: candidate.version, content_hash: candidate.contentHash,
          saved_at: candidate.savedAt,
        })
        await putRequest.promise
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
    },
  )

  it('a successful update followed by immediate unmount still DELETEs after an in-flight PUT', async () => {
    vi.useFakeTimers()
    const putRequest = deferred<{
      plan_id: string; version: number; content_hash: string; saved_at: string
    }>()
    pendingApi.putPendingRevision.mockImplementationOnce(() => putRequest.promise)
    const onSave = vi.fn(async (saved: Week[]) => ({ changedDays: 1, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={onSave} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)


    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, 'covered update'))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(pendingApi.putPendingRevision).toHaveBeenCalledTimes(1)
    await act(async () => {
      click(host, '更新计划')
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSave).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
    root = createRoot(host)
    expect(pendingApi.deletePendingRevision).not.toHaveBeenCalled()

    await act(async () => {
      putRequest.resolve({
        plan_id: 'plan', version: 3, content_hash: 'covered', saved_at: '2026-08-22T10:15:00.000Z',
      })
      await putRequest.promise
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(pendingApi.deletePendingRevision).toHaveBeenCalledWith('plan')
  })

  it.each([
    { state: 'stashing', advance: 0, expected: '离开后会丢失' },
    { state: 'saved', advance: 3000, expected: '已暂存到云端' },
    { state: 'local-only', advance: 10_000, expected: '离开后会丢失' },
  ])('uses the $state leave-guard copy', async ({ state, advance, expected }) => {
    vi.useFakeTimers()
    if (state === 'local-only') pendingApi.putPendingRevision.mockRejectedValue(new Error('offline'))
    let leaveGuard: (() => Promise<boolean>) | null = null
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={weeks('server')} weeksCount={1} planStartDate="2026-01-01"
          studentName="学员" planName="计划" currentPlanId="plan" initialPublished onSave={vi.fn()}
          onLeaveGuardChange={(guard) => { leaveGuard = guard }} />,
      )
      await Promise.resolve()
    })
    openBlockDay(host)

    act(() => setInput(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')!, state))
    if (advance > 0) await act(async () => { await vi.advanceTimersByTimeAsync(advance) })

    let decision!: Promise<boolean>
    act(() => { decision = leaveGuard!() })

    expect(promptText()).toContain(expected)
    await answerPrompt(false)
    await expect(decision).resolves.toBe(false)
  })

  it.each(['insert', 'delete', 'delete-training', 'delete-rest'] as const)('restores an unpublished empty-day %s from the real remote mirror', async action => {
    vi.useFakeTimers()
    const initial = relabelWeeksForStartDate(weeks(''), '2026-10-19')
    if (action !== 'insert') Object.assign(initial[0].days[3], { serverDayId: 'empty-day', rest: action === 'delete-rest', ...(action === 'delete-training' ? { dayType: 'training' } : action === 'delete-rest' ? { dayType: 'rest' } : {}) })
    const onSave = vi.fn(async (weeks: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) => ({ changedDays: 1, skippedRows: 0, degradedRows: 0, weeks: structuredClone(weeks) }))
    const render = async (key: string) => act(async () => root.render(<PlanEditor key={key}
      initialWeeks={initial} weeksCount={1} planStartDate="2026-10-19" studentName="学员" planName="计划"
      currentPlanId="empty-mirror" initialPublished planStatus="published" onSave={onSave} />))
    await render('first')
    if (action === 'insert') {
      act(() => host.querySelector<HTMLButtonElement>('[data-insert-before="0"] button')!.click())
      act(() => host.querySelector<HTMLButtonElement>('[data-insert-date="2026-10-22"]')!.click())
    } else {
      act(() => host.querySelector<HTMLElement>('[data-block-week="1"][data-dow="3"]')!.click())
      act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })))
      await answerPrompt(true)
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(pendingApi.putPendingRevision).toHaveBeenCalled()
    const mirror = pendingApi.putPendingRevision.mock.calls.at(-1)![1]
    expect(mirror.content.weeks[0].days[3].rest).toBe(action !== 'insert')
    expect(loadDraftMirror('empty-mirror')?.content.weeks[0].days[3].rest).toBe(action !== 'insert')
    pendingApi.getPendingRevision.mockResolvedValue({ plan_id: mirror.planId, version: mirror.version, content_hash: mirror.contentHash, content: mirror.content, saved_at: '2026-10-19T10:00:00Z' })
    await render('reopened')
    expect(host.querySelector('[data-testid="draft-mirror-banner"]')).not.toBeNull()
    act(() => click(host, '恢复'))
    const day = host.querySelector('[data-block-week="1"][data-dow="3"]')
    if (action === 'insert') expect(day?.querySelector('.block-date')?.textContent).toBe('D2 · 10/22')
    else expect(day?.querySelector('.block-date')?.textContent ?? '').not.toContain('D2')
    expect(host.querySelector('.block-topbar')?.textContent).toContain('有未推送修改')
    if (action !== 'insert') {
      await act(async () => click(host, '更新计划'))
      expect(onSave.mock.calls[0][4]).toEqual(['empty-day'])
    }
  })


  it('keeps a server empty day while restoring an older v3 snapshot that only edits another day', async () => {
    const initial = relabelWeeksForStartDate(weeks('live'), '2026-10-19')
    Object.assign(initial[0].days[3], { serverDayId: 'empty-day', rest: false })
    const old = structuredClone(initial)
    old[0].days[0].rows[0].note = 'legacy edit'
    old[0].days[3].rest = true // Shipped v3 writers normalized empty rows to rest.
    saveDraftMirror('legacy-empty', { weeks: old, planStartDate: '2026-10-19', weeksCount: 1 })
    await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} planStartDate="2026-10-19"
      studentName="学员" planName="计划" currentPlanId="legacy-empty" initialPublished />))
    act(() => click(host, '恢复'))
    expect(host.querySelector('[data-dow="3"] .block-date')?.textContent).toBe('D2 · 10/22')
    openBlockDay(host)
    expect(host.querySelector<HTMLTextAreaElement>('[data-c="note"] textarea')?.value).toBe('legacy edit')
  })

  it('does not turn a moved-away server day into an empty card when stashing a date edit', async () => {
    vi.useFakeTimers()
    const initial = relabelWeeksForStartDate(weeks(''), '2026-10-19')
    initial[0].days[0].serverDayId = 'source-day'
    await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} planStartDate="2026-10-19"
      studentName="学员" planName="计划" currentPlanId="move-mirror" initialPublished />))
    openBlockDay(host)
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="修改本日日期"]')!.click())
    act(() => setInput(host.querySelector<HTMLInputElement>('input[type="date"]')!, '2026-10-22'))
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    const mirror = pendingApi.putPendingRevision.mock.calls.at(-1)![1]
    expect(mirror.content.weeks[0].days[0]).toMatchObject({ rest: true, rows: [], serverDayId: null })
    expect(mirror.content.weeks[0].days[3].rows).toHaveLength(1)
  })

  it('keeps a server empty day when a recovered deletion has no matching local action evidence', async () => {
    const initial = relabelWeeksForStartDate(weeks(''), '2026-10-19')
    Object.assign(initial[0].days[3], { serverDayId: 'empty-day', rest: false })
    const candidate = structuredClone(initial)
    Object.assign(candidate[0].days[3], { serverDayId: null, rest: true })
    saveDraftMirror('foreign-deletion', { weeks: candidate, planStartDate: '2026-10-19', weeksCount: 1 })
    const onSave = vi.fn(async (saved: Week[], _start?: string | null, _past?: boolean, _progress?: unknown, _deleted?: readonly string[]) =>
      ({ changedDays: 0, degradedRows: 0, skippedRows: 0, weeks: saved }))
    await act(async () => root.render(<PlanEditor initialWeeks={initial} weeksCount={1} planStartDate="2026-10-19"
      studentName="学员" planName="计划" currentPlanId="foreign-deletion" initialPublished onSave={onSave} />))
    act(() => click(host, '恢复'))
    expect(host.querySelector('[data-block-week="1"][data-dow="3"] .block-date')?.textContent).toBe('D2 · 10/22')
    await act(async () => click(host, '更新计划'))
    expect(onSave).toHaveBeenCalledOnce()
    expect(onSave.mock.calls[0][0][0].days[3]).toMatchObject({ rest: false, rows: [], serverDayId: 'empty-day' })
    expect(onSave.mock.calls[0][4]).toEqual([])
  })

  it('does not reuse discarded deletion evidence if the same remote snapshot is offered again', async () => {
    vi.useFakeTimers()
    const initial = relabelWeeksForStartDate(weeks(''), '2026-10-19')
    Object.assign(initial[0].days[3], { serverDayId: 'empty-day', rest: false })
    const render = (key: string) => act(async () => root.render(<PlanEditor key={key} initialWeeks={initial} weeksCount={1}
      planStartDate="2026-10-19" studentName="学员" planName="计划" currentPlanId="discard-deletion" initialPublished />))
    await render('first')
    act(() => host.querySelector<HTMLElement>('[data-block-week="1"][data-dow="3"]')!.click())
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })))
    await answerPrompt(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    const mirror = pendingApi.putPendingRevision.mock.calls.at(-1)![1]
    const response = { plan_id: mirror.planId, version: mirror.version, content_hash: mirror.contentHash, content: mirror.content, saved_at: '2026-10-19T10:00:00Z' }
    pendingApi.getPendingRevision.mockResolvedValue(response)
    await render('discard')
    act(() => click(host, '丢弃'))
    pendingApi.getPendingRevision.mockResolvedValue(response)
    await render('remote-again')
    act(() => click(host, '恢复'))
    expect(host.querySelector('[data-block-week="1"][data-dow="3"] .block-date')?.textContent).toBe('D2 · 10/22')
  })

})
