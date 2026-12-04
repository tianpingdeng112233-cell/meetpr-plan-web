import { expect, it } from 'vitest'
import { buildWeeks } from './sampleData'

it('starts the sample on this local Monday even across New Year', () => {
  const weeks = buildWeeks(new Date(2027, 0, 3, 23))
  expect(weeks[0].days.map(day => day.dateLabel)).toEqual(['12/28', '12/29', '12/30', '12/31', '1/1', '1/2', '1/3'])
  expect(weeks.filter(week => week.isCurrent).map(week => week.num)).toEqual([1])
  expect(weeks[1].days[0].dateLabel).toBe('1/4')
})
