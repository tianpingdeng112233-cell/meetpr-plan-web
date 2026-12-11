import {expect,it} from 'vitest'
import {overviewItemKeys,countNewOverviewItems} from './overviewBoard'
it('counts distinct new request IDs and red student/deadline pairs, starting at zero without history', () => {
  const current = overviewItemKeys([{id:'a'},{id:'b'}],[
    { id: 'a', display_name: 'A', status: 'active', evaluation: null, service_until: '2026-11-07' },
  ],new Date(2026,10,4))
  expect(countNewOverviewItems(current, null)).toBe(0)
  expect(countNewOverviewItems(current, new Set(['request:a', 'service:a:2026-10-07']))).toBe(2)
  expect(countNewOverviewItems(current, current)).toBe(0)
})
