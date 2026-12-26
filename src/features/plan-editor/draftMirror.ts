import { mapRows } from './references'
import { countImportDoubts } from './import/doubts'
import { normalizeOverrides, validOverrides } from './warmups'
import { isTempo, isTempoDraft } from './tempo'
import { canonicalEfforts, canonicalSegment } from './types'
import { canonicalRange, isTargetRange } from './ranges'
import type { Week } from './types'
import { isRestDay } from './types'
import { coachScheduleForWeek } from './mapping'

// Review flags, invalid text and phases awaiting numbers only exist in the mirror.
export function needsReviewMirror(weeks: Week[]) {
  return countImportDoubts(weeks) > 0 || weeks.some(week => week.days.some(day =>
    day.rows.some(row => row.tempoRaw || row.tempoDraft)))
}

export function treeContentHash(content: DraftMirrorContent) {
  const weeks = content.weeks.map(week => ({
    ...week, importDoubts:undefined,
    days:week.days.map(day => ({
      ...day,
      rows:day.rows.map(row => ({...row,importDoubts:undefined,tempoRaw:undefined,tempoDraft:undefined})),
    })),
  }))
  return draftContentHash({...content,weeks})
}

export function restoreReviewMetadata(weeks: Week[], snapshot: Week[]) {
  return weeks.map(week => {
    const source = snapshot.find(w => w.num === week.num)!
    return {
      ...week, importDoubts:source.importDoubts,
      days:week.days.map(day => {
        const rows = source.days.find(d => d.dow === day.dow)?.rows
        return {...day, rows:day.rows.map((row,i) => ({
          ...row, importDoubts:rows?.[i]?.importDoubts, tempoRaw:rows?.[i]?.tempoRaw, tempoDraft:rows?.[i]?.tempoDraft,
        }))}
      }),
    }
  })
}

export const DRAFT_MIRROR_VERSION = 3
export const DRAFT_MIRROR_PREFIX = 'meetpr.planEditor.draftMirror.'
export const DRAFT_MIRROR_LIMIT = 5
export const DRAFT_MIRROR_DELAY = 800

export interface DraftMirrorContent {
  tempoAware?: true
  warmupAware?: true
  weeks: Week[]
  planStartDate: string | null
  weeksCount: number
}

export interface DraftMirror {
  version: typeof DRAFT_MIRROR_VERSION
  planId: string
  savedAt: string
  contentHash: string
  content: DraftMirrorContent
}

type MirrorStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

function browserStorage(): MirrorStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

const LOAD_MODES = new Set(['pct', 'rpe', 'rir', 'weight_range', 'rpe_range', 'fixed_weight'])

function isIntensity(value: unknown): boolean {
  return value === null || (
    isRecord(value)
    && typeof value.mode === 'string'
    && LOAD_MODES.has(value.mode)
    && isTargetRange(value)
  )
}

export function validPrescription(row: unknown): boolean {
  return isRecord(row)
    && (row.rowKey === undefined || typeof row.rowKey === 'string')
    && (row.reference == null || (isRecord(row.reference) && typeof row.reference.rowKey === 'string'
      && Number.isInteger(row.reference.setNumber) && Number(row.reference.setNumber) > 0))
    && (row.pctLift == null || row.pctLift === 'squat' || row.pctLift === 'bench' || row.pctLift === 'deadlift')
    && (row.topSetDrop === undefined || typeof row.topSetDrop === 'boolean')
    && typeof row.reps === 'string'
    && (row.mode === 'kg' || row.mode === 'rpe' || row.mode === 'bodyweight')
    && (row.intensity === undefined || isIntensity(row.intensity))
    && (row.pctAnchor === undefined || row.pctAnchor === 'one_rm' || row.pctAnchor === 'e1rm' || row.pctAnchor === 'top_set')
    && (row.intensityMode === undefined || row.intensityMode === 'uniform' || row.intensityMode === 'per_set')
    && (row.mixedEfforts === undefined || (Array.isArray(row.mixedEfforts) && row.mixedEfforts.every(isIntensity)))
    && (row.weightRange === undefined || isTargetRange(row.weightRange))
    && (row.intensityBoxes === undefined || (
      Array.isArray(row.intensityBoxes)
      && row.intensityBoxes.every((box) => isRecord(box) && typeof box.val === 'string' && typeof box.empty === 'boolean')
    ))
    && (row.weightMode === undefined || row.weightMode === 'uniform' || row.weightMode === 'per_set' || row.weightMode === 'free_weight')
    && Array.isArray(row.boxes)
    && row.boxes.every((box) => isRecord(box) && typeof box.val === 'string' && typeof box.empty === 'boolean')
}

function isWeek(value: unknown): value is Week {
  if (!isRecord(value) || typeof value.num !== 'number' || typeof value.num2 !== 'string'
    || typeof value.range !== 'string' || typeof value.isCurrent !== 'boolean'
    || typeof value.vol !== 'string' || !Array.isArray(value.days)) return false
  return value.days.every((day) => {
    if (!isRecord(day) || typeof day.dow !== 'number' || typeof day.dowLabel !== 'string'
      || typeof day.dateLabel !== 'string' || typeof day.rest !== 'boolean'
      || (day.dayType !== undefined && day.dayType !== 'training' && day.dayType !== 'rest')
      || !validOverrides(day.warmupOverrides) || !Array.isArray(day.rows)) return false
    if (day.releasedSortOrders !== undefined
      && (!Array.isArray(day.releasedSortOrders) || !day.releasedSortOrders.every((item) => typeof item === 'number'))) return false
    return day.rows.every((row) => (
      isRecord(row)
      && typeof row.id === 'string'
      && (row.serverRowId === null || typeof row.serverRowId === 'string')
      && (row.serverSortOrder === null || typeof row.serverSortOrder === 'number')
      && typeof row.hasLogs === 'boolean'
      && (row.conflictMessage === null || typeof row.conflictMessage === 'string')
      && (row.exerciseId === null || typeof row.exerciseId === 'string')
      && typeof row.name === 'string'
      && typeof row.ku === 'boolean'
      && typeof row.custom === 'boolean'
      && typeof row.isMain === 'boolean'
      // v2 mirrors may carry the retired row target; it is verified against the
      // old signature and stripped during normalization.
      && (row.target === undefined || row.target === null || typeof row.target === 'string')
      && typeof row.aux === 'boolean'
      && validPrescription(row)
      && (row.backoffs === undefined || (Array.isArray(row.backoffs) && row.backoffs.every(validPrescription)))
      && typeof row.note === 'string'
      && (row.tempo == null || isTempo(row.tempo))
      && (row.tempoRaw == null || typeof row.tempoRaw === 'string')
      && (row.tempoDraft == null || isTempoDraft(row.tempoDraft))
    ))
  })
}

function isContent(value: unknown): value is DraftMirrorContent {
  return isRecord(value)
    && Array.isArray(value.weeks)
    && value.weeks.every(isWeek)
    && (value.planStartDate === null || typeof value.planStartDate === 'string')
    && Number.isInteger(value.weeksCount)
    && (value.weeksCount as number) >= 0
}

/**
 * Hash only editable plan meaning. Reconcile legitimately replaces row ids and
 * lock/order bookkeeping; those changes must not make fully-covered content
 * look different from the local snapshot that produced it.
 */
function canonicalWeek(week: Week, preserveEmptyDays: boolean) {
  return {
    num: week.num,
    ...(week.importDoubts?.length ? { importDoubts: week.importDoubts } : {}),
    days: week.days.map((day) => ({
      dow: day.dow,
      warmupOverrides: normalizeOverrides(day.warmupOverrides) ?? undefined,
      ...(day.dayType ? { dayType: day.dayType } : {}),
      rest: preserveEmptyDays && !day.rest ? false : isRestDay(day),
      rows: day.rows.map((row) => {
        const explicitPctAnchor = (row.mode !== 'bodyweight' || row.bodyweightIntensity)
          && row.intensity?.mode === 'pct'
          && (row.pctAnchor === 'e1rm' || row.pctAnchor === 'top_set')
          ? row.pctAnchor
          : null
        return {
          exerciseId: row.exerciseId,
          ...(row.planTarget ? {planTarget:row.planTarget} : {}),
          name: row.name,
          ku: row.ku,
          custom: row.custom,
          isMain: row.isMain,
          aux: row.aux,
          ...(row.topSetDrop ? { topSetDrop: true } : {}),
          reference: row.reference,
          pctLift: row.pctLift,
          backoffs: row.backoffs?.map(canonicalSegment),
          reps: row.reps,
          mode: row.mode,
          intensity: row.intensity == null ? row.intensity : {
            mode: row.intensity.mode,
            ...canonicalRange(row.intensity),
          },
          ...(explicitPctAnchor ? { pctAnchor: explicitPctAnchor } : {}),
          intensityMode: row.intensityMode,
          intensityBoxes: row.intensityBoxes?.map((box) => ({ val: box.val, empty: box.empty })),
          weightMode: row.weightMode,
          weightRange: row.weightRange && canonicalRange(row.weightRange),
          mixedEfforts: canonicalEfforts(row.mixedEfforts),
          ...(row.bodyweightIntensity ? { bodyweightIntensity: true } : {}),
          ...(row.weightModeSelected ? { weightModeSelected: true } : {}),
          ...(row.autoLoadMode ? { autoLoadMode: true } : {}),
          boxes: row.boxes.map((box) => ({ val: box.val, empty: box.empty })),
          note: row.note,
          tempo: row.tempo?.map(({ seconds, phase }) => [seconds, phase]),
          tempoRaw: row.tempoRaw,
          tempoDraft: row.tempoDraft,
          ...(row.importDoubts?.length ? { importDoubts: row.importDoubts } : {}),
        }
      }),
    })),
  }
}

function canonicalContent(content: DraftMirrorContent, preserveEmptyDays = true): unknown {
  return {
    planStartDate: content.planStartDate,
    weeksCount: content.weeksCount,
    weeks: content.weeks.map(week => canonicalWeek(week, preserveEmptyDays)),
  }
}

/** The exact editable-content projection used by shipped v2 mirrors. */
function legacyV2CanonicalContent(content: DraftMirrorContent): unknown {
  return {
    planStartDate: content.planStartDate,
    weeksCount: content.weeksCount,
    weeks: content.weeks.map((week) => ({
      num: week.num,
      days: week.days.map((day) => ({
        dow: day.dow,
        rest: isRestDay(day),
        rows: day.rows.map((row) => ({
          exerciseId: row.exerciseId,
          name: row.name,
          ku: row.ku,
          custom: row.custom,
          isMain: row.isMain,
          target: (row as ExerciseRowWithLegacyTarget).target,
          aux: row.aux,
          reps: row.reps,
          mode: row.mode,
          intensity: row.intensity == null ? row.intensity : {
            mode: row.intensity.mode,
            value: row.intensity.value,
            high: row.intensity.high,
          },
          intensityMode: row.intensityMode,
          intensityBoxes: row.intensityBoxes?.map((box) => ({ val: box.val, empty: box.empty })),
          weightMode: row.weightMode,
          boxes: row.boxes.map((box) => ({ val: box.val, empty: box.empty })),
          note: row.note,
        })),
      })),
    })),
  }
}

/** The exact editable-content projection used by shipped v1 mirrors. */
function legacyCanonicalContent(content: DraftMirrorContent): unknown {
  return {
    planStartDate: content.planStartDate,
    weeksCount: content.weeksCount,
    weeks: content.weeks.map((week) => ({
      num: week.num,
      days: week.days.map((day) => ({
        dow: day.dow,
        rest: day.rest,
        rows: day.rows.map((row) => ({
          exerciseId: row.exerciseId,
          name: row.name,
          ku: row.ku,
          custom: row.custom,
          isMain: row.isMain,
          aux: row.aux,
          reps: row.reps,
          mode: row.mode,
          intensity: row.intensity == null ? row.intensity : {
            mode: row.intensity.mode,
            value: row.intensity.value,
            high: row.intensity.high,
          },
          intensityMode: row.intensityMode,
          intensityBoxes: row.intensityBoxes?.map((box) => ({ val: box.val, empty: box.empty })),
          weightMode: row.weightMode,
          boxes: row.boxes.map((box) => ({ val: box.val, empty: box.empty })),
          note: row.note,
        })),
      })),
    })),
  }
}

function contentHash(canonical: unknown): string {
  return hashString(JSON.stringify(canonical))
}

function hashString(input: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, '0')}`
}

// Editor state uses immutable weeks/days/rows. Cache only snapshots built from that
// state; parsed storage and standalone caller-owned content must still be validated.
const editorSnapshots = new WeakMap<Week[], DraftMirrorContent>()
const snapshotHashes = new WeakMap<DraftMirrorContent, string | null>()

const snapshotWeeks = new WeakMap<Week, Week>()
const weekJson = new WeakMap<Week, string>()

function snapshotWeek(week: Week): Week {
  const previous = snapshotWeeks.get(week)
  if (previous) return previous
  const days = week.days.map(day => !day.dayType && day.rest && !day.rows.length && day.serverDayId !== null
    ? { ...day, serverDayId: null } : day)
  const snapshot = coachScheduleForWeek(days.some((day, i) => day !== week.days[i]) ? { ...week, days } : week)
  snapshotWeeks.set(week, snapshot)
  return snapshot
}

function snapshotWeekJson(week: Week): string {
  let json = weekJson.get(week)
  if (json === undefined) {
    json = JSON.stringify(canonicalWeek(week, true))
    weekJson.set(week, json)
  }
  return json
}

export function editorMirrorContent(weeks: Week[], planStartDate: string | null, weeksCount = weeks.length): DraftMirrorContent {
  const previous = editorSnapshots.get(weeks)
  if (previous && previous.planStartDate === planStartDate && previous.weeksCount === weeksCount) return previous
  const content = { weeks: weeks.map(snapshotWeek), planStartDate, weeksCount }
  editorSnapshots.set(weeks, content)
  snapshotHashes.set(content, null)
  return content
}

/** Small deterministic non-cryptographic signature for equality/corruption checks. */
export function draftContentHash(content: DraftMirrorContent): string {
  const cached = snapshotHashes.get(content)
  if (cached != null) return cached
  if (cached === undefined) return contentHash(canonicalContent(content))
  // Keep v3's exact JSON property order and escaping. Only changed weeks need
  // canonicalization and serialization; the signature still covers every byte.
  const header = JSON.stringify({ planStartDate: content.planStartDate, weeksCount: content.weeksCount })
  const hash = hashString(header.slice(0, -1) + ',"weeks":[' + content.weeks.map(snapshotWeekJson).join(',') + ']}')
  snapshotHashes.set(content, hash)
  return hash
}

export function draftMirrorStorageKey(planId: string): string {
  return `${DRAFT_MIRROR_PREFIX}${planId}`
}

function removeQuietly(storage: Pick<Storage, 'removeItem'>, key: string): void {
  try { storage.removeItem(key) } catch { /* localStorage is optional safety only */ }
}

function normalizeContent(content: DraftMirrorContent, preserveEmptyDays = true): DraftMirrorContent {
  return {
    ...content,
    weeks: content.weeks.map((week) => coachScheduleForWeek({
      ...week,
      days: week.days.map((day) => ({
        ...day,
        warmupFrozen: undefined,
        warmupBaseline: undefined,
        rest: preserveEmptyDays && !day.rest ? false : isRestDay(day),
        rows: day.rows.map((row) => {
          const { target: _retiredTarget, ...normalized } = row as ExerciseRowWithLegacyTarget
          // Early v3 mirrors included three nulls per set. Compact their
          // opaque provenance without touching the editable hash projection.
          if (normalized.opaqueSets?.some(set =>
            set.ref_row_key === null || set.ref_set_number === null || set.pct_lift === null
          )) {
            normalized.opaqueSets = normalized.opaqueSets.map(set => {
              const copy = { ...set }
              if (copy.ref_row_key === null) delete copy.ref_row_key
              if (copy.ref_set_number === null) delete copy.ref_set_number
              if (copy.pct_lift === null) delete copy.pct_lift
              return copy
            })
          }
          return normalized
        }),
      })),
    })),
  }
}

type ExerciseRowWithLegacyTarget = Week['days'][number]['rows'][number] & { target?: unknown }

interface ParsedMirror {
  mirror: DraftMirror
  rewrite: boolean
}

function parseMirror(raw: string, expectedPlanId?: string): ParsedMirror | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)
      || (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== DRAFT_MIRROR_VERSION)
      || typeof parsed.planId !== 'string'
      || (expectedPlanId !== undefined && parsed.planId !== expectedPlanId)
      || typeof parsed.savedAt !== 'string'
      || !Number.isFinite(Date.parse(parsed.savedAt))
      || typeof parsed.contentHash !== 'string'
      || !isContent(parsed.content)) return null
    const rawContent = parsed.content
    const expectedHash = parsed.version === 1
      ? contentHash(legacyCanonicalContent(rawContent))
      : parsed.version === 2
        ? contentHash(legacyV2CanonicalContent(rawContent))
        : draftContentHash(rawContent)
    // Earlier v3 writers derived rest from rows. Accept their exact hash and
    // normalize their legacy flags; new v3 snapshots retain explicit empty cards
    // using the existing rest field, without changing the snapshot shape/version.
    const legacyV3 = parsed.version === 3 && expectedHash !== parsed.contentHash
      && contentHash(canonicalContent(rawContent, false)) === parsed.contentHash
    if (expectedHash !== parsed.contentHash && !legacyV3) return null
    const content = normalizeContent(rawContent, parsed.version === 3 && !legacyV3)
    const mirror: DraftMirror = {
      version: DRAFT_MIRROR_VERSION,
      planId: parsed.planId,
      savedAt: parsed.savedAt,
      contentHash: draftContentHash(content),
      content,
    }
    return {
      mirror,
      rewrite: parsed.version !== DRAFT_MIRROR_VERSION || JSON.stringify(parsed.content) !== JSON.stringify(content),
    }
  } catch {
    return null
  }
}

/** Validate an untrusted local or remote mirror with the exact same schema/hash rules. */
export function parseDraftMirror(value: unknown, expectedPlanId?: string): DraftMirror | null {
  try {
    const raw = typeof value === 'string' ? value : JSON.stringify(value)
    return parseMirror(raw, expectedPlanId)?.mirror ?? null
  } catch {
    return null
  }
}

/** Upgrade after validating the original hash, before comparing recovery candidates. */
export function restoreMirrorContent(candidate: DraftMirror | null, server: Week[]) {
  if (!candidate) return null
  const mirror = restoreLegacyTempo(candidate, server)
  const weeks = mirror.content.weeks.map(week => {
    const live = server.find(w => w.num === week.num)
    return { ...week, days: week.days.map(day => {
      const slot = live?.days.find(d => d.dow === day.dow)
      return { ...day, warmupFrozen: slot?.warmupFrozen,
        warmupBaseline: slot?.warmupOverrides,
        // A 139 client connected to a pre-098 server never received this slot.
        warmupOverrides: !mirror.content.warmupAware || slot?.warmupFrozen || day.warmupOverrides === undefined
          ? slot?.warmupOverrides : day.warmupOverrides }
    }) }
  })
  const content = { ...mirror.content, weeks, warmupAware: true as const }
  return { ...mirror, content, storedHash: candidate.contentHash, contentHash: draftContentHash(content) }
}

function restoreLegacyTempo(mirror: DraftMirror, server: Week[]) {
  if (mirror.content.tempoAware === true) return mirror
  const rows = server.flatMap(week => week.days.flatMap(day => day.rows))
  const keyed = new Map(rows.filter(row => row.rowKey).map(row => [row.rowKey, row]))
  const byId = new Map(rows.filter(row => row.serverRowId).map(row => [row.serverRowId, row]))
  const weeks = mapRows(mirror.content.weeks, row => {
    if (!row.exerciseId || row.tempo || row.tempoRaw || row.tempoDraft) return row
    const sameId = byId.get(row.serverRowId)
    // The editor can allocate a key before the server has persisted it.
    const live = keyed.get(row.rowKey) ?? (row.rowKey && sameId?.rowKey ? undefined : sameId)
    if (!live?.tempo || live.exerciseId !== row.exerciseId) return row
    return { ...row, tempo: live.tempo }
  })
  const content = { ...mirror.content, weeks, tempoAware: true as const }
  return { ...mirror, content }
}

export function createDraftMirror(
  planId: string,
  content: DraftMirrorContent,
  now: () => Date = () => new Date(),
): DraftMirror {
  const normalizedContent = normalizeContent({ ...content, tempoAware: true, warmupAware: true })
  return {
    version: DRAFT_MIRROR_VERSION,
    planId,
    savedAt: now().toISOString(),
    contentHash: snapshotHashes.has(content) ? snapshotHashes.get(content) ?? draftContentHash(content) : draftContentHash(normalizedContent),
    content: normalizedContent,
  }
}

function parseAndRewriteMirror(
  raw: string,
  storage: Pick<Storage, 'setItem'>,
  key: string,
  expectedPlanId?: string,
): DraftMirror | null {
  const parsed = parseMirror(raw, expectedPlanId)
  if (!parsed) return null
  if (parsed.rewrite) {
    try { storage.setItem(key, JSON.stringify(parsed.mirror)) } catch { /* keep the verified in-memory mirror */ }
  }
  return parsed.mirror
}

export function loadDraftMirror(
  planId: string | null | undefined,
  storage: MirrorStorage | null = browserStorage(),
): DraftMirror | null {
  if (!planId || !storage) return null
  const key = draftMirrorStorageKey(planId)
  try {
    const raw = storage.getItem(key)
    if (raw === null) return null
    const mirror = parseAndRewriteMirror(raw, storage, key, planId)
    if (!mirror) removeQuietly(storage, key)
    return mirror
  } catch {
    return null
  }
}

function evictOldMirrors(storage: MirrorStorage, keep = DRAFT_MIRROR_LIMIT, written?: { key: string; raw: string; savedAt: number }): void {
  try {
    const mirrors: Array<{ key: string; savedAt: number }> = []
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (!key?.startsWith(DRAFT_MIRROR_PREFIX)) continue
      const raw = storage.getItem(key)
      if (written && key === written.key && raw === written.raw) {
        mirrors.push({ key, savedAt: written.savedAt })
        continue
      }
      const mirror = raw === null ? null : parseAndRewriteMirror(raw, storage, key)
      if (!mirror) {
        removeQuietly(storage, key)
        continue
      }
      mirrors.push({ key, savedAt: Date.parse(mirror.savedAt) })
    }
    mirrors.sort((a, b) => b.savedAt - a.savedAt)
    for (const mirror of mirrors.slice(keep)) removeQuietly(storage, mirror.key)
  } catch {
    // Enumeration can throw in privacy mode; editing must continue regardless.
  }
}

export function saveDraftMirror(
  planId: string | null | undefined,
  content: DraftMirrorContent,
  storage: MirrorStorage | null = browserStorage(),
  now: () => Date = () => new Date(),
): DraftMirror | null {
  if (!planId || !storage) return null
  try {
    const mirror = createDraftMirror(planId, content, now)
    const serialized = JSON.stringify(mirror)
    try {
      storage.setItem(draftMirrorStorageKey(planId), serialized)
    } catch {
      // Quota: make room by evicting the oldest other mirrors, then retry once.
      evictOldMirrors(storage, 1)
      storage.setItem(draftMirrorStorageKey(planId), serialized)
    }
    const written = snapshotHashes.has(content) && isContent(JSON.parse(serialized).content)
      ? { key: draftMirrorStorageKey(planId), raw: serialized, savedAt: Date.parse(mirror.savedAt) }
      : undefined
    evictOldMirrors(storage, DRAFT_MIRROR_LIMIT, written)
    return mirror
  } catch {
    // Quota, disabled storage, cyclic data, and privacy mode all degrade silently.
    return null
  }
}

export function clearDraftMirror(
  planId: string | null | undefined,
  storage: Pick<Storage, 'removeItem'> | null = browserStorage(),
): void {
  if (!planId || !storage) return
  removeQuietly(storage, draftMirrorStorageKey(planId))
}

export function clearDraftMirrorIfHash(
  planId: string | null | undefined,
  contentHash: string,
  storage: MirrorStorage | null = browserStorage(),
): boolean {
  if (!planId || !storage) return false
  const mirror = loadDraftMirror(planId, storage)
  if (!mirror || mirror.contentHash !== contentHash) return false
  clearDraftMirror(planId, storage)
  return true
}

export function clearAllDraftMirrors(storage: MirrorStorage | null = browserStorage()): void {
  if (!storage) return
  try {
    const keys: string[] = []
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (key?.startsWith(DRAFT_MIRROR_PREFIX)) keys.push(key)
    }
    for (const key of keys) removeQuietly(storage, key)
  } catch {
    // Best-effort privacy cleanup must not make logout fail.
  }
}

export interface DraftMirrorWriter {
  schedule(content: DraftMirrorContent): void
  dropPendingIfHash(contentHash: string): void
  flush(): void
  cancel(): void
}

export function createDraftMirrorWriter({
  planId,
  delay = DRAFT_MIRROR_DELAY,
  storage = browserStorage(),
  now = () => new Date(),
}: {
  planId: string | null | undefined
  delay?: number
  storage?: MirrorStorage | null
  now?: () => Date
}): DraftMirrorWriter {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: DraftMirrorContent | null = null

  const cancelTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const flush = () => {
    cancelTimer()
    if (!pending) return
    const content = pending
    pending = null
    saveDraftMirror(planId, content, storage, now)
  }
  return {
    schedule(content) {
      pending = content
      cancelTimer()
      timer = setTimeout(flush, delay)
    },
    dropPendingIfHash(contentHash) {
      if (pending && draftContentHash(pending) === contentHash) {
        pending = null
        cancelTimer()
      }
    },
    flush,
    cancel() {
      pending = null
      cancelTimer()
    },
  }
}
