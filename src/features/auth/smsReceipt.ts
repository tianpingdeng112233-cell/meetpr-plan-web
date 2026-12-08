// Same-tab UI state for the lifetime of an SMS. Never store a code or password.
export interface SmsReceipt {
  sent: boolean
  retryAt: number
  expiresAt: number
  trialAvailable?: boolean
}
const key = 'mpw.coachSms'

function recent(): Record<string, SmsReceipt> {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? '{}') as Record<string, SmsReceipt>
    return Object.fromEntries(Object.entries(stored).filter(([, item]) => item?.expiresAt > Date.now()))
  } catch { return {} }
}

export function readReceipt(purpose: string, phone: string): SmsReceipt | undefined {
  return recent()[purpose + phone]
}

export function saveReceipt(purpose: string, phone: string, receipt: SmsReceipt) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...recent(), [purpose + phone]: receipt }))
  } catch { /* The active form can still use its in-memory receipt. */ }
}
