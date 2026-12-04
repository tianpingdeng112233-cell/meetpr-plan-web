# 2026-12-04 · 工作台第二版 · 卡 A 样式层（web 032）

> 先读仓根 `CONTEXT.md`、`CLAUDE.md`、`README.md`，再完整读 `specs/032-workspace-restyle/SPEC.md`，逐张看 `specs/032-workspace-restyle/approved-screens/`。本卡自包含；本文件同时是本卡的 JOURNAL，交付记录追加在文末「交付记录」节。
> 级别 T2：不 commit、不 push、不合并、不部署；改动留在工作区，由主持方收货后提交。

## 目标

spec 第一节「第二版样式（全工作台）」全部：颜色（按 `design-src/NMAP.md` 换成中性色）、形（墨色胶囊按钮、圆角、导航、顶栏、卡片、Archivo 字体随仓库发）、四个栏目与 15 个延伸页面、总览表格重排、单日展开浮层、五处修复中的 1、3、4、5。第二到第六节（空状态、接受申请、发布更新、导入、视频反馈，含修复 2）是卡 B，**本卡不做**。

## 做法

- `design-src/*.css` 是设计时叠在现有页面上的覆盖层，是参照物：把效果落进 `src/index.css` 和各 feature 的 css（`block-grid.css`、`communication.css`、`import.css` 等），用本仓已有的 CSS 变量和类名组织；不要把覆盖层整段原样贴进来，不要新增大量 `!important`。暖色原值按 `NMAP.md` 换成中性值。
- 总览表格重排要改组件（`src/features/workspace/` 下的总览行、`OverviewTags.tsx` 等）：提醒折叠、完成率文字加细条、删周总量、力量两排。`design-src/lib-board.mjs` 记录了当时在页面上怎么重排，数据字段都在现有接口里。
- 单日展开浮层：按 spec 的尺寸；格子带 `grid-area`，左偏移按计划区可见区左边算；横向滚动过的计划区也要贴左。
- 字体：`design-src/Archivo-VF.ttf` 复制到 `public/` 或 `src/assets/`，`@font-face` 引用，只用于数字和原来用等宽字体的地方。

## 文件范围

`src/index.css`、`src/features/**` 下的 css 与总览、单日展开相关组件，字体文件，相关测试，本 JOURNAL。不动后端接口调用、不动业务逻辑（总览重排只改展示）。

## 约束

- 一比一照 `approved-screens/`；行高、列宽除单日展开外不动；不改导航结构、不增删 tab。
- 本机跑真实页面看效果：`npm run dev`（5180），后端用本地或 `.env.local` 指定的获准环境；**不要用线上教练账号做任何写操作**，看样式只读即可。
- 拿不准的地方在 JOURNAL 写问题，不自己发挥。

## 验收（主持方逐项收货）

spec 验收清单第 1–5 条（逐屏比对、暖色清零、总览、单日展开、五处修复里属于本卡的四处）和第 11 条（老账号第一屏正常、`npm run build`、类型检查、全部测试通过）。逐屏截图存 `docs/journal/evidence/032-A/`，文件名与 `approved-screens/` 一一对应（1440×900）。

## 测试 seam

`RosterBoard.test.tsx`：提醒折叠（含「+N」）、完成率文字、力量两排、无周总量。样式本身靠截图比对，不写像素断言。先红后绿，红的输出记进 JOURNAL。

## 交付记录

### 本次交付

在 `feat/032-workspace-style`（基点 `44e0fd9`）完成第一节的展示层及回归测试，改动留在工作区。总览继续使用已有统计、学员进度和提醒数据。工作台与邀请页随包加载 Archivo，正文沿用系统中文字体。

### 逐屏对照

已按 4 个主栏目和 15 个延伸页面实现。浏览器实拍 0/19；以下文件名同时是主持方在 `docs/journal/evidence/032-A/` 中保存 1440×900 截图时使用的文件名。

| 定稿 / 证据文件名 | 本卡改动 | 截图证据 |
|---|---|---|
| `board-redesign.jpg` | 总览改为学员、提醒、近 4 周训练、PR / e1RM、距赛五列，行高 52px。留言和视频保留独立入口；其余可见状态按优先级显示一个胶囊，其后用「+N」展开。训练次数配细进度条，力量按三项分登记、实测两排，缺值显示「—」。 | 待主持方浏览器核对 |
| `editor-after.jpg` | 计划区使用浅灰底、白色日卡和灰色动作条；调整当前周期、反馈和发布按钮的形状。长保存状态可收缩并悬停查看全文。右栏空视频提示与标题对齐，视频对应动作保留黄底墨框。 | 待主持方浏览器核对 |
| `catalog-after.jpg` | 分类选项改为 10px 圆角，新建按钮改为墨色胶囊，左栏、列表表头与计数采用共用底色和数字字体。 | 待主持方浏览器核对 |
| `tracking-after.jpg` | 趋势卡片使用 16px 圆角、浅描边及淡投影；学员切换、图表标签和数值沿用现有数据与栏位。 | 待主持方浏览器核对 |
| `ext-account.jpg` | 账户菜单按最长菜单项撑宽，最小宽度 132px；「入驻指南与邀请学员」保持单行，菜单使用 14px 圆角。 | 待主持方浏览器核对 |
| `ext-actuals.jpg` | 显示实际开关采用胶囊外形；已练动作的逐组实绩和重量差异在浅灰动作条中展示。 | 待主持方浏览器核对 |
| `ext-cycle.jpg` | 周期菜单使用白色圆角面板和中性投影；周期名可收缩，菜单继续显示计划日期、当前项及原有操作。 | 待主持方浏览器核对 |
| `ext-dayover-a.jpg` | 未练日编辑器浮在周视图上层，保存该周收起时的高度；横滚及计划区改宽时重算可见区位置。名称、组、次、强度、重量、备注的目标列宽依次为 179、46、66、232、150、89px。 | 待主持方浏览器核对 |
| `ext-dayover-b.jpg` | 已练日使用相同浮层。动作行最小高度 44px，强度、重量和实际完成标签可换行撑高，其他周压暗至 40%。 | 待主持方浏览器核对 |
| `ext-exercise.jpg` | 动作详情抽屉左侧两角改为 20px，使用灰色遮罩和侧向投影；底部「在计划中使用」改为墨色胶囊。 | 待主持方浏览器核对 |
| `ext-history.jpg` | 历史栏的数值和日期使用 Archivo，栏内字段、操作及宽度沿用原布局；左侧日卡、动作条使用第二版样式。 | 待主持方浏览器核对 |
| `ext-invite.jpg` | 邀请页采用定稿渐变、24px 圆角白卡及淡投影；邀请码用 Archivo，保留 iPhone、安卓两列二维码。样式限定在邀请页。 | 待主持方浏览器核对 |
| `ext-newex.jpg` | 新建动作抽屉使用共用遮罩与圆角，名称输入框为 12px 圆角，动作类别、肌群选项和底部操作改为胶囊。 | 待主持方浏览器核对 |
| `ext-newplan.jpg` | 手动新建表单使用共用字体与中性底色；切换创建方式的底槽改为胶囊，名称和首日日期框使用 12px 圆角。 | 待主持方浏览器核对 |
| `ext-palette.jpg` | 命令面板使用灰色遮罩、20px 圆角与投影；当前结果使用浅灰色胶囊，快捷键使用 Archivo。 | 待主持方浏览器核对 |
| `ext-password.jpg` | 改密码弹窗更新遮罩、20px 圆角面板、12px 圆角输入框、焦点色和胶囊按钮。 | 待主持方浏览器核对 |
| `ext-picker.jpg` | 选动作沿用名称输入框和候选列表，当前候选用墨底亮字；底层采用单日浮层的名称列宽、行高与圆角。 | 待主持方浏览器核对 |
| `ext-progress.jpg` | 学员进度入口保留完成天数和 W/D 定位。跳到周视图的训练日后采用第一节统一规定的浮层，周行保持原高度。 | 待主持方浏览器核对 |
| `ext-rail.jpg` | 展开的学员栏使用工作台共用字体、边线、圆角与选中底色。顶栏的学员名、周期与保存状态可收缩，为发布操作留位。 | 待主持方浏览器核对 |

另有 29 张卡 B 定稿（`es-*` 3 张、`rq-*` 8 张、`mp-*` 5 张、`mi-*` 7 张、`mv-*` 6 张），归入第二至第六节的后续交付。

### 改动文件

下表按仓库目录列出工作区的 27 个文件。

| 仓内目录 | 文件 |
|---|---|
| `src/` | `index.css` |
| `src/assets/fonts/` | `Archivo-VF.ttf` |
| `public/fonts/` | `Archivo-OFL.txt` |
| `src/features/workspace/` | `StatsViews.tsx`、`OverviewTags.tsx`、`overviewBoard.ts`、`PlanWorkspace.tsx`、`ChangePasswordDialog.tsx` |
| `src/features/workspace/` 测试 | `RosterBoard.test.tsx`、`overviewBoard.test.ts`、`PlanWorkspace.test.tsx` |
| `src/features/plan-editor/components/` | `BlockGrid.tsx`、`DayColumn.tsx`、`ExercisePopover.tsx`、`TopBar.tsx`、`block-grid.css`、`block-history.css`、`StudentProfile.test.tsx` |
| `src/features/plan-editor/` | `block-grid-ui.test.tsx`、`import/import.css` |
| `src/features/chat/` | `communication.css` |
| `src/features/onboarding/` | `InviteLandingPage.tsx`、`OnboardingPages.tsx`、`onboarding.css` |
| `src/i18n/` | `strings-stats.ts`、`strings-zh-hant.ts` |
| `docs/journal/` | `2026-12-04-032-workspace-restyle-A.md` |

### 验证

| 命令或检查 | 结果 |
|---|---|
| `npm run build` | 1/1 通过，Vite 转换 282 个模块，生成的资源含 Archivo 字体与许可文件。构建有两项提示：Browserslist 数据较旧，主 JS 块超过 500 kB。 |
| `npm run lint` | 仓内独立类型检查入口，执行 `tsc --noEmit`，1/1 通过，0 个类型错误。 |
| `VITEST_MIN_FORKS=1 VITEST_MAX_FORKS=3 npm run test` | 全量 128/128 个测试文件、1653/1653 个用例通过，0 失败、0 跳过。全部用例在无监听端口环境运行。 |
| 总览及关联回归 | 上述全量中，RosterBoard 12、overviewBoard 13、PlanWorkspace 113、block-grid-ui 71、StudentProfile 10，共 219 个用例通过。覆盖 7/8 天边界、四状态的「+3」及跳转、9/12、0/12、0/0、仅有登记值及趋势方向。 |
| 颜色、字体与差异检查 | 在 `src/` 的 314 个 CSS、TS、TSX 文件中检查 NMAP 的 12 个十六进制值及 4 个 RGBA 模式，旧值命中 0 处。随包字体和设计源的 SHA-256 相同。`git diff --check` 通过。 |

**先红后绿。** 在旧组件上分别运行三条新增或改写的 RosterBoard 用例，三次各有 1 条按预期失败：四种状态全部平铺，缺少「+3」；表头仍出现「完成率 / 周总量」；只有登记值的学员在实测行显示了「S120」，期望为「S—」。修改后这三条均通过。首轮全量另发现旧界面断言和一项拼音检索耗时断言失败（15/1652）；更新了展示断言，最后全量限制为最多三个测试进程，沿用原有性能阈值。

### 开放问题与待验

无待定产品问题。定稿中「学员进度」仍展示旧版展开方式；实现以第一节统一的周视图单日浮层为准。「试用 / VIP」入口沿用 spec 的范围约定。

19 屏截图及带历史数据的老教练首屏均为「待主持方浏览器核对」。复核重点是横向滚动后浮层的左右边缘、已练行的控件换行、展开学员栏且状态很长时的发布按钮，以及视频行高亮和空队列内边距。本轮未操作线上教练账号。

### 返修 1

主持方首轮逐屏核对结果为 18/19 屏匹配。选动作遇到长保存状态、展开学员栏导致可用宽度变小时，都出现了同一处顶栏问题：学员名和周期名过早省略。见[选动作对照](evidence/032-A/compare/ext-picker.jpg)和[学员栏对照](evidence/032-A/compare/ext-rail.jpg)。

学员名和「更新计划」或「发布给学员」按内容保留宽度。周期先按完整名称占位，状态使用剩余空间；当长状态缩至 3em（当前字号下约 36px）后，周期才开始省略。状态保持单行，悬停可读全文。

本轮改动 3 个文件：

- `src/features/plan-editor/components/block-history.css` 调整顶栏空间的分配顺序。
- `src/features/plan-editor/components/TopBar.test.tsx` 增加草稿发布、已发布待更新两个用例，挂载真实 TopBar 与样式表，检查收缩顺序、主按钮、单行省略和悬停全文。修复前两例均在学员名的 `flex-shrink` 断言失败（预期 0，实际 1），修复后 TopBar 的 13/13 个用例通过。
- `docs/journal/2026-12-04-032-workspace-restyle-A.md` 追加本次返修与验证记录。

返修后的两处画面均为「待主持方浏览器核对」。本轮使用既有对照图与组件测试，未生成新截图。

| 验证命令 | 本轮结果 |
|---|---|
| `npm run build` | 1/1 通过，282 个模块。仍有 Browserslist 数据时效和主 JS 块大小两项提示。 |
| `npm run lint` | 1/1 通过，`tsc --noEmit` 报告 0 个类型错误。 |
| `VITEST_MIN_FORKS=1 VITEST_MAX_FORKS=3 npm run test` | 128/128 个测试文件、1655/1655 个用例通过，0 失败、0 跳过。 |

### 主持方收货（2026-12-04）

- 本机演示环境（写请求全拦）按定稿同样的路径截了 19 屏，并排图在 `evidence/032-A/compare/`：19 屏与定稿一致。差异只有三类，都不是本卡问题：顶栏「试用 / VIP」入口（收费 spec）、邀请页二维码（本机没配安装地址）、个别截图里「显示实际」开着（截图时的开关状态）。
- 返修 1（顶栏挤的时候学员名被截断）已修，`ext-picker`、`ext-rail` 重截确认：学员名完整、状态文字先缩、「更新计划」完整可见。
- 本机 `npm run build`、`npm run lint` 通过，全量测试 128 个文件 1653 通过（返修后 Codex 报 1655 通过）。
