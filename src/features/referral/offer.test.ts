import { expect, it } from 'vitest'
import { maxRewardCents } from './offer'
import { money, seats, tiers, topTierListCents } from '../../api/vip'

it('每位最高奖励由最高档标价按 8 折、9 折、原价逐笔返 10% 相加', () => {
  expect(topTierListCents).toBe(79900)
  expect(tiers.at(-1)).toBe('senior')
  expect(Math.max(...Object.values(seats))).toBe(seats.senior)
  expect(money(maxRewardCents)).toBe('215.73')
})
