import { topTierListCents } from '../../api/vip'

// First purchase 20% off, second 10% off, third at list price; the referrer gets 10% of each payment.
export const maxRewardCents = [80, 90, 100].reduce(
  (sum, percent) => sum + Math.round(Math.round((topTierListCents * percent) / 100) / 10),
  0,
)
