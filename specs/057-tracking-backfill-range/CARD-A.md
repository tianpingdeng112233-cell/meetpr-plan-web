# 卡 057-A · 追踪页补记进图 + 每张卡自选日期（T2 / P1）

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/057-tracking-backfill-range/SPEC.md`（正典）和后端契约 `MeetPR-backend/specs/090-tracking-daily/SPEC.md` 第 2 节。稿子是 `specs/057-tracking-backfill-range/design/interactive.html`，用浏览器打开对照；结构、文案、颜色、间距以稿子为准，一比一。

## 目标

追踪页改为读 overview 回包里的 `tracking_daily`，每张卡有自己的起止日期（默认最近 30 天、记在浏览器里），补记的组浅色进图，平均 RPE 只算实练。

## 文件范围

- 新文件（`src/features/workspace/`）：`trackingAggregate.ts`（按范围聚合的纯函数）、`trackingAggregate.test.ts`、`trackingRanges.ts`（每卡范围的读写与校正，localStorage 包 try/catch）。
- 改动：`TrackingDashboard.tsx`、`TrackingDashboard.test.tsx`、`sampleTracking.ts`（改成新字段形状，示例含补记）、`src/api/types.ts`（`tracking_daily` 类型，可选字段）、`src/i18n/strings-stats.ts` 及繁中、英文（去掉「近 90 天」的副标题与页头标签、新增浮窗文案）、`src/index.css`（只加日期框、浮窗、浅色相关样式）。
- 不碰：`PlanWorkspace.tsx` 的 overview 缓存逻辑（仍是每学员一次请求）、追踪页以外的任何页面。

## 约束

- 后端 090 可能还没部署：测试全部用合成的 `tracking_daily`。回包没有这个字段时显示现有「后端版本过旧」占位（SPEC 2.4）。
- 「今天」用教练电脑的本地日期，不用 `toISOString()`；日期字符串按 UTC 午夜解析与现有 `weekStartMs` 保持一致。
- localStorage 键带教练 id；读写抛错时按默认 30 天照常显示。
- 不新增依赖。图表沿用现有 `LineChart` / `BarChart` 的 SVG 画法，在其上加空心点、浅色段、叠放段，不换图表库。
- 仓库公开：测试数据用合成内容，不要出现真实学员名字。

## 测试 seam

见 SPEC 第 4 节。主 seam 是 `TrackingDashboard` 渲染；纯函数 seam 是 `trackingAggregate.ts`。验收 1、3、5、6、7 必须先看到红再改绿，红的输出贴进本卡 JOURNAL。

## 验收

SPEC 验收清单第 1–14 条。第 15 条以及与稿子的视觉对照由主代理收货时在浏览器里做。`npm test`、`npm run build`（或仓内等价命令）全绿。
