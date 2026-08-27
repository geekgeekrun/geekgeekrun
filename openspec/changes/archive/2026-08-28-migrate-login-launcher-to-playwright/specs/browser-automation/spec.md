## ADDED Requirements

### Requirement: Playwright 浏览器基座（登录路径正式引擎）

系统 SHALL 提供正式的 Playwright 浏览器基座，作为**登录路径的默认引擎**（收敛自 `pilot-playwright-migration` 的试点基座）。该基座 SHALL 与现有 Puppeteer 基座并存，不改写 Puppeteer 相关 requirement。

基座 SHALL 按浏览器分流装配反检测：
- **Chromium** SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，并叠加 laodeng（`addInitScript`）。
- **Firefox** SHALL 使用**原生 `playwright.firefox` 引擎**（不引入 stealth 的 Chromium 专属启动参数与 evasion），叠加 laodeng（`addInitScript`）与一套**自研 evasion**（至少含 `navigator.webdriver` 隐藏）。

基座 SHALL 复用统一的页面工具（导航拦截 / localStorage 注入 / 等待页面 / cookie 字段补齐），并 SHALL 提供**可重复运行的跨浏览器反检测自检**。

#### Scenario: Chromium 经 stealth 通过反检测自检

- **WHEN** 以 Chromium 启动基座并打开页面
- **THEN** `navigator.webdriver` 未暴露
- **AND** 原生函数 `toString` 无自动化痕迹泄漏（laodeng 生效）

#### Scenario: Firefox 经原生引擎 + 自研 evasion 通过反检测自检

- **WHEN** 以 Firefox 启动基座并打开页面
- **THEN** 不注入 Chromium 专属启动参数（不产生多余窗口）
- **AND** `navigator.webdriver` 未暴露、laodeng 生效

#### Scenario: 反检测自检作为迁移回归门

- **WHEN** 运行跨浏览器反检测自检
- **THEN** Chromium 与 Firefox 均 PASS，作为迁移的可重复回归门

## REMOVED Requirements

### Requirement: Playwright 试点浏览器基座（playwright-extra + stealth）

**Reason**: 试点（`pilot-playwright-migration`）结论为 GO，试点基座收敛为正式基座（见本变更新增的「Playwright 浏览器基座（登录路径正式引擎）」）。

**Migration**: 由「Playwright 浏览器基座（登录路径正式引擎）」requirement 承接——按浏览器分流（Chromium=playwright-extra+stealth；Firefox=原生引擎+laodeng+自研 evasion）并要求常驻跨浏览器反检测自检。前置：本变更需在 `pilot-playwright-migration` 归档之后应用（届时试点 requirement 已并入 main specs 方可移除）。
