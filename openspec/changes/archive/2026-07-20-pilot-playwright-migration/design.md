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

## 实现说明（apply 阶段）

- **laodeng 变体形态**：任务原文为「改写为 playwright-extra 插件」。实际实现为 `packages/laodeng/playwright.mjs`，导出 `laodengStealthScript` 与 `applyLaodeng(context)`，经 `context.addInitScript` 注入（即设计 API 映射表里的 `evaluateOnNewDocument → addInitScript`）。未采用 class 插件形态，原因：`automation-extra-plugin`（playwright-extra 的自定义插件基类）不在依赖树中，引入它会增加风险；而 addInitScript 是官方等价路径，功能等价且已实测生效。原 CJS 插件 `index.js` 未改动。
- **落点**：三个通用页面工具放在 `packages/utils/playwright/{block-navigation,local-storage,wait}.mjs`（无额外依赖，纯 page/context API）；Playwright 基座 `init-browser.mjs`、试点登录 `login-playwright.mjs`、人工验收入口 `run-login.mjs` 均在试点包。
- **自包含解耦（重要）**：`login-playwright.mjs` 刻意不经由 `index.mjs`（其顶层 import geek-auto 的 `index.mjs`，会拖入 Puppeteer/sqlite 链），只依赖 `init-browser` + `utils/playwright` + geek-auto 的 `runtime-file-utils.mjs`（仅依赖 `@geekgeekrun/utils`，无 sqlite） + `@geekgeekrun/utils/sleep`，因此可 `node run-login.mjs` 独立跑通。
- **发现的既有隐式依赖（不在本试点修复范围）**：`@geekgeekrun/geek-auto-start-chat-with-boss` 的 `index.mjs` import 了 `@geekgeekrun/sqlite-plugin/dist/...`，但其 `package.json` 未声明该依赖（靠宿主 app 的 node_modules 提供）。独立运行 geek-auto/index.mjs 会因此 `Cannot find package '@geekgeekrun/sqlite-plugin'`。建议全量迁移时在 geek-auto 补声明该依赖（已记入 KNOWN-ISSUES 备忘）。
- **依赖**：试点包新增 `playwright` / `playwright-extra` / `puppeteer-extra-plugin-stealth` / `@geekgeekrun/puppeteer-extra-plugin-laodeng`；Puppeteer 侧及其它包一行未动。

## 验证进展与 go/no-go（初步，待真实登录补全）

已自动化验证（本地、离线、不触达 BOSS）：
- **反检测自检双浏览器通过**（`anti-detection-selfcheck.mjs`，data: 空白页）：Chromium、Firefox 均 `navigator.webdriver` 未暴露、laodeng 的 `console.log` 经 `toString()` 仍为 `[native code]`、`Function.prototype.toString` 自身伪装到位。
- **三工具端口有单测**（17 例，mock page/context）；**基座与 laodeng 变体经真实浏览器启动验证**。

**关键结论：puppeteer-extra-plugin-stealth 无法“开箱”跨到 Firefox（重要 go/no-go 输入）。**
经真实 Firefox 登录跑测暴露两个问题：
1. stealth 注入的 Chromium 专属**启动参数**（如 `--disable-blink-features=AutomationControlled`）被 Firefox 当作 URL 打开 → **多出一个 `http://automationcontrolled` 窗口**（预期只应 1 个窗口）。
2. stealth 的 `user-agent-override` evasion 依赖 CDP，在 Firefox 抛 `Cannot read properties of undefined (reading 'userAgent')`。

据此调整基座（`init-browser.mjs`）按浏览器分流：
- **Chromium**：playwright-extra + StealthPlugin + laodeng（stealth 开箱可用，webdriver 由其隐藏）。
- **Firefox**：**原生 `playwright.firefox`**（不引入 stealth 的 Chromium 参数/evasion）+ laodeng + **手写 `navigator.webdriver` evasion**（原生引擎会把它置 true，需补隐藏）+ 原生 UA。
调整后：自检在 Chromium/Firefox 均 PASS，Firefox 不再多开窗口。

**含义**：多浏览器可行，但**并非靠同一套 stealth 直接覆盖**——Firefox 需要一套**自研 evasion**（webdriver 已补；全量迁移时还需评估 WebGL/UA/navigator 指纹等其余 Chromium-only evasion 的 Firefox 等价实现）。工作量与维护面因此高于“playwright-extra 复用 stealth 即可”的乐观假设。

**cookie 格式兼容（5.3 关键发现，已修复）：**
- Playwright `context.cookies()` 输出 `name/value/domain/path/expires/httpOnly/secure/sameSite`，**缺 `session`**；而应用 `checkCookieListFormat` 要求 `name/value/domain/path/secure/session/httpOnly` 全含。用户把原始采集 cookie 粘进登录助手即报「Cookie 格式无效 - 部分字段缺失」。
- 修复：`utils/playwright/cookie.mjs` 的 `toAppCookie` 由 `expires === -1` 推导 `session` 并补齐（其余字段保留；puppeteer `setCookie` 回注忽略多余字段，无副作用），采集处统一经 `toAppCookieList`。单测直接对拍**真实 `checkCookieListFormat` + 用户实采样本**：修复前 falsy、修复后通过。
- 迁移含义：cookie/localStorage 形态差异是真实迁移成本项，需逐字段对齐（本试点已覆盖 `session`；全量迁移时还应核对 `size`/`sameSite` 取值/`hostOnly` 等在各消费路径的需要）。

**尚未完成（需人工/真实环境，无法自动化，且与「测试不触达真实 BOSS」隔离铁律相容——属产品级人工验收）：**
- 5.1/5.2：真实 zhipin 登录采集（人工扫码 + 真实网络）在 Chromium/Firefox 各跑一次。
- 5.3：核对采集到的 cookie/localStorage 能被现有读取逻辑消费。
- 据此才能给出**最终 go/no-go**（反检测对抗真实 BOSS 是否有效、跨浏览器采集是否可用）。当前初步信号偏正面（基座/反检测装配可行），但决定性证据是真实登录。

## Go/No-Go 结论：**GO**（继续全量迁移）

试点验收全绿：Chromium 与 Firefox 均完成**真实 zhipin 登录采集**，采集凭据经补齐后被应用现有读取逻辑正常消费；反检测自检双浏览器 PASS。多浏览器（迁移的核心动机）在 Playwright 下**被证明可行**，故结论为 **GO**。

**同时量化出真实成本（全量迁移必须按此排期，勿低估）：**
1. **反检测非“一套 stealth 通吃”**：Chromium 靠 `puppeteer-extra-plugin-stealth` 开箱可用；**Firefox 需自研 evasion**（本试点已补 `navigator.webdriver`；仍需评估 UA/WebGL/navigator 指纹等 Chromium-only evasion 的 Firefox 等价实现）。这是工作量与长期维护的主要不确定项。
2. **导航编排需重写**：Puppeteer 的 `waitForNavigation` 等直译到 Playwright 会因重定向 supersede 抛 `NS_BINDING_ABORTED`；须改用 `waitForURL`/`waitForLoadState` 等惯用 API，**逐流程重写**（登录、开聊、已读不回等）。
3. **凭据形态差异**：`context.cookies()` 缺 `session` 等字段，需按各消费路径逐字段对齐（本试点已处理 `session`）。
4. **扩展跨浏览器不可用**：EditThisCookie 仅 Chromium；已证明登录采集可不依赖扩展（`context.cookies()`）。

## 全量迁移 backlog（6.2；建议各自以 `/opsx:propose` 立独立 `migrate-*` 变更逐步推进）

- **迁移前置**：补 `geek-auto-start-chat-with-boss` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（见 KNOWN-ISSUES KI-9）。
- **反检测基座收敛**：把试点的 `init-browser` / `laodeng/playwright` / `utils/playwright/*` 提为正式基座；补齐 Firefox evasion 集；沉淀跨浏览器反检测自检为常驻用例。
- **浏览器管理**：评估用 Playwright 自带 `playwright install` 替换/并存 DOWNLOAD_DEPENDENCIES 的自管浏览器下载/查找。
- **核心流程迁移**（各自重写导航编排 + 凭据/存储对齐）：登录启动器（本试点已完成 Playwright 版）→ 开聊核心（`geek-auto-start-chat-with-boss/index.mjs` 的 `initPuppeteer`/`mainLoop`）→ 已读不回提醒 → UI 各 flow（LAUNCH_BOSS_SITE 等）。
- **收尾**：移除 Puppeteer 依赖与 `patches/` 下 2 个 pnpm patch；统一 `browser-automation`/`session-login` specs（本试点为“并存”未收敛旧 requirement）。
- **回归**：每步按 `baseline.md` 复跑单测 + E2E 对照，红点逐条归因（迁移回归 vs 有意变更）。

## Open Questions

- Firefox 下 stealth 插件覆盖度是否足够（部分 stealth evasions 为 Chromium 专属）？试点需实测。
- 是否需要 WebKit？当前 Non-Goal，视多浏览器需求再定。
- 全量迁移时浏览器下载/查找改用 Playwright 自带 `playwright install` 还是保留自管？留待后续变更。
