# 2026-12-05 · 工作台移到 /coach，注册页到 /coach/register（web，T1）

> 先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读 `specs/033-coach-self-signup/SPEC.md`「注册」一节开头的 2026-12-05 改路由说明。本卡自包含；交付记录追加在文末。不 commit、不 push、不部署。

## 要做的（只改路由，不改任何页面样式）

- `/coach`：教练工作台。未登录显示现在根地址显示的登录框（开关开时是新登录页，关时是旧登录表单，和 `/coach/login` 一致的判断），登录后就是工作台。管理员登录后的去向不变。
- `/coach/register`：开关开时是新注册页，开关关时是原「申请成为 MeetPR 内测教练」页。
- 根地址 `/`：用 `history.replaceState` 跳到 `/coach`（保留查询串和 hash），不要整页刷新。
- 现有代码里所有「回到工作台」「登录后进入」「注册后进入」的跳转（`navigate('/')`、`href="/"`、注册成功、补绑完成、`/coach/welcome` 重定向、找回密码完成后等）改成 `/coach`；「去注册」「免费注册」链接改成 `/coach/register`；旧申请页里「已有账号？登录网页」指向 `/coach/login`。
- `/coach/login`、`/coach/reset`、`/coach/phone`、`/coach/set-password`、`/i/<code>` 行为不变。
- 配置请求失败时按开关关处理的逻辑保留。

## 验收

先红后绿：`/coach` 未登录显示登录、登录后渲染工作台；`/coach/register` 两种开关状态；`/` 跳 `/coach`；注册、登录、补绑后落在 `/coach`；邀请页与设密页不受影响。`npm run build`、`npm run lint`、全量测试通过。

## 交付记录

- 工作台迁至 `/coach`。访问根地址时用 `history.replaceState` 保留原查询串和 hash。未登录时按开关显示新旧登录页，已有教练会话直接打开工作台，管理员登录后仍在 `/` 进入管理后台。
- 注册入口迁至 `/coach/register`，开关关闭或配置请求失败时显示内测申请页。“已有账号？登录网页”直达 `/coach/login`。注册、教练登录、补绑和邮件设密成功后进入 `/coach`；短信找回密码继续回登录页并提示密码已重置。
- 先红后绿。入口测试先复现了工作台地址显示注册页，成功跳转测试先收到旧地址 `/`。另测根地址保留参数且历史条数不变、邀请直达、设密令牌清除及登录重试。最终 3 个定向测试文件共 65 项通过。
- 独立审查中，Standards 与 Spec 均发现从补绑地址恢复工作台后退出会落到旧登录框。补测复现后，退出改用应用内导航同步地址与视图。两轴复审均通过。
- 本地验收通过 `npm run build`、`npm run lint`、`npm test`（134 个文件，1763 项）及 `git diff --check`。路由交互在 jsdom 验证；沙箱拒绝 Vite 监听本地端口，独立 Chromium 也未能启动，因此未取得浏览器截图。
