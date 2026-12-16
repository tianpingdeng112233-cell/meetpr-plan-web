# 034 · 试用期视频开放后的收费弹层清理

2026-12-16 · T1 · feat/trial-video-open · 基线 origin/main 4ddae22

按 CONTEXT「试用」和 034 第 61、129 行，视频 402 沿用默认到期标题和开通或续费动词。移除试用专用分支，保留后端 video_locked 判断。未改布局、导航、样式或正典文档。

## 验证

- 先改 VipWorkspace 工作台测试，模拟视频 402。与 vipGate 一起运行，15 通过、1 失败，异常 trial 回包仍显示旧标题。改实现后 16/16 通过。正常 expired 和异常 trial 都弹出「试用已结束」「开通后可继续看视频」，编辑内容保留。API 表已有 expired 用例，移除 trial 行。
- 全仓查 trial 状态、视频锁和简繁旧文案。横幅、顶栏、我的 VIP、帮助及 i18n 均未发现自行限制试用视频。src 仅 VipWorkspace.test.tsx:47 否定断言命中旧标题，旧说明无命中。034 作废说明和 12 月 5 日历史 JOURNAL 保留。
- npm test 首轮 2078/2079，pinyin.test.ts:53 耗时 1298 ms 超过 1000 ms。构建结束后原样重跑 148 文件 2079/2079 通过。npm run lint、独立 tsc --noEmit、npm run build 均通过。构建有大分块提示。
- 独立 Standards 和 Spec 审查各 0 项。沙箱阻止启动 Chromium 和本地监听，浏览器连接不可用，未完成目视验证。未联调真实后端。
