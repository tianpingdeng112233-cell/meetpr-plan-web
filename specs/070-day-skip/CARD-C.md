# 070-C 「跳过这天」的上线弹窗

T1 / P1。先读仓根 CONTEXT.md、CLAUDE.md，再读 [spec.md](spec.md) 的「上线弹窗」一节与 [068](../068-whats-new/SPEC.md)。这是 Claude 派出的实装卡：就在当前分支改，不 commit、不 push、不开 PR、不部署。

## 做什么

1. `src/features/whats-new/releases.ts` 加一条，标识 `coach_web_day_skip`，`released` 填 `2099-01-01T00:00:00+08:00`，旁边写一行注释说明发版当天要改成真实时刻。适用条件 `hasStudents`。
2. `content.ts` 加内容，四张截图已放在 `shots/skip-{bell,card,day,done}.webp`，不要改图。数值照抄，已在稿子里看过：
   - 第 1 步 `skip-bell`：target `{x:1355,y:7,width:32,height:30}`，camera `{x:890,y:-3,scale:1.15}`
   - 第 2 步 `skip-card`：target `{x:1336,y:152,width:82,height:38}`，camera 同第 1 步
   - 第 3 步 `skip-day`：target `{x:730,y:565,width:156,height:38}`，camera `{x:612,y:346,scale:1.75}`，result `skip-done`，camera `{x:440,y:358,scale:1}`
3. 底部按钮：条目可以不带「去试试」的动作。不带时按钮写「知道了」，点了只 `onClose()`。别的条目行为与文案不变。类型上让两种情况都说得通，不要塞空函数。
4. 文案（简体、英文写在 `strings-workspace.ts`；繁体用 `npm run gen:zh-hant` 生成，确认只多出这几条）：
   - 标题 `学员可以申请\n跳过训练日` / `Athletes can ask\nto skip a day`
   - 三步见 spec。英文按钮名与界面一致：**View day**、**Approve skip**、**Decline**
   - 按钮 `知道了` / `Got it`

## 测试 seam（先红后绿）

- `WhatsNew.test.tsx`：没有动作的条目，按钮是「知道了」，点了只关闭；两条混排翻页时按钮文字跟着变。
- `screenshots.test.ts`：第 1 步「指向左侧菜单」的断言，给 `coach_web_day_skip` 改成指向右上角铃铛，别的条目断言不放松。圈完整落在取景框内的断言要覆盖新条目。
- `PlanWorkspace.test.tsx` 或 `selection.test.ts`（取现有入口）：上线时刻没到，不弹、也不写已读。时刻到了（用假时钟或注入 now），有学员的弹，没学员的不弹也不写已读。

## 约束

- 只碰 `src/features/whats-new/`、`src/i18n/`、相关测试和 `docs/journal/2026-12-31-070-C.md`。确有必要改 `useWorkspaceIntros.tsx` 时尽量小。
- 不加依赖，不改首屏包：截图仍随弹窗动态加载。
- 先跑相关测试文件，最后 `npm run build` 和 `npm test` 各一遍。
- 交付写进 `docs/journal/2026-12-31-070-C.md`：改了什么、红绿证据、没验到的。
