## Context

Puppeteer 深度耦合于本项目：`initPuppeteer`（`geek-auto-start-chat-with-boss/index.mjs`）装配 `puppeteer-extra` + stealth + `laodeng` + `anonymize-ua`；`utils/puppeteer/` 提供页面工具；`launch-bosszhipin-login-page-with-preload-extension` 是自包含的登录启动器；UI 的 DOWNLOAD_DEPENDENCIES 自写浏览器下载/查找；另有 2 个 pnpm patch。反检测栈是产品命脉。

本试点验证「Puppeteer→Playwright 是否可行」，动机是**多浏览器支持**，策略是 `playwright-extra` 复用现有 stealth。范围限定为**单一试点包 + 并存**，不做全量迁移。

- 试点包：`launch-bosszhipin-login-page-with-preload-extension`
- 参照现状：`openspec/specs/browser-automation/spec.md`、`session-login/spec.md`

## Goals / Non-Goals

**Goals:**
- 用 `playwright-extra` + stealth 在 Chromium/Firefox 跑通登录采集，验证反检测仍有效。
- 把 `laodeng` 改写为 playwright-extra 插件、三工具端口到 Playwright API，作为可复用基座。
- 产出量化的 go/no-go 结论（反检测有效性、跨浏览器可行性、工作量估算）。

**Non-Goals:**
- 不迁移其它包、不移除 Puppeteer 依赖与 patch、不动 DB/配置。
- 不迁移浏览器下载/查找（DOWNLOAD_DEPENDENCIES）——Playwright 自管浏览器，属后续全量迁移范畴。
- 不追求 WebKit（先验证 Chromium+Firefox 即可覆盖跨浏览器动机）。

## Decisions

**决策 1：试点选 `launch-bosszhipin-login-page-with-preload-extension`。**
- 自包含、可独立运行（子进程）、覆盖启动→反检测→导航→采集全链路，是所有流程前门。
- 备选：试点 `LAUNCH_BOSS_SITE`（UI 内，依赖更多）或整个开聊核心（过大）——放弃，隔离性差。

**决策 2：`laodeng` 改写为 playwright-extra 插件，而非弃用。**
- `playwright-extra` 插件 API 与 puppeteer-extra 近似；laodeng 的 toString/console 劫持核心逻辑可保留，注入入口 `evaluateOnNewDocument` → `addInitScript`。
- 保留自定义反检测，与 stealth 叠加，维持现有防护强度。

**决策 3：`anonymize-ua` 用 Playwright 原生能力替代。**
- 无对应 playwright-extra 插件；Playwright 以 `browser.newContext({ userAgent })` 原生设置 UA，`makeWindows:false` 语义（保留真实平台 token）用显式 UA 字符串实现。

**决策 4：EditThisCookie 扩展降级为 Chromium-only 便利项。**
- Playwright 仅 Chromium 经 `launchPersistentContext({ args: ['--disable-extensions-except=…','--load-extension=…'] })` 支持扩展；Firefox/WebKit 不支持 Chrome 扩展。
- 与「多浏览器」动机冲突，故试点**验证自动采集 `context.cookies()` 不依赖扩展**；扩展仅在 Chromium 保留为可选。

**决策 5：两套基座并存，风险隔离。**
- 新增 Playwright 基座为独立模块，Puppeteer 侧一行不动；试点失败可直接丢弃新增文件回滚。

**API 映射（试点涉及）：**
| Puppeteer | Playwright |
|-----------|------------|
| `puppeteer-extra` `.use(plugin)` | `playwright-extra` `chromium.use(plugin)` / `firefox.use(plugin)` |
| `evaluateOnNewDocument` | `page.addInitScript` / `context.addInitScript` |
| `page.setRequestInterception(true)` + `page.on('request', abort/continue)` | `page.route('**/*', route => route.abort()/continue())` |
| `req.respond({...})`（伪造响应） | `route.fulfill({ status, contentType, body })` |
| `browser.newPage()` | `context.newPage()`（Playwright 页面属于 context） |
| `browser.pages()` | `context.pages()` / `context.on('page')` |
| `page.cookies()` / `page.setCookie()` | `context.cookies()` / `context.addCookies()`（含 sameSite 形态差异） |
| `anonymize-ua` 插件 | `newContext({ userAgent })` 原生 |

## Risks / Trade-offs

- [playwright-extra + puppeteer-extra-plugin-stealth 的维护度低于 puppeteer 侧，反检测可能被 BOSS 识别] → 这正是试点要验证的头号问题；以真实 zhipin 登录 + 反检测自检为验收，不通过则 go/no-go 判「暂停」。
- [Playwright cookie/localStorage 处于 context 级、sameSite 形态与 Puppeteer 不同] → 端口时对齐现有存储格式，试点专门核对采集/回注一致。
- [扩展跨浏览器不可用] → 已按决策 4 降级；风险在于若某流程强依赖扩展则需另解，试点先证明登录不依赖。
- [并存导致依赖体积增大、临时重复] → 试点期可接受；go 决策后全量迁移再移除 Puppeteer。

## Migration Plan

- 新增 Playwright 基座与试点接线；Puppeteer 保持并存。
- 验证：Chromium + Firefox 各跑一次登录采集 + 反检测自检；核对凭据落盘格式。
- 回滚：删除新增文件、还原试点包接线即可（Puppeteer 未动）。
- 决策门：据验证结果在 design 附「go/no-go」结论；go → 另提逐包迁移变更（含 DOWNLOAD_DEPENDENCIES/浏览器管理、开聊核心、UI 各 flow、移除 Puppeteer 与 patch）。

## Open Questions

- Firefox 下 stealth 插件覆盖度是否足够（部分 stealth evasions 为 Chromium 专属）？试点需实测。
- 是否需要 WebKit？当前 Non-Goal，视多浏览器需求再定。
- 全量迁移时浏览器下载/查找改用 Playwright 自带 `playwright install` 还是保留自管？留待后续变更。
