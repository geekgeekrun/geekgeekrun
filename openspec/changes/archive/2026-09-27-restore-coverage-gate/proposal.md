## Why

> **回溯立项**：实现已先行落地（`c9dd182 test: 恢复覆盖率门槛`），此处补齐规范工件。

`pnpm test:coverage` 长期为红（行覆盖 73.23%，门槛 80%），因此也一直进不了 CI。
但修绿的过程里发现：**大部分缺口不是「没写测试」，而是两处机制性问题让覆盖率数字
本身失真**。

**一、测试跑在 `dist` 上，`src` 的覆盖率是假的。**
三个测试经**包名**导入 `@geekgeekrun/daemon`，解析到 `dist` —— 与 `src` 是两个模块
实例，后者的覆盖被稀释。`task-manager.service.ts` 因此显示 8.69%，而它其实被集成
测试驱动得相当充分（接上源码后是 71.85%）。
更要紧的是第二个后果：`pnpm test:unit` **不会**重建 daemon，所以改完 `src` 直接跑
单测，测的是**旧 dist**——绿灯不代表新代码对。

**二、排除规则没跟着代码搬。**
`main/window/**` 一直在 `coverage.exclude` 里（纯 BrowserWindow 装配，交 E2E）。
`d5f0fdb` 把六个助手拆成 `features/<name>/{window,ipc,standalone}.ts` 之后，
实现搬走了、排除规则没跟着搬，于是 6 个 `window.ts` 以 0% 进入分母；
原路径现在只剩 1-2 行的 re-export 垫片。

## What Changes

- vitest 增加 alias，把 `@geekgeekrun/daemon` 解析到**源码**。
- `coverage.exclude` 补上 `features/*/window.ts`，并写明它是「把既有排除跟到新路径」。
  同目录下有真实逻辑的 `ipc.ts` / `standalone.ts` **不排除**，改为补测试。
- 新增 7 个测试文件（助手 IPC / 助手独立模式 / sqlite-plugin 的客户端与包装 /
  进程身份核验 / 重启参数 / stdin 信号解析）。
- 修一处被暴露的既有缺陷：renderer store 的 `getRunningTasks` 缺 try/catch。
- 清掉 `vitest.config.ts` 里已删除包的 include/exclude 残留。
- 把 `test:coverage` 接进 CI（替换原 `test:unit` 步骤）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `unit-testing`: 新增一条 requirement——「覆盖率必须针对源码统计」。
  它约束的不是「要写多少测试」，而是**度量本身要可信**：经包名解析到构建产物会
  同时造成覆盖率失真与「测旧产物」两个后果，后者更危险。

## Impact

- **代码**：`vitest.config.ts`、7 个新测试文件、`renderer/src/store/index.ts`（补 try/catch）、
  `.github/workflows/ci.yml`。
- **行为**：无运行时行为变更，除 `getRunningTasks` 不再产生未处理的 Promise 拒绝。
- **现状**：Lines 80.6%（门槛 80%），六条门槛全绿。
- **风险**：低。余量 0.6% 偏薄，新增未测代码会让门槛转红——这正是门槛的用意。
