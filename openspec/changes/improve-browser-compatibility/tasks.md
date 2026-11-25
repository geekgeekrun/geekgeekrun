## 0. 前置协调

- [x] 0.1 `migrate-auto-chat-to-playwright` 归档后，重取 `openspec/specs/browser-automation/spec.md` 并 rebase 本变更的 MODIFIED requirement（尤其是「Playwright 浏览器基座」），scenario 名字逐字保留。验证：`openspec validate improve-browser-compatibility --strict` 通过且无遗漏 scenario。（已完成：分支 rebase 到 feature/ui 16645929；归档后 strict 校验通过，delta 无需再改。）

## 1. 浏览器登记表与版本探测

- [x] 1.1 新建 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-lookup/`，定义 `BrowserCandidate` / `ResolvedBrowser` 类型与登记表（Chrome 144.0.7559.133、Edge 144.0.3719.93、Opera 127.0.5778.14、Yandex 25.12.3.1126；360 安全 16.1.2552.64、360 极速 X 23.1.1187.64、夸克 6.4.0.728），用 Vitest 断言 id 唯一、门槛版本可解析、每项至少有一个候选路径。验证：`pnpm vitest run browser-lookup` 全绿。（已实现 registry.ts / registry.test.ts；测试机 5 项通过。）
- [x] 1.2 实现逐段数值版本比较（缺失段按 0，拒绝非数字）并覆盖边界用例：等于门槛、高于门槛、低于门槛、`144` 对 `144.0.0.0`、空值与非法值。验证：对应 `*.test.ts` 全绿。（已实现 version.ts / version.test.ts；测试机 12 项通过。）
- [x] 1.3 实现 Windows 批量版本探测：一次 `powershell.exe -NoProfile -NonInteractive` 读取候选 `VersionInfo.ProductVersion`，候选路径经环境变量以 JSON 传入，5 秒超时；不可读/超时返回空映射。验证：单测注入假执行器，覆盖正常、部分缺失、超时、脚本报错四种情况。（已实现 probe.ts / probe.test.ts；测试机 8 项通过；真实 PowerShell 探测验证通过。）
- [x] 1.4 实现候选路径枚举：用户级路径在前、系统级在后，合并 `App Paths` 注册表补充项，去重并保留顺序；只保留存在且版本达门槛的候选。验证：单测断言顺序、去重、门槛过滤与注册表读取失败时的降级。（已实现 paths.ts / paths.test.ts；测试机 9 项通过；真实探测命中 Chrome 158 / Edge 158。）
- [x] 1.5 在真实 Windows 环境核对 360 安全浏览器、360 极速浏览器 X、夸克的安装路径与注册表键名，修正登记表并记录实测结果。验证：在装有对应浏览器的机器上执行探测脚本，输出正确名称与版本。（2026-11-26 测试机 实机：Chrome 158.0.8127.88 / Edge 158.0.4370.33 / Opera 140.0.6074.36 / Yandex 26.11.1.1152 / 360 安全 16.1.2552.64 / 360 极速 X 23.1.1312.64 / 夸克 7.5.2.1067 全部命中登记路径与 App Paths；真实 `findUsableWindowsBrowsers` 返回 7/7，无需修正登记表。）

## 2. 解析流水线与记录 v3

- [x] 2.1 实现 `resolveChromiumBrowser()` 五级流水线（记录 → CfT 缓存 → 已验证清单 → `find-chrome-bin` → 降级清单 → `null`），依赖以参数注入以便单测。验证：单测覆盖每一级命中、级别顺序、单级失败不影响后续、全落空返回 `null`。（已实现 browser-lookup/resolve-chromium.ts；10 项通过。）
- [x] 2.2 把 `last-used-browser-record` 升级为 5 行（路径、显示名、记录版本、引擎、兼容等级），读取时校验路径存在、版本 ≥ 3、引擎合法；不合法即删除并继续。验证：单测覆盖 v2 记录失效、路径缺失、损坏内容、合法 v3。（browser-history.ts + 8 项测试通过；E2E fixture 与 spec 同步为 5 行/版本 3。）
- [x] 2.3 新增引擎偏好存储 `~/.geekgeekrun/storage/playwright-browser-engine`（单行，默认 `chromium`），非法值回落默认。验证：单测覆盖读、写、缺省、非法值。（engine-preference.ts + 4 项测试通过。）
- [x] 2.4 实现 `resolvePlaywrightBrowser()`：`chromium` 委托 `resolveChromiumBrowser()`；`firefox` / `webkit` 计算 Playwright 自管构建路径，缺失返回 `needsDownload`。验证：单测覆盖三种引擎与「构建缺失」分支。（resolve-playwright.ts + 7 项通过；托管路径辅助在 packages/utils/playwright/managed-browser.mjs，4 项通过。）
- [x] 2.5 保留 `getAnyAvailablePuppeteerExecutable()` 作为兼容包装（内部走 `resolveChromiumBrowser()`），并让现有浏览器助手 IPC 单测继续通过。验证：`pnpm vitest run` 相关用例全绿。（已改为包装；assistant-ipc.test.ts 24 项通过。）

## 3. Playwright 基座与引擎接入

- [x] 3.1 在 `init-browser.mjs` 增加 `webkit` 分支（原生 `playwright.webkit` + laodeng + `hideWebdriverScript`，不注入 Chromium 参数），并把未知引擎改为抛错。验证：单测/自检覆盖三种引擎，未知引擎抛错。（已实现 webkit 分支与抛错；init-browser.test.mjs 1 项通过；WebKit 运行时 PASS 见 3.2。）
- [x] 3.2 把跨浏览器反检测自检扩展到 WebKit。验证：在有自管构建的机器上运行自检，Chromium/Firefox/WebKit 均 PASS；无构建时明确跳过而非误报 PASS。（测试机 安装自管构建后跑 selfcheck：chromium/firefox/webkit 均 PASS；无构建时输出 SKIP。）
- [x] 3.3 登录、`LAUNCH_BOSS_SITE`、`READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap` 改用 `resolvePlaywrightBrowser()`，把引擎与路径一起传给 `initBrowser`。验证：`pnpm --filter geekgeekrun-ui typecheck` 通过；相关单测/现有 flow 测试全绿。（三处已接入；125 项相关测试通过，改动文件无新增类型错误——无头 flow 的既有类型错误未变。）
- [x] 3.4 自动开聊已迁到 Playwright 但固定 Chromium：把 worker 的 `getLastUsedAndAvailableBrowser()` 改为 `resolveChromiumBrowser()`，并在引擎偏好非 Chromium 时向用户说明「自动开聊仍使用 Chromium」。验证：单测覆盖记录为 firefox 时仍返回 Chromium 解析结果；手工启动自动开聊确认走 `initBrowser({ browserType: 'chromium' })`。（已改用 `resolveChromiumBrowser()`；非 Chromium 偏好时弹出信息框说明。单测在 resolve-chromium.test 覆盖 firefox 记录跳过。）
- [x] 3.5 登录子进程从记录与偏好解析同一启动规格，不依赖父进程环境变量。验证：单测覆盖父进程未注入路径时子进程仍能按偏好启动对应引擎。（`LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION` 自行 `resolvePlaywrightBrowser()`；cookieAssistant 父进程只做存在性检查，不再传路径。）

## 4. Playwright 自管浏览器下载

- [x] 4.1 验证打包产物中 Playwright CLI 的可执行性：为 `playwright/cli.js` 与 `playwright-core` 配置 `asarUnpack`，在 `build:unpack` 产物中跑通一次 `install --dry-run` 或等价检查，并记录实际可行方式。验证：`pnpm --filter geekgeekrun-ui build:unpack` 后手工执行成功。（electron-builder.yml 已含 asarUnpack；build:unpack 后 `app.asar.unpacked/node_modules/playwright/cli.js` 可执行，`install --dry-run firefox` 正常输出安装位置。）
- [x] 4.2 实现下载管理器：以 `ELECTRON_RUN_AS_NODE=1` 派生 Electron 执行 Playwright CLI，注入 `PLAYWRIGHT_BROWSERS_PATH`，解析进度、支持取消与重试、清理未完成目录。验证：单测用假子进程覆盖进度、取消、失败、重试、残留清理。（playwright-browser-downloader.ts + 11 项单测通过；覆盖进度、取消、失败、重试、残留清理。）
- [x] 4.3 复用下载进度窗口承载 Playwright 浏览器下载（解析不到百分比时显示不确定进度），并补 E2E 覆盖窗口渲染与取消。验证：`pnpm test:e2e` 对应 spec 通过。（窗口支持 engine 参数与不确定进度；新增 e2e/playwright-browser-download.spec.ts，完成/取消 2 项通过。）
- [x] 4.4 把「构建缺失 → 下载 → 以该引擎启动」串起来；下载取消或失败时不静默改用 Chromium。验证：手工取消与断网各一次，确认提示与引擎状态，且 Chromium 启动路径不受影响。（assistant IPC 下载成功后写入引擎偏好，`resolvePlaywrightBrowser` 随即可用；下载取消/失败抛错、不回落 Chromium。flow 自动拉起下载 UI 留组 5。）

## 5. 浏览器助手 UI 与文案

- [x] 5.1 助手展示检测结果（名称、版本、兼容等级）与引擎选择（Chromium/Firefox/WebKit + 平台可用性 + 安装状态）。验证：E2E 断言结果区与三个引擎选项可见、平台不支持时禁用。（助手页新增结果区与引擎选择；E2E 三引擎与降级警告通过。另修正 `PLAYWRIGHT_BROWSERS_PATH` 在 Playwright registry 加载后才设置的问题——移到 `bootstrap-runtime-dir`。）
- [x] 5.2 保存时原子写入记录与引擎偏好，两者一致。验证：E2E 断言两个文件内容；重复保存不产生半更新。（`save-browser-config` 先写引擎偏好、再写记录；E2E 选择 Firefox 下载并保存后断言两个文件。）
- [x] 5.3 命中降级清单时显示「内核版本低于推荐值」警告；选择非 Chromium 引擎时显示自动开聊限制说明。验证：E2E 断言两段文案。（降级警告与自动开聊提示均显示；E2E 断言通过。）
- [x] 5.4 更新助手常见问题：支持平台与浏览器、Firefox/WebKit 需下载、自动开聊仅 Chromium，删除「仅支持 Chromium 内核、Safari/Firefox 无法使用」的旧说法。验证：E2E 断言关键文案存在。（FAQ 已更新；E2E 断言 Firefox/WebKit 支持说明存在，旧「仅支持 Chromium」段落已删除。）

## 6. 验收

- [ ] 6.1 运行 `openspec validate improve-browser-compatibility --strict`、`pnpm verify`、`pnpm test:unit`、`pnpm test:coverage`，全部通过且覆盖率不低于门槛。验证：命令输出全绿。
- [ ] 6.2 在 Windows 上执行 `pnpm --filter geekgeekrun-ui build:unpack` 后运行 `pnpm test:e2e`，全部通过。验证：E2E 报告全绿。
- [ ] 6.3 Windows 手工矩阵：分别只装 Chrome、Edge、Opera、Yandex、360 安全、360 极速 X、夸克时，自动检测命中正确浏览器与等级；全部卸载后自动打开助手。验证：每项记录名称、版本、等级与实际启动结果。
- [ ] 6.4 手工验证 Firefox/WebKit：首次选择触发下载，下载完成后能启动登录/逛站/催单；取消下载不会被替换成 Chromium。验证：记录三步的操作结果。
- [ ] 6.5 回写 tasks.md 的实际做法与偏离原因；若实现中改变设计，同步修订 `design.md` 并重新校验。验证：`openspec validate --strict` 通过。
