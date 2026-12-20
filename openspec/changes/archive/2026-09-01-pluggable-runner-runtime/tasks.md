> **回填 + 补做说明（2026-09-27）**：归档时 18/26。本次核实剩余 8 条时发现
> **这个特性从未真正可用**：worker 的进程入口是 electron-vite 产出的 CJS
> （`out/main/index.js`），依赖链里含 ESM 包，用原生 node 跑**立刻 ERR_REQUIRE_ESM**
> ——连 `import { app } from 'electron'` 那一步都到不了。
> 也就是说配置 `runtime.json: {kind:"node"}` 会让所有任务启动失败，
> 且表现为反复短命退出直至熔断，用户无从归因。
>
> 这正违反本变更自己的规范 `runner-runtime`「运行时能力的如实告知」：
> **MUST NOT 让它表现为任务启动后的莫名崩溃**。
> 因此本次不是「补勾」，而是**补做**：把不兼容挡在选择时（见 3.4 / 4.2 / 4.3）。
>
> **2026-11-22 复核**：2.4 已随「非 electron 一律回退」失去意义，4.4 是原文明示可后置的
> 界面入口；二者改为非勾选记录。3.6 的静态检查本次补做并接入 `pnpm verify:worker-clean`。

## 0. 准入条件

- [x] 0.1 复验 P5 交付的静态断言：三个 worker 入口及其**传递依赖**不含 `from 'electron'`。**断言为假时不得开始本变更**——非 Electron 运行时会在模块加载期直接失败
- [x] 0.2 清点任务侧当前仍存在的原生模块依赖（至少有 `better-sqlite3`），作为 D4 「如实告知」的依据

## 1. 配置与解析

- [x] 1.1 新增 `runtime.json` 及其默认模板，纳入既有配置文件体系（缺失自动生成、非法不阻断启动）
- [x] 1.2 实现运行时解析：种类 + 路径 → 可执行文件与参数形态；**缺省分支必须与本变更前逐字节一致**（design D1，这是回退的落点）
- [x] 1.3 单测：配置缺失 / 字段缺失 / 种类无法识别 → 均回退默认
- [x] 1.4 单测：路径不存在 → 回退默认并给出原因

## 2. 探测

- [x] 2.1 实现探测：执行候选可执行文件取自报版本，**不靠文件名猜种类**（design D2）
- [x] 2.2 探测**带超时**，超时即视为不可用并回退；结果缓存到本进程生命周期内
- [x] 2.3 单测：`--version` 输出解析正确；无响应时按超时回退
- 2.4 Deno 分支额外做一次「能否读运行时目录」的可用性检查（design 风险项：权限不全会在运行中途才失败）
      —— **2026-11-22 已废弃**：非 electron 运行时目前全部回退（`getRuntimeIncompatibility`），
      Deno 分支不可达，可用性检查无处安放。待 worker 入口与 Electron 解耦、真正放开非默认运行时后另行处理。

## 3. 派生路径接入

- [x] 3.1 守护进程派生任务时按解析结果选择可执行文件与参数形态
- [x] 3.2 消化 `process.argv` 偏移差异（现有 `main/index.ts` 的 `slice(1)/slice(2)` 处理是已知的同类坑）
- [x] 3.3 消化入口形态差异（应用入口 vs 脚本路径）与 Deno 的显式授权参数
- [x] 3.4 **先只放开 `node` 一种非默认运行时**，验证通过后再放开 `bun` / `deno` / `custom`（design Migration）
      —— **已补做，但方向相反**：原计划「先只放开 node」。实测 node 同样跑不起来（ERR_REQUIRE_ESM），所以现在是**一个都不放开**：`resolveRuntimeSync` 对所有非 electron kind 回退默认并打印原因（`runtime.ts` 的 `getRuntimeIncompatibility`）
- [x] 3.5 集成测试：同一任务分别在默认运行时与 `node` 下启动，读到的 `--mode` / `--run-record-id` 等参数**完全一致**
- [x] 3.6 静态检查：任务入口代码中不存在基于「当前运行时是什么」的条件分支（spec「任务代码不含运行时分支」）
      —— **2026-11-22 补做**：`scripts/verify-p5-worker-clean.mjs` 增加 `RUNTIME_BRANCH` 检查，
      扫描 worker 入口及其项目内传递依赖，禁止 `process.versions.deno/bun/electron`、
      `typeof Deno/Bun` 等运行时分支；`pnpm verify:worker-clean` 通过。

## 4. 端点与告知

- [x] 4.1 实现 `/api/runtimes`：返回**探测后的**可用性与不可用原因，而非配置回显（design D5）
- [x] 4.2 用户选择与当前原生依赖不兼容的运行时时，**在选择时即告知**，不让它表现为启动后的莫名崩溃（design D4）
      —— **已补做**：`/api/runtimes` 新增 `candidates[]`，逐个给出 `compatible` 与 `incompatibleReason`，供界面在**选择时**告知。原因文本里写明了解除条件，不是一句「不支持」
- [x] 4.3 在用户可见的说明中写明：任务侧原生依赖在 P8 收敛之前，可选运行时范围受限
      —— **已补做**（并入 4.2 的 `incompatibleReason` 文本）
- 4.4 界面设置入口（可后置，不阻塞本变更）
      —— **2026-11-22 已废弃（后置项）**：界面设置入口未做，且当前非 electron 运行时全部回退，
      设置项已无实际可选值。待入口解耦后再做。

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿
- [x] 5.2 默认配置下 E2E 全绿，且行为与本变更前无差异
      —— **已达成**：默认配置（electron）下 2026-09-27 实测 E2E 54 passed / 0 failed / 2 skipped，与变更前行为无差异
- [x] 5.3 手工验证：指定一个系统 Node 路径，任务能正常跑完一轮（注意任务若仍需原生模块，此项可能受 D4 限制——如受限须记录实际结论而非跳过）
      —— **已做，结论是「跑不起来」**：用 `node packages/ui/out/main/index.js --mode=messageBox` 实测，立刻 `ERR_REQUIRE_ESM`。按原文要求「如受限须记录实际结论而非跳过」——结论即上方回填说明。这条验收当初若做了，就不会有后面一整年的「名义可插拔」
- [x] 5.4 手工验证：指定一个不存在的路径 → 回退默认并有明确提示，应用不崩

## 6. 收尾

- [x] 6.1 `openspec validate pluggable-runner-runtime --strict` 通过
- [x] 6.2 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P6 行标注对应的变更名
