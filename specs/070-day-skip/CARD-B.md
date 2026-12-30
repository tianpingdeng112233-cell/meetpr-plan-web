# 070-B 网页：教练处理「跳过这天」

先读 `CONTEXT.md`、`CLAUDE.md`、`specs/070-day-skip/spec.md`，再看 `specs/070-day-skip/design.html`（右半边是教练网页，脚本里能看到每个状态怎么画）。接口契约在 `/Users/david/Projects/apps/MeetPR-backend-wt-109/specs/109-day-skip/SPEC.md`，只读。后端同时在做，用契约里的形状写测试，不要等它。

**目标**：按 spec 完整实装，W1–W10 全绿。

**可参考**：`src/api/overviewAlerts.ts`、`src/features/workspace/trainingAlertsModel.ts`、`TrainingAlertToasts.tsx`、`PlanWorkspace.tsx`（`useTrainingAlertDelivery`、`openReminder`、`dayIntent`）、`plan-editor/components/BlockGrid.tsx`（`DayProgressBadge`、`highlightedDayId`）、`src/features/chat/MessagesPage.tsx`。

**约束**
- 先在约定 seam 写红测试，再实装。
- 样式沿用 `src/index.css` 的 `.training-alert-*` 与 `block-grid.css` 的现有变量，不新造颜色；只做浅色。
- 界面不加解释性文字；按钮都有底色或边框。
- 文案进 `src/i18n`，繁体用 `npm run gen:zh-hant`。
- 不做「这次更新」弹窗。
- 不 commit、不 push。沙箱里起不了端口，不要尝试浏览器截图，由收货方来做。

**交付**：代码、测试、`docs/journal/2026-12-30-070-B.md`（没有该目录就按仓内现有位置放）。

**自检**：`npm run lint`、`npm test`、`npx vite build --outDir /tmp/web070-dist`。回合结束即终止，最终回复必须是完整报告，不要以「接下来会」收尾。
