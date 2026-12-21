import { api, ApiException } from './client'

export const tiers = ['starter', 'growth', 'senior'] as const
export type Tier = (typeof tiers)[number]
export const tierName = { starter: '入门版', growth: '成长版', senior: '资深版', custom: '定制档' }
export const seats = { starter: 10, growth: 25, senior: 50 }
export type Channel = 'wechat' | 'alipay'
export type Kind = 'open' | 'upgrade' | 'renew'
export interface Entitlement {
  billingEnforced: boolean
  status: 'vip' | 'trial' | 'legacy_free' | 'vip_grace' | 'expired'
  tier: Tier | 'custom' | null
  studentLimit: number | null
  boundStudents: number
  until: string | null
  graceUntil: string | null
  daysLeft: number
  trialImports: { used: number; limit: number } | null
  lastDates: { vipUntil: string | null; trialUntil: string | null; legacyFreeUntil: string | null }
  lastTier: Tier | 'custom' | null
}
export interface Selection {
  tier: Tier
  kind: Kind
  coupon?: string
}
export interface Quote {
  listCents: number
  creditCents: number
  creditDays: number
  discountCents: number
  payableCents: number
  until: string
  couponValid: boolean
  couponPercentOff: number | null
}
export interface Checkout {
  orderId: string
  expiresAt: string
  payableCents: number
  wechatCodeUrl?: string
  alipayPayUrl?: string
  alipayQrUrl?: string
}
export interface Receipt {
  status: 'pending' | 'paid' | 'closed' | 'refunded'
  tier: Tier
  kind: Kind
  until: string | null
  needsRefund: boolean
}
export interface PaymentRow {
  id: string
  kind: Kind
  tier: Tier
  payable_cents: number
  paid_at: string
  channel: Channel
  status: string
  needs_refund: boolean
}
export interface TierCard {
  tier: Tier
  studentLimit: number
  listCents: number
}
const root = '/coach/vip'
export const getVipTiers = () => api.get<{ tiers: TierCard[] }>(root + '/tiers')
export const quoteVip = (selection: Selection) => api.post<Quote>(root + '/quote', selection)
export const checkoutVip = (selection: Selection, channel: Channel) =>
  api.post<Checkout>(root + '/orders', { ...selection, channel })
export const lookupOrder = (id: string, refresh: boolean) =>
  api.get<Receipt>(root + '/orders/' + encodeURIComponent(id) + (refresh ? '?refresh=true' : ''), {
    retryRateLimit: false,
  })
export const paymentHistory = () => api.get<{ orders: PaymentRow[] }>(root + '/orders?status=paid,refunded')
export const requestCapacity = (wechat: string, requestedStudents: number) =>
  api.post(root + '/capacity-requests', { wechat, requestedStudents })
export const errorCode = (e: unknown) => (e instanceof ApiException ? e.code : '')
export const getEntitlement = () => api.get<Entitlement>('/coach/entitlement')
export const expiredVip = (e: Entitlement) => e.status === 'expired' && !!e.lastDates?.vipUntil && !!e.lastTier
export function endedPeriod(e: Entitlement) {
  if (e.status === 'vip_grace' || expiredVip(e))
    return { label: 'VIP', day: e.lastDates?.vipUntil ?? e.until, verb: '到期' }
  const free =
    e.status === 'expired' &&
    e.lastDates?.legacyFreeUntil &&
    e.lastDates.legacyFreeUntil >= (e.lastDates.trialUntil ?? '')
  return free
    ? { label: '免费期', day: e.lastDates?.legacyFreeUntil ?? e.until, verb: '结束' }
    : { label: '试用', day: e.lastDates?.trialUntil, verb: '结束' }
}
export function orderKind(e: Entitlement, tier: Tier): Kind {
  if (e.status === 'vip' && seats[tier] > (e.studentLimit ?? Infinity)) return 'upgrade'
  return expiredVip(e) || e.status === 'vip' || e.status === 'vip_grace' ? 'renew' : 'open'
}
export function unavailable(e: Entitlement, tier: Tier) {
  if (e.status === 'vip' && seats[tier] < (e.studentLimit ?? 0)) return '有效期内不可降档'
  return seats[tier] < e.boundStudents ? `已带 ${e.boundStudents} 位` : ''
}
export function dateLabel(day: string | null, year = false) {
  if (!day) return '—'
  const [y, m, d] = day.slice(0, 10).split('-').map(Number)
  return (year ? y + ' 年 ' : '') + m + ' 月 ' + d + ' 日'
}
export const money = (cents: number) => (cents / 100).toFixed(2)
