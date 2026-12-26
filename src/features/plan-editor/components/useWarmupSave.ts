import { useCallback, useEffect, useRef, useState } from 'react'
import { registerReloadBlocker } from '../../../reloadSafety'
import { warmupTemplates } from '../../../api/warmups'
import type { WarmupFamily, WarmupTemplate } from '../../../api/types'
import { newRowKey } from '../references'
import { templateBody, type WarmupRow } from '../warmups'

export interface WarmupDraft { name: string; families: WarmupFamily[]; rows: WarmupRow[] }
type Status = 'saved' | 'saving' | 'failed' | 'conflict' | 'limit'
const bodyOf = (draft: WarmupDraft) => templateBody(draft.name, draft.families, draft.rows)

/** A single version chain per open template, including a retryable first POST. */
export function useWarmupSave(template: WarmupTemplate | null, draft: WarmupDraft, onSaved: (item: WarmupTemplate) => void) {
  const [id] = useState(() => template?.id ?? newRowKey())
  const [status, setStatus] = useState<Status>('saved')
  const version = useRef(template?.updated_at)
  const creating = useRef<WarmupDraft | null>(null)
  const saved = useRef(draft)
  const latest = useRef(draft)
  latest.current = draft
  const changed = useRef(false)
  const conflict = useRef(false)
  const active = useRef(true)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const accept = useRef(onSaved)
  accept.current = onSaved
  useEffect(() => {
    active.current = true
    const dirty = () => saved.current !== latest.current
    const unregister = registerReloadBlocker(dirty)
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty()) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', warn)
    return () => { active.current = false; unregister(); window.removeEventListener('beforeunload', warn) }
  }, [])

  const flush = useCallback((): Promise<boolean> => {
    if (inFlight.current) return inFlight.current
    if (conflict.current) return Promise.resolve(false)
    const write = async () => {
      try {
        while (active.current && saved.current !== latest.current) {
          // A timed-out POST may already exist. Replay its exact body and ID,
          // then PUT any newer edits against the version returned by the server.
          const snapshot = creating.current ?? latest.current
          const body = bodyOf(snapshot)
          const empty = !snapshot.name.trim() && !body.families.length && !body.content.items.length
          if (!version.current ? !empty : JSON.stringify(body) !== JSON.stringify(bodyOf(saved.current))) {
            setStatus('saving')
            if (!version.current) creating.current = snapshot
            const item = version.current
              ? await warmupTemplates.update(id, body, version.current)
              : await warmupTemplates.create(id, body)
            creating.current = null
            version.current = item.updated_at
            changed.current = true
            if (active.current) accept.current(item)
          }
          saved.current = snapshot
        }
        if (active.current) setStatus('saved')
        return true
      } catch (error) {
        const code = (error as {code?: string})?.code
        if (code === 'warmup_template_limit' || (error as {status?: number})?.status === 422) creating.current = null
        conflict.current = code === 'warmup_template_conflict'
        if (active.current) setStatus(conflict.current ? 'conflict' : code === 'warmup_template_limit' ? 'limit' : 'failed')
        return false
      }
    }
    const pending = write().finally(() => { inFlight.current = null })
    inFlight.current = pending
    return pending
  }, [id])
  useEffect(() => {
    if (draft === saved.current || conflict.current) return
    const timer = setTimeout(() => void flush(), 800)
    return () => clearTimeout(timer)
  }, [draft, flush])
  return { id, status, changed, flush }
}
