# 060 卡 · 在表格里点选参照组

先读仓内 `CLAUDE.md`、`CONTEXT.md`（顶组、退让组、分段、参照组、待核对），再读同目录 `SPEC.md`，行为 1–15 全做。参照物：同目录 `screens-v3.html` 与 `pick.png`、`backoff.png`、`lift.png`。结构、间距、文案照稿；稿里没画的部分沿用现有编辑卡。

## 后端契约摘录（正典：MeetPR-backend `specs/091-reference-set/SPEC.md`）

- 动作：响应都带 `row_key`（uuid）；create 与 days/batch 可传，不传由服务端生成；同计划重复 → 422。
- 组：`ref_row_key` + `ref_set_number`（同时有或同时没有，后者是目标动作的 `set_number`），只配 `pct_anchor='top_set'` 或 `top_set_drop_kg`。目标不存在也能保存。
- 组：`pct_lift` = `squat` / `bench` / `deadlift`，只配 `target_pct` 且锚是 1RM 或 e1RM。
- 模板：动作可带 `row_key`，组可带以上三个字段；`ref_row_key` 必须指向同一份模板里的动作。
- 请求头 `X-MeetPR-Targets: 3` 才会返回新字段。发 2 改写带参照的动作 → 409 `PLAN_TARGETS_REQUIRE_UPDATE`。

## 注意

- 保存时改动过的动作是删掉重建，`serverRowId` 会变，参照只能认 `row_key`。
- 未改动的计划不能产生保存请求：给没有新字段的旧快照补 `row_key` 时别让它算成改动。
- 058 的分段、128 的强度与重量独立、053 的 Tab 逐格走、052 的框选剪切粘贴都不能回退。
- `src/features/sheet-import` 与导入相关文件不要改，另一条线（spec 059）正在改。
- 性能：别让 hover 或选组触发整棵网格重渲染（见 #237 的教训：整稿哈希、`:root:has`）。

## 交付

- 先红后绿；`npm test`、`npx tsc --noEmit`、`npm run build` 三条都跑。本仓没有 CI。沙箱跑不了的写明，由我补跑。机器内存紧，测试限制并发。
- 沙箱不能监听端口，不要起预览。浏览器验收由我做。
- 不改后端，不 commit、不 push、不开 PR、不连真实后端。
- 红绿对照与命令结果写进 `docs/journal/2026-12-22-060-A.md`。
- 回合结束作业就终止，最后一条回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
