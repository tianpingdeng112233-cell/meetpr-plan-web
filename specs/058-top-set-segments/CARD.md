# 058 卡 · 编辑卡：一个动作内分段 +「顶组 −kg」退让组

先读仓内 `CLAUDE.md`、`CONTEXT.md`（顶组、退让组、分段三个词条），再读同目录 `SPEC.md`（行为 1–9、验收清单、测试 seam 都以它为准）。屏幕稿截图：`/Users/david/scratch/2026-12-21-top-set-backoff/screens-v4-full.png` 的 ①（编辑卡与右侧天格）和 ③（已打卡后每段一排实际）。照现有编辑卡的样式与间距做，不新增说明文字。

## 基线

本分支 `feat/058-top-set-segments` 叠在 spec 128「强度与重量独立」的分支 `fix/web-rpe-weight-range`（PR #289，未合）之上。128 已经把每行拆成独立的强度排与重量排，各自可「逐组」；在它之上继续，不要回退或改写 128 的行为。

## 后端契约摘录（后端 spec 088，已部署国内生产）

- 每组新字段 `top_set_drop_kg`（可空；请求传数字，0.5 步进，0.5–200；响应是一位小数字符串）。只能和 `load_mode='free_weight'` 一起用，可同时带一个 `target_rpe` 或 `rir_target`，不能带 `target_pct`，RPE 与 RIR 不能同时带，否则 422。
- 带减量的组响应里 `coach_note` 末尾多一行「顶组 -10 kg」（库里不存，客户端原样写回服务端会去掉，幂等）。
- 同一个计划动作里的各组可以有不同的 `target_reps` 和不同的 `load_mode`，后端不做跨组校验。
- 模板（`/coach/plan-templates`）白名单已放开：`pct_anchor='top_set'`（配 `load_mode='pct'`）、`top_set_drop_kg`（配 `free_weight`，可带 `target_rpe`）。

## 要做的事

按 SPEC 行为 1–9 全做：行模型分段（保存时展开成连续的组、读回时按规则切段）；「＋ 退让组」与删段「✕」；重量下拉加「顶组 −kg」及与 % 强度的互斥清空；天格速记一段一行；缺顶组计入待核对不拦发布（存量两块写法不标）；模板照带 %顶组、减量与同段 RPE（改 spec 047 §4.3 对应的转换函数与测试）；复制 / 粘贴 / 跨周填充 / 复制到下一周 / 草稿恢复都带分段；已打卡每段一排实际；备注框不显示提示行。中简、中繁、英文文案都补（英文 "+ Back-off set" / "Top set −kg" / "No top set before this"）。

## 测试 seam（先红后绿）

1. `mapping.ts` 计划树 ↔ 周数据：切段规则（含「同类两段读回合并」）、展开成组。
2. `reconcile.ts` / `rowToDesired`：保存请求形状（各组 `set_number` 连续，减量、RPE、`load_mode`）。
3. 速记、剪贴板、模板转换的现有纯函数测试。
4. 现有 `*-ui.test.tsx`：加段、删段、互斥清空、待核对标记与计数。

不新开测试层。

## 约束与交付

- 只改网页；不改后端。注意 `CLAUDE.md` ④ 的已知坑（「≠」行原样透传、未绑定行跳过），分段不能破坏这两条。
- 不 commit、不 push、不开 PR、不部署、不连真实后端写数据。
- 本仓没有 CI，门禁是本地 `npm test`、`npx tsc --noEmit`、`npm run build`，三条都跑（沙箱里跑不了的如实写明，我在沙箱外补跑）。
- 红→绿对照与命令结果写进 `docs/journal/2026-12-21-058-A.md`。
- 回合结束即终止，最终回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
