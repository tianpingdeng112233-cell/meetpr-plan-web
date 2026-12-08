# 040 CARD — Windows 一律下载（plan-web）

先读仓根 `CONTEXT.md`（「转发」「角标」两条），再读本目录 `SPEC.md` 的 §1.3、§1.5、§1.6、§4 文案表、验收 15 与「测试 seam」里 2026-12-08 的那条。SPEC 是本卡正典，验收以它为准，不自定范围。

## 目标

线上 Windows 教练点「转发」后会弹系统分享窗口，选微信必然「共享失败」，页面随后没有任何下文。改成：Windows 上成片做好后直接下载，底部出现一条不会自动消失的提示，告诉教练从浏览器右上角的下载栏把文件拖进微信。macOS 与其它平台一个字都不变。

## 文件范围

- `src/features/video-forward/browser.ts`：`ForwardDependencies` 增加 `isWindows(): boolean`，实现放在 `forwardBrowser` 里，写法对照现有的 `isMac()`（先看 `navigator.userAgentData.platform === 'Windows'`，没有时退回 `navigator.platform` / UA 里的 `Win`）。
- `src/features/video-forward/ForwardControl.tsx`：`forward()` 里 Windows 分支跳过分享直接走现有的下载路径；Windows 下的已下载提示不设 4 秒定时器，并做成整条可点、点一下收起。
- `src/features/video-forward/forward.css`：仅当可点的提示条需要补样式时才动（保持现有 `.forward-toast.ok` 的外观，去掉按钮默认边框与底色即可）。
- `src/i18n/strings-video.ts`：新增一条 Windows 已下载提示（简体、英文按 SPEC §4 表），然后 `npm run gen:zh-hant` 生成繁体。
- `src/features/workspace/video-forward-ui.test.tsx`：seam A 的新用例；测试里的 `deps` 补上 `isWindows`，默认返回 `false`。
- `docs/journal/2026-12-08-040-windows-download.md`。

别的文件不动。不改合成、取片、提醒窗、角标、检查脚本。

## 约束

- 非 Windows 平台的现有分支、文案、定时一律不变；现有测试的断言不改（`deps` 对象补一个默认 `false` 的 `isWindows` 不算改断言）。
- Windows 提示条的收起时机只有 SPEC §1.6 列的四种。「再次点转发」现有代码已经在点击时清掉提示；切换视频与关闭播放器若现有的卸载路径已覆盖，用测试证明即可，不要另加机制。
- 不加关闭图标、不加任何解释性文字；可点的提示条要有按钮语义，无障碍名就是它的文字。
- 不引入新依赖，后端零改动。
- 主入口分块 gzip 体积增长不超过 1 KB，在 JOURNAL 里报数。

## 验收标准

SPEC 验收 15（其中「拖进微信收到原生视频」由 David 在真实 Windows 上人工验，不在本卡自测范围），加上验收 12 的不回归。

## 测试 seam

`src/features/workspace/video-forward-ui.test.tsx`（seam A，沿用现有挂载方式与假依赖），先写红再实装：

1. `isWindows` 为真、`canShare` 为真、仍在手势内：不调用 `share`，调用 `download`，文件名符合 §1.4，提示文字是 Windows 那条。
2. 同上，过 4 秒（以及更久）提示仍在。
3. 四种收起：点提示本身；再次点「转发」；换一条视频重新渲染；播放器关闭。
4. 同一条视频第二次点「转发」：不再取片与合成，立即再下载一次。
5. `isWindows` 为真时「去开启」提示不出现。
6. `isWindows` 为假时现有用例全部原样通过（不新增断言，只确认没碰坏）。

## 交付

- 工作树 `~/Projects/apps/meetpr-plan-web-wt-040`，分支 `fix/040-windows-download`（base `main`），不合并。
- JOURNAL：`docs/journal/2026-12-08-040-windows-download.md`（先红输出摘要、绿、闸门结果、体积、偏离 SPEC 之处）。
- 闸门：`npm test` 全量、`npx tsc --noEmit`、`npm run build`、`npm run gen:zh-hant -- --check`、`git diff --check`。pinyin 性能用例在高负载下会超时，报告即可，不要改。
- git commit / push 若被沙箱拦截，保留工作区改动交 Opus。
