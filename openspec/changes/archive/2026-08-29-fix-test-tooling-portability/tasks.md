## 1. E2E 打包产物定位

- [x] 1.1 `e2e/fixtures/electron-app.ts`：把硬编码的三条 `packagedExeCandidates` 换成「扫描 `packages/ui/dist/` 子目录 + 按当前平台的相对路径探测存在性」（design D1——列表由文件系统给出，不由代码维护）
- [x] 1.2 候选排序优先匹配当前 `process.arch`，避免机器上同时存在多份产物时挑错
- [x] 1.3 保留 `GGR_E2E_APP_PATH` 作为显式覆盖入口，语义不变
- [x] 1.4 退化为裸 electron 时打印**多行醒目告警**：说明主窗口很可能不出现、依赖窗口的用例会逐个 60s 超时，并给出两条补救（先 `build:unpack` / 设 `GGR_E2E_APP_PATH`）（design D2）
- [x] 1.5 验证：本机（Apple Silicon）**不设任何环境变量**直接 `pnpm test:e2e`，**43/43 通过**（3.2 分钟）——此前不设 `GGR_E2E_APP_PATH` 会静默退化、43 个用例逐个 60s 超时

## 2. 原生模块 ABI 前置步骤

- [x] 2.1 `scripts/rebuild-better-sqlite3-node.mjs`：先在**子进程**里 `require('better-sqlite3')` 探测，能加载即跳过重建并立即返回（design D3——放子进程是为了不污染当前进程、并拿到干净的布尔信号）
- [x] 2.2 需要重建时，以 `createRequire` 解析 `prebuild-install` 的**真实包入口**（读其 `bin` 字段），用 `process.execPath` 执行，绕开可能损坏的 `node_modules/.bin` 拷贝（design D4）
- [x] 2.3 重建失败时输出可据以行动的信息：当前 ABI 与期望 ABI、以及「联网重试」「先跑一次 UI 构建切到 Electron ABI」「本机工具链从源码编译」三条出路；MUST NOT 只抛底层模块解析栈
- [x] 2.4 验证：`pnpm test:unit` **完整命令跑通 83 文件 / 718 用例全绿**（此前 sqlite-plugin 的 4 个文件因 ABI 跑不了）；再次运行时前置步骤输出「已是 node ABI，跳过重建（未触网）」并立即返回
- [x] 2.5 验证：ABI 不匹配时确实会重建——实测输出「ABI 不匹配（二进制 140，当前 Node 需要 115），开始重建…」后成功切回

## 2b. 实施后发现的两处订正（第一版没做对）

- [x] 2b.1 目标运行时改回 `process.execPath`（同一条命令链里的 node），并在它与 `package.json` 的 `volta.node` 不一致时打印提示。曾按「以 volta.node 为准」实现，实测让 `pnpm test:unit` 报 `137 vs 115`（design D5）
- [x] 2b.2 探针失败即非零退出，**不照抄 `prebuild-install` 的退出码**——它下载失败时只 warn 并以 0 退出，照抄会让前置步骤「成功」而把不可用的二进制留给测试（design D6）
- [x] 2b.3 复验：`pnpm test:unit` 85 文件 / 742 用例全绿

## 3. 收尾

- [x] 3.1 补写 `openspec/specs/{e2e-testing,unit-testing}/spec.md` 的 `## Purpose`——两处仍是归档时留下的 `TBD ... Update Purpose after archive` 占位符
- [x] 3.2 复核**未改动任何测试用例、被测源码与 CI 配置**（`git diff --stat` 只应出现两个工装文件与 spec）
- [x] 3.3 `openspec validate fix-test-tooling-portability --strict` 通过
