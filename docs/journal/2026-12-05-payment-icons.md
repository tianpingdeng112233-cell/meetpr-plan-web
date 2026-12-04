# 2026-12-05 · 付款方式换成正式图标（web 034 补丁，T0）

> 本卡自包含；交付记录追加在文末。不 commit、不 push、不部署。

David 12/05 确认了图标效果。主持方已把两张图放进 `public/payments/`：`wechat-pay.png`（96×96，从微信官方 WeDesign 品牌页「手机客户端标志」原图裁出，透明圆角）、`alipay.png`（49×49，David 提供的支付宝图标，已去白底）。

要做的：`src/features/vip/Payment.tsx` 里付款方式图标改用这两张 PNG（现在是 `'/payments/' + … + '.svg'`）；删除 `public/payments/wechat-pay.svg`、`alipay.svg` 两个占位文件；全仓确认没有其它地方再引用这两个 svg；图标显示尺寸保持现状不变（`object-fit: contain`，不拉伸）。改相关测试里对 svg 路径的断言。`npm run build`、`npm run lint`、全量测试通过。

## 交付记录

- 付款方式按钮和两种渠道的付款提示均已使用本卡提供的 PNG。图标保持 18 × 18 px，以 `object-fit: contain` 等比显示。
- 已删除两个 SVG 占位文件。全仓检索仅在本卡和 034-B 历史记录中命中旧文件名。`dist/payments/` 仅含两张 PNG，逐文件比对与源文件一致。
- 在付款弹窗现有的渠道切换用例中补了两个按钮的 PNG 路径断言。用例在旧实现上失败，替换后随全量测试通过。`npm test` 通过 134 个文件、1763 项测试，`npm run build`、`npm run lint` 和 `git diff --check` 均通过。
- 浏览器实屏待核验。沙箱禁止 Vite 监听端口和 Chromium 启动，浏览器连接宿主也不可用。
