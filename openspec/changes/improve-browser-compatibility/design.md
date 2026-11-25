## Context

- 浏览器查找目前只存在于 Electron 主进程：`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts`。顺序为「记录 → CfT 缓存 → `find-chrome-bin`」，`find-chrome-bin` 只认官方 Chrome。子进程（登录、逛站、催单、自动开聊）通过 `~/.geekgeekrun/storage/last-used-browser-record` 取路径。
- Playwright 基座 `packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs` 已有 `chromium` 与 `firefox` 分支，但三个 Playwright flow 全部硬编码 `browserType: 'chromium'`；WebKit 分支不存在。
- 自动开聊核心已由 `migrate-auto-chat-to-playwright` 迁到 Playwright 基座，但仍固定 Chromium；它与其它 Playwright flow 共用同一份浏览器记录，这决定了记录模型必须能区分「谁在用」。
- 打包产物内没有 Playwright 自带浏览器（Chromium 一直复用系统浏览器）；`playwright` 是从 `@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension` 传递进来的运行时依赖，CLI 是否随包可执行尚未验证。
- 浏览器下载器 `@puppeteer/browsers` 只做二进制安装与路径计算，不启动浏览器，与自动化引擎解耦；现有 Chrome for Testing 下载路径保留不动。
- 反检测插件并非都能平移到 Playwright：stealth 经 `playwright-extra` 只对 Chromium 生效；laodeng 有 `playwright.mjs` 适配器；anonymize-ua 没有适配，Playwright 侧用原生 `userAgent`。
- Windows 是主要开发/使用平台；macOS、Linux 仅保留现有查找顺序。测试不得触达真实 BOSS 站点、不读写用户真实 `~/.geekgeekrun`。

## Goals / Non-Goals

**Goals:**

- 把浏览器解析做成一个**数据驱动、可单测**的流水线：浏览器清单一处维护，新增浏览器只加一条登记。
- 让「Playwright flow 用哪个引擎」与「自动开聊固定用哪个 Chromium」成为两条互不干扰的解析路径。
- Firefox/WebKit 的缺失构建可被发现、下载、重试，且不把上百 MB 的浏览器塞进安装包。
- 版本门槛、降级标记、探测失败都表现为**可解释的结果**，而不是静默选错浏览器。

**Non-Goals:**

- 不改变自动开聊固定 Chromium 的约束（其 Playwright 迁移已由 `migrate-auto-chat-to-playwright` 完成）。
- 不支持系统 Safari、系统 Firefox（技术上不可行，不是暂缓）。
- 不在 macOS/Linux 上做国产浏览器路径探测。
- 不为 Firefox/WebKit 复刻 stealth 的 Chromium 专属 evasion。
- 不替换或移除现有 `@puppeteer/browsers` 下载器。

## Decisions

### D1：五级流水线 + 数据驱动浏览器登记表

新增 `browser-lookup/` 模块，核心是一张登记表：

```ts
interface BrowserCandidate {
  id: string                 // 'chrome' | 'edge' | 'opera' | 'yandex' | '360se' | '360chromex' | 'quark'
  displayName: string
  engine: 'chromium'
  tier: 'verified' | 'degraded'
  minVersion: string         // 产品版本门槛，逐段数值比较
  exeName: string
  userPaths: (env) => string[]      // %LOCALAPPDATA% / %APPDATA% 优先
  systemPaths: (env) => string[]    // %ProgramFiles% / %ProgramFiles(x86)%
  registryKeys: string[]            // App Paths 的子键名
}
```

解析顺序固定为：运行时目录 → 已验证清单（按 Chrome、Edge、Opera、Yandex 顺序）→ `find-chrome-bin` → 降级清单（360 安全、360 极速 X、夸克）→ `null`。每一级返回统一的 `ResolvedBrowser`：

```ts
interface ResolvedBrowser {
  engine: 'chromium' | 'firefox' | 'webkit'
  executablePath: string
  displayName: string
  version?: string
  tier: 'verified' | 'degraded' | 'managed' | 'user-specified'
}
```

**为什么不用 `find-chrome-bin` 扩展**：它只覆盖 Chrome/Chromium，且带第三方补丁；把 Opera/Yandex/国产浏览器塞进去等于维护一个 fork。保留它作为第三级兜底，职责边界清晰。

### D2：版本探测 = 一次批量 PowerShell + 注册表 App Paths

候选路径先由登记表枚举（用户级在前、系统级在后），再用一次 `powershell.exe -NoProfile -NonInteractive` 调用读取全部候选的 `VersionInfo.ProductVersion`：候选 JSON 经环境变量传入，脚本输出 `path\0version` 行，Node 侧组装映射。整次探测设 5 秒超时。

- **为什么不逐个 spawn**：8~12 个候选逐个起 PowerShell 会让启动多花数秒；一次批量把开销压到一次进程启动。
- **为什么不用 PE 解析库**：需要引入并维护一个新依赖，收益仅是省一次 PowerShell；而 PowerShell 在 Windows 上是系统自带。
- **为什么不读注册表 `DisplayVersion`**：便携版/国产浏览器经常不写或写错，PE 资源才是可执行文件自身的版本。
- 注册表 `App Paths`（HKLM/HKCU × 32/64 位）只作为**补充候选**，用于非标准安装目录；读取失败不影响其它候选。
- 路径一律经环境变量传入，不做字符串拼接，避免引号/空格/注入问题。
- 版本不可读 → 该候选记为不可用并继续；整次探测失败 → 跳过第 2/4 级，继续第 3 级。

### D3：记录升级为 v3，但「引擎偏好」单独存放

`last-used-browser-record` 改为 5 行：

```
<executablePath>
<displayName>
3
<engine>
<compatibility>
```

读取校验：文件存在、路径存在、记录版本 ≥ 3、引擎在枚举内；任一不满足即删除记录并继续后续级别。

单独的引擎偏好放在 `~/.geekgeekrun/storage/playwright-browser-engine`（单行 `chromium|firefox|webkit`），由浏览器助手写入。**不放进记录**，因为自动开聊与 Playwright flow 需要两个不同的答案：

- `resolveChromiumBrowser()`：自动开聊（迁移后仍固定 Chromium）及其它只接受 Chromium 的调用方使用。只接受 `engine === 'chromium'` 的记录；否则重新走 Chromium 五级查找。永远不会返回 Firefox/WebKit。
- `resolvePlaywrightBrowser()`：登录、逛站、催单使用。先读引擎偏好：
  - `chromium` → 委托 `resolveChromiumBrowser()`；
  - `firefox` / `webkit` → 计算 Playwright 自管构建路径；缺失返回 `{ needsDownload: true }`，由调用方拉起下载。

**为什么不把偏好合进记录**：单条记录无法同时表达「Chromium 主浏览器」和「Playwright 想用 Firefox」。合并后自动开聊会读到 Firefox 记录，与它固定 Chromium 的约束冲突。

### D4：Playwright 浏览器按需下载，不随包分发

- 安装目录：`~/.geekgeekrun/browser/playwright`，通过 `PLAYWRIGHT_BROWSERS_PATH` 注入主进程与全部子进程。
- 下载方式：以 `ELECTRON_RUN_AS_NODE=1` 派生 Electron 执行 Playwright CLI（`playwright/cli.js install firefox|webkit`）。CLI 与 lib 版本天然一致，避免依赖 Playwright 内部 registry API。
- 进度：解析 CLI stderr 的百分比驱动现有下载进度窗口；解析不到时降级为不确定进度。取消 = 杀掉子进程并清理本次未完成的目录；失败 = 保留错误信息并允许重试。
- 镜像：默认官方源；`PLAYWRIGHT_DOWNLOAD_HOST` 可指向 `registry.npmmirror.com` 等镜像，沿用 Chrome 下载的国内网络假设。
- 打包：electron-builder 需把 `playwright/cli.js` 与 `playwright-core` 相关文件加入 `asarUnpack`，否则子进程无法从 asar 执行。**这是本变更唯一需要 `build:unpack` 实测的前置**。
- 备选方案（若 CLI 在打包产物中确实不可用）：改用 `playwright-core` 的 registry 模块编程式安装；接口非公开，需锁版本并在升级时回归。

### D5：`initBrowser` 增加 WebKit 分支

- `browserType: 'chromium' | 'firefox' | 'webkit'`。
- WebKit 复用 Firefox 的装配：原生 `playwright.webkit` + laodeng + `hideWebdriverScript`，不注入 stealth 的 Chromium 参数。
- 扩展仍只在 Chromium 生效；Firefox/WebKit 直接忽略 `enableExtensions`。
- 对自管引擎，调用方传入 `executablePath = firefox.executablePath()` / `webkit.executablePath()`（受 `PLAYWRIGHT_BROWSERS_PATH` 影响），保持「显式路径」契约，也让记录可校验。
- 未知引擎抛错，不静默回落。

### D6：flow 侧只换解析入口，不复制逻辑

- `LAUNCH_BOSS_SITE`、登录启动器、`READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap` 改用 `resolvePlaywrightBrowser()`，把 `{ engine, executablePath }` 同时传给 `initBrowser` 与记录。
- `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 改用 `resolveChromiumBrowser()`，继续设 `PUPPETEER_EXECUTABLE_PATH`。
- 登录子进程自行读记录/偏好解析同一规格，不依赖父进程环境变量。

### D7：浏览器助手展示「结果」，而不只是输入框

助手新增一块检测结果区（名称、版本、等级、警告）与引擎选择区（Chromium/Firefox/WebKit + 平台可用性 + 安装状态）。保存时一次写入记录与引擎偏好；「自动检测」默认按当前引擎偏好执行，未选择时按 Chromium 五级查找。

### D8：保留现有下载器，插件复用按引擎划边界

- `@puppeteer/browsers` 继续负责 Chrome for Testing 的安装、卸载与路径计算（`computeExecutablePath`），本变更不替换、不改名；它不启动浏览器，与自动化引擎没有耦合。
- Playwright 自管 Firefox/WebKit 的下载走另一条分支（D4），二者共用下载进度窗口的交互形态，但底层命令不同。
- 反检测复用按引擎划边界：Chromium = stealth + laodeng（`playwright-extra`）；Firefox/WebKit = laodeng + 自研 evasion；anonymize-ua 已随自动开聊迁移退役，UA 由 Playwright 原生 `newContext({ userAgent })` 控制。
- **备选方案**：把 `@puppeteer/browsers` 换成 Playwright 的下载器——否决。它只做二进制管理，换掉没有收益，还会丢掉现有的国内镜像与进度/看门狗链路。

## Risks / Trade-offs

- **与 `migrate-auto-chat-to-playwright` 的 delta 冲突** → 两者都 MODIFY `browser-automation` 的「Playwright 浏览器基座」；该变更归档后必须重取主 spec 并 rebase 本变更的 delta，scenario 名字逐字保留。
- **国产浏览器安装路径/注册表写法不统一** → 候选表 + 注册表补充 + 版本门槛；未命中只是回落下一级，不会选错。落地前需在真实 Windows 环境核对 360/夸克的路径（见 Open Questions）。
- **PowerShell 被组策略禁用或超时** → 5 秒超时并跳过 2/4 级，仍有 CfT 缓存与 `find-chrome-bin` 可用；日志给出原因。
- **打包后 Playwright CLI 不可执行** → `asarUnpack` + `build:unpack` 实测；失败时提供明确文案而不是让用户卡在「正在下载」。
- **Firefox/WebKit 反检测未在 BOSS 上长期验证** → 自检只证明 webdriver/toString 两项；界面对非 Chromium 引擎标注「实验性」，不作为默认引擎。
- **下载体积与网络**（Firefox ≈ 90MB、WebKit ≈ 80MB）→ 进度、取消、重试、镜像；安装包不增大。
- **旧记录失效导致一次重新探测** → 自动重查并重新落盘；全部落空时助手自动打开，不丢用户配置。
- **门槛随浏览器升级而过期** → 门槛是「等于或高于」，浏览器自动升级只会更容易命中；降级清单仅作最后兜底。

## Migration Plan

0. 等 `migrate-auto-chat-to-playwright` 归档后，重取 `browser-automation` 主 spec 并 rebase 本变更的 delta（该变更已把自动开聊迁入基座并移除 Puppeteer requirement）。
1. 合入提案/规格。
2. 先落查找流水线与版本探测（Windows 行为变化），记录升级 v3；旧记录自动失效重查。
3. 再落引擎偏好、`resolveChromiumBrowser` / `resolvePlaywrightBrowser` 与三个 flow 的接入。
4. 最后落 Playwright 自管浏览器下载与助手 UI；下载能力独立，未完成时 Chromium 路径不受影响。
5. 回滚：查找流水线可按级关闭（第 2/4 级 feature 常量）；记录读回 v2 会失效重建；引擎偏好删除即回到 Chromium。

## Resolved Questions

- 2026-11-26 测试机 实机：Opera 140 / Yandex 26.11 / 360 安全 16.1.2552.64 / 360 极速 X 23.1.1312.64 / 夸克 7.5.2.1067 均命中登记路径与 App Paths，`findUsableWindowsBrowsers` 返回 7/7，无需修正登记表。
- 打包产物中 Playwright CLI 已验证：`asarUnpack` 后 `app.asar.unpacked/node_modules/playwright/cli.js` 可执行，`install --dry-run` 正常（第 4 步）。
