## Context

`scope-browser-launch-retry-to-first-init` 与 `correct-browser-init-boundary-to-login-check` 把初始化完成的判据先后放在 Cookie 格式检查与登录状态检查上。两者都是间接信号：cookie 合法不代表能渲染，登录接口成功也不代表页面可用（例如 GPU/渲染进程异常）。

用户给了一个直接判据：让浏览器访问一张自带的测试页，检查页面上一个固定元素里的标记字符串。

## Decisions

### D1：测试页放在 `packages/ui/resources/`

worker 侧代码（含 `@geekgeekrun/geek-auto-start-chat-with-boss`）都会被 electron-vite 打进 `out/main`，包内相对文件在打包后不可达；而 `resources/**` 在 `electron-builder.yml` 里已声明 `asarUnpack`，开发态就是 `packages/ui/resources`。运行时 `__dirname` 恒为 `out/main`，所以 `../../resources/...` 两态都对。

### D2：先复制到临时目录再 `file://` 打开

打包后原文件在 asar 里，让 Chromium 直接导航进 asar 不稳妥。复制到 `os.tmpdir()` 后用 `file://` 打开，校验完删除副本——这条路径在开发态与打包态一致。

### D3：校验必须是严格等值

读 `#geekgeekrunBrowserInitResult` 的 `textContent`，`trim()` 后与 `GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG` **完全相等**才通过。元素不存在、内容为空、内容被改，一律算失败。

### D4：失败按「启动失败」处理

测试不通过说明浏览器虽然被 `launch` 起来了但不可用，和启动失败没有区别。因此校验放在 `launchWithBackoff` 的 `launch` 闭包里：失败会计入 3 次退避、第 3 次触发征询。这样「起来但不可用」不会被当成成功后的运行期故障放过。

### D5：通过即标记初始化完成

校验通过后立即 `markBrowserLaunchInitialized()`，并把新步骤点亮。之后浏览器再重启失败按固定 5 秒重试，不再退避/征询。

### D6：已读不回 worker 同样执行

步骤清单由两个页面的 `RunningOverlay` 共用；若只有自动开聊做这一步，另一个页面会永远显示它未完成。两个 worker 都走同一套校验。

## Risks / Trade-offs

- **[多一次页面导航]**：每次浏览器启动多打开/关闭一个本地页面，耗时约几十毫秒；换来的是「真的能渲染」这个硬信号。
- **[临时文件]**：每次校验复制一份到 `os.tmpdir()`，校验后删除；Windows 上若被占用会残留（忽略）。
- **[打包路径]**：依赖 `resources/**` 的 `asarUnpack` 配置；若将来改打包布局，需要同步 `resolveBrowserInitTestPagePath`。
