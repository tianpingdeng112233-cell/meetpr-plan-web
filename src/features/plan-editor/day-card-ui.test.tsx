import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PlanEditor } from './PlanEditor'
import { blockWeeks, openBlockDay, blockKey } from './blockGridTestUtils'
import type { ExerciseRow } from './types'
import type { StudentSetLog } from '../../api/types'
import { resolveLocale, setLocale } from '../../i18n/locale'

const api = vi.hoisted(() => ({ logs: vi.fn() }))
vi.mock('../../api/coach', () => ({ getStudentSetLogs: api.logs, getExerciseStats: vi.fn().mockResolvedValue({ recent_sessions: [] }) }))
let host: HTMLDivElement, root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  api.logs.mockResolvedValue([])
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers() })

async function open(count: number, locked = false, onSave = vi.fn(), patch: Partial<ExerciseRow> = {}) {
  const weeks = blockWeeks([[0]])
  Object.assign(weeks[0].days[0].rows[0], {
    serverRowId: 'exercise', hasLogs: locked, boxes: Array.from({ length: count }, () => ({ val: '120', empty: false })),
    intensity: { mode: 'rpe', value: '8', high: '' }, ...patch,
  })
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} studentId="student" studentName="A"
    planName="Block" weeksCount={1} planStartDate="2026-10-19" onSave={onSave} />))
  return openBlockDay(host)
}

it('keeps English day-card options and per-set toggles compact', async () => {
  const previousLocale = resolveLocale()
  setLocale('en')
  vi.stubEnv('VITE_FREE_WEIGHT_ENABLED', 'true')
  try {
    const card = await open(4)
    const labels = card.querySelectorAll('.set-controls :is(option,button)')
    expect([...labels].filter(el => (el.textContent ?? '').length > (el.tagName === 'OPTION' ? 9 : 6))
      .map(el => el.textContent)).toEqual([])
  } finally {
    setLocale(previousLocale)
    vi.unstubAllEnvs()
  }
})

it('switches either prescription independently and spans the unified value across planned columns', async () => {
  const card = await open(4)
  const inputs = (field: string) => card.querySelectorAll<HTMLInputElement>(`[data-guard-field="${field}"]`)
  const toggles = () => card.querySelectorAll<HTMLButtonElement>('.set-table button[aria-pressed]')
  expect(inputs('weight')).toHaveLength(1)
  expect(inputs('intensity')).toHaveLength(1)
  expect(toggles()).toHaveLength(2)
  act(() => toggles()[0].click())
  expect(toggles()[0].getAttribute('aria-pressed')).toBe('true')
  expect(inputs('intensity')).toHaveLength(4)
  expect(inputs('weight')[0].style.gridColumn).toBe('span 4')
  act(() => toggles()[1].click())
  act(() => toggles()[0].click())
  expect(inputs('weight')).toHaveLength(4)
  expect(inputs('intensity')[0].style.gridColumn).toBe('span 4')
})

it('continues the seventh through twelfth set in a second numbered band', async () => {
  const card = await open(12)
  act(() => card.querySelector<HTMLButtonElement>('[title="切换为逐组强度值"]')!.click())
  const bands = card.querySelectorAll('.set-band')
  expect(bands).toHaveLength(2)
  expect(bands[1].querySelector('.set-numbers')?.textContent).toBe('789101112')
  expect(bands[1].querySelectorAll('[data-guard-field="intensity"]')).toHaveLength(6)
  expect(bands[1].querySelector('[data-c="weight"]')).toBeNull()
})

it('aligns sparse actual efforts and loads with the prescription and +1 column on a locked row', async () => {
  api.logs.mockResolvedValue([1, 2].map(set_index => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '120', reps: 3, completed: true, rpe: '8' } as StudentSetLog)))
  const card = await open(2, true)
  expect(card.querySelector('.set-numbers')?.textContent).toBe('12+1')
  expect(card.querySelectorAll('[data-actuals]')).toHaveLength(1)
  const slots = card.querySelector('[data-actuals]')!.children
  expect(Array.from(slots, slot => slot.textContent)).toEqual(['实际', '', '120×3@8', '120×3@8'])
  expect(card.querySelector('.exrow :is(input,select,textarea,button):enabled')).toBeNull()
})

it('shows each band’s actuals without empty prescription rows on a locked exercise', async () => {
  api.logs.mockResolvedValue([
    { set_index: 0, weight_kg: '10', reps: 8, actual_rir: '2' },
    { set_index: 1, weight_kg: null, reps: 7, rpe: '7.5' },
    { set_index: 6, weight_kg: null, reps: 8, coach_rpe: '9' },
  ].map(set => ({ ...set, plan_exercise_id: 'exercise', completed: true })))
  const card = await open(7, true, vi.fn(), { intensity: null, reps: '8',
    boxes: Array.from({ length: 7 }, () => ({ val: '', empty: true })) })
  const table = card.querySelector('.set-table')!
  expect(table.querySelector('[data-c="int"], [data-c="weight"]')).toBeNull()
  expect(Array.from(table.querySelectorAll('.actual-tag'), tag => tag.textContent)).toEqual(['实际', '实际'])
  expect(Array.from(table.querySelectorAll('.actual-chip'), chip => chip.textContent)).toEqual(['10×8@2', '×7@7.5', '×8'])
  expect(table.querySelector('.tone-off')?.textContent).toBe('×7@7.5')
})

it('keeps both empty prescription selectors available on editable exercises', async () => {
  const card = await open(1, false, vi.fn(), { intensity: null, boxes: [{ val: '', empty: true }] })
  expect(card.querySelector('[data-c="int"] select:enabled')).not.toBeNull()
  expect(card.querySelector('[data-c="weight"] select:enabled')).not.toBeNull()
})

it('opens, focuses and closes a saved prescription without marking it dirty or autosaving', async () => {
  vi.useFakeTimers()
  const save = vi.fn()
  const card = await open(4, false, save)
  act(() => card.querySelector<HTMLInputElement>('[data-guard-field="weight"]')!.focus())
  await blockKey('Escape')
  expect(host.querySelector('.is-editing')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(host.textContent).not.toContain('有未推送修改')
  expect(save).not.toHaveBeenCalled()
})

function change(field: HTMLInputElement | HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

it('keeps per-set weights when the current weight option is picked again, and merges the first nonempty slot on toggle', async () => {
  const card = await open(3, false, vi.fn(), {
    weightMode: 'per_set', boxes: ['', '110', '120'].map(val => ({ val, empty: !val })),
  })
  const mode = card.querySelector<HTMLSelectElement>('[data-c="weight"] select')!
  const weights = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="weight"]')].map(input => input.value)
  change(mode, 'fixed_weight')
  expect(weights()).toEqual(['', '110', '120'])
  act(() => card.querySelector<HTMLButtonElement>('.weight-mode-toggle')!.click())
  expect(weights()).toEqual(['110'])
  act(() => card.querySelector<HTMLButtonElement>('.weight-mode-toggle')!.click())
  expect(weights()).toEqual(['110', '110', '110'])
  change(mode, 'none')
  expect(weights()).toEqual([])
  expect(card.querySelector('.weight-mode-toggle')).toBeNull()
  change(mode, 'fixed_weight')
  expect(weights()).toEqual([''])
})

it.each(['uniform', 'per_set'] as const)('keeps the empty %s weight choice local until a value is entered', async weightMode => {
  vi.useFakeTimers()
  const save = vi.fn()
  const card = await open(3, false, save, { weightMode, boxes: Array.from({ length: 3 }, () => ({ val: '', empty: true })) })
  const option = card.querySelector<HTMLSelectElement>('[data-c="weight"] select')!
  expect(option.value).toBe('none')
  change(option, 'fixed_weight')
  expect(card.querySelectorAll('[data-guard-field="weight"]')).toHaveLength(1)
  expect(card.querySelector('.weight-mode-toggle')?.getAttribute('aria-pressed')).toBe('false')
  await blockKey('Escape')
  await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(save).not.toHaveBeenCalled()
  const reopened = openBlockDay(host)
  expect(reopened.querySelector<HTMLSelectElement>('[data-c="weight"] select')?.value).toBe('none')
})

it('retains the first four per-set values when twelve sets shrink, then extends from the last surviving set', async () => {
  const values = Array.from({ length: 12 }, (_, index) => ({ val: String(100 + index), empty: false }))
  const card = await open(12, false, vi.fn(), { weightMode: 'per_set', boxes: values })
  const count = card.querySelector<HTMLInputElement>('[data-c="sets"] input')!
  const weights = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="weight"]')].map(input => input.value)
  change(count, '4')
  expect(weights()).toEqual(['100', '101', '102', '103'])
  expect(card.querySelectorAll('.set-band')).toHaveLength(1)
  change(count, '7')
  expect(weights()).toEqual(['100', '101', '102', '103', '103', '103', '103'])
  expect(card.querySelectorAll('.set-band')).toHaveLength(2)
})

it('preserves the selected percentage through all references and clears it on a type change', async () => {
  const card = await open(3, false, vi.fn(), {
    intensity: { mode: 'pct', value: '72.5', high: '' },
    intensityMode: 'per_set', intensityBoxes: ['72.5', '75', '80'].map(val => ({ val, empty: false })),
  })
  const select = card.querySelector<HTMLSelectElement>('[aria-label="强度类型"]')!
  const values = () => [...card.querySelectorAll<HTMLInputElement>('[data-guard-field="intensity"]')].map(input => input.value)
  for (const anchor of ['e1rm', 'top_set', 'one_rm']) {
    change(select, anchor)
    expect(select.value).toBe(anchor)
    expect(values()).toEqual(['72.5', '75', '80'])
  }
  change(select, 'rpe')
  expect(values()).toEqual([''])
})

it('opens a historical day with its filled section only and no prescription editing affordances', async () => {
  const weeks = blockWeeks([[0]])
  await act(async () => root.render(<PlanEditor initialWeeks={weeks} weeksCount={1} studentName="A" planName="Past" readOnly />))
  const card = openBlockDay(host)
  expect(card.querySelectorAll('.tierhead')).toHaveLength(1)
  expect(card.querySelector('.rowdrag,.rowdel,[data-add-tier],.day-shift-action')).toBeNull()
  expect(card.querySelector('.exrow :is(input,textarea,button,select):enabled')).toBeNull()
  expect(card.querySelector('.block-edit-date button:disabled')).not.toBeNull()
  act(() => card.querySelector<HTMLButtonElement>('.block-edit-actions button')!.click())
  expect(host.querySelector('.is-editing')).toBeNull()
})

it('marks a shared intensity and weight spanning several planned sets as one merged cell, and only then', async () => {
  // Three planned sets plus one extra the student added: the merged cell covers the planned three only.
  api.logs.mockResolvedValue([0, 1, 2, 3].map(set_index => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '120', reps: 3, completed: true, rpe: '8' } as StudentSetLog)))
  const card = await open(3, true)
  const shared = (field: string) => card.querySelector<HTMLInputElement>(`[data-guard-field="${field}"]`)!
  expect(shared('intensity').style.gridColumn).toBe('span 3')
  expect(shared('intensity').dataset.uniform).toBe('true')
  expect(shared('weight').dataset.uniform).toBe('true')
  act(() => root.unmount()); root = createRoot(host)
  const single = await open(1, true)
  expect(single.querySelector<HTMLInputElement>('[data-guard-field="weight"]')!.dataset.uniform).toBeUndefined()
})

it('sizes logged per-set columns from the actual chips while both prescription inputs fit their tracks', async () => {
  const boxes = Array.from({ length: 6 }, () => ({ val: '8', empty: false }))
  api.logs.mockResolvedValue(boxes.map((_, set_index) => ({ plan_exercise_id: 'exercise', set_index,
    weight_kg: '172.5', reps: 3, completed: true, rpe: '8.5' })))
  const card = await open(6, true, vi.fn(), { intensityMode: 'per_set', intensityBoxes: boxes, weightMode: 'per_set' })
  const band = card.querySelector<HTMLElement>('.set-band')!
  expect(band.querySelectorAll('input[data-guard-field="intensity"]')).toHaveLength(6)
  expect(band.querySelectorAll('input[data-guard-field="weight"]')).toHaveLength(6)
  expect(band.querySelector('.actual-chip')?.textContent).toBe('172.5×3@8.5')
  expect(band.style.gridTemplateColumns).toContain('repeat(6, min-content)')
})
