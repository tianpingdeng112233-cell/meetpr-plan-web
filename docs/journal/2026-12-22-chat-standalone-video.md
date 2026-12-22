# 网页聊天播放学员的独立视频

T1 / P0（所有教练都看不到这类视频，学员端 2026-12-23 10:00 上架）。只改本仓前端，后端不动。

## 任务卡

先读仓根 `CONTEXT.md`、`CLAUDE.md`。

### 现状与根因

学员在 App 教练 tab 用「＋ → 视频」发的独立视频（App spec 113 / 后端 spec 069，附件 kind=`chat_video`）在教练网页只显示文字「[视频]」。

- 后端 `GET /conversations/:id/messages` 对这类消息返回：`kind:"text"`、`body:"[视频]"`、`set_ref:null`、`exercise_ref:null`、`video_id`、`video_url`（可空，900 秒过期）、`poster_url`（可空，900 秒过期）、`duration_seconds`（恒为 null）；计费拦截打开且教练未付费时 `video_url`、`poster_url` 为空并带 `video_locked:true`。
- `src/features/chat/MessagesPage.tsx` 的 `renderMessageBody` 只认带 `set_ref` 的组视频，其余一律输出 `body`。

识别条件（跨仓契约）：`video_id` 非空，且 `set_ref` 与 `exercise_ref` 都为空。`video_url` 为空时仍按视频卡显示，不退回文字。

### 要做成什么样

1. **聊天气泡**：显示视频封面加居中的 ▶，不再出现「[视频]」文字。封面用 `poster_url`，固定竖向框（约 132×176，圆角 8，`object-fit: cover`），与现有图片消息同一种气泡外观。没有封面或封面加载失败时，同尺寸深色底（`#111827`）加 ▶。整块是一个按钮，有可读的 aria-label，键盘可聚焦、回车可打开。界面上不加说明文字。
2. **大窗播放**：点封面打开全屏深色遮罩里的大窗，浏览器原生控制条，自动开始播放，横竖视频都完整显示（`contain`，不裁切）。右上角「下载」和「×」。点遮罩、点 ×、按 Esc 都能关，关后焦点回到封面按钮。打开期间编辑器的全局快捷键（空格、⌘Z、⌘S、方向键等）不得生效，参照 `src/components/PromptDialog.tsx` 的 `<dialog>` 与 `useGlobalKeyboardHandler` 写法。
3. **链接过期**：打开大窗时总是先重取这条消息拿新链接（`getMessages(conversationId, { mode:'before', seq: seq+1, limit:1 })`，核对 seq，和 `renewImage` 同法），取链接时显示现有文案 `S.video.gettingLink`。播放中途报错先静默重取一次链接并回到原进度；成功播放后这次机会重新计。重取失败或拿到的 `video_url` 为空，显示加载失败和「重试」。
4. **浏览器放不了**：学员传的是手机原片，可能是 HEVC / MOV，部分 Windows 浏览器解不了。两种情况都要识别：换新链接后仍触发 `error`；或 `loadedmetadata` 时 `videoWidth === 0`（只有声音没有画面）。此时大窗里显示一句「这个浏览器放不了这段视频，下载后可以看」和「下载」按钮。
5. **下载**：取新链接 → fetch 成 blob → 触发下载，复用 `src/features/video-forward/browser.ts` 的 `download`。文件名 `<学员名>-<MMDD-HHmm>.<mp4|mov>`，扩展名按 blob 类型定，非法文件名字符要清掉。下载中按钮显示进行中并禁用；失败给一句可重试的提示；关掉大窗要取消未完成的下载。
6. **计费锁**：沿用 `enforced && video_locked` 与 `blockVideo()` 的现有做法，锁定时封面显示现有的锁/VIP 标识，点了走 `blockVideo`，不打开大窗。
7. 切换学员或会话时，大窗关闭并停止播放。
8. 文案简体、英文、繁体齐全（繁体走 `npm run gen:zh-hant`）；能用现有词条就不新增。

### 不要动

- 组视频卡、动作卡、图片消息、被移除消息、已读回执、轮询与滚动行为。
- 「待看视频」计数与队列（聊天视频按设计不进）。左侧名单预览「[视频]」保持原样。
- 转发到微信、打点、画线、校准：本次不给聊天视频做。
- 不加依赖，不改后端，不改配置，不顺手重构。

### 测试 seam

优先用现有 `src/features/chat/MessagesPage-ui.test.tsx`（模拟 `getMessages`，从渲染后的 DOM 断言），`EditorChat` 场景在现有 `PlanWorkspace.test.tsx` 里补一条即可。先红后绿，红的输出记进本文件。至少覆盖：

- 独立视频显示封面按钮且不出现「[视频]」；`video_url` 为空时仍是视频卡。
- 点开先重取链接，用新链接播放，不用列表里的旧链接。
- 播放报错重取一次；再报错进入「放不了」并给下载；`videoWidth===0` 同样进入。
- 重取失败显示重试，重试成功能播。
- `video_locked` 且 `enforced` 时不打开大窗、走 `blockVideo`；`enforced` 为假时不因该字段拦截。
- Esc 与 × 能关、焦点回封面；打开期间编辑器快捷键不生效。
- 带 `set_ref` 的组视频、`exercise_ref` 消息、普通文字「[视频]」（无 `video_id`）、图片、removed 消息都和原来一样。

### 验收标准

以上行为逐条成立；`npx tsc --noEmit` 通过；相关测试通过。本机交换空间紧张：只跑相关测试文件，加 `--minWorkers=1 --maxWorkers=2`，**不要跑全量测试**，全量由收货方跑。

### 交付

只改文件，不 commit、不 push、不开 PR。把改动说明、先红后绿证据、没验到的项追加在本文件「实装记录」。

## 实装记录

### 2026-12-22 · Codex 实装

基线 `fix/chat-standalone-video` @ `e5d45de`。临时文件试写成功。开工时仅本卡未跟踪，保留任务卡原文。未 commit、push、开 PR 或部署。

- `src/api/types.ts` 补齐读取独立视频所需的三个可选字段。`src/features/chat/MessagesPage.tsx` 按 `video_id` 非空且两种引用都为空识别独立视频，沿用原气泡和会话内学员名。名单预览、其他消息分支、轮询、已读、滚动与待看队列不变。
- 新增 `src/features/chat/StandaloneVideo.tsx`。封面坏图回退，原生大窗隔离编辑器快捷键，关闭时暂停、取消下载并归还焦点。每次打开和下载重取同一条消息，校验序号。播放失败续签一次并回到原进度，收到 `playing` 后重新计次。连续失败或仅有音轨时提示下载。复用 `forwardBrowser.download`，文件名用学员名和消息发送时的本地月日、时分，去掉非法字符，按 blob 类型选择 MOV 或 MP4。
- `src/index.css` 在聊天样式中限定封面和播放器规则。`src/i18n/strings-chat.ts` 补简中、英文，`npm run gen:zh-hant` 更新 `src/i18n/strings-zh-hant.ts`。
- `src/features/chat/MessagesPage-ui.test.tsx` 新增 15 项，`src/features/workspace/PlanWorkspace.test.tsx` 新增 1 项真实编辑器场景。覆盖消息分流、链接和解码错误、下载、VIP、切换学员或会话、焦点、快捷键及右栏样式。

### 先红后绿

实装前首条回归原始输出如下。日志中的行号对应当时的测试文件。

```text
> meetpr-plan-web@0.1.0 test
> vitest run src/features/chat/MessagesPage-ui.test.tsx --minWorkers=1 --maxWorkers=2 -t 独立视频


 RUN  v2.1.9 /Users/david/Projects/apps/meetpr-plan-web-wt-chat-video

 ❯ src/features/chat/MessagesPage-ui.test.tsx (40 tests | 1 failed | 39 skipped) 20ms
   × MessagesPage > 独立视频 > 播放按钮保留在无链接、无封面和坏封面消息上，名单仍显示原预览 20ms
     → expected '07-22 周三王晨曦11:00[视频]王晨曦11:00[视频]' not to contain '[视频]'

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/features/chat/MessagesPage-ui.test.tsx > MessagesPage > 独立视频 > 播放按钮保留在无链接、无封面和坏封面消息上，名单仍显示原预览
AssertionError: expected '07-22 周三王晨曦11:00[视频]王晨曦11:00[视频]' not to contain '[视频]'

Expected: "[视频]"
Received: "07-22 周三王晨曦11:00[视频]王晨曦11:00[视频]"

 ❯ src/features/chat/MessagesPage-ui.test.tsx:904:67
    902|       await act(async () => { root.render(<Harness initial={[chat]} />…
    903|       expect(host.querySelector('.chat-row')?.textContent).toContain('…
    904|       expect(host.querySelector('.chat-thread')?.textContent).not.toCo…
       |                                                                   ^
    905|       const buttons = host.querySelectorAll<HTMLButtonElement>('.chat-…
    906|       expect(buttons).toHaveLength(2)

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed | 39 skipped (40)
   Start at  08:01:37
   Duration  723ms (transform 167ms, setup 12ms, collect 221ms, tests 20ms, environment 196ms, prepare 30ms)
```

先只实现封面，同一命令变为 `1 passed | 39 skipped (40)`。之后按行为逐项补红再修。下表列出各轮红测的原始片段，原始日志保存在本机临时目录 `/private/tmp/meetpr-chat-video.yvzgVG/`，目录可能被系统清理。

| 日志 | 修复前的失败 | 修复后 |
| --- | --- | --- |
| `02-red.log` | 仅有 `"mode": "latest"`，缺少 `"mode": "before"` | 每次打开先取新链接，三种关闭方式均归还焦点 |
| `03-red.log` | `expected '×正在获取播放链接…' to contain '视频加载失败'` | 错序、空链接、请求失败可重试 |
| `04-red.log` | `expected 'https://new.example/clip.mp4' to be 'https://new.example/next'`、`expected "pause" to be called at least once` | 续播与两种解码失败路径通过 |
| `05-red.log`、`06-red.log` | `expected "spy" to be called 3 times, but got 2 times`、`expected undefined to be true` | 下载重新取链接，等待时禁用，失败可重试，关闭时中止 |
| `07-red.log`、`10-red.log` | `expected '▶' to contain 'VIP'`、`expected <dialog …(3)>…(2)</dialog> to be null` | 初始锁定及续签才锁定均走 VIP 拦截 |
| `11-red.log` | 右栏通用按钮样式覆盖封面，得到 `6px`、`rgb(245, 246, 248)` | 计算样式验证 132×176、8px、深底白字及视频 `contain` |

最终验证命令及结果如下。

```text
npm test -- src/features/chat/MessagesPage-ui.test.tsx src/features/workspace/PlanWorkspace.test.tsx src/features/chat/EditorChat.test.tsx src/i18n/zh-hant-generated.test.ts --minWorkers=1 --maxWorkers=2
Test Files  4 passed (4)
     Tests  234 passed (234)
npx tsc --noEmit
tsc exit 0
git diff --check
exit 0
```

仅跑上述相关文件，含繁体生成一致性检查。完整结果见临时目录的 `final-related.log` 和 `final-tsc.log`。运行中有 Browserslist 数据过期和 Node `--localstorage-file` 路径警告，未改依赖或配置。

### 审查与未验项

- **Standards** 独立只读审查未发现仓规违规。低风险建议 1 项，下载流程后续若扩展，可单独拆出 hook。本次保持在组件内。
- **Spec** 独立只读审查发现 1 项，列表加载后权限到期，续签新返回的锁曾被当成加载失败。已先补红测、修复并通过定向复核。未发现其他任务卡偏差。
- **未验** 沙箱拒绝本机端口监听（`listen EPERM`）和无头 Chromium 启动（`MachPortRendezvousServer ... Permission denied`）。两次提权均返回 `Rejected("approval request failed")`。浏览器控制服务不可用，Chrome、Edge 未获操作授权。未取得真浏览器截图，未实测原生回车激活、自动播放、横竖画面、Windows HEVC/MOV 解码或实际下载落盘。临时目录中的 `preview.html` 是嵌入本地测试素材的离线预览，仅校验了打包和脚本语法。
- 模拟接口和媒体事件覆盖了上述业务分支。未联调真实学员消息、OSS 过期或跨域下载、真实计费账号。按卡未跑全量或 CI。

### 收货返修第 1 轮
- 红测：断言大窗唯一的「下载」紧跟说明，原实现说明下查到 `null`，1 失败、53 通过。
- `unsupported` 将同一个按钮移到说明下方，沿用重试布局和样式，右上角只留 ×。共用 `download` 和 `downloadState`。
- 绿测：`npm test -- src/features/chat/MessagesPage-ui.test.tsx --minWorkers=1 --maxWorkers=2` 54/54 通过，`npx tsc --noEmit` 退出 0。未做真浏览器验收。

## 收货（真实 Chrome + 本机后端与数据库副本）

学员号走真实上传接口发 4 条 `chat_video`：竖屏 H.264、横屏 H.264、62 MB 的 1080×1920 60 帧 HEVC `.mov`、只有声音能解的 MPEG-4 样片。教练号登录计划工作台逐条点。封面地址由本机代理补上（本机存储没有封面能力）。

| 场景 | 结果 |
| --- | --- |
| 四条都显示成封面，聊天里不再出现「[视频]」 | 通过 |
| 竖屏、横屏、HEVC 原片点开自动播放，有画面，完整在屏内 | 通过 |
| Esc、×、点遮罩关闭，焦点回到封面 | 通过 |
| 没有显卡解码的 Chrome 打开 HEVC：只有声音没有画面 | 显示「放不了」与下载 |
| 下载 HEVC 原片 | 大小与原文件一致，文件名 `苏晴-1222-1601.mov` |
| 视频地址第一次回 403 | 自动换新链接后播放 |
| 取链接失败 | 显示重试，点后播放 |
| 大窗打开时按 ⌘K、⌘Z | 编辑器无反应 |

有显卡解码与无显卡解码各跑一遍，全部通过，页面无脚本报错。收货中发现并返修 1 项：「放不了」的说明下缺下载按钮。

未验：Windows 浏览器实机；线上真实教练账号；OSS 对 HEVC `.mov` 出封面（出不来时为深色底加 ▶）。

合并前全量：155 个文件 2461 项通过（`--maxWorkers=3`），`npx tsc --noEmit` 通过。

## 任务卡 2：和反馈模式用同一个播放器，下载改成转发

David 2026-12-22 本机验收后改的要求，原话：「下载改成转发 然后和反馈模式的视频播放器保持一致」。取代任务卡 1 的第 2 条（全屏遮罩大窗）、第 5 条（下载）、第 4 条里的「下载」按钮。任务卡 1 其余条目不变：封面气泡、链接续签、放不了的识别、计费锁、切换学员关闭、三语。

参照图（现网反馈模式）：`docs/evidence/chat-standalone-video/ref-feedback-player.png`。

### 做成什么样

点聊天里的视频封面，打开的就是反馈模式那个深色竖窗：同一个 `PortraitVideoWindow` + `VideoWorkbench` 播放器，位置、尺寸、颜色、控件和快捷键都一致。**不许另写一套播放器或复制样式**；删掉卡 1 的 `<dialog>` 大窗、原生控制条和它的样式、文案、测试。

| 区域 | 反馈模式 | 聊天视频 |
| --- | --- | --- |
| 标题栏 | `W11 · D2 · 相扑硬拉 · 第 1 组…` | `聊天视频 · 12/22 16:01`（消息发送时间，本地时区，24 小时制） |
| 位置序号 | `1 / 1` | 当前已加载聊天里第几条视频，如 `3 / 4` |
| 关闭 | `Esc ×` | 相同；关闭后焦点回到对应封面 |
| 画面右上角 | 「?」+「转发」 | 相同 |
| 左右箭头 | 上一条 / 下一条 | 在聊天视频之间切换，按时间先后，到头禁用 |
| 进度条、播放、倍速、逐帧、时间、全屏、双击和单击画面 | 有 | 相同 |
| 画线 | 画完放进回复框 | 相同：放进普通聊天输入框的草稿，发送时作为聊天图片发给学员。不写打点；工具条里的「打点备注」输入框不显示（要写字直接打在聊天框里） |
| 打点、教练 RPE、教练校准、打点列表 | 有 | 不显示。后端打点只认训练组视频，且没有对应训练组 |
| 右侧聊天框 | 进入「回复这条视频」 | 保持普通聊天，不进入回复训练组视频的状态 |

### 互斥与清理

- 同一时间只有一个播放器：打开聊天视频时，正在看的训练组视频播放器和它的回复状态按现有「关闭」路径退出；反过来在队列、计划格或历史里打开训练组视频时，聊天视频关闭。
- 画线进行中不允许切走，沿用 `finishAnnotation` 提示。
- 切换学员、会话解绑、收起右栏、进入只读时的表现和反馈播放器一致；没有泄漏的播放声音。
- 回复框可停靠在视频左边或下方（spec 048 的 `ReplyVideoLayout`），聊天视频打开时同样有效，不互相遮挡。

### 不许发生的请求

聊天视频不是 `set_video`。播放器不得为它调用：打点读写、`getUploadUrl`、标记已看、教练反馈、RPE 校准、训练组视频列表刷新，也不上报组视频专用的播放埋点。链接续签一律走 `getMessages(conversationId, { mode: 'before', seq: seq + 1, limit: 1 })`。

### 转发

- 复用 `ForwardControl` 及其进度、确认窗、系统分享、Windows 提示和帮助入口。取片续签改为可传入，聊天视频传上面的续签方法，训练组视频行为不变。
- 没有训练组数据的视频，成片只带字标，不出现空的动作名或「undefined」。文件名 `<学员名>-<YYYY-MM-DD>.mp4`，日期按本地时区。
- **浏览器放不了时**（两种识别方式同卡 1）：画面区域显示「这个浏览器放不了这段视频，转发到微信后可以看」，下面一个「转发」按钮；此时右上角不再出现第二个「转发」。解不了码就没法合成字标，所以这里直接转发原片，不经过合成，也不依赖合成能力探测；扩展名按原片类型给 `.mp4` 或 `.mov`。确认窗、系统分享、下载回退和提示与平时一致。
- 界面上不再有「下载」按钮。用不到的词条删掉，繁体用 `npm run gen:zh-hant` 重新生成。

### 不要动

训练组视频的播放器、转发、队列、反馈、打点、历史视频的任何现有行为；后端；依赖；配置。`VideoWorkbench` 的改动要让训练组视频走原路径，现有测试一条都不许改断言来迁就（卡 1 自己新增的除外）。

### 测试 seam

沿用 `MessagesPage-ui.test.tsx`、`EditorChat.test.tsx`、`PlanWorkspace.test.tsx`、`VideoWorkbench-ui.test.tsx` 与 video-forward 现有测试。先红后绿，至少覆盖：点封面出现同一个播放器窗与标题、序号；上一条下一条；上面「不许发生的请求」逐个断言未调用；和训练组视频互斥两个方向；画线进普通聊天草稿并作为聊天图片发送、不写打点；转发用消息续签取片；放不了时只有一个「转发」且转发原片、不调用合成；关闭与 Esc、焦点归还；训练组视频仍有打点、画线、RPE、回复。

### 验收标准与交付

同卡 1：只跑相关测试文件，加 `--minWorkers=1 --maxWorkers=2`，不跑全量；`npx tsc --noEmit` 通过；不 commit、不 push。改动说明、先红后绿证据、未验项追加到本文件末尾「卡 2 实装记录」。

## 卡 2 实装记录

2026-12-22，基线 `fix/chat-standalone-video` @ `19c6ff8`。开工时工作区干净。保留卡 1 记录，以下只记卡 2。未 commit、push、开 PR 或部署。

### 改动

- `src/features/chat/MessagesPage.tsx`、`StandaloneVideo.tsx` 和 `src/index.css` 删除卡 1 的全屏弹窗、原生控制条及下载入口。会话按发送时间和序号排列已加载的独立视频，排除训练组、动作引用和已移除消息。按消息序号取新链接，保留封面、VIP 拦截和焦点归还。旧窗口迟到的计费锁不能关闭同一消息的新窗口。
- `src/features/plan-editor/PlanEditor.tsx`、`components/BlockHistory.tsx`、`components/PortraitVideoWindow.tsx` 和 `src/features/workspace/VideoWorkbench.tsx` 共用反馈竖窗、右栏锚点、快捷键和 `ReplyVideoLayout`。打开聊天视频退出训练回复，打开队列、计划格或历史视频释放聊天原片。收栏时竖窗仍然可见。主动关窗时若封面被隐藏，先展开「沟通」再归还焦点。只读禁止画线，解绑、会话失效或切换会话释放媒体。
- `src/features/chat/CommunicationComposer.tsx` 允许普通聊天图片省略打点回调。画线用现有截图工具，放入学员普通聊天草稿，提交时走 `sendChatImage`。画线中切换视频或关窗会提示先完成标注。聊天路径不读取或写入打点，不调用训练组取链、已看、反馈、RPE 校准、刷新列表或组视频播放埋点。
- `src/features/video-forward/ForwardControl.tsx` 复用确认、帮助、进度、系统分享和下载回退。聊天取片及续签都走单条 `getMessages`。正常合成只带字标，按学员名和消息本地日期命名。续签后再次出错或只有声音时，提示下方只显示一个转发入口，绕过编码能力判断和合成，按原片 MIME 保留 MOV 或 MP4。
- `src/i18n/strings-chat.ts` 清理旧下载词条并更新简中、英文，`npm run gen:zh-hant` 生成 `src/i18n/strings-zh-hant.ts`。
- 测试改动在 `src/features/chat/{MessagesPage-ui,EditorChat}.test.tsx` 与 `src/features/workspace/{PlanWorkspace,VideoWorkbench-ui,video-forward-ui}.test.tsx`。替换卡 1 的弹窗、下载测试，保留原训练组测试断言。

### 先红后绿

实装前首条回归的输出如下，行号对应当时文件。实现后同命令通过。原始日志保存在本机临时目录 `/private/tmp/chat-card2.c2u70g/`，可能被系统清理。

```text
> meetpr-plan-web@0.1.0 test
> vitest run src/features/chat/MessagesPage-ui.test.tsx --minWorkers=1 --maxWorkers=2 -t 用反馈竖窗


 RUN  v2.1.9 /Users/david/Projects/apps/meetpr-plan-web-wt-chat-video

 ❯ src/features/chat/MessagesPage-ui.test.tsx (55 tests | 1 failed | 54 skipped) 27ms
   × MessagesPage > 独立视频 > 用反馈竖窗按发送时间切换已加载的独立视频，关闭回到当前封面 27ms
     → expected undefined to be '聊天视频 · 12/22 09:07' // Object.is equality

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/features/chat/MessagesPage-ui.test.tsx > MessagesPage > 独立视频 > 用反馈竖窗按发送时间切换已加载的独立视频，关闭回到当前封面
AssertionError: expected undefined to be '聊天视频 · 12/22 09:07' // Object.is equality

- Expected:
"聊天视频 · 12/22 09:07"

+ Received:
undefined

 ❯ src/features/chat/MessagesPage-ui.test.tsx:946:62
    944|       await openClip()
    945|       const window = document.querySelector('.history-player')
    946|       expect(window?.querySelector('header b')?.textContent).toBe('聊…
       |                                                              ^
    947|       expect(window?.querySelector('header small')?.textContent).toBe(…
    948|       expect(window?.querySelector('.history-transport .video-frame-st…

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed | 54 skipped (55)
   Start at  08:30:34
   Duration  917ms (transform 216ms, setup 14ms, collect 281ms, tests 27ms, environment 226ms, prepare 37ms)
```

| 红测日志 | 修前证据 | 绿测日志 |
| --- | --- | --- |
| `01-red.log` | 找不到聊天竖窗标题 | `01-green.log` |
| `02-red.log`、`03-red.log` | 续签未换链接，零宽画面未暂停，原片无转发按钮 | `03-green.log` |
| `04-red.log` | 正常转发的帮助入口为 null | `04-green.log` |
| `05-red.log` | 过半时误调用一次 `markVideoViewed("clip")` | `05-green.log` |
| `06-red.log` | `expected …(2) to have a length of 1 but got 2` | `06-green.log` |
| `07-red.log` | 画线仍显示「打点备注（选填）」 | `07-green.log` |
| `08-red.log`、`09-red.log` | 读屏名称是训练视频，旧请求关闭新窗口，收栏后封面仍隐藏 | `09-green.log` |
| `11-red.log` | 画线时方向键没有发出 `finishAnnotation` 提示 | `11-green.log` |

最终验证见 `final-related.log` 和 `final-tsc.log`。只运行以下相关测试，未运行全量或 CI。Browserslist 数据过期和 Node 的 `--localstorage-file` 路径警告仍在，未改依赖和配置。

```text
npm test -- src/features/chat/MessagesPage-ui.test.tsx src/features/workspace/PlanWorkspace.test.tsx src/features/chat/EditorChat.test.tsx src/features/chat/CommunicationComposer.test.tsx src/features/chat/replyBoxLayout.test.ts src/features/chat/VideoQueue.test.tsx src/features/workspace/VideoWorkbench-ui.test.tsx src/features/workspace/VideoWorkbench.test.ts src/features/workspace/video-forward-ui.test.tsx src/i18n/zh-hant-generated.test.ts --minWorkers=1 --maxWorkers=2
Test Files  10 passed (10)
     Tests  381 passed (381)
npx tsc --noEmit
tsc exit 0
git diff --check
exit 0
```

### 审查与未验项

- **Standards** 独立只读审查未发现硬违规。两项建议已落实并复核，测试结束恢复 URL 替身，取片进度共用同一个百分比。
- **Spec** 独立审查发现的三项问题为旧计费锁响应、隐藏封面的焦点和读屏名称。均补红测后修复，连同画线方向键提示已通过定向复审。未发现剩余卡 2 行为偏差。
- **未验** 按本次要求未启动浏览器或监听端口。对照了参照图，停靠验证用了模拟几何尺寸。尚未实测真浏览器画面、全屏和自动播放、HEVC/MOV 解码、OSS 续签与跨域、真实文件合成、系统分享、Windows 下载落盘或线上账号。卡 1 的 Chrome 验收不覆盖卡 2。

## 任务卡 3：放不了时说明原因并给指引

David 2026-12-22 原话：「请说明原因，并且给予指引，不要就留个转发在那」。取代卡 2「转发」一节里「浏览器放不了时」的文案与布局；直接转发原片、不经过合成、右上角不再出现第二个「转发」照旧。

### 先判断真实原因，不靠猜

进入放不了状态时，用已有依赖 `mediabunny` 的 `UrlSource` 从视频地址读视频轨编码（只读元数据，走 Range，不下载整片；动态 import，不进首屏包）。读取期间先显示标题，最多等 4 秒；关闭或切换视频要取消。链接过期按现有续签方法重取一次。

- 编码是 `hevc` → 原因 A。
- 其他编码、没有视频轨、读不出来、超时 → 原因 B。

### 内容（播放器画面区域内，左对齐，数字序号，窄窗 361 宽内完整可见，内容超高时区域内滚动）

标题：**这段视频在这个浏览器里放不了**

原因 A：`学员手机录的是 HEVC（H.265）格式，这个浏览器解不了。视频没有坏。`
原因 B：`这个浏览器认不出这段视频的格式，也可能是文件不完整。`

小标题「现在想看」：

1. 只在原因 A 显示，按浏览器给一条：
   - Google Chrome：`打开 Chrome 的「设置 › 系统」，开启「使用图形加速功能（如果可用）」，再重启 Chrome`
   - 其他浏览器（Edge、Firefox、Safari、360、QQ 等）：`用最新版 Chrome 打开这个页面`
2. 两种原因都有：A 写 `还是放不了，就转发到微信，在手机上看`，B 写 `转发到微信，在手机上试试`。这一条下面紧跟「转发」按钮。

小标题「以后不再遇到」（只在原因 A 显示）：
   - 原片是 `video/quicktime` 或 `.mov`：`让学员在 iPhone 的「设置 › 相机 › 格式」里选「兼容性最佳」`
   - 其他：`让学员在手机相机的视频设置里，把编码改成 H.264`
   下面一个次要按钮「发给学员」：把下面这句放进当前学员的聊天输入框草稿并聚焦，不自动发送；草稿已有文字时另起一行追加，不覆盖；只读或不能聊天时不显示这个按钮。
   - iPhone：`麻烦在 iPhone 的「设置 › 相机 › 格式」里选「兼容性最佳」，以后发来的视频我这边就能直接看了。`
   - 其他：`麻烦在手机相机的视频设置里，把编码改成 H.264，以后发来的视频我这边就能直接看了。`

原因 B 的「现在想看」再加一条：`还不行，就让学员重新发一次`。

浏览器判断优先用 `navigator.userAgentData.brands` 里的 `Google Chrome`，没有时看 UA：含 `Chrome/` 且不含 `Edg/`、`OPR/`、`QQBrowser`、`360`、`MetaSr`、`LBBROWSER`、`Quark` 才算 Chrome。拿不准一律按「其他浏览器」。

英文、繁体同步（繁体走 `npm run gen:zh-hant`）。iPhone 英文设置名为 Settings › Camera › Formats › Most Compatible；Chrome 英文项为 Use graphics acceleration when available。

### 事实依据（已核对，不要改写成别的说法）

- Windows 版 Chrome 107 起默认支持 HEVC，靠显卡解码，不用装扩展：<https://github.com/StaZhu/enable-chromium-hevc-hardware-decoding>
- Edge 放 HEVC 要装微软商店的 HEVC 扩展，所以指引统一给 Chrome：<https://learn.microsoft.com/en-us/troubleshoot/microsoft-edge/development/video-playback-issues>
- iPhone「设置 › 相机 › 格式 › 兼容性最佳」之后录的是 H.264：<https://support.apple.com/zh-cn/116944>
- 「使用图形加速功能（如果可用）」取自本机 Chrome 中文语言包。

### 测试 seam、验收与交付

沿用卡 2 的测试文件，先红后绿。覆盖：两种原因的判定（含超时与读取失败落到 B）；Chrome 与非 Chrome 的第 1 条；`.mov` 与 `.mp4` 的学员指引；「发给学员」写入草稿、追加不覆盖、不自动发送、只读不显示；关闭时取消读取；画面里只有一个「转发」。其余同卡 2：只跑相关文件、`--minWorkers=1 --maxWorkers=2`、不跑全量、不 commit。结果追加到文件末尾「卡 3 实装记录」。
