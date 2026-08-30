## MODIFIED Requirements

### Requirement: 作为 worker 子进程运行并驱动无限重试外循环

已读不回自动复聊 SHALL 作为 Electron 主进程按 `--mode` 分发的内部 worker 子进程运行，而非常驻服务；用户侧 `mode=readNoReplyAutoReminder` 先起守护、再以 `mode=readNoReplyAutoReminderMain` 拉起真正的 worker，worker 侧动态 import 本流程的 `runEntry()` 执行。`runEntry` MUST 以 `while (true)` 反复调用 `mainLoop()`，并在每轮 `finally` 中清空 `pageMapByName['boss']` 后 `sleep(rerunInterval)`；`rerunInterval` 取环境变量 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`，非数字时默认 5000ms。

自本变更起，致命错误的终止方式 SHALL 改为「先上报退出原因、再以统一退出码退出」（见 `daemon-service`）。**哪些错误算致命、各自对应哪个原因，一字不变**——变的只是承载方式：不再以数字退出码传出。

#### Scenario: 用户触发已读不回复聊

- **WHEN** 用户以 `mode=readNoReplyAutoReminder` 发起流程
- **THEN** 主进程先 `launchDaemon()` 起守护进程
- **AND** 再通过 `runCommon` 以 `mode=readNoReplyAutoReminderMain` 拉起 worker 子进程执行 `runEntry()`

#### Scenario: 可重试错误按间隔重入循环

- **WHEN** 某轮 `mainLoop()` 抛出的错误消息未命中任何已知致命分支（如 `THROW_FOR_RETRY`、`CAPTCHA_PASSED_AND_NEED_RESTART`、细判空数组等）
- **THEN** 不退出进程，`finally` 中清空 boss 页引用
- **AND** `sleep(rerunInterval)` 后进入下一轮 `while (true)` 循环

#### Scenario: 致命错误映射退出码并终止进程

- **WHEN** 某轮 `mainLoop()` 抛出的错误消息命中已知分支（`LOGIN_STATUS_INVALID`/`ERR_INTERNET_DISCONNECTED`/`ACCESS_IS_DENIED`/`PUPPETEER_IS_NOT_EXECUTABLE`/`CANNOT_FIND_A_USABLE_MODEL`）
- **THEN** 流程 MUST 先上报对应的退出原因，再以统一的失败退出码终止 worker 进程，不再进入下一轮循环

### Requirement: 前置关卡校验与退出码映射

在进入遍历循环前，流程 SHALL 串联多道关卡（按实际顺序）：校验浏览器可执行文件、校验 cookie 格式、经 `bootstrap()` 以 `headless:false`、视口 `1440×800` 启动浏览器并注入 `boss-cookies.json` 与 `boss-local-storage.json`、打开聊天页、按落地 URL 分流处理未登录/403/验证码、关闭「设置密保」弹窗。关键关卡（`worker-launch`、`puppeteer-executable-check`、`basic-cookie-check`、`login-status-check`）MUST 通过 `sendToDaemon` 上报 `prerequisite-step-by-step-check`（浏览器启动与聊天页打开等步骤不上报）。

各失败场景 MUST 映射到既定的**退出原因**：`LOGIN_STATUS_INVALID`（含 cookie 格式校验失败）、`ERR_INTERNET_DISCONNECTED`、`ACCESS_IS_DENIED`、`PUPPETEER_IS_NOT_EXECUTABLE`、`LLM_UNAVAILABLE`。（`COOKIE_INVALID` 虽在注册表中定义，但本 worker 不产出该原因。）自本变更起这些原因 SHALL 经上报传出，MUST NOT 再以数字退出码承载；原因的名称、触发条件与关卡顺序均不变。

#### Scenario: 聊天页落到未登录地址

- **WHEN** 打开聊天页后落地 URL 落到 `/web/user/`
- **THEN** 视为未登录，清除 cookie 并引导重新登录
- **AND** 抛 `THROW_FOR_RETRY` 触发整轮重试

#### Scenario: 命中验证码滑块页

- **WHEN** 聊天页落到 `verify-slider`
- **THEN** 等待 `zpAntispam/v2/geetest/validate` 响应
- **AND** 仅当 `validateRes.code === 0`（验证通过）时存储验证结果并抛 `CAPTCHA_PASSED_AND_NEED_RESTART` 触发重启

#### Scenario: 找不到可用浏览器

- **WHEN** 定位浏览器可执行文件失败（含自动查找也失败）
- **THEN** 提示用户并上报退出原因 `PUPPETEER_IS_NOT_EXECUTABLE`，随后以统一的失败退出码退出
