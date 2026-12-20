# 卡 053-B · 浏览器原生弹窗统一成自建确认框（T2）

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/053-prompt-unify/SPEC.md` 第 3 节（正典）。稿子 `specs/053-prompt-unify/design/prompts.html` 第 3 项。

## 范围

- 新建一个通用确认框组件，外观沿用 `.paste-confirm`。确认类和告知类都提供 Promise 风格的调用。
- 把以下 5 个文件里的 53 处 `window.confirm` / `window.alert` 全部换掉：
  - `PlanEditor.tsx`（37 处）
  - `PlanWorkspace.tsx`（10 处）
  - `CatalogPage.tsx`（4 处）
  - `TemplateEditor.tsx`（1 处）
  - `import/ImportPlanDialog.tsx`（1 处）
- `PasteConfirmation` 改为使用这个组件，外观不变。
- 新增的按钮文字放进 i18n，三种语言都要有。

## 约束

- 改成异步后，每处的分支逻辑与原来等价：取消就什么都不做，组件被卸载按取消处理。
- 涉及保存、发布、离开页面的路径要格外小心并发：等待确认期间不能重复触发同一个动作。
- 不改文案原意，只拆分标题和正文、补按钮文字。
- 本卡在卡 053-A 交付之后，基于同一分支开工。

## 验收

- SPEC 验收清单第 9–12 条。
- 全仓 `rg "window\.(confirm|alert)\(" src -g '!*.test.*'` 结果为 0。
- `npm test`、`npm run build`、`npm run lint` 全绿。

## 测试 seam

SPEC「测试 seam」第 3 条：在通用组件上写单测；原来 mock `window.confirm` / `window.alert` 的测试，改为驱动这个组件，取消和确认两个分支都要保持绿。

## 交付

- 在当前分支上原子 commit。
- JOURNAL 写 `docs/journal/2026-12-20-053-B.md`。
- 不 push。

## 顺带修（053-A 收货发现）

`TrainingAlertToasts.tsx` 的 `AlertStack` 只要显示在屏幕上，就在捕获阶段吞掉 Esc（`preventDefault` + `stopPropagation`）。卡片自动弹出的那 5 秒里也是这样，编辑器靠 Esc 做的事会失灵，比如取消剪切、退出选区、关对话框。

改成：只有用铃铛打开（`pinned`）时才处理 Esc，并且只收起提醒；自动弹出时不拦 Esc。

测试：加一条先红后绿的用例，自动弹出期间按 Esc，编辑器照常收到这个按键。

这条修复单独一个 commit，放在本卡其他提交之前。
