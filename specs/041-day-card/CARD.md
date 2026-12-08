# 041 CARD — 单日编辑卡重做（plan-web）

先读仓根 `CONTEXT.md`（「编辑卡」「组表」「按周排 / 按天排」「待核对行」几条），再读本目录 `SPEC.md`，再用浏览器打开 `reference/index.html` 把七种情况各点一遍、对照 `reference/*.png`。SPEC 是本卡正典，验收以它的「验收清单」为准，不自定范围。

## 目标

把点开一天后的编辑卡从「铺满整行、高度不限」改成「固定 888 宽、对齐被点开那天的就地小卡」，卡内每个动作行改成「左区（动作名 / 组 × 次）+ 组表（上排强度、下排重量、一列一组）+ 备注」。强度和重量各有一个等宽下拉和一个亮灭式「逐组」按钮；百分比参照并进强度下拉；重量下拉新增「不设重量」。存储字段、接口、保存路径一律不动。

## 文件范围

- `src/features/plan-editor/components/DayColumn.tsx`：`blockView` 分支的卡头、分节、行结构；`EditableIntensity` / `EditableWeight` / `ActualLine` 在编辑卡里的渲染改为组表。非 `blockView` 的旧路径（如仍有调用方）行为不变。文件已经很长，组表可以拆到同目录新文件（如 `components/SetTable.tsx`），但不要顺手重构无关部分。
- `src/features/plan-editor/components/WeightModeSelect.tsx`：选项改为 不设重量 / 重量 / 重量区间 / 自重（/ 自选重量），去掉「逐组标重」项。
- `src/features/plan-editor/components/BlockGrid.tsx` + `components/block-grid.css`：按周排的卡片定位、宽高上限、取消其他周降透明度与同周其他天隐藏；按天排的卡宽与占列数。
- `src/features/plan-editor/blockGridModel.ts`：卡片定位与占列数的纯函数。
- `src/features/plan-editor/intensityModel.ts`：重量显示模式加「不设重量」判定；强度下拉合并选项与 `pct` + `pctAnchor` 的双向映射。
- `src/i18n/strings-editor.ts`（简体 + 英文），繁体用 `npm run gen:zh-hant` 生成。
- 测试：新建 `src/features/plan-editor/day-card-ui.test.tsx`；按 SPEC「测试 seam」更新受影响的现有测试。
- 需要动到范围外的文件时，在 JOURNAL 里写明原因。

## 约束

- **不改数据**：`ExerciseRow` 的字段含义、`setWeightMode` 各分支写出的结果、保存 payload 都与现状一致。「逐组」按钮点亮 / 点灭必须走与现在选「逐组标重」/「固定重量」相同的状态变更；「不设重量」= 清空重量值 + 统一重量模式，不新增存储值。
- **打开再收起不产生修改**（SPEC §9）：渲染、聚焦、测量都不得调用会标脏的 `edit`。
- 三个 % 选项之间切换不清空强度值；切到其他类型时清空，同现状。
- 尺寸以 `reference/card.css` 为准（卡宽 888、高上限 660、行四列 20 / 172 / 436 / 余下、下拉 88、数值格 48×24、一段 6 格、备注最少 51 高）。颜色沿用仓内现有 CSS 变量，不引入新色板；网页端只做浅色。
- 参照稿的 `.nc-*` 类名和 `card.js` 是原型，不要照搬进产品；现有类名上挂着测试和其他功能（视频定位、提醒高亮、单元格选中的 `data-plan-cell*`、`data-rowid`、`data-guard-field` 等），这些标识要保留。
- 动作选择浮层、后移面板仍渲染在卡片之外，不能被卡片的 `overflow` 裁掉。
- 不引入新依赖。不写解释性文字进界面（SPEC §2 已删掉两处）。
- 界面文案走 `S.editor.*`，不硬编码中文。

## 验收标准

SPEC「验收清单」20 条全过。交卷时在 JOURNAL 逐条写明：已自测通过 / 无法在沙箱内验证（说明原因）。带 ★ 的三条需要真实存量数据，沙箱里验不了就如实写，由收货方补验。

## 测试 seam

按 SPEC「测试 seam」三处先红后绿：`blockGridModel.test.ts`（定位与占列）、`intensityModel` 测试（不设重量判定、% 选项映射）、新建 `day-card-ui.test.tsx`（组表渲染与「打开再收起不产生修改」）。先提交会红的测试，再提交实现。

## 交付

- 分支 `feat/041-day-card`，从 `origin/main` 开；工作树 `~/Projects/apps/meetpr-plan-web-wt-041`（Codex 必须从这个目录启动）。
- 原子 verb-first commit。作为派出的实装作业时不 commit / push，由收货方补；接管全流程时按仓规交付。
- JOURNAL：`docs/journal/<派卡当天日期>-041-A.md`，返修追加在同一文件。
- 本地 `npm test`、`npm run lint`、`npm run build` 全过后交卷；PR 开草稿，T2，等 David「放行」才合并，不自合、不部署。
