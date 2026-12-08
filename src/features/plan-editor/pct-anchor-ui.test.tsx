import { openBlockDay } from './blockGridTestUtils'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import { loadDraftMirror } from './draftMirror'
import type { DayCol, ExerciseRow, Week } from './types'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function row(id: string, pctAnchor?: ExerciseRow['pctAnchor']): ExerciseRow {
  return {
    id, serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: id, name: id, ku: true, custom: false, isMain: true,
    aux: false, reps: '5', mode: 'kg',
    intensity: { mode: 'pct', value: '75', high: '' },
    ...(pctAnchor ? { pctAnchor } : {}),
    intensityMode: 'uniform',
    intensityBoxes: [{ val: '75', empty: false }],
    weightMode: 'uniform', boxes: [{ val: '', empty: true }], note: '',
  }
}

function week(rows: ExerciseRow[]): Week {
  const days: DayCol[] = Array.from({ length: 7 }, (_, dow) => ({
    dow, dowLabel: `周${dow + 1}`, dateLabel: '', rest: dow !== 0, rows: dow === 0 ? rows : [],
  }))
  return { num: 1, num2: '01', range: '', isCurrent: true, vol: '', days }
}

function changeSelect(select: HTMLSelectElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('pct anchor merged selector', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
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
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    localStorage.clear()
    vi.useRealTimers()
  })

  it('offers the three percentage references and resets the pct anchor after a type switch', () => {
    act(() => root.render(
      <PlanEditor initialWeeks={[week([row('深蹲', 'e1rm')])]} weeksCount={1} studentName="学员" planName="计划" />,
    ))
    openBlockDay(host)

    const intensityType = host.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!
    expect([...intensityType.options].map((option) => option.textContent)).toEqual([
      '不设强度', '%1RM', '%e1RM', '%顶组', 'RPE', 'RIR', 'RPE 区间',
    ])
    expect(intensityType.value).toBe('e1rm')

    act(() => changeSelect(intensityType, 'rpe'))
    expect(host.querySelector('[aria-label="百分比锚点"]')).toBeNull()

    act(() => changeSelect(host.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!, 'one_rm'))
    expect(host.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')?.value).toBe('one_rm')
  })

  it('writes the chosen percentage reference to the draft without clearing its target', async () => {
    vi.useFakeTimers()
    const initial = row('深蹲', 'e1rm')
    act(() => root.render(<PlanEditor initialWeeks={[week([initial])]} weeksCount={1}
      studentName="学员" planName="计划" currentPlanId="edited-anchor" />))
    const card = openBlockDay(host)
    act(() => changeSelect(card.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!, 'top_set'))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })
    const saved = loadDraftMirror('edited-anchor')?.content.weeks[0].days[0].rows[0]
    expect(saved?.pctAnchor).toBe('top_set')
    expect(saved?.intensity).toEqual(initial.intensity)
  })

  it('shows the saved references as disabled intensity choices in read-only scan mode', () => {
    act(() => root.render(
      <PlanEditor
        initialWeeks={[week([row('默认'), row('估算', 'e1rm'), row('顶组', 'top_set')])]}
        weeksCount={1}
        studentName="学员"
        planName="历史计划"
        readOnly
      />,
    ))
    openBlockDay(host)

    expect(host.querySelector('[aria-label="百分比锚点"]')).toBeNull()
    expect([...host.querySelectorAll<HTMLSelectElement>('[aria-label="强度类型"]:disabled')].map(select => select.selectedOptions[0].textContent))
      .toEqual(['%1RM', '%e1RM', '%顶组'])
  })

  it('shows a locked anchor in the disabled merged selector', () => {
    const locked = { ...row('锁定', 'e1rm'), hasLogs: true }
    act(() => root.render(
      <PlanEditor initialWeeks={[week([locked])]} weeksCount={1} studentName="学员" planName="计划" />,
    ))
    openBlockDay(host)

    expect(host.querySelector('[data-rowid="锁定"] [aria-label="百分比锚点"]')).toBeNull()
    expect(host.querySelector<HTMLSelectElement>('[data-rowid="锁定"] [aria-label="强度类型"]:disabled')?.selectedOptions[0].textContent).toBe('%e1RM')
  })

  it.each(['weight_range', 'bodyweight'] as const)(
    'clears the anchor when switching pct to %s and restores the default when switching back',
    async (weightMode) => {
    vi.useFakeTimers()
    act(() => root.render(
      <PlanEditor initialWeeks={[week([row('深蹲', 'top_set')])]} weeksCount={1}
        studentName="学员" planName="计划" currentPlanId={`plan-${weightMode}`} />,
    ))
    openBlockDay(host)

    act(() => changeSelect(host.querySelector<HTMLSelectElement>('[aria-label="重量模式"]')!, weightMode))
    await act(async () => { await vi.advanceTimersByTimeAsync(800) })

    const switched = loadDraftMirror(`plan-${weightMode}`)?.content.weeks[0].days[0].rows[0]
    expect(switched && Object.hasOwn(switched, 'pctAnchor')).toBe(false)

    if (weightMode === 'bodyweight') {
      act(() => changeSelect(host.querySelector<HTMLSelectElement>('[aria-label="重量模式"]')!, 'fixed_weight'))
    }
    act(() => changeSelect(host.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!, 'one_rm'))
    expect(host.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')?.value).toBe('one_rm')
    },
  )
})
