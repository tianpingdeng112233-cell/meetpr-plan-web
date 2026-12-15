import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmLoginTerms } from '../auth/consent'

const api = vi.hoisted(() => ({
  reports: vi.fn(), decide: vi.fn(),
  overview: vi.fn(), users: vi.fn(), user: vi.fn(), bindings: vi.fn(), exerciseUsage: vi.fn(),
}))

vi.mock('../../api/admin', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/admin')>(),
  getAdminReports: api.reports, decideAdminReport: api.decide,
  getAdminOverview: api.overview,
  getAdminUsers: api.users,
  getAdminUser: api.user,
  getAdminBindings: api.bindings,
  getAdminExerciseUsage: api.exerciseUsage,
}))

import { ApiException } from '../../api/client'
import { AdminWorkspace } from './AdminWorkspace'
import { setLocale } from '../../i18n/locale'
import simplifiedOnly from '../../i18n/simplified-only.json'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

function button(host: HTMLElement, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
  if (!found) throw new Error(`button not found: ${label}`)
  return found
}

function buttonContaining(host: HTMLElement, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes(label))
  if (!found) throw new Error(`button not found containing: ${label}`)
  return found
}

function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('AdminWorkspace', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ applications: [
      { id: 'app-1', name: '王雪', email: 'wang@example.test', contact: '', student_count: 12, device: 'iphone', status: 'pending', created_at: '2026-10-22T12:58:00Z' },
      { id: 'app-2', name: '陈默', email: 'chen@example.test', contact: '', student_count: 3, device: 'both', status: 'pending', created_at: '2026-10-21T21:40:00Z' },
    ] }))))
    api.reports.mockResolvedValue({ reports: [] })
    api.overview.mockResolvedValue({ stats: { coaches: 1, coachedStudents: 1, selfTrainStudents: 0, activeBonds: 1, publishedPlans: 1 }, recentUsers: [], recentPlans: [] })
    api.users.mockResolvedValue({ users: [{ id: 'c1', displayName: '教练甲', role: 'coach', phone: '13800000000', createdAt: '2026-07-18T00:00:00Z', relation: { studentCount: 1 } }, { id: 's1', displayName: null, role: 'coached_student', phone: '13900000000', createdAt: '2026-07-17T00:00:00Z', relation: { coachId: 'c1', coachName: '教练甲' } }] })
    api.user.mockResolvedValue({ user: { id: 'c1', displayName: '教练甲', role: 'coach', phone: '13800000000', createdAt: '2026-07-18T00:00:00Z', relation: { studentCount: 1 } }, relations: [], plans: [] })
    api.bindings.mockResolvedValue({ bindings: [] })
    api.exerciseUsage.mockResolvedValue({ exercises: [
      { exercise_id: 'e1', name: '低杠位深蹲', exercise_type: 'main_lift', plan_count: 4, coach_count: 2 },
      { exercise_id: 'e2', name: '绳索下压', exercise_type: 'accessory', plan_count: 12, coach_count: 5 },
      { exercise_id: 'e3', name: '暂停卧推', exercise_type: 'main_lift_variation', plan_count: 4, coach_count: 3 },
    ] })
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    setLocale('zh')
  })

  const rosterCoach = {
    id: 'listed-1', name: '林教练', nickname: '阿林', gender: '男', douyin_handle: 'lin', douyin_url: 'https://www.douyin.com/user/lin',
    province: '浙江', city: '杭州', gyms: ['无'], teaching_mode: '线上', best_total_kg: '600.00', competition_class: '83kg', equipment: '无装备', certifications: null, coaching_years: '5.0',
    status: 'published', rejection_reason: null, submitted_by: null, reviewed_by: null, reviewed_at: null, created_at: '2026-11-01', updated_at: '2026-11-09',
  }

  it('shows selected report evidence, decides it and refreshes a conflicting decision', async () => {
    const base = {
      reporter: { id: 's1', display_name: '学员甲', role: 'coached_student' },
      reported: { id: 'c1', display_name: '教练甲', role: 'coach' },
      created_at: '2026-11-28T12:34:00Z', reason: 'harassment', explanation: '请核对', age_seconds: 97200, overdue: true,
    }
    const first = { ...base, id: 'r1', items: [
      { id: 'm1', kind: 'message', sent_at: base.created_at, text: '所选文字', image_url: '/signed/photo', removed: true },
      { id: 'f1', kind: 'feedback', sent_at: base.created_at, video_url: '/signed/movie' },
    ] }
    const second = { ...base, id: 'r2', created_at: '2026-11-30T12:00:00Z', reason: 'other', overdue: false, items: [] }
    api.reports.mockResolvedValueOnce({ reports: [] })
      .mockResolvedValueOnce({ reports: [second, first] })
      .mockResolvedValueOnce({ reports: [second] }).mockResolvedValue({ reports: [] })
    api.decide.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiException(409, 'REPORT_CLOSED'))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host.querySelector('nav')!, '举报').click(); await settle() })
    expect(button(host.querySelector('nav')!, '举报2')).toBeDefined()
    const [older, newer] = host.querySelectorAll('main section')
    for (const value of ['骚扰辱骂', '学员甲', '教练甲', '所选文字', '已移除', '请核对', '超时']) {
      expect(older.textContent).toContain(value)
    }
    expect([...older.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/signed/photo', '/signed/movie'])
    expect(button(older as HTMLElement, '保留')).toBeDefined()
    expect([...newer.querySelectorAll('button')].map(b => b.textContent)).toContain('关闭')
    expect(newer.textContent).not.toMatch(/保留|删除|超时/)
    await act(async () => { button(host, '删除这 2 条').click(); await settle() })
    expect(api.decide).toHaveBeenCalledWith('r1', 'delete')
    expect(host.textContent).not.toContain('所选文字')
    expect(button(host.querySelector('nav')!, '举报1')).toBeDefined()
    await act(async () => { button(host, '关闭').click(); await settle() })
    expect(api.decide).toHaveBeenCalledWith('r2', 'close')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('已处理')
    expect(host.textContent).toContain('没有待处理的举报')
  })

  it('updates the report count when the administrator refreshes the overview', async () => {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    expect(button(host.querySelector('nav')!, '举报')).toBeDefined()
    api.reports.mockResolvedValue({ reports: [{ id: 'new' }] })
    await act(async () => { button(host, '刷新').click(); await settle() })
    expect(button(host.querySelector('nav')!, '举报1')).toBeDefined()
  })

  it('labels the detail breadcrumb with its reports destination and reloads evidence on return', async () => {
    const report = {
      id: 'r1', reporter: { id: 's1', display_name: '学员甲', role: 'coached_student' },
      reported: { id: 'c1', display_name: '教练甲', role: 'coach' },
      created_at: '2026-11-29T10:00:00Z', reason: 'other', age_seconds: 100, overdue: false,
    }
    const evidence = (image_url: string) => ({ reports: [{ ...report, items: [{ id: 'm1', kind: 'message', image_url }] }] })
    api.reports.mockResolvedValue(evidence('/signed/first'))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host.querySelector('nav')!, '举报1').click(); await settle() })
    expect(host.querySelector('main img')?.getAttribute('src')).toBe('/signed/first')
    await act(async () => { button(host.querySelector('main')!, '教练甲').click(); await settle() })
    const back = host.querySelector<HTMLButtonElement>('header button')!
    expect(back.textContent).toBe('举报')
    api.reports.mockResolvedValue(evidence('/signed/fresh'))
    await act(async () => { back.click(); await settle() })
    expect(host.querySelector('main img')?.getAttribute('src')).toBe('/signed/fresh')
  })

  async function openCoachDetail() {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '用户').click(); await settle() })
    await act(async () => { buttonContaining(host, '教练甲教练').click(); await settle() })
  }

  it('requires the account name to suspend, refreshes access state, and can restore', async () => {
    let suspendedAt: string | null = null
    const user = { id: 'c1', displayName: '教练甲', role: 'coach', createdAt: '2026-07-18', relation: null }
    api.user.mockImplementation(async () => ({ user: { ...user, suspendedAt }, relations: [], plans: [] }))
    api.users.mockImplementation(async () => ({ users: [{ ...user, suspendedAt }] }))
    vi.stubGlobal('fetch', vi.fn(async url => {
      if (String(url).endsWith('/c1/suspend')) suspendedAt = '2026-11-30'
      if (String(url).endsWith('/c1/restore')) suspendedAt = null
      return new Response('{"applications":[]}')
    }))
    await openCoachDetail()
    expect(button(host, '解绑').disabled).toBe(true)
    await act(async () => button(host, '停用').click())
    const dialog = host.querySelector<HTMLElement>('[role=dialog]')!
    expect(button(dialog, '停用账号').disabled).toBe(true)
    await act(async () => type(dialog.querySelector('input')!, '教练甲'))
    await act(async () => { button(dialog, '停用账号').click(); await settle() })
    expect(host.textContent).toContain('已停用')
    await act(async () => { button(host.querySelector('nav')!, '用户').click(); await settle() })
    const row = buttonContaining(host, '教练甲')
    expect(row.textContent).toContain('已停用')
    await act(async () => { row.click(); await settle() })
    await act(async () => { button(host, '恢复账号').click(); await settle() })
    expect(button(host, '停用').disabled).toBe(false)
    expect(suspendedAt).toBeNull()
  })

  it.each([['admin', 'another'], ['coach', 'c1']])('protects admin and own accounts (%s, %s)', async (role, me) => {
    localStorage.setItem('mpw.accessToken', 'test')
    localStorage.setItem('mpw.user', JSON.stringify({ id: me, role: 'admin' }))
    api.user.mockResolvedValue({ user: { id: 'c1', role, displayName: '教练甲', createdAt: '2026-07-18' }, relations: [], plans: [] })
    await openCoachDetail()
    expect([...host.querySelectorAll('button')].some(b => b.textContent === '停用' && !b.disabled)).toBe(false)
  })

  function mockReviews() {
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      const path = String(url)
      if (init?.method === 'DELETE') return new Response(null, { status: 204 })
      if (path.endsWith('/import')) return new Response(JSON.stringify({ created: 3, updated: 1, skipped: 2, skips: [{ row: 5, reason: 'example' }, { row: 6, reason: 'invalid_fields' }] }))
      if (path.includes('/coach-reviews/coaches')) return new Response(JSON.stringify(init?.method === 'PATCH' || init?.method === 'POST' ? rosterCoach : { coaches: [{ ...rosterCoach, status: path.includes('hidden') ? 'hidden' : 'published' }] }))
      if (path.endsWith('/submissions')) return new Response(JSON.stringify({ coaches: [{ ...rosterCoach, status: 'pending' }] }))
      if (path.endsWith('/reports')) return new Response(JSON.stringify({ reports: [{ review_id: 'review-1', listed_coach_id: 'listed-1', body: '这是一段需要核对的点评原文', deleted_at: null, report_count: 2, first_reported_at: '2026-11-01', age_seconds: 345600, overdue: true, reasons: [{ id: 'report-1', reason: 'privacy', explanation: '泄露地址' }, { id: 'report-2', reason: 'other', explanation: '请核实' }] }] }))
      if (path.endsWith('/words')) return new Response(JSON.stringify(init?.method === 'POST' ? { id: 'word-2', word: '新词' } : { words: [{ id: 'word-1', word: '拦截示意词' }] }))
      if (path.endsWith('/decision')) return new Response(JSON.stringify({ action: 'keep' }))
      return new Response(JSON.stringify({ applications: [] }))
    }))
  }

  async function openReviews(page = '名录教练') {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host.querySelector('nav')!, '教练点评').click(); await settle() })
    if (page !== '名录教练') await act(async () => { button(host.querySelector('main')!, page).click(); await settle() })
  }

  it('marks an already refunded payment with an operator note and leaves entitlement changes separate', async () => {
    const http = vi.fn(async (url: string) => {
      if (url.includes('/vip/orders')) return Response.json({ orders: [{ id:'ord1', coach_user_id:'c1', out_trade_no:'MP123', status:'paid', kind:'open', tier:'growth', channel:'wechat', payable_cents:44900 }] })
      if (url.includes('/vip/coupons')) return Response.json({coupons:[]})
      return Response.json({applications:[]})
    })
    vi.stubGlobal('fetch', http)
    await act(async () => root.render(<AdminWorkspace onLogout={vi.fn()}/>))
    await act(async () => button(host.querySelector('nav')!, 'VIP').click())
    await act(async () => button(host, '订单').click())
    await act(async () => button(host, '标记已退款').click())
    const note = host.querySelector<HTMLInputElement>('[aria-label="退款备注"]')!
    await act(async () => type(note, '商户后台已原路退款'))
    await act(async () => button(host, '确认标记').click())
    expect(http).toHaveBeenCalledWith('/api/admin/vip/orders/ord1/refund', expect.objectContaining({ method:'POST', body:JSON.stringify({note:'商户后台已原路退款'}) }))
    expect(http.mock.calls.some(([url]) => url.includes('/entitlement'))).toBe(false)
  })

  it('generates a coupon and disables the returned code', async () => {
    let created = false, disabled = false
    const http = vi.fn(async (url:string, init?:RequestInit) => {
      if (url.endsWith('/disable')) { disabled = true; return Response.json({}) }
      if (url.endsWith('/coupons') && init?.method === 'POST') { created = true; return Response.json({}, {status:201}) }
      if (url.includes('/vip/coupons?')) return Response.json({coupons:created ? [{id:'coupon1',code:'TEST20',percent_off:20,valid_from:'2026-12-01',valid_until:'2026-12-31',max_uses:2,disabled_at:disabled ? '2026-12-03' : null}] : []})
      return Response.json({applications:[]})
    })
    vi.stubGlobal('fetch', http)
    await act(async () => root.render(<AdminWorkspace onLogout={vi.fn()}/>))
    await act(async () => button(host.querySelector('nav')!, 'VIP').click())
    await act(async () => button(host,'优惠码').click())
    const form = host.querySelector('form')!
    for (const [key,value] of Object.entries({percent:'20',from:'2026-12-01',until:'2026-12-31',max:'2'})) (form.elements.namedItem(key) as HTMLInputElement).value = value
    await act(async () => form.requestSubmit())
    expect(http).toHaveBeenCalledWith('/api/admin/vip/coupons',expect.objectContaining({body:JSON.stringify({percent_off:20,valid_from:'2026-12-01',valid_until:'2026-12-31',max_uses:2,note:null})}))
    expect(host.textContent).toContain('TEST20')
    await act(async () => button(host,'停用').click())
    expect(host.textContent).toContain('已停用')
  })

  it('changes a trial date without overwriting concurrently purchased VIP fields', async () => {
    const http = vi.fn(async (url:string) => {
      if (url.endsWith('/entitlement')) return Response.json({entitlement:{vip_tier:'growth',vip_student_limit:25,vip_until:'2026-12-10',trial_until:null,legacy_free_until:null},resolved:{status:'vip',studentLimit:25,until:'2026-12-10'},events:[]})
      return Response.json({applications:[]})
    })
    vi.stubGlobal('fetch', http)
    await act(async () => root.render(<AdminWorkspace onLogout={vi.fn()}/>))
    await act(async () => button(host.querySelector('nav')!, 'VIP').click())
    const coach = host.querySelector<HTMLSelectElement>('.vip-admin select')!
    await act(async () => { coach.value='c1'; coach.dispatchEvent(new Event('change',{bubbles:true})) })
    const form = host.querySelector('form')!
    ;(form.elements.namedItem('trial') as HTMLInputElement).value = '2026-12-25'
    ;(form.elements.namedItem('note') as HTMLInputElement).value = '补试用期限'
    await act(async () => form.requestSubmit())
    expect(http).toHaveBeenCalledWith('/api/admin/coaches/c1/entitlement',expect.objectContaining({method:'PUT',body:JSON.stringify({note:'补试用期限',trial_until:'2026-12-25'})}))
  })

  it('imports a CSV roster and displays counts and expandable skip reasons', async () => {
    mockReviews()
    await openReviews()
    expect(host.textContent).toContain('林教练')
    expect(host.textContent).toContain('阿林')
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(input).not.toBeNull()
    const file = new File(['姓名/称呼,网名\n林教练,阿林'], 'roster.csv', { type: 'text/csv' })
    Object.defineProperty(input, 'files', { value: [file] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 30)) })
    expect(host.textContent).toContain('新建 3 · 更新 1 · 跳过 2')
    expect(host.querySelector('details')?.textContent).toContain('第 5 行：示例行')
    expect(host.querySelector('details')?.textContent).toContain('第 6 行：字段不完整或格式错误')
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/import', expect.objectContaining({ method: 'POST', body: JSON.stringify({ csv: '姓名/称呼,网名\n林教练,阿林' }) }))
  })

  it('searches and filters roster, edits all fields and takes down or restores a coach', async () => {
    mockReviews()
    await openReviews()
    const search = host.querySelector<HTMLInputElement>('input[placeholder="搜索姓名、网名或抖音号"]')!
    await act(async () => { type(search, 'lin'); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/coaches?status=published&q=lin', expect.anything())
    await act(async () => { button(host, '编辑').click(); await settle() })
    const form = host.querySelector('form')!
    const name = form.querySelector<HTMLInputElement>('input[name="name"]')!
    await act(async () => { type(name, '林老师'); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/coaches/listed-1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: '林老师', nickname: '阿林', gender: '男', douyin_handle: 'lin', douyin_url: 'https://www.douyin.com/user/lin', province: '浙江', city: '杭州', gyms: ['无'], teaching_mode: '线上', best_total_kg: 600, competition_class: '83kg', equipment: '无装备', certifications: null, coaching_years: 5 }) }))
    await act(async () => { button(host, '下架').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/coaches/listed-1/status', expect.objectContaining({ method: 'POST', body: '{"status":"hidden"}' }))
    await act(async () => { button(host, '已下架').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/coaches?status=hidden&q=lin', expect.anything())
    await act(async () => { button(host, '恢复上线').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/coaches/listed-1/status', expect.objectContaining({ method: 'POST', body: '{"status":"published"}' }))
  })

  it('renders pending coaches and posts approve or reject with an optional reason', async () => {
    mockReviews()
    await openReviews('待审核')
    expect(host.textContent).toContain('林教练')
    expect(host.textContent).toContain('600.00')
    await act(async () => { button(host, '通过').click(); button(host, '通过').click(); await settle() })
    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).endsWith('/submissions/listed-1/decision') && init?.method === 'POST')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/submissions/listed-1/decision', expect.objectContaining({ method: 'POST', body: '{"action":"approve"}' }))
    const reason = host.querySelector<HTMLInputElement>('input[placeholder="拒绝理由（选填）"]')!
    await act(async () => { type(reason, '信息需要补充'); await settle() })
    await act(async () => { button(host, '拒绝').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/submissions/listed-1/decision', expect.objectContaining({ method: 'POST', body: '{"action":"reject","reason":"信息需要补充"}' }))
  })

  it('renders report text, reasons, count and red overdue badge; keeps or deletes using review ID', async () => {
    mockReviews()
    await openReviews('举报')
    expect(host.textContent).toContain('这是一段需要核对的点评原文')
    expect(host.textContent).toContain('泄露隐私')
    expect(host.textContent).toContain('泄露地址')
    expect(host.textContent).toContain('举报 2 次')
    expect(host.textContent).toContain('已等待 4 天 0 小时')
    const badge = [...host.querySelectorAll('span')].find(item => item.textContent === '已超期')!
    expect(badge).toBeDefined()
    expect(badge.style.color).toBe('rgb(168, 30, 23)')
    expect(host.textContent).toContain('不计入平均分')
    await act(async () => { button(host, '保留').click(); button(host, '保留').click(); await settle() })
    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).endsWith('/reports/review-1/decision') && init?.method === 'POST')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/reports/review-1/decision', expect.objectContaining({ method: 'POST', body: '{"action":"keep"}' }))
    await act(async () => { button(host, '删除点评').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/reports/review-1/decision', expect.objectContaining({ method: 'POST', body: '{"action":"delete"}' }))
  })

  it('renders blocked words and supports adding and deleting', async () => {
    mockReviews()
    await openReviews('拦截词表')
    expect(host.textContent).toContain('拦截示意词')
    const word = host.querySelector<HTMLInputElement>('input[aria-label="拦截词"]')!
    await act(async () => { type(word, ' 新词 '); await settle() })
    await act(async () => { button(host, '添加').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/words', expect.objectContaining({ method: 'POST', body: '{"word":"新词"}' }))
    expect(word.value).toBe('')
    await act(async () => { button(host, '删除').click(); await settle() })
    expect(fetch).toHaveBeenCalledWith('/api/admin/coach-reviews/words/word-1', expect.objectContaining({ method: 'DELETE' }))
  })

  it.each([
    ['名录教练', 'coaches', 'coaches', '没有匹配的名录教练'],
    ['待审核', 'submissions', 'coaches', '没有待审核的教练'],
    ['举报', 'reports', 'reports', '没有待处理的举报'],
    ['拦截词表', 'words', 'words', '暂无拦截词'],
  ])('shows loading, errors with retry and empty states for %s', async (page, endpoint, key, empty) => {
    mockReviews()
    const original = vi.mocked(fetch).getMockImplementation()!
    let resolve!: (response: Response) => void
    let fail = true
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (String(url).includes(`/coach-reviews/${endpoint}`)) {
        if (fail) return new Promise<Response>(done => { resolve = done })
        return Promise.resolve(new Response(JSON.stringify({ [key]: [] })))
      }
      return original(url, init)
    })
    await openReviews(page)
    await act(async () => { await new Promise(done => setTimeout(done, 250)) })
    expect(host.querySelector('[data-testid="skeleton-rows"]')).not.toBeNull()
    await act(async () => { resolve(new Response('{"error":"FAILED"}', { status: 500 })); await settle() })
    await act(async () => { await new Promise(done => setTimeout(done, 350)) })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('内容没能加载出来')
    expect(host.textContent).not.toContain(empty)
    fail = false
    await act(async () => { button(host, '重试').click(); await settle() })
    expect(host.textContent).toContain(empty)
  })

  it('surfaces failed writes through the toast and leaves the report available to retry', async () => {
    mockReviews()
    const original = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((url, init) => init?.method === 'POST'
      ? Promise.resolve(new Response('{"error":"COACH_REVIEW_NO_OPEN_REPORTS"}', { status: 409 }))
      : original(url, init))
    await openReviews('举报')
    await act(async () => { button(host, '保留').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('该点评的举报已处理，请刷新列表。')
    expect(host.textContent).toContain('这是一段需要核对的点评原文')
    expect(button(host, '保留').disabled).toBe(false)
  })

  it('does not mark a report overdue when the server says false and explains already deleted reviews', async () => {
    mockReviews()
    const original = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await original(url, init)
      if (!String(url).endsWith('/reports')) return response
      const data = await response.json()
      data.reports[0].overdue = false
      data.reports[0].age_seconds = 259200
      data.reports[0].deleted_at = '2026-11-09'
      return new Response(JSON.stringify(data))
    })
    await openReviews('举报')
    expect(host.textContent).not.toContain('已超期')
    expect(host.textContent).toContain('点评已删除；保留不会恢复点评')
  })

  it('localizes review navigation and fixed equipment options in English', async () => {
    setLocale('en')
    mockReviews()
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host.querySelector('nav')!, 'Coach reviews').click(); await settle() })
    expect(host.textContent).toContain('Import roster (CSV)')
    await act(async () => { button(host, 'Pending review').click(); await settle() })
    expect(host.textContent).toContain('Raw')
    expect(host.textContent).not.toContain('无装备')
    expect(host.textContent).toContain('Online')
  })

  function customFixture() {
    const attributes = { name_en: 'Coach Press', exercise_type: 'accessory', main_lift_family: null, is_competition_lift: false, muscle_groups: ['chest'], equipment: ['barbell'], movement_pattern: ['horizontal_push'] }
    return {
      pending: [{ key: 'press', display_name: '卧推', coach_count: 3, plan_count: 14, rows: [
        { ...attributes, exercise_id: 'c1', name: '卧推', coach_id: 'coach1', coach_name: '王雪', plan_count: 2 },
        { ...attributes, exercise_id: 'c2', name: ' 卧推 ', coach_id: 'coach2', coach_name: '李教练', plan_count: 9, name_en: 'Most Used Press' },
        { ...attributes, exercise_id: 'c3', name: '卧推', coach_id: 'coach3', coach_name: '陈默', plan_count: 3 },
      ] }, { key: 'novel', display_name: '猫牛式', coach_count: 1, plan_count: 1, rows: [
        { ...attributes, exercise_id: 'c4', name: '猫牛式', coach_id: 'coach4', coach_name: '赵教练', plan_count: 1 },
      ] }],
      adopted: [{ official: { id: 'o1', name: '竞技卧推', name_en: 'Competition Bench Press' }, rows: [
        { exercise_id: 'a1', name: '比赛卧推', coach_id: 'coach5', coach_name: '刘教练', plan_count: 7, adopted_at: '2026-10-22T12:40:00' },
      ] }],
    }
  }

  function mockCustom(data = customFixture()) {
    const official = { id: 'o1', name: '竞技卧推', name_en: 'Competition Bench Press', exercise_type: 'main_lift', main_lift_family: 'bench', is_competition_lift: true, muscle_groups: ['chest'], equipment: ['barbell'], movement_pattern: ['horizontal_push'], created_by_coach_id: null }
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).endsWith('/admin/custom-exercises')) return new Response(JSON.stringify(data))
      if (String(url).endsWith('/exercises')) return new Response(JSON.stringify({ exercises: [official, { ...official, id: 'o2', name: '传统硬拉', name_en: 'Deadlift' }] }))
      return new Response(JSON.stringify({ applications: [] }))
    }))
    return data
  }

  async function openCustom() {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '动作库').click(); await settle() })
    await act(async () => { buttonContaining(host, '教练自建').click(); await settle() })
  }

  it('retries failed conflict refreshes inside the dialog without another mutation or losing the draft', async () => {
    mockCustom()
    await openCustom()
    await act(async () => { button(host, '收录').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    await act(async () => { button(dialog, '都不对，收录为新的官方动作').click() })
    await act(async () => { type(dialog.querySelector('[aria-label="官方名称"]')!, '保留输入') })
    const normalFetch = vi.mocked(fetch).getMockImplementation()!
    let failRefresh = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ error: 'EXERCISE_ADOPTION_CONFLICT' }), { status: 409 })
      if (failRefresh && String(url).endsWith('/admin/custom-exercises')) throw new Error('offline')
      return normalFetch(url, init)
    })
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    expect(button(dialog, '收录为新的官方动作').disabled).toBe(true)
    failRefresh = false
    await act(async () => { button(dialog, '重试').click(); await settle() })
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="官方名称"]')?.value).toBe('保留输入')
    expect(button(dialog, '收录为新的官方动作').disabled).toBe(false)
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('retries a conflict against refreshed pending IDs without losing the new official draft', async () => {
    const data = mockCustom()
    await openCustom()
    await act(async () => { button(host, '收录').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    await act(async () => { button(dialog, '都不对，收录为新的官方动作').click() })
    await act(async () => { type(dialog.querySelector('[aria-label="官方名称"]')!, '保留输入') })
    data.pending[0] = { ...data.pending[0], rows: data.pending[0].rows.slice(1), coach_count: 2 }
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'EXERCISE_ADOPTION_CONFLICT' }), { status: 409 }))
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'EXERCISE_ADOPTION_CONFLICT' }), { status: 409 }))
    data.pending.shift()
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(JSON.parse(posts[1][1]!.body as string)).toMatchObject({ exercise_ids: ['c2', 'c3'], new_official: { name: '保留输入' } })
    expect(button(dialog, '收录为新的官方动作').disabled).toBe(true)
    expect(dialog.textContent).toContain('这组动作已全部处理')
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="官方名称"]')?.value).toBe('保留输入')
  })

  it('renders English adoption controls, form, success and undo messages', async () => {
    setLocale('en')
    const data = customFixture()
    data.pending = [{ ...data.pending[0], display_name: 'Bench', rows: data.pending[0].rows.map((row, index) => ({ ...row, name: 'Bench', coach_name: `Coach ${index}` })) }]
    data.adopted = [{ ...data.adopted[0], rows: [{ ...data.adopted[0].rows[0], name: 'My bench', coach_name: 'Alex' }] }]
    mockCustom(data)
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, 'Exercise library').click(); await settle() })
    await act(async () => { buttonContaining(host, 'Coach-created').click(); await settle() })
    await act(async () => { button(host, 'Adopt').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain('Check for an existing official exercise first')
    await act(async () => { buttonContaining(dialog, 'None match').click() })
    expect(dialog.textContent).toContain('Official name')
    expect(dialog.textContent).not.toMatch(/[一-鿿]/)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(dialog, 'Adopt as a new official exercise').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Adopted “Bench” from 3 coaches as an official exercise')
    expect(host.querySelector('[aria-label="Adopted custom exercises"]')?.textContent).not.toMatch(/[一-鿿]/)
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(host, 'Undo').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Undone. Alex’s “My bench” is a custom exercise again.')
  })

  it('undoes one alias without confirmation or duplicate requests and returns it to pending', async () => {
    const data = mockCustom()
    const confirm = vi.spyOn(window, 'confirm')
    await openCustom()
    await act(async () => { buttonContaining(host, '已收录').click() })
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => { button(host, '撤销').click(); button(host, '撤销').click() })
    expect(confirm).not.toHaveBeenCalled()
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(String(posts[0][0])).toContain('/admin/custom-exercises/unadopt')
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ exercise_ids: ['a1'] })
    data.adopted = []
    data.pending.push({ ...data.pending[1], key: 'restored', display_name: '比赛卧推', rows: [{ ...data.pending[1].rows[0], exercise_id: 'a1', name: '比赛卧推', coach_name: '刘教练' }] })
    await act(async () => { finish(new Response('{}')); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已撤销，刘教练的「比赛卧推」恢复为自建动作')
    expect(host.textContent).toContain('没有已收录的自建动作')
    await act(async () => { buttonContaining(host, '待处理').click() })
    expect(host.querySelector('[aria-label="待处理的自建动作"]')?.textContent).toContain('比赛卧推')
    confirm.mockRestore()
  })

  it('opens new directly without candidates and keeps the draft on errors, refreshing conflicts', async () => {
    mockCustom()
    await openCustom()
    await act(async () => { type(host.querySelector('[aria-label="搜索动作名或教练"]')!, '猫牛式') })
    await act(async () => { button(host, '收录').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain('没找到相近的官方动作')
    expect(dialog.textContent).not.toContain('返回推荐')
    await act(async () => { type(dialog.querySelector('[aria-label="官方名称"]')!, '新的猫牛式') })
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'VALIDATION_ERROR' }), { status: 400 }))
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="官方名称"]')?.value).toBe('新的猫牛式')
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('请检查填写内容后重试')
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'EXERCISE_ADOPTION_CONFLICT' }), { status: 409 }))
    await act(async () => { button(dialog, '收录为新的官方动作').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('有动作刚被别处处理过，已刷新列表')
    expect(host.querySelector<HTMLInputElement>('[aria-label="官方名称"]')?.value).toBe('新的猫牛式')
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/admin/custom-exercises'))).toHaveLength(2)
  })

  it('prefills the most used row, preserves edits across modes and validates new official attributes before one POST', async () => {
    mockCustom()
    await openCustom()
    await act(async () => { button(host, '收录').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    await act(async () => { button(dialog, '都不对，收录为新的官方动作').click() })
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="英文名"]')?.value).toBe('Most Used Press')
    await act(async () => { type(dialog.querySelector('[aria-label="官方名称"]')!, '新官方卧推') })
    await act(async () => { buttonContaining(dialog, '返回推荐的官方动作').click() })
    await act(async () => { button(dialog, '都不对，收录为新的官方动作').click() })
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="官方名称"]')?.value).toBe('新官方卧推')
    expect(dialog.querySelector('[aria-label="主项家族"]')).toBeNull()
    await act(async () => { button(dialog, '主项').click() })
    expect(dialog.querySelector('[aria-label="主项家族"]')).not.toBeNull()
    const competition = dialog.querySelector<HTMLInputElement>('[aria-label="竞技动作"]')!
    await act(async () => { competition.click(); button(dialog, '卧推').click() })
    await act(async () => { button(dialog, '主项变式').click() })
    expect(dialog.querySelector('[aria-label="竞技动作"]')).toBeNull()
    await act(async () => { button(dialog, '辅助动作').click() })
    expect(dialog.querySelector('[aria-label="主项家族"]')).toBeNull()
    await act(async () => { button(dialog, '胸').click() })
    expect(button(dialog, '收录为新的官方动作').disabled).toBe(true)
    await act(async () => { button(dialog, '胸').click(); button(dialog, '杠铃').click() })
    expect(button(dialog, '收录为新的官方动作').disabled).toBe(true)
    await act(async () => { button(dialog, '哑铃').click() })
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(dialog, '收录为新的官方动作').click(); button(dialog, '收录为新的官方动作').click(); await settle() })
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ exercise_ids: ['c1', 'c2', 'c3'], new_official: {
      name: '新官方卧推', name_en: 'Most Used Press', exercise_type: 'accessory', main_lift_family: null, is_competition_lift: false, muscle_groups: ['chest'], equipment: ['dumbbell'], movement_pattern: ['horizontal_push'],
    } })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已把 3 位教练的「卧推」收录为官方动作')
  })

  it('adopts all grouped rows into the selected official once, then refreshes both tables and counts', async () => {
    const data = mockCustom()
    await openCustom()
    await act(async () => { button(host, '收录').click(); await settle() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain('3 位教练 · 2 种写法 · 14 份计划')
    expect(dialog.querySelector<HTMLInputElement>('input[type="radio"]')?.checked).toBe(true)
    expect(dialog.textContent).toContain('最像')
    await act(async () => { type(dialog.querySelector('[aria-label="搜索其他官方动作"]')!, '不存在') })
    expect(buttonContaining(dialog, '归到').disabled).toBe(true)
    await act(async () => { type(dialog.querySelector('[aria-label="搜索其他官方动作"]')!, 'Deadlift') })
    const radio = dialog.querySelector<HTMLInputElement>('input[type="radio"]')!
    await act(async () => { radio.click() })
    let finish!: (response: Response) => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => { button(dialog, '归到「传统硬拉」').click(); button(dialog, '归到「传统硬拉」').click() })
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts).toHaveLength(1)
    expect(String(posts[0][0])).toContain('/admin/custom-exercises/adopt')
    expect(JSON.parse(posts[0][1]!.body as string)).toEqual({ exercise_ids: ['c1', 'c2', 'c3'], target_exercise_id: 'o2' })
    data.pending.shift()
    data.adopted.push({ official: { id: 'o2', name: '传统硬拉', name_en: 'Deadlift' }, rows: [{ exercise_id: 'c1', name: '卧推', coach_id: 'coach1', coach_name: '王雪', plan_count: 2, adopted_at: '2026-10-22T12:40:00' }] })
    await act(async () => { finish(new Response('{}')); await settle() })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已把 3 位教练的「卧推」归到「传统硬拉」')
    expect(buttonContaining(host, '已收录').getAttribute('aria-pressed')).toBe('true')
    expect(buttonContaining(host, '待处理').textContent).toBe('待处理 1')
    expect(buttonContaining(host, '已收录').textContent).toBe('已收录 2')
    expect(api.exerciseUsage).toHaveBeenCalledTimes(2)
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/exercises'))).toHaveLength(2)
  })

  it('shows adoption segments, grouped spellings in server order, coach search and adopted aliases', async () => {
    mockCustom()
    await openCustom()
    expect(buttonContaining(host, '官方').textContent).toBe('官方 2')
    expect(buttonContaining(host, '教练自建').textContent).toBe('教练自建 3')
    expect(buttonContaining(host, '待处理').textContent).toBe('待处理 2')
    expect(buttonContaining(host, '已收录').textContent).toBe('已收录 1')
    const table = host.querySelector('[aria-label="待处理的自建动作"]')!
    expect(table.textContent).toContain('2 种写法：卧推、 卧推 ')
    expect(table.textContent).toContain('王雪、李教练 等 3 位')
    expect(table.textContent).toContain('1 种写法')
    expect(table.textContent!.indexOf('卧推')).toBeLessThan(table.textContent!.indexOf('猫牛式'))
    await act(async () => { type(host.querySelector('[aria-label="搜索动作名或教练"]')!, '陈默') })
    expect(table.textContent).toContain('卧推')
    expect(table.textContent).not.toContain('猫牛式')
    await act(async () => { type(host.querySelector('[aria-label="搜索动作名或教练"]')!, ''); buttonContaining(host, '已收录').click() })
    expect(host.textContent).toContain('1 位教练的叫法挂在这里')
    expect(host.textContent).toContain('叫「比赛卧推」')
    expect(host.textContent).toContain('10-22 12:40')
  })

  it('renders Taiwan adoption copy and preserves coach names and aliases through creation and undo', async () => {
    setLocale('zh-Hant')
    const data = mockCustom()
    // Ownership-free admin DTOs carry server-localized official names (018).
    data.adopted[0].official.name = '競技臥推'
    const userContent = ['卧推', ' 卧推 ', '李教练', '陈默', '猫牛式', '赵教练', '刘教练', '比赛卧推'].sort((a, b) => b.length - a.length)
    const simplified = new Set(simplifiedOnly)
    const expectTraditionalCopy = () => {
      const copy = userContent.reduce((text, value) => text.replaceAll(value, ''), host.innerHTML)
      expect([...new Set([...copy].filter(char => simplified.has(char)))]).toEqual([])
    }
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '動作庫').click(); await settle() })
    await act(async () => { buttonContaining(host, '教練自建').click(); await settle() })
    expect(host.textContent).toContain('課表數')
    expect(host.textContent).toContain('王雪、李教练 等 3 位')
    expectTraditionalCopy()
    await act(async () => { button(host, '收錄').click() })
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toContain('收錄「卧推」')
    expect(dialog.textContent).toContain('3 位教練 · 2 種寫法 · 14 份課表')
    expect(dialog.textContent).toContain('歸到「競技臥推」')
    expectTraditionalCopy()
    await act(async () => { button(dialog, '都不對，收錄為新的官方動作').click() })
    expect(dialog.textContent).toContain('收錄為新的官方動作 · 已按用得最多的那條預填')
    expect(dialog.querySelector<HTMLInputElement>('[aria-label="官方名稱"]')?.value).toBe(' 卧推 ')
    expectTraditionalCopy()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(dialog, '收錄為新的官方動作').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已把 3 位教練的「卧推」收錄為官方動作')
    expect(host.textContent).toContain('叫「比赛卧推」')
    expectTraditionalCopy()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}'))
    await act(async () => { button(host, '復原').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已復原，刘教练的「比赛卧推」恢復為自建動作')
    expectTraditionalCopy()
    const posts = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts).toHaveLength(2)
    for (const [, init] of posts) expect(new Headers(init?.headers).get('X-MeetPR-Locale')).toBe('zh-Hant')
  })

  it('renders the redesigned admin pages and review flow in Taiwan Chinese while preserving applicant content', async () => {
    setLocale('zh-Hant')
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-10-22T13:00:00Z').getTime())
    const applicant = { id: 'app-1', name: '张教练', email: 'zhang@example.test', contact: '微信联系', student_count: 12, device: 'both', status: 'pending', created_at: '2026-10-22T12:58:00Z' }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/approve')) return new Response(JSON.stringify({ welcome_email_sent: false }))
      if (url.endsWith('/resend')) return new Response(JSON.stringify({ welcome_email_sent: true }))
      return new Response(JSON.stringify({ applications: [applicant] }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = { id: 'c1', displayName: 'Alex', role: 'coach', email: 'alex@example.test', phone: null, createdAt: '2026-10-22', relation: null }
    api.users.mockResolvedValue({ users: [user] })
    api.user.mockResolvedValue({ user, relations: [], plans: [{ name: 'Hidden plan' }] })
    api.bindings.mockResolvedValue({ bindings: ['accepted', 'pending', 'rejected', 'expired', 'cancelled'].map((status, i) => ({ id: String(i), coachId: 'c1', coachName: 'Alex', studentId: `s${i}`, studentName: `Athlete ${i}`, status, submittedAt: '2026-10-21', respondedAt: null })) })
    api.exerciseUsage.mockResolvedValue({ exercises: [{ exercise_id: 'e1', name: '競技深蹲', name_en: 'Competition Squat', exercise_type: 'main_lift', plan_count: 1, coach_count: 1 }] })
    const simplified = new Set(simplifiedOnly)
    const expectTraditionalCopy = () => {
      // User-authored values must stay intact; scan only the surrounding UI copy.
      const copy = host.innerHTML.replaceAll(applicant.name, '').replaceAll(applicant.contact, '')
      expect([...new Set([...copy].filter(char => simplified.has(char)))]).toEqual([])
    }
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    expect(host.textContent).toContain('2 分鐘前提交')
    expect(host.textContent).toContain('张教练 申請成為教練')
    expectTraditionalCopy()
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教練申請').click(); await settle() })
    expect(host.textContent).toContain('學員裝置')
    expect(host.textContent).toContain('微信联系')
    expectTraditionalCopy()
    await act(async () => { button(host, '拒絕').click(); await settle() })
    expect(host.querySelector('dialog')?.textContent).toContain('拒絕张教练的教練申請？')
    expectTraditionalCopy()
    await act(async () => { button(host, '取消').click(); button(host, '通過').click(); await settle() })
    expect(host.querySelector('dialog')?.textContent).toContain('通過张教练的教練申請？')
    expect(host.querySelector('dialog')?.textContent).toContain('用 zhang@example.test 建立教練帳號')
    expectTraditionalCopy()
    await act(async () => { button(host, '確認通過').click(); await settle() })
    expect(host.textContent).toContain('沒有待處理的申請')
    expectTraditionalCopy()
    await act(async () => { buttonContaining(host, '已通過1').click(); await settle() })
    expect(host.textContent).toContain('郵件未送達')
    expectTraditionalCopy()
    await act(async () => { button(host, '重發郵件').click(); await settle() })
    expect(host.textContent).toContain('已重新發送郵件')
    expect(host.textContent).not.toContain('郵件未送達')
    for (const label of ['已拒絕0', '全部1']) {
      await act(async () => { buttonContaining(host, label).click(); await settle() })
      expectTraditionalCopy()
    }
    await act(async () => { button(host, '使用者').click(); await settle() })
    expectTraditionalCopy()
    await act(async () => { buttonContaining(host, 'Alex教練').click(); await settle() })
    expect(host.textContent).toContain('繫結記錄生效 1 · 共 5 條')
    expect(host.textContent).not.toContain('Hidden plan')
    expect(host.textContent).toContain('2026-10-21')
    expectTraditionalCopy()
    await act(async () => { button(host, '動作庫').click(); await settle() })
    expect(host.textContent).toContain('競技深蹲')
    expectTraditionalCopy()
  })

  it('opens overview with four navigation items, shared pending counts and four key figures', async () => {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    const nav = host.querySelector('nav')!
    expect([...nav.querySelectorAll('button')].filter(b => !b.getAttribute('aria-label')).map(b => b.textContent)).toEqual(['总览', '教练申请2', '用户', '动作库', '举报', '教练点评', 'VIP'])
    expect(host.textContent).not.toContain('计划总览')
    expect(nav.textContent).not.toContain('绑定关系')
    const overview = host.querySelector<HTMLElement>('[data-testid="admin-overview"]')!
    expect(overview).not.toBeNull()
    expect(overview.textContent).toContain('待办2')
    expect(overview.textContent).toContain('王雪 申请成为教练')
    expect(overview.textContent).toContain('学员 12 人 · iPhone · ')
    expect(overview.textContent).toContain('陈默 申请成为教练')
    const figures = overview.querySelector('[aria-label="关键数字"]')!
    expect([...figures.children].map(n => n.firstElementChild?.textContent)).toEqual(['教练', '学员', '生效绑定', '待审申请'])
    expect(overview.textContent).not.toContain('已发布计划')
    expect(overview.textContent).not.toContain('最近计划')
    await act(async () => { buttonContaining(overview, '去审核').click(); await settle() })
    expect(host.querySelector('[aria-pressed="true"]')?.textContent).toContain('待处理')
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/coach-applications'))).toHaveLength(1)
  })

  it('shows all binding states newest first, counts only this user and opens either counterpart without plans', async () => {
    api.user.mockResolvedValueOnce({ user: { id: 'c1', displayName: '教练甲', role: 'coach', email: 'coach@example.test', phone: null, createdAt: '2026-10-22' }, relations: [{ userId: 'legacy', displayName: '旧关系', role: 'coached_student', bondAcceptedAt: '2026-10-21' }], plans: [{ id: 'p1', name: '力量积累', status: 'published', weeks: 4, createdAt: '2026-10-20' }] })
    api.user.mockResolvedValueOnce({ user: { id: 's1', displayName: '学员乙', role: 'coached_student', email: 'athlete@example.test', phone: null, createdAt: '2026-10-22' }, relations: [], plans: [{ id: 'p2', name: '学员计划', status: 'draft', weeks: 6, createdAt: '2026-10-20' }] })
    api.bindings.mockResolvedValue({ bindings: [
      { id: 'accepted', coachId: 'c1', coachName: '教练甲', studentId: 's1', studentName: '学员乙', status: 'accepted', submittedAt: '2026-10-20T12:00:00Z', respondedAt: '2026-10-21T12:00:00Z' },
      { id: 'expired', coachId: 'c1', coachName: '教练甲', studentId: 's2', studentName: '过期学员', status: 'expired', submittedAt: '2026-10-18T12:00:00Z', respondedAt: null },
      { id: 'unrelated', coachId: 'c2', coachName: '其他教练', studentId: 's9', studentName: '无关学员', status: 'accepted', submittedAt: '2026-10-23T12:00:00Z', respondedAt: '2026-10-23' },
      { id: 'pending', coachId: 'c1', coachName: '教练甲', studentId: 's3', studentName: '待处理学员', status: 'pending', submittedAt: '2026-10-22T12:00:00Z', respondedAt: null },
      { id: 'cancelled', coachId: 'c1', coachName: '教练甲', studentId: 's4', studentName: '取消学员', status: 'cancelled', submittedAt: '2026-10-19T12:00:00Z', respondedAt: '2026-10-20' },
      { id: 'rejected', coachId: 'c1', coachName: '教练甲', studentId: 's5', studentName: '拒绝学员', status: 'rejected', submittedAt: '2026-10-21T12:00:00Z', respondedAt: '2026-10-22' },
    ] })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '用户').click(); await settle() })
    await act(async () => { buttonContaining(host, '教练甲教练').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-user-detail"]')!
    expect(page.textContent).toContain('邮箱coach@example.test')
    expect(page.textContent).not.toMatch(/计划|力量积累|已发布|4 周|旧关系|名下学员|无关学员/)
    expect(page.textContent).toContain('绑定记录生效 1 · 共 5 条')
    expect(page.textContent).toContain('学员状态发起响应')
    const rows = [...page.querySelectorAll<HTMLButtonElement>('.overflow-x-auto button')]
    expect(rows.map(row => row.firstElementChild?.textContent)).toEqual(['待处理学员', '拒绝学员', '学员乙', '取消学员', '过期学员'])
    expect(rows.map(row => row.children[1]?.textContent)).toEqual(['待处理', '已拒绝', '已接受', '已取消', '已过期'])
    expect(rows[0].textContent).toContain('2026-10-22—')
    expect(rows[2].textContent).toContain('2026-10-202026-10-21')
    await act(async () => { rows[2].click(); await settle() })
    expect(api.user).toHaveBeenLastCalledWith('s1')
    const studentPage = host.querySelector<HTMLElement>('[data-testid="admin-user-detail"]')!
    expect(studentPage.textContent).toContain('教练状态发起响应')
    expect(studentPage.textContent).toContain('生效 1 · 共 1 条')
    expect(studentPage.textContent).not.toMatch(/计划|6 周|草稿|过期学员/)
    await act(async () => { buttonContaining(studentPage, '教练甲').click(); await settle() })
    expect(api.user).toHaveBeenLastCalledWith('c1')
  })

  it('renders English binding history and all status labels without Chinese copy', async () => {
    setLocale('en')
    api.user.mockResolvedValue({ user: { id: 'c1', displayName: 'Alex', role: 'coach', email: 'alex@example.test', phone: null, createdAt: '2026-10-22' }, relations: [], plans: [] })
    api.bindings.mockResolvedValue({ bindings: ['accepted', 'pending', 'rejected', 'expired', 'cancelled'].map((status, i) => ({ id: String(i), coachId: 'c1', coachName: 'Alex', studentId: `s${i}`, studentName: `Athlete ${i}`, status, submittedAt: '2026-10-21', respondedAt: null })) })
    api.users.mockResolvedValue({ users: [{ id: 'c1', displayName: 'Alex', role: 'coach', email: 'alex@example.test', phone: null, createdAt: '2026-10-22', relation: null }] })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, 'Users').click(); await settle() })
    await act(async () => { buttonContaining(host, 'AlexCoach').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-user-detail"]')!
    expect(page.textContent).toContain('Link historyActive 1 · Total 5')
    expect(page.textContent).toContain('AthleteStatusRequestedResponded')
    for (const label of ['Accepted', 'Pending', 'Rejected', 'Expired', 'Cancelled']) expect(page.textContent).toContain(label)
    expect(host.textContent).not.toMatch(/[一-鿿]/)
    expect(page.textContent).not.toMatch(/Related plans|Summary only/)
  })

  it('retries failed bindings without claiming an empty history and refreshes records with the detail', async () => {
    api.bindings.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '用户').click(); await settle() })
    await act(async () => { buttonContaining(host, '教练甲教练').click(); await settle() })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('内容没能加载出来')
    expect(host.textContent).not.toContain('生效 0')
    expect(host.textContent).not.toContain('暂无绑定学员')
    await act(async () => { button(host, '重试').click(); await settle() })
    expect(host.textContent).toContain('生效 0 · 共 0 条')
    expect(host.textContent).toContain('暂无绑定学员。')
    api.bindings.mockResolvedValue({ bindings: [{ id: 'new', coachId: 'c1', coachName: '教练甲', studentId: 's1', studentName: '新学员', status: 'pending', submittedAt: '2026-10-22', respondedAt: null }] })
    await act(async () => { button(host, '刷新').click(); await settle() })
    expect(host.textContent).toContain('生效 0 · 共 1 条')
    expect(host.textContent).toContain('新学员待处理')
    expect(api.user).toHaveBeenCalledTimes(2)
    expect(api.bindings).toHaveBeenCalledTimes(3)
  })

  it('confirms approval once, updates shared counts, tracks approval and clears failed mail after resend', async () => {
    localStorage.setItem('mpw.accessToken', 'test')
    localStorage.setItem('mpw.sessionId', 'admin-test')
    confirmLoginTerms()
    const fetcher = vi.mocked(fetch)
    const getApplications = fetcher.getMockImplementation()!
    fetcher.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/events/config')) return Response.json({ enabled: true, sample_rate: 1 })
      if (String(url).endsWith('/approve')) return new Response(JSON.stringify({ welcome_email_sent: false }))
      if (init?.method === 'POST') return new Response(JSON.stringify({ welcome_email_sent: true }))
      return getApplications(url, init)
    })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-applications"]')!
    await act(async () => { button(page, '通过').click(); await settle() })
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
    const dialog = host.querySelector<HTMLElement>('dialog, [role="dialog"]')!
    expect(dialog.textContent).toContain('通过王雪的教练申请？')
    expect(dialog.textContent).toContain('用 wang@example.test 创建教练账号')
    expect(dialog.textContent).toContain('生成永久邀请码')
    expect(dialog.textContent).toContain('发送欢迎邮件')
    await act(async () => { button(dialog, '确认通过').click(); button(dialog, '确认通过').click(); await settle() })
    expect(fetcher.mock.calls.filter(([url, init]) => String(url).endsWith('/app-1/approve') && init?.method === 'POST')).toHaveLength(1)
    expect(page.querySelector('tbody')!.textContent).not.toContain('王雪')
    expect(host.querySelector('nav')!.textContent).toContain('教练申请1')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('已通过王雪的申请，但欢迎邮件没发出去')
    const events = fetcher.mock.calls.filter(([url]) => String(url).endsWith('/events'))
    expect(events).toHaveLength(1)
    expect(JSON.parse(String(events[0][1]?.body)).events[0].name).toBe('coach_application_approved')
    await act(async () => { buttonContaining(page, '已通过').click(); await settle() })
    expect(page.querySelector('tbody')!.textContent).toContain('邮件未送达')
    await act(async () => { button(page, '重发邮件').click(); await settle() })
    expect(fetcher.mock.calls.filter(([url, init]) => String(url).endsWith('/app-1/resend') && init?.method === 'POST')).toHaveLength(1)
    expect(page.querySelector('tbody')!.textContent).not.toContain('邮件未送达')
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已重新发送邮件')
    await act(async () => { button(host.querySelector('nav')!, '总览').click(); await settle() })
    const overview = host.querySelector('[data-testid="admin-overview"]')!
    expect(overview.textContent).toContain('待办1')
    expect(overview.textContent).not.toContain('王雪 申请成为教练')
    expect(overview.textContent).toContain('陈默 申请成为教练')
  })

  it('keeps a student-email application pending when review fails', async () => {
    const fetcher = vi.mocked(fetch)
    const getApplications = fetcher.getMockImplementation()!
    fetcher.mockImplementation(async (url, init) => init?.method === 'POST'
      ? new Response(JSON.stringify({ error: 'COACH_APPLICATION_EMAIL_IS_STUDENT' }), { status: 409 })
      : getApplications(url, init))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-applications"]')!
    await act(async () => { button(page, '通过').click(); await settle() })
    await act(async () => { button(host, '确认通过').click(); await settle() })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('该邮箱已是学员账号')
    expect(page.querySelector('tbody')!.textContent).toContain('王雪')
    expect(page.querySelector('[aria-pressed="true"]')?.textContent).toBe('待处理2')
    expect(host.querySelector('nav')!.textContent).toContain('教练申请2')
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith('/events'))).toHaveLength(0)
  })

  it('cancels rejection without posting, then confirms once and supports failed result-email resend', async () => {
    const fetcher = vi.mocked(fetch)
    const getApplications = fetcher.getMockImplementation()!
    fetcher.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/reject')) return new Response(JSON.stringify({ result_email_sent: false }))
      if (init?.method === 'POST') return new Response(JSON.stringify({ result_email_sent: true }))
      return getApplications(url, init)
    })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-applications"]')!
    await act(async () => { button(page, '拒绝').click(); await settle() })
    expect(host.querySelector('dialog')?.textContent).toContain('拒绝王雪的教练申请？')
    expect(host.querySelector('dialog')?.textContent).toContain('将发送结果邮件。')
    await act(async () => { button(host, '取消').click(); await settle() })
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
    await act(async () => { button(page, '拒绝').click(); await settle() })
    await act(async () => { button(host, '确认拒绝').click(); button(host, '确认拒绝').click(); await settle() })
    expect(fetcher.mock.calls.filter(([url, init]) => String(url).endsWith('/app-1/reject') && init?.method === 'POST')).toHaveLength(1)
    expect(page.querySelector('tbody')!.textContent).not.toContain('王雪')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('已拒绝王雪的申请，但结果邮件没发出去')
    await act(async () => { buttonContaining(page, '已拒绝').click(); await settle() })
    expect(page.querySelector('tbody')!.textContent).toContain('邮件未送达')
    await act(async () => { button(page, '重发邮件').click(); await settle() })
    expect(page.querySelector('tbody')!.textContent).not.toContain('邮件未送达')
    expect(host.querySelector('[role="status"]')?.textContent).toBe('已重新发送邮件')
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith('/events'))).toHaveLength(0)
  })

  it('filters all four application states, searches name or email and sorts newest first', async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ applications: [
      { id: 'old', name: '旧申请', email: 'old@example.test', contact: '', student_count: 0, device: 'android', status: 'pending', created_at: '2026-10-20T09:00:00Z' },
      { id: 'approved', name: '已审教练', email: 'approved@example.test', contact: 'wechat', student_count: 8, device: 'iphone', status: 'approved', created_at: '2026-10-22T09:00:00Z' },
      { id: 'new', name: '新申请', email: 'new@example.test', contact: '', student_count: 3, device: 'both', status: 'pending', created_at: '2026-10-21T09:00:00Z' },
      { id: 'rejected', name: '拒绝申请', email: 'rejected@example.test', contact: '', student_count: 1, device: 'android', status: 'rejected', created_at: '2026-10-19T09:00:00Z' },
    ] })))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-applications"]')!
    const names = () => [...page.querySelectorAll('tbody tr')].map(row => row.querySelector('td span')?.textContent)
    expect([...page.querySelectorAll('th')].map(th => th.textContent)).toContain('学员设备')
    expect(names()).toEqual(['新申请', '旧申请'])
    expect(page.textContent).toContain('iPhone 和安卓')
    expect(page.textContent).toContain('安卓')
    expect(page.textContent).toContain('—')
    for (const [label, expected] of [['已通过1', ['已审教练']], ['已拒绝1', ['拒绝申请']], ['全部4', ['已审教练', '新申请', '旧申请', '拒绝申请']]] as const) {
      await act(async () => { button(page, label).click(); await settle() })
      expect(names()).toEqual(expected)
    }
    const search = page.querySelector<HTMLInputElement>('input')!
    await act(async () => { type(search, ' APPROVED@EXAMPLE.TEST '); await settle() })
    expect(names()).toEqual(['已审教练'])
    await act(async () => { type(search, '新申请'); await settle() })
    expect(names()).toEqual(['新申请'])
    await act(async () => { type(search, 'missing'); await settle() })
    expect(page.textContent).toContain('没有匹配的申请')
    await act(async () => { type(search, ''); button(page, '待处理2').click(); await settle() })
    expect(names()).toEqual(['新申请', '旧申请'])
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
  })

  it('never labels a failed linked-user load with the previous user identity', async () => {
    api.bindings.mockResolvedValue({ bindings: [{ id: 'b1', coachId: 'c1', coachName: '教练甲', studentId: 's1', studentName: '学员乙', status: 'accepted', submittedAt: '2026-10-21', respondedAt: '2026-10-21' }] })
    api.user.mockResolvedValueOnce({ user: { id: 'c1', displayName: '教练甲', role: 'coach', email: 'coach@example.test', phone: null, createdAt: '2026-10-22' }, relations: [{ userId: 's1', displayName: '学员乙', role: 'coached_student', bondAcceptedAt: '2026-10-21' }], plans: [] })
    let rejectUser!: (reason: Error) => void
    api.user.mockImplementationOnce(() => new Promise((_, reject) => { rejectUser = reject }))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '用户').click(); await settle() })
    await act(async () => { buttonContaining(host, '教练甲教练').click(); await settle() })
    await act(async () => { buttonContaining(host, '学员乙').click(); await settle() })
    expect(host.querySelector('header')?.textContent).toContain('学员乙')
    expect(host.querySelector('header')?.textContent).not.toContain('教练甲')
    await act(async () => { rejectUser(new Error('offline')); await settle() })
    expect(host.querySelector('header')?.textContent).toContain('学员乙')
    expect(host.querySelector('header')?.textContent).not.toContain('教练甲')
  })

  it('keeps failed-mail markers across navigation and clears them on refresh', async () => {
    const item = { id: 'app-1', name: '王雪', email: 'wang@example.test', contact: '', student_count: 12, device: 'iphone', status: 'pending', created_at: '2026-10-22T12:58:00Z' }
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') { item.status = 'approved'; return new Response(JSON.stringify({ welcome_email_sent: false })) }
      return new Response(JSON.stringify({ applications: [item] }))
    })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    await act(async () => { button(host, '通过').click(); await settle() })
    await act(async () => { button(host, '确认通过').click(); await settle() })
    expect(host.textContent).toContain('没有待处理的申请')
    await act(async () => { button(host.querySelector('nav')!, '总览').click(); await settle() })
    expect(host.textContent).toContain('没有待办')
    await act(async () => { buttonContaining(host.querySelector('nav')!, '教练申请').click(); await settle() })
    await act(async () => { buttonContaining(host, '已通过').click(); await settle() })
    expect(host.querySelector('tbody')!.textContent).toContain('邮件未送达')
    await act(async () => { button(host, '刷新').click(); await settle() })
    expect(host.querySelector('tbody')!.textContent).not.toContain('邮件未送达')
    expect(host.querySelector('tbody')!.textContent).toContain('已通过')
  })

  it('renders English overview, application filters, confirmation and success messages without untranslated copy', async () => {
    setLocale('en')
    api.users.mockResolvedValue({ users: [] })
    vi.mocked(fetch).mockImplementation(async (_url, init) => new Response(JSON.stringify(init?.method === 'POST' ? { welcome_email_sent: true } : { applications: [{ id: 'app', name: 'Alex', email: 'alex@example.test', contact: '', student_count: 2, device: 'android', status: 'pending', created_at: '2026-10-22T12:00:00Z' }] })))
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    expect(host.textContent).not.toMatch(/[一-鿿]/)
    expect(host.querySelector('h1')?.textContent).toBe('Overview')
    await act(async () => { buttonContaining(host.querySelector('nav')!, 'Coach applications').click(); await settle() })
    expect(host.textContent).not.toMatch(/[一-鿿]/)
    expect(host.textContent).toContain('Android')
    expect([...host.querySelectorAll('th')].map(th => th.textContent)).toContain('Athlete phones')
    await act(async () => { button(host, 'Approve').click(); await settle() })
    expect(host.querySelector('dialog')?.textContent).toContain('Approve Alex’s coach application?')
    await act(async () => { button(host, 'Confirm approval').click(); await settle() })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Approved Alex’s application. Welcome email sent.')
    expect(host.textContent).toContain('No pending applications')
    expect(host.textContent).not.toMatch(/[一-鿿]/)
  })

  it('shows email identities and filters by email without requiring a phone number', async () => {
    api.users.mockResolvedValue({ users: [
      { id: 'email-coach', displayName: '邮箱教练', role: 'coach', phone: null, email: 'coach@example.com', createdAt: '2026-07-18', relation: null },
      { id: 'legacy-student', displayName: '旧学员', role: 'coached_student', phone: '13900000000', email: null, createdAt: '2026-07-17', relation: null },
    ] })
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '用户').click(); await settle() })
    const page = host.querySelector<HTMLElement>('[data-testid="admin-users"]')!
    expect(page.textContent).toContain('邮箱')
    expect(buttonContaining(page, '邮箱教练').textContent).toContain('coach@example.com')
    expect(buttonContaining(page, '邮箱教练').textContent).toContain('—')
    expect(buttonContaining(page, '旧学员').textContent).toContain('—')
    const search = page.querySelector<HTMLInputElement>('input')!
    expect(search.placeholder).toBe('搜索姓名、邮箱或手机号')
    await act(async () => { type(search, ' COACH@EXAMPLE.COM '); await settle() })
    expect(page.textContent).toContain('邮箱教练')
    expect(page.textContent).not.toContain('旧学员')
    await act(async () => { type(search, '139 0000'); await settle() })
    expect(page.textContent).toContain('旧学员')
    expect(page.textContent).not.toContain('邮箱教练')
    await act(async () => { type(search, '邮箱教练'); await settle() })
    expect(page.textContent).toContain('coach@example.com')
    await act(async () => { button(page, '有教练学员').click(); await settle() })
    expect(page.textContent).toContain('没有匹配的用户。')
  })

  it('filters locally and preserves list back-navigation', async () => {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })

    await act(async () => { button(host, '用户').click(); await settle() })
    const search = host.querySelector<HTMLInputElement>('input[placeholder="搜索姓名、邮箱或手机号"]')
    expect(search).not.toBeNull()
    await act(async () => { if (search) type(search, '139'); await settle() })
    expect(host.textContent).toContain('13900000000')
    expect(host.textContent).not.toContain('13800000000')

    await act(async () => { if (search) type(search, ''); await settle(); buttonContaining(host, '教练甲教练').click(); await settle() })
    expect(host.querySelector('[data-testid="admin-user-detail"]')).not.toBeNull()
    expect(host.textContent).toContain('DANGER // 管理操作')
    await act(async () => { const back = host.querySelector<HTMLButtonElement>('header button'); back?.click(); await settle() })
    expect(host.querySelector('[data-testid="admin-users"]')).not.toBeNull()

  })

  it('loads the read-only exercise library, sorts by plan usage, and filters locally', async () => {
    await act(async () => { root.render(<AdminWorkspace onLogout={vi.fn()}/>); await settle() })
    await act(async () => { button(host, '动作库').click(); await settle() })

    expect(api.exerciseUsage).toHaveBeenCalledTimes(1)
    const page = host.querySelector<HTMLElement>('[data-testid="admin-exercises"]')!
    expect(page.textContent).toContain('动作名类型使用计划数使用教练数')
    const names = [...page.querySelectorAll('.grid.h-12 span:first-child')].map((item) => item.textContent)
    expect(names).toEqual(['绳索下压', '低杠位深蹲', '暂停卧推'])
    expect(page.textContent).toContain('辅助动作')
    expect(page.querySelector('button:not([type="button"])')).toBeNull()

    const search = page.querySelector<HTMLInputElement>('input[placeholder="搜索动作名或类型"]')!
    await act(async () => { type(search, '暂停'); await settle() })
    expect(page.textContent).toContain('暂停卧推')
    expect(page.textContent).not.toContain('绳索下压')
    expect(page.textContent).not.toContain('低杠位深蹲')
  })
})
