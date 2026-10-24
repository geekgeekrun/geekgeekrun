## 1. 策略模块

- [x] 1.1 新增 `markBrowserLaunchInitialized()` / `isBrowserLaunchInitialized()` / `resetBrowserLaunchInitialization()`
      —— 依据：`packages/utils/browser-launch-backoff.mjs`
- [x] 1.2 `launchWithBackoff`：已初始化时只尝试一次，失败抛原始错误（不计数、不退避、不征询）
      —— 依据：同文件 catch 分支顶部的 `if (initialized) throw error`

## 2. 标记初始化完成

- [x] 2.1 自动开聊：`basic-cookie-check fulfilled` 之后标记
      —— 依据：`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts`
- [x] 2.2 已读不回：同一步骤处标记
      —— 依据：`flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`

## 3. 测试

- [x] 3.1 初始化完成后失败：只调用一次、无等待、无 `onRetry`/`onExhausted`、抛原始错误
- [x] 3.2 初始化完成后成功：照常返回且计数清零
- [x] 3.3 复位开关后回到退避行为（用例隔离）
      —— 依据：`browser-launch-backoff.test.mjs`（17 例全过）

## 4. 规范

- [x] 4.1 delta `MODIFIED` 为 requirement 加作用域限制与两条 scenario
- [x] 4.2 `openspec validate scope-browser-launch-retry-to-first-init --strict` 通过
- [x] 4.3 归档后主 spec 同步

## 5. 验收

- [x] 5.1 `browser-launch-backoff.test.mjs` 17/17
- [x] 5.2 `pnpm verify`、`pnpm verify:typecheck-ratchet`（117/117）
