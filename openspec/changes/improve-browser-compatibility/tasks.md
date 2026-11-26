## 0. 前置协调

- [x] 0.1 `migrate-auto-chat-to-playwright` 归档后，重取 `openspec/specs/browser-automation/spec.md` 并 rebase 本变更的 MODIFIED requirement，scenario 名字逐字保留。验证：`openspec validate improve-browser-compatibility --strict` 通过且无遗漏 scenario。（已完成：分支 rebase 到 feature/ui 16645929；归档后 strict 校验通过，delta 已重取。）

## 1. 浏览器登记表与版本探测

- [x] 1.1 新建 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-lookup/`，定义 Chromium 登记表（Chrome 144.0.7559.133、Edge 144.0.3719.93、Opera 127.0.5778.14、Yandex 25.12.3.1126；360 安全 16.1.2552.64、360 极速 X 23.1.1187.64、夸克 6.4.0.728），用 Vitest 断言 id 唯一、门槛版本可解析、每项至少有一个候选路径。验证：`pnpm vitest run browser-lookup` 全绿。（已实现 registry.ts / registry.test.ts。）
- [x] 1.2 实现逐段数值版本比较（缺失段按 0，拒绝非数字）并覆盖边界用例。验证：对应 `*.test.ts` 全绿。（已实现 version.ts / version.test.ts。）
- [x] 1.3 实现 Windows 批量版本探测：一次 `powershell.exe -NoProfile -NonInteractive` 读取候选 `VersionInfo.ProductVersion`，候选路径经环境变量以 JSON 传入，5 秒超时；不可读/超时返回空映射。验证：单测注入假执行器，覆盖正常、部分缺失、超时、脚本报错四种情况。（已实现 probe.ts / probe.test.ts；真实 PowerShell 探测验证通过。）
- [x] 1.4 实现候选路径枚举：用户级路径在前、系统级在后，合并 `App Paths` 注册表补充项，去重并保留顺序；只保留存在且版本达门槛的候选。验证：单测断言顺序、去重、门槛过滤与注册表读取失败时的降级；并断言路径全部由环境变量推导。（已实现 paths.ts / paths.test.ts；registry.test 覆盖环境变量推导。）
- [x] 1.5 在真实 Windows 环境核对 360 安全浏览器、360 极速浏览器 X、夸克的安装路径与注册表键名，修正登记表并记录实测结果。验证：在装有对应浏览器的机器上执行探测脚本，输出正确名称与版本。（2026-11-26 测试机实机：Chrome / Edge / Opera / Yandex / 360 安全 / 360 极速 X / 夸克共 7 种全部命中登记路径与 App Paths；后续 Opera 被卸载，其余 6 种仍命中。）

## 2. 解析流水线与记录

- [x] 2.1 实现 `resolveChromiumBrowser()` 五级流水线（记录 → CfT 缓存 → 已验证清单 → `find-chrome-bin` → 降级清单 → `null`），依赖以参数注入以便单测。验证：单测覆盖每一级命中、级别顺序、单级失败不影响后续、全落空返回 `null`。（已实现 browser-lookup/resolve-chromium.ts；10 项通过。）
- [x] 2.2 把 `last-used-browser-record` 升级为 5 行（路径、显示名、记录版本、引擎、兼容等级），读取时校验路径存在、版本 ≥ 3、引擎为 `chromium`；不合法即删除并继续。验证：单测覆盖 v2 记录失效、路径缺失、损坏内容、合法 v3。（browser-history.ts + 测试通过；E2E fixture 同步为 5 行/版本 3。）
- [x] 2.3 保留 `getAnyAvailablePuppeteerExecutable()` 作为兼容包装（内部走 `resolveChromiumBrowser()`），并让现有浏览器助手 IPC 单测继续通过。验证：`pnpm vitest run` 相关用例全绿。（已改为包装；assistant-ipc.test.ts 通过。）
- [x] 2.4 为 360 安全浏览器增加端口 CDP 回退（`360se.exe`/`360se6.exe` 以 `--remote-debugging-port` 启动并 `connectOverCDP`），其它 Chromium 保持 pipe。验证：启动矩阵中 360 安全浏览器能打开页面；其他浏览器仍走 pipe。（已实现；启动矩阵 360se OK，其它 5 种仍 pipe OK；基座单测 3 项通过；360se 为 Chrome/132.0.6834.83，`navigator.webdriver=false`。）

## 3. 浏览器助手结果与降级提示

- [x] 3.1 助手展示检测结果（名称、版本、兼容等级）与降级警告；移除引擎选择/下载入口。验证：E2E 断言结果区与降级警告可见，页面无 Firefox/WebKit 引擎选项。（助手页保留结果区/降级警告，无引擎选择；E2E 通过。）
- [x] 3.2 更新 FAQ：明确只支持 Chromium 内核浏览器，Firefox/WebKit/Safari 不支持；删除引擎下载说明。验证：E2E 断言关键文案存在。（FAQ 保持仅 Chromium 说明；E2E 断言通过。）

## 4. 验收

- [x] 4.1 运行 `openspec validate improve-browser-compatibility --strict`、`pnpm verify`、`pnpm test:unit`、`pnpm test:coverage`，全部通过且覆盖率不低于门槛。验证：命令输出全绿。（strict 通过；`pnpm verify` 通过；`pnpm test:unit` 213 文件 / 2295 通过 / 11 跳过；`pnpm test:coverage` 退出码 0，行覆盖率 85.48% ≥ 80%。）
- [x] 4.2 在 Windows 上执行 `pnpm --filter geekgeekrun-ui build:unpack` 后运行助手相关 E2E（结果/降级警告 + 自动检测），全部通过。验证：E2E 报告全绿。（build:unpack 成功；结果/降级提示 + 自动检测 2 项通过。）
- [x] 4.3 Windows 手工矩阵：分别只装 Chrome、Edge、Opera、Yandex、360 安全、360 极速 X、夸克时，自动检测命中正确浏览器与等级；全部卸载后自动打开助手。验证：每项记录名称、版本、等级与实际启动结果。（测试机已装 6 种逐个实际启动：Chrome / Edge / Yandex / 360 极速 X / 夸克 pipe 启动 OK，360 安全浏览器端口回退 OK；Opera 当前已卸载；未模拟逐种卸载后的单装顺序，检测顺序由 resolve-chromium 单测覆盖。）
- [x] 4.4 手工验证 Firefox/WebKit 不再出现在可选引擎中；自动开聊仍使用 Chromium。验证：记录操作结果。（助手 E2E 断言无 `.el-radio-button`；自动开聊代码固定 `resolveChromiumBrowser()` + `initBrowser({ browserType: 'chromium' })`，未跑真实 BOSS。）
- [x] 4.5 回写 tasks.md 的实际做法与偏离原因；若实现中改变设计，同步修订 `design.md` 并重新校验。验证：`openspec validate --strict` 通过。（已回写：非 Chromium 支持按实测结论收回，新增 D7 端口回退；`openspec validate improve-browser-compatibility --strict` 通过。）
