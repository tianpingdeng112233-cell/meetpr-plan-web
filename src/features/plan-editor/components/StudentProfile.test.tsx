import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CoachStudent } from '../../../api/types'
import { StudentProfile } from './StudentProfile'
import { setLocale } from '../../../i18n/strings'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const student: CoachStudent = { id: 'student-1', display_name: '王学员', alias: '小王', status: 'active', evaluation: null }
let host: HTMLDivElement
let root: Root
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null }); host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); setLocale('zh'); vi.useRealTimers() })
it.each([false,true])('shows profile details without management actions (ended=%s)',async ended=>{
  await act(async()=>root.render(<StudentProfile student={{...student,bond_status:ended?'ended':'active',ended_at:'2026-11-01'}}><p>现有资料</p></StudentProfile>))
  expect(host.textContent).toContain('现有资料')
  expect(host.querySelector('button')).toBeNull()
  expect(host.querySelector('.student-ended-label')?.textContent??'').toBe(ended?'已解绑 · 2026年11月1日':'')
})
