import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from './TopBar'
import { setLocale } from '../../../i18n/locale'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function buttonByText(host: HTMLElement, text: string): HTMLButtonElement {
  const button = [...host.querySelectorAll<HTMLButtonElement>('button')]
    .find((item) => item.textContent?.trim() === text)
  if (!button) throw new Error(`button not found: ${text}`)
  return button
}

describe('plan editor context bar', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    setLocale('zh')
  })

  it('disables the student name without a student and never brings back the old student menu', async () => {
    await act(async () => root.render(<TopBar studentName="王学员" planName="力量计划" published={false}
      statusText="" onPublish={vi.fn()} />))
    expect(host.textContent).toContain('王学员')
    // Spec 042 §1.1: the name opens the profile card only when there is a current student.
    const name = host.querySelector<HTMLButtonElement>('[data-student-profile-trigger]')!
    expect(name.disabled).toBe(true)
    expect(name.textContent).not.toContain('▾')
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    expect(document.body.textContent).not.toContain('← 总览')
    expect(document.body.textContent).not.toContain('修改学员姓名')
  })

  it.each([
    [false, '草稿 · 已自动保存 · 8 个动作待填全或需修正（内容已云端暂存）', '发布给学员'],
    [true, '已发布给 学员 C · 有未推送修改（暂存中…）', '更新计划'],
  ] as const)('gives the status only the space left by identity and actions (published=%s)', async (published, statusText, action) => {
    const css = readFileSync('src/index.css', 'utf8') + readFileSync('src/features/plan-editor/components/block-history.css', 'utf8')
    await act(async () => root.render(<>
      <style>{css}</style>
      <TopBar studentName="学员 C" planName="力量积累 · 8 周" published={published} publishedDirty={published}
        statusText={statusText} handoffLabel="学员正在练"
        issueCount={1} onPublish={vi.fn()} onSave={vi.fn()} />
    </>))

    const student = host.querySelector('.block-student-name')!
    const period = getComputedStyle(host.querySelector('[data-plan-menu-trigger]')!)
    const status = host.querySelector<HTMLElement>('[data-testid="plan-save-status"]')!
    const statusStyle = getComputedStyle(status)
    expect(getComputedStyle(student).flexShrink).toBe('0')
    expect(getComputedStyle(buttonByText(host, action)).flexShrink).toBe('0')
    expect(period.flexBasis).toBe('auto')
    expect(period.flexShrink).toBe('1')
    // The period starts at its content width. Only surplus space grows the status beyond its floor.
    expect(statusStyle.flexBasis).toBe('3em')
    expect(statusStyle.flexGrow).toBe('1')
    expect(statusStyle.flexShrink).toBe('0')
    expect(statusStyle.maxWidth).toBe('max-content')
    expect(statusStyle.whiteSpace).toBe('nowrap')
    expect(statusStyle.overflow).toBe('hidden')
    expect(statusStyle.textOverflow).toBe('ellipsis')
    expect(status.title).toBe(statusText)
  })

  it('puts server-numbered blocks first and disables today without a covered plan', async () => {
    const group = { id:'g', name:'春季备赛', size:2 }
    await act(async () => root.render(<TopBar studentName="学员" planName="力量" currentPlanId="b" published={false}
      statusText="" onPublish={vi.fn()} plans={[{id:'other', label:'单周期'}, {id:'b',label:'力量',group:{...group,position:2}}, {id:'a',label:'储备',group:{...group,position:1}}]} />))
    expect(host.querySelector('[data-plan-menu-trigger]')?.textContent).toContain('力量 2/2')
    expect(buttonByText(host, '回到今日').disabled).toBe(true)
    expect(buttonByText(host, '回到今日').title).toBe('今天没有在练的计划')
    act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    expect(document.querySelector('[role="menu"]')?.textContent).toMatch(/春季备赛.*2 个周期.*1储备.*2力量.*其他.*单周期/)
  })

  it('keeps ended students read-only while allowing plan switching', async () => {
    await act(async () => root.render(<TopBar studentName="王学员" planName="力量计划" published={false}
      readOnly studentEnded statusText="" onPublish={vi.fn()} onNewPlan={vi.fn()} onImportPlan={vi.fn()} onPlanAction={vi.fn()}
      plans={[{ id: 'plan', label: '力量计划', status: 'draft' }]} />))
    expect(buttonByText(host, '已解绑 · 只读').disabled).toBe(true)
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    expect(buttonByText(document.body, '力量计划').disabled).toBe(false)
    expect(buttonByText(document.body, '＋ 新建周期').disabled).toBe(true)
    expect(buttonByText(document.body, '↑ 从表格导入').disabled).toBe(true)
    expect(document.querySelector('[aria-label="力量计划 · 更多操作"]')).toBeNull()
  })

  it.each([
    ['zh', '＋ 新建周期', '↑ 从表格导入'],
    ['zh-Hant', '＋ 新建週期', '↑ 從表格匯入'],
    ['en', '+ New block', '↑ Import from a sheet'],
  ] as const)('offers sheet import immediately after new block and closes the menu on import in %s', async (locale, newLabel, importLabel) => {
    setLocale(locale)
    const onNewPlan = vi.fn(), onImportPlan = vi.fn()
    await act(async () => root.render(<>
      <style>{readFileSync('src/features/plan-editor/import/import.css', 'utf8')}</style>
      <TopBar studentName="学员" planName="力量" published={false}
        statusText="" onPublish={vi.fn()} onNewPlan={onNewPlan} onImportPlan={onImportPlan} />
    </>))
    act(() => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    const create = buttonByText(menu, newLabel)
    const sheet = buttonByText(menu, importLabel)
    expect(create.nextElementSibling).toBe(sheet)
    expect(getComputedStyle(sheet).marginTop).toBe('4px')
    expect(getComputedStyle(create).marginTop).not.toBe('4px')
    expect(menu.lastElementChild).toBe(sheet)
    expect(sheet.className).toBe(create.className)
    expect(sheet.getAttribute('role')).toBe('menuitem')
    act(() => sheet.click())
    expect(onImportPlan).toHaveBeenCalledOnce()
    expect(onNewPlan).not.toHaveBeenCalled()
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it.each(['zh', 'en'] as const)('marks the whole current plan row and offers the new-plan action in %s', async locale => {
    setLocale(locale)
    const onNewPlan = vi.fn()
    await act(async () => root.render(<TopBar studentName="Synthetic" planName="Current" published={false}
      statusText="" onPublish={vi.fn()} currentPlanId="current" onNewPlan={onNewPlan}
      plans={[{ id: 'current', label: 'Current' }, { id: 'other', label: 'Other' }]} />))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    const rows = menu.querySelectorAll('.plan-menu-row')
    expect(rows[0].classList.contains('current')).toBe(true)
    expect(rows[1].classList.contains('current')).toBe(false)
    expect([...rows[0].querySelectorAll(':scope > button')].map(button => button.textContent)).toEqual(['Current', '⋯'])
    const create = buttonByText(menu, locale === 'zh' ? '＋ 新建周期' : '+ New block')
    expect(create.classList.contains('plan-menu-new')).toBe(true)
    expect(menu.lastElementChild).toBe(create)
    await act(async () => create.click())
    expect(onNewPlan).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('shows only the approved 56px top bar and puts secondary actions in the plan menu', async () => {
    await act(async () => {
      root.render(
        <TopBar
          studentName="王学员"
          planName="力量计划"
          published={false}
          statusText="草稿 · 已自动保存"
          onPublish={vi.fn()}
          onBackToBoard={vi.fn()}
          students={[{ id: 'student-1', label: '王学员' }]}
          currentStudentId="student-1"
          onSwitchStudent={vi.fn()}
          studentPlanCursor={{
            kind: 'day', dayId: 'cursor', weekNumber: 2, dayOrdinal: 3,
            calendarDate: '2026-07-23', lagDays: 4,
          }}
          plans={[{ id: 'plan-1', label: '力量计划' }]}
          currentPlanId="plan-1"
          onSwitchPlan={vi.fn()}
          totalShiftDays={3}
          onNewExercise={vi.fn()}
          planStartDate="2026-07-27"
          onChangeStartDate={vi.fn(async () => undefined)}
          issueCount={2}
          onJumpIssue={vi.fn()}
          onSave={vi.fn()}
        />,
      )
    })

    const bar = host.querySelector<HTMLElement>('[data-plan-context-bar]')!
    expect(bar.classList.contains('plan-context-bar')).toBe(true)
    expect(bar.style.height).toBe('56px')
    expect(bar.style.whiteSpace).toBe('nowrap')
    expect(bar.style.flexWrap).toBe('nowrap')
    expect(bar.style.overflowX).toBe('auto')
    expect(bar.querySelector('br')).toBeNull()
    expect(bar.textContent).not.toContain('COACH / 计划编排')

    const labels = ['王学员', '力量计划', '2 处待核对', '已自动保存', '发布给学员']
    let previous = -1
    for (const label of labels) {
      const position = bar.textContent!.indexOf(label)
      expect(position).toBeGreaterThan(previous)
      previous = position
    }
    for (const label of ['← 总览', '＋ 动作', '保存草稿', '学员曾顺延 3 天']) expect(bar.textContent).not.toContain(label)
    const wordmark = bar.querySelector('img')
    expect(wordmark?.getAttribute('src')).toBe('/meetpr-wordmark.svg')
    expect(wordmark?.getAttribute('height')).toBe('18')
    expect(wordmark?.alt).toBe('MeetPR')
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    expect(document.querySelector('input[type=file]')).toBeNull()

  })

  it('preserves save, publish, and published-state button behavior', async () => {
    const onSave = vi.fn()
    const onPublish = vi.fn()
    await act(async () => {
      root.render(
        <TopBar
          studentName="王学员"
          planName="力量计划"
          published={false}
          statusText="草稿"
          onPublish={onPublish}
          onSave={onSave}
        />,
      )
    })

    await act(async () => { buttonByText(host, '发布给学员').click() })
    expect(onSave).not.toHaveBeenCalled()
    expect(onPublish).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.render(
        <TopBar
          studentName="王学员"
          planName="力量计划"
          published
          statusText="已自动保存"
          onPublish={onPublish}
          onSave={onSave}
        />,
      )
    })
    await act(async () => { buttonByText(host, '更新计划').click() })
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(host.textContent).not.toContain('不可撤回')
  })
})

it('keeps the plan menu lean and scopes actions to each plan row', async () => {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const onPlanAction = vi.fn()
  try {
    await act(async () => root.render(<TopBar studentName="Synthetic" planName="Current" published={false} statusText="" onPublish={vi.fn()} currentPlanId="current"
      plans={[{ id: 'current', label: 'Current', status: 'draft', startDate: '2000-01-03' }, { id: 'other', label: 'Other', status: 'published', startDate: '2000-01-03' }]}
      onPlanAction={onPlanAction} onNewPlan={vi.fn()} />))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    expect(document.querySelector('[role=menu]')!.textContent).not.toContain('重命名')
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Other · 更多操作"]')!.click())
    expect(document.querySelector('[data-plan-actions]')!.textContent).toContain('标记完成')
    expect(document.querySelector('[data-plan-actions]')!.textContent).not.toContain('删除草稿')
    await act(async () => buttonByText(document.body, '重命名').click())
    expect(onPlanAction).toHaveBeenCalledWith('other', 'rename')
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Current · 更多操作"]')!.click())
    expect(document.querySelector('[data-plan-actions]')!.textContent).not.toContain('标记完成')
    await act(async () => buttonByText(document.body, '删除草稿').click())
    expect(onPlanAction).toHaveBeenLastCalledWith('current', 'delete')
  } finally { act(() => root.unmount()); host.remove() }
})

it.each(['draft', 'published', 'completed', 'paused'] as const)('shows only eligible per-plan actions for %s', async status => {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const action = vi.fn()
  try {
    await act(async () => root.render(<TopBar studentName="Synthetic" planName="Other" published={false} statusText="" onPublish={vi.fn()} currentPlanId="current"
      plans={[{ id: 'other', label: 'Other', status, startDate: '2000-01-03' }]}
      onPlanAction={action} />))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-plan-menu-trigger]')!.click())
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Other · 更多操作"]')!.click())
    const menu = document.querySelector('[data-plan-actions]')!
    expect(menu.textContent?.includes('重命名')).toBe(status === 'draft' || status === 'published')
    expect(menu.textContent?.includes('计划设置')).toBe(status === 'draft' || status === 'published')
    expect(menu.textContent?.includes('删除草稿')).toBe(status === 'draft')
    expect(menu.textContent?.includes('标记完成')).toBe(status === 'published')
    expect(menu.textContent?.includes('补记过去训练')).toBe(status !== 'draft')
  } finally { act(() => root.unmount()); host.remove() }
})
