import { expect, it } from 'vitest'
import { setLocale } from '../../i18n/locale'
import type { ActualSet } from './actuals'
import { actualShorthand, actualShorthandParts } from './actualShorthand'
const set = (index: number, reps: number, weight: string | null, rpe: string | null): ActualSet => ({ set_index: index, reps, weight_kg: weight, rpe, coach_rpe: '9', completed: true, failed: false, assumed: false })
it('025 keeps recorded values visible when all sets match the prescription', () => {
  const prescribed = {
    mode: 'kg' as const, reps: '5',
    intensity: { mode: 'rpe' as const, value: '8', high: '' },
    boxes: [{ val: '90', empty: false }, { val: '95', empty: false }],
  }
  expect(actualShorthand(prescribed, [set(0, 5, '90', '8'), set(1, 5, '95', '8')]))
    .toBe('2×5 @8 · 90/95')
})

it('uses recorded sets including extra and failed sets, slash values and missing athlete RPE without coach substitution', () => {
  const sets = [set(2, 2, '125.00', null), set(0, 3, '120.00', '8'), { ...set(1, 1, '122.50', '8.5'), completed: false, failed: true }]
  expect(actualShorthand({ mode: 'kg' }, sets)).toBe('3×3/1/2 @8/8.5/— · 120/122.5/125')
  expect(actualShorthand(null, [set(0, 12, '45', null), set(1, 10, '45', null)])).toBe('2×12/10 · 45')
  expect(actualShorthand({ mode: 'bodyweight' }, [set(0, 8, '0', '7')])).toBe('1×8 @7 · 自重')
  expect(actualShorthand(null, [])).toBe('—')
})
it('shows the recorded load when the athlete adds weight to a bodyweight prescription', () => {
  expect(actualShorthand({ mode: 'bodyweight' }, [set(0, 8, '15', '7')])).toBe('1×8 @7 · 自重+15')
})

it.each([
  { loads: [null, '', '0.00'], expected: '自重' },
  { loads: ['10', '10.0', '10'], expected: '自重+10' },
  { loads: [null, '10', '10.00'], expected: '自重+10' },
  { loads: ['5', '10'], expected: '自重+5/10' },
  { loads: ['5', '10', '10'], expected: '自重+5/10/10' },
  { loads: ['', '5', '10'], expected: '自重+0/5/10' },
])('137 summarizes recorded bodyweight sets in set order as $expected', ({ loads, expected }) => {
  const sets = loads.map((load, i) => set(i, 8, load, '7')).reverse()
  expect(actualShorthand({ mode: 'bodyweight' }, sets)).toBe(`${loads.length}×8 @7 · ${expected}`)
})

it('072 uses the ordered plan position for sparse set numbers and extras', () => {
  const target = { target_reps: 1, target_reps_max: null, rest_seconds: null, coach_note: null }
  const opaqueSets = [
    { ...target, set_number: 2, set_type: 'working' as const },
    { ...target, set_number: 4, set_type: 'failed' as const },
  ]
  const sets = [0, 1, 4].map(i => set(i, 1, '45', null))
  expect(actualShorthand({ mode: 'kg', opaqueSets }, sets)).toBe('3×1/力竭/力竭 · 45')
})

it('137 omits the weight entirely without actual sets', () => {
  expect(actualShorthandParts({ mode: 'bodyweight' }, [])).toEqual({ setsAndEffort: '—', weight: null })
})

it('137 keeps mixed prescriptions per set, including the legacy bodyweight projection', () => {
  const target = { target_reps: 8, target_reps_max: null, set_type: 'working', rest_seconds: null, coach_note: null } as const
  const opaqueSets = [
    { ...target, set_number: 1, load_mode: 'bodyweight' },
    { ...target, set_number: 2, load_mode: 'fixed_weight', target_weight: '15' },
    { ...target, set_number: 3, intensity_mode: 'rpe', target_value: '10', coach_note: '自重' },
  ] as const
  const sets = [set(0, 8, null, '7'), set(1, 8, '15', '8'), set(2, 8, '5', '8')]
  expect(actualShorthand({ mode: 'bodyweight', opaqueSets: [...opaqueSets] }, sets)).toBe('3×8 @7/8/8 · 自重/15/自重+5')
})

it('137 uses the final segment for extra sets just as the expanded table does', () => {
  const boxes = [{ val: '', empty: true }]
  const sets = [set(0, 5, '30', null), set(1, 5, '0', null), set(2, 5, '10', null)]
  expect(actualShorthand({ mode: 'kg', boxes, backoffs: [{ mode: 'bodyweight', boxes, reps: '5' }] }, sets))
    .toBe('3×5 · 30/自重/自重+10')
})

it('137 leaves non-bodyweight targets and warmups in their original numeric format', () => {
  const target = { target_reps: 5, target_reps_max: null, set_type: 'working', rest_seconds: null, coach_note: null } as const
  const opaqueSets = [
    { ...target, set_number: 1, set_type: 'warmup', load_mode: 'bodyweight' },
    { ...target, set_number: 2, load_mode: 'fixed_weight' },
    { ...target, set_number: 3, load_mode: 'free_weight' },
    { ...target, set_number: 4, load_mode: 'weight_range' },
    { ...target, set_number: 5, load_mode: 'pct' },
    { ...target, set_number: 6, top_set_drop_kg: '5' },
  ] as const
  const sets = ['5', '30', null, '25', '24', '19'].map((load, i) => set(i, 5, load, null))
  expect(actualShorthand({ mode: 'kg', opaqueSets: [...opaqueSets] }, sets)).toBe('6×5 · 5/30/—/25/24/19')
})

it.each([['zh-Hant', '自重'], ['en', 'BW']] as const)('137 localizes bodyweight in %s', (locale, label) => {
  setLocale(locale)
  try {
    expect(actualShorthand({ mode: 'bodyweight' }, [set(0, 8, null, null)])).toBe(`1×8 · ${label}`)
    expect(actualShorthand({ mode: 'bodyweight' }, [set(0, 8, '2.50', null)])).toBe(`1×8 · ${label}+2.5`)
  } finally {
    setLocale('zh')
  }
})

it('013 repair 1 omits wholly absent RPE and weight segments but preserves partial gaps', () => {
  expect(actualShorthand({ mode: 'kg' }, [0, 1, 2].map(i => set(i, 10, '140', null)))).toBe('3×10 · 140')
  expect(actualShorthand(null, [8, 8, 7, 6].map((reps, i) => set(i, reps, '', null)))).toBe('4×8/8/7/6')
  expect(actualShorthand(null, ['8', null, '9'].map((rpe, i) => set(i, 3, '120', rpe)))).toBe('3×3 @8/—/9 · 120')
  expect(actualShorthand(null, ['', '120', ''].map((weight, i) => set(i, 3, weight, null)))).toBe('3×3 · —/120/—')
  expect(actualShorthand(null, [set(0, 8, '', '7')])).toBe('1×8 @7')
  expect(actualShorthand({ mode: 'bodyweight' }, [set(0, 8, '0', null)])).toBe('1×8 · 自重')
})

it.each([['zh', '力竭'], ['zh-Hant', '力竭'], ['en', 'To failure']] as const)(
  '072 compacts placeholders before joining reps and inherits the last prescription for extras in %s', (locale, label) => {
    setLocale(locale)
    try {
      const boxes = [{ val: '45', empty: false }]
      const sets = [0, 1, 0].map((reps, i) => set(i, reps, '45', null))
      expect(actualShorthand({ mode: 'kg', boxes, reps: '力竭' }, sets)).toBe(`3×${label} · 45`)
      expect(actualShorthand({ mode: 'kg', boxes, reps: '1', backoffs: [{ mode: 'kg', boxes, reps: '力竭' }] }, sets))
        .toBe(`3×0/${label}/${label} · 45`)
      const target = { target_reps: 1, target_reps_max: null, rest_seconds: null, coach_note: null }
      const opaqueSets = [{ ...target, set_number: 1, set_type: 'amrap' as const }, { ...target, set_number: 2, set_type: 'failed' as const }]
      expect(actualShorthand({ mode: 'kg', opaqueSets }, [{ ...sets[0], reps: 1, to_failure: true }, sets[1], set(5, 1, '45', null)]))
        .toBe(`3×1/${label}/${label} · 45`)
    } finally {
      setLocale('zh')
    }
  },
)
