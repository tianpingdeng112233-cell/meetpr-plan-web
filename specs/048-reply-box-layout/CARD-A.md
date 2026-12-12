# 048-A · 回复框可拖动 + 右侧栏可调宽（网页全部）

先读仓内 `CLAUDE.md`、`CONTEXT.md` 和 `specs/048-reply-box-layout/SPEC.md`；用浏览器打开 `specs/048-reply-box-layout/design/prototype.html` 拖一遍、拉一遍（参照稿只管布局、交互和手感，不搬代码）。

- **目标**：SPEC §1–§4 全部。①回复框顶部拖动把手，拖动时显示 4 个停靠区域，松手停靠或自由浮动，双击复位；②按停靠位置开放不同的缩放角/边（§2 表）；③右侧栏左边分界线拖动调宽，三个标签共用，双击复位；④位置、大小、右侧栏宽度存 localStorage，显示时按窗口夹住但不回写；视频关掉时视频类停靠暂回右栏下方，再开视频恢复。
- **文件范围**（按需增减，超出请在 JOURNAL 说明原因）：
  - 新：`src/features/chat/replyBoxLayout.ts`（纯函数 + 偏好读写）及其测试 `replyBoxLayout.test.ts`；需要的话一个小组件/hook（如 `ReplyBoxFrame.tsx` / `useReplyBoxLayout.ts`）。
  - 改：`src/features/chat/CommunicationComposer.tsx`、`src/features/chat/EditorChat.tsx`、`src/features/chat/communication.css`、`src/features/plan-editor/components/BlockHistory.tsx`（右侧栏宽度与分界线）、`src/features/plan-editor/components/PortraitVideoWindow.tsx`（回复框在视频下方时让出高度；提供视频窗口的位置给停靠计算）、`src/i18n/strings*.ts`（4 个停靠区域文案，繁体/英文跟着写）。
  - JOURNAL：`docs/journal/2026-12-12-048-A.md`。
- **约束**：
  - SPEC §5 全部，尤其：拖动/缩放过程中回复框不能换父节点或重挂载（否则丢指针捕获、拖不跟手）；`setPointerCapture` + 每帧最多一次（rAF）；过程中不写 localStorage，松手再存；停靠切换时草稿文字、引用、已选图片不丢，松手后输入框重新获焦。
  - 默认值保持现状：右栏下方、右侧栏 370（≤1280 时 340）。老教练第一屏不得有任何变化。
  - 回复框显示/隐藏的条件、发送逻辑、引用、图片、打点都不改。独立「消息」页 `MessagesPage` 不改。
  - localStorage 读写包 try/catch（参照 `src/features/plan-editor/blockLayout.ts`）；键名带 `mpw.` 前缀。
  - 不用品牌橙/金；界面不加解释性文字；守 `npm run lint`（tsc --noEmit）。
  - 不 commit、不 push、不开 PR（由主代理收货后做）。
- **验收标准**：SPEC §7 逐条——能在 jsdom 里测的写测试；要浏览器亲眼看的（拖动手感、跟手程度、视觉位置）在 JOURNAL 写清「未在浏览器亲验，交主代理验」，不许写成已验。`npm run build`、`npx vitest run` 全绿（基线若有既有失败，列出并说明与本卡无关）。
- **测试 seam**：SPEC §8 五处，先红后绿：
  1. `resolveDock(pref, videoOpen)` → 实际停靠位置；
  2. `resizeBox(dock, dir, startRect, delta, limits)` → 新框（§2 表每行至少一条，含最小尺寸与对边不动、视频下方对称）；
  3. `displayRailWidth(saved, viewportWidth)` → 显示宽度（夹住不回写）；
  4. `hitDropZone(zones, point)` 与生成区域的函数（视频没开时无视频两区；左边放不下最小宽度时无「视频左侧」）；
  5. 偏好读写在 localStorage 抛错时不崩、读到坏 JSON 回默认。
  另在现有 UI 测试基础上加 1 条：模拟一次松手停靠到「视频下方」后，输入框原有草稿仍在。
- **交付**：工作树里的改动 + JOURNAL；最终回复必须是完整报告（改了哪些文件、测试数前后对比、哪些验收项只能浏览器验），不要以「我接着做」式中途消息收尾。
