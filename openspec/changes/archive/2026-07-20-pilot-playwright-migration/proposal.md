## Why

目标是**支持多浏览器**（不止 Chromium）。Playwright 原生支持 Chromium/Firefox/WebKit，且 `puppeteer-extra` 可平滑替换为 `playwright-extra`（同一套 stealth 插件生态），使现有反检测策略可复用。

但 Puppeteer 在本项目是**深度耦合的核心**：涉及 6 个依赖 + 2 个 pnpm patch、自定义 `laodeng` 插件、自写的浏览器下载/查找（DOWNLOAD_DEPENDENCIES）、以及横跨 CLI / 登录 / 开聊 / 已读不回 / 多窗口的 ~15 个源码文件。反检测栈更是产品命脉。因此**先做一个试点包**验证可行性（反检测是否仍有效、多浏览器是否跑通、工作量是否可控），再决定是否全量迁移——避免一次性高风险改动。

## What Changes

- 选定 **`launch-bosszhipin-login-page-with-preload-extension`**（登录页启动器）作为试点：它是自包含、可独立运行的浏览器流程，覆盖「启动 → 反检测 → 导航 zhipin → 采集 cookie/localStorage」全链路，是所有流程的前门。
- 构建 Playwright 版浏览器基座（与 Puppeteer **并存**，不动其它包）：
  - `playwright-extra` + `puppeteer-extra-plugin-stealth` 装配（对应现有 `initPuppeteer`）
  - 将 `laodeng` 改写为 `playwright-extra` 插件（`evaluateOnNewDocument` → `addInitScript`）
  - `anonymize-ua` 用 Playwright 原生 `userAgent`/context 选项替代（无对应 extra 插件）
  - 端口 `utils/puppeteer/` 三工具到 Playwright API（`page.route` / `context.pages()` / `route.fulfill`）
- 试点验证 **Chromium + Firefox** 两浏览器下：反检测自检通过、能登录并采集凭据。
- 产出 **go/no-go 结论**（design 记录评估维度），据此再提后续全量迁移变更。
- **不改动**其它包、不删除 Puppeteer 依赖、不动数据库/配置结构。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `browser-automation`: 新增「Playwright 试点浏览器基座（playwright-extra + stealth）」相关 requirement——描述与 Puppeteer 并存的多浏览器反检测装配、以及试点流程的验收标准（不改写现有 Puppeteer 相关 requirement，全量迁移时再统一收敛）。

## Impact

- **新增依赖**：`playwright` / `playwright-extra`（stealth 复用现有 `puppeteer-extra-plugin-stealth`）。
- **新增代码**：Playwright 版 `initBrowser` 基座、`laodeng` 的 playwright-extra 变体、三工具的 Playwright 端口、试点流程接线。
- **并存**：Puppeteer 依赖与其余包保持不动；两套栈临时共存，风险隔离在试点包。
- **扩展点差异（关键设计约束，见 design）**：EditThisCookie 预加载扩展仅 Chromium 支持（Playwright 经 `launchPersistentContext` + `--load-extension`），Firefox/WebKit 不支持 Chrome 扩展——试点须验证自动采集（`context.cookies()`）不依赖该扩展。
- **决策门**：试点结论为「继续」时，再提 `migrate-*` 系列变更逐包迁移；为「暂停」则保留 Puppeteer。
