import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { CoachShell } from '../workspace/CoachShell'
import { ui, reply } from './testUI'

const { host, render, wait, fetcher } = ui()
const shell = (
  <CoachShell
    view="board"
    me={{ id: 'coach', phone: null, role: 'coach', createdAt: '2026-01-01' }}
    exerciseCount={0}
    unreadCount={0}
    videoCount={0}
    overviewItems={null}
    lastSyncedAt={null}
    onLogout={() => {}}
    onChange={() => {}}
  >
    <input defaultValue="草稿" />
  </CoachShell>
)
it('入口异常隐藏胶囊并保留工作台', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let served = false
  fetcher.mockImplementation(() => {
    served = true
    return reply({ visible: true, totals: null })
  })
  await render(shell)
  await act(async () => {
    await vi.dynamicImportSettled()
  })
  expect(served).toBe(true)
  expect(host.querySelector('.rf-entry')).toBeNull()
  expect(host.querySelector('input')?.value).toBe('草稿')
})
it('弹层分块首次失败只关闭弹层，胶囊可再次打开', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fetcher.mockResolvedValueOnce(
    reply({
      visible: true,
      enabled: true,
      code: 'AB23CD',
      link: 'https://example.invalid/r/AB23CD',
      totals: { pendingCents: 0, paidCents: 0 },
      quota: { total: 20, left: 20 },
      rewards: [],
    }),
  )
  await render(shell)
  await wait('推荐返现')
  const entry = host.querySelector<HTMLButtonElement>('.rf-entry')!
  vi.doMock('./ReferralDialog', () => {
    throw new TypeError('chunk unavailable')
  })
  try {
    await act(async () => entry.click())
    await act(async () => {
      await vi.dynamicImportSettled()
    })
    expect(host.querySelector('dialog')).toBeNull()
    expect(host.querySelector('.rf-entry')).toBe(entry)
  } finally {
    vi.doUnmock('./ReferralDialog')
  }
  await act(async () => entry.click())
  await wait('我的推荐码')
  expect(host.querySelector('input')?.value).toBe('草稿')
})
