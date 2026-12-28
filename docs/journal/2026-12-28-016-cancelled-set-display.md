# 016 卡 B · 取消组的实际值显示

2026-12-28，P1，分支 `fix/cancelled-set-display`，基线 `7a760ec`。临时文件写入与清理成功。按任务卡仅修改本工作树，不提交、不推送。

## 行为与边界

学员取消后，服务端仍返回重量和次数。组表原先把这条记录当作未做组加删除线，实际速记和总览也会读到这些数值。现由 [actuals.ts](../../src/features/plan-editor/actuals.ts) 在按组序取最新记录后统一判断。训练日未完成时，隐藏 `completed=false`、`failed=false` 且非系统补齐的组。已完成日原样返回。处方列按 `set_index` 对齐，额外组与自加动作按过滤前的顺序留空列，尾部取消不占列。

| 入口 | 核对和处理 |
| --- | --- |
| 编辑卡 DayColumn、SetTable | 整个动作无可见记录时不挂 `has-actuals`，不生成「实际」行。当前组表走 ActualCell，旧双行 ActualLine 共用上游数据。自加动作全部取消时隐藏整条只读行。失败仍红，系统补齐和已完成日划线保留。 |
| 收起的 BlockGrid、上一周期 | 两个周期分别用自己的服务端训练日状态。实际速记只计可见组，无结果时显示处方。确认全取消时也隐藏完成勾，未拉到明细时保留原有标记。自加动作无可见组时隐藏积木。 |
| 「显示实际」、日头、参照组 | [013 §7](../../specs/013-feedback-in-editor/SPEC.md) 已移除独立开关。日头统计使用可见组，取消不会导致前一天被误标「未练」。ReferenceGrid 的上次重量取同一份数据，无值时沿用组号。 |
| 总览 WallCard 的 DayDetail | 组数、RPE 范围和原有漏练提示共用可见记录。全取消不显示打勾计数或 RPE，混合记录排除取消组的 RPE。 |
| 历史面板与统计 | BlockHistory、historyEntries、ContextRail 和 StatsViews 使用单独的动作历史接口，未提供训练日完成时间，保留原样。TrackingDashboard 和训练提醒读各自的汇总或提醒数据，未改。 |
| 视频、反馈和聊天 | 视频队列、工作台、转发角标和聊天引用显示视频或引用本身的数据。反馈按原始记录关联视频和日期，整日反馈只含已完成日。未改这些数据和样式。 |
| 拉取与锁定 | PlanEditor 的 missingRow 仍看原始归组，missingDate 仍看原始日志。行锁沿用 has_logs，日期、拖动、删除、模板等保护也沿用原始记录。没有改契约、样式、文案或配色。 |

## 先红后绿

下列命令均先在对应修复前失败，修复后以相同命令通过。

| 命令 | 红测证据 | 绿测 |
| --- | --- | --- |
| `npx vitest run src/features/plan-editor/day-card-ui.test.tsx -t 'only set is cancelled'` | 可编辑行仍有 has-actuals 与划线的 170×8 | 1 项通过，实际行、划线和组号消失，重量可以修改 |
| `npx vitest run src/features/plan-editor/actuals-ui.test.tsx -t 'cancelled extra sets'` | 取消的自加动作让前一天显示「未练」 | 1 项通过，收起和展开都无残留 |
| `npx vitest run src/features/workspace/OverviewWall.test.tsx -t 'cancelled sets'` | 全取消显示 ✓ 0/3 组 · RPE 10，混合显示 7–10 | 2 项通过，分别无实际行和只显示 RPE 7 |
| `npx vitest run src/features/plan-editor/actuals-ui.test.tsx -t 'original columns after cancellation'` | 额外组和自加动作的第二组都移到了第一列 | 1 项通过，前一列留空 |
| `npx vitest run src/features/plan-editor/actuals-ui.test.tsx -t 'hides the completion check'` | 旧后端仍锁定时，全部取消的积木仍带 ✓ | 1 项通过，勾消失，锁保留 |
| `npx vitest run src/features/plan-editor/plan-shift-ui.test.tsx -t 'refreshed day completion'` | 撤销后移后，已完成和未完成日互换，仍显示 row-2 | 1 项通过，改为 row-0 划线，组记录只拉一次 |
| `npx vitest run src/features/plan-editor/editor-render-perf.test.tsx` | 直接依赖实时 weeks 会导致输入时执行 145 个组件，超过原上限 111 | 2 项通过，实际值按已完成训练日 ID 和服务端处方缓存，未改性能门槛 |

原有 incomplete 用例默认训练日未完成，与卡 B 新规则冲突。调整为已完成日，保留折叠态重量不标红断言，补验处方、额外组和自加动作划线。混合处方用例覆盖同一组先打勾再取消的两条记录，保留第二组在原列，整天只请求一次。

## 最终验证

以下命令在本工作树通过。相关 Vitest 共 15 个文件、409 项，前一条命令通过 407 项，后一条工作台专项通过 2 项。

```sh
npx vitest run src/features/plan-editor/{day-card-ui.test.tsx,actuals-ui.test.tsx,actuals.test.ts,actualShorthand.test.ts,student-added-ui.test.tsx,block-grid-ui.test.tsx,blockGridModel.test.ts,previous-cycle-ui.test.tsx,block-history-ui.test.tsx,feedbackModel.test.ts,locked-ui.test.tsx,plan-shift-ui.test.tsx,editor-render-perf.test.tsx} src/features/workspace/OverviewWall.test.tsx --maxWorkers=2 --minWorkers=1
npx vitest run src/features/workspace/PlanWorkspace.test.tsx -t '013 always shows actuals|049 measures visible progress'
npx tsc --noEmit
npm run build
git diff --check
```

生产构建转换 463 个模块。Vite 提示部分分包超过 500 kB 和 Browserslist 数据过期。部分存量用例输出 React act、Node localStorage 与 jsdom 媒体方法未实现的提示，退出码均为 0。

[独立审查记录](../reviews/2026-12-28-016-cancelled-set-display.md) 记录两轴初审各一项及定向复审结果，未决 0 项。按卡片限制，未运行全量、未启动预览、未做真实浏览器或后端联调。编辑卡行高依据为 jsdom 中额外行、组号和高度类消失，未量取像素。
