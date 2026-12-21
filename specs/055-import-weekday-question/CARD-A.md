# 卡 055-A · 导入时星期认不出来，改成问教练（T1 / P1）

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/055-import-weekday-question/SPEC.md`（正典）。稿子是 `specs/055-import-weekday-question/design/weekday-ask.html`，用浏览器打开对照；结构、文案、颜色、间距以稿子为准，一比一。

## 目标

识别完成页里，某一天的星期没认出来或与另一天撞了，显示一张问题卡：一句问话、原表位置、可滚动的只读原表、选项按钮。教练点一个选项就完成回答，答案套用到所有同样写法的周。

## 文件范围

- 新文件（放在 `src/features/plan-editor/import/`）：`weekdayQuestions.ts`（合并、选项、套用答案的纯函数）、`WeekdayQuestions.tsx`（问题卡）、`weekday-questions.css`、`weekdayQuestions.test.ts`、`ImportPlanDialog.weekday.test.tsx`。
- 改动：`ImportPlanDialog.tsx`（只加接线）、`src/api/planImports.ts`（类型：`label`、`weekday_conflict`，请求带 `partial_weekdays`）、i18n 三种语言。
- 不碰：`FailedWeekCells.tsx`、`GroupedTextFixes.tsx`、`WeekdayPicker.tsx`、现有失败卡片的任何行为。

## 约束

- 分支 `feat/054-import-entry-parallel` 正在改 `ImportPlanDialog.tsx`、`import.css`、`strings-import.ts`、`ImportPlanDialog.test.tsx`。本卡在这四个文件里的改动越少越好：样式和测试一律进新文件，文案优先进新的 i18n 分片。不要去看、也不要去动那棵工作树。
- 不新增依赖。表格的行列取法复用 `FailedWeekCells` 的做法（只画有内容的行和列），但本卡的表格是只读的，不要复用它的输入框。
- 表格自动滚动只滚自己的容器，不用 `scrollIntoView`。
- 后端 089 可能还没合并：全部用假 API 测，接口形状以 089 SPEC 的「接口」一节为准。
- 仓库是公开的：测试数据用合成内容，不要出现真实学员的名字。

## 测试 seam

见 SPEC「测试 seam」。主 seam 是 `ImportPlanDialog` 渲染 + 假 API。验收 1、2、4 必须先看到红，再改绿，红的输出贴进 JOURNAL。

## 验收

SPEC 验收清单第 1–13 条。第 14 条由主代理收货时在浏览器里做。

## 交付

- 分支 `feat/055-import-weekday-question`，从 `origin/main` 开。
- JOURNAL 写在 `docs/journal/2026-12-21-055-A.md`：先红后绿的命令与输出摘要、改了哪些文件、与稿子不一致的地方（如有）及原因。
- 不 commit、不 push，由主代理收货后提交。
