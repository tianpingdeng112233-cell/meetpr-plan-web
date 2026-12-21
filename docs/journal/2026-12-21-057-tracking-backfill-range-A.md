# 057-A 追踪页补记与每卡日期

2026-12-21 · feat/057-tracking-backfill-range · 基线 b98f709

按 CARD-A 和 SPEC，以合成 overview 验证 TrackingDashboard 渲染和 trackingAggregate 纯函数。Node 25 下沿用仓内 Map 模拟 localStorage。

## 实装前红测

```text
> meetpr-plan-web@0.1.0 test
> vitest run TrackingDashboard.test trackingAggregate.test
 ❯ src/features/workspace/TrackingDashboard.test.tsx (9 tests | 5 failed) 142ms
   × TrackingDashboard > 057 #1 shows hollow points and light volume only, with no RPE for backfilled sets 10ms
     → expected undefined to be truthy
   × TrackingDashboard > 057 #3 skips a backfilled week, dashes the gap and shows the real RPE count 5ms
     → expected [] to have a length of 2 but got +0
   × TrackingDashboard > 057 #5 defaults seven cards to the local last 30 days and leaves bodyweight alone 3ms
     → expected  to have a length of 14 but got +0
   × TrackingDashboard > 057 #6 changes only one range and recomputes locally 3ms
     → expected '' to contain '较起点 +12.0 kg'
   × TrackingDashboard > 057 #7 restores per coach after reload and keeps ranges when switching students 3ms
     → expected null to be truthy
 FAIL  src/features/workspace/trackingAggregate.test.ts [ src/features/workspace/trackingAggregate.test.ts ]
Error: Failed to resolve import "./trackingAggregate" from "src/features/workspace/trackingAggregate.test.ts". Does the file exist?
 Test Files  2 failed (2)
      Tests  5 failed | 4 passed (9)
```

纯函数入口可加载后，先验证日期，再补周聚合。

```text
 ❯ src/features/workspace/trackingAggregate.test.ts (2 tests | 1 failed) 5ms
   × 057 #2 stacks weekly volume and prefers the heaviest real top set 5ms
     → expected undefined to match object { real: 8000, backfilled: 2000, …(3) }
```

```text
 ❯ src/features/workspace/trackingAggregate.test.ts (4 tests | 1 failed) 11ms
   × 057 #4 counts both kinds in distribution buckets and volume share 8ms
     → expected undefined to deeply equal [ 2, 4, 2, +0 ]
```

只读示例沿用历史日期会把示例截成一天。补测复现后，示例固定使用默认范围，保留教练的真实选择。

```text
 ❯ src/features/workspace/TrackingDashboard.test.tsx (18 tests | 1 failed) 226ms
   × TrackingDashboard > keeps backfill visible in the inert preview even after selecting a historical range 27ms
     → expected '2026-11-09' to be '2026-11-22' // Object.is equality
```

## 实装与自检

- 只读可选 `tracking_daily`。PlanWorkspace 仅增加一行 `coachId={me.id}`，请求与缓存不变。每卡单独读写 `meetpr.tracking.ranges.v1.<coachId>.<card>`。三项最早记录晚于整个存储范围时，显示该首日，切走仍用原值。
- 验收 1–4、10 覆盖纯补记、混合叠柱、实练 RPE 加权、空周虚线、周顶组优先级、分桶、占比与残周。验收 5–9、11、12、14 覆盖本地日期、独立重算、切换学员、重挂载、教练隔离、范围校正、存储异常、旧后端与体重占位。
- 验收 13 已验证点和柱子的点击、悬停与浮窗收起。现有外壳 min-width 为 1440px，追踪页单独解除此限制。≤760px 按稿收起侧栏、三列转单列、日期框换行等分，保留搜索按钮用于页面跳转。未改其他页面。
- 用 jsdom 运行定稿，按学员 A 合成日记录，固定本地日期 2026-12-21 后对照实际 React 输出。8 个卡头、14 个日期框及边界、21 个项目标题和数值、39 行分布与占比、12 个 SVG viewBox、55 条浮窗、49 个值标签、55 个交互位置与尺寸（保留两位小数）均吻合。Impeccable 检测的 7 项提示均在改动区外。
- 浏览器实看未完成。沙箱拒绝本地端口与 Chromium 启动，提权返回 approval request failed，电脑操作也未获浏览器访问权限。375px 横向滚动、原生日期框、颜色间距和浮窗实机位置仍须由主代理在浏览器核验。验收 15 按卡留给主代理，未接入真实学员或写入后端。

## 最终结果

- `TZ=Asia/Shanghai npm test -- TrackingDashboard.test trackingAggregate.test` 通过 22/22，覆盖本地凌晨与 UTC 跨日。
- `npm test` 通过 151/151 文件、2196/2196 用例。首轮唯一失败为卡外 pinyin.test.ts 耗时 1361ms，单跑曾为 1419ms，后续 Node 25 与 22 单跑各为 541ms、709ms，最终原命令全量中该文件 784ms。未改拼音代码、并发或阈值。
- `npm run lint`、`npm run build`、`npm run gen:zh-hant -- --check`、`git diff --check` 通过。构建保留 Browserslist 数据过期与 chunk 大小提示。
- 未 commit、push 或部署。

## 返修第 1 轮 · 验收 11

保留读取失败时首屏默认 30 天的断言，移除旧测试中把改日期后回弹当作预期的断言。新增回归只让 `setItem` 抛错，连续改 e1RM 起止日期，检查日期框和图上的点。修复前运行 `npm test -- TrackingDashboard.test -t '057 #11'` 得到以下输出。

```text
 ❯ src/features/workspace/TrackingDashboard.test.tsx (19 tests | 1 failed | 17 skipped) 383ms
   × TrackingDashboard > 057 #11 keeps the selected dates and chart range when storage writes throw 178ms
     → expected [ '2026-11-22', '2026-12-21' ] to deeply equal [ '2026-12-11', '2026-12-15' ]
     → expected [ '12/2 · 补记 · 163.0 kg', …(1) ] to deeply equal [ '12/14 · 175.0 kg' ]

 Test Files  1 failed (1)
      Tests  1 failed | 1 passed | 17 skipped (19)
```

`TrackingCard.change` 先用校正后的范围更新组件状态，再尝试写入存储。写入失败时本次选择仍生效，刷新后不会恢复这次改动。第 11 条复跑 2/2 通过，图上只剩 12/14 的 175.0 kg。全量 `npm test` 通过 151/151 文件、2197/2197 用例，`npm run build` 通过，仍有原有 Browserslist 和 chunk 大小提示。
