import { afterEach, expect, it, vi } from 'vitest'
import { planTemplates } from './planTemplates'

afterEach(() => vi.unstubAllGlobals())
it('uses the five 083 routes and retains the optimistic version', async () => {
  vi.stubGlobal('localStorage', {getItem: () => null})
  const body = { name: 'Peak', content: {weeks:[{days:[]}] } }
  const full = {...body, id:'t1', weeks_count:1, created_at:'a', updated_at:'b'}
  const summary = {id:'t1', name:'Peak', weeks_count:1, updated_at:'b', training_days:[[false,false,false,false,false,false,false]]}
  const responses = [[summary], full, full, full]
  const mock = vi.fn(async (_url: string, opts: RequestInit) => opts.method === 'DELETE'
    ? new Response(null, {status:204}) : new Response(JSON.stringify(responses.shift()), {status:opts.method === 'POST' ? 201 : 200}))
  vi.stubGlobal('fetch', mock)
  expect(await planTemplates.list()).toEqual([summary])
  expect(await planTemplates.get('t1')).toEqual(full)
  expect(await planTemplates.create(body)).toEqual(full)
  expect(await planTemplates.update('t1', body, 'b')).toEqual(full)
  await planTemplates.remove('t1')
  const path = '/api/coach/plan-templates'
  expect(mock.mock.calls.map(([url, opts]) => [url, opts.method, opts.body && JSON.parse(String(opts.body))])).toEqual([
    [path,'GET',undefined],[path+'/t1','GET',undefined],[path,'POST',body],
    [path+'/t1','PUT',{...body,expected_updated_at:'b'}],[path+'/t1','DELETE',undefined],
  ])
})
it('surfaces a concurrent edit without retrying the write', async () => {
  vi.stubGlobal('localStorage', {getItem: () => null})
  const mock = vi.fn(async () => new Response(JSON.stringify({error:'template_conflict'}), {status:409}))
  vi.stubGlobal('fetch', mock)
  await expect(planTemplates.update('t1', { name:'N', content:{weeks:[{days:[]}]} }, 'a'))
    .rejects.toMatchObject({status:409,code:'template_conflict'})
  expect(mock).toHaveBeenCalledTimes(1)
})
