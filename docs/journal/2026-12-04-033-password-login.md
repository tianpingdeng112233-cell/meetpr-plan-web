# 033 教练密码登录 · 2026-12-04

## 行为与路由

未登录访问 `/coach` 或 `/coach/login` 都显示 033 登录页。`/` 继续重定向到 `/coach`。自助注册关闭、配置请求被拒或返回 503 时，页面只显示手机号或邮箱、密码、「登录」与「忘记密码？」。右上角「免费试用」指向 `/coach/register`，关闭时仍进入原内测申请页。其他未匹配路径继续走旧 `LoginScreen`，其样例预览入口仍可用。

手机号密码登录始终提交 E.164 手机号、密码及 `role: 'coach'`。邮箱密码登录仅在开关开启时发送角色。教练进入工作台，管理员进入管理后台。开启时保留双标签、短信登录和 `/coach/reset` 链接。关闭时「忘记密码？」直接打开既有邮箱找回表单，可返回登录；重置成功后回填邮箱、清空密码并显示 `S.auth.passwordUpdated`。

## 文件

- `src/App.tsx` 为两个教练入口传入配置值，保留未知路径兜底。
- `src/features/auth/CoachLoginPage.tsx` 按开关选择登录方式、邮箱请求体与找回入口，复用 `ForgotPasswordScreen`。
- `src/features/auth/coach-access.test.tsx` 通过真实 App 和 fetch 桩验证开关、失败回退、缓存复查、请求体、找回和管理员落点。
- `src/App.test.tsx` 将角色路由测试的登录替身移到新页面。
- `src/features/onboarding/onboarding.test.tsx` 更新有缓存会话时显式访问登录页的断言。

## 修复前的测试输出

先运行 `npm test -- src/features/auth/coach-access.test.tsx src/features/onboarding/onboarding.test.tsx`。共 64 条，13 条失败，51 条通过。下表逐条记录失败输出；此时仍在使用旧登录表单。

| 用例 | Vitest 错误 |
|---|---|
| shows only password login at /coach when self-signup is closed | expected undefined to be '登录' |
| shows only password login at /coach/login when self-signup is closed | expected undefined to be '登录' |
| serves password-only login at / on config failure (503) | expected undefined to be '登录' |
| serves password-only login at /coach on config failure (503) | expected undefined to be '登录' |
| serves password-only login at /coach/login on config failure (503) | expected undefined to be '登录' |
| serves password-only login at /coach/login on config failure (offline) | expected undefined to be '登录' |
| shows cached login at / while rechecking config | expected undefined to be '登录' |
| shows cached login at /coach/login while rechecking config | expected undefined to be '登录' |
| opens the workspace with the flag-off 138 0013 8000 password payload | 'set value' called on an object that is not a valid instance of HTMLInputElement. |
| opens the workspace with the flag-off coach@example.test password payload | 'set value' called on an object that is not a valid instance of HTMLInputElement. |
| returns from flag-off email recovery with the recovered email and confirmation | expected undefined to be '登录' |
| honors an admin session with self-signup false for 13800138000 | 'set value' called on an object that is not a valid instance of HTMLInputElement. |
| keeps explicit flag-off login available to coaches with a cached session | expected null not to be null |

## 修复后验证

| 检查 | 结果 |
|---|---|
| 上述定向套件加 `src/App.test.tsx` | 3 个文件，72/72 通过 |
| `npm run lint` | TypeScript 通过 |
| `npm test` | 134 个文件，1770/1770 通过 |
| `npm run build` | 构建成功；Vite 提示主包压缩前超过 500 kB |
| Chromium 实看 | 通过本地构建产物与关闭开关的配置桩，验证 1440×900 和 390×844 两种宽度；均无标签栏和横向溢出，邮箱找回、返回登录均可操作。截图保存在本机临时目录 `/tmp/033-password-login-1440.png` 与 `/tmp/033-password-login-390.png` |
| Standards 独立审查 | 5 个源码及测试文件，0 项需修 |
| Spec 独立审查 | 登录入口、请求体、找回及角色路由等要求均满足，0 项需修 |

## 主持方收货（2026-12-04）

- 复跑：`npm run lint` 通过；`npm test` 134 个文件 1770/1770；`npm run build` 成功。
- 本地后端（MeetPR-backend staging `b23f987`，`COACH_SELF_SIGNUP_ENABLED=false`）+ 临时 PG17 库（全部迁移）：邮箱教练、手机号教练各登录一次进工作台；邮箱找回发码→重置→新密码登录成功；管理员手机号登录进管理后台。邮箱登录请求体不带 `role`（实测开关关时带 `role` 会 400）。
- 截图比对（左定稿、右实现）：[1440](evidence/033-password-login/compare-1440.png)、[390](evidence/033-password-login/compare-390.png)。差别仅为开关关时没有「密码登录/验证码登录」页签（预期）；两种宽度均无横向滚动。

## 上线（2026-12-04）

- plan-web `main@de46c35`（#202，含 #201 付款图标）按国内安装链接变量构建，整体替换后端 `web/`：tianpingdeng112233-cell/MeetPR-backend#472 合入 staging `9fb097b`；build-push-staging run 47315611811 成功；deploy-staging run 47316166291（`migrations_applied=true`，无迁移）成功。
- 线上核对：`/coach/login`、`/coach`、`/coach/register` 入口均为 `assets/index-BAwjl-FE.js`，线上文件 sha256 与构建一致；`/app/config` 仍为 `coachSelfSignup:false`；`/coach/login` 无页签、只有密码登录（[1440](evidence/033-password-login/live-1440.png)、[390](evidence/033-password-login/live-390.png)，均无横向滚动）；`/coach/register` 仍为「申请成为 MeetPR 内测教练」；`/payments/wechat-pay.png`、`/payments/alipay.png` 均 200。
