## 1. 实现

- [x] 1.1 上屏节奏改为每 0.1 秒随机 5-20 字
- [x] 1.2 新增 `hasPendingTyping`；打字进行中不显示「没有可展示的解读结果」，仅请求结束且队列清空时展示

## 2. 测试

- [x] 2.1 组件单测：假定时器步长改 100ms，随机上限断言改 20；新增“打字进行中不显示空态、队列清空后才显示”。验证：22 条通过
- [x] 2.2 既有顺序上屏、滚动、对账、失败清空用例按新节奏适配

## 3. 验收

- [x] 3.1 `pnpm test:unit`、`pnpm test:coverage`、`pnpm verify`、`verify:typecheck-ratchet` 通过。结果：176 文件 / 1755 用例，行覆盖率 84.19%；`pnpm verify` 通过；类型错误 114/114
- [x] 3.2 `openspec validate faster-typewriter-empty-state --strict` 通过
