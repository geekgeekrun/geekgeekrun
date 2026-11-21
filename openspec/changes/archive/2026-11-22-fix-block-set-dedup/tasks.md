## 1. 跨轮次去重（backlog 未记载，影响最大）

- [x] 1.1 恢复 `mainFlowWillLaunch` 的回灌（此前是 stub）
- [x] 1.2 近 7 天标记记录按 markReason 分策略灌入 `blockJobNotSuit`
- [x] 1.3 近 30 天开聊记录每 200 个一批查 boss，灌入 `blockBossNotNewChat`
- [x] 1.4 用本地分片替代 lodash/chunk（本包已不依赖 lodash，行为一致）
- [x] 1.5 `cross-run-block-seed.test.ts`（6 例），并验证改回 stub 时 3 例转红

## 2. KI-2

- [x] 2.1 **核实并推翻**「读写键身份不一致」这条记载（详见 design D1）
- [x] 2.2 修 `:1484` 的跨键域 `.includes`，按各自键域分开判定
- [x] 2.3 在 KNOWN-ISSUES 里更正记载，写明为何不采纳原修复方向

## 3. 其余 KNOWN-ISSUES

- [x] 3.1 KI-3 dingtalk-plugin 显式声明 dayjs
- [x] 3.2 KI-4 表达式消歧（行为未变，是否改为 30 分钟留待产品确认）
- [x] 3.3 KI-5 error 分支标签 `[warn]` → `[error]`
- [x] 3.4 KI-6 三平台统一资产消歧（arch 精确匹配 → 排序取首个兜底）
- [x] 3.5 KI-8 入参前置 `?? []` 再深拷贝
- [x] 3.6 把 KI-5/6/8 那些「锁定现状」的断言改为断言修复后的行为

## 4. E2E 实跑（F-E2E）

- [x] 4.1 `build:unpack` 通过
- [x] 4.2 首次跑通 E2E：42 passed / 9 failed / 3 skipped
- [x] 4.3 定位 9 个失败的**同一个**根因：助手窗口路径多跳一层
- [x] 4.4 手动以 `--mode=messageBox` 启动打包产物复现 ERR_FILE_NOT_FOUND
- [x] 4.5 修六个 `window.ts` 的 renderer / preload 路径
- [x] 4.6 重新打包，确认 ERR_FILE_NOT_FOUND 消失
- [x] 4.7 重跑全量 E2E：53 → 解封 6.4b 后 **54 passed / 0 failed / 2 skipped**
- [x] 4.8 处置 3 个被 skip 的 daemon 集成用例——**原记载的 skip 理由不成立**：
      它们失败不是因为沙箱，而是因为 `findUiProcessByMode()` 的实现第一行就是
      `if (process.platform !== 'win32') return []`，加上用例用 `taskkill`。
      也就是说 6.4 / 6.5 是**结构上的 Windows 专项**；而 6.4b 根本不碰这两样，
      是被连坐 skip 的。处置：
      - 6.4 / 6.5 改为**按平台条件跳过**（`test.skip(process.platform !== 'win32')`）。
        此前是**无条件** skip——意味着即使在 Windows 上跑也不执行；改后在 Windows 上
        会真正运行，正是 4.9 需要的。
      - 6.4b 独立成不限平台的 describe，**现已在 macOS 上通过**。
- [x] 4.8b 6.4b 解封后立刻暴露一个真实缺陷：`POST /api/ui-requests` 只校验
      「mode 是非空字符串」，不校验是否已登记。而界面进程入口的 `switch` 有 default
      分支会打开**设置主窗**，且本端点按设计不设超时 ⇒ 拼错的 mode 会悄悄开出不相干
      的窗口并让调用方**永远挂起**，违反本端点规范「MUST NOT 无限挂起」。
      已修：模式清单提到 `@geekgeekrun/protocol/ui-modes.mjs` 由守护进程与界面入口
      **共用同一份**，未登记的 mode 返回 400（错误信息列出合法取值）。
      配 4 条单测 + 1 条 E2E。
- [x] 4.9 **Windows 专项已验证**（`taskkill /T` 的整树终止、锁文件竞态）。
      > 2026-11-22 在 Windows 11 上补跑：`pnpm --filter geekgeekrun-ui build:unpack`
      > 后定向执行 `daemon-lifecycle.spec.ts`（3 条）与 `run-stop-lifecycle.spec.ts`
      > （自动开聊 / 已读不回提醒各 2 条），**7 passed**。覆盖
      > `packages/daemon/src/shared/process-group.js` 的 Windows 分支
      > （`taskkill /PID <pid> /T /F`）、关界面后守护进程与浏览器进程树的退出，
      > 以及陈旧锁接管后的重启。全量单测同时在 Windows 上跑过（2157 passed）。
      > 注：better-sqlite3 12.6.2 已是 Node-API，node/Electron 两侧可共用同一份二进制，
      > 原先 ABI 切换的阻塞不再存在。

## 5. CR2 顺带修复

- [x] 5.1 RestartPolicy 熔断决策的计数恒为 0（先清零再读），已修并补断言
- [x] 5.2 稳定 `ui-requests.service.test.ts` 的 leader/follower flake
      （固定 10ms 等待 → 按 pendingCount 条件等待）

## 6. 验收

- [x] 6.1 六条门槛全绿，Lines 81.16%
- [x] 6.2 `pnpm test:e2e` 53/0/3
