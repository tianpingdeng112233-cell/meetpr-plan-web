# 040 · Windows 转发视频直接下载

分支 `fix/040-windows-download`，改动前基线 `0cb94cc`。

Windows 教练点「转发」后直接下载成片。底部提示「已下载 · 从右上角的下载栏拖进微信」整条可点，点击收起。再次转发先撤下旧提示，缓存命中时同步下载同一个文件，再显示提示。切换视频和关闭播放器沿用现有卸载路径。

## 先红后绿

在 `video-forward-ui.test.tsx` 的 `VideoWorkbench` 渲染入口注入 Windows 平台。只改测试时，运行 `npm test -- src/features/workspace/video-forward-ui.test.tsx` 退出 1。

```text
Tests  4 failed | 38 passed (42)
expect(deps.share).not.toHaveBeenCalled()
→ expected "spy" to not be called at all, but actually been called 1 times
```

另外三例分别覆盖再次转发、切换视频和关闭播放器，均在第一次下载后找不到 Windows 提示。实现后同一命令 42/42 通过，包含原有 38 例。新增断言核对了文件名、跳过分享能力及手势检查、无「去开启」、4 秒及 64 秒时提示仍在、四种收起时机，以及第二次点击复用成片。

## 闸门

| 命令 | 结果 |
| --- | --- |
| `npm test` | 136 个文件，1832/1832 通过。拼音性能用例通过，耗时 826 ms |
| `npx tsc --noEmit` | 退出 0 |
| `npm run build` | 退出 0 |
| `npm run gen:zh-hant -- --check` | 退出 0 |
| `git diff --check` | 退出 0 |

同一工作树改动前后各构建一次，对 HTML 引用的主入口 JS 用 Node `gzipSync` 测量。基线 `index-DixuIqnU.js` 为 533,301 B，本次 `index-CF_Foqel.js` 为 533,504 B，增长 203 B，低于 1 KB 上限。

## 验收与偏离

独立 Standards 与 Spec 审查各 0 项发现。实现与任务卡及 SPEC 无偏离。播放器交互已由渲染测试验证。本次未做真实浏览器视觉验收；验收 15 最后一项由 David 在真实 Windows 上从浏览器下载栏拖入微信，确认收件方能直接播放。
