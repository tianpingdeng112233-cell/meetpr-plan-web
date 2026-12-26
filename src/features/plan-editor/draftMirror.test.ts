import { mapExercise } from './mapping'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rowSetGridSignature } from './types'
import type { ExerciseRow, Week } from './types'
import {
  parseDraftMirror, clearDraftMirrorIfHash, createDraftMirror, createDraftMirrorWriter, DRAFT_MIRROR_PREFIX, DRAFT_MIRROR_VERSION,
  draftContentHash, draftMirrorStorageKey, editorMirrorContent, loadDraftMirror, saveDraftMirror,
  type DraftMirrorContent,
} from './draftMirror'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

function row(note = ''): ExerciseRow {
  return {
    id: 'local-row', serverRowId: null, serverSortOrder: null, hasLogs: false, conflictMessage: null,
    exerciseId: 'exercise', name: '深蹲', ku: true, custom: false, isMain: true,
    aux: false, reps: '5', mode: 'kg', boxes: [{ val: '100', empty: false }], note,
  }
}

function content(note = ''): DraftMirrorContent {
  const weeks: Week[] = [{
    num: 1, num2: '01', range: '1/1 – 1/7', isCurrent: false, vol: '',
    days: Array.from({ length: 7 }, (_, dow) => ({
      dow, dowLabel: `周${dow + 1}`, dateLabel: `1/${dow + 1}`,
      rest: dow !== 0, rows: dow === 0 ? [row(note)] : [],
    })),
  }]
  return { weeks, planStartDate: '2026-01-01', weeksCount: 1 }
}

function legacyContentHash(value: DraftMirrorContent): string {
  const canonical = {
    planStartDate: value.planStartDate,
    weeksCount: value.weeksCount,
    weeks: value.weeks.map((week) => ({
      num: week.num,
      days: week.days.map((day) => ({
        dow: day.dow,
        rest: day.rest,
        rows: day.rows.map((entry) => ({
          exerciseId: entry.exerciseId,
          name: entry.name,
          ku: entry.ku,
          custom: entry.custom,
          isMain: entry.isMain,
          aux: entry.aux,
          reps: entry.reps,
          mode: entry.mode,
          intensity: entry.intensity == null ? entry.intensity : {
            mode: entry.intensity.mode,
            value: entry.intensity.value,
            high: entry.intensity.high,
          },
          intensityMode: entry.intensityMode,
          intensityBoxes: entry.intensityBoxes?.map((box) => ({ val: box.val, empty: box.empty })),
          weightMode: entry.weightMode,
          boxes: entry.boxes.map((box) => ({ val: box.val, empty: box.empty })),
          note: entry.note,
        })),
      })),
    })),
  }
  const input = JSON.stringify(canonical)
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, '0')}`
}

afterEach(() => vi.useRealTimers())

describe('local draft mirror storage', () => {
  it('debounces writes and stores the deterministic content hash', () => {
    vi.useFakeTimers()
    const storage = new MemoryStorage()
    const writer = createDraftMirrorWriter({
      planId: 'plan', delay: 800, storage,
      now: () => new Date('2026-07-18T10:00:00Z'),
    })

    writer.schedule(content('first'))
    vi.advanceTimersByTime(500)
    writer.schedule(content('latest'))
    vi.advanceTimersByTime(799)
    expect(storage.length).toBe(0)
    vi.advanceTimersByTime(1)

    const mirror = loadDraftMirror('plan', storage)
    expect(mirror?.content.weeks[0].days[0].rows[0].note).toBe('latest')
    expect(mirror?.contentHash).toBe(draftContentHash(content('latest')))
  })

  it('round-trips an explicit pct anchor and canonicalizes the default anchor', () => {
    const storage = new MemoryStorage()
    const anchored = content()
    const pctRow = anchored.weeks[0].days[0].rows[0]
    pctRow.intensity = { mode: 'pct', value: '75', high: '' }
    pctRow.pctAnchor = 'e1rm'

    saveDraftMirror('pct-plan', anchored, storage)
    expect(loadDraftMirror('pct-plan', storage)?.content.weeks[0].days[0].rows[0].pctAnchor).toBe('e1rm')

    const defaultAnchor = structuredClone(anchored)
    defaultAnchor.weeks[0].days[0].rows[0].pctAnchor = 'one_rm'
    expect(draftContentHash(defaultAnchor)).not.toBe(draftContentHash(anchored))

    const legacyDefault = structuredClone(defaultAnchor)
    delete legacyDefault.weeks[0].days[0].rows[0].pctAnchor
    expect(draftContentHash(defaultAnchor)).toBe(draftContentHash(legacyDefault))

    const nonPctWithStaleAnchor = structuredClone(defaultAnchor)
    nonPctWithStaleAnchor.weeks[0].days[0].rows[0].intensity = { mode: 'rpe', value: '8', high: '' }
    const nonPctWithoutAnchor = structuredClone(nonPctWithStaleAnchor)
    delete nonPctWithoutAnchor.weeks[0].days[0].rows[0].pctAnchor
    expect(draftContentHash(nonPctWithStaleAnchor)).toBe(draftContentHash(nonPctWithoutAnchor))
  })

  it('clears only when a successful save covered the same content hash', () => {
    const storage = new MemoryStorage()
    const first = content('saved snapshot')
    saveDraftMirror('plan', first, storage)

    expect(clearDraftMirrorIfHash('plan', draftContentHash(first), storage)).toBe(true)
    expect(loadDraftMirror('plan', storage)).toBeNull()

    const newer = content('typed during save')
    saveDraftMirror('plan', newer, storage)
    expect(clearDraftMirrorIfHash('plan', draftContentHash(first), storage)).toBe(false)
    expect(loadDraftMirror('plan', storage)?.contentHash).toBe(draftContentHash(newer))
  })

  it('ignores and removes damaged JSON or an unsupported version', () => {
    const storage = new MemoryStorage()
    storage.setItem(draftMirrorStorageKey('broken'), '{not json')
    expect(loadDraftMirror('broken', storage)).toBeNull()
    expect(storage.getItem(draftMirrorStorageKey('broken'))).toBeNull()

    storage.setItem(draftMirrorStorageKey('old'), JSON.stringify({ version: 0 }))
    expect(loadDraftMirror('old', storage)).toBeNull()
    expect(storage.getItem(draftMirrorStorageKey('old'))).toBeNull()
  })

  it.each([
    { label: 'rest:false with empty rows', rest: false, rows: [] as ExerciseRow[], normalizedRest: true },
    { label: 'rest:true with rows', rest: true, rows: [row('legacy conflict')], normalizedRest: false },
  ])('migrates a verified v1 mirror with $label without losing edits', ({ rest, rows, normalizedRest }) => {
    const storage = new MemoryStorage()
    const legacyContent = content('other-day unsaved edit')
    legacyContent.weeks[0].days[1] = {
      ...legacyContent.weeks[0].days[1],
      rest,
      rows,
    }
    const legacyRawContent = structuredClone(legacyContent)
    const key = draftMirrorStorageKey('legacy')
    storage.setItem(key, JSON.stringify({
      version: 1,
      planId: 'legacy',
      savedAt: '2026-07-18T10:00:00.000Z',
      contentHash: legacyContentHash(legacyRawContent),
      content: legacyRawContent,
    }))

    const migrated = loadDraftMirror('legacy', storage)
    expect(migrated?.version).toBe(DRAFT_MIRROR_VERSION)
    expect(migrated?.content.weeks[0].days[0].rows[0].note).toBe('other-day unsaved edit')
    expect(migrated?.content.weeks[0].days[1].rest).toBe(normalizedRest)
    expect(migrated?.content.weeks.flatMap((week) => week.days.flatMap((day) => day.rows))
      .every((entry) => !Object.hasOwn(entry, 'target'))).toBe(true)

    const rewritten = JSON.parse(storage.getItem(key)!) as {
      version: number
      contentHash: string
      content: DraftMirrorContent
    }
    expect(rewritten.version).toBe(DRAFT_MIRROR_VERSION)
    expect(rewritten.content.weeks[0].days[0].rows[0].note).toBe('other-day unsaved edit')
    expect(rewritten.content.weeks[0].days[1].rest).toBe(normalizedRest)
    expect(rewritten.contentHash).toBe(draftContentHash(rewritten.content))
  })

  it('removes a v1 mirror only when its legacy signature fails', () => {
    const storage = new MemoryStorage()
    const legacyContent = content('must not load')
    const key = draftMirrorStorageKey('bad-v1')
    storage.setItem(key, JSON.stringify({
      version: 1,
      planId: 'bad-v1',
      savedAt: '2026-07-18T10:00:00.000Z',
      contentHash: 'fnv1a32:00000000',
      content: legacyContent,
    }))

    expect(loadDraftMirror('bad-v1', storage)).toBeNull()
    expect(storage.getItem(key)).toBeNull()
  })

  it('discards an invalid new mirror before evicting valid drafts', () => {
    const storage = new MemoryStorage()
    for (let i = 0; i < 5; i++) saveDraftMirror(String(i), content(), storage)
    saveDraftMirror('invalid', { ...content(), weeksCount: -1 }, storage)
    expect(storage.getItem(draftMirrorStorageKey('invalid'))).toBeNull()
    for (let i = 0; i < 5; i++) expect(loadDraftMirror(String(i), storage)).not.toBeNull()
  })

  it('keeps only the five most recently written plan mirrors', () => {
    const storage = new MemoryStorage()
    for (let index = 0; index < 7; index++) {
      saveDraftMirror(
        `plan-${index}`,
        content(String(index)),
        storage,
        () => new Date(`2026-07-${String(index + 1).padStart(2, '0')}T10:00:00Z`),
      )
    }

    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)!)
      .filter((key) => key.startsWith(DRAFT_MIRROR_PREFIX))
    expect(keys).toHaveLength(5)
    expect(loadDraftMirror('plan-0', storage)).toBeNull()
    expect(loadDraftMirror('plan-1', storage)).toBeNull()
    expect(loadDraftMirror('plan-6', storage)).not.toBeNull()
  })

  it('silently degrades when storage throws', () => {
    const storage = {
      get length(): number { throw new Error('blocked') },
      getItem(): string | null { throw new Error('blocked') },
      setItem(): void { throw new Error('quota') },
      removeItem(): void { throw new Error('blocked') },
      key(): string | null { throw new Error('blocked') },
      clear(): void { throw new Error('blocked') },
    } satisfies Storage
    expect(() => saveDraftMirror('plan', content(), storage)).not.toThrow()
    expect(loadDraftMirror('plan', storage)).toBeNull()
  })
})


it('reads the shipped v3 hash for legacy empty flags without creating training days', () => {
  const storage = new MemoryStorage()
  const mirror = createDraftMirror('legacy-v3', content('keep edit'))
  // Old v3 hashes ignored this stale flag; retain that compatibility exactly.
  mirror.content.weeks[0].days[1].rest = false
  storage.setItem(draftMirrorStorageKey('legacy-v3'), JSON.stringify(mirror))
  const loaded = loadDraftMirror('legacy-v3', storage)!
  expect(loaded.content.weeks[0].days[1].rest).toBe(true)
  expect(loaded.content.weeks[0].days[0].rows[0].note).toBe('keep edit')
})

it('hashes and restores explicit rest type without losing retained rows', () => {
  const value = content('retained')
  const before = draftContentHash(value)
  value.weeks[0].days[0].dayType = 'rest'
  const mirror = createDraftMirror('rest-plan', value)
  expect(mirror.contentHash).not.toBe(before)
  const storage = new MemoryStorage()
  saveDraftMirror('rest-plan', value, storage)
  expect(loadDraftMirror('rest-plan', storage)?.content.weeks[0].days[0]).toMatchObject({ dayType: 'rest', rows: [{ note: 'retained' }] })
})

describe('incremental editor snapshot hash', () => {
  // The editor path hashes cached per-week JSON; the plain path serializes the whole
  // canonical content. Shipped mirrors store the plain value, so the two must agree byte for byte.
  function trickyWeeks(): Week[] {
    const base = content().weeks[0]
    const tricky = {
      ...row('引号 " 反斜杠 \\ 换行\n制表\t emoji 🏋️ \u2028 </script>'),
      name: '暂停深蹲,"weeks":[', mode: 'kg', isMain: false, aux: true,
      intensity: { mode: 'pct', value: '82.5', high: '85' }, pctAnchor: 'e1rm', intensityMode: 'per_set',
      intensityBoxes: [{ val: '80', empty: false }, { val: '', empty: true }],
      weightMode: 'fixed', weightModeSelected: true, autoLoadMode: true,
      boxes: [{ val: '100', empty: false }, { val: '', empty: true }],
      importDoubts: [{ field: 'reps', reason: '看不清' }],
    } as unknown as ExerciseRow
    const bodyweight = { ...row(), mode: 'bodyweight', bodyweightIntensity: true, intensity: null, pctAnchor: 'top_set' } as unknown as ExerciseRow
    return [1, 2, 3].map(num => ({
      ...base, num,
      ...(num === 2 ? { importDoubts: [{ field: 'week', reason: '日期缺失' }] } : {}),
      days: base.days.map((day, dow) => ({
        ...day,
        ...(dow === 1 ? { dayType: 'rest' as const } : {}),
        ...(dow === 2 ? { serverDayId: 'server-day' } : {}),
        rest: dow > 3,
        rows: dow === 0 ? [row(`w${num}`), tricky] : dow === 3 ? [bodyweight] : [],
      })),
    })) as unknown as Week[]
  }
  const plain = (weeks: Week[], planStartDate: string | null, weeksCount: number) =>
    draftContentHash({ weeks, planStartDate, weeksCount })

  it('matches the whole-content hash for varied rows, null start date and a longer weeksCount', () => {
    const weeks = trickyWeeks()
    for (const [start, count] of [['2026-01-01', 3], [null, 3], ['2026-01-01', 12]] as const) {
      expect(draftContentHash(editorMirrorContent(weeks, start, count))).toBe(plain(weeks, start, count))
    }
  })

  it('tracks immutable edits week by week and returns to the original hash when content returns', () => {
    const weeks = trickyWeeks()
    const before = draftContentHash(editorMirrorContent(weeks, '2026-01-01', 3))
    const edited = weeks.map((week, w) => w !== 1 ? week : {
      ...week, days: week.days.map((day, d) => d !== 0 ? day : { ...day, rows: day.rows.map((r, i) => i ? r : { ...r, note: '改了一个字' }) }),
    })
    const after = draftContentHash(editorMirrorContent(edited, '2026-01-01', 3))
    expect(after).not.toBe(before)
    expect(after).toBe(plain(edited, '2026-01-01', 3))
    // Reordering and dropping weeks reuses cached per-week JSON; the result must still equal the plain hash.
    const reordered = [edited[2], edited[0]]
    expect(draftContentHash(editorMirrorContent(reordered, '2026-01-01', 2))).toBe(plain(reordered, '2026-01-01', 2))
    const restored = edited.map((week, w) => w === 1 ? weeks[1] : week)
    expect(draftContentHash(editorMirrorContent(restored, '2026-01-01', 3))).toBe(before)
  })

  it('keeps the same hash when only the start date or weeksCount of a cached weeks array changes', () => {
    const weeks = trickyWeeks()
    const first = draftContentHash(editorMirrorContent(weeks, '2026-01-01', 3))
    expect(draftContentHash(editorMirrorContent(weeks, '2026-02-01', 3))).toBe(plain(weeks, '2026-02-01', 3))
    expect(draftContentHash(editorMirrorContent(weeks, '2026-01-01', 4))).toBe(plain(weeks, '2026-01-01', 4))
    expect(draftContentHash(editorMirrorContent(weeks, '2026-01-01', 3))).toBe(first)
  })
})

it('restores split targets across JSONB key reordering without hiding real edits', () => {
  const data = content()
  const row = data.weeks[0].days[0].rows[0]
  row.intensity = { mode: 'rpe_range', value: '8', high: '9', perSet: [{ value: '8', high: '9' }] }
  row.weightRange = { value: '190', high: '195', perSet: [{ value: '190', high: '195' }] }
  const signature = rowSetGridSignature(row)
  const mirror = createDraftMirror('p', data)
  const restored = JSON.parse(JSON.stringify(mirror, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v))
  expect(parseDraftMirror(restored, 'p')?.contentHash).toBe(mirror.contentHash)
  const recovered = restored.content.weeks[0].days[0].rows[0]
  expect(rowSetGridSignature(recovered)).toBe(signature)
  recovered.weightRange.perSet[0].high = '197.5'
  expect(parseDraftMirror(restored, 'p')).toBeNull()
})

it('060 ignores identity hydration but recovers changes to a reference or lift', () => {
  const value = content()
  const item = value.weeks[0].days[0].rows[0]
  const legacy = draftContentHash(value)
  item.rowKey = 'key'
  expect(draftContentHash(value)).toBe(legacy)
  item.reference = {rowKey:'earlier',setNumber:2}
  const referenced = draftContentHash(value)
  expect(referenced).not.toBe(legacy)
  item.reference = null
  expect(draftContentHash(value)).not.toBe(legacy)
  delete item.reference
  item.pctLift = 'bench'
  expect(draftContentHash(value)).not.toBe(legacy)
  expect(parseDraftMirror(createDraftMirror('p',value))?.content.weeks[0].days[0].rows[0].pctLift).toBe('bench')
})

it('060 omits absent targets from snapshots and recovers old local and remote mirrors with the same hash', () => {
  const legacy = content()
  const exercise = {
    id: 'ex', exercise_id: 'squat', is_main_lift: true, sort_order: 0, target: null, notes: null, has_logs: false,
    sets: [1, 2, 3].map(set_number => ({
      set_number, target_reps: set_number === 3 ? 3 : 5, target_reps_max: null, set_type: 'working' as const,
      intensity_mode: 'weight' as const, target_value: '100', rest_seconds: 90, coach_note: 'keep',
    })),
  }
  legacy.weeks[0].days[0].rows = [mapExercise(exercise, new Map())]
  const old = createDraftMirror('p', editorMirrorContent(legacy.weeks, legacy.planStartDate))
  const empty = { ref_row_key: null, ref_set_number: null, pct_lift: null }
  const fresh = content()
  const mapped = mapExercise({ ...exercise, row_key: 'stable', sets: exercise.sets.map(set => ({ ...set, ...empty })) }, new Map())
  fresh.weeks[0].days[0].rows = [mapped]
  const mirror = createDraftMirror('p', editorMirrorContent(fresh.weeks, fresh.planStartDate))
  expect(mirror.contentHash).toBe(old.contentHash)
  expect(JSON.stringify(mapped)).not.toMatch(/"(ref_row_key|ref_set_number|pct_lift|reference|pctLift)":/)
  const compact = JSON.parse(JSON.stringify(mirror))
  expect(compact.content.weeks[0].days[0].rows[0].rowKey).toBe('stable')
  delete compact.content.weeks[0].days[0].rows[0].rowKey
  expect(compact.content).toEqual(JSON.parse(JSON.stringify(old.content)))

  const inflated = JSON.parse(JSON.stringify(mirror))
  for (const set of inflated.content.weeks[0].days[0].rows[0].opaqueSets) Object.assign(set, empty)
  const storage = new MemoryStorage()
  for (const snapshot of [old, inflated, mirror]) {
    storage.setItem(draftMirrorStorageKey('p'), JSON.stringify(snapshot))
    const local = loadDraftMirror('p', storage)
    const remote = parseDraftMirror(snapshot, 'p')
    for (const restored of [local, remote]) {
      expect(restored?.contentHash).toBe(old.contentHash)
      expect(JSON.stringify(restored)).not.toMatch(/"(ref_row_key|ref_set_number|pct_lift|reference|pctLift)":/)
    }
  }
  // Never strip an already-normalized note a second time.
  const savedSet = inflated.content.weeks[0].days[0].rows[0].opaqueSets[0]
  savedSet.top_set_drop_kg = 10
  savedSet.coach_note = '顶组 -10 kg'
  const recovered = parseDraftMirror(inflated, 'p')
  expect(recovered?.content.weeks[0].days[0].rows[0].opaqueSets?.[0].coach_note).toBe('顶组 -10 kg')
})

it('138 hashes phase, numbers and rejected text independently and restores them', () => {
  const hashes = [ {}, {tempo:[{seconds:3,phase:'下'}]}, {tempo:[{seconds:3,phase:null}]},
    {tempo:[{seconds:2,phase:null}]}, {tempoRaw:'310x'} ].map(fields => {
    const data = content()
    Object.assign(data.weeks[0].days[0].rows[0],fields)
    const mirror = createDraftMirror('p',editorMirrorContent(data.weeks,data.planStartDate))
    expect(parseDraftMirror(JSON.stringify(mirror),'p')?.content.weeks[0].days[0].rows[0]).toMatchObject(fields)
    return mirror.contentHash
  })
  expect(new Set(hashes).size).toBe(5)
})

it('139 只散列手动调整，新旧无热身快照同散列，拒绝损坏的调整', () => {
  const initial = content()
  const original = draftContentHash(initial)
  const day = initial.weeks[0].days[0]
  day.warmupFrozen = { names:['旧名'], done:true }
  day.warmupOverrides = null
  const saved = createDraftMirror('p',initial)
  expect(saved.content.warmupAware).toBe(true)
  expect(saved.contentHash).toBe(original)
  expect(saved.content.weeks[0].days[0].warmupFrozen).toBeUndefined()
  day.warmupOverrides = {added:['m'], removed:[], order:null}
  const changed = createDraftMirror('p', initial)
  expect(changed.contentHash).not.toEqual(original)
  expect(parseDraftMirror(changed)?.content.weeks[0].days[0].warmupOverrides).toEqual(day.warmupOverrides)
  Object.assign(saved.content.weeks[0].days[0], {warmupOverrides:{added:[], removed:[], order:'bad'}})
  expect(parseDraftMirror(saved)).toBeNull()
})
