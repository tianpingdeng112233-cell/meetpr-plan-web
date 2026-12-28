import { installLocalStorageMock } from '../../test/localStorageMock'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { loadIntros, markIntros } from './intros'

beforeEach(() => { installLocalStorageMock() })
afterEach(() => vi.restoreAllMocks())

it('stays silent on network errors and old responses without registration time', async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(Response.json({seen:[]}))
  expect(await loadIntros('a')).toBeNull()
  expect(await loadIntros('a')).toBeNull()
})

it('retries an unacknowledged PUT on next open only for the same account', async () => {
  const key = 'coach_web_example'
  const puts:string[] = []
  vi.spyOn(globalThis,'fetch').mockImplementation(async (path, init) => {
    if (path === '/api/me/intros') return Response.json({seen:[],registered_at:'2020-01-01T00:00:00Z'})
    if (init?.method === 'PUT') {
      puts.push(String(path))
      if (puts.length === 1) throw Error('offline')
      return new Response(null,{status:204})
    }
    throw Error('unexpected request')
  })
  await markIntros('a',[key])
  expect((await loadIntros('b'))?.seen).toEqual([])
  expect(puts).toHaveLength(1)
  expect((await loadIntros('a'))?.seen).toEqual([key])
  await loadIntros('a')
  expect(puts).toEqual(Array(2).fill('/api/me/intros/'+key))
})
