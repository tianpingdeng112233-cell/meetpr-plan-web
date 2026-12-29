import { it, expect, vi } from 'vitest'
import { ApiException } from '../../../../api/client'
import { runImportSession, probeImport } from './lifecycle'

it('holds the coach lock across the entire session and transfers ownership after closing', async () => {
  let tail = Promise.resolve()
  let held = false
  const locks = {
    request: (_name: string, options: LockOptions, run: (lock: object | null) => Promise<void>) => {
      if (options.ifAvailable && held) return run(null)
      held = true
      return (tail = tail
        .then(() => run({}))
        .finally(() => {
          held = false
        }))
    },
  } as unknown as LockManager
  const a = new AbortController(),
    b = new AbortController()
  const own = vi.fn(),
    watch = vi.fn()
  const one = runImportSession('a', a.signal, own, watch, locks)
  await vi.waitFor(() => expect(own).toHaveBeenCalledTimes(1))
  const two = runImportSession('a', b.signal, own, watch, locks)
  await vi.waitFor(() => expect(watch).toHaveBeenCalledTimes(1))
  expect(own).toHaveBeenCalledTimes(1)
  a.abort()
  await one
  await vi.waitFor(() => expect(own).toHaveBeenCalledTimes(2))
  b.abort()
  await two
})
it('recovers status after offline, throttling and service errors, except for legacy servers', async () => {
  const get = vi
    .fn()
    .mockRejectedValueOnce(TypeError('offline'))
    .mockRejectedValueOnce(new ApiException(429, 'rate'))
    .mockRejectedValueOnce(new ApiException(503, 'down'))
    .mockResolvedValue({ enabled: true })
  const wait = vi.fn(async () => {})
  expect(await probeImport(get, () => true, wait)).toBe(true)
  expect(wait).toHaveBeenCalledTimes(3)
  for (const code of [400, 404])
    expect(
      await probeImport(
        async () => {
          throw new ApiException(code, 'legacy')
        },
        () => true,
        wait,
      ),
    ).toBe(false)
  expect(wait).toHaveBeenCalledTimes(3)
})

it('expires all coaches’ local jobs, assignments and source metadata without login or network', async () => {
  const { isExpiredRecord } = await import('./browser')
  const order = Date.now() - 31 * 86400000
  for (const record of [
    { order },
    ['key', order],
    ['key', { order, filename: 'x.xls' }],
    { label: 'A', order, id: 's' },
  ])
    expect(isExpiredRecord(record)).toBe(true)
  expect(isExpiredRecord({ order: Date.now() })).toBe(false)
})
