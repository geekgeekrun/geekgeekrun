## MODIFIED Requirements

### Requirement: 前置关卡校验与退出码映射

在进入遍历循环前，流程 SHALL 串联多道关卡（按实际顺序）：校验浏览器可执行文件、校验 cookie 格式、经 `bootstrap()` 启动浏览器并注入 `boss-cookies.json` 与 `boss-local-storage.json`、打开聊天页、按落地 URL 分流处理未登录/403/验证码、关闭「设置密保」弹窗。

`bootstrap()` SHALL **仅**使用 Playwright 基座（`initBrowser`），不再经由 Puppeteer（本 flow 内 Puppeteer 用法移除、无回退）。浏览器 SHALL 以显式 `executablePath` 供给（经 `getLastUsedAndAvailableBrowser()` 解析），MUST NOT 依赖 `PUPPETEER_EXECUTABLE_PATH` 环境变量——Playwright 不读该变量。浏览器 SHALL 以 `headless:false`、视口 `1440×800` 启动；该视口在 Playwright 下属 **context** 选项而非 launch 选项，但对外行为不变。

Cookie 注入 SHALL 用 `context.addCookies()`，注入前 MUST 经 `toPlaywrightCookieList()` 归一：`sameSite` 不属于 `Strict|Lax|None` 的（含既有落盘中的 `'unspecified'`）MUST 被**剥离**而非改写（Playwright 拒收非枚举值，整批注入会失败）。localStorage MUST 通过 context 版 `setDomainLocalStorage` 注入。

凭据采集（`storeStorage`）SHALL 用 `context.cookies()`——Playwright 的 Page 不提供 `cookies()`——并经 `toAppCookieList()` 补齐 `session` 字段，`boss-cookies.json` / `boss-local-storage.json` 的落盘格式与读写契约 SHALL 保持不变。

关键关卡（`worker-launch`、`puppeteer-executable-check`、`basic-cookie-check`、`login-status-check`）MUST 通过 `sendToDaemon` 上报 `prerequisite-step-by-step-check`（浏览器启动与聊天页打开等步骤不上报）；`puppeteer-executable-check` 这一步骤 id SHALL 保持不变——它是与渲染层的契约标识，不表达引擎选择。各失败场景 MUST 映射到既定退出码：`LOGIN_STATUS_INVALID=82`（含 cookie 格式校验失败）、`ERR_INTERNET_DISCONNECTED=83`、`ACCESS_IS_DENIED=84`、`PUPPETEER_IS_NOT_EXECUTABLE=85`、`LLM_UNAVAILABLE=86`。（`COOKIE_INVALID=81` 虽在枚举中定义，但本 worker 不产出该码。）

外循环每轮开始前 SHALL 关闭上一轮的浏览器；因 Playwright 不暴露浏览器子进程句柄（Puppeteer 侧为 `browser.process().kill('SIGKILL')`），关闭 MUST 经上下文/浏览器的 `close()` 完成，且 MUST NOT 因关闭失败而中断重试外循环。

#### Scenario: 聊天页落到未登录地址

- **WHEN** 打开聊天页后落地 URL 落到 `/web/user/`
- **THEN** 视为未登录，清除 cookie 并引导重新登录
- **AND** 抛出 `THROW_FOR_RETRY` 触发整轮重试

#### Scenario: 命中验证码滑块页

- **WHEN** 聊天页落到 `verify-slider`
- **THEN** 等待 `zpAntispam/v2/geetest/validate` 响应
- **AND** 仅当 `validateRes.code === 0`（验证通过）时存储验证结果并抛 `CAPTCHA_PASSED_AND_NEED_RESTART` 触发重启

#### Scenario: 找不到可用浏览器

- **WHEN** 定位浏览器可执行文件失败（含自动查找也失败）
- **THEN** 弹框提示并以退出码 `PUPPETEER_IS_NOT_EXECUTABLE=85` 退出

#### Scenario: 注入前归一 sameSite

- **WHEN** 待注入的 Cookie 含 `'unspecified'` 或 `Strict/Lax/None` 之外的 `sameSite` 值
- **THEN** 系统 SHALL 在 `context.addCookies` 前剥离该字段
- **AND** 整批 cookie 注入 SHALL 成功（不因单条非法值被整批拒收）

#### Scenario: 轮次间关闭浏览器不泄漏进程

- **WHEN** 外循环进入新一轮、需要关掉上一轮的浏览器
- **THEN** 系统 SHALL 经 `close()` 关闭（不再依赖 `browser.process().kill()`）
- **AND** 多轮运行后 SHALL 不残留累积的浏览器进程
- **AND** 关闭失败 SHALL 被吞掉并继续重试，不改变退出码映射
