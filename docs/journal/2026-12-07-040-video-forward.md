# 040 网页播放器转发

分支 `feat/040-video-forward`，基线 `3dc2230`。网页功能已实装，尚未通过真实浏览器与微信验收。依据 [SPEC](../../specs/040-video-forward/SPEC.md) 和 [CARD](../../specs/040-video-forward/CARD.md)。

## 实现与测试

播放器在画面内挂载转发控件。悬停或打开提醒窗时预取原片，首次确认按登录教练 ID 保存在 localStorage。播放、打点、画线继续使用原片。点击后以 40% / 60% 展示取片与合成进度。成片交付前同步检查文件分享能力和当前用户激活状态；调用失败则下载，用户取消系统面板时静默返回。内存只缓存当前视频和角标数据对应的一份成片。

在专用 worktree 写入并删除临时探针成功。先写播放器测试和真实浏览器脚本，再实现。首次运行 A 的 15 个用例全部红，失败信息包括 `转发: expected undefined to be defined`。B 退出 1，报 `AssertionError [ERR_ASSERTION]: missing production composition entry`。实现后补测签名地址拒绝、CORS 隐去错误状态、300 MB 拒绝，以及播放中提醒窗的键盘焦点。原有断言保持原样。

| 本地检查 | 结果 |
|---|---|
| `npm test` | 136 个测试文件，1809/1809 通过，其中本卡 19 个用例 |
| `npx tsc --noEmit` | 退出 0 |
| `npm run build` | 退出 0，Vite 保留大分块提示 |
| `git diff --check` | 退出 0 |
| `npm run gen:zh-hant -- --check` | 退出 0 |
| `npm run check:video-forward` | 退出 1。已生成并清理 7 个临时合成样例，ffprobe 确认长片输入为 1080×1920、60 秒、1440 帧。Chrome 在打开页面前退出，成片断言尚未运行。原始输出附后 |

同一 worktree、同一套离线依赖的构建对比，主入口 JS 从 529.36 增至 532.52 kB gzip，增加 3.16 kB。主 CSS 从 46.26 增至 46.73 kB gzip。合成和角标模块单独加载，为 3.28 kB gzip，mediabunny 1.66.5 为 165.71 kB gzip。

## SPEC §3 三个原型问题

| 问题 | 可核实的原因与边界 | 本次处理 |
|---|---|---|
| 60 秒 1080p 报 `Failed to fetch` | 原型 `out/report.json` 在该条没有合成阶段计时，仅有 `Error: TypeError Failed to fetch`。ffprobe 能读原片，大小 14,811,336 B，1440 帧。原型没有失败请求的状态、读取偏移或网络跟踪，具体网络根因仍未定位。 | 流式读取签名 GET；401、403、410 或浏览器隐藏状态的 TypeError（包括中途读失败）只续签重取一次。读取时按实际累计字节执行上限，交给 BlobSource 分块解复用。检查脚本以本地 HTTP 流送新造的 60 秒长片，经真实取片入口合成，核对所有 1440 帧。长片端到端修复仍待验证。 |
| 第一条 9.5 秒 | 原型首条共 9516 ms，转码 9268 ms（其中画布绘制提交 22 ms）、角标 246 ms、解复用 1 ms、封装 2 ms。瓶颈已定位到含编解码器初始化的转码段。旧计时将配置探测、编解码和 flush 合并，且后续样例不同，无法单独证明首慢由编码器冷启动造成。 | 播放器打开即探测 H.264，并配置编码器、实际送一帧、flush 后关闭。支持探测按会话复用。首次预取原片时并行加载懒分块。B 单独打印预热时间，以同一输入连续执行两次完整合成，第一条必须 ≤ 第二条的 3 倍。该比值仍待实测。 |
| 成片约为源的 3 倍 | 原型按宽 × 高 × 帧率 × 0.16 分配码率，最高可达 60 Mbps，没有读取源视频码率。原型有声训练样例成片为源文件的 3.06 倍。 | 用视频包总字节与展示时间计算视频轨平均码率，再乘 1.15 并限制为 2–16 Mbps；取不到时使用规格的分辨率、帧率估算。编码器接收显式 bitrate，AAC 默认直通，其他音轨转 AAC。交付前检查真实输出字节，超过 1.5 倍进入失败态。B 逐文件比较体积并检查 AAC 内部压缩包。 |

**低码率边界（返修第 1 轮已按 SPEC 修订解决）。** 上表记录初版实现。Opus 在真实 Chrome 中确认，1.25 Mbps 的 720p 和 0.28 Mbps 的 540p 训练视频都触发了 `Output exceeds file size limit`。本轮移除 2 Mbps 下限和运行时体积判断。1.5 倍只用于检查脚本验收视频轨码率 ≥ 1 Mbps 的样例。修订后成片的本地验证情况见文末。

## 验收清单

| 项 | 已有证据 | 待验证 |
|---|---|---|
| 1 按钮 | UI 测试覆盖有地址、锁定、无地址、不支持编码、画线进出、标题独立 | 真浏览器核对右上位置、层级与定稿 |
| 2 首次提醒 | UI 测试覆盖取消、Esc、确认、播放器重挂、教练切换、存储不可用及弹窗内键盘焦点 | 已按 A 验证 |
| 3 系统分享与微信 | UI 测试确认激活时单击调用分享、AbortError 静默关闭 | Mac Chrome 点一次弹系统面板，手选微信发群，群内播放并听声音 |
| 4 成片 | B 有显示尺寸、方向、时长、帧数、音轨、大小、顶层 moov 顺序断言 | 真实成片全部待验 |
| 5 角标 | 逐项移植圆盘、原始字标路径、排版比例、字段缺失与横屏定位。B 检查字标区域及缺 RPE、缺重量、纯品牌时卡宽 | B 像素结果、与安卓相册成片的逐项目测 |
| 6 下载 | UI 测试覆盖激活过期、不支持分享、分享失败、文件命名、4 秒提示；B 会保存真实下载件并解码 | 下载件正常播放 |
| 7 重试 | UI 测试分别模拟取片和合成失败、恢复后重试成功；另验证续签与过大源文件 | 已按 A 验证 |
| 8 成片缓存 | 同文件同步调用分享、没有第二次合成；修改 RPE 后重新合成 | 系统面板实测归入 3 |
| 9 播放与取消 | UI 测试在合成期间播放、开打点、进出画线；切片和关闭均中止旧任务，迟到回包不会交付，重开成功 | 真机反复操作后的内存趋势 |
| 10 六类媒体及首条耗时 | B 覆盖竖屏 AVC/AAC、无声、HEVC hvc1、rotate=90、横屏、60 秒 1080p，并额外验证非 AAC 及低码率输入；样例仅在系统临时目录生成 | Chrome 启动被阻断，B 未绿 |
| 11 三种语言 | 简中、英文、生成的繁体字典已接入；英文和繁体提醒窗有渲染测试，生成校验通过 | 已按 A 验证 |
| 12 回归 | 全量 1809 个测试通过。只动网页。加载播放器时只在本地预热，实际转发沿用已有签名地址及既有续签接口 | 已通过本地回归 |

## 独立审查

Standards 初审提出的 3 项已返修并复审通过。转发样式优先级覆盖播放器通用按钮规则；提醒窗取消回调身份稳定；从创建 Input 起响应取消并释放资源。

Spec 复审确认对应修复及脚本断言。低码率双上限及真实浏览器、安卓比对、微信收片仍保留在验收表中。初始 15 个红例保留，系统分享取消以异常名判断，兼容跨 realm 的 DOMException。

<details>
<summary>npm run check:video-forward 原始输出（移除终端色码）</summary>

```text
> meetpr-plan-web@0.1.0 check:video-forward
> node scripts/check-video-forward.mjs

Generated 7 temporary fixtures; long input verified at 1080×1920, 60 s, 1440 frames.
node:internal/modules/run_main:107
    triggerUncaughtException(
    ^

browserType.launch: Target page, context or browser has been closed
Browser logs:

<launching> /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --disable-field-trial-config --disable-background-networking --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-back-forward-cache --disable-breakpad --disable-component-extensions-with-background-pages --disable-component-update --no-default-browser-check --disable-default-apps --disable-dev-shm-usage --disable-edgeupdater --disable-extensions --disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,PreconnectToSearch,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion --enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies --allow-pre-commit-input --disable-hang-monitor --disable-ipc-flooding-protection --disable-popup-blocking --disable-prompt-on-repost --disable-renderer-backgrounding --disable-updater-scheduler --force-color-profile=srgb --metrics-recording-only --no-first-run --password-store=basic --use-mock-keychain --no-service-autorun --disable-search-engine-choice-screen --unsafely-disable-devtools-self-xss-warnings --enable-unsafe-swiftshader --edge-skip-compat-layer-relaunch --disable-stack-profiler --disable-infobars --disable-sync --do-not-de-elevate --headless --hide-scrollbars --mute-audio --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 --no-sandbox --user-data-dir=/var/folders/jj/2g0n2tlj2198ykqylx3w3cp00000gn/T/playwright_chromiumdev_profile-SqP3Qf --remote-debugging-pipe --no-startup-window
<launched> pid=41021
Call log:
  - <launching> /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --disable-field-trial-config --disable-background-networking --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-back-forward-cache --disable-breakpad --disable-component-extensions-with-background-pages --disable-component-update --no-default-browser-check --disable-default-apps --disable-dev-shm-usage --disable-edgeupdater --disable-extensions --disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,PreconnectToSearch,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion --enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies --allow-pre-commit-input --disable-hang-monitor --disable-ipc-flooding-protection --disable-popup-blocking --disable-prompt-on-repost --disable-renderer-backgrounding --disable-updater-scheduler --force-color-profile=srgb --metrics-recording-only --no-first-run --password-store=basic --use-mock-keychain --no-service-autorun --disable-search-engine-choice-screen --unsafely-disable-devtools-self-xss-warnings --enable-unsafe-swiftshader --edge-skip-compat-layer-relaunch --disable-stack-profiler --disable-infobars --disable-sync --do-not-de-elevate --headless --hide-scrollbars --mute-audio --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 --no-sandbox --user-data-dir=/var/folders/jj/2g0n2tlj2198ykqylx3w3cp00000gn/T/playwright_chromiumdev_profile-SqP3Qf --remote-debugging-pipe --no-startup-window
  - <launched> pid=41021
  - [pid=41021] <gracefully close start>
  - [pid=41021] <kill>
  - [pid=41021] <will force kill>
  - [pid=41021] exception while trying to kill process: Error: kill EPERM
  - [pid=41021] <process did exit: exitCode=null, signal=SIGABRT>
  - [pid=41021] starting temporary directories cleanup
  - [pid=41021] finished temporary directories cleanup
  - [pid=41021] <gracefully close end>

    at /Users/david/Projects/apps/meetpr-plan-web-wt-040/scripts/check-video-forward.mjs:131:28 {
  log: [
    '  - <launching> /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --disable-field-trial-config --disable-background-networking --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-back-forward-cache --disable-breakpad --disable-component-extensions-with-background-pages --disable-component-update --no-default-browser-check --disable-default-apps --disable-dev-shm-usage --disable-edgeupdater --disable-extensions --disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,OptimizationHints,NetworkTimeServiceQuerying,AimEnabled,PreconnectToSearch,msForceBrowserSignIn,msEdgeUpdateLaunchServicesPreferredVersion --enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies --allow-pre-commit-input --disable-hang-monitor --disable-ipc-flooding-protection --disable-popup-blocking --disable-prompt-on-repost --disable-renderer-backgrounding --disable-updater-scheduler --force-color-profile=srgb --metrics-recording-only --no-first-run --password-store=basic --use-mock-keychain --no-service-autorun --disable-search-engine-choice-screen --unsafely-disable-devtools-self-xss-warnings --enable-unsafe-swiftshader --edge-skip-compat-layer-relaunch --disable-stack-profiler --disable-infobars --disable-sync --do-not-de-elevate --headless --hide-scrollbars --mute-audio --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 --no-sandbox --user-data-dir=/var/folders/jj/2g0n2tlj2198ykqylx3w3cp00000gn/T/playwright_chromiumdev_profile-SqP3Qf --remote-debugging-pipe --no-startup-window',
    '  - <launched> pid=41021',
    '  - [pid=41021] <gracefully close start>',
    '  - [pid=41021] <kill>',
    '  - [pid=41021] <will force kill>',
    '  - [pid=41021] exception while trying to kill process: Error: kill EPERM',
    '  - [pid=41021] <process did exit: exitCode=null, signal=SIGABRT>',
    '  - [pid=41021] starting temporary directories cleanup',
    '  - [pid=41021] finished temporary directories cleanup',
    '  - [pid=41021] <gracefully close end>'
  ]
}

Node.js v25.9.0
```

</details>

## Git 交付状态

执行 `git add` 时，沙箱拒绝创建该 worktree 的 Git 索引锁，退出 128。变更留在工作树，尚未 commit 或 push。

```text
fatal: Unable to create '/Users/david/Projects/apps/meetpr-plan-web/.git/worktrees/meetpr-plan-web-wt-040/index.lock': Operation not permitted
```

## 返修第 1 轮

基线 `14aaa8e`。Opus 在沙箱外实测，旧脚本所有样例都能合成，但未标色彩空间的源在 ffmpeg 与 Chrome 中解码口径不同，背景差值达 14.1–15.2。两段带 BT.709 标签的真实低码率视频则在合成结束后被体积判断拒绝。

- 先按验收 4、10 改脚本，将旧 1500k 样例换成 720×1280 @ 1200k、540×960 @ 300k，两条都走完整合成和成片检查。ffmpeg 用 BT.709 矩阵和 TV 范围编码，portrait 的 drawbox 与 scale 共用一条滤镜链。实测还需在滤镜末尾设置原色和传递函数才能保全标签。背景比较取同一帧、同一无角标区域，按 RGB 三通道的绝对差求平均，要求 < 6/255。体积断言按 ffprobe 实测的源视频轨码率执行，≥ 1 Mbps 时要求成片 ≤ 源文件的 1.5 倍。
- 再改合成。视频目标码率为源码率 × 1.15，最高 16 Mbps；无法读取源码率时按宽 × 高 × 帧率 × 0.07 估算源码率。移除成片体积比报错，空输出仍失败。修前单独运行旧码率公式，300,000 bps 的目标实际为 2,000,000，期望 345,000。修后同一核对得到 345,000；1.2 Mbps、超过上限及缺少源码率三种输入也符合预期。
- 核对 `video-forward-ui.test.tsx`，体积相关断言覆盖的是 300 MB 源文件限制。合成失败重试使用通用异常。本轮无需改动 UI 测试。

| 本轮检查 | 结果 |
|---|---|
| `npm test` | 136 个测试文件，1809/1809 通过 |
| `npx tsc --noEmit`、`npm run build`、`git diff --check` | 均退出 0，构建有既有的分块体积提示 |
| ffprobe / ffmpeg 输入核对 | 8 个样例的矩阵、原色、传递函数均为 bt709，范围为 tv，首帧均可解码为预期字节数的 rgb24。两条新增样例实测视频轨分别为 1,244,344 和 341,456 bps，覆盖体积断言两侧 |
| `npm run check:video-forward` | 修改合成前、修改后均已执行，退出 1。最终脚本生成 8 个样例并核对长片 1440 帧后，Chrome 在打开页面前退出。本轮未执行浏览器合成、色差、体积比与耗时断言，仍待沙箱外复跑 |

最终一次 Chrome 启动的原始报错节选（移除终端色码）：

```text
browserType.launch: Target page, context or browser has been closed
  - [pid=51586] exception while trying to kill process: Error: kill EPERM
  - [pid=51586] <process did exit: exitCode=null, signal=SIGABRT>
```

本轮 `git add` 退出 128，三个文件的改动保留在工作区，未提交。原始报错如下。

```text
fatal: Unable to create '/Users/david/Projects/apps/meetpr-plan-web/.git/worktrees/meetpr-plan-web-wt-040/index.lock': Operation not permitted
```

## 返修第 2 轮

按 SPEC §1.5 和验收 13，在 macOS 调用系统分享面板时同步显示「面板里没有微信？ 去开启」。按钮沿用播放器底部提示条的位置，点击后收起并打开系统的共享扩展设置。分享成功或取消后，本次提示保留 8 秒；分享出错转下载时立即换成下载提示。再次转发时先撤下旧提示，卸载播放器时清理计时器。

每个教练在 `mpw.videoForward.wechatHint.<id>` 下分别记录展示次数与关闭状态。点过「去开启」、成功分享过一次或提示已展示三次，之后转发均跳过提示。缺少账号 ID 或存储不可用时每次分享都提示。画线中完成合成仍可分享，隐藏期间不占展示次数。简中、英文和生成的繁体文案均已更新。

- **先红后绿**。播放器 seam A 新增 15 例。初次在分享依赖调用处读取提示得到 `undefined`；后续红例分别捕获超时不收起、下载后提示仍在、再次点击未收起以及三种停显条件未生效。最终 34/34 个播放器用例通过。
- **门禁**。`npm test` 通过 136 个文件、1824/1824 例；`npx tsc --noEmit`、`npm run build`、`git diff --check`、`npm run gen:zh-hant -- --check` 全部退出 0。主入口 JS 为 533.11 kB gzip，合成分块为 3.27 kB gzip，mediabunny 为 165.71 kB gzip。
- **独立审查**。Standards 与 Spec 两轴分别通过。
- **偏离与待验**。无 SPEC 偏离。渲染测试核对了提示出现时机、按钮与完整系统 URI；沙箱无法运行 Chrome，本轮提示条外观、与原生面板同屏及实际打开共享扩展列表仍待真机验收。

## Opus 收货结论（2026-12-07，沙箱外）

- 闸门自跑：`npm test` 1824/1824、`npx tsc --noEmit`、`npm run build`、`git diff --check`、`npm run gen:zh-hant -- --check` 全过；`npm run check:video-forward` 在真实 Chrome 12 条全绿（60 秒 1080p 合成约 5.5 秒）。
- 真实 Chrome 走查（本机后端 + 真实训练视频）：按钮距画面上、右各 12、高 40、底色 `rgba(15,23,42,.30)`；画线时隐藏、退出恢复；提醒窗文案与取消 / 确认；点一次后 1.5–1.8 秒出片；不能分享时自动下载并提示，文件名 `陈屿-传统硬拉-197.5x3.mp4`；同一条视频第二次点击 33 毫秒交付。
- 有界面 Chrome：点一次后系统分享面板自动弹出，「面板里没有微信？去开启」与面板同时出现；面板因失去焦点关闭时 `navigator.share` 以 `AbortError` 结束（不是 resolve），提示条仍在；点「去开启」后 Chrome 询问「要打开 系统设置.app 吗？」，提示条收起并记为不再出现；再次转发不再出现。直达链接在 macOS 26.4 打开的是「登录项与扩展 → 共享」开关列表。
- 微信收片：David 在系统面板里选「发送到微信」发到文件传输助手，确认正常；微信落盘文件为 720×1280、H.264 High + AAC、16 秒、480 帧，角标完整。
- 事实记录：macOS 的第三方分享扩展默认不启用，面板里默认没有微信，需教练在系统设置里打开一次（§1.5 的提示即为此而设）。
- 未验：Windows；Safari / Edge / Firefox 的实际表现（按探测结果走分享或下载）；老版本 macOS 上直达链接落在哪一页。

## 返修第 3 轮

按 §1.5 体验后修订、§4 文案表和验收 14，点「去开启」仍打开系统设置并记住该教练已点过。原位置随即显示无按钮的系统扩展名称提示，从点击起保留 15 秒。面板稍后关闭也不会重置计时。再次转发先收起，画线时隐藏，组件卸载时清理计时器。

- 繁体覆盖沿用生成脚本已有的完整翻译键。现有 `*-zh-hant.json` 是生成产物。仅在 `translate` 中按 `video.forwardWechatFind` 覆盖整句为「往下滑，打開「傳送到WeChat」」，再重新生成词典。其余微信文案继续沿用原有转换。
- 播放器回归先红 5 例，修改后 38/38 通过。覆盖三种语言的完整文案、无按钮、14,999 与 15,000 毫秒边界、下次分享面板打开前收起，以及跨播放器会话停显。
- 独立 Standards、Spec 审查均为 0 项发现，无规格偏离。Chrome 在沙箱中启动即 SIGABRT，浏览器连接也不可用，本轮视觉效果未真机复验。
- 沙箱拒绝创建 worktree 的 Git `index.lock`，改动保留在工作区。
- 闸门结果。默认并发的 `npm test` 两次均仅拼音性能用例超出 1000 毫秒（1260、1064 毫秒）。用 `npm test -- --maxWorkers=2 --minWorkers=2` 全量复跑，136 个文件、1828/1828 通过。`npx tsc --noEmit`、`npm run build`、`git diff --check`、`npm run gen:zh-hant -- --check` 均退出 0。

### Opus 收货（第 3 轮，沙箱外）

`npx tsc --noEmit`、`npm run build`、`git diff --check`、`npm run gen:zh-hant -- --check` 通过；`npm test` 1827/1828，唯一失败是拼音性能用例在机器繁忙时超时，单独重跑 7/7 通过。真实 Chrome 里点「去开启」后提示条原位变成「往下滑，打开「发送到微信」」、无按钮，13.5 秒时还在、16 秒时已消失。
