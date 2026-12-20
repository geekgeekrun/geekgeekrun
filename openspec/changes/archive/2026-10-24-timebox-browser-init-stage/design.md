## Context

上一轮把初始化判据落成「打开包内的测试页、读标记」。用户指出两点：需要 15 秒总超时；测试页应当每次写到临时目录，而不是随包携带。

## Decisions

### D1：15 秒覆盖整个动作，而不是各步骤各自计时

「从启动浏览器，到拿到初始化成功的 flag」是一个整体。若只给 `launch` 与 `goto` 各设 15 秒，最坏情况会到 30 秒以上。实现用 `Promise.race(work, timeout)`，计时从调用开始，覆盖 `start()` + `verify()`。

### D2：超时也要关掉浏览器，包括「迟到的启动」

- 校验阶段超时：句柄已在手上，直接 `close`。
- 启动还没返回就超时：`work` 继续跑，`start()` 一旦返回就 `close` 掉——不能让一个迟到的浏览器变成孤儿。
- 超时错误用 `BrowserInitTimeoutError`（code `BROWSER_INIT_TIMEOUT`），会被退避当成一次失败。

### D3：测试页每次启动写一份新的临时文件

HTML 只有一段固定内容，放在代码常量里最省事：不依赖打包布局、不涉及 asar 的 `file://` 导航。写入 `os.tmpdir()/ggr-browser-init-<pid>-<ts>-<seq>.html`，`file://` 打开，`finally` 删除（Windows 占用时忽略）。

文件名带序号，同一进程内多次启动不会互相覆盖。

### D4：删除包内资源与路径解析

`resolveBrowserInitTestPagePath` 与 `resources/browser-init-test.html` 失去意义，一并删除；worker 不再需要传路径。

## Risks / Trade-offs

- **[15 秒对慢机器是否够]**：启动 Chromium + 打开一张本地页面通常 1–3 秒；15 秒留了充足余量。如果真超时，会重试（最多 3 次）并最终征询。
- **[临时文件残留]**：删除失败（Windows 占用）会留下一个小 html，可忽略。
