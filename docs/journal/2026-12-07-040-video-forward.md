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

**低码率边界。** 对高度压缩的原片，2 Mbps 的编码目标下限可能与 1.5 倍的成片体积上限冲突；浏览器可变码率编码的实际大小还取决于内容。实现同时执行指定目标码率和最终体积门禁。这类视频可能反复生成失败。未经成片比对，不能确认所有真实原片均能生成满足两项要求的文件。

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
