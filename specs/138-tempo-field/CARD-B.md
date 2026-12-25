# 138 卡 B · 网页：节奏框、面板、周格、存取与导入

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读同目录 `SPEC.md` 全文、`prototype.html`、`coach.png`、`contract-samples.json`。契约见 SPEC 首段；后端字段：动作上的 `tempo: [{seconds, phase}] | null`、`tempo_label`、`tempo_text`，接口 `GET /coach/tempo-phases`。

- **级别 / 节奏**：T2 / P1。分支 `feat/138-tempo-field`，base `origin/main`。PR 等 David「放行」；上线排在后端 097 部署之后。
- **文件范围**：`src/features/plan-editor/`、`src/api/`、`src/i18n/` 与对应测试。spec 137（PR 313）正在改 `BlockGrid.tsx`、`SetTable.tsx`，只在必要处动这两个文件，合并时以后合的变基。
- **约束**：`prototype.html` 是稿子，不搬它的代码。节奏逻辑放独立文件，`DayColumn.tsx` 只接线。不加新依赖。只做浅色。网页本地生成的整句必须与 `contract-samples.json` 一致。
- **测试**：按 SPEC §10 先写红测试再实装。沙箱不能监听端口，浏览器验收由主代理做。
- **交付**：`docs/journal/2026-12-25-138-B.md`；不 commit、不 push；最终回复写清改动文件、三条闸门的结果、没做完的项。

## 不做

SPEC 的 Out of Scope。改后端仓。部署。
