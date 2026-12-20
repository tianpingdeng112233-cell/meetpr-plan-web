# 卡 053-A · 提醒卡片改版 + 一次性回执统一成深色胶囊（T2）

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/053-prompt-unify/SPEC.md`（正典）。稿子是 `specs/053-prompt-unify/design/prompts.html`，以样式 C 为准。

## 范围

只做 SPEC 第 1 节和第 2 节，第 3 节（确认框）是卡 053-B，本卡不碰 `window.confirm` 和 `window.alert`。

- 第 1 节，右上角训练提醒：改 `src/features/workspace/TrainingAlertToasts.tsx`、`PlanWorkspace.tsx` 里的投递和铃铛接线、`src/index.css` 的 `.training-alert-*` 样式，以及相关 i18n。
- 第 2 节，深色胶囊：
  - 编辑器顶栏的一次性回执改弹胶囊，改 `PlanEditor.tsx` 的 `setStatusText` 调用点；
  - 动作库的 `.catalog-toast` 改为深色胶囊；
  - `.cycle-toast` 和总览 `.toast` 的外观对齐到 `.coach-toast`。
- 本分支上已有 052-B 的「已复制」「已粘贴」胶囊（commit `13f06cb`），在它的基础上做，不要回退它。

## 约束

- 不改后端，`/coach/alert-states` 的调用方式不变。
- 不新增依赖。
- 胶囊尽量复用编辑器里已有的 `toast` 状态，或 `meetpr:toast` 事件机制；不要再造第三套。
- 顶栏状态字的分类按 SPEC 第 2 节的判断规则逐条做，分类表写进 JOURNAL。

## 验收

SPEC 验收清单第 1–8、12、13 条。另需 `npm test`、`npm run build`、`npm run lint` 全绿。

## 测试 seam

SPEC「测试 seam」第 1、2 条：`TrainingAlertToasts.test.tsx` 和编辑器 DOM 测试，先红后绿。

## 交付

- 在当前分支 `feat/052b-copy-toast` 上原子 commit，可以分两到三个逻辑 commit。
- JOURNAL 写 `docs/journal/2026-12-20-053-A.md`。
- 不 push。
