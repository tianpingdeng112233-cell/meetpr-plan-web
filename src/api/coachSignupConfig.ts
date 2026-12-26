import { request } from './client'

/** null: the setting could not be read, which is not the same as switched off. */
export async function coachSelfSignup(): Promise<boolean | null> {
  try {
    const config = await request<{ coachSelfSignup: boolean }>('/app/config', { auth: false, retryRateLimit: false })
    return config?.coachSelfSignup === true
  } catch {
    return null
  }
}
export const coachSelfSignupEnabled = async () => (await coachSelfSignup()) === true
