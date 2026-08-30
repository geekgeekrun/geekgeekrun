# session-login Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.
## Requirements
### Requirement: 登录凭据的组成与存储

系统 SHALL 将一份可复用的 BOSS直聘登录身份表示为两部分：Cookie 列表与 localStorage 键值快照，并分别落盘为运行时目录 `~/.geekgeekrun/storage/` 下的 `boss-cookies.json` 与 `boss-local-storage.json`。凭据的读取 SHALL 统一走 `readStorageFile(fileName)`、写入 SHALL 统一走 `writeStorageFile(fileName, content)`。仓库内的默认模板 MUST 为空占位（`boss-cookies.json` 为 `[]`、`boss-local-storage.json` 为 `{}`），首次运行时 `ensureStorageFileExist()` MUST 在对应文件缺失时用模板内容初始化。

#### Scenario: 全新安装首次初始化为空凭据

- **WHEN** 全新安装后存储目录尚不存在 `boss-cookies.json` 或 `boss-local-storage.json`
- **THEN** 系统 SHALL 用模板内容分别写入空数组 `[]` 与空对象 `{}` 作为初始文件
- **AND** 这两份凭据在经过一次成功登录采集之前 SHALL 保持为空

#### Scenario: 读取时补齐或回退损坏文件

- **WHEN** 通过 `readStorageFile` 读取某凭据文件时该文件缺失或 JSON 解析失败
- **THEN** 系统 SHALL 先补齐模板；若解析失败则 SHALL 删除损坏文件并回退到模板内容返回

#### Scenario: Cookie 元素来自 Puppeteer

- **WHEN** 登录采集完成后写入 `boss-cookies.json`
- **THEN** 每个元素 SHALL 是 Puppeteer `page.cookies()` 返回的 Cookie 对象，至少包含 `name / value / domain / path / secure / session / httpOnly` 字段

### Requirement: 凭据的双层校验

系统 SHALL 对「登录是否有效」做两层语义不同的判断：第一层为纯结构校验 `checkCookieListFormat(cookies)`，第二层为运行时有效性检测（用凭据请求用户信息接口的业务码）。结构校验 MUST 仅在 `cookies` 为非空数组且每个元素都拥有 `name / value / domain / path / secure / session / httpOnly` 这 7 个键时返回真。运行时有效性 MUST 以 `userInfoResponse.code === 0` 作为「登录有效」的判据。

#### Scenario: 结构齐全但已失效的 Cookie 通过第一层

- **WHEN** 一份 Cookie 字段齐全但 `value` 已失效或早已过期
- **THEN** `checkCookieListFormat` SHALL 返回真（第一层不检查登录态与过期时间）
- **AND** 该失效凭据 SHALL 在第二层运行时有效性检测中被判为失效

#### Scenario: 两层校验各自上报前置检查步骤

- **WHEN** 依次执行结构校验与运行时有效性检测
- **THEN** 结构层 SHALL 上报 `id` 为 `basic-cookie-check` 的前置检查步骤
- **AND** 运行时层 SHALL 上报 `id` 为 `login-status-check` 的前置检查步骤

### Requirement: BOSS 登录助手窗口与子进程编排

系统 SHALL 通过 CookieAssistant 窗口编排登录：`createCookieAssistantWindow()` MUST 建立一个 960×720、可缩放、自动隐藏菜单栏的窗口（`frame: true`、`autoHideMenuBar: true`、`resizable: true`）并注册 `launch-bosszhipin-login-page-with-preload-extension` 与 `kill-bosszhipin-login-page-with-preload-extension` 两个 IPC 监听。启动登录前，系统 SHALL 先调用 `getLastUsedAndAvailableBrowser()` 解决浏览器可执行文件；若无可用浏览器则 MUST 拉起 BrowserAssistant 自动查找，仍无则弹错误框并中止。登录子进程 SHALL 以 `--mode=launchBossZhipinLoginPageWithPreloadExtension` 派生，`stdio` 第 4 位（fd 3）MUST 为 `'pipe'` 作为采集结果回传通道，浏览器路径 MUST 通过 `PUPPETEER_EXECUTABLE_PATH` 环境变量透传。

#### Scenario: 采集结果经 fd-3 转发渲染层

- **WHEN** 登录子进程在 fd-3 上发出 `BOSS_ZHIPIN_COOKIE_COLLECTED` 消息
- **THEN** 主进程 SHALL 用 `JSONStream.parse()` 消费该消息并 `webContents.send` 转发给渲染层
- **AND** 子进程退出时主进程 SHALL 向渲染层发送 `BOSS_ZHIPIN_LOGIN_PAGE_CLOSED`

#### Scenario: 窗口关闭清理子进程与监听

- **WHEN** CookieAssistant 窗口被关闭
- **THEN** 系统 SHALL 连带杀掉登录子进程并注销其注册的两个 IPC 监听

#### Scenario: 登录助手入口以 Promise 决议成败

- **WHEN** `loginWithCookieAssistant()` 打开窗口并等待渲染层 `cookie-saved` 确认
- **THEN** 收到确认且窗口关闭时 SHALL `resolve(true)`
- **AND** 未确认即关闭时 SHALL `reject(new Error('USER_CANCELLED_LOGIN'))`

### Requirement: 预加载扩展 EditThisCookie 的落地

登录子进程启动的 Chrome SHALL 以 `enableExtensions: [editThisCookieExtensionPath]` 预加载 EditThisCookie 扩展，扩展目录 MUST 位于 `~/.geekgeekrun/chrome-extensions/EditThisCookie`。`ensureEditThisCookie()` SHALL 把随包分发的 `EditThisCookie.zip` 解压到该目录，并用版本文件 `GEEKGEEKRUN_EDIT_VERSION` 与完成标志文件 `EXTRACT_DONE` 控制是否需要重解压。

#### Scenario: 版本落后或完成标志缺失时重解压

- **WHEN** 磁盘版本小于当前 `APP_GEEKGEEKRUN_EDIT_VERSION`（当前为 `1`），或 `EXTRACT_DONE` 标志文件缺失
- **THEN** 系统 SHALL 递归删除旧扩展目录、重新 `extractZip` 解压，并在解压后写入空的 `EXTRACT_DONE`

#### Scenario: 自动采集不经扩展

- **WHEN** 登录成功后采集 Cookie
- **THEN** 系统 SHALL 通过 Puppeteer `page.cookies()` 采集，而不经过 EditThisCookie 扩展

### Requirement: 登录流程端到端时序

登录子进程 SHALL 启动一个受控的有头浏览器（`headless: false`、`pipe: true`）并把导航锁死在直聘域内：`blockNavigation` MUST 拦截并 `abort` 所有不以 `https://www.zhipin.com` 开头的主框架导航请求。登录成功 MUST 以「三选一响应 + 一次导航」判定，即 `qrcode/loginConfirm`、`qrcode/dispatcher`、`login/phoneV2` 三个响应之一命中且 `page.waitForNavigation()` 完成。判定成功后系统 SHALL 回首页、处理可能出现的 `security-check.html` 中转页，再 `page.cookies()` 采集、`emit('cookie-collected')` 通知外层并 `writeStorageFile('boss-cookies.json', cookies)` 落盘。

#### Scenario: 登录浏览器锁死在直聘域并清理多余标签

- **WHEN** 登录浏览器中出现指向非 `zhipin.com` 的导航或新开标签页
- **THEN** 非直聘域的主框架导航请求 SHALL 被 `abort`
- **AND** 除首页外的新开标签页 SHALL 在 `domcontentloaded` 后被自动关闭

#### Scenario: 用户关闭登录页联动退出

- **WHEN** 用户关闭登录页（`page.once('close')` 触发）
- **THEN** 系统 SHALL 关闭浏览器并 `electron.app.quit()` 结束子进程，使父进程据此感知登录结束

#### Scenario: 采集失败不使子进程崩溃

- **WHEN** 登录采集的 Promise 链抛出错误
- **THEN** 系统 SHALL 仅 `console.log` 打印错误而不向上抛，允许用户关窗重试

### Requirement: Cookie 失效的被动补救插件

系统 SHALL 提供 `CookieInvalidHandlePlugin`，它 MUST 仅在 Electron worker 路径（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）注册，挂到 `cookieWillSet` 与 `userInfoResponse` 两个异步钩子上（`tapPromise`）；纯 CLI 路径 MUST 不注册本插件，且在无有效 Cookie 时直接 `process.exit`。`cookieWillSet` 处理 SHALL 在结构校验不通过时循环关浏览器、`loginWithCookieAssistant()` 弹窗登录、重读并回填 `cookies` 数组（原地清空后回填以保持引用）。`userInfoResponse` 处理 SHALL 在 `code !== 0` 时关浏览器、清空失效凭据、重新登录。

#### Scenario: 结构不合法时循环补救

- **WHEN** `cookieWillSet` 触发且 `checkCookieListFormat(cookies)` 返回假
- **THEN** 系统 SHALL 关闭当前浏览器并弹窗登录，`sleep(2000)` 后重读 `boss-cookies.json` 再校验
- **AND** 一旦合法 SHALL 原地清空并回填 `cookies` 数组以保持引用不变

#### Scenario: 运行时失效时清空并重登

- **WHEN** `userInfoResponse` 的 `code !== 0`
- **THEN** 系统 SHALL 关闭浏览器、`writeStorageFile('boss-cookies.json', [])` 清空失效凭据并弹窗重新登录
- **AND** 登录成功后 SHALL `reject(new Error('THROW_FOR_RETRY'))` 使整个主循环带新凭据重跑

#### Scenario: 用户取消补救

- **WHEN** 补救过程中 `loginWithCookieAssistant()` 抛出 `USER_CANCELLED_LOGIN`
- **THEN** 系统 SHALL 上报对应前置检查步骤为 `rejected` 并抛出 `LOGIN_STATUS_INVALID`

### Requirement: 凭据消费——向真实浏览器注入

`launchBossSite()`（`--mode=launchBossSite`）SHALL 把存好的会话状态注入真实浏览器，且 SHALL **仅**使用 Playwright 基座（`initBrowser`），不再经由 Puppeteer（该 flow 内 Puppeteer 用法移除、无回退）。

流程 SHALL 为：先 `ensureEditThisCookie()`，再 `readStorageFile` 读出 `boss-cookies.json` 与 `boss-local-storage.json`。浏览器 SHALL 以显式 `executablePath` 供给（经 `getLastUsedAndAvailableBrowser()` 解析，缺失时经浏览器助手 `autoFind` 补齐，仍无则报错退出），MUST NOT 依赖 `PUPPETEER_EXECUTABLE_PATH` 环境变量——Playwright 不读该变量。EditThisCookie SHALL 经基座的扩展预加载能力装载（见 `browser-automation` 的「Chromium 扩展预加载」requirement）。

注入 Cookie 时系统 SHALL 用 `context.addCookies()` 批量注入，注入前 MUST 经 `toPlaywrightCookieList()` 归一：`sameSite` 不属于 `Strict|Lax|None` 的（含既有落盘中的 `'unspecified'`）MUST 被**剥离**而非改写（Playwright 拒收非枚举值，整批注入会失败）；会话 cookie（`session === true` 或 `expires` 为 `-1`/缺失）MUST 剥离 `expires`；缺 `domain`/`path` 的 MUST 以 `url` 兜底。localStorage MUST 通过 context 版 `setDomainLocalStorage(context, 'https://www.zhipin.com/desktop/', bossLocalStorage)` 注入。

凭据来源、`boss-cookies.json`/`boss-local-storage.json` 的落盘格式与读写契约、以及与父进程之间的 fd 3 pipe 协议（出 `SUB_PROCESS_OF_OPEN_BOSS_SITE_READY`/`SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED`、入 `NEW_WINDOW`）SHALL 保持不变。

#### Scenario: 注入前改写 sameSite

- **WHEN** 待注入的 Cookie 含 `'unspecified'` 或 `Strict/Lax/None` 之外的 `sameSite` 值
- **THEN** 系统 SHALL 在 `context.addCookies` 前把该字段**剥离**（Playwright 拒收非枚举值，不再改写为 `'unspecified'`）
- **AND** 整批 cookie 注入 SHALL 成功（不因单条非法值被整批拒收）

#### Scenario: 以假响应注入 localStorage

- **WHEN** context 版 `setDomainLocalStorage` 注入 localStorage 键值
- **THEN** 系统 SHALL 新开一页并经 `page.route` 对所有请求返回 `200 text/plain ':)'` 假响应
- **AND** 在该 origin 下逐键 `localStorage.setItem` 写入后关闭该页

#### Scenario: 注入后打开站点即为已登录态

- **WHEN** 注入完成并打开 `https://www.zhipin.com`
- **THEN** 页面 SHALL 呈现已登录状态（与迁移前 Puppeteer 注入的效果一致）
- **AND** EditThisCookie 扩展 SHALL 已预加载可用

#### Scenario: 浏览器供给缺失时的处置

- **WHEN** `getLastUsedAndAvailableBrowser()` 与浏览器助手 `autoFind` 均未取得可用浏览器
- **THEN** 系统 SHALL 弹出「未找到可用的浏览器」提示并以非零码退出
- **AND** MUST NOT 回退到 Playwright 自带浏览器下载（打包产物内不存在）

#### Scenario: 页面清零后子进程收尾

- **WHEN** 用户关闭站点注入窗口的最后一个页面
- **THEN** 系统 SHALL 关闭 Playwright 上下文（不再依赖 `browser.process().kill()`，Playwright 不暴露该句柄）
- **AND** SHALL 照旧向父进程写 `SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 后退出，不留孤儿进程

### Requirement: 登录采集的 Playwright 默认引擎与 cookie 字段补齐

登录启动器（`launch-bosszhipin-login-page-with-preload-extension`）SHALL **仅**使用 Playwright 基座完成登录采集，**不再提供 Puppeteer 登录路径**（该包内 Puppeteer 用法移除、无回退）。采集 SHALL 用 `context.cookies()` 获取 cookie（不依赖 EditThisCookie 扩展）、用 `page.evaluate` 获取 localStorage。采集到的 cookie SHALL 补齐 `session` 字段（由 `expires === -1` 推导），以满足应用侧 `checkCookieListFormat`。落盘 SHALL 沿用 `writeStorageFile` 写入 `boss-cookies.json` / `boss-local-storage.json`，其格式与既有消费路径（`readStorageFile` + 向浏览器注入）兼容。凭据的组成、落盘位置与读写契约 SHALL 保持不变。

> 说明：`session-login` 中描述 EditThisCookie 预加载与 Puppeteer 登录时序的既有 requirement 仍适用于**未迁移的 UI 登录路径**（`LAUNCH_BOSS_SITE`），本变更不改动它们。

#### Scenario: 登录启动器仅走 Playwright 采集登录凭据

- **WHEN** 用户经登录启动器完成一次登录
- **THEN** 系统 SHALL 用 Playwright 基座（`context.cookies()` + localStorage）采集并落盘
- **AND** 不依赖 EditThisCookie 扩展、不经由任何 Puppeteer 登录路径（该包已无 Puppeteer 用法）

#### Scenario: 采集的 cookie 通过应用格式校验

- **WHEN** 采集到的 cookie 经 `checkCookieListFormat` 校验
- **THEN** 每条 cookie SHALL 含 `name`/`value`/`domain`/`path`/`secure`/`session`/`httpOnly`
- **AND** 校验通过（不再报「Cookie 格式无效 - 部分字段缺失」）

#### Scenario: 落盘格式与既有消费兼容

- **WHEN** 采集结果写入 `boss-cookies.json` / `boss-local-storage.json`
- **THEN** 现有 `readStorageFile` 消费路径 SHALL 能正常读取
- **AND** 向真实浏览器注入 cookie/localStorage 的既有逻辑 SHALL 正常工作

<!-- P5 standalone-assistant-modes delta -->
## MODIFIED Requirements

### Requirement: BOSS 登录助手窗口与子进程编排

系统 SHALL 通过 CookieAssistant 窗口编排登录：`createCookieAssistantWindow()` MUST 建立一个 960×720、可缩放、自动隐藏菜单栏的窗口（`frame: true`、`autoHideMenuBar: true`、`resizable: true`）并注册 `launch-bosszhipin-login-page-with-preload-extension` 与 `kill-bosszhipin-login-page-with-preload-extension` 两个 IPC 监听。启动登录前，系统 SHALL 先调用 `getLastUsedAndAvailableBrowser()` 解决浏览器可执行文件；若无可用浏览器则 MUST 拉起 BrowserAssistant 自动查找，仍无则提示错误并中止。登录子进程 SHALL 以 `--mode=launchBossZhipinLoginPageWithPreloadExtension` 派生，`stdio` 第 4 位（fd 3）MUST 为 `'pipe'` 作为采集结果回传通道，浏览器路径 MUST 通过 `PUPPETEER_EXECUTABLE_PATH` 环境变量透传。

自本变更起，该助手 SHALL 同时可作为**独立模式**启动（无主窗口、无父窗口），并可由任务进程经守护进程的界面请求唤起（见 `standalone-ui-modes`）。窗口尺寸与属性、fd-3 采集回传、Promise 决议语义、以及浏览器解析顺序均不变；任务进程 MUST NOT 再在自身进程内创建该窗口。

#### Scenario: 采集结果经 fd-3 转发渲染层

- **WHEN** 登录子进程在 fd-3 上发出 `BOSS_ZHIPIN_COOKIE_COLLECTED` 消息
- **THEN** 主进程 SHALL 用 `JSONStream.parse()` 消费该消息并 `webContents.send` 转发给渲染层
- **AND** 子进程退出时主进程 SHALL 向渲染层发送 `BOSS_ZHIPIN_LOGIN_PAGE_CLOSED`

#### Scenario: 窗口关闭清理子进程与监听

- **WHEN** CookieAssistant 窗口被关闭
- **THEN** 系统 SHALL 连带杀掉登录子进程并注销其注册的两个 IPC 监听

#### Scenario: 登录助手入口以 Promise 决议成败

- **WHEN** `loginWithCookieAssistant()` 打开窗口并等待渲染层 `cookie-saved` 确认
- **THEN** 收到确认且窗口关闭时 SHALL `resolve(true)`
- **AND** 未确认即关闭时 SHALL `reject(new Error('USER_CANCELLED_LOGIN'))`

#### Scenario: 任务需要登录时经界面请求唤起

- **WHEN** 任务进程检测到 cookie 失效、需要用户重新登录
- **THEN** 系统 SHALL 经守护进程派生独立的 cookie 助手进程，任务进程自身 MUST NOT 创建窗口
- **AND** 用户完成登录后，任务 SHALL 取得结果并继续运行
