# 040 CARD — 转发视频到微信（plan-web）

先读仓根 `CONTEXT.md`（「转发」「角标」「视频标记」「反馈模式」四条），再读本目录 `SPEC.md` 与 `approved-screens.html`（用浏览器打开看状态，或直接读其中的 CSS 数值）。SPEC 是本卡正典，验收以它的「验收清单」为准，不自定范围。

## 目标

教练在网页视频播放器里点一次「转发」：浏览器本地把角标合进这条视频，完成后直接弹出系统分享面板（选微信发到群）；浏览器不能分享文件或超过 5 秒手势窗口时自动下载并提示。第一次转发弹一次提醒窗。只改网页，后端零改动。

## 文件范围

- 新目录 `src/features/video-forward/`：
  - 角标排版与绘制（从 `specs/040-video-forward/reference/` 的安卓实现移植规则：`badge-presentation.ts` 的缺数据规则、`badge-palette.ts` 的颜色、`VideoBadgeCard.tsx` 的尺寸、`VideoBadgeLogoMark.tsx` 的圆盘、`BadgePlacement.kt` 的位置与 `scale = min(宽, 高×9/16)/540`）；字标路径取自 `reference/meetpr-wordmark-plain-on-dark.svg`，拷成源码常量，不得重画。
  - 合成（mediabunny 动态加载；SPEC §3 的成片要求、码率规则、300 MB 上限、探测与预热）。
  - 转发流程控制（SPEC §1.3 的状态与分支：取片抢跑、进度、手势窗口判断、分享 / 下载 / 失败 / 重试、成片缓存、切换视频与关闭时取消）。五个外部依赖（取片、合成、分享、下载、是否仍在手势内）做成可注入，测试里换假的。
  - 按钮、提醒窗、提示条三个界面件与样式。
- `src/features/workspace/VideoWorkbench.tsx`：在视频画面容器里挂按钮与提示条，把当前视频的播放地址、元数据（动作名 / 重量 / 次数 / RPE / 学员名 / 上传日期）、`annotationOpen`、锁定状态传进去。**不改**现有播放、打点、画线、反馈逻辑；顶栏与控制条不动。
- `src/features/plan-editor/components/PortraitVideoWindow.tsx`：仅当提醒窗需要挂在窗口层、或 Esc 需要先关提醒窗时才动，改动尽量小。
- 文案：`src/i18n/` 里视频相关的那份 strings（简体 + 英文，按 SPEC §4 的表），`npm run gen:zh-hant` 生成繁体。
- `package.json` / lock：运行时依赖 `mediabunny@1.66.5`、开发依赖 `playwright-core`，已由 Opus 在本工作树装好（沙箱里连不上 npm）；新增脚本 `"check:video-forward": "node scripts/check-video-forward.mjs"`。
- `scripts/check-video-forward.mjs`：真实浏览器检查脚本（SPEC「测试 seam」B）。
- 测试：`src/features/workspace/video-forward-ui.test.tsx`（seam A）；角标排版若抽纯函数可加一个小单测。
- `docs/journal/2026-12-07-040-video-forward.md`。

## 约束

- 不改后端、不新增接口调用（取片用播放器已有的签名地址，过期时复用现有 `getUploadUrl`）。
- mediabunny 必须动态 `import()`，主入口分块体积不因本卡增长超过 5 KB（gzip）；在 JOURNAL 里报懒加载分块的 gzip 体积。
- 技术验证原型在 `~/Projects/scratch/2026-12-07-video-forward/spike/`（`compose.js`、`badge.js`、`scripts/check.mjs`、`REPORT.md`、`out/report.json`），可参考画布叠加与检查脚本的写法；**其中手写的 `mp4.js` 不得搬进仓**，`samples/` 里是真人视频，**不得拷进仓**。
- 检查脚本的样例一律运行时用 ffmpeg 生成到临时目录（`testsrc` / `sine` 之类的合成画面即可），仓里不放任何视频文件。必须覆盖：H.264 竖屏带 AAC、无音轨、HEVC（`hvc1`）、带 `rotate=90` 元数据、横屏、60 秒 1080×1920。校验项见 SPEC 验收 4、5、10。
- SPEC §3 点名的三个问题（长片失败、第一条 9.5 秒、体积 3 倍）要给出原因与修法，写进 JOURNAL。
- 提醒窗、提示条、进度是界面元素，不用浏览器原生 `confirm` / `alert` / `title`。按钮与提醒窗要有无障碍名；进度用 `aria-live` 或等价方式报百分比。
- 界面不加任何解释性文字，文案只有 SPEC §4 表里的那些。
- 不引入除上述两个之外的新依赖。不改现有测试的断言（确需调整的在 JOURNAL 说明原因）。
- 网页端只有浅色主题；提醒窗白卡的颜色取编辑器现有变量（近黑 `#111827`、描边 `#E5E7EB`）。

## 验收标准

SPEC「验收清单」1–12。其中 3（Mac Chrome 弹系统面板、微信收片）与 5 的「与安卓成片逐项一致」由 Opus 和 David 在真机上做；10 的检查脚本若沙箱里起不了 Chrome，由 Opus 在沙箱外跑——脚本必须交齐，并在 JOURNAL 写明你那边的原始报错。其余须有对应 UI 测试。

## 测试 seam

- A：`VideoWorkbench` 渲染级 UI 测试，先写红再实装。注入假依赖覆盖：按钮出现 / 隐藏条件、提醒窗（取消、确认、已确认不再弹、换账号再弹、Esc）、进度、在手势内 → 调分享、超出手势窗口或 `canShare` 为假 → 下载 + 提示条、`AbortError` 不提示、取片 / 合成失败 → 重试、同一条视频第二次立即分享、切换视频取消任务。
- B：`npm run check:video-forward`，真实 Chrome 里跑真实合成，ffprobe / ffmpeg 校验。实现前先让它红（合成入口未实现），实现后绿。

## 交付

- 工作树 `~/Projects/apps/meetpr-plan-web-wt-040`，分支 `feat/040-video-forward`（base `main`），不合并。
- JOURNAL：`docs/journal/2026-12-07-040-video-forward.md`（先红输出摘要、绿、闸门结果、三个问题的原因与修法、懒加载分块体积、偏离 SPEC 之处）。
- 闸门：`npm test` 全量、`npx tsc --noEmit`、`npm run build`、`git diff --check`。pinyin 性能用例在高负载下会超时，报告即可，不要改。
- git commit / push 若被沙箱拦截，保留工作区改动交 Opus。
