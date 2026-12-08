import { openBlockDay } from './blockGridTestUtils'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import type { DayCol, ExerciseRow, Week } from './types'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function row(): ExerciseRow {
  return {
    id: 'squat',
    serverRowId: null,
    serverSortOrder: null,
    hasLogs: false,
    conflictMessage: null,
    exerciseId: 'squat',
    name: '竞技深蹲',
    ku: true,
    custom: false,
    isMain: true,

    aux: false,
    reps: '3',
    mode: 'kg',
    boxes: [{ val: '150', empty: false }],
    note: '',
  }
}

function week(num = 31): Week {
  const days: DayCol[] = Array.from({ length: 7 }, (_, dow) => ({
    dow,
    dowLabel: `周${dow + 1}`,
    dateLabel: `${num === 31 ? 7 : 8}/${num === 31 ? 27 + dow : 3 + dow}`,
    rest: dow !== 0,
    rows: dow === 0 ? [{ ...row(), id: `squat-${num}` }] : [],
  }))
  return {
    num,
    num2: String(num).padStart(2, '0'),
    range: num === 31 ? '7/27–8/2' : '8/3–8/9',
    isCurrent: num === 31,
    vol: '',
    days,
  }
}

function keyboardWeek(): Week {
  const first = {
    ...row(),
    id: 'squat-first',
    boxes: [
      { val: '150', empty: false },
      { val: '145', empty: false },
      { val: '140', empty: false },
    ],
  }
  const second = {
    ...row(),
    id: 'squat-second',
    name: '暂停深蹲',
    boxes: [
      { val: '130', empty: false },
      { val: '125', empty: false },
      { val: '120', empty: false },
    ],
  }
  const base = week()
  return {
    ...base,
    days: base.days.map((day) => day.dow === 0 ? { ...day, rows: [first, second] } : day),
  }
}

function setInput(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('plan editor cell selection UI', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  })

  it('selects one independent cell, and collapses editing with Escape', () => {
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentName="学员" planName="计划" />,
    ))
    openBlockDay(host, 31)

    const nameInput = host.querySelector<HTMLInputElement>('[data-plan-cell="name"] input')!
    act(() => nameInput.dispatchEvent(new MouseEvent('click', { bubbles: true })))

    expect(host.querySelector('[data-plan-cell="name"]')?.className).toContain('plan-cell-selected')
    expect(host.querySelector('.day.sel')).not.toBeNull()
    expect(host.querySelector('.exrow.row-sel')).not.toBeNull()

    const cases = [
      ['sets', '组数'],
      ['reps', '次数'],
      ['intensity', '强度'],
      ['weight', '固定重量'],
    ] as const
    for (const [field] of cases) {
      const cell = host.querySelector<HTMLElement>(`[data-plan-cell="${field}"]`)!
      const input = cell.matches('input,select') ? cell : cell.querySelector<HTMLElement>('input,select')!
      act(() => input.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      expect(host.querySelectorAll('.plan-cell-selected')).toHaveLength(1)
      expect(host.querySelector(`[data-plan-cell="${field}"]`)?.className).toContain('plan-cell-selected')
    }

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(host.querySelector('.plan-cell-selected')).toBeNull()
  })

  it('switches the one editing cell to another week', () => {
    act(() => root.render(<PlanEditor initialWeeks={[week(31), week(32)]} weeksCount={2} studentName="学员" planName="计划" />))
    openBlockDay(host, 31)
    openBlockDay(host, 32)
    expect(host.querySelectorAll('.daygrid')).toHaveLength(1)
    expect(host.querySelector('.is-editing')?.getAttribute('data-block-week')).toBe('32')
  })

  it('selects the sets cell on focus and retains its local draft', () => {
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentName="学员" planName="计划" />,
    ))
    openBlockDay(host, 31)

    const setsInput = host.querySelector<HTMLInputElement>('[data-plan-cell="sets"] input')!
    act(() => setsInput.focus())

    act(() => setInput(setsInput, ''))

    act(() => setInput(setsInput, '4'))
  })

  it('a blurred sets edit lands as one undo record without restoring the retired formula bar', () => {
    act(() => root.render(
      <PlanEditor initialWeeks={[week()]} weeksCount={1} studentName="学员" planName="计划" />,
    ))
    openBlockDay(host, 31)

    const setsInput = host.querySelector<HTMLInputElement>('[data-plan-cell="sets"] input')!
    const initialCount = setsInput.value
    act(() => setsInput.focus())
    act(() => setInput(setsInput, '4'))
    act(() => { setsInput.blur(); setsInput.dispatchEvent(new FocusEvent('blur', { bubbles: true })) })
    expect(host.querySelector<HTMLInputElement>('[data-plan-cell="sets"] input')!.value).toBe('4')

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    })
    expect(host.querySelector<HTMLInputElement>('[data-plan-cell="sets"] input')!.value).toBe(initialCount)
    expect(host.querySelector('.plan-formula-bar')).toBeNull()
  })

  it('moves through the Tab chain, wraps to the next row, and keeps Enter in the same column', async () => {
    await act(async () => {
      root.render(
        <PlanEditor key="mutable" initialWeeks={[keyboardWeek()]} weeksCount={1} studentName="学员" planName="计划" />,
      )
    })
    openBlockDay(host, 31)
    const firstName = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-plan-cell="name"] input')!
    await act(async () => { firstName.focus() })

    for (const expected of ['sets', 'reps', 'intensity', 'weight', 'weight', 'weight', 'name']) {
      await act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Tab',
          bubbles: true,
          cancelable: true,
        }))
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      })
      expect(host.querySelector('.plan-cell-selected')?.getAttribute('data-plan-cell')).toBe(expected)
    }
    expect(host.querySelector('.plan-cell-selected')?.closest('[data-rowid]')?.getAttribute('data-rowid')).toBe('squat-second')

    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(host.querySelector('.plan-cell-selected')?.closest('[data-rowid]')?.getAttribute('data-rowid')).toBe('squat-first')
    expect(host.querySelector('.plan-cell-selected')?.getAttribute('data-set-index')).toBe('2')

    const firstStrength = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index="0"]')!
    await act(async () => { firstStrength.focus() })
    await act(async () => {
      firstStrength.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(host.querySelector('.plan-cell-selected')?.closest('[data-rowid]')?.getAttribute('data-rowid')).toBe('squat-second')
    expect(host.querySelector('.plan-cell-selected')?.getAttribute('data-set-index')).toBe('0')
  })

  it('traverses an empty legacy per-set weight as one visible dropdown', async () => {
    const weeks = [keyboardWeek()]
    const first = weeks[0].days[0].rows[0]
    first.boxes = first.boxes.map(() => ({ val: '', empty: true }))
    first.weightMode = 'per_set'
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="学员" planName="计划" />))
    const card = openBlockDay(host, 31)
    const tab = async () => act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
      await new Promise(resolve => window.setTimeout(resolve, 0))
    })
    act(() => card.querySelector<HTMLSelectElement>('[data-c="int"] select')!.focus())
    await tab()
    expect(document.activeElement).toBe(card.querySelector('[data-c="weight"] select'))
    await tab()
    expect(document.activeElement).toBe(card.querySelector('[data-rowid="squat-second"] [data-c="name"] input'))
  })

  it('commits a set-count draft through blur before Tab moves', async () => {
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[keyboardWeek()]} weeksCount={1} studentName="学员" planName="计划" />,
      )
    })
    openBlockDay(host, 31)
    const setsInput = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-plan-cell="sets"] input')!
    await act(async () => { setsInput.focus() })
    act(() => setInput(setsInput, ''))

    await act(async () => {
      setsInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-plan-cell="sets"] input')?.value).toBe('')
    expect(host.querySelector('.plan-cell-selected')?.getAttribute('data-plan-cell')).toBe('reps')
  })

  it('fills per-set weights with ⌘D and refuses mutation in read-only plans', async () => {
    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[keyboardWeek()]} weeksCount={1} studentName="学员" planName="计划" />,
      )
    })
    openBlockDay(host, 31)
    const firstStrength = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index="0"]')!
    await act(async () => { firstStrength.focus() })
    await act(async () => {
      firstStrength.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'd',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }))
    })
    expect([...host.querySelectorAll<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index]')].map((input) => input.value))
      .toEqual(['150', '150', '150'])

    await act(async () => {
      root.render(
        <PlanEditor
          key="read-only"
          initialWeeks={[keyboardWeek()]}
          weeksCount={1}
          studentName="学员"
          planName="计划"
          readOnly
        />,
      )
    })
    openBlockDay(host, 31)
    const readOnlyFirst = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index="0"]')!
    expect([...host.querySelectorAll<HTMLInputElement>('[data-rowid] input')].every((input) => input.disabled)).toBe(true)
    const shortcut = new KeyboardEvent('keydown', {
      key: 'd',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    })
    await act(async () => {
      readOnlyFirst.dispatchEvent(shortcut)
    })
    expect(shortcut.defaultPrevented).toBe(true)
    expect([...host.querySelectorAll<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index]')].map((input) => input.value))
      .toEqual(['150', '145', '140'])
  })

  it('fills per-set intensity with the retained Cmd+D shortcut', async () => {
    const source = keyboardWeek()
    const first = source.days[0].rows[0]
    first.intensity = { mode: 'rpe', value: '7', high: '' }
    first.intensityMode = 'per_set'
    first.intensityBoxes = [
      { val: '7', empty: false },
      { val: '', empty: true },
      { val: '', empty: true },
    ]

    await act(async () => {
      root.render(
        <PlanEditor initialWeeks={[source]} weeksCount={1} studentName="学员" planName="计划" />,
      )
    })
    openBlockDay(host, 31)
    const firstIntensity = host.querySelector<HTMLInputElement>(
      '[data-rowid="squat-first"] [data-plan-cell="intensity"][data-set-index="0"]',
    )!
    await act(async () => { firstIntensity.focus() })
    await act(async () => {
      firstIntensity.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'd', metaKey: true, bubbles: true, cancelable: true,
      }))
    })

    expect([...host.querySelectorAll<HTMLInputElement>(
      '[data-rowid="squat-first"] [data-plan-cell="intensity"][data-set-index]',
    )].map((input) => input.value)).toEqual(['7', '7', '7'])
  })
})
