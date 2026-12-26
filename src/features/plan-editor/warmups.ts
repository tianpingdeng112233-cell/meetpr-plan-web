import { fmt, S } from '../../i18n/strings'
import type { Week, DayCol } from './types'
import { newRowKey } from './references'
import type { SavedWarmupItem, WarmupFamily, WarmupItem, PlanDayResponse, PlanWithChildren, WarmupOverrides } from '../../api/types'

interface TemplateRule { id: string; families: string[] }
interface TrainingDay { is_rest: boolean; is_placeholder: boolean; exercise_families: (string | null)[] }

/** 098 §2.4. Input is in server order. Deleted IDs are ignored only for display. */
export function effectiveWarmups(templates: TemplateRule[], day: TrainingDay, overrides?: WarmupOverrides | null) {
  if (day.is_rest || day.is_placeholder || !day.exercise_families.length) return []
  const attached = new Set(templates.filter(t =>
    (t.families.some(f => f === 'all' || day.exercise_families.includes(f)) || overrides?.added.includes(t.id))
    && !overrides?.removed.includes(t.id)).map(t => t.id))
  const first = overrides?.order?.filter(id => attached.delete(id)) ?? []
  return [...first, ...attached]
}

export function normalizeOverrides(value?: WarmupOverrides | null): WarmupOverrides | null {
  if (!value || (!value.added.length && !value.removed.length && !value.order?.length)) return null
  return { added: [...value.added].sort(), removed: [...value.removed].sort(), order: value.order?.length ? [...value.order] : null }
}

export function toggleWarmup(value: WarmupOverrides | null | undefined, id: string, auto: string[], baseline?: WarmupOverrides | null) {
  const added = value?.added.filter(key => key !== id) ?? []
  const removed = value?.removed.filter(key => key !== id) ?? []
  const active = (auto.includes(id) || value?.added.includes(id)) && !value?.removed.includes(id)
  // A saved manual addition can subsequently start matching a new family rule.
  const original = (auto.includes(id) || !!baseline?.added.includes(id)) && !baseline?.removed.includes(id)
  if (!active === original) {
    if (baseline?.removed.includes(id)) removed.push(id)
    if (baseline?.added.includes(id)) added.push(id)
  } else if (active && auto.includes(id)) removed.push(id)
  else if (!active && !auto.includes(id)) added.push(id)
  return normalizeOverrides({ added, removed, order: value?.order ?? null })
}

export function orderWarmups(value: WarmupOverrides | null | undefined, ids: string[], natural: string[], baseline?: WarmupOverrides | null) {
  if (baseline?.order) {
    const remaining = new Set(natural)
    const original = [...baseline.order.filter(id => remaining.delete(id)), ...remaining]
    if (ids.every((id,i) => original[i] === id)) {
      return normalizeOverrides({ added: value?.added ?? [], removed: value?.removed ?? [], order: baseline.order })
    }
  }
  // Keep hidden slots so that restoring a deleted template restores its position.
  let next = 0
  const order = (value?.order ?? []).map(id => ids.includes(id) ? ids[next++] : id).concat(ids.slice(next))
  const reset = order.length === natural.length && order.every((id, i) => natural[i] === id)
  return normalizeOverrides({ added: value?.added ?? [], removed: value?.removed ?? [], order: reset ? null : order })
}

export function sameOverrides(a?: WarmupOverrides | null, b?: WarmupOverrides | null) {
  return a === b || JSON.stringify(normalizeOverrides(a)) === JSON.stringify(normalizeOverrides(b))
}

/** Carry concurrent server changes through queued edits and undo. An adjustment
 * made here during the request wins on an unfrozen day. */
export function warmupReceipt(submitted: Week[], accepted: Week[]) {
  const changes = new Map<number, Map<number, { before: DayCol; after: DayCol }>>()
  for (const week of accepted) {
    const source = submitted.find(w => w.num === week.num)
    if (!source) continue
    for (const after of week.days) {
      const before = source.days.find(d => d.dow === after.dow)
      if (!before || (sameOverrides(before.warmupOverrides, after.warmupOverrides)
        && (!after.warmupFrozen || before.warmupFrozen))) continue
      if (!changes.has(week.num)) changes.set(week.num, new Map())
      changes.get(week.num)!.set(after.dow, { before, after })
    }
  }
  if (!changes.size) return null
  return (weeks: Week[]) => weeks.map(week => {
    const updates = changes.get(week.num)
    if (!updates) return week
    return { ...week, days: week.days.map(day => {
      const change = updates.get(day.dow)
      if (!change) return day
      const { before, after } = change
      if (!after.warmupFrozen && !sameOverrides(day.warmupOverrides, before.warmupOverrides)) return day
      return { ...day, warmupOverrides: after.warmupOverrides, warmupBaseline: after.warmupOverrides, warmupFrozen: after.warmupFrozen }
    }) }
  })
}

/** Omit on older servers and when the client has no intent to change this slot. */
export function warmupWrite(plan: PlanWithChildren, value?: WarmupOverrides | null, original?: PlanDayResponse, baseline?: WarmupOverrides | null) {
  if (value === undefined || (original && baseline !== undefined && sameOverrides(value, baseline)) || original?.warmup_frozen || original?.completed_at
    || (!plan.warmup_contents && original?.warmup_overrides === undefined)) return {}
  const adjusted = normalizeOverrides(value)
  return sameOverrides(adjusted, original?.warmup_overrides) ? {} : { warmup_overrides: adjusted }
}

export function validOverrides(value: unknown): value is WarmupOverrides | null | undefined {
  if (value == null) return true
  if (typeof value !== 'object' || !('added' in value && 'removed' in value && 'order' in value)) return false
  const valid = (ids: unknown) => Array.isArray(ids) && ids.length <= 100 && new Set(ids).size === ids.length
    && ids.every(id => typeof id === 'string' && id.length > 0)
  return valid(value.added) && valid(value.removed) && (value.order === null || valid(value.order))
}

export type WarmupRow = { key: string; kind: 'heading'; text: string } | {
  key: string; kind: 'exercise'; exerciseId: string | null; name: string; volume: string; note: string
}

export function templateRows(items: SavedWarmupItem[]): WarmupRow[] {
  return items.map(item => item.kind === 'heading'
    ? { kind: item.kind, key: newRowKey(), text: item.text }
    : { kind: item.kind, key: newRowKey(), exerciseId: item.exercise_id, volume: item.volume, note: item.note ?? '',
        name: fmt.exerciseName({ name: item.name ?? '', name_en: item.name_en }) })
}

export function templateBody(name: string, families: WarmupFamily[], rows: WarmupRow[]) {
  const items: WarmupItem[] = []
  for (const row of rows) {
    if (row.kind === 'heading') {
      if (row.text.trim()) items.push({ kind: 'heading', text: row.text.trim() })
    } else if (row.exerciseId) {
      items.push({ kind: 'exercise', exercise_id: row.exerciseId, volume: row.volume.trim(), note: row.note.trim() || null })
    }
  }
  return { name: name.trim() || S.warmup.untitled, families, content: { items } }
}
