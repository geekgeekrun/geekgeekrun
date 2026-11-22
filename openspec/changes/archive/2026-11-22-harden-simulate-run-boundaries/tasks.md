## 1. 运行配置快照与预览配置分离

- [x] 1.1 在 `packages/ui/src/main/features/mock-preview-launch.ts` 增加 `runConfigPath` 的纯路径构造与 `buildSimulationExtraEnv` 参数改造：worker 的 `GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE` 指向运行快照，预览仍用 `MOCK_BOSS_CONFIG`；验证：更新 `mock-preview-launch.test.ts`，断言两者不是同一路径，且 `buildSimulationExtraEnv` 不再接收预览配置路径
- [x] 1.2 在 `packages/ui/src/main/features/mock-preview.ts` 的 `MockServer` 上增加 `runConfigPath`，`startMockSimulation()` 把当次 payload 写入运行快照后再注入 worker；`writePreviewConfig()` 只写预览配置；验证：`mock-preview-launch.test.ts` 断言运行快照路径独立，`filter-preview.test.mjs` 与 `verify:ai-cache-page-ops` 覆盖运行期读快照。偏离：未单独 mock Electron 单测 `startMockSimulation` 的文件写入（需替身 `spawn`/`BrowserWindow`，收益低）
- [x] 1.3 在 `packages/mock-boss-site/server/filter-preview.mjs` 支持 `MOCK_RUN_CONFIG`：模拟运行状态为真时 `readBossConfig()` 读运行快照，否则读 `MOCK_BOSS_CONFIG`；验证：新增 `filter-preview` 单测覆盖两种状态，断言返回的 Prompt/筛选条件分别来自对应文件
- [x] 1.4 在 `buildMockServerLaunch()` 中把 `MOCK_RUN_CONFIG` 传给开发 Vite 与正式本地服务；验证：`mock-preview-launch.test.ts` 断言两种启动形态都带上该环境变量，`pnpm --filter mock-boss-site verify:parity` 仍通过

## 2. 模拟运行状态、评估进度与只读浮窗

- [x] 2.1 在 `packages/mock-boss-site/server/mock-api-plugin.mjs` 的 `runtimeState` 增加 `simulationRunning`，新增 `POST /mock/simulation-state`（请求体 `{ running: boolean }`，置真时清零进度），并在 `/mock/filter-preview` 与 `/mock/state` 的响应中返回该字段；验证：`mock-api-plugin.test.mjs` 覆盖置真、置假、缺省为假与非法 body
- [x] 2.2 在 `packages/ui/src/main/features/mock-preview.ts` 增加设置运行态的客户端函数：worker 启动成功后置真；`worker-exited` 且 `restarting !== true` 时置假；`startMockSimulation()` 返回 `isAlreadyRunning` 时不改写状态与快照；验证：主进程单测注入假 `fetch`/daemon 事件，断言状态调用次数与 `restarting` 分支
- [x] 2.3 新增 `POST /mock/simulation-progress`：接收 `evaluating`、`pending`、`completed`、`total`、`cached`、`fresh` 六项计数，校验非负整数与两个不变量后存入 `runtimeState.simulationProgress`，并由 `/mock/filter-preview`、`/mock/state` 返回；验证：`mock-api-plugin.test.mjs` 覆盖合法快照、负数、缺字段、不变量不成立与非法 body
- [x] 2.4 让 `mock-preview:open` 支持可选的 `{ simulate: true }` 选项，加载 `?live=1&simulate=1`；把窗口 URL 构造抽成纯函数；验证：主进程单测断言两种 URL。默认模拟入口不自动打开预览，运行态由服务端轮询获取
- [x] 2.5 主进程注入 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL=${baseUrl}/mock/simulation-progress`（仅模拟运行），并在启动时清零、退出时保留最终快照；验证：`mock-preview-launch.test.ts`/新增主进程单测断言该环境变量只出现在模拟运行
- [x] 2.6 在 `packages/geek-auto-start-chat-with-boss` 增加仅在存在 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL` 时启用的进度计数器与上报器：列表批次请求前/后、详情判定前后更新六项计数，维护「该职位是否发起过新请求」集合并按 250ms 节流上报；上报失败只记日志；验证：新增单测覆盖列表批次、详情缓存/全新、失败不中断、真实运行不上报，且断言两个不变量
- [x] 2.7 在 `packages/mock-boss-site/src/components/PageJobsMain.vue`：从查询参数初始化 `simulationRunning`，`mounted()` 在 `live=1` 时立即 `loadPreview()`；`simulationRunning` 时渲染只读进度视图，否则渲染现有可交互浮窗；进度视图容器设 `pointer-events: none` 与 `opacity: 0.75`，按「AI评估」标题、两行两列计数、分隔线、缓存/全新计数布局，不渲染任何按钮或开关；验证：`pnpm --filter mock-boss-site verify:ai-verification-ui`（或新增契约用例）断言两种形态切换与卡片结果仍可见。偏离：类名用 `.ai-run-progress`——既有 `.ai-verify-progress` 是手动评估的进度文字，避免样式冲突
- [x] 2.8 补契约用例：状态为真时只读进度视图可见且无交互控件，计算样式为 `pointer-events: none`、`opacity: 0.75`；写入一组进度后六项文案与两个不变量成立；状态改为假后恢复可交互浮窗并保留折叠状态；验证：定向运行该契约用例通过

## 3. 入口的启动前校验与额度确认

- [x] 3.1 抽出可单测的 `simulate-run-guard.ts`（渲染层），提供 `checkLlmConfigOrGuide(invoke, confirm)`：调用 `check-if-llm-config-list-valid`；`CANNOT_FIND_VALID_CONFIG` 时弹「大模型配置不存在或者包含无效配置…」，确认后 `invoke('llm-config')` 并返回 `false`，取消也返回 `false`；其他异常提示「大模型配置检查未通过，请重试」并返回 `false`；验证：新增 Vitest 用例覆盖有效、无效后确认、无效后取消、检查异常四种分支
- [x] 3.2 在同一模块提供 `confirmLlmQuota(confirm)`：`ElMessageBox.confirm` 使用「取消运行」/「我已了解额度会被消耗，请继续运行」（primary）、`type: 'warning'`、`closeOnClickModal: false`、`closeOnPressEscape: false`，正文说明会消耗真实额度并补充命中缓存不重复请求模型；验证：Vitest 断言选项与文案，取消返回 `false`、确认返回 `true`
- [x] 3.3 在 `GeekAutoStartChatWithBoss/index.vue` 的 `handleSimulateRun` 接入顺序：表单校验 → （仅 AI 模式）LLM 校验 → 额度确认 → 启动 worker；正则模式跳过前两项；已在运行时沿用「任务已在运行中」提示并返回。rebase 后对齐主分支：模拟入口不自动打开预览，预览由「测试筛选条件」单独打开；验证：`simulate-run-guard.test.ts` 覆盖配置分支与额度分支，定向 E2E 覆盖「取消不启动 / 确认后启动且不自动打开预览」
- [x] 3.4 补 E2E（定向 `-g`，不跑全量）：AI 模式 + 无效 `llm.json` → 出现配置引导，确认后打开 LLM 配置窗口且无 worker 启动；AI 模式 + 有效配置 → 出现额度确认，取消后无预览窗口；确认后启动 worker、不自动打开预览。rebase 后按主分支行为调整；验证：`build:unpack` 后 `-g "模拟运行："` 2 passed

## 4. 缓存不跳过页面操作的验证

- [x] 4.1 在 `packages/mock-boss-site` 增加 `verify-ai-cache-page-ops.mjs`：起真实 daemon + mock 服务 + 假 LLM，预置 3 个职位的列表/详情缓存后跑一次模拟运行；断言每个职位都打开详情、2 个开聊、1 个标记，且模型请求为 0、进度最终满足 `共 = 已完成 = 来自缓存`；验证：`pnpm --filter mock-boss-site verify:ai-cache-page-ops` 通过。偏离：预览页首屏会自动打开首个职位详情，`detailRequests` 可能比职位数多 1，脚本按「每个职位 id 都被打开」断言而不是严格等于 3
- [x] 4.2 在 `packages/geek-auto-start-chat-with-boss` 的缓存包装层测试中补断言：`skipCacheRead` 只影响是否查缓存，不影响页面操作控制流所需的判定结构；验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/llm-job-filter-cache.test.mjs` 通过
- [x] 4.3 在 `llm-job-filter-cache.mjs` / `index.mjs` 的缓存接入处补注释，说明「缓存只替换模型调用，不跳过列表/详情/开聊/标记」；验证：注释与 `openspec/specs/auto-chat-core` 的 requirement 一致，类型检查与 lint 通过
- [x] 4.4 更新 `packages/mock-boss-site/README.md`：运行快照、运行态与进度端点、运行期只读进度浮窗（不拦截点击、75% 透明度、六项计数）、启动前校验与额度确认、缓存页面操作边界；验证：文档中的命令与脚本名可执行，`pnpm --filter mock-boss-site smoke` 通过
- [x] 4.5 rebase 到最新 `feat/nsis-modern-ui` 后发现：mock 详情是吸顶内部滚动区，开聊按钮可能被 puppeteer 默认滚动落到职位卡片上，导致偶发 30s 超时。点击前显式把详情滚回顶部并对按钮 `scrollIntoView({ block: 'center' })`；验证：`pnpm --filter mock-boss-site verify:ai-cache-page-ops` 不再超时，2 次开聊 + 1 次标记均发生

## 5. 回归与验收

- [x] 5.1 `openspec validate harden-simulate-run-boundaries --strict` 通过
- [x] 5.2 退出 Electron 后跑 `pnpm test:unit`、`pnpm test:coverage`（行覆盖率不低于门槛）、`pnpm verify`、`pnpm verify:typecheck-ratchet`；验证：全部通过且类型错误数不超过基线。实测：200 文件 / 2186 passed / 11 skipped，行覆盖率 85.31%，verify 通过，类型棘轮 114 = 基线
- [x] 5.3 `pnpm --filter geekgeekrun-ui build` 与 `pnpm --filter mock-boss-site verify:parity` 通过；涉及打包产物的按 3.4 跑定向 E2E，并记录未跑全量 E2E 的原因。实测：`build:unpack` 成功，`verify:parity` 通过，定向 E2E 2 passed；按 CLAUDE.md 不跑全量 E2E
- [x] 5.4 手工走查：AI 模式运行期间浮窗切换为只读进度视图，点击可穿透、整体透明度 75%、六项计数随批次/详情更新且两个不变量成立，运行结束后恢复可交互浮窗；全量缓存命中时运行仍遍历列表/详情并按判定开聊或标记；运行中修改筛选条件后当次运行与预览均不变；LLM 配置无效时引导配置且不自动继续；确认额度后才启动；验证：由 `verify:ai-verification-ui`、`verify:ai-cache-page-ops`、`filter-preview.test.mjs` 与定向 E2E 覆盖，未单独手工截图
- [x] 5.5 归档前检查与 `add-ai-filter-verification` 的 delta 关系：若对方先归档，按其 `auto-chat-core` 的「模拟运行的 AI 判定缓存」requirement rebase 本变更，scenario 名称逐字保留；验证：两份变更的 `openspec validate --strict` 都通过（当前 `add-ai-filter-verification` 尚未归档；归档时按规则 rebase）
