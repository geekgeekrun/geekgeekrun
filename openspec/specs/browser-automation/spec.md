# browser-automation Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.
## Requirements
### Requirement: puppeteer-extra 插件栈装配（initPuppeteer）

系统 SHALL 通过 `initPuppeteer()` 作为浏览器自动化的统一装配入口，在生产环境用并行动态 `import()` 加载 `puppeteer-extra` 与三个插件（stealth、laodeng、anonymize-ua），取各自 `default` 导出，并把 `puppeteer` 变量绑定到 puppeteer-extra 的默认导出（支持 `.use()` 插件机制的包装实例，而非原生 puppeteer）。三个插件 MUST 按 **Stealth → Laodeng → Anonymize** 的固定顺序经 `puppeteer.use(...)` 注册，其中 anonymize-ua 以 `{ makeWindows: false }` 装配，装配完成后返回引用供自动开聊核心消费。

#### Scenario: 生产环境装配三插件

- **WHEN** 调用方在启动浏览器前执行 `initPuppeteer()`
- **THEN** `puppeteer-extra`、`puppeteer-extra-plugin-stealth`、`@geekgeekrun/puppeteer-extra-plugin-laodeng`、`puppeteer-extra-plugin-anonymize-ua` 被并行加载，`puppeteer` 绑定到 puppeteer-extra 默认导出，并依次注册 `StealthPlugin()`、`LaodengPlugin()`、`AnonymizeUaPlugin({ makeWindows: false })`

#### Scenario: 插件在页面生命周期被回调

- **WHEN** 装配后的 puppeteer 实例 `launch` 出浏览器并新建页面
- **THEN** puppeteer-extra 按注册顺序回调各插件的 `onBrowser` / `onPageCreated` 等生命周期钩子

### Requirement: 分层反检测手段

系统 SHALL 以互不重叠的三层叠加方式规避反爬检测：`StealthPlugin` 以黑盒方式（无参、无自定义配置）负责抹平浏览器指纹（如 `navigator.webdriver`、`chrome` 对象、plugins/languages）；自研 `LaodengPlugin` 负责函数源码可探测性与 `console` 探测；`AnonymizeUaPlugin` 负责 User-Agent 字符串。三层各自关注不同的检测面。

#### Scenario: 三层职责分工

- **WHEN** 页面在 zhipin.com 上运行并可能遭遇指纹 / 源码 / UA 三类探测
- **THEN** Stealth 抹平 `navigator` 等指纹、Laodeng 使被 hook 的函数仍呈现 `[native code]` 并过滤 console 对象参数、Anonymize 改写 UA，三者叠加生效且互不重叠

### Requirement: laodeng 插件劫持 toString 与过滤 console

自研 `laodeng` 插件 SHALL 以 CommonJS 编写、继承 `PuppeteerExtraPlugin`、插件名为 `"laodeng"`，并将一段自包含的 `stealthScript` 序列化后注入页面上下文。该脚本 MUST 在任何篡改前保存原生 `Function.prototype.toString`，借助不可枚举的 `WeakMap` 登记「被包装函数 → 伪原生源码」，重定义 `Function.prototype.toString` 使被登记函数返回伪源码（否则委托原生），并把被劫持的 toString 自身及辅助函数也登记为原生源码；同时 MUST 把 `console` 的一批方法包装成先将对象类型参数替换为空对象 `{}` 再转调原方法，以阻断 DevTools/CDP 展开对象触发的检测。

#### Scenario: 被 hook 函数谎称原生

- **WHEN** 检测脚本对被 laodeng 包装过的函数（或对 `Function.prototype.toString` 自身）调用 `toString()`
- **THEN** 返回登记的伪原生源码（呈现 `[native code]`），而非真实的包装函数体

#### Scenario: console 对象参数被过滤

- **WHEN** 页面代码用 `console.log` 等方法打印一个对象参数
- **THEN** 该对象参数被替换为空对象 `{}` 后再传给原方法，真实引用不被传递、不会被 DevTools/CDP 展开

#### Scenario: 双重注入覆盖当前与未来文档

- **WHEN** 插件通过 `onBrowser`（遍历所有已存在页面）或 `onPageCreated`（新建页面）触发 `handle(page)`
- **THEN** 对该页先 `evaluate(stealthScript)` 立即注入当前文档（失败时 try/catch 忽略），再 `evaluateOnNewDocument(stealthScript)` 注册为后续每次导航的启动脚本

### Requirement: 页面级工具 block-navigation / local-storage / wait

系统 SHALL 在 `packages/utils/puppeteer/` 下提供三个可复用页面级工具：`blockNavigation(page, predictor)` 开启请求拦截、对主框架导航请求按 `predictor` 决定 `abort`/`continue` 并返回带 `dispose()` 的对象；`setDomainLocalStorage(browser, url, kv)` 通过拦截并伪造 200 响应在目标 origin 下零网络地注入 localStorage；`waitForPage(browser, predicate, options)` 以 `polling` 间隔轮询 `browser.pages()`、命中 `predicate` 即 resolve、`timeout` 到点 reject。

#### Scenario: 锁死站外导航

- **WHEN** 登录页启动方以 `(req) => !req.url().startsWith('https://www.zhipin.com')` 调用 `blockNavigation`
- **THEN** 主框架的站外导航请求被 `abort`，仅放行 zhipin 站内导航，用户被锁在登录流程内

#### Scenario: 零网络注入 localStorage

- **WHEN** 调用 `setDomainLocalStorage(browser, 'https://www.zhipin.com/desktop/', kv)`
- **THEN** 新开页拦截其所有请求并统一伪造为 `200 text/plain` 的 `':)'` 响应，`goto` 后瞬间停在目标 origin，逐项 `localStorage.setItem(kv)` 完成后关页，全程不真正加载 zhipin 页面

#### Scenario: 轮询等待目标页面

- **WHEN** 调用方在点击职位后以 `predicate` 与超时调用 `waitForPage`
- **THEN** 每 `polling` ms 从后向前遍历 `browser.pages()`，命中 `predicate` 的页面被 resolve；超时未命中则 reject 并附带超时毫秒数

### Requirement: 浏览器可执行文件解析与下载

系统 SHALL 通过 `getAnyAvailablePuppeteerExecutable()` 按固定优先级查找可用浏览器：上次用过且文件仍存在的记录 → 期望版本（`EXPECT_CHROMIUM_BUILD_ID`）的缓存下载 → 系统自装且主版本满足 `min = 期望主版本 + 1` 的 Chrome（经 `find-chrome-bin`），命中即（默认）落盘记录，全部落空则清除历史并返回 `null`。当期望版本未缓存时，`checkAndDownloadPuppeteerExecutable()` MUST 在用户确认后先 `uninstall` 残留再从国内镜像 `registry.npmmirror.com` 下载，并透传下载进度回调。上次浏览器记录 MUST 以三行纯文本（executablePath、browser、CONFIG_VERSION）保存，读取时校验文件与路径存在且版本号不低于当前 `CONFIG_VERSION`，否则删除记录返回 `null`。

#### Scenario: 按优先级解析浏览器

- **WHEN** 调用 `getAnyAvailablePuppeteerExecutable()` 且未设 `ignoreCached`
- **THEN** 依次尝试上次记录、期望版本缓存、系统自装 Chrome，任一命中即返回 BrowserInfo；全不命中则移除记录并返回 `null`

#### Scenario: 下载期望版本 Chrome for Testing

- **WHEN** 期望版本未缓存且用户确认继续下载
- **THEN** 先 `uninstall` 再从 `https://registry.npmmirror.com/-/binary/chrome-for-testing` `install` 期望 `buildId`，下载进度经回调透传；用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`

#### Scenario: 下载子进程回传进度与看门狗

- **WHEN** `downloadDependenciesForInit()` 在独立 Electron 进程中运行并经 fd 3 管道回传消息
- **THEN** 节流（500ms）回传 `PUPPETEER_DOWNLOAD_PROGRESS`，进度停滞超过 10 秒看门狗 reject `PROGRESS_NOT_CHANGED_TOO_LONG`；成功则 `app.exit()`，失败回传错误并以退出码 `80` 退出

### Requirement: 依赖补丁（find-chrome-bin 与 anonymize-ua）

系统 SHALL 通过 `pnpm.patchedDependencies` 在安装时自动应用两个与浏览器自动化直接相关的补丁：`find-chrome-bin@2.0.4` 补丁把 `findChromeBinaryOnWin32` 的遍历从 `forEach` 改为 `for...of` 并在首个可访问路径 `break`，使查找优先选用候选前缀顺序中第一个（`LOCALAPPDATA`，即用户级安装）的 Chrome；`puppeteer-extra-plugin-anonymize-ua@2.4.6` 补丁将原 `onPageCreated` 重命名为 `handler` 并新增遍历已存在页面的 `onBrowser` 与转调 `handler` 的新 `onPageCreated`，使插件挂载前就已存在的页面也被改写 UA。

#### Scenario: 优先选用用户级安装的 Chrome

- **WHEN** 系统存在多个可访问的 Chrome 安装路径
- **THEN** 打补丁后的 `for...of` 在候选前缀顺序（`LOCALAPPDATA` 打头）的第一个可访问路径处 `break`，返回用户级安装而非最后一个匹配

#### Scenario: 已存在页面也被改写 UA

- **WHEN** anonymize-ua 插件挂载时浏览器已存在页面（如初始页）
- **THEN** 补丁新增的 `onBrowser` 遍历所有已存在页面逐一 `handler`，对其 `stripHeadless`（把 `HeadlessChrome/` 换为 `Chrome/`）后 `setUserAgent`；因 `makeWindows: false` 保留真实平台 token 以与其它指纹保持自洽

### Requirement: Playwright 试点浏览器基座（playwright-extra + stealth）

作为 Puppeteer 到 Playwright 迁移的可行性试点，系统 SHALL 提供一套基于 `playwright-extra` 的浏览器基座，与现有 Puppeteer 基座**并存**（不移除、不改写现有 Puppeteer 相关 requirement）。该基座 SHALL 复用现有反检测策略：以 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，将自定义 `laodeng` 反检测逻辑改写为 `playwright-extra` 插件（页面级注入由 `evaluateOnNewDocument` 迁移为 `addInitScript`），并用 Playwright 原生 `userAgent`/context 选项替代 `anonymize-ua`。基座 SHALL 支持在 **Chromium 与 Firefox** 两种浏览器上启动。

#### Scenario: 多浏览器启动并通过反检测自检

- **WHEN** 试点以 Playwright 基座分别在 Chromium 与 Firefox 上启动并打开 zhipin
- **THEN** 页面反检测自检通过（如 `navigator.webdriver` 未暴露、原生函数 `toString` 未泄漏自动化痕迹）
- **AND** 两种浏览器均能完成导航而不被判定为自动化脚本

#### Scenario: 试点登录采集不依赖浏览器扩展

- **WHEN** 试点流程在未加载 EditThisCookie 扩展的情况下完成登录
- **THEN** 系统 SHALL 通过 Playwright 的 `context.cookies()` 自动采集登录凭据
- **AND** cookie 与 localStorage 能按现有存储格式落盘（扩展仅作为 Chromium-only 便利项，非跨浏览器必需）

#### Scenario: 页面工具迁移到 Playwright API

- **WHEN** 试点使用导航拦截 / localStorage 注入 / 等待页面等工具
- **THEN** 这些工具以 Playwright API 实现（`page.route` 拦截、`route.fulfill` 伪造响应、基于 `context.pages()` 的页面等待），行为与 Puppeteer 版等价

#### Scenario: 与 Puppeteer 基座并存

- **WHEN** 试点期间运行未迁移的其它流程（仍用 Puppeteer）
- **THEN** Puppeteer 依赖与其行为保持不变，两套基座互不影响

