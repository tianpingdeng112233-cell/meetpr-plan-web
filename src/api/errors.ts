import { ApiException } from './client'

export const isAccountSuspended = (error: unknown): boolean =>
  error instanceof ApiException && (error.status === 401 || error.status === 403)
  && (error.code === 'ACCOUNT_SUSPENDED'
    || (error.code === 'AUTH_INVALID_REFRESH' && error.details.reason === 'ACCOUNT_SUSPENDED'))

export const isSessionExpired = (error: unknown): boolean =>
  error instanceof ApiException && error.status === 401 && !isAccountSuspended(error)

export const isBindLost = (error: unknown): boolean =>
  error instanceof ApiException && error.status === 403 && error.code === 'CHAT_BIND_REQUIRED'

export const isRateLimited = (error: unknown): boolean =>
  error instanceof ApiException && error.status === 429

export const isContentBlocked = (error: unknown): boolean =>
  error instanceof ApiException && error.status === 422 && error.code === 'CONTENT_BLOCKED'
