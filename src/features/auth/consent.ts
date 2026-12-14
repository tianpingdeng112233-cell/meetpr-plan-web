// Privacy policy v2.3, effective 2026-12-14. Login rotates mpw.sessionId,
// token refresh preserves it. Pre-versioned sessions need an explicit login.
export const receiptKey = 'mpw.acceptedTerms'
export const policyVersion = '2.3'
function receipt() {
  const session = localStorage.getItem('mpw.sessionId')
  return session && policyVersion + ':' + session
}

export function confirmLoginTerms() {
  const value = receipt()
  if (value) localStorage.setItem(receiptKey, value)
}

export function consentSession() {
  try {
    const value = receipt()
    return value && localStorage.getItem(receiptKey) === value && localStorage.getItem('mpw.accessToken') ? value : null
  } catch { return null }
}
