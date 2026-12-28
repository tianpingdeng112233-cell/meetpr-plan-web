import { expect, it } from 'vitest'
import { pickIntros } from './selection'

it('shows up to three applicable releases newest first and acknowledges the eligible overflow only', () => {
  const items = [1,7,5,4,6,3,2,8].map(n => ({key:'item'+n, released:'2026-12-0'+n+'T00:00:00+08:00'}))
  const result = pickIntros(items,['item6'],'2026-12-01T03:00:00Z',item => item.key !== 'item5','2026-12-06T16:00:00Z')
  expect(result.show.map(i => i.key)).toEqual(['item7','item4','item3'])
  expect(result.mark).toEqual(['item7','item4','item3','item2'])
  expect(pickIntros(items,[],undefined,() => true,'2026-12-06T16:00:00Z').show).toEqual([])
})

it('068 compares launch and registration at the same instant in any browser timezone', () => {
  const release = {key:'block',released:'2026-12-28T00:00:00+08:00'}
  const before = '2026-12-27T15:59:59.999Z'
  const launch = '2026-12-27T16:00:00Z'
  const pick = (joined:string, now:string) => pickIntros([release],[],joined,() => true,now).mark
  expect(pick(before,before)).toEqual([])
  expect(pick(before,launch)).toEqual(['block'])
  expect(pick(launch,launch)).toEqual([])
  expect(pick('2026-12-27T08:00:01-08:00','2026-12-29T00:00:00Z')).toEqual([])
})
