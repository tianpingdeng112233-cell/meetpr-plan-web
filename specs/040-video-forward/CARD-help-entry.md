# 040 CARD — 「?」帮助入口（plan-web）

先读仓根 `CONTEXT.md`（「转发」「角标」两条），再读本目录 `SPEC.md` 的 §1.1、§1.7、§4 文案表里 2026-12-08 新增的那行、验收 16 与「测试 seam」里关于验收 16 的那条。SPEC 是本卡正典，验收以它为准，不自定范围。

## 目标

在视频播放器的「转发」胶囊左边加一个常驻的圆形「?」。教练点它，在新标签页打开帮助页 `/help/forward-wechat.html`，里面讲 Mac 与 Windows 上怎么把视频发到微信。帮助页文件已经放在 `public/help/forward-wechat.html`（Opus 生成，单文件），本卡不改它的内容。

## 文件范围

- `src/features/video-forward/ForwardControl.tsx`：在「转发」按钮旁渲染这个链接。它与按钮共用同一套出现条件（现有的 `if (!url || !supported || hidden) return null`）。
- `src/features/video-forward/forward.css`：圆形链接的样式，以及让它贴在胶囊左边的布局。
- `src/i18n/strings-video.ts`：新增无障碍名（简体「怎么发到微信」、英文 `How to send to WeChat`），然后 `npm run gen:zh-hant`。
- `src/features/workspace/video-forward-ui.test.tsx`：seam A 的新用例。
- `docs/journal/2026-12-08-040-help-entry.md`。
- `public/help/forward-wechat.html`：已在工作区，**不要改动、不要格式化**，原样随提交带上。

别的文件不动。

## 约束

- 样式数值照 SPEC §1.7：直径 28；底 `rgba(15,23,42,.30)`、描边 `1px rgba(255,255,255,.38)`、悬停底 `.50`；白色「?」15px Medium，圆内水平垂直正居中（用 flex 或 grid 居中，不靠 padding 和行高凑）；与胶囊垂直居中对齐、间距 8。
- 「转发」胶囊现在的位置（距上、右各 12）、尺寸、各状态外观不变。胶囊宽度会随状态变化（「转发」、进度百分比、「重试」），「?」要始终贴在它左边 8px，不能写死 `right` 数值。可以把两者包进一个定位容器，但现有按钮的类名 `forward-button` 与状态类保留，现有测试和收货脚本靠它定位。
- 链接语义：`<a href target="_blank" rel="noopener">`，`href` 用 `import.meta.env.BASE_URL + 'help/forward-wechat.html'`。点它不调用取片、合成、分享、下载，不弹提醒窗，不改变转发的任何状态；鼠标移到它上面也不触发「转发」按钮的取片抢跑。
- 不加文字说明、不加气泡提示；无障碍名用 `aria-label`。
- 非本卡范围的行为、文案、现有测试断言一律不变。不引入新依赖，后端零改动。
- 主入口分块 gzip 体积增长不超过 1 KB，在 JOURNAL 里报数。

## 验收标准

SPEC 验收 16 的界面部分与验收 12 的不回归。帮助页本身的内容、线上地址返回 200、真实浏览器里的观感由 Opus 验。

## 测试 seam

`src/features/workspace/video-forward-ui.test.tsx`（seam A，沿用现有挂载方式与假依赖），先写红再实装：

1. 能转发时链接出现：`href` 以 `help/forward-wechat.html` 结尾、`target="_blank"`、`rel` 含 `noopener`、无障碍名「怎么发到微信」。
2. 「转发」不出现的三种情况（无播放地址、浏览器不支持合成、画线中）链接也不出现；退出画线后一起回来。
3. 点链接：`fetchSource`、`compose`、`share`、`download` 都没被调用，提醒窗没出现。
4. 转发处于进度中与失败（「重试」）状态时链接仍在。
5. 英文界面下无障碍名是 `How to send to WeChat`。

另在 JOURNAL 里贴一行构建后的检查：`dist/help/forward-wechat.html` 存在且与 `public/` 里的逐字节相同。

## 交付

- 工作树 `~/Projects/apps/meetpr-plan-web-wt-040`，分支 `feat/040-help-entry`（base `main`），不合并。
- JOURNAL：`docs/journal/2026-12-08-040-help-entry.md`（先红输出摘要、绿、闸门结果、体积、偏离 SPEC 之处）。
- 闸门：`npm test` 全量、`npx tsc --noEmit`、`npm run build`、`npm run gen:zh-hant -- --check`、`git diff --check`。pinyin 性能用例在高负载下会超时，报告即可，不要改。
- git commit / push 若被沙箱拦截，保留工作区改动交 Opus。
