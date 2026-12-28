import type { ImportBody, ImportItem } from '../../../../api/batchImports'
import { ApiException } from '../../../../api/client'
import type { batchOutline } from '../../../../api/batchImports'
import type { ImportOutline, recognizeImportWeeks } from '../../../../api/planImports'
import type { createCustomExercise } from '../../../../api/exercises'
import type { getTempoPhases } from '../../../../api/tempo'
import type { ExerciseResponse } from '../../../../api/types'
import { S } from '../../../../i18n/strings'
import { batchError, refused } from './errors'
import { isExpiredRecord } from './browser'
import { shiftISODate } from '../../mapping'
import type { ExerciseIndex } from '../../exerciseIndex'
import { createDraftMirror } from '../../draftMirror'
import { importBatchDays } from '../../reconcile'
import { newRowKey, withRowKeys } from '../../references'
import { bindImport, importError, outlineBlocks, readWeeks } from '../importFlow'
import { answerWeekday, type WeekdayQuestion } from '../weekdayQuestions'
import type { Recovery, RecoveryAction } from '../weekRecovery'
import { clearAnswers, answerQuestion, type Answer, type ExerciseQuestion } from '../importQuestions'
import { MAX_WORKBOOK_BYTES, type ImportSheet } from '../sheets'
import { backdate, canLeaveBlank, duplicateOf, fileOrder, nameBlocks, ownerKey, splitName, splitWeeks, type Owner } from './model'
import { blankAllowed, derivedId, hasBlanks, invalidate, keepPrescriptions, newPart, prescriptions, reopenBlanks, review, signature, type Part } from './plan'
import { groupRows, status, type Group, type Origin } from './groups'

export interface Picked extends Owner {
  file: File
  nickname?: string
}
interface Prepared {
  body: ImportBody
  duplicate?: Pick<ImportItem, 'name' | 'client_key'>
  error?: string
  force?: boolean
  sending?: boolean
  // Kept while something is blank, in case the plan ends before it is saved. Never set on a split.
  part?: Part
  split?: boolean
}
export interface Job extends Owner, Origin {
  file?: File
  nickname?: string
  prepared?: Prepared[]
  id: string
  outline?: ImportOutline
  parts?: Part[]
  error?: string
}
export interface Store {
  list(): Promise<Job[]>
  save(j: Job): Promise<void>
  remove(id: string): Promise<void>
  orders?(): Promise<Map<string, number | Origin>>
  setOrder?(key: string, order: number | null, origin?: Origin): Promise<void>
  intents?(): Promise<Map<string, string>>
  setIntent?(label: string, id: string | null): Promise<void>
}
export interface BatchApi {
  parse(file: File): Promise<ImportSheet[]>
  list(): Promise<ImportItem[]>
  outline: typeof batchOutline
  read: typeof recognizeImportWeeks
  exercise: typeof createCustomExercise
  tempo: typeof getTempoPhases
  post(body: ImportBody): Promise<ImportItem>
  assign(label: string, id: string): Promise<ImportItem[]>
  remove(id: string): Promise<void>
}

function needsProcessing(job: Job) {
  return !!job.prepared?.some((p) => !p.duplicate) || !job.parts?.every((p) => p.duplicate)
}

export class BatchQueue {
  private jobs: Job[] = []
  private items: ImportItem[] = []
  private sources = new Map<string, ImportSheet[]>()
  private origins = new Map<string, Origin>()
  private catalogCurrent = false
  private paused = new Set<string>()
  private assigning = new Map<string, string>()
  private active = new Set<string>()
  private stopped = false
  private draining = false
  private serial = Promise.resolve()
  private waiting = new Set<string>()
  private listeners = new Set<() => void>()
  groups: Group[] = []
  volatile = false
  error = ''
  constructor(
    private api: BatchApi,
    private store: Store,
    private index: (student: string | null, reload: boolean) => ExerciseIndex | Promise<ExerciseIndex>,
    private changed: (item: ImportItem, deleted?: boolean) => void = () => {},
    private created: (ex: ExerciseResponse) => void = () => {},
    private current: () => boolean = () => true,
  ) {}

  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  private emit() {
    if (this.stopped) return
    this.groups = groupRows(this.jobs, this.items, this.origins, this.sources, this.active, this.paused)
    this.listeners.forEach((fn) => fn())
  }
  stop() {
    this.stopped = true
  }
  private check() {
    if (!this.current()) this.stop()
    if (this.stopped) throw new Error('STOPPED')
  }
  private async local<T>(action: () => Promise<T>, fallback: T) {
    try {
      return await action()
    } catch {
      this.volatile = true
      return fallback
    }
  }
  // The exercise library changed, or may have. Reload it before the next binding.
  catalogChanged = () => {
    this.catalogCurrent = false
  }
  private async indexFor(student: string | null) {
    const reload = !this.catalogCurrent
    this.catalogCurrent = true
    try {
      return await this.index(student, reload)
    } catch (e) {
      this.catalogChanged()
      throw e
    }
  }
  private async persist(j: Job) {
    if (this.stopped) return false
    if (isExpiredRecord(j)) {
      for (const id of [...(j.parts ?? []).map((p) => p.id), ...(j.prepared ?? []).map((p) => p.body.client_key)])
        await this.saveOrder(id, null)
      j.parts = []
      j.prepared = []
    }
    if (j.parts?.length === 0 && j.prepared?.some((p) => p.part)) {
      // The sheet is still needed if these questions have to be asked again.
    } else if (j.parts?.length === 0 && j.prepared?.length) {
      delete j.file
      delete j.outline
      delete j.nickname
      this.sources.delete(j.id)
    } else if (j.parts?.length === 0) {
      this.jobs = this.jobs.filter((x) => x !== j)
      this.sources.delete(j.id)
    }
    this.emit()
    const saved = await this.local(async () => {
      await (this.jobs.includes(j) ? this.store.save(j) : this.store.remove(j.id))
      return true
    }, false)
    // The older checkpoint would cut and save these plans a second time.
    if (!saved && j.prepared?.some((p) => p.split)) await this.store.remove(j.id).catch(() => {})
    if (this.volatile) this.emit()
    return saved
  }
  private async listItems() {
    const items = await this.api.list()
    if (this.store.orders) {
      const orders = await this.store.orders().catch(() => new Map<string, number>())
      for (const { client_key: id } of items) {
        const order = orders.get(id)
        if (order !== undefined && !this.origins.has(id))
          this.origins.set(id, typeof order === 'number' ? { order, filename: '', fileId: id } : order)
      }
    }
    return items
  }
  private async saveOrder(key: string, order: number | null, origin?: Origin) {
    // Ordering metadata is optional. Losing it must not interrupt an import.
    await this.store.setOrder?.(key, order, origin).catch(() => {})
  }
  private saveIntent(label: string, id: string | null) {
    return this.local(async () => {
      await this.store.setIntent?.(label, id)
    }, undefined)
  }
  async start() {
    const [jobs, items] = await Promise.all([this.local(() => this.store.list(), []), this.listItems()])
    if (this.stopped) return
    this.items = items
    this.jobs = jobs.sort((a, b) => a.order - b.order)
    for (const j of jobs) {
      if (j.parts) j.parts = j.parts.filter((p) => !items.some((i) => i.client_key === p.id))
      if (j.prepared) j.prepared = j.prepared.filter((p) => !items.some((i) => i.client_key === p.body.client_key))
      // Migrate legacy duplicates on the next pass, rebuilding their plan without posting it.
      for (const p of j.parts ?? []) if (p.duplicate) p.duplicate = undefined
      if (j.parts?.length === 0 || isExpiredRecord(j)) await this.persist(j)
    }
    this.assigning = await this.local(
      async () => (await this.store.intents?.()) ?? new Map<string, string>(),
      new Map<string, string>(),
    )
    for (const [label, id] of this.assigning) {
      try {
        await this.assign(label, id)
      } catch (e) {
        // A refusal frees the name. An unknown result keeps its target, for this name only.
        this.error = batchError(e)
      }
    }
    this.emit()
    this.enqueue(this.jobs.filter((j) => !j.error && needsProcessing(j)))
  }
  async add(files: Picked[]) {
    const started = Date.now()
    const jobs = files
      .filter((p) => p.file.size <= MAX_WORKBOOK_BYTES)
      .map((p, i) => {
        const id = newRowKey()
        return { ...p, id, fileId: id, order: started + i / 100, filename: p.file.name }
      })
    // A finished assignment can linger if storage failed. It must not claim new files under the same name.
    for (const label of new Set(jobs.flatMap((j) => (j.trainee_id ? [] : [j.student_label])))) {
      if (this.assigning.has(label)) continue
      // Store the owner of the older files first. The intent was their only record.
      const older = this.jobs.filter((j) => j.trainee_id && j.student_label === label)
      const saved = await Promise.all(older.map((j) => this.persist(j)))
      if (saved.every(Boolean)) await this.saveIntent(label, null)
    }
    this.jobs.push(...jobs)
    await Promise.all(jobs.map((j) => this.persist(j)))
    this.enqueue(jobs)
  }
  private enqueue(jobs: Job[]) {
    this.catalogChanged()
    const owners = [...new Set(this.jobs.map(ownerKey))]
    jobs.sort((a, b) => owners.indexOf(ownerKey(a)) - owners.indexOf(ownerKey(b)) || fileOrder(a.filename, b.filename))
    jobs.forEach((j) => this.waiting.add(j.id))
    if (this.draining || this.stopped || !this.waiting.size) return
    this.draining = true
    const run = async () => {
      this.check()
      const worker = async () => {
        while (this.waiting.size && !this.stopped) {
          const id = [...this.waiting].find((id) => !this.active.has(id))
          if (!id) return
          this.waiting.delete(id)
          const job = this.jobs.find((j) => j.id === id)
          if (!job || job.error || this.paused.has(id)) continue
          this.active.add(id)
          this.emit()
          try {
            await this.process(job)
          } catch (e) {
            job.error = batchError(e)
          } finally {
            this.active.delete(id)
            await this.persist(job)
          }
        }
      }
      await Promise.all([worker(), worker()])
    }
    void run()
      .catch((e) => {
        this.error = importError(e)
        this.waiting.clear()
        this.emit()
      })
      .finally(() => {
        this.draining = false
        if (this.waiting.size) this.enqueue([])
      })
  }
  private async recognize<T>(fn: () => Promise<T>) {
    for (let attempt = 0; ; attempt++) {
      this.check()
      try {
        return await fn()
      } catch (e) {
        if (!(e instanceof ApiException) || e.status !== 429 || e.code === 'IMPORT_DAILY_LIMIT' || attempt >= 6) throw e
        await new Promise((resolve) => setTimeout(resolve, e.retryAfterMs ?? 2000))
      }
    }
  }
  private async process(j: Job): Promise<void> {
    let renewed = false
    for (const entry of [...(j.prepared ?? [])]) {
      if (!entry.duplicate && !entry.error) await this.serialize(() => this.send(j, entry))
    }
    if (!j.file) return
    let sheets = this.sources.get(j.id)
    if (j.parts?.every((p) => p.duplicate)) return
    if (!sheets) {
      try {
        sheets = await this.api.parse(j.file)
      } catch (e) {
        j.error = importError(e)
        if (j.error === S.sheetImport.failedRetry)
          j.error = /\.et$/i.test(j.filename) ? S.sheetImport.etHint : S.sheetImport.invalidFile
        return
      }
      if (!sheets.length) {
        j.error = S.sheetImport.noContent
        return
      }
      this.sources.set(j.id, sheets)
    }
    if (!this.jobs.includes(j)) return
    if (!j.outline) {
      const outline = await this.recognize(() => this.api.outline(sheets, j.trainee_id))
      if (!this.jobs.includes(j)) return
      const parts = nameBlocks(j.filename, outlineBlocks(outline, true), j.student_label, j.nickname).map((part, i) =>
        newPart(part, j.id, i),
      )
      if (!parts.length) {
        j.error = S.sheetImport.errors.NO_TRAINING_WEEKS
        return
      }
      j.outline = outline
      j.parts = parts
      await this.persist(j)
    }
    for (const p of [...j.parts!]) {
      if (p.error || p.duplicate || this.paused.has(j.id) || this.paused.has(p.id) || !j.parts!.includes(p)) continue
      try {
        while (true) {
          const retry = p.retries?.[0]
          const batch = (retry?.indexes ?? p.indexes.filter((i) => !p.results.some((w) => w.index === i))).slice(0, 4)
          if (!batch.length) break
          try {
            const merge = await this.recognize(() =>
              readWeeks(this.api.read, j.outline!, p.block, sheets, p.regions, p.starts, batch, retry?.action),
            )
            p.results = merge(p.results)
            if (retry) {
              const { region, day_starts, only_days } = retry.action
              if (region) p.regions[batch[0]] = region
              if (region || day_starts) p.starts[batch[0]] = day_starts
              p.answers = clearAnswers(p.answers, batch, only_days)
              retry.indexes = retry.indexes.slice(batch.length)
              if (!retry.indexes.length) p.retries = p.retries?.filter((x) => x !== retry)
            }
          } catch (e) {
            if (!renewed && e instanceof ApiException && e.code === 'IMPORT_NOT_FOUND') {
              // Reading weeks only needs a live id. Keep the first set of cycles, whatever a
              // second recognition finds: they already match the saved plans and the answers.
              renewed = true
              const { import_id } = await this.recognize(() => this.api.outline(sheets, j.trainee_id))
              j.outline = { ...j.outline!, import_id }
              await this.persist(j)
              if (!j.parts!.includes(p)) break
              continue
            }
            if (!(e instanceof ApiException) || e.code !== 'IMPORT_WEEK_CALL_LIMIT') throw e
            p.limit = true
            p.retries = undefined
            for (const index of p.indexes)
              if (!p.results.some((w) => w.index === index))
                p.results.push({ index, error: 'PARSE_FAILED', reason: 'SERVICE_UNAVAILABLE' })
          }
          invalidate(p)
          this.check()
          if (!j.parts!.includes(p) || this.paused.has(p.id)) break
          await this.persist(j)
        }
        if (!j.parts!.includes(p) || this.paused.has(p.id)) continue
        const r = review(p, sheets)
        p.weekdays = r.weekday.retained
        if (status(p, r) === 'questions') await this.indexFor(j.trainee_id)
        await this.serialize(() => this.submit(j, p, sheets))
      } catch (e) {
        p.error = batchError(e)
      }
      await this.persist(j)
    }
  }
  // Protect both catalog creation and the compare/insert pair against the second reader.
  private serialize<T>(fn: () => Promise<T>) {
    const next = this.serial.then(() => {
      this.check()
      return fn()
    })
    this.serial = next.then(
      () => {},
      () => {},
    )
    return next
  }
  private async submit(j: Job, p: Part, sheets: ImportSheet[]) {
    const r = review(p, sheets)
    // Every answer or reread makes a new review and queues another pass. Leave the part to that pass.
    const stale = () =>
      !j.parts?.includes(p) || this.paused.has(p.id) || !!p.retries?.length || review(p, sheets) !== r
    if (stale() || status(p, r) !== 'reading') return
    if (!j.trainee_id && this.assigning.has(j.student_label)) return
    const blank = hasBlanks(p)
    if (blank && !blankAllowed(p, r, !!j.trainee_id)) {
      reopenBlanks(p)
      return this.enqueue([j])
    }
    const index = await this.indexFor(j.trainee_id)
    const built = await bindImport(
      prescriptions(p, r),
      r.exercises,
      index,
      r.start,
      (input) => {
        this.check()
        // Even without an answer the exercise may exist now. Look before creating it again.
        return this.api.exercise(input).finally(this.catalogChanged)
      },
      () => {
        this.check()
        return this.api.tempo()
      },
      this.created,
    )
    const entries = await this.split(j, p, built)
    this.check()
    if (stale()) return
    if (blank) entries[0].part = p
    j.prepared = [...(j.prepared ?? []), ...entries]
    j.parts = j.parts!.filter((x) => x !== p)
    for (const entry of entries) await this.send(j, entry)
  }
  // Cut the finished calendar, so the plans are adjacent whatever was empty or skipped.
  private async split(j: Job, p: Part, built: Awaited<ReturnType<typeof bindImport>>): Promise<Prepared[]> {
    let offset = 0
    const plans = splitWeeks(built.weeks.length).flatMap((length) => {
      const from = offset
      offset += length
      const weeks = built.weeks.slice(from, offset)
      return weeks.some((w) => w.days.some((d) => d.rows.length)) ? [{ from, weeks }] : []
    })
    return Promise.all(
      plans.map(async ({ from, weeks: source }, i) => {
        const weeks = withRowKeys(source.map((w, n) => ({ ...w, num: n + 1, num2: String(n + 1).padStart(2, '0') })))
        const id = derivedId(p.id, i)
        const start_date = shiftISODate(built.startDate, 7 * from)
        const mirror = createDraftMirror(id, { weeks, planStartDate: start_date, weeksCount: weeks.length })
        const body: ImportBody = {
          start_date,
          plan_weeks: weeks.length,
          content_hash: await signature(weeks, importBatchDays(weeks)),
          client_key: id,
          name: splitName(p.name, i, plans.length),
          student_label: j.student_label,
          trainee_id: j.trainee_id,
          date_estimated: !!p.schedule?.estimated,
          content: { upsert_days: importBatchDays(keepPrescriptions(weeks)) },
          review: { version: mirror.version, content_hash: mirror.contentHash, content: mirror.content },
        }
        if (new Blob([JSON.stringify(body)]).size > 2 * 1024 * 1024) throw new Error('PAYLOAD_TOO_LARGE')
        return { body, force: p.force && plans.length === 1, split: plans.length > 1 }
      }),
    )
  }
  // Every save goes through here: first tries, retries, forced copies and resumed ones.
  private async send(j: Job, entry: Prepared) {
    const body = entry.body,
      key = body.client_key
    if (!j.prepared?.includes(entry) || this.paused.has(key) || this.paused.has(j.id)) return
    if (!j.trainee_id && this.assigning.has(j.student_label)) return
    const same = (other: Job) => ownerKey(other) === ownerKey(j)
    if (this.jobs.some((other) => same(other) && other.prepared?.some((x) => x !== entry && x.sending))) return
    if (!entry.force && !entry.sending) {
      const duplicate = duplicateOf(
        body,
        this.items.filter((i) => ownerKey(i) === ownerKey(j) && i.client_key !== key),
      )
      if (duplicate) {
        entry.duplicate = { name: duplicate.name, client_key: duplicate.client_key }
        return
      }
    }
    const ended = !!entry.part && !canLeaveBlank(!!j.trainee_id, body.start_date, body.plan_weeks)
    if (ended && !entry.sending) return this.reopen(j, entry)
    body.trainee_id = j.trainee_id
    const resumed = entry.sending
    entry.sending = true
    await this.persist(j)
    if (!j.prepared.includes(entry)) return
    await this.saveOrder(key, j.order, { order: j.order, filename: j.filename, fileId: j.id })
    for (let attempt = 0; ; attempt++) {
      this.check()
      if (this.paused.has(key)) return
      try {
        // An earlier try may have saved it while it was a draft. Look, instead of saving it as history.
        const item = ended
          ? (await this.api.list()).find((i) => i.client_key === key)
          : await this.api.post(body)
        this.check()
        if (!item) return this.reopen(j, entry)
        this.items.push(item)
        this.origins.set(key, { order: j.order, filename: j.filename, fileId: j.id })
        j.prepared = j.prepared.filter((x) => x !== entry)
        this.changed(item)
        break
      } catch (e) {
        if (this.stopped) return
        if (refused(e)) {
          entry.error = batchError(e)
          // Login and payment are checked before the key, so they say nothing about an earlier try.
          entry.sending = (resumed || attempt > 0) && [401, 402].includes(e.status)
          break
        }
        // The server may have committed. Keep the same body/key and hold this owner only.
        if (attempt === 0) continue
        setTimeout(() => {
          if (!this.stopped && j.prepared?.includes(entry)) this.enqueue([j])
        }, (e instanceof ApiException && e.retryAfterMs) || 2000)
        return
      }
    }
    if (resumed) this.enqueue(this.jobs.filter(same))
  }
  private reopen(j: Job, entry: Prepared) {
    const part = entry.part!
    part.force = entry.force
    j.prepared = j.prepared!.filter((x) => x !== entry)
    j.parts = [...(j.parts ?? []), part]
    reopenBlanks(part)
    this.enqueue(this.jobs.filter((x) => ownerKey(x) === ownerKey(j)))
  }
  private edit(id: string, change: (p: Part) => void) {
    const j = this.jobs.find(
      (j) => j.id === id || j.parts?.some((p) => p.id === id) || j.prepared?.some((x) => x.body.client_key === id),
    )
    if (!j) return
    const p = j.parts?.find((p) => p.id === id)
    j.error = undefined
    const ready = j.prepared?.find((x) => x.body.client_key === id)
    if (ready) ready.error = undefined
    if (p) {
      p.error = undefined
      change(p)
      invalidate(p)
    }
    void this.persist(j).then(() => this.enqueue([j]))
  }
  weekday(id: string, q: WeekdayQuestion, value?: number) {
    this.edit(id, (p) => {
      p.weekdays = answerWeekday(p.weekdays, q, value)
    })
  }
  answer(id: string, q: ExerciseQuestion, values?: Answer[]) {
    this.edit(id, (p) => {
      p.answers = answerQuestion(p.answers, q, values)
    })
  }
  recover(id: string, q: Recovery, action: RecoveryAction) {
    this.edit(id, (p) => {
      // Weeks are settled before the date is asked. Changing them afterwards moves the plan.
      if (q.reason !== 'days') p.schedule = undefined
      if (typeof action === 'object') p.retries = [...(p.retries ?? []), { indexes: q.indexes, action }]
      else
        for (const i of q.indexes) {
          if (action) p.decisions.set(i, action)
          else p.decisions.delete(i)
        }
    })
  }
  retry = (id: string) => this.edit(id, () => {})
  force = (id: string) => {
    const entry = this.jobs.flatMap((j) => j.prepared ?? []).find((p) => p.body.client_key === id)
    if (!entry?.duplicate) return
    entry.force = true
    entry.duplicate = undefined
    this.retry(id)
  }
  date(group: Group, latest: string, start: string, days: number[]) {
    for (const schedule of backdate(group.dates, latest, start, days))
      this.edit(schedule.id, (p) => {
        p.schedule = schedule
      })
  }
  assign(label: string, id: string) {
    return this.serialize(async () => {
      const target = this.assigning.get(label)
      if (target && target !== id) throw Error('ASSIGN_PENDING')
      const affected = this.jobs.filter((j) => !j.trainee_id && j.student_label === label)
      if (affected.some((j) => j.prepared?.some((p) => p.sending))) throw Error('IMPORT_PENDING')
      if (!target) await this.saveIntent(label, id)
      this.assigning.set(label, id)
      this.check()
      const items = await this.api.assign(label, id).catch(async (e) => {
        this.check()
        if (refused(e)) {
          await this.saveIntent(label, null)
          this.assigning.delete(label)
          // An earlier attempt with an unknown result may have moved the saved plans.
          if (target) this.items = await this.listItems().catch(() => this.items)
          this.emit()
          this.enqueue(affected)
        }
        throw e
      })
      this.check()
      for (const j of affected) j.trainee_id = id
      const saved = await Promise.all(affected.map((j) => this.persist(j)))
      if (target) this.items = await this.listItems()
      this.check()
      // Idempotent replay can return an empty list even when assignment already succeeded.
      this.items = [...this.items.filter((i) => !items.some((x) => x.id === i.id)), ...items]
      // Replay on the next visit if the new owner was not stored with every job.
      if (saved.every(Boolean)) await this.saveIntent(label, null)
      this.assigning.delete(label)
      if (!this.assigning.size) this.error = ''
      this.emit()
      this.enqueue(affected)
      return items.length
    })
  }
  forgetPlan(id: string) {
    for (const item of this.items) if (item.plan_id === id) void this.saveOrder(item.client_key, null)
    this.items = this.items.filter((i) => i.plan_id !== id)
    this.emit()
  }
  pause(id: string) {
    this.paused.add(id)
    this.emit()
  }
  resume(ids: string[]) {
    for (const id of ids) this.paused.delete(id)
    this.emit()
    this.enqueue(
      this.jobs.filter(
        (j) =>
          ids.includes(j.id) ||
          j.parts?.some((p) => ids.includes(p.id)) ||
          j.prepared?.some((x) => ids.includes(x.body.client_key)),
      ),
    )
  }
  get unsafe() {
    return this.volatile && this.jobs.some(needsProcessing)
  }
  remove(id: string) {
    return this.serialize(async () => {
      const j = this.jobs.find(
        (j) => j.id === id || j.parts?.some((p) => p.id === id) || j.prepared?.some((p) => p.body.client_key === id),
      )
      const keys = j?.id === id ? [id, ...(j.prepared ?? []).map((p) => p.body.client_key)] : [id]
      const remote = await this.api.list()
      for (const key of keys) {
        const item = remote.find((i) => i.client_key === key) ?? this.items.find((i) => i.client_key === key)
        if (item) {
          this.check()
          try {
            await this.api.remove(item.id)
          } catch (e) {
            if (!(e instanceof ApiException && e.status === 404)) throw e
          }
          this.items = this.items.filter((x) => x.client_key !== key)
          this.changed(item, true)
        }
        await this.saveOrder(key, null)
      }
      this.paused.delete(id)
      if (j) {
        j.prepared = j.id === id ? [] : j.prepared?.filter((p) => p.body.client_key !== id)
        j.parts = j.id === id ? [] : (j.parts?.filter((p) => p.id !== id) ?? [])
        await this.persist(j)
        this.enqueue(this.jobs.filter((x) => ownerKey(x) === ownerKey(j)))
      }
      this.emit()
    })
  }
}
