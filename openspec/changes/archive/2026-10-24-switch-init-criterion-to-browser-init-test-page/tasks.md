## 1. 测试页与校验工具

- [x] 1.1 新增 `packages/ui/resources/browser-init-test.html`（含 `#geekgeekrunBrowserInitResult` 与标记）
- [x] 1.2 新增 `packages/utils/browser-init-test.mjs`：复制到临时目录、`file://` 打开、读元素、严格比对、清理副本
- [x] 1.3 类型声明与单测（7 例：页面文件未漂、标记匹配/空白/不匹配/缺失、导航到副本）
- [x] 1.4 `resolveBrowserInitTestPagePath(mainDir)`：开发态与打包态同一个相对位置

## 2. 步骤清单

- [x] 2.1 `getAutoStartChatSteps()` 在 puppeteer 检查与 cookie 检查之间插入 `browser-init-test`
- [x] 2.2 步骤清单测试更新为 5 步

## 3. 两个 worker

- [x] 3.1 自动开聊：`launchBrowserOnce` 内联测试页校验，失败关闭浏览器并抛错（计入退避）
- [x] 3.2 自动开聊：校验通过 → `markBrowserLaunchInitialized()` + `hooks.browserInitTestPassed` 点亮步骤
- [x] 3.3 已读不回：`launch` 闭包里校验，失败关闭整对浏览器并抛错
- [x] 3.4 已读不回：通过 → 标记初始化 + 上报步骤 fulfilled
- [x] 3.5 移除 Cookie/登录检查上的旧标记

## 4. 规范

- [x] 4.1 delta `MODIFIED` 改写判据与相关 scenario，新增「测试页标记不匹配视为启动失败」
- [x] 4.2 `openspec validate switch-init-criterion-to-browser-init-test-page --strict` 通过
- [x] 4.3 归档后主 spec 同步

## 5. 验收

- [x] 5.1 `browser-init-test.test.mjs` 7/7、步骤清单 3/3、退避 17/17
- [x] 5.2 `pnpm verify`、`pnpm verify:typecheck-ratchet`（117/117）
