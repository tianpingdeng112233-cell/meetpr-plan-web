import { openBlockDay } from './blockGridTestUtils'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExerciseIndex } from './exerciseIndex'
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

async function press(key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => { document.activeElement!.dispatchEvent(event) })
  await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 0)) })
  return event
}

function expectNameEnd(input: HTMLInputElement) {
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(input.value.length)
  expect(input.selectionEnd).toBe(input.value.length)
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

  function open(weeks: Week[], exerciseIndex?: ExerciseIndex) {
    act(() => root.render(<PlanEditor initialWeeks={weeks} weeksCount={weeks.length}
      studentName="学员" planName="计划" exerciseIndex={exerciseIndex} />))
    openBlockDay(host, weeks[0].num)
  }

  function input(rowId: string, field: string, index = 0) {
    return host.querySelectorAll<HTMLInputElement>(`[data-rowid="${rowId}"] [data-c="${field}"] input`)[index]
  }

  it.each(['name', 'sets', 'reps', 'int', 'weight'])('leaves left and right to the browser in %s, even at text boundaries', async field => {
    const plan = keyboardWeek()
    plan.days[0].rows[0].intensity = { mode: 'rpe', value: '7', high: '' }
    open([plan])
    // jsdom has no native caret motion. Verify the browser can handle every key.
    const current = input('squat-first', field)
    act(() => current.focus())
    for (const position of new Set([0, 1, current.value.length])) {
      current.setSelectionRange(position, position)
      for (const key of ['ArrowLeft', 'ArrowRight']) {
        expect((await press(key)).defaultPrevented).toBe(false)
        expect(document.activeElement).toBe(current)
      }
    }
  })

  it('tabs through sets, reps, intensity and weight before changing rows, in both directions', async () => {
    const plan = keyboardWeek()
    const [first, second] = plan.days[0].rows
    first.intensity = { mode: 'rpe', value: '7', high: '' }
    first.boxes = [{ val: '100', empty: false }]
    open([plan])
    const path = ['sets', 'reps', 'int', 'weight'].map(field => input(first.id, field))
    path.push(input(second.id, 'sets'))
    act(() => path[0].focus())
    for (const next of path.slice(1)) {
      expect((await press('Tab')).defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(next)
    }
    for (const previous of path.reverse().slice(1)) {
      expect((await press('Tab', true)).defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(previous)
    }
  })

  it('tabs across rows from intensity when weight has only a dropdown', async () => {
    const plan = keyboardWeek()
    const first = plan.days[0].rows[0]
    first.intensity = { mode: 'rpe', value: '7', high: '' }
    first.boxes = first.boxes.map(() => ({ val: '', empty: true }))
    first.weightMode = 'per_set'
    open([plan])
    expect(host.querySelector<HTMLSelectElement>('[data-rowid="squat-first"] [data-c="weight"] select')?.value).toBe('none')
    const intensity = input('squat-first', 'int')
    act(() => intensity.focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-second', 'sets'))
    await press('Tab', true)
    expect(document.activeElement).toBe(intensity)
  })

  it('visits all per-set intensities before weights, including across six-set bands', async () => {
    const plan = keyboardWeek()
    const first = plan.days[0].rows[0]
    first.intensity = { mode: 'rpe', value: '7', high: '' }
    first.intensityMode = 'per_set'
    first.boxes = Array.from({ length: 7 }, (_, i) => ({ val: String(120 + i), empty: false }))
    first.intensityBoxes = first.boxes.map(() => ({ val: '7', empty: false }))
    open([plan])
    act(() => input(first.id, 'reps').focus())
    for (const field of ['int', 'weight']) {
      for (let i = 0; i < 7; i++) {
        await press('Tab')
        expect(document.activeElement).toBe(input(first.id, field, i))
      }
    }
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-second', 'sets'))
    await press('Tab', true)
    expect(document.activeElement).toBe(input(first.id, 'weight', 6))
    await press('Tab', true)
    expect(document.activeElement).toBe(input(first.id, 'weight', 5))
  })

  it('skips the intensity dropdown in both directions', async () => {
    open([keyboardWeek()])
    const reps = input('squat-first', 'reps')
    act(() => reps.focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-first', 'weight'))
    await press('Tab', true)
    expect(document.activeElement).toBe(reps)
  })

  it('skips disabled reps and walks both weight range inputs without visiting the toggle', async () => {
    const plan = keyboardWeek()
    const first = plan.days[0].rows[0]
    first.intensity = { mode: 'weight_range', value: '120', high: '130' }
    open([plan])
    act(() => host.querySelector<HTMLButtonElement>('.reps-failure-toggle')!.click())
    expect(input(first.id, 'reps').disabled).toBe(true)
    act(() => input(first.id, 'sets').focus())
    await press('Tab')
    expect(document.activeElement).toBe(input(first.id, 'weight', 0))
    await press('Tab')
    expect(document.activeElement).toBe(input(first.id, 'weight', 1))
    await press('Tab', true)
    expect(document.activeElement).toBe(input(first.id, 'weight', 0))
  })

  it.each([false, true])('continues from a disabled reps selection after ArrowDown (pending 1RM suggestion: %s)', async pending => {
    open([keyboardWeek()])
    if (pending) {
      const bell = document.createElement('button')
      bell.className = 'training-alert-bell'
      bell.dataset.hasSuggestions = 'true'
      host.append(bell)
    }
    act(() => host.querySelector<HTMLButtonElement>('[data-rowid="squat-second"] .reps-failure-toggle')!.click())
    act(() => input('squat-first', 'reps').focus())
    await press('ArrowDown')
    expect(input('squat-second', 'reps').closest('.plan-cell-selected')).not.toBeNull()
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-second', 'weight'))
  })

  it('keeps a name selection in the input when pressing Right', async () => {
    open([keyboardWeek()])
    const name = input('squat-second', 'name')
    act(() => name.focus())
    name.setSelectionRange(1, name.value.length)
    expect((await press('ArrowRight')).defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(name)
  })

  it('tabs in display order across sections, landing on names only for blank rows', async () => {
    const plan = keyboardWeek()
    const [main, aux] = plan.days[0].rows
    aux.isMain = false
    const blank = { ...aux, id: 'blank', name: '', exerciseId: null, ku: false }
    plan.days[0].rows = [aux, main, blank, { ...aux, id: 'last' }]
    open([plan])
    act(() => input(main.id, 'weight', 2).focus())
    await press('Tab')
    expect(document.activeElement).toBe(input(aux.id, 'sets'))
    await press('Tab', true)
    expect(document.activeElement).toBe(input(main.id, 'weight', 2))

    act(() => input(aux.id, 'weight', 2).focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('blank', 'name'))
    await press('Tab')
    expect(document.activeElement).toBe(input('blank', 'sets'))

    act(() => input('last', 'sets').focus())
    await press('Tab', true)
    expect(document.activeElement).toBe(input('blank', 'name'))
    await press('Tab', true)
    expect(document.activeElement).toBe(input(aux.id, 'weight', 2))
  })

  it.each([false, true])('keeps the same day card and focused cell at the day boundary (shift=%s)', async shift => {
    const plan = week()
    plan.days[2].rest = false
    plan.days[2].rows = [{ ...row(), id: 'middle' }]
    open([plan, week(32)])
    const day = openBlockDay(host, 31, 2)
    const edge = input('middle', shift ? 'sets' : 'weight')
    act(() => edge.focus())
    const blur = vi.fn()
    edge.addEventListener('blur', blur)
    expect((await press('Tab', shift)).defaultPrevented).toBe(true)
    expect(host.querySelector('.is-editing')).toBe(day)
    expect(document.activeElement).toBe(edge)
    expect(blur).not.toHaveBeenCalled()
  })

  function pressIndex(tier: 'main_lift_variation' | 'accessory') {
    return new ExerciseIndex([{
      id: 'press', name: '测试推举', name_en: null, exercise_type: tier, main_lift_family: null,
      is_competition_lift: false, muscle_groups: ['core'], equipment: ['bodyweight'],
      movement_pattern: ['other'], competition_stance: null, created_by_coach_id: null,
      created_at: '2026-01-01T00:00:00Z',
    }])
  }

  it('moves back from the name with Shift+Tab without accepting a suggestion', async () => {
    open([keyboardWeek()], pressIndex('main_lift_variation'))
    const name = input('squat-second', 'name')
    act(() => { name.focus(); setInput(name, '推举') })
    expect(host.querySelector('[data-popover] [role="option"]')).not.toBeNull()
    await press('Tab', true)
    expect(document.activeElement).toBe(input('squat-first', 'weight', 2))
    expect(name.value).toBe('推举')
    expect(host.querySelector('[data-popover]')).toBeNull()
  })

  it.each([
    ['mouse', 'main_lift_variation'],
    ['Enter', 'main_lift_variation'],
    ['Enter', 'accessory'],
    ['Tab', 'main_lift_variation'],
    ['Tab', 'accessory'],
  ] as const)('keeps the name caret at the end after picking with %s (%s)', async (method, tier) => {
    open([keyboardWeek()], pressIndex(tier))
    const name = input('squat-first', 'name')
    act(() => { name.focus(); setInput(name, '测试推举') })
    name.setSelectionRange(1, 1)
    const option = host.querySelector('[data-popover] [role="option"]')!
    expect(option.textContent).toContain('测试推举')
    if (method !== 'mouse') expect((await press(method)).defaultPrevented).toBe(true)
    else act(() => { option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
    const bound = input('squat-first', 'name')
    expect(bound.closest('.exrow')!.classList.contains('aux')).toBe(tier === 'accessory')
    expect(bound.parentElement!.querySelector('.bound')).not.toBeNull()
    expect(host.querySelector('[data-popover]')).toBeNull()
    expectNameEnd(bound)
    if (method === 'Tab' && tier === 'main_lift_variation') {
      await press('Tab')
      expect(document.activeElement).toBe(input('squat-first', 'sets'))
    }
  })

  it('does not reclaim focus on a later edit after a pick with no plan change', () => {
    const plan = keyboardWeek()
    Object.assign(plan.days[0].rows[0], { exerciseId: 'press', name: '测试推举' })
    const props = { initialWeeks: [plan], weeksCount: 1, studentName: '学员', planName: '计划',
      exerciseIndex: pressIndex('main_lift_variation') }
    act(() => root.render(<PlanEditor {...props} />))
    openBlockDay(host, 31)
    const name = input('squat-first', 'name')
    act(() => { name.focus(); setInput(name, '推举') })
    // Undo restores the original binding while its suggestion is still open.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true })) })
    expect(name.value).toBe('测试推举')
    expect(name.parentElement!.querySelector('.bound')).not.toBeNull()
    // A read-only transition makes accepting the same hit a true no-op.
    act(() => root.render(<PlanEditor {...props} readOnly />))
    const option = host.querySelector('[data-popover] [role="option"]')!
    expect(option.textContent).toContain('测试推举')
    act(() => { option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
    expect(host.querySelector('[data-popover]')).toBeNull()
    act(() => root.render(<PlanEditor {...props} />))
    const reps = input('squat-second', 'reps')
    act(() => reps.focus())
    act(() => setInput(reps, '6'))
    expect(reps.value).toBe('6')
    expect(document.activeElement).toBe(reps)
  })

  it('tabs from the name to the same row’s sets and keeps Enter in the same column', async () => {
    open([keyboardWeek()])
    act(() => input('squat-first', 'name').focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-first', 'sets'))
    act(() => input('squat-second', 'name').focus())
    await press('Tab', true)
    expect(document.activeElement).toBe(input('squat-first', 'weight', 2))

    const firstStrength = host.querySelector<HTMLInputElement>('[data-rowid="squat-first"] [data-set-index="0"]')!
    await act(async () => { firstStrength.focus() })
    await act(async () => {
      firstStrength.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(host.querySelector('.plan-cell-selected')?.closest('[data-rowid]')?.getAttribute('data-rowid')).toBe('squat-second')
    expect(host.querySelector('.plan-cell-selected')?.getAttribute('data-set-index')).toBe('0')
  })

  it('tabs from an intensity dropdown straight to the next row even with empty legacy weights', async () => {
    const plan = keyboardWeek()
    const first = plan.days[0].rows[0]
    first.boxes = first.boxes.map(() => ({ val: '', empty: true }))
    first.weightMode = 'per_set'
    open([plan])
    act(() => host.querySelector<HTMLSelectElement>('[data-c="int"] select')!.focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-second', 'sets'))
  })

  it('tabs from the focused weight mode even if the last selected cell was on another row', async () => {
    open([keyboardWeek()])
    act(() => input('squat-second', 'reps').focus())
    act(() => host.querySelector<HTMLSelectElement>('[data-rowid="squat-first"] [data-c="weight"] select')!.focus())
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-first', 'weight'))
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
    expect(document.activeElement).toBe(input('squat-first', 'reps'))
  })

  it.each(['squat-first', 'squat-second'])('avoids vanishing inputs after clearing sets with reps disabled on %s', async id => {
    open([keyboardWeek()])
    act(() => host.querySelector<HTMLButtonElement>(`[data-rowid="${id}"] .reps-failure-toggle`)!.click())
    const sets = input(id, 'sets')
    act(() => sets.focus())
    act(() => setInput(sets, ''))
    await press('Tab')
    expect(document.activeElement).toBe(input('squat-second', 'sets'))
    if (id === 'squat-first') expect(input(id, 'weight')).toBeUndefined()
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
