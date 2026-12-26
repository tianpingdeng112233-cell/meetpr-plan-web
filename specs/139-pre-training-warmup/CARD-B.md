# 139 卡 B · 教练网页：热身模板与自动带上

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读同目录 `SPEC.md` 全文、`contract-samples.json`、`coach.png` 与 `prototype.html`；契约读 MeetPR-backend `specs/098-pre-training-warmup/SPEC.md` §2。

- **级别 / 节奏**：T2 / P1。分支 `feat/139-pre-training-warmup`，base `origin/main`。PR 等 David「放行」，不自合。
- **文件范围**：`src/api/`（新接口与类型、`X-MeetPR-Caps` 若需要）、`src/features/plan-editor/`（类型、mapping、reconcile、saveBlockPlan、draftMirror、remoteMirror、clipboard、dayMove、周格、单日卡、模板面板、新的热身模板编辑器）、`src/i18n/`、对应测试。
- **顺手可复用**：spec 138 节奏在上述存取链路里的全部接入点（逐个对照，漏一个就会丢数据）、`TemplateShelf` 与 `templates.css`、`CustomExerciseDialog` 的建动作请求、编辑卡现有动作搜索 `ExercisePopover` / `exerciseIndex`。
- **约束**：不加新依赖（拖动用仓内已有做法）。稿里与热身无关的底图不照抄。颜色只用现有变量，只做浅色。
- **测试**：按 SPEC §6 先写红测试再实装；全量测试只在最后跑一次。沙箱里起不了端口，浏览器验收由主代理做。
- **交付**：`docs/journal/2026-12-26-139-B.md`；不 commit、不 push；最终回复写清改动文件、测试结果、没做完的项。

## 不做

SPEC 的 Out of Scope。部署、换装后端静态产物。
