import { ApiException, request } from './client'

export async function coachSelfSignupEnabled(): Promise<boolean> {
  try {
    const config = await request<{ coachSelfSignup: boolean }>('/app/config', { auth: false, retryRateLimit: false })
    return config?.coachSelfSignup === true
  } catch (error) {
    if (error instanceof ApiException && error.status === 404) return false
    throw error
  }
}
