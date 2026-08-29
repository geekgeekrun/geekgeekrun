## Why

两条测试命令在本仓库当前的开发机上都跑不起来，且两处都不是「环境没配好」，而是工装本身写死了不成立的假设：

1. **`pnpm test:e2e` 在 Apple Silicon 上必然全军覆没。** `e2e/fixtures/electron-app.ts` 的打包产物候选清单只有 `dist/win-unpacked/` / `dist/mac/` / `dist/linux-unpacked/` 三条，而 electron-builder 在 arm64 上产出的是 `dist/mac-arm64/`。三条都不命中就**静默回退**到裸 electron，而 `playwright.config.ts` 自己的注释写明了那条路径的后果：守护进程自拉起只在打包可执行文件下成立，裸 electron 下主窗口永不创建 → **每个用例卡满 60s 超时**。43 个用例就是 43 分钟，最后全红，而报错信息里没有一个字提到真正的原因。

2. **`pnpm test:unit` 在离线时必然失败，即使根本不需要联网。** 前置步骤 `rebuild:better-sqlite3:node` 无条件跑 `prebuild-install --force` 重新下载预编译产物——哪怕当前 ABI 已经是对的。而 `unit-testing` 的 requirement 白纸黑字写着「测试运行 MUST 不依赖网络」，所以这不只是不方便，是实现与自己的 spec 相矛盾。

   该步骤还有第二个坑：它以 `npx prebuild-install` 在 `better-sqlite3` 目录下执行，于是会优先命中 `node_modules/better-sqlite3/node_modules/.bin/prebuild-install`。本仓库里那个文件是一份 2023 年的 `bin.js` **拷贝**（不是软链），它的 `require('./rc')` 在 `.bin` 目录下解析不到，整个步骤直接以 `MODULE_NOT_FOUND` 崩掉——报错栈里同样看不出真正原因。

两条的共同点是**静默地走上错误的路**：一个静默退化、一个静默重下。失败时给出的信息都指向错误的方向，这比直接失败更贵。

## What Changes

- **E2E 打包产物定位改为按平台扫描**：不再硬编码三条路径，而是在 `packages/ui/dist/` 下按当前平台查找可执行文件（覆盖 `mac` / `mac-arm64` / `mac-universal`、`win-unpacked` / `win-arm64-unpacked`、`linux-unpacked` / `linux-arm64-unpacked` 等 electron-builder 的实际命名）。`GGR_E2E_APP_PATH` 保留为显式覆盖。
- **退化时必须显著告警**：找不到打包产物而回退到裸 electron 时，MUST 打印醒目警告，说明「主窗口很可能永不出现、用例会逐个超时」以及补救办法（先 `build:unpack`，或设 `GGR_E2E_APP_PATH`）。**保留**回退而不是硬失败——`anti-detection.spec.ts` 直接使用 Playwright 自带浏览器，不经 Electron，仍然能跑。
- **ABI 前置步骤改为「先探测、再决定」**：先在当前 Node 下尝试加载 `better-sqlite3`，能加载就直接跳过重建。只有确实不匹配时才去下载。这让「ABI 本来就对」的常见情形完全不需要网络。
- **修掉 `prebuild-install` 的解析**：以 `createRequire` 解析出真实的包入口再用 `node` 执行，绕开可能存在的陈旧 `.bin` 拷贝。
- **下载失败时给出可执行的错误信息**：说明当前 ABI 与期望 ABI、以及「联网重试」或「先跑一次 UI 构建切到 Electron ABI」这两条出路，而不是抛一段 `MODULE_NOT_FOUND` 栈。
- **顺带**：`e2e-testing` 与 `unit-testing` 两个主 spec 的 `## Purpose` 还是归档时留下的 `TBD ... Update Purpose after archive` 占位符，一并补写。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `e2e-testing`: 「Playwright + Electron 端到端测试框架」requirement 补充启动目标的定位契约——SHALL 按平台自动定位打包产物且 MUST NOT 假定与架构无关的目录名；无法定位而退化时 MUST 显著告警。
- `unit-testing`: 新增一条 requirement，约束原生模块 ABI 前置步骤——SHALL 先探测再决定、当前 ABI 已可用时 MUST NOT 触网，失败时 MUST 给出可执行的补救信息。这条使实现与该 capability 既有的「测试运行 MUST 不依赖网络」自洽。

## Impact

- **改动**：`e2e/fixtures/electron-app.ts`（产物定位 + 告警）、`scripts/rebuild-better-sqlite3-node.mjs`（探测短路 + 解析修复 + 错误信息）。
- **不改**：任何测试用例、任何被测源码、任何 CI 配置。
- **验证**：本机（Apple Silicon）**不设 `GGR_E2E_APP_PATH`** 直接跑 `pnpm test:e2e` 应当 43/43 通过；`pnpm test:unit` 在 ABI 已正确时应当**离线**跑通。
- **风险**：低。两处都是工装，且都有明确的「跑一次就知道」的验收方式。唯一需要留意的是产物目录名的覆盖面——electron-builder 的命名随 `target`/`arch` 变化，因此实现按「扫描 + 探测」而非「再列一张更长的硬编码表」。
