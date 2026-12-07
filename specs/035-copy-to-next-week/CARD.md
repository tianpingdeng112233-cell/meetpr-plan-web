# 035 CARD — 复制到下一周（plan-web）

先读仓根 `CONTEXT.md`（「复制到下一周」「跨周填充」「延长」三条），再读本目录 `SPEC.md`。SPEC 是本卡正典，验收以它的「验收清单」为准，不自定范围。

## 目标

每一周的周头加一个只有图标的「复制到下一周」按钮（鼠标进到这一周才出现），天格菜单加「整周复制到下一周」；点了把这一周整周按星期落到下一周，规则全部复用现有多天粘贴（覆盖确认、保留已打卡、末周自动延长、一次撤销），但不动剪贴板；完成后选中下一周并滚到可见。

## 文件范围

- `src/features/plan-editor/PlanEditor.tsx`：新增 `copyWeekToNext(wnum)`。从 `pasteSelectedDay` 的多天分支抽出「给定 days 源 + 锚点 → 确认 / 补周 / 落位 / 状态」的共用部分，两处共用，**不复制一份逻辑**。源 = 第 N 周全部天，用 `cloneDayClipboard` 生成，offset 按 `absoluteDayIndex` 相对第 N 周第一天计算；锚点 = 第 N+1 周与该第一天同星期的位置。完成后 `setDaySelection` 为第 N+1 周全部天（多选天），状态用 §3 新文案。不调用 `clipboardStore.write`、不写 `navigator.clipboard`。菜单（右键与「···」共用的 block 菜单）在「粘贴」后加一项。
- `src/features/plan-editor/components/BlockGrid.tsx` + `block-grid.css`：`.block-week-label` 内加图标按钮与悬停提示；「这一周」的悬停范围 = 该周周头 + 该周所有天格（按周排是一行，按天排是一列），用 state 记当前悬停周，不靠纯 CSS（按天排的格子不在同一个 DOM 容器视觉区内）。周头 `:focus-within` 时也显示。新增 props：`onCopyWeekToNext(wnum)`、`canCopyWeekToNext(week)` 或等价判断。
- `src/i18n/strings-editor.ts` 新文案（简体 + 英文），`npm run gen:zh-hant` 生成繁体；删 SPEC §3 列的死文案（先 grep）。
- 测试：新建 `src/features/plan-editor/copy-to-next-week-ui.test.tsx`。

## 约束

- 一次复制 = 一个 history 条目（补周与落位同一次 `setWeeksWithHistory`），沿用 023 AMEND 撤销语义。
- 不出现 / 置灰条件：本周无任何动作行、`readOnly`、本周已是第 52 周。
- 不改「跨周填充」、多天复制粘贴、⌘C/⌘V 的现有行为；现有测试全绿。
- 图标 SVG 内联（两个叠放方块 + 向下箭头，stroke 1.4，16×16 画在 30×30 深底按钮里），无障碍名「复制到下一周」；悬停提示是界面元素，不用原生 `title`。
- 不引入新依赖；不改后端交互（保存 / 更新计划路径不变）。

## 验收标准

SPEC「验收清单」1–10。第 5 条刷新保持、第 9 条两端 App 由 Opus 收货时做；其余须有对应 UI 测试。

## 测试 seam

`PlanEditor` 渲染级 UI 测试一层（SPEC「测试 seam」），先写红再实装。用 `vi.spyOn(window, 'confirm')` 控制确认；悬停用 `mouseover/mouseenter` 事件；按天排参考 `by-day-layout-ui.test.tsx` 的切换方式；剪贴板断言参考 `cross-mount-paste-ui.test.tsx` / `clipboardStore`。

## 交付

- 工作树 `~/Projects/apps/meetpr-plan-web-wt-035`，分支 `feat/035-copy-to-next-week`（base `main`），不合并。
- JOURNAL：`docs/journal/2026-12-07-035-copy-to-next-week.md`（先红输出摘要、绿、闸门结果、偏离 SPEC 之处）。
- 闸门：`npm test` 全量、`npx tsc --noEmit`、`npm run build`、`git diff --check`。pinyin 性能用例在高负载下会超时，报告即可，不要改。
- git commit / push 若被沙箱拦截，保留工作区改动交 Opus。
