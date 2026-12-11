# 047-A · 计划模板（网页全部）

先读仓内 `CLAUDE.md`、`CONTEXT.md` 和 `specs/047-plan-templates/SPEC.md`；用浏览器打开 `design/prototype.html` 点一遍（参照稿只管布局与交互，不搬代码）。后端接口见后端仓 `specs/083-plan-templates/SPEC.md`（与本卡并行实装，按 SPEC 的接口形状写客户端）。

- **目标**：SPEC §1–§5 全部：右侧栏「模板」标签与列表、总览浮层、拖进计划（整段替换 / 加长 / 撤销 / 待核对）、存为模板（勾选连续周）、新建空白模板、单独编辑页（复用编辑器格子与 041 编辑卡的模板模式）、自动保存。
- **文件范围**：`src/api/planTemplates.ts`（新）、`src/api/types.ts`、`src/features/plan-editor/`（BlockHistory、BlockGrid、DayColumn 加模板模式，新纯函数文件放转换与放入逻辑）、`src/features/workspace/PlanWorkspace.tsx` / `CoachShell.tsx`（新 CoachView）、`src/i18n/strings*`、`docs/journal/2026-12-11-047-A.md`。
- **约束**：不改后端以外的接口；不改学员端；不改现有编辑器在非模板模式下的行为（老账号第一屏默认仍是「沟通」）；只用黑白灰 + 缩略图淡蓝，不用品牌橙/金；界面不加解释性文字；守仓内 `npm run lint` / `tsc --noEmit`。
- **验收标准**：SPEC §7 每条在本地（连本地后端或 mock）亲眼过一遍并在 JOURNAL 记录；`npm run build`、`npx vitest run` 全绿；§8 的纯函数用例先红后绿。
- **测试 seam**：SPEC §8 四处（存模板转换、放入计划、勾选范围三个纯函数 + API 客户端请求形状）。
