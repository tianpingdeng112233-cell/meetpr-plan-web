import { api, request, apiBase, getAccessToken } from './client'

export type Quota = { total: number; left: number }
export type PayoutType = 'wechat' | 'alipay'
export const payoutLabel = { wechat: '微信收款码', alipay: '支付宝收款码' }
export interface Reward {
  id: string
  friend: string
  nth: number
  paidCents: number
  rewardCents: number
  payableOn: string
  paidOn: string | null
  status: 'pending' | 'paid' | 'voided'
}
export interface Referral {
  enabled: boolean
  visible: boolean
  code: string | null
  link: string | null
  quota: Quota
  totals: { pendingCents: number; paidCents: number }
  rewards: Reward[]
  payout: { type: PayoutType; nameInitial: string } | null
}
export const myReferral = () => api.get<Referral>('/referral/me', { retryRateLimit: false })

export type Invite =
  | { valid: true; quota: Quota; referrerName: string | null }
  | { valid: false; quota: null; referrerName: null }
const anonymous = { auth: false, retryRateLimit: false }
export const getInvite = (code: string) =>
  request<Invite>('/public/referral/' + encodeURIComponent(code), anonymous)

export const getPayout = () =>
  api.get<{ type: PayoutType; realName: string; imageUrl: string } | null>('/referral/payout')
export async function savePayout(type: PayoutType, realName: string, file?: File) {
  const session = localStorage.getItem('mpw.sessionId')
  let upload
  if (file) {
    const { objectKey, uploadId, url } = await api.post<{ objectKey: string; uploadId: string; url: string }>(
      '/referral/payout/upload-url',
      { contentType: file.type, sizeBytes: file.size },
      { retryRateLimit: false },
    )
    // A Blob slice without a MIME type prevents fetch from adding Content-Type to the signed PUT.
    const response = await fetch(url, { method: 'PUT', body: file.slice(), credentials: 'omit' })
    const etag = response.headers.get('ETag')
    if (!response.ok || !etag) throw new Error('INVALID_UPLOAD')
    upload = { objectKey, uploadId, etag }
  }
  if (session !== localStorage.getItem('mpw.sessionId')) throw new Error('SESSION_REPLACED')
  await api.put('/referral/payout', { type, realName, upload }, { retryRateLimit: false })
}
export type Campaign = { enabled: true; quota: Quota } | { enabled: false; quota: null }
export const getCampaign = () => request<Campaign>('/public/referral', anonymous)

interface BatchReward extends Omit<Reward, 'friend' | 'paidOn' | 'status'> {
  coachDisplayName: string | null
  paidAt: string | null
  kind: import('./vip').Kind
  tier: import('./vip').Tier
  status: 'pending' | 'paid' | 'needs_attention'
  rewardPaidAt: string | null
}
export interface RewardGroup {
  referrer: { id: string | null; role: string | null; displayName: string | null }
  payout: { type: PayoutType; realName: string } | null
  totalCents: number
  hasAttention: boolean
  rewards: BatchReward[]
}
interface Batch {
  batchDate: string
  dueCents: number
  payeeCount: number
  laterCents?: number
  laterGroups?: RewardGroup[]
  quota: { used: number; total: number }
  groups: RewardGroup[]
}
const rewardsPath = '/admin/referral/rewards'
export const getBatch = () => api.get<Batch>(rewardsPath)
export const markPaid = (referrerUserId: string, rewardIds: string[]) =>
  api.post<void>(rewardsPath + '/mark-paid', { referrerUserId, rewardIds }, { retryRateLimit: false })
export const payoutImage = (id: string) =>
  api.get<{ url: string; type: PayoutType; realName: string }>(
    '/admin/referral/payouts/' + encodeURIComponent(id) + '/image',
  )
export async function exportBatch(batchDate: string, session: string) {
  if (session !== localStorage.getItem('mpw.sessionId')) throw new Error('SESSION_REPLACED')
  const token = getAccessToken()
  if (!token) throw new Error('AUTH_INVALID_TOKEN')
  const response = await fetch(apiBase + rewardsPath + '/export', {
    headers: { Authorization: 'Bearer ' + token },
  })
  if (!response.ok) throw new Error('EXPORT_FAILED')
  const blob = await response.blob()
  if (session !== localStorage.getItem('mpw.sessionId')) throw new Error('SESSION_REPLACED')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'referral-' + batchDate + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
