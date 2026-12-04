# 2026-12-04 · 工作台第二版 · 卡 B 流程（web 032）

> 先读仓根 `CONTEXT.md`、`CLAUDE.md`、`README.md`，再完整读 `specs/032-workspace-restyle/SPEC.md` 第二到第六节，逐张看 `approved-screens/` 里的 `es-*`、`rq-*`、`mp-*`、`mi-*`、`mv-*`。本卡自包含；本文件同时是本卡的 JOURNAL，交付记录追加在文末「交付记录」节。
> 级别 T2：不 commit、不 push、不合并、不部署；改动留在工作区，由主持方收货后提交。

## 基线

本分支 `feat/032-workspace-flows` 建在卡 A 的 `feat/032-workspace-style`（PR #194，未合并）之上。卡 A 的样式层（中性底色、墨色按钮、圆角、总览重排、单日浮层）已在工作区，直接在它上面做。卡 A 的交付记录在 `docs/journal/2026-12-04-032-workspace-restyle-A.md`，可参考它对哪些文件、类名做了什么。

## 目标

spec 第二到第六节全部，含五处修复里的第 2 条：
- 二、新教练空状态（总览占位加小卡；计划编排、追踪以只读示例做底加邀请卡；示例计划日期从本周一起；追踪新配一份前端自带示例数据；所有「邀请学员」跳总览邀请卡）。
- 三、接受学员申请（卡片去服务期；接受弹窗四选一默认「先不设」；接受后表格最上并标出、底部提示带「写计划」；拒绝用自己的确认弹窗）。
- 四、发布与更新（去掉更新前的 `window.confirm`，状态「已更新 学员名 的计划」；首次发布确认弹窗保留只换样式）。
- 五、导入（黄标签改小胶囊；「同类写法」改名「没读懂的写法」，「写成 / 留空」二选一、「已处理」；原表写法仍进备注）。
- 六、视频反馈（待看视频、打点区套第二版；进度条单独一行；放进标注图后「发送」可见）。

`design-src/` 里的 `empty-b2.mjs`、`empty-t2.mjs`、`empty.mjs`、`requests.mjs`、`mid-import.mjs`、`mid-extra.css` 记录了当时在页面上怎么改的结构和样式，是参照物，效果落进本仓组件和现有 css。

## 约束

- 一比一照 `approved-screens/`；不改导航、不增删 tab；文案一字不差。
- 示例数据（计划、追踪）只读、只在前端，不发任何写请求；有了第一位已绑定学员后三处自动回正常界面。
- 服务期沿用现有接口和存法，规则不变；到学员上限点「接受」弹升档属于收费 spec，本卡不做。
- 不要用线上教练账号做任何写操作。

## 验收（主持方逐项收货）

spec 验收清单第 6–10 条和第 11 条（老账号第一屏正常、`npm run build`、类型检查、全部测试通过）。主持方会在本机演示环境（写请求全拦）截图与 `approved-screens/` 并排比对。

## 测试 seam

spec「测试 seam」里属于第二到第六节的：`RequestsPage.test.tsx`（卡片无服务期、弹窗默认与四选项、接受回调、拒绝弹窗）、`TrackingDashboard.test.tsx`（无学员渲染示例且只读）、`sampleData.ts` 本周一起算、编辑器更新路径不调用 `window.confirm` 且首次发布仍确认、`groupedFixes.ts`/`GroupedTextFixes.tsx`（互斥、已处理、两种选择都进备注）、`RosterBoard.test.tsx` 空状态占位。先红后绿，红的输出记进 JOURNAL。

## 交付记录

本卡基于卡 A 的工作台样式，改动覆盖 spec 第二至第六节。以下按 29 张定稿记录实现与沿用的界面。测试使用本地样例和模拟接口，未向线上教练账号写入数据。

### 逐屏改动

| 定稿 | 教练看到的变化 |
|---|---|
| `es-board-new.jpg` | 总览保留邀请卡，空申请只显示「暂无新申请」。学员表保留五列表头，八行占位逐渐淡出，中间显示「还没有学员」。 |
| `es-editor-b2.jpg` | 五周本地示例从本周一开始，W1 标为当前周，学员旁标「示例」。周表压淡、只读，省去草稿、待核对和画像载入提示。中央卡可复制邀请消息和链接、扫二维码，原发布位置的「邀请学员」跳到总览邀请卡。 |
| `es-tracking-b2.jpg` | 「示例学员」下用七周本地数据绘制八张只读图卡。中央邀请卡与总览、编排页共用邀请码、二维码和复制逻辑。 |
| `rq-new.jpg` | 收起的申请只显示学员、时间、资料摘要和右侧的「拒绝」「接受」。服务期移入接受弹窗。 |
| `rq-new-open.jpg` | 点摘要可展开自填资料与给教练的留言，详情横跨整张卡，两个操作留在首行。 |
| `rq-multi.jpg` | 多条申请紧凑排列，每条独立展开和操作，为三条同时展示腾出空间。 |
| `rq-accept-default.png` | 「接受申请」弹窗列出学员摘要和四个选项，默认「先不设」。点「接受」后才提交。 |
| `rq-accept-3m.png` | 选择「3 个月」后白色胶囊标出所选期限，下方显示按本地日历计算的「服务至」日期。一个月与三个月均沿用月末规则。 |
| `rq-accept-custom.png` | 选择「自定」展开日期框，填写后可提交，沿用原接口的 `service_until` 字段。 |
| `rq-reject.png` | 工作台弹窗以学员姓名确认拒绝，红字「拒绝」提交，「取消」或关闭可返回申请卡。 |
| `rq-after.jpg` | 接受后新学员置顶，用浅金底和左金线标出。没有计划时显示「未排计划」，底部「已接受 学员名」的「写计划」直达该学员。 |
| `mp-1-draft.jpg` | 草稿沿用卡 A 的周表、状态栏及「发布给学员」主按钮。首发入口与已发布计划的更新入口分别处理。 |
| `mp-2-confirm.jpg` | 首发仍打开确认弹窗，过去训练周的补记选项保留原文及默认值；复选框与文案顶端对齐，底部使用胶囊按钮。 |
| `mp-3-published.jpg` | 首发成功后在原计划显示已发布状态，沿用真实计划内容与顶栏样式。 |
| `mp-4-dirty.jpg` | 修改已发布计划后仍显示未推送状态和「更新计划」。常规更新点击即提交，确有未绑定行将被跳过时仍需确认。 |
| `mp-5-updated.jpg` | 保存成功显示「已更新 学员名 的计划」。失败和部分更新沿用各自提示，避免误报成功。 |
| `mi-1-paste.jpg` | 粘贴入口沿用共享导入弹窗，保留原表输入、上传方式与说明文字。 |
| `mi-2-weeks.jpg` | 沿用原选周列表及勾选操作，识别和后续批量处理针对选中周。 |
| `mi-3-summary.jpg` | 识别结果保留周、训练日、动作数摘要；下方显示「没读懂的写法」，虚线框标出原表文字和受影响的动作数。 |
| `mi-4-summary-bottom.jpg` | 「需要注意的」改为小胶囊，「推断数值」浅金，其余浅灰。「无日期周」为零时隐藏，保留其他说明。 |
| `mi-5-resolved.jpg` | 「写成」可选择强度制式并填写数值，合法值以墨色边框和实心圆点标选，右上显示「已处理」。测试覆盖 RPE 7.5。 |
| `mi-5b-blank.jpg` | 选择宽 108px 的「留空」后，状态切到右侧并显示「已处理」。可切回「写成」，两种选择均保留原表文字。 |
| `mi-6-created.jpg` | 处理完成后通过原路径创建草稿；逐组写入所选强度或空值，并把原表写法并入原备注。 |
| `mv-1-open.jpg` | 待看区改浅底、圆形翻日按钮、白色视频卡、墨色选中框与状态胶囊。播放器保留原总高，控制栏上方有独立进度条。 |
| `mv-2-marker.jpg` | 打点编辑区位于控制栏上方，输入框圆角。24px 拖动区内使用 6px 轨道、16px 圆点，已播放部分为金色。 |
| `mv-3-markers.jpg` | 每个打点在时间轴上对应一根白线；侧栏每条为白卡，先显示时间再显示文字，去掉「提示」标签。 |
| `mv-4-draw.jpg` | 沿用冻结当前视频帧、黄线绘制及撤销等工具，标注说明输入框改为胶囊形。 |
| `mv-5-compose.jpg` | 插入标注图后，输入区按内容撑高，上方对话区让出高度；图片、正文与「发送」在同一输入区。 |
| `mv-6-sent.jpg` | 沿用发送及回显路径，标注图与反馈进入对话，输入区随附件移除收回空间；视频列表保留选中框与状态胶囊。 |

### 先红后绿与验证

| 测试入口 | 首次失败与修复后断言 |
|---|---|
| `RosterBoard`、`sampleData`、`TrackingDashboard` | 旧空态缺少占位表和追踪图，示例日期固定。现在校验表头和占位、八张只读图、跨年本地周一及 W1 当前周。 |
| `PlanWorkspace` | 初次接受后表首仍是旧学员；从别处绑定首位学员后返回页面没有打开计划；示例历史栏仍含「画像载入中」。现在覆盖接受置顶、直接写计划、重新聚焦加载、邀请数据同源和示例无计划写入。 |
| `RequestsPage` | 原内联日期框和浏览器确认无法通过四个弹窗用例。现覆盖默认无期限、月末、自定、取消与拒绝，断言接口参数和回调；两种邀请卡都校验复制内容。 |
| `updateRetry`、`locked-ui`、`import-doubts-ui` | 常规更新预期确认框调用 0 次，旧路径实际 1 次。修复后还验证成功、重试、部分失败、未绑定警告和首发补记复选框两个分支。 |
| `ImportPlanDialog` | 四组导入用例起初找不到「没读懂的写法」。现在检查互斥选项与「已处理」，并核对建稿批次中每组的 RPE、RIR、百分比或空值及原备注。 |
| `VideoWorkbench-ui` | 8 秒视频拖到第 4 秒时，已播放宽度预期 `50%`，原界面返回 `undefined`。现在断言播放时间、50% 进度以及第 2 秒打点的 25% 位置。 |

- `npm run build` 通过。Vite 提示浏览器数据过期和主包超过 500 kB。
- `npm run lint` 通过，执行 TypeScript `tsc --noEmit`。
- `npm run test` 通过，129 个测试文件、1662 个用例全部通过。
- `git diff --check` 通过。改动留在本工作树，等待主持方收货。

29 张定稿均已查阅。1440 × 900 真浏览器逐屏比对、标注图插入后的实际可见区域、历史教练首屏和学员端接收结果仍需主持方在演示环境核验。示例追踪采用自拟数值，进度区按 spec 的 24px 分配，控制栏占 40px 以维持播放器总高。

### 工作区文件

```text
 M src/features/chat/communication.css
 M src/features/plan-editor/PlanEditor.tsx
 M src/features/plan-editor/components/BlockHistory.tsx
 M src/features/plan-editor/components/TopBar.tsx
 M src/features/plan-editor/components/block-history.css
 M src/features/plan-editor/draftMirror-ui.test.tsx
 M src/features/plan-editor/import/GroupedTextFixes.tsx
 M src/features/plan-editor/import/ImportPlanDialog.test.tsx
 M src/features/plan-editor/import/ImportPlanDialog.tsx
 M src/features/plan-editor/import/import-doubts-ui.test.tsx
 M src/features/plan-editor/import/import.css
 M src/features/plan-editor/locked-ui.test.tsx
 M src/features/plan-editor/sampleData.ts
 M src/features/plan-editor/updateRetry.test.tsx
 M src/features/workspace/OverviewInvite.tsx
 M src/features/workspace/PlanWorkspace.test.tsx
 M src/features/workspace/PlanWorkspace.tsx
 M src/features/workspace/RequestsPage.test.tsx
 M src/features/workspace/RequestsPage.tsx
 M src/features/workspace/RosterBoard.test.tsx
 D src/features/workspace/SamplePreviewBanner.tsx
 M src/features/workspace/StatsViews.tsx
 M src/features/workspace/TrackingDashboard.test.tsx
 M src/features/workspace/TrackingDashboard.tsx
 M src/features/workspace/VideoWorkbench-ui.test.tsx
 M src/features/workspace/VideoWorkbench.tsx
 M src/i18n/strings-import.ts
 M src/i18n/strings-workspace.ts
 M src/i18n/strings-zh-hant.ts
 M src/index.css
?? docs/journal/2026-12-04-032-workspace-restyle-B.md
?? src/features/plan-editor/sampleData.test.ts
?? src/features/workspace/sampleTracking.ts
```

### 返修 1

主持方首轮逐屏比对通过 27/29。本轮按两张差异图修复，改动涉及两份样式、两份测试和本卡记录。

| 首轮对照图 | 修复与验证 |
|---|---|
| [mv-5-compose](evidence/032-B/compare/mv-5-compose.jpg)（同组 `mv-*` 共用） | 移除播放状态给日期卡增加的墨色边框和内阴影；鼠标悬停在播放日也沿用普通卡片外框。对应动作砖保留黄底墨框，键盘聚焦日期卡仍显示焦点环。`video-plan-alignment-ui.test.tsx` 先复现播放时多出内阴影、悬停时又多出实线，再验证播放前后外框一致和键盘焦点可见。 |
| [mi-5-resolved](evidence/032-B/compare/mi-5-resolved.jpg) | 首轮截屏前，填写 RPE 7.5 后按 Tab，键盘焦点移至「留空」。现在「写成」保留选中墨框，「留空」保留普通浅边；仅当键盘焦点可见时，其圆点周围出现金环。`ImportPlanDialog.test.tsx` 先复现整按钮出现 `2px solid var(--focus-ring)`，再验证焦点与选中状态可区分。 |

`npm run build`、`npm run lint`、`npm run test` 均通过，129 个测试文件、1664 个用例全绿（新增 2 个回归用例）。`git diff --check` 通过。上述链接是首轮证据，修复后的真浏览器截图待主持方复验。

### 主持方收货（2026-12-05）

- 本机演示环境（写请求全拦、改动接口用假返回）按定稿路径截了 29 屏，并排图在 `evidence/032-B/compare/`。首轮 27 屏一致；返修 1 修掉视频反馈时日卡多出的黑框、「写成」选中时「留空」的橙边，`mv-5-compose`、`mi-5-resolved` 重截确认一致。
- `rq-after` 截图里没有新学员行和「已接受」提示：截图用的假学员列表没有加入学员 G，而提示按设计要等学员出现在名单里才显示，属于截图条件限制，组件测试已覆盖接受后置顶、提示和「写计划」。
- 顶栏「试用 / VIP」入口是收费卡 034 的范围。
- 本机 `npm run build`、`npm run lint` 通过，全量 129 个文件 1664 通过。
