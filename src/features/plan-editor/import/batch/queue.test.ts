import { expect, it, onTestFinished, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import * as batch from '../../../../api/batchImports'
import * as exercises from '../../../../api/exercises'
import * as imports from '../../../../api/planImports'
import * as tempo from '../../../../api/tempo'
import { S } from '../../../../i18n/strings'
import * as browser from './browser'
import { useBatch } from './session'
import { BatchQuestions } from './BatchQuestions'
import { ApiException } from '../../../../api/client'
import type { ExerciseResponse } from '../../../../api/types'
import { overviewRows } from './model'
import { ExerciseIndex } from '../../exerciseIndex'
import { BatchQueue, type BatchApi, type Job } from './queue'
import { mapExercise } from '../../mapping'
import { shorthand } from '../../prescriptionShorthand'
import { isBoundNoSets } from '../../types'
import { buildWeeks } from '../index'
import { keepPrescriptions } from './plan'

function fixture() {
  const local = new Map<string, Job>()
  const orders = new Map<string, number | import('./groups').Origin>()
  const assignments = new Map<string, string>()
  const store = {
    intents: async () => new Map(assignments),
    setIntent: async (label: string, id: string | null) => {
      if (id) assignments.set(label, id)
      else assignments.delete(label)
    },
    orders: async () => new Map(orders),
    setOrder: async (key: string, order: number | null, origin?: import('./groups').Origin) => {
      if (order === null) orders.delete(key)
      else orders.set(key, origin ?? order)
    },
    list: async () => structuredClone([...local.values()]),
    save: async (j: Job) => {
      local.set(j.id, structuredClone(j))
    },
    remove: async (id: string) => {
      local.delete(id)
    },
  }
  const requests: Parameters<BatchApi['post']>[0][] = []
  const catalog: ExerciseResponse[] = []
  const api: BatchApi = {
    parse: async () => [{ name: 'A', cells: [[1, 1, 'test']] }],
    list: async () => [],
    outline: async () => ({
      import_id: 'i',
      sheet: 'A',
      header_region: null,
      truncated_rows: 0,
      weeks: [{ index: 0, label: 'A', start_date: null, training_days: 1, region: { r1: 1, c1: 1, r2: 1, c2: 1 } }],
    }),
    read: async () => ({
      weeks: [
        {
          index: 0,
          start_date: '2026-12-28',
          days: [
            {
              day_index: 1,
              weekday: 0,
              rest: false,
              exercises: [
                {
                  name: '甲动作',
                  sets: 2,
                  reps: '3',
                  note: '',
                  source_cells: [],
                  flags: ['inferred'],
                  family_guess: null,
                  intensity_kind: null,
                  intensity_values: [],
                  weight_values: ['50', '50'],
                },
              ],
            },
          ],
        },
      ],
    }),
    post: async (body) => {
      requests.push(body)
      return {
        ...body,
        id: body.client_key,
        ended: false,
        trainee_id: null,
        plan_id: null,
        created_at: new Date().toISOString(),
        assigned_at: null,
      }
    },
    exercise: vi.fn(async ({ name }) => {
      const exercise = { id: 'e' + catalog.length, name, equipment: [] } as unknown as ExerciseResponse
      catalog.push(exercise)
      return exercise
    }),
    tempo: async () => [],
    assign: async () => [],
    remove: async () => {},
  }
  const start = async () => {
    const queue = new BatchQueue(api, store, () => new ExerciseIndex([...catalog]))
    await queue.start()
    return queue
  }
  return { local, requests, api, start, store, catalog }
}
const pick = (n: number | string, label = String(n)) => ({
  file: new File(['a'], n + '.xlsx'),
  student_label: label,
  trainee_id: null,
})
it('runs two files, retries throttling, serializes custom exercises and sends both tree and review', async () => {
  const { api, start, requests } = fixture()
  let active = 0,
    peak = 0,
    calls = 0
  const outline = api.outline
  api.outline = async (...args) => {
    if (++calls === 3) throw new ApiException(429, 'RATE_LIMITED', {}, 0)
    peak = Math.max(peak, ++active)
    const result = await outline(...args)
    active--
    return result
  }
  const q = await start()
  await q.add([pick(1), pick(2), pick(3)])
  await vi.waitFor(() => expect(requests.length).toBe(3))
  expect(peak).toBe(2)
  expect(api.exercise).toHaveBeenCalledTimes(1)
  expect(requests[0].content.upsert_days[0].exercises[0].sets).toHaveLength(2)
  expect(requests[0].review?.content.weeks[0].days[0].rows[0].importDoubts).toEqual(['inferred'])
})
it('resumes a lost response using the same key, without reading twice and prunes storage', async () => {
  const { api, start, requests, local } = fixture()
  const post = api.post
  api.read = vi.fn(api.read)
  api.post = async (b) => {
    requests.push(b)
    return new Promise(() => {})
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  q.stop()
  api.post = post
  await start()
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(api.read).toHaveBeenCalledTimes(1)
  expect(requests[1].client_key).toBe(requests[0].client_key)
  expect(local.size).toBe(0)
})
it('does not race equal plans for the same name, allows explicit override', async () => {
  const { start, requests } = fixture()
  const q = await start()
  await q.add([pick(2, '甲'), pick(1, '甲')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  expect(requests).toHaveLength(1)
  q.force(q.groups[0].rows.find((r) => r.state === 'duplicate')!.id)
  await vi.waitFor(() => expect(requests).toHaveLength(2))
})

it('assigns an unfinished name and submits a single date answer across both files', async () => {
  const { api, start, requests } = fixture()
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) if (!('error' in w)) w.start_date = null
    return result
  }
  const q = await start()
  await q.add([pick('周期10', '甲'), pick('周期2', '甲')])
  await vi.waitFor(() => expect(q.groups[0]?.dates).toHaveLength(2))
  expect(q.groups[0].pending).toBe(1)
  await q.assign('甲', 'bound')
  const group = q.groups[0]
  q.date(group, group.dates.at(-1)!.id, '2026-12-27', [0])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((b) => [b.name, b.start_date, b.date_estimated, b.trainee_id]).sort()).toEqual([
    ['周期10', '2026-12-28', false, 'bound'],
    ['周期2', '2026-12-21', true, 'bound'],
  ])
})

it('preserves the order of all 14 prescriptions across the two posted items', async () => {
  const { api, start, requests } = fixture()
  const outline = api.outline,
    read = api.read
  api.outline = async (...args) => {
    const o = await outline(...args)
    o.weeks = Array.from({ length: 14 }, (_, index) => ({ ...o.weeks[0], index }))
    return o
  }
  api.read = async (id, body) => {
    const {
      weeks: [week],
    } = await read(id, body)
    if ('error' in week) throw Error()
    return {
      weeks: body.weeks.map(({ index }) => ({
        ...week,
        index,
        start_date: new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10),
        days: [
          {
            ...week.days[0],
            exercises: [{ ...week.days[0].exercises[0], weight_values: [String(50 + index), String(50 + index)] }],
          },
        ],
      })),
    }
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((b) => b.plan_weeks)).toEqual([7, 7])
  expect(requests.flatMap((b) => b.review!.content.weeks.map((w) => w.days[0].rows[0].boxes[0].val))).toEqual(
    Array.from({ length: 14 }, (_, i) => String(i + 50)),
  )
})

it('resolves a missing weekday before asking for one start date and retains that answer on reload', async () => {
  const { api, start, requests } = fixture()
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks)
      if (!('error' in w)) {
        w.start_date = null
        w.days.push({ ...w.days[0], day_index: 2, weekday: null })
      }
    return result
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('questions'))
  const row = q.groups[0].rows[0]
  q.weekday(row.id, row.detail!.weekday.questions[0], 3)
  await vi.waitFor(() => expect(q.groups[0].dates[0]?.days).toEqual([0, 3]))
  q.stop()
  const resumed = await start()
  await vi.waitFor(() => expect(resumed.groups[0].dates[0]?.days).toEqual([0, 3]))
  resumed.date(resumed.groups[0], row.id, '2026-12-28', [0, 3])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].content.upsert_days.map((d) => d.day_of_week)).toEqual([1, 4])
})

it('does not submit a file removed while its outline was in flight', async () => {
  const { api, start, requests, local } = fixture()
  const outline = api.outline
  let resume!: () => void
  const pending = new Promise<void>((resolve) => {
    resume = resolve
  })
  api.outline = vi.fn(async (...args: Parameters<BatchApi['outline']>) => {
    await pending
    return outline(...args)
  })
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(api.outline).toHaveBeenCalled())
  const id = q.groups[0].rows[0].id
  q.pause(id)
  resume()
  await vi.waitFor(() => expect([...local.values()][0]?.parts).toHaveLength(1))
  await q.remove(id)
  expect(local.size).toBe(0)
  expect(requests).toHaveLength(0)
})

it('finishes 30 files despite transient errors, and keeps failed work when storage is unavailable', async () => {
  const { api, store, start, requests } = fixture()
  store.save = async () => {
    throw Error('quota')
  }
  const outline = api.outline
  let offline = true
  api.outline = async (...args) => {
    if (offline) throw new ApiException(503, 'SERVICE_UNAVAILABLE')
    return outline(...args)
  }
  const q = await start()
  await q.add([pick(0)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('failed'))
  expect(q.unsafe).toBe(true)
  offline = false
  q.retry(q.groups[0].rows[0].id)
  await q.add(Array.from({ length: 29 }, (_, i) => pick(i + 1)))
  await vi.waitFor(() => expect(requests).toHaveLength(30), { timeout: 10000 })
  expect(new Set(requests.map((b) => b.client_key)).size).toBe(30)
  expect(q.unsafe).toBe(false)
})
it('recognizes a previous item as a duplicate and keeps changed prescriptions with an overlap', async () => {
  const { api, start, requests } = fixture()
  const post = api.post
  const stored: Awaited<ReturnType<typeof api.list>> = []
  api.post = async (b) => {
    const result = await post(b)
    stored.push(result)
    return result
  }
  api.list = async () => [...stored]
  const original = await start()
  await original.add([pick('周期1', '甲')])
  await vi.waitFor(() => expect(stored).toHaveLength(1))
  original.stop()
  const q = await start()
  await q.add([pick('周期2', '甲')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) if (!('error' in w)) w.days[0].exercises[0].weight_values = ['50', '55']
    return result
  }
  await q.add([pick('周期3', '甲')])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(q.groups[0].rows.find((r) => r.name === '周期3')?.overlap).toBe('周期1')
})

it('removes expired work on startup', async () => {
  const { api, start, local, store } = fixture()
  await store.save({ ...pick(1), id: 'old', fileId: 'old', filename: 'old.xls', order: Date.now() - 31 * 86400000 })
  api.outline = vi.fn(api.outline)
  const q = await start()
  expect(q.groups).toHaveLength(0)
  expect(local.size).toBe(0)
  expect(api.outline).not.toHaveBeenCalled()
})

it('groups five files with an overlap, a duplicate and one shared date question', async () => {
  const { api, start, requests } = fixture()
  api.parse = async (file) => [{ name: file.name, cells: [[1, 1, 'x']] }]
  const outline = api.outline,
    read = api.read
  api.outline = async (sheets, id) => ({ ...(await outline(sheets, id)), import_id: sheets[0].name })
  api.read = async (id, body) => {
    const result = await read(id, body)
    for (const w of result.weeks)
      if (!('error' in w)) {
        if (id === '周期2.xlsx') w.days[0].exercises[0].weight_values = ['55', '55']
        if (['周期4.xlsx', '周期5.xlsx'].includes(id)) w.start_date = null
      }
    return result
  }
  const q = await start()
  await q.add([5, 3, 2, 4, 1].map((n) => pick('周期' + n, 'A')))
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(2))
  const [group] = q.groups
  expect(q.groups).toHaveLength(1)
  expect(group.dates.map((d) => d.name)).toEqual(['周期4', '周期5'])
  q.date(group, group.dates[1].id, '2026-12-21', [0])
  await vi.waitFor(() => expect(requests).toHaveLength(4))
  const rows = q.groups[0].rows
  expect(rows.map((r) => r.start)).toEqual(['2026-12-14', '2026-12-21', ...Array(3).fill('2026-12-28')])
  expect(rows.filter((r) => r.state === 'duplicate')).toHaveLength(1)
  expect(rows.filter((r) => r.overlap)).toHaveLength(2)
})

it('assigns two labels to one student without dropping or copying plans', async () => {
  const { api, start, requests } = fixture()
  const post = api.post
  const stored: Awaited<ReturnType<typeof api.list>> = []
  api.post = async (b) => {
    const item = await post(b)
    stored.push(item)
    return item
  }
  api.assign = async (label, id) =>
    stored.filter((i) => i.student_label === label).map((i) => ({ ...i, trainee_id: id, plan_id: i.id }))
  const q = await start()
  await q.add([pick(1, 'A'), pick(2, 'B')])
  await vi.waitFor(() => expect(stored).toHaveLength(2))
  expect(await q.assign('A', 'student')).toBe(1)
  expect(await q.assign('B', 'student')).toBe(1)
  expect(q.groups).toHaveLength(1)
  expect(q.groups[0].unbound).toBe(false)
  expect(q.groups[0].rows.map((r) => r.id).sort()).toEqual(requests.map((r) => r.client_key).sort())
})

it('posts the remaining title or block label for a file named after its owner', async () => {
  const { start, requests } = fixture()
  const q = await start()
  await q.add(
    ['甲', '乙-全年'].map((name) => ({
      file: new File(['x'], name + '.xlsx'),
      student_label: name[0],
      trainee_id: null,
    })),
  )
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.name).sort()).toEqual(['A', '全年'])
})

it('counts cycles only, keeping unreadable files in unfinished work even alongside a plan', async () => {
  const { api, start } = fixture()
  const parse = api.parse
  api.parse = (file) => (file.name === '3.xlsx' ? parse(file) : Promise.resolve([]))
  const q = await start()
  await q.add([pick(1, 'A'), pick(2, 'B'), pick(3, 'B')])
  await vi.waitFor(() =>
    expect(
      q.groups
        .flatMap((g) => g.rows)
        .map((r) => r.state)
        .sort(),
    ).toEqual(['draft', 'failed', 'failed']),
  )
  expect(q.groups.map((g) => [g.total, g.pending])).toEqual([
    [0, 1],
    [1, 1],
  ])
})

it('keeps the initial card order through a partial restart and out-of-order completion', async () => {
  const { api, start, local } = fixture()
  const parse = api.parse,
    post = api.post
  const items: Awaited<ReturnType<typeof api.list>> = []
  api.list = async () => [...items].reverse()
  api.parse = (file) => (file.name === '2.xlsx' ? Promise.resolve([]) : parse(file))
  api.post = async (body) => {
    const item = await post(body)
    item.created_at = new Date(Date.now() + (body.student_label === 'Z' ? 3000 : 2000)).toISOString()
    items.push(item)
    return item
  }
  const q = await start()
  const names = (queue: BatchQueue) => queue.groups.map((g) => g.student_label)
  await q.add([pick(1, 'Z'), pick(2, 'B'), pick(3, 'A')])
  await vi.waitFor(() => expect(local.size).toBe(1))
  expect(names(q)).toEqual(['Z', 'B', 'A'])
  q.stop()
  const reopened = await start()
  expect(names(reopened)).toEqual(['Z', 'B', 'A'])
  api.parse = parse
  reopened.retry(reopened.groups[1].rows[0].id)
  await vi.waitFor(() => expect(local.size).toBe(0))
  expect(names(reopened)).toEqual(['Z', 'B', 'A'])
  reopened.stop()
  expect(names(await start())).toEqual(['Z', 'B', 'A'])
})

it('strips the matched nickname while submitting the confirmed alias', async () => {
  const { start, requests } = fixture()
  const q = await start()
  await q.add([{ file: new File(['x'], '甲乙-全年.xlsx'), trainee_id: 's', student_label: '甲', nickname: '甲乙' }])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ student_label: '甲', name: '全年' })
})

it.each(['failed', 'empty'])('keeps an outline with %s weeks only in unfinished work', async (state) => {
  const { api, start } = fixture()
  api.read = async () => {
    if (state === 'failed') throw new ApiException(503, 'SERVICE_UNAVAILABLE')
    return { weeks: [{ index: 0, start_date: null, days: [] }] }
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe(state))
  expect(q.groups[0]).toMatchObject({ pending: 1, total: 0 })
})

it('expires the local order of an abandoned submission with its raw job', async () => {
  const { api, start, local, store } = fixture()
  api.post = async () => {
    throw new ApiException(422, 'invalid_exercise')
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('failed'))
  q.stop()
  const [job] = local.values()
  await store.save({ ...job, order: Date.now() - 31 * 86400000 })
  await start()
  expect((await store.orders()).size).toBe(0)
})

it('finishes a duplicate without adding a plan or an overview task until explicitly imported', async () => {
  const { start, requests, store } = fixture()
  store.save = async () => {
    throw Error('quota')
  }
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  expect(requests).toHaveLength(1)
  expect(q.groups[0]).toMatchObject({ pending: 0, total: 1 })
  expect(overviewRows(q.groups)).toEqual({ unfinished: [], unbound: [{ key: 'name:甲', count: 1 }] })
  expect(q.unsafe).toBe(false)
  q.force(q.groups[0].rows.find((r) => r.state === 'duplicate')!.id)
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(q.groups[0]).toMatchObject({ pending: 0, total: 2 })
})

it('restores the handled duplicate without having to read its file again', async () => {
  const { start, api, requests } = fixture()
  const stored: Awaited<ReturnType<typeof api.list>> = []
  const post = api.post
  api.post = async (body) => {
    const item = await post(body)
    stored.push(item)
    return item
  }
  api.list = async () => [...stored]
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  q.stop()
  api.parse = vi.fn(api.parse)
  const reopened = await start()
  const group = reopened.groups[0]
  expect(group).toMatchObject({ pending: 0, total: 1 })
  const duplicate = group.rows.find((r) => r.state === 'duplicate')
  expect(duplicate).toMatchObject({ start: stored[0].start_date, weeks: stored[0].plan_weeks })
  expect(api.parse).not.toHaveBeenCalled()
  reopened.force(duplicate!.id)
  await vi.waitFor(() => expect(requests).toHaveLength(2))
})

it('posts a block label for generic titles and leaves a meaningful numbered title intact', async () => {
  const { start, requests } = fixture()
  const q = await start()
  await q.add(
    ['计划', '2026备赛训练计划'].map((title, i) => ({
      file: new File(['x'], '学员' + i + ' ' + title + '.xlsx'),
      student_label: '学员' + i,
      trainee_id: null,
    })),
  )
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.name).sort()).toEqual(['2026备赛训练计划', 'A'])
})

it('counts the extra copy only after the optional import succeeds', async () => {
  const { start, api } = fixture()
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  const id = q.groups[0].rows.find((r) => r.state === 'duplicate')!.id
  const post = api.post
  api.post = async () => {
    throw new ApiException(422, 'invalid_exercise')
  }
  q.force(id)
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'failed')).toBe(true))
  expect(q.groups[0]).toMatchObject({ pending: 1, total: 1 })
  api.post = post
  q.retry(id)
  await vi.waitFor(() => expect(q.groups[0]).toMatchObject({ pending: 0, total: 2 }))
})

it('binds and fingerprints pause deadlifts for the target, even after switching from conventional A to sumo B', async () => {
  const { api, store, requests } = fixture()
  const catalog = [
    { id: 'c', name: '传统暂停硬拉' },
    { id: 's', name: '相扑暂停硬拉' },
  ] as ExerciseResponse[]
  let viewing = 'A'
  const read = api.read
  api.read = async (...args) => {
    viewing = 'B'
    const response = await read(...args)
    for (const w of response.weeks) if (!('error' in w)) w.days[0].exercises[0].name = '暂停硬拉'
    return response
  }
  const q = new BatchQueue(
    api,
    store,
    (target: string | null = viewing) =>
      new ExerciseIndex(catalog, { deadliftStyle: target === 'B' ? 'sumo' : 'conventional' }),
  )
  await q.start()
  await q.add([{ ...pick(1), trainee_id: 'A' }, { ...pick(2), trainee_id: 'B' }, pick(3)])
  await vi.waitFor(() => expect(requests).toHaveLength(3))
  const forStudent = (id: string | null) => requests.find((r) => r.trainee_id === id)!
  expect(['A', 'B', null].map((id) => forStudent(id).content.upsert_days[0].exercises[0].exercise_id)).toEqual([
    'c',
    's',
    'c',
  ])
  expect(forStudent('A').content_hash).toBe(forStudent(null).content_hash)
  expect(forStudent('A').content_hash).not.toBe(forStudent('B').content_hash)
})

// Exercise the real session's student lookup through queue submissions and retries.
async function onboardingQueue() {
  const { api, store, requests, catalog } = fixture()
  catalog.push(...([
    { id: 'c', name: '传统暂停硬拉' },
    { id: 's', name: '相扑暂停硬拉' },
  ] as ExerciseResponse[]))
  const host = document.createElement('div')
  const root = createRoot(host)
  vi.stubGlobal('localStorage', { getItem: () => null })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  onTestFinished(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  vi.spyOn(batch, 'batchStatus').mockResolvedValue({ enabled: true, daily_limit: 60, remaining_today: 60 })
  vi.spyOn(batch, 'listItems').mockImplementation(api.list)
  vi.spyOn(batch, 'postItem').mockImplementation(async (body) => ({
    ...(await api.post(body)),
    trainee_id: body.trainee_id,
  }))
  vi.spyOn(batch, 'batchOutline').mockImplementation(api.outline)
  vi.spyOn(batch, 'deleteItem').mockImplementation((id) => api.remove(id))
  vi.spyOn(batch, 'assignItems').mockImplementation(async (...args) => ({ items: await api.assign(...args), plans: [] }))
  vi.spyOn(exercises, 'createCustomExercise').mockImplementation((input) => api.exercise(input))
  vi.spyOn(browser, 'browserStore').mockReturnValue(store)
  vi.spyOn(browser, 'parse').mockImplementation(api.parse)
  vi.spyOn(exercises, 'listExercises').mockImplementation(async () => [...catalog])
  vi.spyOn(imports, 'recognizeImportWeeks').mockImplementation(async (...args) => {
    const result = await api.read(...args)
    for (const w of result.weeks) if (!('error' in w)) w.days[0].exercises[0].name = '暂停硬拉'
    return result
  })
  vi.spyOn(tempo, 'getTempoPhases').mockImplementation(api.tempo)
  const profile = vi.spyOn(globalThis, 'fetch')
  const index = new ExerciseIndex(catalog, { deadliftStyle: 'sumo' })
  const reloaded = vi.fn()
  let queue!: BatchQueue
  let session!: NonNullable<ReturnType<typeof useBatch>>
  function Session({ library = catalog }: { library?: ExerciseResponse[] }) {
    const current = useBatch({
      exercises: library,
      coach: 'coach',
      index,
      students: [],
      plans: {},
      probe: true,
      deferProbe: false,
      onBoard: true,
      board: async () => true,
      blocked: () => false,
      refresh: vi.fn(async () => {}),
      created: vi.fn(),
      reloaded,
      onClose: vi.fn(),
    })
    if (current) session = current
    if (current?.queue) queue = current.queue
    return createElement('div', null, current?.toast)
  }
  const render = (library?: ExerciseResponse[]) => act(async () => root.render(createElement(Session, { library })))
  await render()
  const add = (n: number) => act(async () => queue.add([{ ...pick(n), trainee_id: 'new' }]))
  return { api, queue, profile, requests, add, catalog, render, host, reloaded, session: () => session }
}

it('imports with the cached default when the bound student has no onboarding record', async () => {
  const { profile, requests, add, queue } = await onboardingQueue()
  profile.mockImplementation(async () => Response.json({ error: 'ONBOARDING_NOT_FOUND' }, { status: 404 }))
  await add(1)
  expect(requests[0]?.content.upsert_days[0].exercises[0].exercise_id).toBe('c')
  await add(2)
  // Asked again with each reload of the library, never remembered as missing.
  expect(profile).toHaveBeenCalledTimes(2)
  expect(profile.mock.calls[0][0]).toMatch(/\/students\/new\/onboarding$/)
  expect(queue.groups[0].rows.map((r) => r.state)).toContain('duplicate')
})

it.each([503, 429, 'offline'] as const)(
  'retries onboarding after %s and resolves the recovered sumo preference',
  async (failure) => {
    const { profile, requests, add } = await onboardingQueue()
    vi.useFakeTimers()
    if (failure === 'offline') profile.mockRejectedValueOnce(new TypeError('offline'))
    else profile.mockResolvedValueOnce(Response.json({ error: 'SERVICE_UNAVAILABLE' }, { status: failure }))
    profile.mockResolvedValue(Response.json({ deadlift_style: 'sumo' }))
    await add(1)
    expect(requests).toHaveLength(0)
    await act(async () => {
      await vi.advanceTimersToNextTimerAsync()
    })
    expect(profile).toHaveBeenCalledTimes(2)
    expect(requests[0]?.content.upsert_days[0].exercises[0].exercise_id).toBe('s')
  },
)

it('keeps unrelated 404s retryable and recovers a failed row with missing onboarding', async () => {
  const { queue, profile, requests, add } = await onboardingQueue()
  profile
    .mockResolvedValueOnce(Response.json({ error: 'TRAINEE_NOT_FOUND' }, { status: 404 }))
    .mockResolvedValue(Response.json({ error: 'ONBOARDING_NOT_FOUND' }, { status: 404 }))
  await add(1)
  const row = queue.groups[0].rows[0]
  expect(row.state).toBe('failed')
  expect(requests).toHaveLength(0)
  await act(async () => queue.retry(row.id))
  expect(requests[0]?.content.upsert_days[0].exercises[0].exercise_id).toBe('c')
})

it('keeps the same SHA-256 fingerprint without SubtleCrypto', async () => {
  const { start, requests } = fixture()
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const crypto = globalThis.crypto
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  try {
    await q.add([pick(2)])
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1].content_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(requests[1].content_hash).toBe(requests[0].content_hash)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('honors later outline dates and leaves a real calendar gap', async () => {
  const { api, start, requests } = fixture()
  const outline = api.outline,
    read = api.read
  api.outline = async (...args) => {
    const o = await outline(...args)
    o.weeks = ['2026-01-05', '2026-01-19', null].map((start_date, index) => ({ ...o.weeks[0], index, start_date }))
    return o
  }
  api.read = async (...args) => {
    const [week] = (await read(...args)).weeks
    if ('error' in week) throw Error()
    return {
      weeks: [
        { ...week, start_date: '2026-01-05' },
        { ...week, index: 1, start_date: null },
        { ...week, index: 2, start_date: null },
      ],
    }
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].plan_weeks).toBe(4)
  expect(requests[0].content.upsert_days.filter((d) => d.exercises.length).map((d) => d.week_number)).toEqual([1, 3, 4])
})

it('journals assignment before the call and recovers the target on restart after a lost response', async () => {
  const { api, store, start, requests } = fixture()
  const read = api.read
  api.read = async (...args) => {
    const r = await read(...args)
    for (const w of r.weeks) if (!('error' in w)) w.start_date = null
    return r
  }
  const q = await start()
  await q.add([pick(1, 'A')])
  await vi.waitFor(() => expect(q.groups[0].dates.length).toBe(1))
  let seen: string | undefined
  api.assign = async () => {
    seen = (await store.intents()).get('A')
    throw TypeError('lost')
  }
  await expect(q.assign('A', 's')).rejects.toThrow()
  q.stop()
  expect(seen).toBe('s')
  api.assign = vi.fn(async () => [])
  const next = await start()
  expect(api.assign).toHaveBeenCalledWith('A', 's')
  expect((await store.intents()).size).toBe(0)
  await vi.waitFor(() => expect(next.groups[0].dates.length).toBe(1))
  next.date(next.groups[0], next.groups[0].dates[0].id, '2026-01-05', [0])
  await vi.waitFor(() => expect(requests[0]?.trainee_id).toBe('s'))
})

it('confirms an ambiguous POST with the same key before comparing the next identical cycle', async () => {
  const { api, start, requests } = fixture()
  const post = api.post
  api.post = async (b) => {
    const item = await post(b)
    if (requests.length === 1) throw new ApiException(503, 'lost')
    return item
  }
  const q = await start()
  await q.add([pick(1, 'A'), pick(2, 'A')])
  await vi.waitFor(() => expect(requests.length).toBe(2))
  expect(requests[1]).toEqual(requests[0])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
})
it('checks the server key on removal even after a lost POST', async () => {
  const { api, start, requests } = fixture()
  const post = api.post
  const stored: Awaited<ReturnType<typeof api.list>> = []
  api.post = async (b) => {
    if (!stored.length) stored.push(await post(b))
    throw TypeError('offline')
  }
  api.list = async () => [...stored]
  api.remove = vi.fn(async () => {})
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const key = requests[0].client_key
  q.pause(key)
  await q.remove(key)
  expect(api.remove).toHaveBeenCalledWith(stored[0].id)
  expect(q.groups).toHaveLength(0)
  q.stop()
})
it('keeps only the prepared copy when the whole file is a duplicate', async () => {
  const { start, local } = fixture()
  const q = await start()
  await q.add([pick(1, 'A'), pick(2, 'A')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'duplicate')).toBe(true))
  const [job] = local.values()
  expect(job.file).toBeUndefined()
  expect(job.outline).toBeUndefined()
  expect(JSON.stringify(job)).not.toContain('"results"')
  expect(JSON.stringify(job)).toContain('upsert_days')
})
it('never queues a file larger than 10 MB', async () => {
  const { start, store, api } = fixture()
  store.save = vi.fn(store.save)
  api.parse = vi.fn(api.parse)
  const q = await start()
  const big = pick(1)
  Object.defineProperty(big.file, 'size', { value: 10485761 })
  await q.add([big])
  expect(store.save).not.toHaveBeenCalled()
  expect(api.parse).not.toHaveBeenCalled()
})
it.each([false, true])(
  'refreshes an expired id once and keeps the weeks already read (outline changed=%s)',
  async (changed) => {
    const { api, start, requests } = fixture()
    const outline = api.outline,
      read = api.read
    let attempt = 0
    api.outline = async (...args) => {
      const o = await outline(...args)
      o.import_id = String(++attempt)
      o.weeks = Array.from({ length: 5 }, (_, index) => ({
        ...o.weeks[0],
        index,
        region: { ...o.weeks[0].region, r2: changed ? attempt : 1 },
      }))
      return o
    }
    const calls: string[] = []
    api.read = async (id, body) => {
      calls.push(id + ':' + body.weeks[0].index)
      if (id === '1' && body.weeks[0].index === 4) throw new ApiException(404, 'IMPORT_NOT_FOUND')
      const w = (await read(id, body)).weeks[0]
      return {
        weeks: body.weeks.map(({ index }) => ({
          ...w,
          index,
          start_date: new Date(Date.UTC(2026, 0, 5 + index * 7)).toISOString().slice(0, 10),
        })),
      }
    }
    const q = await start()
    await q.add([pick(1)])
    await vi.waitFor(() => expect(q.groups[0].rows[0].state).not.toBe('reading'))
    expect(calls).toEqual(['1:0', '1:4', '2:4'])
    expect(requests).toHaveLength(1)
  },
)

it('restores a completed source filename after reload', async () => {
  const { start, api } = fixture()
  const post = api.post,
    items: Awaited<ReturnType<typeof api.list>> = []
  api.list = async () => [...items]
  api.post = async (body) => {
    const item = await post(body)
    items.push(item)
    return item
  }
  const q = await start()
  await q.add([pick('周期1')])
  await vi.waitFor(() => expect(items.length).toBe(1))
  q.stop()
  expect((await start()).groups[0].rows[0].filename).toBe('周期1.xlsx')
})

it('recounts visible pending work during the undo window', async () => {
  const { api, start } = fixture()
  const parse = api.parse
  api.parse = (f) => (f.name === '2.xlsx' ? Promise.resolve([]) : parse(f))
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲')])
  await vi.waitFor(() => expect(q.groups[0]).toMatchObject({ pending: 1, total: 1 }))
  const id = q.groups[0].rows.find((r) => r.state === 'failed')!.id
  q.pause(id)
  expect(q.groups[0]).toMatchObject({ pending: 0, total: 1 })
  q.resume([id])
  expect(q.groups[0].pending).toBe(1)
})

it('reuses the current source region across equivalent redraws', async () => {
  const { api, start } = fixture()
  const read = api.read
  api.read = async (...args) => {
    const r = await read(...args)
    for (const w of r.weeks) if (!('error' in w)) w.start_date = null
    return r
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].dates.length).toBe(1))
  const cells = q.groups[0].rows[0].detail!.cellsFor
  const area = { r1: 1, r2: 1, c1: 1, c2: 1 }
  expect(cells(0, { ...area })).toBe(cells(0, { ...area }))
})

it('keeps an unresolved assignment without blocking the rest of the queue or renewing its retention', async () => {
  const { api, start, store, requests } = fixture()
  await store.setIntent('A', 's')
  store.setIntent = vi.fn(store.setIntent)
  api.assign = async () => {
    throw new ApiException(503, 'SERVICE_UNAVAILABLE')
  }
  const q = await start()
  expect(store.setIntent).not.toHaveBeenCalled()
  expect(q.error).toBeTruthy()
  await q.add([pick(1, 'B')])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
})

it('defers binding pending work until a failed assignment is confirmed', async () => {
  const { api, store, requests } = fixture()
  await store.setIntent('A', 's')
  api.assign = async () => {
    throw new ApiException(503, 'SERVICE_UNAVAILABLE')
  }
  const index = vi.fn((_: string | null) => new ExerciseIndex([]))
  const q = new BatchQueue(api, store, index)
  await q.start()
  await q.add([pick(1, 'A'), pick(2, 'B')])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(index.mock.calls.map(([id]) => id)).toEqual([null])
  api.assign = async () => []
  await q.assign('A', 's')
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(index.mock.calls.map(([id]) => id)).toEqual([null, 's'])
})

it('keeps a retryable row if an expired outline is replaced with an empty one', async () => {
  const { api, start } = fixture()
  const outline = api.outline
  let calls = 0
  api.outline = async (...args) => {
    const result = await outline(...args)
    if (++calls === 2) result.weeks = []
    return result
  }
  api.read = async () => {
    throw new ApiException(404, 'IMPORT_NOT_FOUND')
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(calls).toBe(2))
  expect(q.groups[0]?.rows[0].state).toBe('failed')
})

// Serve one block whose weeks carry the given dates, with one exercise each on Monday.
function weeklySheet(api: BatchApi, dates: (string | null)[], weekday: (index: number) => number | null = () => 0) {
  const outline = api.outline,
    read = api.read
  api.outline = async (...args) => {
    const o = await outline(...args)
    o.weeks = dates.map((start_date, index) => ({ ...o.weeks[0], index, start_date }))
    return o
  }
  api.read = async (id, body) => {
    const [week] = (await read(id, body)).weeks
    if ('error' in week) throw Error()
    return {
      weeks: body.weeks.map(({ index }) => ({
        ...week,
        index,
        start_date: null,
        days: [{ ...week.days[0], weekday: weekday(index), exercises: [{ ...week.days[0].exercises[0], weight_values: [String(50 + index), String(50 + index)] }] }],
      })),
    }
  }
}
const isoWeek = (start: string, n: number) =>
  new Date(Date.parse(start) + n * 7 * 86400000).toISOString().slice(0, 10)
const span = (b: { start_date: string; plan_weeks: number }) => [b.start_date, isoWeek(b.start_date, b.plan_weeks)]
const weights = (bodies: Parameters<BatchApi['post']>[0][]) =>
  bodies.flatMap((b) => b.review!.content.weeks.map((w) => w.days[0].rows[0]?.boxes[0].val ?? ''))

it('binds to the current catalog after a rename, before and during a pass', async () => {
  const { catalog, requests, profile, queue, render, api } = await onboardingQueue()
  profile.mockResolvedValue(Response.json({ deadlift_style: null }))
  const read = vi.mocked(imports.recognizeImportWeeks)
  const plain = read.getMockImplementation()!
  read.mockImplementation(async (...args) => {
    const result = await plain(...args)
    for (const w of result.weeks) if (!('error' in w)) w.days[0].exercises[0].name = 'X'
    return result
  })
  const rename = (from: string, to: string) => {
    catalog.splice(0, catalog.length, { id: from, name: 'Y' + from } as ExerciseResponse, { id: to, name: 'X' } as ExerciseResponse)
  }
  catalog.push({ id: 'old', name: 'X' } as ExerciseResponse)
  rename('old', 'new')
  let resume!: () => void
  api.parse = async (file) => {
    if (file.name === '2.xlsx') await new Promise<void>((resolve) => (resume = resolve))
    return [{ name: 'A', cells: [[1, 1, 'test']] }]
  }
  vi.mocked(browser.parse).mockImplementation(api.parse)
  await act(async () => queue.add([pick(1, 'A'), pick(2, 'B')]))
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  rename('new', 'newer')
  await render([...catalog])
  await act(async () => resume())
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.content.upsert_days[0].exercises[0].exercise_id)).toEqual(['new', 'newer'])
})

it.each([
  ['B', 1],
  ['A', 0],
])('keeps every cycle when an expired outline comes back with only %s', async (_, only) => {
  const { api, start, requests } = fixture()
  const outline = api.outline,
    read = api.read
  let attempt = 0
  api.parse = async () => [{ name: 'A', cells: [[1, 1, 'a'], [2, 1, 'b']] }]
  api.outline = async (...args) => {
    const o = await outline(...args)
    o.import_id = String(++attempt)
    o.blocks = ['A', 'B'].map((label, index) => ({
      id: label,
      label,
      sheets: ['A'],
      header_region_by_sheet: {},
      weeks: [{ ...o.weeks[0], index, start_date: isoWeek('2026-01-05', index), region: { r1: index + 1, r2: index + 1, c1: 1, c2: 1 } }],
    }))
    if (attempt > 1) o.blocks = [{ ...o.blocks[only as number], weeks: [{ ...o.blocks[only as number].weeks[0], index: 0 }] }]
    return o
  }
  api.read = async (id, body) => {
    if (id === '1' && body.weeks[0].cells[0][2] === 'b') throw new ApiException(404, 'IMPORT_NOT_FOUND')
    const [week] = (await read(id, body)).weeks
    return { weeks: body.weeks.map(({ index }) => ({ ...week, index, start_date: null })) }
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.name)).toEqual(['A', 'B'])
  expect(new Set(requests.map((r) => r.client_key)).size).toBe(2)
  await vi.waitFor(() => expect(q.groups[0].rows.map((r) => r.state)).toEqual(['draft', 'draft']))
})

it.each([429, 503, 'offline'] as const)(
  'holds the next identical cycle while confirmation keeps failing with %s',
  async (failure) => {
    const { api, start, requests } = fixture()
    const post = api.post
    const stored = new Map<string, Awaited<ReturnType<typeof post>>>()
    let attempts = 0
    api.post = async (body) => {
      const lost = ++attempts
      if (lost > 1 && lost < 5) throw failure === 'offline' ? TypeError('offline') : new ApiException(failure, 'busy')
      if (!stored.has(body.client_key)) stored.set(body.client_key, await post(body))
      if (lost === 1) throw TypeError('lost')
      return stored.get(body.client_key)!
    }
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const q = await start()
    await q.add([pick(1, 'A'), pick(2, 'A')])
    await vi.waitFor(() => expect(attempts).toBe(2))
    expect(q.groups[0].rows.some((r) => r.state === 'failed')).toBe(false)
    await vi.waitFor(() => expect(q.groups[0].rows.map((r) => r.state).sort()).toEqual(['draft', 'duplicate']), { timeout: 20000 })
    expect(stored.size).toBe(1)
    expect(requests).toHaveLength(1)
  },
)

it('keeps holding the owner when the paywall hides whether the first save landed', async () => {
  const { api, start } = fixture()
  const post = api.post
  const keys = new Set<string>()
  api.post = async (body) => {
    const first = !keys.size
    keys.add(body.client_key)
    if (first) throw TypeError('lost')
    throw new ApiException(402, 'ENTITLEMENT_REQUIRED')
  }
  const q = await start()
  await q.add([pick(1, 'A'), pick(2, 'A')])
  await vi.waitFor(() => expect(q.groups[0].rows.some((r) => r.state === 'failed')).toBe(true))
  await vi.waitFor(() => expect(q.groups[0].rows.every((r) => !r.part)).toBe(true))
  expect(keys.size).toBe(1)
  api.post = post
  q.retry(q.groups[0].rows.find((r) => r.state === 'failed')!.id)
  await vi.waitFor(() => expect(q.groups[0].rows.map((r) => r.state).sort()).toEqual(['draft', 'duplicate']))
})

it.each([
  [403, false],
  [503, true],
] as const)('a %s on assignment keeps the pending target only if its result is unknown (%s)', async (code, kept) => {
  const { api, start, store, requests } = fixture()
  const q = await start()
  await q.add([pick(1, 'A')])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  api.assign = vi.fn(async () => {
    throw new ApiException(code, 'AUTHORIZATION_FORBIDDEN')
  })
  await expect(q.assign('A', 'gone')).rejects.toThrow()
  expect((await store.intents()).size).toBe(Number(kept))
  api.assign = vi.fn(async () => [])
  if (kept) await expect(q.assign('A', 'other')).rejects.toThrow('ASSIGN_PENDING')
  else {
    await q.assign('A', 'other')
    expect(api.assign).toHaveBeenCalledWith('A', 'other')
    await q.add([pick(2, 'A')])
    await vi.waitFor(() => expect(q.groups[0].rows.map((r) => r.state)).toContain('duplicate'))
  }
})

it('drops a refused assignment on restart so the name is usable again', async () => {
  const { api, start, store, requests } = fixture()
  await store.setIntent('A', 'gone')
  api.assign = async () => {
    throw new ApiException(403, 'AUTHORIZATION_FORBIDDEN')
  }
  const q = await start()
  expect((await store.intents()).size).toBe(0)
  await q.add([pick(1, 'A')])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
})

it('assigns saved plans when nothing can be stored locally', async () => {
  const { api, start, store, requests } = fixture()
  const fail = async () => {
    throw Error('blocked')
  }
  Object.assign(store, { list: fail, save: fail, remove: fail, orders: fail, setOrder: fail, intents: fail, setIntent: fail })
  const q = await start()
  await q.add([pick(1, 'A')])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  api.assign = vi.fn(async () => [])
  await q.assign('A', 's')
  expect(api.assign).toHaveBeenCalledWith('A', 's')
  api.assign = vi.fn(async () => [])
  await q.assign('A', 'later')
  expect(api.assign).toHaveBeenCalledWith('A', 'later')
})

it('stops offering undo once deletion starts, whatever else is announced', async () => {
  const { queue, session, host, profile } = await onboardingQueue()
  profile.mockResolvedValue(Response.json({ deadlift_style: null }))
  await act(async () => queue.add([pick(1, 'A'), pick(2, 'B')]))
  await vi.waitFor(() => expect(queue.groups.map((g) => g.total)).toEqual([1, 1]))
  vi.useFakeTimers()
  const remove = vi.mocked(batch.deleteItem)
  let list!: () => void
  const [item] = queue.groups[0].rows.map((r) => r.item!)
  vi.mocked(batch.listItems).mockImplementation(() => new Promise((resolve) => (list = () => resolve([item]))))
  await act(async () => session().remove(item.client_key))
  expect(host.querySelector('button')?.textContent).toBe(S.batch.undo)
  await act(async () => vi.advanceTimersByTimeAsync(3000))
  await act(async () => session().assign(queue.groups[0], { id: 's', display_name: 'S' }))
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(host.textContent).not.toContain(S.batch.undo)
  await act(async () => list())
  expect(remove).toHaveBeenCalledTimes(1)
  expect(queue.groups.flatMap((g) => g.rows).some((r) => r.id === item.client_key)).toBe(false)
})

it('looks an exercise up again when its creation went unanswered', async () => {
  const { api, queue, catalog, requests } = await onboardingQueue()
  vi.mocked(imports.recognizeImportWeeks).mockImplementation(api.read)
  const create = vi.mocked(exercises.createCustomExercise).mockImplementation(async (input) => {
    await api.exercise(input)
    throw TypeError('lost')
  })
  await act(async () => queue.add([pick(1, 'A'), pick(2, 'B')]))
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const failed = queue.groups.flatMap((g) => g.rows).find((r) => r.state === 'failed')!
  await act(async () => queue.retry(failed.id))
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(create).toHaveBeenCalledTimes(1)
  const [added] = catalog.filter((e) => e.name === '甲动作')
  expect(requests.map((r) => r.content.upsert_days[0].exercises[0].exercise_id)).toEqual([added.id, added.id])
})

it('never writes a job back once it is older than 30 days', async () => {
  const { api, start, local, store } = fixture()
  weeklySheet(api, [null])
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(1))
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => void vi.useRealTimers())
  vi.setSystemTime(Date.now() + 31 * 86400000)
  local.clear()
  store.save = vi.fn(store.save)
  q.date(q.groups[0], q.groups[0].dates[0].id, '2026-01-05', [0])
  await vi.waitFor(() => expect(q.groups).toHaveLength(0))
  expect(store.save).not.toHaveBeenCalled()
  expect(local.size).toBe(0)
})

it('warns before leaving a failed submission that only lives in memory', async () => {
  const { api, start, store } = fixture()
  store.save = async () => {
    throw Error('quota')
  }
  api.post = async () => {
    throw new ApiException(409, 'IMPORT_ITEM_LIMIT')
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('failed'))
  expect(q.unsafe).toBe(true)
})

it('splits by calendar weeks, keeping an empty week inside and the parts adjacent', async () => {
  const { api, start, requests } = fixture()
  const weeks = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12]
  weeklySheet(api, weeks.map((n) => isoWeek('2026-01-05', n)))
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((b) => b.name)).toEqual(['A（1）', 'A（2）'])
  expect(requests.map((b) => b.plan_weeks)).toEqual([7, 6])
  expect(span(requests[0])[1]).toBe(requests[1].start_date)
  expect(weights(requests)).toEqual(['50', '51', '52', '53', '54', '55', '', '56', '57', '58', '59', '60', '61'])
  expect(requests[1].review!.content.weeks.map((w) => w.num)).toEqual([1, 2, 3, 4, 5, 6])
  await vi.waitFor(() => expect(q.groups[0].total).toBe(2))
})

it('leaves out parts with no training at all', async () => {
  const { api, start, requests } = fixture()
  weeklySheet(api, [0, 1, 40].map((n) => isoWeek('2026-01-05', n)))
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.every((b) => b.content.upsert_days.length > 0 && b.plan_weeks <= 12)).toBe(true)
  expect(requests.map((b) => b.name)).toEqual(['A（1）', 'A（2）'])
})

it('settles skipped weeks before dating, so both halves of a split stay adjacent', async () => {
  const { api, start, requests } = fixture()
  weeklySheet(api, Array(14).fill(null))
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) if (w.index === 2 && !('error' in w)) w.days = []
    return result
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('questions'))
  const [row] = q.groups[0].rows
  expect(row.pending).toBe(1)
  expect(q.groups[0].dates).toHaveLength(0)
  q.recover(row.id, row.detail!.recovery[0], 'skip')
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(1))
  q.date(q.groups[0], row.id, '2026-01-05', [0])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map(span)).toEqual([
    ['2026-01-05', '2026-02-23'],
    ['2026-02-23', '2026-04-06'],
  ])
  expect(weights(requests)).toEqual([0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => String(50 + n)))
})

it('asks for a missing name again if skipping a week turned the plan into history', async () => {
  const { api, start, requests } = fixture()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-14T12:00:00Z') })
  onTestFinished(() => void vi.useRealTimers())
  weeklySheet(api, ['2026-01-05', '2026-01-12'])
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) {
      if ('error' in w) continue
      if (w.index === 1) w.days = []
      else
        w.unreadable = [
          { day_index: 1, weekday: 0, parsed: { sets: 4, reps: '8' } as imports.ParsedFields, reason: 'MISSING_NAME', detail: {}, source_cells: [[9, 9]] },
        ]
    }
    return result
  }
  const q = await start()
  await q.add([{ ...pick(1), trainee_id: 's' }])
  await vi.waitFor(() => expect(q.groups[0].rows[0].pending).toBe(2))
  const id = q.groups[0].rows[0].id
  q.answer(id, q.groups[0].rows[0].detail!.questions[0], [{ choice: 'blank' }])
  await vi.waitFor(() => expect(q.groups[0].rows[0].pending).toBe(1))
  q.recover(id, q.groups[0].rows[0].detail!.recovery[0], 'skip')
  await vi.waitFor(() => expect(q.groups[0].rows[0].detail!.recovery[0].decision).toBe('skip'))
  await vi.waitFor(() => expect(q.groups[0].rows[0].pending).toBe(1))
  expect(q.groups[0].rows[0].detail!.questions[0].members[0].answer).toBeUndefined()
  expect(requests).toHaveLength(0)
})

it('sends the page of every week in a block that spans sheets', async () => {
  const { api, start, requests } = fixture()
  const outline = api.outline
  api.parse = async () => ['Week 1', 'Week 2'].map((name) => ({ name, cells: [[1, 1, name], [2, 1, 'x']] }))
  api.outline = async (...args) => {
    const o = await outline(...args)
    const header = { r1: 1, c1: 1, r2: 1, c2: 1 }
    o.blocks = [
      {
        id: 'b',
        label: 'B',
        sheets: ['Week 1', 'Week 2'],
        header_region_by_sheet: { 'Week 1': header, 'Week 2': header },
        weeks: ['Week 1', 'Week 2'].map((sheet, index: number) => ({ ...o.weeks[0], index, start_date: isoWeek('2026-01-05', index), region: { sheet, r1: 2, c1: 1, r2: 2, c2: 1 } })),
      },
    ]
    return o
  }
  const read = api.read
  api.read = vi.fn(async (id, body) => {
    const [week] = (await read(id, body)).weeks
    return { weeks: body.weeks.map(({ index }: { index: number }) => ({ ...week, index, start_date: null })) }
  })
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const [, body] = vi.mocked(api.read).mock.calls[0]
  expect(body.weeks.map((w: imports.WeekRequest) => w.sheet)).toEqual(['Week 1', 'Week 2'])
  expect(Object.keys(body.header_cells_by_sheet!)).toEqual(['Week 1', 'Week 2'])
})

it('never cuts a block again once one of its plans is saved, even if the cut could not be stored', async () => {
  const { api, start, requests, local, store } = fixture()
  weeklySheet(api, Array.from({ length: 14 }, (_, n) => isoWeek('2026-01-05', n)))
  const stored: Awaited<ReturnType<typeof api.list>> = []
  const post = api.post
  api.list = async () => [...stored]
  api.post = async (body) => {
    if (stored.length) return new Promise(() => {})
    const item = await post(body)
    stored.push(item)
    return item
  }
  // Storage fills up between the last answer and the cut.
  const save = store.save
  store.save = async (j) => {
    if (j.prepared?.length) throw Error('quota')
    await save(j)
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(stored).toHaveLength(1))
  // Only this tab knows the rest, so leaving is confirmed. The older checkpoint must not come back.
  expect(q.unsafe).toBe(true)
  q.stop()
  await vi.waitFor(() => expect(local.size).toBe(0))
  api.post = post
  store.save = save
  await start()
  expect(requests).toHaveLength(1)
})

it('reads the style again for the next batch once the student has filled in the profile', async () => {
  const { profile, requests, add, api } = await onboardingQueue()
  profile.mockResolvedValueOnce(Response.json({ error: 'ONBOARDING_NOT_FOUND' }, { status: 404 }))
  profile.mockImplementation(async () => Response.json({ deadlift_style: 'sumo' }))
  await add(1)
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) if (!('error' in w)) w.start_date = '2027-02-01'
    return result
  }
  await add(2)
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.content.upsert_days[0].exercises[0].exercise_id)).toEqual(['c', 's'])
})

it('hands a changed library back to the workspace once, and leaves an unchanged one alone', async () => {
  const { profile, requests, add, api, catalog, render, reloaded } = await onboardingQueue()
  profile.mockImplementation(async () => Response.json({ deadlift_style: null }))
  await render([...catalog])
  await add(1)
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(reloaded).not.toHaveBeenCalled()
  catalog.push({ id: 'other-tab', name: 'Z' } as ExerciseResponse)
  await add(2)
  await vi.waitFor(() => expect(reloaded).toHaveBeenCalledTimes(1))
  expect(reloaded.mock.calls[0][0].at(-1).id).toBe('other-tab')
  void api
})

// One bound week, 5–11 January, with a normal Monday and something unreadable on Wednesday.
function currentWeek(api: BatchApi, broken: 'name' | 'day') {
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) {
      if ('error' in w) continue
      w.start_date = '2026-01-05'
      w.days.push({ day_index: 2, weekday: 2, rest: false, exercises: [], ...(broken === 'day' && { failed: 'INCOMPLETE' as const }) })
      if (broken === 'name')
        w.unreadable = [
          { day_index: 2, weekday: 2, parsed: { sets: 4, reps: '8' } as imports.ParsedFields, reason: 'MISSING_NAME', detail: {}, source_cells: [[9, 9]] },
        ]
    }
    return result
  }
}
const leaveBlank = (q: BatchQueue, row: BatchQueue['groups'][0]['rows'][0]) =>
  row.detail!.questions.length
    ? q.answer(row.id, row.detail!.questions[0], [{ choice: 'blank' }])
    : q.recover(row.id, row.detail!.recovery[0], 'blank')
const clock = (now: string) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  onTestFinished(() => void vi.useRealTimers())
}
const bound = (n: number) => ({ ...pick(n, '甲'), trainee_id: 's' })
const rowsOf = (q: BatchQueue, state: string) => q.groups.flatMap((g) => g.rows).filter((r) => r.state === state)

it.each(['name', 'day'] as const)(
  'asks about a blank %s again when a skipped copy is imported after the plan has ended',
  async (broken) => {
    clock('2026-01-09T12:00:00Z')
    const { api, start, requests } = fixture()
    currentWeek(api, broken)
    const post = api.post
    api.post = async (body) => ({ ...(await post(body)), trainee_id: 's' })
    let q = await start()
    await q.add([bound(1), bound(2)])
    await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(2))
    for (const row of rowsOf(q, 'questions')) leaveBlank(q, row)
    await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(1))
    expect(requests).toHaveLength(1)
    // The answer must survive a reload as well.
    q.stop()
    q = await start()
    vi.setSystemTime(new Date('2026-01-12T12:00:00Z'))
    q.force(rowsOf(q, 'duplicate')[0].id)
    await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
    expect(requests).toHaveLength(1)
    const [row] = rowsOf(q, 'questions')
    expect(row.pending).toBe(1)
    if (broken === 'name') q.answer(row.id, row.detail!.questions[0], [{ choice: 'fill', value: '乙动作' }])
    else q.recover(row.id, row.detail!.recovery[0], 'skip')
    // The choice to import anyway still stands.
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1].content.upsert_days).toHaveLength(broken === 'name' ? 2 : 1)
  },
)

it('asks about a blank name again when a refused save is retried after the plan has ended', async () => {
  clock('2026-01-09T12:00:00Z')
  const { api, start, requests } = fixture()
  currentWeek(api, 'name')
  const post = api.post
  api.post = async () => {
    throw new ApiException(402, 'ENTITLEMENT_REQUIRED')
  }
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  leaveBlank(q, rowsOf(q, 'questions')[0])
  await vi.waitFor(() => expect(rowsOf(q, 'failed')).toHaveLength(1))
  api.post = post
  vi.setSystemTime(new Date('2026-01-12T12:00:00Z'))
  q.retry(rowsOf(q, 'failed')[0].id)
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  expect(requests).toHaveLength(0)
})

it.each([true, false])('looks for an unanswered save before asking again after the plan has ended (saved=%s)', async (saved) => {
  clock('2026-01-09T12:00:00Z')
  const { api, start, requests } = fixture()
  currentWeek(api, 'name')
  const post = api.post
  let offline = true
  let tries = 0
  const stored: Awaited<ReturnType<typeof post>>[] = []
  api.post = async (body) => {
    tries++
    if (saved && !stored.length) stored.push(await post(body))
    throw TypeError('offline')
  }
  const q = await start()
  api.list = async () => {
    if (offline) throw TypeError('offline')
    return [...stored]
  }
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  leaveBlank(q, rowsOf(q, 'questions')[0])
  await vi.waitFor(() => expect(tries).toBe(2))
  vi.setSystemTime(new Date('2026-01-12T12:00:00Z'))
  offline = false
  await vi.waitFor(() => expect(rowsOf(q, saved ? 'draft' : 'questions')).toHaveLength(1), { timeout: 5000 })
  expect(requests).toHaveLength(Number(saved))
  q.stop()
})

it('fingerprints the numbers that are sent, not how they were typed', async () => {
  const { api, start, requests } = fixture()
  const read = api.read
  api.parse = async (file) => [{ name: file.name, cells: [[1, 1, 'x']] }]
  const outline = api.outline
  api.outline = async (sheets, id) => ({ ...(await outline(sheets, id)), import_id: sheets[0].name })
  const typed: Record<string, string> = { '1.xlsx': '50', '2.xlsx': '50.0', '3.xlsx': '52.5' }
  api.read = async (id, body) => {
    const result = await read(id, body)
    for (const w of result.weeks) if (!('error' in w)) w.days[0].exercises[0].weight_values = [typed[id], typed[id]]
    return result
  }
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲'), pick(3, '甲')])
  await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(1))
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map((r) => r.content.upsert_days[0].exercises[0].sets[0].target_weight).sort()).toEqual(['50', '52.5'])
})

it('keeps every reread asked for while one is still running', async () => {
  const { api, start } = fixture()
  weeklySheet(api, Array.from({ length: 14 }, (_, n) => isoWeek('2026-01-05', n)))
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) if (!('error' in w) && [0, 9].includes(w.index)) w.days[0].failed = 'INCOMPLETE'
    return result
  }
  const q = await start()
  await q.add([pick(1)])
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('questions'))
  const [row] = q.groups[0].rows
  const again: number[] = []
  const resume: (() => void)[] = []
  const good = read
  api.read = async (id, body) => {
    again.push(...body.weeks.map((w) => w.index))
    await new Promise<void>((resolve) => resume.push(resolve))
    return good(id, body)
  }
  const days = row.detail!.recovery.filter((x) => x.reason === 'days')
  expect(days).toHaveLength(2)
  q.recover(row.id, days[0], { only_days: [1] })
  await vi.waitFor(() => expect(again).toEqual([0]))
  q.recover(row.id, days[1], { only_days: [1] })
  resume[0]()
  await vi.waitFor(() => expect(again).toEqual([0, 9]))
  resume[1]()
  await vi.waitFor(() => expect(q.groups[0].rows[0].state).toBe('draft'))
})

it('gives each removal its own five seconds', async () => {
  const { queue, session, host, profile } = await onboardingQueue()
  profile.mockImplementation(async () => Response.json({ deadlift_style: null }))
  await act(async () => queue.add([pick(1, 'A'), pick(2, 'B')]))
  await vi.waitFor(() => expect(queue.groups.map((g) => g.total)).toEqual([1, 1]))
  vi.useFakeTimers()
  const [a, b] = queue.groups.map((g) => g.rows[0].id)
  await act(async () => session().remove(a))
  await act(async () => vi.advanceTimersByTimeAsync(4000))
  await act(async () => session().remove(b))
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(batch.deleteItem).toHaveBeenCalledTimes(1)
  await act(async () => host.querySelector('button')!.click())
  await act(async () => vi.advanceTimersByTimeAsync(10000))
  expect(batch.deleteItem).toHaveBeenCalledTimes(1)
  expect(queue.groups.map((g) => g.rows[0].id)).toEqual([b])
})

it('does not let a finished assignment claim a new file under the same name', async () => {
  const { api, start, store, requests } = fixture()
  weeklySheet(api, [null])
  const q = await start()
  await q.add([pick(1, '小张')])
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(1))
  const save = store.save
  store.save = async () => {
    throw Error('quota')
  }
  await q.assign('小张', 'A')
  expect((await store.intents()).size).toBe(1)
  store.save = save
  await q.add([pick(2, '小张')])
  q.stop()
  api.assign = vi.fn(async () => [])
  await start()
  expect(api.assign).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
})

// Two weeks into a 14-week block, bound to a student. Its first plan ends on 22 February.
function longBlock(api: BatchApi, broken?: 'name' | 'day') {
  weeklySheet(api, Array.from({ length: 14 }, (_, n) => isoWeek('2026-01-05', n)))
  const read = api.read,
    post = api.post
  api.post = async (body) => ({ ...(await post(body)), trainee_id: 's' })
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) {
      if ('error' in w || w.index !== 0 || !broken) continue
      w.days.push({ day_index: 2, weekday: 2, rest: false, exercises: [], ...(broken === 'day' && { failed: 'INCOMPLETE' as const }) })
      if (broken === 'name')
        w.unreadable = [
          { day_index: 2, weekday: 2, parsed: { sets: 4, reps: '8' } as imports.ParsedFields, reason: 'MISSING_NAME', detail: {}, source_cells: [[9, 9]] },
        ]
    }
    return result
  }
}

it.each(['name', 'day'] as const)('never saves part of a long block while a %s is left blank', async (broken) => {
  clock('2026-01-20T12:00:00Z')
  const { api, start, requests } = fixture()
  longBlock(api, broken)
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  const [row] = rowsOf(q, 'questions')
  // Not offered on screen. Even an answer from an older version is asked again.
  leaveBlank(q, row)
  await vi.waitFor(() => expect(rowsOf(q, 'reading')).toHaveLength(1))
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  expect(rowsOf(q, 'questions')[0].pending).toBe(1)
  expect(requests).toHaveLength(0)
  if (broken === 'name') q.answer(row.id, row.detail!.questions[0], [{ choice: 'fill', value: '乙动作' }])
  else q.recover(row.id, row.detail!.recovery[0], 'skip')
  await vi.waitFor(() => expect(requests.map((r) => r.plan_weeks)).toEqual([7, 7]))
})

it('imports only the chosen part of a repeated long block, whenever it is chosen', async () => {
  clock('2026-02-10T12:00:00Z')
  const { api, start, requests } = fixture()
  longBlock(api)
  const q = await start()
  await q.add([bound(1), bound(2)])
  await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(2))
  expect(requests).toHaveLength(2)
  // The first plan is over, the second one is not.
  vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
  const chosen = rowsOf(q, 'duplicate')[0]
  q.force(chosen.id)
  await vi.waitFor(() => expect(requests).toHaveLength(3))
  await vi.waitFor(() => expect(rowsOf(q, 'reading')).toHaveLength(0))
  expect(rowsOf(q, 'duplicate')).toHaveLength(1)
  expect(requests).toHaveLength(3)
  expect(requests[2].client_key).toBe(chosen.id)
  expect(requests.map(span)[2]).toEqual(requests.map(span)[0])
})

it('retries a refused part of a long block unchanged after it has ended', async () => {
  clock('2026-02-10T12:00:00Z')
  const { api, start, requests } = fixture()
  longBlock(api)
  const post = api.post
  let refuse = true
  api.post = async (body) => {
    if (refuse && body.name.endsWith('（1）')) throw new ApiException(402, 'ENTITLEMENT_REQUIRED')
    return post(body)
  }
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'failed')).toHaveLength(1))
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  refuse = false
  vi.setSystemTime(new Date('2026-03-01T12:00:00Z'))
  q.retry(rowsOf(q, 'failed')[0].id)
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(requests.map(span).sort()).toEqual([
    ['2026-01-05', '2026-02-23'],
    ['2026-02-23', '2026-04-13'],
  ])
})

it('sends every reread asked for while the student profile is still loading', async () => {
  const { api, queue, profile, requests } = await onboardingQueue()
  let loaded!: () => void
  profile.mockImplementation(
    () => new Promise((resolve) => (loaded = () => resolve(Response.json({ deadlift_style: null })))),
  )
  weeklySheet(api, Array.from({ length: 14 }, (_, n) => isoWeek('2026-01-05', n)))
  vi.mocked(batch.batchOutline).mockImplementation(api.outline)
  const good = api.read
  const again: number[] = []
  let broken = true
  vi.mocked(imports.recognizeImportWeeks).mockImplementation(async (id, body) => {
    const result = await good(id, body)
    if (!broken) again.push(...body.weeks.map((w) => w.index))
    else
      for (const w of result.weeks)
        if (!('error' in w) && [0, 9].includes(w.index))
          w.days.push({ day_index: 2, weekday: 2, rest: false, exercises: [], failed: 'INCOMPLETE' })
    for (const w of result.weeks)
      if (!broken && !('error' in w))
        w.days = [{ ...w.days[0], day_index: 2, weekday: 2 }]
    return result
  })
  await act(async () => queue.add([{ ...pick(1), trainee_id: 's' }]))
  await vi.waitFor(() => expect(rowsOf(queue, 'questions')).toHaveLength(1))
  await vi.waitFor(() => expect(loaded).toBeTruthy())
  broken = false
  const [row] = rowsOf(queue, 'questions')
  await act(async () => {
    for (const q of row.detail!.recovery) queue.recover(row.id, q, { only_days: [2] })
  })
  profile.mockImplementation(async () => Response.json({ deadlift_style: null }))
  await act(async () => loaded())
  await vi.waitFor(() => expect(requests).toHaveLength(2))
  expect(again).toEqual([0, 9])
  const training = requests.flatMap((r) => r.content.upsert_days.filter((d) => d.exercises.length))
  expect(training).toHaveLength(16)
})

it('does not save answers that changed while the exercise library was loading', async () => {
  const { api, store, requests } = fixture()
  currentWeek(api, 'name')
  let release: (() => void) | undefined
  const q = new BatchQueue(api, store, async () => {
    if (rowsOf(q, 'reading').length) await new Promise<void>((resolve) => (release = resolve))
    return new ExerciseIndex([])
  })
  await q.start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  const [row] = rowsOf(q, 'questions')
  const question = row.detail!.questions[0]
  q.answer(row.id, question, [{ choice: 'fill', value: '乙动作' }])
  await vi.waitFor(() => expect(release).toBeTruthy())
  q.answer(row.id, question, [{ choice: 'fill', value: '丙动作' }])
  release!()
  release = undefined
  await vi.waitFor(() => expect(release).toBeTruthy())
  release!()
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(JSON.stringify(requests[0].review)).toContain('丙动作')
  expect(JSON.stringify(requests[0].review)).not.toContain('乙动作')
})

it.each([
  ['reps', { reps: '5' }, { reps: '8' }],
  ['weight', { weight_values: ['50'] }, { weight_values: ['60'] }],
  ['effort', { intensity_kind: 'rpe', intensity_values: ['7'] }, { intensity_kind: 'rpe', intensity_values: ['8'] }],
  ['top set percentage', { unparsed: [{ field: 'intensity', text: '80% top set' }] }, { unparsed: [{ field: 'intensity', text: '85% top set' }] }],
] as const)('keeps two versions apart when only the %s of a row without sets differs', async (_, first, second) => {
  const { api, start, requests } = fixture()
  const read = api.read,
    outline = api.outline
  api.parse = async (file) => [{ name: file.name, cells: [[1, 1, 'x']] }]
  api.outline = async (sheets, id) => ({ ...(await outline(sheets, id)), import_id: sheets[0].name })
  api.read = async (id, body) => {
    const result = await read(id, body)
    for (const w of result.weeks) {
      if ('error' in w) continue
      w.start_date = '2099-01-05'
      const changes = id === '2.xlsx' ? second : first
      if ('unparsed' in changes) {
        Object.assign(w.days[0].exercises[0], { sets: 0, weight_values: [] }, changes)
        continue
      }
      w.days[0].exercises = []
      w.unreadable = [
        {
          day_index: 1, weekday: 0, reason: 'MISSING_SETS', detail: {}, source_cells: [[1, 1]],
          parsed: { name: '甲动作', sets: null, reps: '5', ...changes } as unknown as imports.ParsedFields,
        },
      ]
    }
    return result
  }
  const q = await start()
  await q.add([bound(1), bound(2), bound(3)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(3))
  const post = api.post
  api.post = async (body) => ({ ...(await post(body)), trainee_id: 's' })
  for (const row of rowsOf(q, 'questions')) leaveBlank(q, row)
  await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(1))
  await vi.waitFor(() => expect(requests).toHaveLength(2))
})

it('keeps the owner of older files when a new one arrives under the same name', async () => {
  const { api, start, store } = fixture()
  weeklySheet(api, [null])
  const q = await start()
  await q.add([pick(1, '小张')])
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(1))
  const save = store.save
  store.save = vi.fn(async () => {
    throw Error('quota')
  })
  await q.assign('小张', 'A')
  // Once by the assignment, once by the pass that follows it.
  await vi.waitFor(() => expect(store.save).toHaveBeenCalledTimes(3))
  store.save = save
  await q.add([pick(2, '小张')])
  q.stop()
  const next = await start()
  expect(next.groups.map((g) => g.trainee_id).sort()).toEqual(['A', null])
})

// Everything the coach can leave blank. What is missing then lives only in the editor draft.
const unread = (reason: string, detail: object = {}, parsed: object = {}) => ({
  unreadable: [
    { day_index: 1, weekday: 0, reason, detail, source_cells: [[1, 1]], parsed: { name: '甲动作', sets: 3, reps: '5', ...parsed } },
  ],
})
const unparsed = (field: string, text: string, exercise: object = {}) => ({ exercise: { unparsed: [{ field, text }], ...exercise } })
const gaps: Record<string, { unreadable?: object[]; exercise?: object; failed?: string; week?: string }> = {
  'missing name': unread('MISSING_NAME', {}, { name: null }),
  'unclear row': unread('OTHER'),
  'missing sets': unread('MISSING_SETS', {}, { sets: null }),
  'missing reps': unread('INVALID_REPS', { value: '?' }, { reps: null }),
  'unread weight': unparsed('weight', '减7.5', { weight_values: [] }),
  'unread effort': unparsed('intensity', '重'),
  'top set percentage without sets': unparsed('intensity', '65% top set', { sets: 0, weight_values: [] }),
  'too few weights': unread('SETS_VALUES_MISMATCH', { track: 'weight', sets: 3, got: 2 }, { weight_values: ['50', '55'] }),
  'unsplit sets': unread('UNSPLIT_SETS', { segments: [{ sets: 1, reps: '5', weight: '50' }, { sets: 2, reps: '8', weight: '40' }] }),
  'merged rows': unread('MERGED_ROWS', { names: [{ cell: [1, 1], text: '甲动作' }, { cell: [2, 1], text: '乙动作' }], exercises: [null, null] }),
  'incomplete day': { failed: 'INCOMPLETE' },
  'unread day': { failed: 'SERVICE_UNAVAILABLE' },
  'unclear week': { week: 'DAYS_UNCLEAR' },
  'suspect region': { week: 'REGION_SUSPECT' },
  'unread week': { week: 'SERVICE_UNAVAILABLE' },
}
function withGap(api: BatchApi, name: string, weeks: number) {
  const gap = gaps[name]
  weeklySheet(api, Array.from({ length: weeks }, (_, n) => isoWeek('2026-01-05', n)))
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    result.weeks = result.weeks.map((w) => {
      if (w.index !== 0 || 'error' in w) return w
      if (gap.week) return { index: 0, error: 'PARSE_FAILED', reason: gap.week } as imports.AIWeekResult
      if (gap.failed) w.days.push({ day_index: 2, weekday: 2, rest: false, exercises: [], failed: gap.failed as 'INCOMPLETE' })
      if (gap.exercise) Object.assign(w.days[0].exercises[0], gap.exercise)
      if (gap.unreadable) Object.assign(w, { unreadable: gap.unreadable, days: [{ ...w.days[0], exercises: [] }] })
      return w
    })
    return result
  }
}
async function offersBlank(q: BatchQueue, row: BatchQueue['groups'][0]['rows'][0]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(createElement(BatchQuestions, { row, queue: q, index: new ExerciseIndex([]) })))
  const found = [...host.querySelectorAll('button')].some((b) => b.textContent!.includes('先空着'))
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  return found
}

it.each(
  Object.keys(gaps).flatMap((gap) => [
    [gap, 'will be split', 14, '2026-02-10T12:00:00Z'] as const,
    [gap, 'may be over', 2, '2026-01-20T12:00:00Z'] as const,
  ]),
)('neither offers nor accepts a blank for %s in a block that %s', async (gap, _, weeks, now) => {
  clock(now)
  const { api, start, requests } = fixture()
  withGap(api, gap, weeks)
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  const [row] = rowsOf(q, 'questions')
  expect(await offersBlank(q, row)).toBe(false)
  // An answer given earlier, or in another state, meets the same rule when it is saved.
  leaveBlank(q, row)
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(0))
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  expect(rowsOf(q, 'questions')[0].pending).toBe(1)
  expect(requests).toHaveLength(0)
})

it.each(Object.keys(gaps))('still lets %s wait in the draft of one unfinished plan', async (gap) => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  withGap(api, gap, 2)
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  const [row] = rowsOf(q, 'questions')
  expect(await offersBlank(q, row)).toBe(true)
  leaveBlank(q, row)
  await vi.waitFor(() => expect(requests).toHaveLength(1))
})

it('asks about any blank again when the plan ended before it could be saved', async () => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  withGap(api, 'missing sets', 1)
  const post = api.post
  api.post = async () => {
    throw new ApiException(402, 'ENTITLEMENT_REQUIRED')
  }
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  leaveBlank(q, rowsOf(q, 'questions')[0])
  await vi.waitFor(() => expect(rowsOf(q, 'failed')).toHaveLength(1))
  api.post = post
  vi.setSystemTime(new Date('2026-01-12T12:00:00Z'))
  q.retry(rowsOf(q, 'failed')[0].id)
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  expect(requests).toHaveLength(0)
})

it('keeps the assignment on record while the older files cannot be stored', async () => {
  const { api, start, store } = fixture()
  weeklySheet(api, [null])
  const q = await start()
  await q.add([pick(1, '小张')])
  await vi.waitFor(() => expect(q.groups[0].dates).toHaveLength(1))
  const save = store.save
  // The older file no longer fits. The new one does.
  store.save = async (j) => {
    if (j.filename === '1.xlsx') throw Error('quota')
    await save(j)
  }
  await q.assign('小张', 'A')
  await q.add([pick(2, '小张')])
  expect((await store.intents()).get('小张')).toBe('A')
})

it('keeps a stored duplicate when storing it again fails', async () => {
  const { start, store, local } = fixture()
  const q = await start()
  await q.add([pick(1, '甲'), pick(2, '甲')])
  await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(1))
  await vi.waitFor(() => expect(local.size).toBe(1))
  q.stop()
  const save = store.save
  store.save = async () => {
    throw Error('quota')
  }
  const reopened = await start()
  expect(rowsOf(reopened, 'duplicate')).toHaveLength(1)
  reopened.stop()
  store.save = save
  expect(local.size).toBe(1)
  expect(rowsOf(await start(), 'duplicate')).toHaveLength(1)
})

// Rows that are read without a question, though the editor counts most of them as incomplete.
const none = { intensity_kind: null, intensity_values: [], weight_values: [] }
const each = (value: string) => [value, value, value]
const readings: Record<string, Partial<imports.AIExercise>> = {
  complete: { reps: '5', weight_values: each('50') },
  'no load': { reps: '5' },
  'rep range without load': { reps: '8-10' },
  'to failure without load': { reps: '力竭' },
  seconds: { reps: '30s' },
  'seconds with weight': { reps: '30s', weight_values: ['10', '12', '14'] },
  'no reps': { reps: '', weight_values: each('50') },
  'too many reps': { reps: '60', weight_values: each('20') },
  'zero weight': { reps: '5', weight_values: each('0') },
  'weight out of range': { reps: '5', weight_values: each('1200') },
  'uneven effort': { reps: '5', intensity_kind: 'rpe', intensity_values: each('5.25') },
  'percentage out of range': { reps: '5', intensity_kind: 'pct', intensity_values: each('230') },
  'effort and weight out of range': { reps: '5', intensity_kind: 'rir', intensity_values: each('2.5'), weight_values: each('1200') },
  'odd decimals': { reps: '5', weight_values: each('57.125') },
  'low percentage': { reps: '5', intensity_kind: 'pct', intensity_values: each('15') },
  'effort above ten': { reps: '5', intensity_kind: 'rpe', intensity_values: each('10.5') },
  'reserve above nine': { reps: '5', intensity_kind: 'rir', intensity_values: each('10') },
  'zero reps': { reps: '0', weight_values: each('50') },
  'long note': { reps: '30s', note: '注'.repeat(499) + '😀' },
  'complete with a long note': { reps: '5', weight_values: each('50'), note: '注'.repeat(600) },
}
function withReading(api: BatchApi, change: Partial<imports.AIExercise>) {
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) {
      if ('error' in w) continue
      w.start_date = '2026-01-05'
      Object.assign(w.days[0].exercises[0], none, { sets: 3, note: '慢放', flags: [] }, change)
    }
    return result
  }
}
type Sent = Parameters<BatchApi['post']>[0]['content']['upsert_days'][0]['exercises'][0]
// Every number read from the sheet, as it can be found in the plan itself.
function lost(sent: Sent, change: Partial<imports.AIExercise>) {
  const { reps, weight_values, intensity_values } = { ...none, ...change }
  const target = sent.sets.map((s) => {
    const amount = s.set_type === 'failed' ? '力竭' : [s.target_reps, s.target_reps_max].filter(Boolean).join('-')
    return [amount, s.target_weight ?? '', s.target_rpe ?? s.target_pct ?? s.rir_target ?? ''].join()
  })
  const wanted = [0, 1, 2].map((i) => [reps, weight_values[i] ?? '', intensity_values[i] ?? ''].join())
  if (JSON.stringify(target) === JSON.stringify(wanted)) return []
  return ['3×' + reps, ...weight_values, ...intensity_values].filter((text) => !sent.notes?.includes(text))
}

it.each(
  Object.keys(readings).flatMap((name) => [
    // Over everywhere. Over for the student only. Not over yet, but it can be when a student is chosen.
    [name, 'has ended', '2026-01-20T12:00:00Z', 's'] as const,
    [name, 'has just ended in Tokyo', '2026-01-11T15:30:00Z', 's'] as const,
    [name, 'has no student yet', '2026-01-06T12:00:00Z', null] as const,
  ]),
)('keeps what was read for %s in the plan itself when the plan %s', async (name, _, now, trainee_id) => {
  clock(now)
  const { api, start, requests } = fixture()
  withReading(api, readings[name])
  const q = await start()
  await q.add([{ ...pick(1, '甲'), trainee_id }])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const [sent] = requests[0].content.upsert_days[0].exercises
  expect(lost(sent, readings[name])).toEqual([])
  // The coach's note comes first, and the server takes 500 characters.
  expect(sent.notes!.startsWith((readings[name].note ?? '慢放').slice(0, 480))).toBe(true)
  expect(sent.notes!.length).toBeLessThanOrEqual(500)
  expect(sent.notes).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
})

it('saves sets and reps without a load as a free weight that can be shown and published', async () => {
  clock('2026-01-20T12:00:00Z')
  const { api, start, requests } = fixture()
  withReading(api, readings['no load'])
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const [sent] = requests[0].content.upsert_days[0].exercises
  expect(sent.sets).toHaveLength(3)
  expect(sent.sets[0]).toMatchObject({ load_mode: 'free_weight', target_reps: 5, target_weight: null })
  expect(sent.notes).toBe('慢放')
  const saved = { ...sent, id: 'x', target: null, notes: null } as unknown as Parameters<typeof mapExercise>[0]
  const row = mapExercise(saved, new Map([[sent.exercise_id, { name: 'X', custom: false }]]))
  expect(shorthand(row)).toBe('3×5 · 自选')
  expect(isBoundNoSets(row)).toBe(false)
})

it.each(['no load', 'seconds'])('leaves the editor draft of %s as it was read', async (name) => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  withReading(api, readings[name])
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  // The editor opens a draft from this snapshot, not from the plan.
  const [row] = requests[0].review!.content.weeks[0].days[0].rows
  expect(row).toMatchObject({ reps: readings[name].reps, note: '慢放', weightMode: 'uniform' })
  expect(row.boxes).toHaveLength(3)
  expect(isBoundNoSets(row)).toBe(true)
})

it('recognizes a plan again after it has ended, but not with other reps', async () => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  const post = api.post,
    read = api.read
  api.post = async (body) => ({ ...(await post(body)), trainee_id: 's' })
  withReading(api, readings['no load'])
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  vi.setSystemTime(new Date('2026-01-20T12:00:00Z'))
  await q.add([bound(2)])
  await vi.waitFor(() => expect(rowsOf(q, 'duplicate')).toHaveLength(1))
  api.read = read
  withReading(api, { reps: '8' })
  await q.add([bound(3)])
  await vi.waitFor(() => expect(requests).toHaveLength(2))
})

it('never exceeds the note limit, however many sets have to be written out', () => {
  const weights = Array.from({ length: 200 }, (_, i) => String(1000 + i))
  const exercise = { rawName: 'X', setCount: 200, reps: '5', intensityKind: null, intensityValues: [], weightValues: weights, note: '注'.repeat(300) }
  const parsed = { blockIndex: 0, dateSerials: Array(7).fill(null), days: [{ dayOfWeek: 0, rest: false, exercises: [exercise] }] }
  const index = new ExerciseIndex([{ id: 'x', name: 'X', equipment: [] } as unknown as ExerciseResponse])
  const [week] = keepPrescriptions(buildWeeks([parsed], index, '2026-01-05').weeks)
  expect(week.days[0].rows[0].note).toMatch(/^200×5 · 1000/)
  expect(week.days[0].rows[0].note.length).toBeLessThanOrEqual(500)
})

// The same table twice, with one row changed in the second.
async function importTwice(first: Partial<imports.AIExercise>, second: Partial<imports.AIExercise>, blank = false) {
  clock(blank ? '2026-01-06T12:00:00Z' : '2026-01-20T12:00:00Z')
  const { api, start, requests } = fixture()
  const post = api.post,
    read = api.read
  api.post = async (body) => ({ ...(await post(body)), trainee_id: 's' })
  const q = await start()
  for (const [i, change] of [first, second].entries()) {
    api.read = read
    withReading(api, change)
    await q.add([bound(i)])
    if (blank) {
      await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
      leaveBlank(q, rowsOf(q, 'questions')[0])
    }
    await vi.waitFor(() => expect(requests.length + rowsOf(q, 'duplicate').length).toBe(i + 1))
  }
  return requests.length
}
const swing = (text: string) => ({ reps: '5', intensity_kind: 'rpe' as const, intensity_values: each('8'), unparsed: [{ field: 'weight' as const, text }] })
it.each([
  ['the note', { reps: '5', weight_values: each('50'), note: '慢放' }, { reps: '5', weight_values: each('50'), note: '不要耸肩' }],
  ['the note of a row without a load', { reps: '5', note: '慢放' }, { reps: '5', note: '不要耸肩' }],
  // The server reads both ranges as 30s and keeps them whole in the note.
  ['the end of a range of seconds', { reps: '30s', note: '30–45s' }, { reps: '30s', note: '30–60s' }],
  ['the reps', { reps: '5' }, { reps: '8' }],
  ['the note of a name', { sets: 0, reps: '', note: '到力竭' }, { sets: 0, reps: '', note: '留两次' }],
])('imports both tables when only %s differs', async (_, first, second) => {
  expect(await importTwice(first, second)).toBe(2)
})
it('imports both tables when only a weight that was left blank differs', async () => {
  expect(await importTwice(swing('周二减7.5'), swing('周二减10'), true)).toBe(2)
})
it('imports both tables when only a row without a name differs', async () => {
  const nameless = (reps: string) => ({ reps, sets: 3, name: '', unparsed: [{ field: 'weight' as const, text: '轻' }] })
  expect(await importTwice(nameless('5'), nameless('8'), true)).toBe(2)
  expect(await importTwice(nameless('5'), nameless('5'), true)).toBe(1)
})
it.each(Object.keys(readings))('imports a table with %s once', async (name) => {
  expect(await importTwice(readings[name], readings[name])).toBe(1)
})
it('imports a table once when 50 is written as 50.0', async () => {
  expect(await importTwice({ reps: '5', weight_values: each('50') }, { reps: '5', weight_values: each('50.0') })).toBe(1)
})

it('keeps what was left blank when the note is too long', async () => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    for (const w of result.weeks) {
      if ('error' in w) continue
      w.start_date = '2026-01-05'
      w.days[0].exercises = []
      w.unreadable = [{ day_index: 1, weekday: 0, reason: 'MISSING_SETS', detail: {}, source_cells: [[1, 1]],
        parsed: { name: '甲动作', sets: null, reps: '5', weight_values: ['80'], note: '注'.repeat(500) } as unknown as imports.ParsedFields }]
    }
    return result
  }
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  leaveBlank(q, rowsOf(q, 'questions')[0])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  for (const text of [requests[0].content.upsert_days[0].exercises[0].notes!, requests[0].review!.content.weeks[0].days[0].rows[0].note]) {
    expect(text).toContain('80 kg')
    expect(text.length).toBeLessThanOrEqual(500)
  }
})

it('gives the draft and the plan the same shortened note, so the draft can be saved again', async () => {
  clock('2026-01-06T12:00:00Z')
  const { api, start, requests } = fixture()
  withReading(api, { reps: '5', weight_values: each('50'), note: '注'.repeat(499) + '😀😀' })
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const [row] = requests[0].review!.content.weeks[0].days[0].rows
  expect(row.note).toBe('注'.repeat(499))
  expect(requests[0].content.upsert_days[0].exercises[0].notes).toBe(row.note)
})

it.each([
  ['no load', {}, '31×1'],
  ['a load', { weight_values: Array(31).fill('50') }, '31×1 · 50'],
])('writes 31 sets with %s into the note of both the plan and the draft', async (_, change, text) => {
  clock('2026-01-20T12:00:00Z')
  const { api, start, requests } = fixture()
  withReading(api, { sets: 31, reps: '1', ...change })
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  const [sent] = requests[0].content.upsert_days[0].exercises
  expect(sent).toMatchObject({ sets: [], notes: '慢放 · ' + text })
  const [row] = requests[0].review!.content.weeks[0].days[0].rows
  expect(row).toMatchObject({ boxes: [], note: '慢放 · ' + text })
  expect(isBoundNoSets(row)).toBe(true)
})

it.each(['week', 'day', 'row'])('lets the only unread %s of the last week wait, because the plan is still running', async (what) => {
  clock('2026-01-13T12:00:00Z')
  const { api, start, requests } = fixture()
  weeklySheet(api, ['2026-01-05', '2026-01-12'])
  const read = api.read
  api.read = async (...args) => {
    const result = await read(...args)
    result.weeks = result.weeks.map((w) => {
      if (w.index !== 1 || 'error' in w) return w
      if (what === 'week') return { index: 1, error: 'PARSE_FAILED', reason: 'DAYS_UNCLEAR' }
      const days = [{ ...w.days[0], exercises: [], ...(what === 'day' && { failed: 'INCOMPLETE' as const }) }]
      return { ...w, days, ...(what === 'row' && { unreadable: gaps['missing name'].unreadable as imports.UnreadableExercise[] }) }
    })
    return result
  }
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(rowsOf(q, 'questions')).toHaveLength(1))
  const [row] = rowsOf(q, 'questions')
  expect(await offersBlank(q, row)).toBe(true)
  leaveBlank(q, row)
  await vi.waitFor(() => expect(requests.map(span)).toEqual([['2026-01-05', '2026-01-19']]))
})

it('saves a bodyweight movement without a load like any other', async () => {
  vi.stubEnv('VITE_FREE_WEIGHT_ENABLED', 'true')
  onTestFinished(() => void vi.unstubAllEnvs())
  clock('2026-01-20T12:00:00Z')
  const { api, start, requests, catalog } = fixture()
  catalog.push({ id: 'pull-up', name: '甲动作', equipment: ['bodyweight'] } as unknown as ExerciseResponse)
  withReading(api, readings['no load'])
  const q = await start()
  await q.add([bound(1)])
  await vi.waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].content.upsert_days[0].exercises[0].sets.map((s) => s.load_mode)).toEqual(each('free_weight'))
})
