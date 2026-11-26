## Context

- 浏览器查找目前只存在于 Electron 主进程：`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable/index.ts`。顺序为「记录 → CfT 缓存 → `find-chrome-bin`」，`find-chrome-bin` 只认官方 Chrome。
- Playwright 基座只用于 Chromium：登录、手动逛站、已读不回催单与自动开聊核心（已由 `migrate-auto-chat-to-playwright` 迁入）都以 `browserType: 'chromium'` 启动，使用用户已装 Chromium 浏览器或程序自管缓存。
- Playwright **无法驱动系统安装的 Firefox**（官方构建缺少 Juggler 自动化层，必须使用 Playwright 自管构建），也不支持系统 Safari。因此产品决定**只支持 Chromium**，不再引入 Firefox/WebKit 引擎选择或自管浏览器下载。
- 浏览器下载器 `@puppeteer/browsers` 只做二进制安装与路径计算，不启动浏览器；现有 Chrome for Testing 下载路径保留。
- Windows 是主要开发/使用平台；macOS、Linux 仅保留现有查找顺序。测试不得触达真实 BOSS 站点、不读写用户真实 `~/.geekgeekrun`。

## Goals / Non-Goals

**Goals:**

- 把 Chromium 浏览器解析做成一个**数据驱动、可单测**的流水线：浏览器清单一处维护，新增 Chromium 浏览器只加一条登记。
- 版本门槛、降级标记、探测失败都表现为**可解释的结果**，而不是静默选错浏览器。
- 浏览器助手把检测结果（名称、版本、兼容等级）和降级警告展示给用户。

**Non-Goals:**

- 不支持 Firefox、WebKit、Safari 等非 Chromium 引擎。
- 不提供 Playwright 自管浏览器下载，也不引入引擎偏好。
- 不在 macOS/Linux 上做国产浏览器路径探测。
- 不迁移自动开聊核心（已由独立变更完成）。
- 不替换或移除现有 `@puppeteer/browsers` 下载器。

## Decisions

### D1：五级流水线 + 数据驱动 Chromium 登记表

新增 `browser-lookup/` 模块，核心是一张 Chromium 登记表：

```ts
interface BrowserCandidate {
  id: string                 // 'chrome' | 'edge' | 'opera' | 'yandex' | '360se' | '360chromex' | 'quark'
  displayName: string
  engine: 'chromium'
  tier: 'verified' | 'degraded'
  minVersion: string         // 产品版本门槛，逐段数值比较
  exeName: string
  registryKeys: string[]
  userPaths: (env) => string[]
  systemPaths: (env) => string[]
}
```

解析顺序固定为：运行时记录/缓存 → 已验证清单（Chrome、Edge、Opera、Yandex）→ `find-chrome-bin` → 降级清单（360 安全、360 极速 X、夸克）→ `null`。每一级返回统一的 `BrowserInfo`（路径、显示名、引擎、兼容等级）。

**为什么不用 `find-chrome-bin` 扩展**：它只覆盖 Chrome/Chromium 且带第三方补丁；把 Opera/Yandex/国产浏览器塞进去等于维护一个 fork。保留它作为第三级兜底。

### D2：版本探测 = 一次批量 PowerShell + 注册表 App Paths

候选路径先由登记表枚举（用户级在前、系统级在后），再用一次 `powershell.exe -NoProfile -NonInteractive` 调用读取全部候选的 `VersionInfo.ProductVersion`：候选 JSON 经环境变量传入，脚本输出 JSON，5 秒超时。注册表 `App Paths`（HKLM/HKCU × 32/64 位）作为**补充候选**。

- **为什么不逐个 spawn**：多个候选逐个起 PowerShell 会让启动多花数秒；一次批量把开销压到一次进程启动。
- **为什么不用 PE 解析库**：需要引入并维护新依赖；PowerShell 在 Windows 上系统自带。
- **为什么不读注册表 `DisplayVersion`**：便携版/国产浏览器经常不写或写错，PE 资源才是可执行文件自身的版本。
- 路径一律经环境变量传入，不做字符串拼接；候选路径全部由 `LOCALAPPDATA` / `APPDATA` / `ProgramFiles` / `ProgramFiles(x86)` 推导，不写死用户名或盘符。
- 版本不可读 → 该候选记为不可用并继续；整次探测失败 → 跳过第 2/4 级，继续第 3 级。

### D3：记录升级为 v3，但不引入引擎偏好

`last-used-browser-record` 改为 5 行：

```
<executablePath>
<displayName>
3
chromium
<verified | degraded | managed | user-specified>
```

读取校验：文件存在、路径存在、记录版本 ≥ 3、引擎字段为 `chromium`；任一不满足即删除记录并继续后续级别。

**为什么不引入引擎偏好**：产品只支持 Chromium；所有 Playwright flow 与自动开聊都使用同一个 Chromium 解析结果，不需要第二个「引擎」维度。非 Chromium 引擎支持已明确放弃。

### D4：保留现有下载器

`@puppeteer/browsers` 继续负责 Chrome for Testing 的安装、卸载与路径计算（`computeExecutablePath`），本变更不替换、不改名；它不启动浏览器，与自动化引擎没有耦合。备选方案「换成 Playwright 的下载器」已否决：没有收益，还会丢掉现有国内镜像与进度/看门狗链路。

### D5：浏览器助手展示「结果」，只保留 Chromium

助手新增检测结果区（名称、版本、兼容等级与降级警告），不提供 Firefox/WebKit 引擎选择或下载按钮。FAQ 明确说明本程序仅支持 Chromium 内核浏览器，非 Chromium 浏览器无法使用。

### D6：flow 侧统一使用 Chromium 解析入口

- 登录、`LAUNCH_BOSS_SITE`、`READ_NO_REPLY_AUTO_REMINDER_MAIN`、自动开聊都使用 `resolveChromiumBrowser()`（或兼容包装 `getAnyAvailablePuppeteerExecutable()`）。
- 启动浏览器时 `initBrowser({ browserType: 'chromium', executablePath })`，不传引擎偏好。
- 记录由解析器落盘；子进程自行读取记录，不依赖父进程环境变量。

### D7：360 安全浏览器使用端口 CDP 回退

`360se.exe` 的根执行文件是启动器，Playwright 默认的 `--remote-debugging-pipe` 启动会超时；实测它以 `--remote-debugging-port` 启动后，`/json/version` 返回 `Chrome/132.0.6834.83`，`chromium.connectOverCDP` 可以正常打开页面，且 `navigator.webdriver` 为 false。因此基座只对 `360se.exe` / `360se6.exe` 走端口回退：临时 `user-data-dir` + 随机空闲端口启动，轮询 `/json/version` 后 `connectOverCDP`，并在断开时清理进程与临时目录。其它 Chromium 浏览器继续使用 pipe；回退失败按浏览器启动失败处理。

## Risks / Trade-offs

- **国产浏览器安装路径/注册表写法不统一** → 候选表 + 注册表补充 + 版本门槛；未命中只是回落下一级，不会选错。2026-11-26 测试机实机已核对 7 种浏览器路径；后续 Opera 被卸载，当前 6 种仍全部命中。
- **PowerShell 被组策略禁用或超时** → 5 秒超时并跳过 2/4 级，仍有 CfT 缓存与 `find-chrome-bin` 可用；日志给出原因。
- **旧记录失效导致一次重新探测** → 自动重查并重新落盘；全部落空时助手自动打开，不丢用户配置。
- **降级浏览器实际启动** → 2026-11-26 测试机已装 6 种逐个实际启动（Chrome / Edge / Yandex / 360 极速 X / 夸克走 pipe，360 安全浏览器走端口回退），全部能打开页面；Opera 当前未安装，未在本次矩阵中实跑。

## Migration Plan

1. 合入收窄后的提案/规格。
2. 落查找流水线与版本探测（Windows 行为变化），记录升级 v3；旧记录自动失效重查。
3. 浏览器助手展示检测结果与降级警告；移除引擎选择/下载入口。
4. 回归单测、类型检查与助手 E2E。
5. 回滚：查找流水线可按级关闭（第 2/4 级 feature 常量）；记录读回 v2 会失效重建。

## Resolved Questions

- 2026-11-26 测试机实机：Chrome / Edge / Opera / Yandex / 360 安全 / 360 极速 X / 夸克共 7 种全部命中登记路径与 App Paths，`findUsableWindowsBrowsers` 返回 7/7；随后 Opera 被卸载，其余 6 种仍命中。
- 打包产物中 Playwright CLI 的验证已随非 Chromium 支持一并移除；Chrome for Testing 仍由 `@puppeteer/browsers` 下载。
