# 050 卡 A：行内方向键 + 选完动作光标留在动作名

左右键与 Tab / Shift+Tab 的行为及验收以 [卡 B](CARD-B.md) 为准。

先读仓根 `CONTEXT.md` 和 `CLAUDE.md`，再读本卡。

- 级别：T1（单模块，无架构、无迁移、无新依赖）
- 来源：David 2026-12-19 真机反馈并拍板（两段录屏：焦点在强度值、重量下拉、次数之间乱跳；选完动作后焦点被带走）
- 分支：`feat/050-row-keyboard-nav`（base = `origin/main`）
- 本卡由 Claude 派出：只改工作区，不 commit、不 push

## 目标

教练在计划工作台里改一行动作的数字时，左右键只在这一行里走，Tab 才换到下一个动作。从联想下拉选完动作后，焦点留在动作名输入框，光标在名字末尾。

## 现状（origin/main@70dc123）

键盘分发在 `src/features/plan-editor/PlanEditor.tsx` 的 `useGlobalKeyboardHandler`（约 2262–2402 行）。对带 `data-plan-cell-key` 的输入：Tab、Enter 和四个方向键都 `preventDefault`，先 blur 提交，再调 `moveCellSelection`（约 2182 行）→ `movePlanCell`（`selectionModel.ts`）。ArrowLeft = `previous`、ArrowRight = `next`、Tab = `next`、Shift+Tab = `previous`，这条链会跨行，也会停在没有数字输入的格上并把焦点交给格里的下拉框。选中联想条目走 `bindRowAt`（约 1685–1706 行）。行号是侦察时的位置，以你读到的代码为准。

## 要改成的行为

单元格字段按 `PlanCellField`：`name`、`sets`、`reps`、`intensity`、`weight`，逐组模式下 `intensity` / `weight` 按 `setIndex` 展开成多格。

1. **ArrowRight / ArrowLeft 只在当前动作行内移动**，顺序是界面上从左到右看到的顺序：组数 → 次数 → 强度值（逐组时依次每一组）→ 重量（逐组时依次每一组）。
2. **只停在有数字输入框的格**。某格当前没有可输入的数字（例如强度选了「不设强度」、重量选了「不设重量」，格里只剩下拉框）就跳过。强度模式下拉、重量模式下拉、「逐组」「力竭」开关都不在这条链上，仍可用鼠标操作。
3. **到头停住**。在行内最后一个数字格按 ArrowRight、在组数格按 ArrowLeft 回到动作名（见第 4 条）之外，不跨行、不跨日、不换周，焦点留在原格。
4. **动作名输入框里左右键移动文字光标**（浏览器原生行为，不拦截）。例外：光标已在文字末尾且没有选区时按 ArrowRight，进入本行第一个数字格；在组数格按 ArrowLeft，回到动作名输入框，光标放在文字末尾。联想弹层可见时沿用现有例外，不改。
5. **Tab 换到下一个动作行，Shift+Tab 回上一个动作行**。行的先后按界面显示顺序（主项区在前、辅助区在后，即 `orderRowsForDisplay` 的顺序）。落点：目标行已有动作名时落在它的第一个数字格（按第 2 条取第一个可停的格）；目标行动作名为空时落在动作名输入框。当天最后一行再按 Tab、第一行再按 Shift+Tab 的去向沿用现状（现在链条怎么跨日就怎么跨日），落点规则同上。
6. **ArrowUp / ArrowDown、Enter、Esc、Alt+←/→、⌘S、IME 组字期间不分发、联想弹层的 Enter/↑/↓，全部不变。**
7. **选完动作后焦点不走**。从联想下拉用鼠标点选或按 Enter 选中一条后：弹层关闭，焦点在这一行的动作名输入框，光标在名字末尾（`selectionStart === selectionEnd === value.length`），不自动跳到组数或别的格。选中的动作让这一行从主项区换到辅助区（或反过来）时同样成立，焦点跟着这一行走。
8. 以上规则对单日编辑卡（spec 041）和周格里的表格模式一致生效，两处共用同一套分发。
9. 数字格内左右键仍然不移动格内文字光标（与现状一致），聚焦即全选的现有行为不动。

## 取代清单

- `specs/041-day-card/SPEC.md` 验收第 15 条里「单元格方向键移动，行为与现状一致」：左右键与 Tab 的行为由本卡取代，上下键与 Enter 仍与当时一致。请在该条后面补一句指向本卡的说明，不改其余内容。
- `src/features/plan-editor/__tests__` 下断言旧 Tab 链（Tab 逐格前进、行尾跨到下一行第一格等）的用例按本卡新行为改写，不是回归。改了哪些旧断言在 JOURNAL 里逐条列出。

## 文件范围

- `src/features/plan-editor/PlanEditor.tsx`
- `src/features/plan-editor/selectionModel.ts`
- 上面两个文件对应的测试，以及为第 7 条必须动到的联想输入组件
- `specs/041-day-card/SPEC.md`（只加一句指向）
- `docs/journal/2026-12-19-050-A.md`（新建）

超出这个范围先停下，在 JOURNAL 里写明原因，不要顺手改。

## 约束

- 不改任何布局、样式、文案，不新增依赖。
- 不动复制粘贴、框选、填充柄、拖动排序、保存与发布链路。多日框选复制是另一项在盘问中的需求，本卡不碰。
- 锁定行（学员已完成的训练日）沿用现有的可聚焦规则。
- 守仓内 `npm run lint`（`tsc --noEmit`），仓内配置是唯一事实源。

## 测试 seam（先红后绿）

1. `src/features/plan-editor/__tests__/cell-selection-ui.test.tsx`：界面层键盘用例，是本卡的主 seam。先写会红的用例，覆盖验收清单 1–7，再实装。
2. `src/features/plan-editor/__tests__/selectionModel.test.ts`：仅当 `movePlanCell` 新增或修改了移动语义时补纯模型用例。

不在别的 seam 上新增测试。

## 验收清单

1. 组数格按 ArrowRight 三次：依次到次数、强度值、重量（单值强度、有重量的行）。
2. 重量选「不设重量」的行：强度值格按 ArrowRight，焦点不动，不落到重量下拉上。
3. 逐组强度的行：ArrowRight 依次走过每一组的强度值，再到重量。
4. 行内最后一个数字格按 ArrowRight、行内第一格按 ArrowLeft 回到动作名之后再按 ArrowLeft：都不离开这一行。
5. 动作名输入框里光标在中间时按左右键，光标在文字内移动；光标在末尾按 ArrowRight 进入组数格；组数格按 ArrowLeft 回到动作名且光标在末尾。
6. 任一数字格按 Tab：到下一个动作行的第一个数字格；下一行动作名为空时到它的动作名输入框。Shift+Tab 对称。主项区最后一行按 Tab 到辅助区第一行。
7. 联想下拉点选和 Enter 选中各一例：选完焦点在本行动作名输入框、光标在末尾、弹层已关。再加一例选中后该行换区（主项区 → 辅助区），焦点仍在该行动作名输入框。
8. ArrowUp / ArrowDown / Enter 的既有用例不改且仍通过。
9. `npm run build` 与 `npm test` 全绿，JOURNAL 写明测试总数。

## 交付

工作区改动（不 commit）+ `docs/journal/2026-12-19-050-A.md`：写明红测试的命令与失败输出摘要、改了哪些旧断言、最终 `npm run build` 与 `npm test` 的结果、以及任何没做到的验收项。

## 返修 R1（2026-12-19，真浏览器收货后）

第一轮在 Chrome 里逐键按过，验收清单 1–8 与 Enter、鼠标点选两种选法都通过。下面两处行为要改，一处要加固。原卡第 5 条里「当天最后一行再按 Tab 的去向沿用现状」作废，以本节为准。

1. **Tab 接受联想后不换行**。联想弹层可见时按 Tab 选中高亮条目，效果要和 Enter 一样：弹层关闭，焦点留在本行动作名输入框，光标在名字末尾，这一次 Tab 不触发换行。现状是选中后立刻执行换行；这一行又是当天最后一行时，日卡直接切到了下一天（W1·D1 新增辅助项 → 输入「臀桥」→ Tab，日卡变成 W1·D2，焦点在 D2 第一行组数）。弹层不可见时 Tab 仍按换行处理。
2. **Tab 不离开当天**。当天最后一个动作行按 Tab、第一个动作行按 Shift+Tab：焦点留在原格，不跨日、不换周，打开的日卡不切换。现状是最后一行按 Tab 会把日卡切到下一天（W1·D2 最后一行重量格 → Tab，日卡变成 W1·D3）。`nextRow` / `previousRow` 只在同一天的行里找目标，找不到就原地不动。
3. **`pickedName` 不能留到下一次无关的 `weeks` 变化**。选中的条目和已绑定的一样、`weeks` 没有变化时，这个标记不能悬着，等到之后别的编辑触发 `weeks` 变化再把焦点抢回动作名。请保证它只对紧接着的这一次选中生效，并加一条会红的用例。

测试 seam 不变（`cell-selection-ui.test.tsx`，必要时 `selectionModel.test.ts`）：先为上面三条各写会红的用例，再改到绿。第一轮里断言「跨日、跨周」的 Tab 用例按本节改写，并在 JOURNAL 的「返修 R1」一节列出。其余约束、文件范围、交付方式同原卡，仍然不 commit、不 push。
