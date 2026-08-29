## Context

动机见 `proposal.md - Why`。两处都是测试工装，不触及任何被测源码。

现状核对：

| 事实 | 位置 |
|---|---|
| 候选清单硬编码三条，缺 arm64 变体 | `e2e/fixtures/electron-app.ts` 的 `packagedExeCandidates` |
| 落空即静默回退裸 electron，后果写在配置注释里 | `playwright.config.ts` 顶部注释、`electron-app.ts` 的 `resolveLaunchTarget()` |
| 前置步骤无条件 `npx prebuild-install --force` | `scripts/rebuild-better-sqlite3-node.mjs` |
| 陈旧的 `.bin` 拷贝会劫持解析 | `node_modules/better-sqlite3/node_modules/.bin/prebuild-install`（2023 年的 `bin.js` 拷贝，`require('./rc')` 解析不到） |
| 「测试运行 MUST 不依赖网络」 | `unit-testing` 既有 requirement |

## Goals / Non-Goals

**Goals:**
- 两条命令在开箱即用的开发机上直接可跑，不需要人先知道某个环境变量。
- 失败时的第一行信息指向真正的原因。

**Non-Goals:**
- 不改任何测试用例、被测源码、CI 配置。
- 不解决「离线且 ABI 确实不匹配」——那种情况下确实需要网络，只保证错误信息说得清楚。
- 不接管 electron-builder 的产物命名（不去改 `electron-builder.yml`）。

## Decisions

### D1：产物定位用「扫描 + 探测」，不是再列一张更长的硬编码表

electron-builder 的输出目录名随 `target` 与 `arch` 变化（`mac` / `mac-arm64` / `mac-universal`、`win-unpacked` / `win-arm64-unpacked`、`linux-unpacked` / `linux-arm64-unpacked`……）。今天补上 arm64 三条，明天换个 target 又会落空。

因此改为：读 `packages/ui/dist/` 下的子目录，按当前平台的可执行文件相对路径逐个探测存在性。**列表由文件系统给出，不由代码维护。**

排序上优先与当前 `process.arch` 匹配的目录，避免机器上同时存在多份产物时挑错。

### D2：退化保留，但必须吵

硬失败看起来更干净，但 `anti-detection.spec.ts` 直接用 Playwright 自带浏览器、不经 Electron，硬失败会连带毁掉它。

所以保留退化路径，代价是它必须**足够吵**：多行醒目告警，明说「主窗口很可能不出现、依赖窗口的用例会逐个 60s 超时」，并给出两条补救。静默才是真正的问题——它让 43 次超时看起来像是应用坏了。

### D3：ABI 前置步骤先探测再决定，且探针必须真的构造一个库

放在**子进程**而不是当前进程：加载原生模块会污染当前进程，且失败时抛的是不可恢复的错误；子进程退出码是干净的布尔信号，stderr 还能拿来解析两个 ABI 版本号。

**实施中发现的一个陷阱**：`require('better-sqlite3')` **不是**有效的 ABI 探针。better-sqlite3 的原生绑定是在 `new Database()` 里才 dlopen 的，只 `require` 不触发加载——ABI 不匹配时它照样成功返回。本次实施前用它探过一次，得到「node ABI ✓」的结论，而同一时刻 vitest 正因 `NODE_MODULE_VERSION 140 vs 115` 全红。

因此探针是 `new (require(<绝对路径>))(':memory:')`：走的正是测试运行时的同一条加载路径，不存在「探针过了但测试加载失败」的间隙。

这条同时解决了两件事：常见情形不再触网（满足 `unit-testing` 既有的「不依赖网络」），以及重复运行 `pnpm test:unit` 时不再每次都白下一遍。

### D4：以 `createRequire` 解析真实入口，绕开 `.bin`

`npx prebuild-install` 的解析结果取决于 cwd 下的 `node_modules/.bin`，而那里可能躺着一份损坏的拷贝（本仓库就有）。改为 `createRequire(...).resolve('prebuild-install/package.json')` 定位包目录、读其 `bin` 字段拿到真实入口，再用当前 `process.execPath` 执行。

好处不只是绕开损坏副本：它还保证重建用的是**当前这个 Node**，而不是 `npx` 可能挑中的另一个版本——ABI 是跟 Node 版本走的，挑错版本会重建出同样不能用的二进制。

## Risks / Trade-offs

- **[扫描漏掉某种产物布局]** → 探测的是「可执行文件是否存在」而非目录名匹配，只要 electron-builder 的产物结构不变（`<dir>/<AppName>.app/Contents/MacOS/<AppName>` 等）就成立。显式覆盖入口 `GGR_E2E_APP_PATH` 保留为兜底。
- **[同时存在多份产物挑错]** → 按 `process.arch` 优先排序；仍挑错时可用显式覆盖入口。
- **[探测子进程本身的开销]** → 一次进程启动，毫秒级，且只在每次 `test:unit` 前发生一次。
- **[探测通过但实际仍不可用]** → 由 D3 的「真的构造一个内存库」保证：探针走的正是测试运行时的加载路径。**这条不是理论风险**——用 `require` 当探针的版本确实会给出错误结论，实施中已经踩到。
