import { expect, it } from 'vitest'
import { afterPlan, meetStart, scheduleBlocks, overlapWeeks } from './blockDates'

it('starts on the next D1 after a published plan', () => {
  expect(afterPlan('2026-12-11', 0)).toBe('2026-12-14')
  expect(afterPlan('2026-12-14', 0)).toBe('2026-12-21')
})
it.each([['2026-12-14','2026-11-23'], ['2026-12-17','2026-11-23'], ['2026-12-13','2026-11-16']])('includes meet %s in the final D1 week', (meet, start) => {
  expect(meetStart(meet, 0, 4)).toBe(start)
})
it('joins successive blocks and counts partial overlap weeks inclusively', () => {
  const blocks = scheduleBlocks('2026-12-07', [{name:'A', weeks:3},{name:'B',weeks:4}])
  expect(blocks.map(b => [b.start_date,b.end_date])).toEqual([['2026-12-07','2026-12-27'],['2026-12-28','2027-01-24']])
  expect(overlapWeeks(blocks[0], blocks[1])).toBe(0)
  expect(overlapWeeks(blocks[0], {start_date:'2026-12-20',end_date:'2027-01-01'})).toBe(2)
})
