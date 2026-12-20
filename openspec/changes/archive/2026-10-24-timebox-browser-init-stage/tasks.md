## 1. 测试页与超时

- [x] 1.1 测试页内容改为常量 `BROWSER_INIT_TEST_HTML`；`writeBrowserInitTestPage()` 每次写新文件
- [x] 1.2 `removeBrowserInitTestPage()`；成功/失败都清理
- [x] 1.3 `BROWSER_INIT_TIMEOUT_MS = 15_000`、`BrowserInitTimeoutError`
- [x] 1.4 `runInitStageWithTimeout()`：总时限覆盖 start + verify；超时关闭句柄；迟到的启动也关闭

## 2. 接入

- [x] 2.1 自动开聊：`launchBrowserOnce` 使用临时页 + 总超时
- [x] 2.2 已读不回：launch 闭包使用临时页 + 总超时
- [x] 2.3 删除 `resources/browser-init-test.html` 与 `resolveBrowserInitTestPagePath`

## 3. 测试

- [x] 3.1 13 例：HTML 常量、临时文件唯一且可删、标记匹配/空白/不匹配/缺失、file:// 导航、成功/校验失败/校验超时/启动阶段超时后迟到句柄
      —— 依据：`packages/utils/browser-init-test.test.mjs`

## 4. 规范

- [x] 4.1 delta `MODIFIED` 补「每次写入临时文件」与「15 秒总超时」
- [x] 4.2 `openspec validate timebox-browser-init-stage --strict` 通过
- [x] 4.3 归档后主 spec 同步

## 5. 验收

- [x] 5.1 `pnpm verify`、`pnpm verify:typecheck-ratchet`（117/117）
