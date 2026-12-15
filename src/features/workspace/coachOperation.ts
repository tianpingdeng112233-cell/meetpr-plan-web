import { captureCoach, type CoachFields } from '../../analytics/coach'

type Action = Parameters<ReturnType<typeof captureCoach>['track']>[0]
type Stage = Parameters<ReturnType<typeof captureCoach>['track']>[1]

// The owner and UUID are captured before asynchronous work. Never attach
// a late response to the user currently logged in.
export function beginOperation(fields: CoachFields = {}) {
  const tracker = captureCoach()
  const operation_id = tracker.id()
  if (!operation_id) return
  let elapsed = 0
  let start = document.hidden ? null : performance.now()
  let closed = false
  const visibility = () => {
    const now = performance.now()
    if (start !== null) elapsed += now - start
    start = document.hidden ? null : now
  }
  document.addEventListener('visibilitychange', visibility)
  function close() {
    closed = true
    document.removeEventListener('visibilitychange', visibility)
  }
  function record(action: Action, stage: Stage, extra?: CoachFields) {
    if (closed) return
    const active_ms = Math.round(elapsed + (start === null ? 0 : performance.now() - start))
    tracker.track(action, stage, { ...fields, ...extra, operation_id, active_ms })
  }
  return {
    record,
    close,
    finish(action: Action, stage: Stage, extra?: CoachFields) {
      record(action, stage, extra)
      close()
    },
  }
}

export type CoachOperation = ReturnType<typeof beginOperation>

// Only a resolved write counts. Do not inspect the payload or its response.
export async function observeFeedback<T>(
  kind: NonNullable<CoachFields['kind']>, student_id: string, attachment_id: string | undefined,
  send: () => Promise<T>, tracker = captureCoach(),
): Promise<T> {
  const operation_id = tracker.id()
  if (!operation_id) return send()
  const fields = { operation_id, kind, student_id, attachment_id }
  tracker.track('feedback', 'click', fields)
  try {
    const result = await send()
    tracker.track('feedback', 'success', fields)
    return result
  } catch (error) {
    tracker.track('feedback', 'failed', fields)
    throw error
  }
}
