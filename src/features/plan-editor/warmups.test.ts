import { expect, it } from 'vitest'
import samples from '../../../specs/139-pre-training-warmup/contract-samples.json'
import { effectiveWarmups, toggleWarmup, orderWarmups, normalizeOverrides, templateBody, templateRows } from './warmups'

it.each(samples.cases)('098 热身 $name', ({ day, overrides, expected }) => {
  expect(effectiveWarmups(samples.templates, day, overrides)).toEqual(expected)
})

it('139 摘掉加回、换序再复原等于未改，保留暂时删除的模板', () => {
  const base = ['g','s','b']
  const removed = toggleWarmup(null, 's', base)
  expect(removed).toEqual({ added: [], removed: ['s'], order: null })
  expect(toggleWarmup(removed, 's', base)).toBeNull()
  const manual = toggleWarmup(null, 'm', base)
  expect(manual?.added).toEqual(['m'])
  expect(toggleWarmup(manual, 'm', base)).toBeNull()
  const moved = orderWarmups(null, ['b','g','s'], base)
  expect(moved?.order).toEqual(['b','g','s'])
  expect(orderWarmups(moved, base, base)).toBeNull()
  expect(orderWarmups(moved, ['s','b'], ['b','s'])?.order).toEqual(['s','g','b'])
  expect(normalizeOverrides({added: [], removed: [], order: []})).toBeNull()
})

it('139 编辑行往返只写契约字段，过滤空标题和待选动作', () => {
  const rows = templateRows([{kind:'heading',text:'激活'},
    {kind:'exercise',exercise_id:'x',name:'死虫',name_en:'Dead bug',volume:'10 次',note:null}])
  expect(rows[1]).toMatchObject({ name:'死虫',exerciseId:'x' })
  expect(templateBody('  ', ['all'], [...rows,{kind:'heading',key:'h',text:' '},
    {kind:'exercise',key:'e',name:'待选',exerciseId:null,volume:'3',note:''}])).toEqual({
    name:'未命名热身',families:['all'],content:{items:[{kind:'heading',text:'激活'},
      {kind:'exercise',exercise_id:'x',volume:'10 次',note:null}]},
  })
})

it('139 原有部分顺序和手动改为自动命中的模板，恢复原状不产生修改', () => {
  const old = {added:['b'],removed:[],order:['b']}
  const natural = ['a','b','c']
  const reordered = orderWarmups(old,['c','b','a'],natural,old)
  expect(orderWarmups(reordered,['b','a','c'],natural,old)).toEqual(old)
  const removed = toggleWarmup(old,'b',natural,old)
  expect(toggleWarmup(removed,'b',natural,old)).toEqual(old)
})
