import { ApiException } from '../../../../api/client'
import { listItems } from '../../../../api/batchImports'
import type { PlanResponse } from '../../../../api/types'
import { browserStore } from './browser'

export const waitForRetry = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
export async function probeImport(get: () => Promise<{ enabled: boolean }>, live: () => boolean, wait = waitForRetry) {
  for (let attempt = 0; live(); attempt++) {
    try {
      return (await get()).enabled
    } catch (e) {
      if (e instanceof ApiException && [400, 404].includes(e.status)) return false
      if (e instanceof ApiException && e.status < 500 && ![408, 429].includes(e.status)) throw e
      await wait((e instanceof ApiException && e.retryAfterMs) || Math.min(30000, 1000 * 2 ** attempt))
    }
  }
  return false
}

export const lockName = (coach: string) => 'meetpr:imports:' + coach + ':'
export async function runImportSession(
  coach: string,
  signal: AbortSignal,
  own: () => void,
  watch: () => void,
  locks = navigator.locks,
) {
  const hold = async () => {
    if (signal.aborted) return
    own()
    if (!signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
  }
  if (!locks) return hold()
  let waiting = false
  await locks.request(lockName(coach), { ifAvailable: true }, async (lock) => {
    if (lock) return hold()
    waiting = true
    if (!signal.aborted) watch()
  })
  if (waiting && !signal.aborted) await locks.request(lockName(coach), { signal }, hold)
}

async function forget(coach: string, key: string) {
  const store = browserStore(coach)
  for (const j of await store.list()) {
    const rest = j.prepared?.filter((p) => p.body.client_key !== key)
    if (rest?.length === j.prepared?.length) continue
    await (rest?.length || j.parts?.length ? store.save({ ...j, prepared: rest }) : store.remove(j.id))
  }
}
// Deleting from a tab that does not run the imports. Ask the server and the lock at that
// moment: a cached list or status can miss a draft another tab has just saved.
export async function deleteOutsideImport(
  coach: string,
  plan: Pick<PlanResponse, 'id' | 'imported_history'>,
  remove: () => Promise<unknown>,
  locks = navigator.locks,
) {
  // An older server has no imports to protect. Any other failure keeps the plan.
  const items = await listItems().catch((e) => {
    if (e instanceof ApiException && [400, 404].includes(e.status)) return []
    throw e
  })
  const saved = items.find((i) => i.plan_id === plan.id)
  const run = async () => {
    // A save still waiting for its answer would bring the plan back. Keep the plan if it cannot be dropped.
    if (saved) await forget(coach, saved.client_key)
    await remove()
    return true
  }
  if (!locks || !(plan.imported_history || saved)) return run()
  return locks.request(lockName(coach), { ifAvailable: true }, async (lock) => !!lock && run())
}
