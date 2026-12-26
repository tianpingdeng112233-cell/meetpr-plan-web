import { afterEach, expect, it, vi } from 'vitest'
import { warmupTemplates } from './warmups'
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

it('139 热身模板六条路由，创建用客户端 ID，更新带版本，冲突不重写', async () => {
  vi.stubGlobal('localStorage',{getItem:()=>null})
  const body = {name:'热身',families:[],content:{items:[]}}
  const item = {...body,id:'t1',created_at:'a',updated_at:'b'}
  const data = [[item],item,item,item,{days:3}]
  const mock = vi.fn(async (_url:string,opts:RequestInit) => opts.method === 'DELETE' ? new Response(null,{status:204})
    : data.length ? new Response(JSON.stringify(data.shift())) : new Response(JSON.stringify({error:'warmup_template_conflict'}),{status:409}))
  vi.stubGlobal('fetch',mock)
  expect(await warmupTemplates.list()).toEqual([item])
  expect(await warmupTemplates.create('t1',body)).toEqual(item)
  expect(await warmupTemplates.update('t1',body,'a')).toEqual(item)
  await warmupTemplates.remove('t1')
  expect(await warmupTemplates.restore('t1')).toEqual(item)
  expect(await warmupTemplates.usage('t1')).toEqual({days:3})
  await expect(warmupTemplates.update('t1',body,'b')).rejects.toMatchObject({code:'warmup_template_conflict',status:409})
  const path = '/api/warmup-templates'
  expect(mock.mock.calls.map(([url,opts]) => [url,opts.method,opts.body && JSON.parse(String(opts.body))])).toEqual([
    [path,'GET',undefined],[path,'POST',{id:'t1',...body}],[path+'/t1','PUT',{...body,expected_updated_at:'a'}],
    [path+'/t1','DELETE',undefined],[path+'/t1/restore','POST',{}],[path+'/t1/usage','GET',undefined],
    [path+'/t1','PUT',{...body,expected_updated_at:'b'}],
  ])
})
