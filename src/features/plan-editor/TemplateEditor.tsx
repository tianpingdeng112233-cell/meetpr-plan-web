import { requiresEditorUpdate } from './saveFailure'
import { usePromptDialog } from '../../components/PromptDialog'
import { registerReloadBlocker } from '../../reloadSafety'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PlanTemplate } from '../../api/types'
import { ApiException } from '../../api/client'
import { planTemplates } from '../../api/planTemplates'
import { S } from '../../i18n/strings'
import { PlanEditor } from './PlanEditor'
import { templateContent, templateEditorWeeks } from './planTemplates'
import { type Catalog } from './mapping'
import type { ExerciseIndex } from './exerciseIndex'
import { prescriptionRows, type ExerciseRow, type Week } from './types'
import { rowIntensity, rowIntensityBoxes } from './intensityModel'
import { isValidDrop, isValidIntensityValue, isValidReps } from './inputGuard'

type TemplateDraft = {name: string; weeks: Week[]}

function incompleteField(row: ExerciseRow): string | null {
  for (const part of prescriptionRows(row)) {
    const issue = incompletePrescription(part)
    if (issue) return issue
  }
  return null
}

function incompletePrescription(row: ExerciseRow): string | null {
  if (row.topSetDrop && row.boxes.some(b => b.empty || !isValidDrop(b.val))) return S.editor.dropWeight
  if (!row.exerciseId || !row.boxes.length || !isValidReps(row.reps)) return S.block.templateIncomplete
  const mode = rowIntensity(row)?.mode
  if ((mode === 'pct' || mode === 'rpe') && rowIntensityBoxes(row).some(box => box.empty || !isValidIntensityValue(mode, box.val))) {
    return S.editor.uniformIntensityValue
  }
  return null
}

// A PUT replaces the whole template. Keep the last saved version of an existing
// row while it is being retyped, and omit a new row until it is complete.
function readyToSave(draft: TemplateDraft, saved: TemplateDraft) {
  const savedRows = new Map(saved.weeks.flatMap(w => w.days.flatMap(d => d.rows.map(row => [row.id, row] as const))))
  const name = draft.name.trim() || saved.name
  let issue: string | null = draft.name.trim() ? null : S.block.templateName
  let changed = name !== saved.name || draft.weeks.length !== saved.weeks.length
  const weeks = draft.weeks.map((week, w) => ({...week, days: week.days.map((day, d) => {
    const rows = day.rows.flatMap(row => {
      const field = incompleteField(row)
      if (!field) return [row]
      issue ??= field
      const previous = savedRows.get(row.id)
      return previous ? [previous] : []
    })
    const before = saved.weeks[w]?.days[d]?.rows ?? []
    if (rows.length !== before.length || rows.some((row, i) => row !== before[i])) changed = true
    return {...day, rows}
  })}))
  return {name, weeks, issue, changed}
}

export function TemplateEditor({ template, isNew, catalog, index, student, onDone }: {
  template: PlanTemplate; isNew: boolean; student: string; catalog: Catalog; index: ExerciseIndex | null
  onDone: () => void | Promise<void>
}) {
  const { confirm, dialog } = usePromptDialog()
  const [initial] = useState(() => templateEditorWeeks(template.content,catalog))
  const [draft, setDraft] = useState({name:template.name,weeks:initial})
  const [state, setState] = useState<'saved'|'saving'|'incomplete'|'failed'>('saved')
  const [message, setMessage] = useState('')
  const [leaving, setLeaving] = useState(false)
  const latest = useRef(draft)
  latest.current = draft
  const saved = useRef(draft)
  const persisted = useRef(draft)
  const version = useRef(template.updated_at)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const conflict = useRef(false)
  const alive = useRef(true)
  const nameField = useRef<HTMLInputElement>(null)
  useEffect(() => {
    alive.current = true
    if (isNew) {nameField.current?.focus(); nameField.current?.select()}
    const unblock = registerReloadBlocker(() => latest.current !== saved.current)
    const warn = (e: BeforeUnloadEvent) => { if (latest.current !== saved.current) {e.preventDefault(); e.returnValue=''} }
    window.addEventListener('beforeunload', warn)
    return () => {alive.current=false; unblock(); window.removeEventListener('beforeunload',warn)}
  }, [isNew])
  const flush = useCallback((retry = false): Promise<boolean> => {
    if (inFlight.current) return inFlight.current
    const write = async () => {
      try {
        if (conflict.current) {
          if (!retry || !await confirm(S.block.templateConflict, S.editor.pasteOverwrite, { danger: true })) return false
          version.current = (await planTemplates.get(template.id)).updated_at
          conflict.current = false
        }
        while (alive.current && saved.current !== latest.current) {
          const snapshot = latest.current
          const ready = readyToSave(snapshot, persisted.current)
          if (ready.changed) {
            const content = templateContent(ready.weeks, null, true)
            setState('saving')
            const updated = await planTemplates.update(template.id, {name:ready.name, content}, version.current)
            version.current = updated.updated_at
            persisted.current = {name:ready.name, weeks:ready.weeks}
          }
          if (ready.issue && snapshot === latest.current) {
            if (alive.current) { setState('incomplete'); setMessage(ready.issue) }
            return false
          }
          saved.current = snapshot
        }
        if (alive.current) {setState('saved'); setMessage('')}
        return true
      } catch (e) {
        conflict.current = e instanceof ApiException && e.status === 409 && e.code === 'template_conflict'
        if (alive.current) {
          setState('failed')
          setMessage(e instanceof ApiException && requiresEditorUpdate(e.code) ? S.editor.targetsUpdate
            : e instanceof Error ? e.message : S.block.templateFailed)
        }
        return false
      }
    }
    const pending = write().finally(() => { inFlight.current=null })
    inFlight.current = pending
    return pending
  }, [confirm, template.id])
  useEffect(() => {
    if (saved.current === draft || conflict.current) return
    const timer = setTimeout(() => void flush(), 850)
    return () => clearTimeout(timer)
  }, [draft,flush])
  const weeksChanged = useCallback((weeks: Week[]) => {
    setDraft(prev => prev.weeks === weeks ? prev : {...prev,weeks})
  }, [])
  const finish = async () => {
    if (leaving) return
    setLeaving(true)
    try { if (await flush(true)) await onDone() } finally { if (alive.current) setLeaving(false) }
  }
  return <main className="template-page">
    {dialog}
    <header><b>MEETPR</b><button onClick={finish} disabled={leaving}>{S.block.templateBack(student)}</button>
      <span className="template-badge">{S.block.templates}</span>
      <input ref={nameField} maxLength={60} aria-label={S.block.templateName} value={draft.name} disabled={leaving}
        onChange={e => setDraft({...draft,name:e.target.value})}/><small>{S.common.countWeeks(draft.weeks.length)}</small>
      <div className="template-sync" role="status">{state === 'failed' ? <button title={message} onClick={() => void flush(true)}>{message === S.editor.targetsUpdate ? message : S.block.templateRetry}</button>
        : state === 'incomplete' ? message : state === 'saved' ? S.block.templateSynced : S.block.templateSaving}</div>
      <button className="template-primary" disabled={leaving} onClick={finish}>{S.common.done}</button>
    </header>
    <div className="template-editor-body" {...(leaving ? {inert:''} : {})}><PlanEditor templateMode suspended={leaving} onTemplateChange={weeksChanged} initialWeeks={initial}
      weeksCount={initial.length} studentName={student} planName={draft.name} exerciseIndex={index} /></div>
  </main>
}
