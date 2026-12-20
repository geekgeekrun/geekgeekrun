## MODIFIED Requirements

### Requirement: 浏览器可执行文件解析与下载

系统 SHALL 通过 `getAnyAvailablePuppeteerExecutable()` 按固定优先级查找可用浏览器：上次用过且文件仍存在的记录 → 期望版本（`EXPECT_CHROMIUM_BUILD_ID`）的缓存下载 → 系统自装且主版本满足 `min = 期望主版本 + 1` 的 Chrome（经 `find-chrome-bin`），命中即（默认）落盘记录，全部落空则清除历史并返回 `null`。当期望版本未缓存时，`checkAndDownloadPuppeteerExecutable()` MUST 在用户确认后先 `uninstall` 残留再从国内镜像 `registry.npmmirror.com` 下载，并透传下载进度回调。上次浏览器记录 MUST 以三行纯文本（executablePath、browser、CONFIG_VERSION）保存，读取时校验文件与路径存在且版本号不低于当前 `CONFIG_VERSION`，否则删除记录返回 `null`。

#### Scenario: 按优先级解析浏览器

- **WHEN** 调用 `getAnyAvailablePuppeteerExecutable()` 且未设 `ignoreCached`
- **THEN** 依次尝试上次记录、期望版本缓存、系统自装 Chrome，任一命中即返回 BrowserInfo；全不命中则移除记录并返回 `null`

#### Scenario: 下载期望版本 Chrome for Testing

- **WHEN** 期望版本未缓存且用户确认继续下载
- **THEN** 先 `uninstall` 再从 `https://registry.npmmirror.com/-/binary/chrome-for-testing` `install` 期望 `buildId`，下载进度经回调透传；用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`

#### Scenario: 下载子进程回传进度与看门狗

- **WHEN** `downloadDependenciesForInit()` 在独立 Electron 进程中运行并经 Electron IPC 回传消息
- **THEN** 节流（500ms）回传 `PUPPETEER_DOWNLOAD_PROGRESS`，进度停滞超过 10 秒看门狗 reject `PROGRESS_NOT_CHANGED_TOO_LONG`；成功则 `app.exit(0)`，失败回传 `PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`（含 `reason: DEPENDENCY_DOWNLOAD_FAILED`）并以统一失败退出码退出，不再使用退出码 `80`
