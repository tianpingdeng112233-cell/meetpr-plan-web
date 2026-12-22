# 卡 059-A · 导入时没读出来的，都问成一个具体问题（T2 / P1）

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/059-import-questions/SPEC.md`（正典）和 `specs/055-import-weekday-question/SPEC.md`。稿子是 `specs/059-import-questions/design/import-questions.html`，用浏览器打开对照；结构、文案、颜色、间距以稿子为准，一比一。稿子和 SPEC 不一致时以 SPEC 为准，并写进 JOURNAL。

## 目标

识别完成页里，所有没读出来的内容都变成问题卡：一句具体问话、表里的位置、可滚动的只读原表、选项或一个填写框。教练不再需要改原始格子。

## 文件范围

- `src/features/plan-editor/import/`：新增问题的纯函数、问题卡组件和样式；把 055 的只读原表抽成共用组件；删除 `FailedWeekCells.tsx`、`GroupedTextFixes.tsx`、`groupedFixes.ts`、`unreadable.ts` 里不再用到的部分；`ImportPlanDialog.tsx` 接线。
- `src/api/planImports.ts`：类型与请求字段。
- `ImportDoubt` 相关：`types.ts`、`import/doubts.ts`、`import/aiWeeks.ts`、`import/index.ts` 及显示标签的地方。
- i18n 三种语言，新文案放新的分片，删掉不再使用的键。
- 测试见 SPEC「测试 seam」。

## 约束

- 星期卡的行为和样子不变，它的测试保持绿。
- 接口形状以后端 092 SPEC 的「接口」一节为准，全部用假 API 测。
- 先空着的行没有动作名时，绝不能触发建自定义动作。
- 原表自动滚动只滚自己的容器，不用 `scrollIntoView`。
- 不新增依赖。数字范围用 `inputGuard.ts`，不另写一套。
- 仓库是公开的：测试数据全部合成。

## 测试 seam

见 SPEC「测试 seam」。验收 1、4、8、9、11、12、14、15、16 必须先看到红，再改绿，红的输出摘要贴进 JOURNAL。

## 验收

SPEC 验收清单第 1–20 条。第 21 条由主代理收货时在浏览器里做。

## 交付

- 分支 `feat/059-import-questions`，从 `origin/main` 开。
- JOURNAL 写在 `docs/journal/2026-12-22-059-A.md`：先红后绿的命令与输出摘要、改了哪些文件、改了哪些旧断言及原因、与稿子不一致的地方。
- 不 commit、不 push，由主代理收货后提交。
