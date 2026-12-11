# 卡 D · 网页 031 管理后台举报页、停用/恢复、教练端已移除与发送被拦

先读仓内 `CONTEXT.md`、`CLAUDE.md`，再读本目录 `SPEC.md` 全文（「平台处理」「停用账号」「内容过滤」「跨仓 wire 契约」「各端要点 · 网页」「验收清单」「测试 seam」），并看本目录 `approved-screens/03-admin.png`（拼图第 10 屏 = 举报页，第 11 屏 = 停用能力示意）。`approved-prototype.html` 是学员端稿，仅供理解行为。

## 工作树与分支

- 工作树：`/Users/david/Projects/apps/meetpr-plan-web-wt-031`，分支 `feat/031-report-unbind-suspend`，基于 `origin/main`。就在当前分支实装。
- 本卡是 Claude 派出的实装作业：**不 commit、不 push**，留未提交改动给 Claude 收货。
- 后端卡 A 并行在做，按 SPEC 契约对接，用现有测试 mock 边界，不连任何远端后端。

## 目标

1. 管理后台左栏新增「举报」，带待处理数；举报页按拼图第 10 屏，沿用后台现有卡片、徽标、按钮样式。每条举报显示：双方账号（显示名 + 角色）、理由、补充说明、提交时间、学员勾选的内容（文字、图片、视频；图片视频可点开看；已移除的标出）；超过 24 小时（`overdue`）标红。处置：有勾选内容时「保留」/「删除这 N 条」；没有时只有「关闭」。处置后从列表消失；409 显示「已处理」类提示并刷新。
2. 用户详情页启用现有危险操作卡里的「停用账号」，保留它现有文案与输入姓名的二次确认；补「已停用」状态显示（列表与详情，读 `suspendedAt`）和「恢复账号」。同卡里的「解绑关系」本轮仍不开放：把现有 `ADMIN_WRITE_ENABLED` 总开关拆成按动作控制（停用/恢复开、解绑关系关）。不能对管理员和自己显示可用的停用。
3. 教练端：聊天和反馈里 `removed:true` 的内容显示「该内容已被移除」（灰色占位，三语走本地字符串，不用接口里的中文）；发送聊天/反馈/整日反馈/视频打点文字收到 422 `CONTENT_BLOCKED` 时提示「内容含违规信息，无法发送」并保留草稿；登录收到 403 `ACCOUNT_SUSPENDED` 显示「账号已停用」「如有疑问，请联系 support@meetpr.cn」；使用中收到 401 `ACCOUNT_SUSPENDED`，或换发令牌收到 401 `{error:"AUTH_INVALID_REFRESH", reason:"ACCOUNT_SUSPENDED"}`（2026-11-30 契约修订），回登录页并显示同一提示。

## 文件范围

- `src/api/admin.ts`（+ `admin.test.ts`）：`GET /admin/reports`、`POST /admin/reports/:id/decision`、`POST /admin/users/:id/suspend|restore`，用户类型加 `suspendedAt`。
- `src/features/admin/AdminWorkspace.tsx`（+ `AdminWorkspace.test.tsx`）及其拆出的子组件：左栏「举报」、举报页、危险操作卡。
- `src/i18n/strings-admin.ts` 及教练端字符串：简繁英三语（繁体沿用仓内 `npm run gen:zh-hant` 流程）。
- `src/api/chat.ts`、反馈相关 API 与类型：解 `removed`（缺省/false/true 都兼容）、识别 `CONTENT_BLOCKED`。
- 教练端聊天、反馈、整日反馈、视频打点的显示与发送处理；登录页与 `src/api/client.ts`/`errors.ts` 的 `ACCOUNT_SUSPENDED` 处理。
- JOURNAL：`docs/journal/2026-11-30-031-D.md`（一卡一文件）。

## 约束

- 只做浅色，配色跟计划编辑器与现有后台。拼图第 11 屏只表达有这个能力，样式以现有危险操作卡为准。
- 界面不靠解释性文字表达功能（不加说明段落、图例脚注）；不出现「拉黑」「屏蔽」。
- 后台不显示举报前后的聊天，只显示勾选内容。教练端看不到任何举报信息，也收不到删除通知。
- 不动 063 教练点评的举报页与开关。
- 守仓内 `npm run lint`（`tsc --noEmit`）与现有代码风格，不自设规则；不新增依赖；不新增测试框架。
- 不部署、不改 `.env*` 真值、不碰任何密钥。

## 验收标准（本卡）

1. 后台「举报」左栏带待处理数；列表最早在前；超 24 小时标红；有内容时「保留」「删除这 N 条」，无内容时只有「关闭」；处置后消失；409 有提示；图片视频可点开。
2. 停用：现有文案 + 输入姓名二次确认；成功后显示「已停用」与「恢复账号」；恢复后状态回正常；「解绑关系」仍不可用；管理员/自己不可停用。
3. 教练端已移除内容在聊天与反馈原位置显示「该内容已被移除」；旧响应（无 `removed`）显示不变。
4. 教练端发送被拦：提示文案正确、草稿保留、不自动重试；含手机号/链接的正常消息照常发。
5. 教练登录 403 与使用中 401 `ACCOUNT_SUSPENDED` 显示停用提示。
6. 简繁英三语齐全；`npm run build`、`npm test` 全绿。

## 测试 seam

沿用已有边界，逐行为先红后绿，不在未约定 seam 加测试：
- `src/api/admin.test.ts` 的请求形状。
- `AdminWorkspace.test.tsx` 的举报页与停用、恢复。
- 教练聊天与反馈对 `removed` 和 `CONTENT_BLOCKED` 的显示（落在现有对应组件测试里）。
