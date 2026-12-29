# 表格导入沿用每周的起始日期

- 首次读取、整周重读、按天重读均按当前 block 的周索引取 outline 的 `start_date`。日期为 `null` 时，`/weeks` 请求省略该字段。
- 红测先于实现运行。第 2 周的三次请求均缺少预期的 `2026-09-14`，按天重读已有 `only_days: [1]`。第 1 周无日期，省略字段的断言通过。
- 修复后，ImportPlanDialog、questions、weekday 三个测试文件共 198 项通过（`--maxWorkers=2 --minWorkers=1`），`npx tsc --noEmit` 通过。
