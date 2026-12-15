import { apiBase, getAccessToken } from '../api/client'
import { currentBuildId } from '../buildUpdate'
import { consentSession } from '../features/auth/consent'

export type CoachSource = 'blank' | 'template' | 'copy' | 'excel' | 'existing' | 'unknown'
type Action =
  | 'ready'
  | 'invite_copy'
  | 'plan_start'
  | 'import'
  | 'modify'
  | 'undo'
  | 'autosave'
  | 'recover'
  | 'publish'
  | 'abandon'
  | 'progress'
  | 'incomplete'
  | 'video'
  | 'feedback'
  | 'limit'
type Stage = 'click' | 'success' | 'failed' | 'blocked' | 'retry' | 'exit' | 'first_frame' | 'shown'
export interface CoachFields {
  source?: CoachSource
  kind?: 'text' | 'marker' | 'annotation'
  operation_id?: string
  plan_id?: string
  student_id?: string
  attachment_id?: string
  active_ms?: number
  unmatched?: number
  incomplete?: number
  changes?: number
  repeated?: number
  undos?: number
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function id() {
  // Works on the legacy non-secure staging origin too.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function clean(fields: CoachFields) {
  const result: CoachFields = {}
  for (const key of ['operation_id', 'plan_id', 'student_id', 'attachment_id'] as const) {
    const value = fields[key]
    if (value && uuidPattern.test(value)) result[key] = value
  }
  for (const key of ['active_ms', 'unmatched', 'incomplete', 'changes', 'repeated', 'undos'] as const) {
    const value = fields[key]
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647)
      result[key] = value
  }
  if (fields.source && ['blank', 'template', 'copy', 'excel', 'existing', 'unknown'].includes(fields.source))
    result.source = fields.source
  if (fields.kind && ['text', 'marker', 'annotation'].includes(fields.kind)) result.kind = fields.kind
  return result
}

const queueKey = 'mpw.operations'
type Entry = {
  event_id: string
  session_id: string
  seq: number
  name: string
  schema_version: number
  ts_client: string
  props: object
}
type Packet = { anon_id: string; platform: 'web'; build?: string; events: Entry[] }
type State = { owner: string; anon: string; session: string; seq: number; pending: Packet[] }

function packet(anon: string, event: Entry): Packet {
  const build = currentBuildId()
  return { anon_id: anon, platform: 'web', build: build ? String(build) : undefined, events: [event] }
}

function coachOwner() {
  const receipt = consentSession()
  if (!receipt) return null
  const user = JSON.parse(localStorage.getItem('mpw.user') || 'null')
  return user?.role === 'coach' && user.id ? [apiBase, receipt, user.id].join('|') : null
}

function read(owner: string): State | undefined {
  const raw = sessionStorage.getItem(queueKey)
  if (!raw) return
  try {
    const state = JSON.parse(raw) as State
    if (state.owner === owner && Array.isArray(state.pending)) return state
  } catch {
    /* Never send unowned legacy data. */
  }
}

const save = (state: State) => sessionStorage.setItem(queueKey, JSON.stringify(state))
const sending = new Set<string>()
const privacy = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' } as const
// Sample a whole signed session together. A short config cache prevents
// repeated edits from causing one configuration round trip per event.
let cached: { owner: string; validUntil: number; allowed: boolean } | undefined
async function enabled(owner?: string, anon?: string) {
  if (owner && cached?.owner === owner && cached.validUntil > Date.now()) return cached.allowed
  const result = await fetch(apiBase + '/events/config', { ...privacy, cache: 'no-store' })
  if (!result.ok) throw Error('config unavailable')
  const config = await result.json()
  const bucket = anon ? Number.parseInt(anon.slice(0, 8), 16) / 0x100000000 : Math.random()
  const allowed = config.enabled === true && typeof config.sample_rate === 'number' && bucket < config.sample_rate
  if (owner && owner === coachOwner()) cached = { owner, validUntil: Date.now() + 60000, allowed }
  return allowed
}
function post(data: Packet, token?: string) {
  return fetch(apiBase + '/events', {
    ...privacy,
    method: 'POST',
    keepalive: true,
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  })
}

async function flush(owner: string) {
  if (sending.has(owner)) return
  sending.add(owner)
  try {
    if (coachOwner() !== owner) return
    const initial = read(owner)
    if (!initial?.pending.length) return
    const allowed = await enabled(owner, initial.anon)
    while (coachOwner() === owner) {
      const state = read(owner)
      const head = state?.pending[0]
      const token = getAccessToken()
      if (!head || !state || !token) break
      if (!allowed) {
        state.pending = []
        save(state)
        break
      }
      const response = await post(head, token)
      if (response.status !== 204 && ![400, 413, 422].includes(response.status)) break
      // Another send or a sign-in may have changed the queue during the request.
      if (coachOwner() !== owner) break
      const latest = read(owner)
      if (!latest) break
      const ids = new Set(head.events.map((event) => event.event_id))
      latest.pending = latest.pending
        .map((p) => ({ ...p, events: p.events.filter((e) => !ids.has(e.event_id)) }))
        .filter((p) => p.events.length)
      save(latest)
    }
  } catch {
    /* Keep bounded offline entries until the next operation or reconnect. */
  } finally {
    sending.delete(owner)
  }
}

export function resumeAnalytics() {
  try {
    const owner = coachOwner()
    if (owner) void flush(owner)
  } catch {
    /* Optional measurement. */
  }
}

// Capture at the start of an operation, never in its asynchronous callback.
export function captureCoach() {
  let owner: string | null = null
  try {
    owner = coachOwner()
  } catch {
    /* Storage unavailable. */
  }
  return {
    id(): string | undefined {
      try {
        if (owner && owner === coachOwner()) return id()
      } catch {
        /* No identifier. */
      }
    },
    track(action: Action, stage: Stage, fields: CoachFields = {}) {
      try {
        if (!owner || owner !== coachOwner()) return
        if (cached?.owner === owner && cached.validUntil > Date.now() && !cached.allowed) return
        const state: State = read(owner) ?? { owner, anon: id(), session: id(), seq: 0, pending: [] }
        const event: Entry = {
          name: 'coach_action',
          schema_version: 2,
          seq: state.seq++,
          session_id: state.session,
          event_id: id(),
          ts_client: new Date().toISOString(),
          props: { action, stage, ...clean(fields) },
        }
        const next = packet(state.anon, event)
        const tail = state.pending.at(-1)
        if (tail && tail.build === next.build && tail.events.length < 25) tail.events.push(event)
        else state.pending.push(next)
        state.pending = state.pending.slice(-20)
        save(state)
        void flush(owner)
      } catch {
        /* Never fail the business operation. */
      }
    },
  }
}
export type CoachTracker = ReturnType<typeof captureCoach>

type PublicEvent =
  | 'coach_application_submitted'
  | 'coach_application_approved'
  | 'coach_password_set'
  | 'invite_landing_open'
  | 'install_clicked'
export function trackPublic(name: PublicEvent, props: Record<string, string | boolean>) {
  const receipt = consentSession()
  if (!receipt) return
  const safe: Record<string, string | boolean> = {}
  if (name === 'invite_landing_open' || name === 'install_clicked') {
    if (!['iphone', 'android', 'desktop'].includes(String(props.device))) return
    safe.device = props.device
    if (name === 'invite_landing_open') safe.in_wechat = props.in_wechat === true
  }
  void enabled()
    .then((allowed) => {
      if (allowed && receipt === consentSession())
        return post(
          packet(id(), {
            name,
            schema_version: 1,
            event_id: id(),
            session_id: id(),
            seq: 0,
            ts_client: new Date().toISOString(),
            props: safe,
          }),
        )
    })
    .catch(() => {})
}
