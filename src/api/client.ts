// Thin fetch wrapper around the MeetPR backend (dev: same-origin /api proxy).
// Attaches the Bearer access token, transparently refreshes on 401 once.

import { routeVipGate } from './vipGate'
import { localeTag } from '../i18n/locale'
import type { TokenPair } from './types'

// Dev: '/api' (Vite dev-server proxy handles it).
// Self-hosted-from-backend build: set VITE_API_BASE='' so calls hit the backend
// routes at the same origin (/auth, /plans, …) — no proxy, no CORS, no mixed content.
function configuredApiBase(): string {
  const base = import.meta.env.VITE_API_BASE ?? '/api'
  // A production browser must never be configured to send credentials directly
  // over HTTP. Relative paths are safe (they inherit the page's HTTPS origin),
  // as is an explicit HTTPS endpoint for a self-hosted deployment.
  if (import.meta.env.PROD && /^http:\/\//i.test(base)) {
    throw new Error('VITE_API_BASE must use HTTPS in production')
  }
  return base
}

export const apiBase = configuredApiBase()
const BASE = apiBase
const ACCESS_KEY = 'mpw.accessToken'
const SESSION_KEY = 'mpw.sessionId'
const REFRESH_KEY = 'mpw.refreshToken'
const SUSPENDED_KEY = 'mpw.accountSuspended'
export const ACCOUNT_SUSPENDED_EVENT = 'meetpr:account-suspended'

let suspensionGeneration = 0

function notifySuspension(requestSessionId: string) {
  assertSessionNotReplaced(requestSessionId)
  const hadSession = sessionId() !== null
  dispatchSuspension()
  // The local listener clears the credentials synchronously. Publish afterwards
  // so an idle tab can distinguish suspension from an ordinary logout.
  if (hadSession && !getAccessToken() && !getRefreshToken()) {
    localStorage.setItem(SUSPENDED_KEY, requestSessionId)
  }
}

function dispatchSuspension() {
  suspensionGeneration++
  window.dispatchEvent(new Event(ACCOUNT_SUSPENDED_EVENT))
}

export function listenForSuspensionInOtherTabs() {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SUSPENDED_KEY && event.newValue && event.newValue === localStorage.getItem(SUSPENDED_KEY)
      && !getAccessToken() && !getRefreshToken()) dispatchSuspension()
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

async function suspendedResponse(res: Response): Promise<boolean> {
  try {
    const body = await res.clone().json()
    return body.error === 'ACCOUNT_SUSPENDED'
      || (body.error === 'AUTH_INVALID_REFRESH' && body.reason === 'ACCOUNT_SUSPENDED')
  } catch { return false }
}

export function getAccessToken(): string | null { return localStorage.getItem(ACCESS_KEY) }
export function getRefreshToken(): string | null { return localStorage.getItem(REFRESH_KEY) }
export function setTokens(t: TokenPair): void {
  localStorage.removeItem(SUSPENDED_KEY)
  // A login starts a new session. Refresh rotation keeps this identifier.
  localStorage.setItem(SESSION_KEY, crypto.getRandomValues(new Uint32Array(4)).join('-'))
  storeTokenPair(t)
}
function storeTokenPair(t: TokenPair): void {
  localStorage.setItem(ACCESS_KEY, t.accessToken)
  localStorage.setItem(REFRESH_KEY, t.refreshToken)
}
export function clearTokens(): void {
  localStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
}

export class ApiException extends Error {
  status: number
  code: string
  /** Parsed error body beyond `error` — e.g. PLAN_PUBLISH_INCOMPLETE's counts. */
  details: Record<string, unknown>
  /** Server-directed retry delay, when a rate-limited response supplied Retry-After. */
  retryAfterMs?: number
  constructor(status: number, code: string, details: Record<string, unknown> = {}, retryAfter?: number) {
    super(code)
    this.status = status
    this.code = code
    this.details = details
    this.retryAfterMs = retryAfter
  }
}

export class SessionReplacedError extends Error {
  readonly name = 'SessionReplacedError'
  constructor() { super('SESSION_REPLACED') }
}

interface ReqOpts {
  method?: string
  body?: unknown
  auth?: boolean // attach Bearer (default true)
  retryRateLimit?: boolean // default true; polling opts out so a 429 only skips one beat
  vipStudent?: string
  keepalive?: boolean
}

async function raw(path: string, opts: ReqOpts, session?: RequestSession): Promise<Response> {
  const headers: Record<string, string> = { 'X-MeetPR-Locale': localeTag(), 'X-MeetPR-Caps': 'set-weight-nullable,tempo' }
  if ((opts.method === 'DELETE' && path.startsWith('/coach/plan-imports/items/')) || path.startsWith('/coach/plan-templates') || /^\/plans(?:[/?]|$)/.test(path) || /\/exercise-stats(?:\?|$)/.test(path)) {
    headers['X-MeetPR-Targets'] = '3'
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const token = opts.auth !== false ? getAccessToken() : null
  if (token) headers['Authorization'] = `Bearer ${token}`
  const response = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    keepalive: opts.keepalive,
  })
  // A refresh carries the same request session but authenticates via its body.
  const authRejected = response.status === 401 || (token && response.status === 403)
  if (session?.id && (token || opts.auth === false) && authRejected && await suspendedResponse(response)) {
    notifySuspension(session.id)
    throw new ApiException(response.status, 'ACCOUNT_SUSPENDED')
  }
  return response
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// The backend rate-limits globally (100 req/min). Importing a plan reconciles as
// hundreds of per-set writes, so a single import blows through the window. A 429 is
// rejected before the handler runs — the request did NOT take effect — so retrying is
// safe. Back off on the server's Retry-After / RateLimit-Reset hint (capped) a bounded
// number of times so a large import rides through the limit slowly instead of failing.
const MAX_RATE_LIMIT_RETRIES = 6
function directedRetryAfterMs(res: Response): number | undefined {
  const raw = res.headers.get('Retry-After') ?? res.headers.get('RateLimit-Reset')
  if (raw === null) return undefined
  const secs = Number(raw)
  const dateWait = !Number.isFinite(secs) ? Date.parse(raw) - Date.now() : NaN
  const wait = Number.isFinite(secs) && secs > 0
    ? secs * 1000
    : Number.isFinite(dateWait) && dateWait > 0 ? dateWait : undefined
  return wait === undefined ? undefined : Math.min(wait, 60_000)
}

function retryAfterMs(res: Response): number {
  return directedRetryAfterMs(res) ?? 2000
}

function sessionId() {
  // Sessions created before sessionId shipped keep their identity across rotation.
  return localStorage.getItem(SESSION_KEY) ?? (getAccessToken() || getRefreshToken() ? 'legacy' : null)
}

function assertSessionNotReplaced(id: string | null) {
  const current = sessionId()
  if (current !== null && current !== id) throw new SessionReplacedError()
}

interface RequestSession {
  id: string | null
  generation: number
}

function isCurrent(session: RequestSession) {
  return session.generation === suspensionGeneration && session.id === sessionId()
}

// A background import spans several requests and must not resume under a different login.
export function captureSessionGuard() {
  const session = { id: sessionId(), generation: suspensionGeneration }
  return () => isCurrent(session)
}

// raw() + bounded 429 backoff. Shared by request() AND refreshTokens() so a rate-limited
// refresh isn't mistaken for an invalid token (which would wipe a good session mid-import).
async function rawRetrying(path: string, opts: ReqOpts, session?: RequestSession): Promise<Response> {
  let res = await raw(path, opts, session)
  if (opts.retryRateLimit === false) return res
  for (let i = 0; res.status === 429 && i < MAX_RATE_LIMIT_RETRIES; i++) {
    await sleep(retryAfterMs(res))
    if (session && !isCurrent(session)) break
    res = await raw(path, opts, session)
  }
  return res
}

export const PHONE_STATUS_EVENT = 'meetpr:phone-status'

const refreshes = new Map<string | null, Promise<boolean>>()

async function refreshTokens(session: RequestSession): Promise<boolean> {
  // Refresh tokens are rotated by the backend. A page often has several
  // authenticated requests in flight on boot, so every 401 must join the same
  // refresh rather than replay the old token and revoke the new session.
  const pending = refreshes.get(session.id)
  if (pending) return pending
  const refreshToken = getRefreshToken()
  if (!refreshToken) return false

  const task = (async () => {
    const res = await rawRetrying('/auth/refresh', { method: 'POST', body: { refreshToken }, auth: false }, session)
    const tokens: (TokenPair & { needsPhone?: boolean }) | undefined = res.ok ? await res.json() : undefined
    if (!isCurrent(session)) return false
    // Another tab can finish rotating this session first. Keep its credentials
    // for the retry instead of overwriting or clearing them on a late response.
    if (getRefreshToken() !== refreshToken) return !!getAccessToken()
    if (!tokens) {
      if (!res.ok && res.status !== 429) clearTokens()
      return false
    }
    storeTokenPair(tokens)
    if (typeof tokens.needsPhone === 'boolean') {
      window.dispatchEvent(new CustomEvent(PHONE_STATUS_EVENT, { detail: tokens.needsPhone }))
    }
    return true
  })()
  refreshes.set(session.id, task)
  try {
    return await task
  } finally {
    refreshes.delete(session.id)
  }
}

export async function request<T>(path: string, opts: ReqOpts = {}): Promise<T> {
  // 429 backoff lives in rawRetrying; here we refresh once on 401. Order matters: an
  // import's backoff can span minutes, so a 401 can surface *after* the 429 retries when
  // the access token expires mid-wait — rawRetrying returns that 401, and we refresh then.
  const session = opts.auth === false ? undefined : { id: sessionId(), generation: suspensionGeneration }
  let res = await rawRetrying(path, opts, session)
  if (res.status === 401 && session && isCurrent(session)) {
    if (await refreshTokens(session) && isCurrent(session)) res = await rawRetrying(path, opts, session)
  }
  if (!res.ok) {
    let code = `HTTP_${res.status}`
    let details: Record<string, unknown> = {}
    try {
      const j = (await res.json()) as Record<string, unknown>
      if (typeof j?.error === 'string') { const { error, ...rest } = j; code = error; details = rest }
    } catch { /* ignore */ }
    const directedRetry = res.status === 429 && res.headers.has('Retry-After')
      ? directedRetryAfterMs(res)
      : undefined
    if (session) assertSessionNotReplaced(session.id)
    if (res.status === 402 && code === 'ENTITLEMENT_REQUIRED') routeVipGate(path, details, opts.vipStudent)
    throw new ApiException(res.status, code, details, directedRetry)
  }
  const result = res.status === 204 ? undefined : await res.json()
  if (session) assertSessionNotReplaced(session.id)
  return result as T
}

export const api = {
  get: <T>(p: string, opts: Pick<ReqOpts, 'retryRateLimit'> = {}) => request<T>(p, opts),
  post: <T>(p: string, body?: unknown, opts: Pick<ReqOpts, 'retryRateLimit' | 'vipStudent' | 'keepalive'> = {}) =>
    request<T>(p, { ...opts, method: 'POST', body }),
  put: <T>(p: string, body?: unknown, opts: Pick<ReqOpts, 'retryRateLimit' | 'keepalive'> = {}) =>
    request<T>(p, { ...opts, method: 'PUT', body }),
  patch: <T>(p: string, body?: unknown) => request<T>(p, { method: 'PATCH', body }),
  del: <T>(p: string) => request<T>(p, { method: 'DELETE' }),
}
