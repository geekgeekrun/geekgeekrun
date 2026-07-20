## ADDED Requirements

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
