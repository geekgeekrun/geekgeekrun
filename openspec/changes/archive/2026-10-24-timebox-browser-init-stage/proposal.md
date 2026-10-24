## Why

「浏览器初始化测试页面访问」目前有两个问题：

1. **没有超时**：浏览器可能卡在启动、页面可能一直 load 不完，整个任务就悬在那里；
2. **测试页是包内资源**：`resources/browser-init-test.html` 随产物走，打包后要处理 asar 里的 `file://` 导航。

用户要求：从启动浏览器到拿到初始化标记，**总时限 15 秒**；超时即关闭浏览器、重启再来。测试页改为**每次启动写一份到临时目录**，直接 `file://` 打开。

## What Changes

- 新增总时限常量 `BROWSER_INIT_TIMEOUT_MS = 15_000`，覆盖「启动 + 打开测试页 + 读到标记」。
- 超时（或标记不匹配）→ 关闭浏览器，该次初始化失败，进入退避重试。
- 测试页内容改为代码里的常量 `BROWSER_INIT_TEST_HTML`，每次启动写入 `os.tmpdir()` 下的新文件，`file://` 打开，用完即删。
- 删除包内资源 `packages/ui/resources/browser-init-test.html` 与 `resolveBrowserInitTestPagePath`。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：为初始化测试页补上「每次写入临时文件」与「15 秒总超时」两条约束及对应 scenario。

## Impact

- `packages/utils/browser-init-test.mjs`：内容常量、写入/删除、总超时执行器。
- 两个 worker 的启动流程改用 `runInitStageWithTimeout`。
- 不再依赖 `resources/**` 的打包解包配置；`packages/ui/resources/browser-init-test.html` 删除。
