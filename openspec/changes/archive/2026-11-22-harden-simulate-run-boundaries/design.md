## Context

见 `proposal.md - Why`。与实现相关的现状：

- 「用当前配置模拟运行」由渲染层 `GeekAutoStartChatWithBoss/index.vue` 的 `handleSimulateRun` 发起：AI 模式下先 `mock-preview:open` 打开预览，再调用 `simulate-geek-auto-start-chat-with-boss`。
- 主进程 `features/mock-preview.ts` 用 `MockServer.configPath` 同时承担「预览页配置」和「worker 配置」：`updateMockPreviewConfig()` 在配置页表单变化时改写它，`startMockSimulation()` 又把同一路径作为 `GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE` 注入 worker。
- worker 的 `boss.json` 在 `packages/geek-auto-start-chat-with-boss/index.mjs` 模块顶层读取一次；守护进程重启 worker 时会重新执行模块，重新读该文件。
- 预览页 `PageJobsMain.vue` 在 `preview.mode === 'ai'` 时无条件渲染可交互的 `.ai-verify-toolbar`；页面带 `?live=1` 时每 1 秒轮询 `/mock/filter-preview`，但 `mounted()` 不立即拉取。浮窗是 `position: fixed`，当前没有 `pointer-events` 限制。
- mock 服务端 `createMockApiHandler()` 与传输无关，`runtimeState` 已有 `chatRequests` / `notSuitRequests`；`readBossConfig()` 每次请求都从 `MOCK_BOSS_CONFIG` 指向的文件读取。
- worker 侧缓存包装层 `llm-job-filter-cache.mjs` 已能给出列表阶段的 `cachedCount` / `requestedCount` 和详情阶段的 `cached`，足以在不改判定逻辑的前提下统计进度。
- 已读不回提醒器的模拟入口 `handleTestEffectClicked()` 复用 `checkIsCanRun()`：LLM 配置无效时弹窗，用户确认后打开 `llm-config` 窗口，随后 `return false`，不自动继续。
- AI 评估缓存已由 `add-ai-filter-verification` 实现：`GEEKGEEKRUN_AI_FILTER_CACHE=readwrite` 时列表/详情阶段先查缓存，命中不请求模型，结果回写。本变更保留该语义。

## Goals / Non-Goals

**Goals:**

- 运行期间浮窗只读展示自动化评估进度，且完全不拦截页面点击。
- 进度计数能回答「当前在评多少、还有多少、完成了多少、总量多少、缓存与全新各多少」。
- 当次运行使用点击时刻的配置快照；配置页后续修改与 worker 重启都不能改变它。
- 启动前把「模型是否可用」和「会消耗真实额度」两件事讲清楚，并复用已读不回提醒器的配置引导方式。
- 用可执行的测试固定「缓存不跳过页面操作」与「进度视图不拦截点击」两个边界。

**Non-Goals:**

- 不改变 AI 判定口径、缓存 key、缓存表结构、LRU/TTL。
- 不改真实开聊链路：真实运行仍不读写 AI 评估缓存，也不上报进度。
- 不重做 mock 预览的视觉与筛选 UI；本次只增加运行期的只读进度形态。
- 不引入新的持久化数据；运行快照与进度只存在于 mock 临时目录/进程内存。

## Decisions

### D1 · 预览配置与运行快照分离

`MockServer` 增加 `runConfigPath`，与现有 `configPath`（预览配置）并存：

- `configPath` 仍由 `openMockPreviewWindow()` / `updateMockPreviewConfig()` 写入，代表「配置页当前表单」；
- `startMockSimulation()` 将同一份 payload 另写到 `runConfigPath`，并只把 `runConfigPath` 作为 `GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE` 传给 worker；
- 每次启动都重写快照；worker 只在自己进程启动时读它，因此后续表单改动不会影响已启动的进程；
- worker 被守护进程重启时仍拿到同一环境变量，读到的还是上一份快照。

备选「运行期间停止 `mock-preview:update-config`」被否决：它依赖渲染层记得不发，主进程和重启路径没有保证；快照是更强的不变量。

### D2 · mock 服务端持有模拟运行状态与进度

在 `createMockApiHandler()` 的 `runtimeState` 中增加 `simulationRunning` 与 `simulationProgress`，并提供：

- `POST /mock/simulation-state`，请求体 `{ running: boolean }`：主进程在 worker 启动成功时置 `true`，在 `worker-exited` 且 `restarting !== true` 时置 `false`；置 `true` 时把进度重置为全 0。
- `POST /mock/simulation-progress`，请求体为六项计数：`evaluating`、`pending`、`completed`、`total`、`cached`、`fresh`。服务端校验非负整数与两个不变量后保存。
- `/mock/filter-preview` 与 `/mock/state` 的响应增加 `simulationRunning` 与 `simulationProgress`，供页面轮询与契约测试断言。

备选「预览页 URL 参数」被否决为唯一机制：它无法表达运行结束；只能作为初始值消除首屏闪烁（见 D3）。备选「mock 服务端轮询 daemon `/api/tasks`」被否决：daemon 的任务投影没有环境变量，无法区分模拟运行与真实运行，也拿不到逐职位进度。

### D3 · 运行态驱动浮窗形态：只读进度视图

- `PageJobsMain.vue` 在 `aiMode` 下二选一渲染：
  - `!simulationRunning`：现有可交互浮窗，行为不变；
  - `simulationRunning`：只读进度视图 `.ai-run-progress`，不渲染已选、全选、清空、评估按钮、「使用缓存结果」与折叠按钮。类名不复用 `.ai-verify-progress`——后者是手动评估时标题行里的「评估中 N/M」文字，复用会改到既有样式。
- 进度视图固定在左下角，容器 `pointer-events: none`、`opacity: 0.75`；内部不出现任何可点击元素，点击直接穿透到页面，保证脚本自己点击列表/详情时不被遮住。
- 视觉结构固定为：

  ```
  AI评估

  正在评估 xx 个    待评估 xx 个
  已完成 xx 个      共 xx 个
  --------------------------------
  来自缓存 xx 个    全新评估 xx 个
  ```

  两行两列使用 grid/两列布局，分隔线在「已完成 / 共」与「来自缓存 / 全新评估」之间。字号与现有浮窗一致，避免运行前后跳动过大。
- `mounted()` 在 `live=1` 时立即执行一次 `loadPreview()`，而不是等 1 秒定时器；`mock-preview:open` 支持 `{ simulate: true }`，主进程加载预览时带 `?live=1&simulate=1`，页面据此把初始 `simulationRunning` 视为 `true`，避免首屏露出可交互浮窗。
- 运行结束后轮询拿到 `false`，恢复可交互浮窗，并保留运行前的选中项与折叠状态。进度计数不再展示，但可通过 `/mock/state` 读取最终值用于验收。

### D4 · 进度口径与 worker 上报

计数以职位为单位，定义如下：

- `共`：本次运行已发现、需要 AI 评估的职位数（随列表分页加载增长）。
- `已完成`：已得到最终判定的职位数。列表阶段判定为 mismatch 的职位在此完成；列表通过/unknown 的职位要等详情判定后才算完成。
- `正在评估`：已提交给模型、尚未返回的职位数（列表批次大小或详情单条）。
- `待评估`：已发现但尚未提交给模型的职位数。
- `来自缓存`：最终判定完全由缓存提供的已完成职位数。
- `全新评估`：本次运行至少发起过一次真实模型请求的已完成职位数。
- 不变量：`共 = 已完成 + 正在评估 + 待评估`；`已完成 = 来自缓存 + 全新评估`。

上报机制：

- 主进程在模拟运行启动时注入 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL=${baseUrl}/mock/simulation-progress`；未设置该变量（真实运行）时 worker 不创建上报器。
- worker 维护计数器：新列表页加载时增加 `total` 与 `pending`；列表批次请求前把该批从 `pending` 移到 `evaluating`，返回后按 `cachedCount` / `requestedCount` 结算 `completed`、`cached`、`fresh`；详情请求前 `evaluating += 1`，返回后按 `cached` 结算 `completed` 与 `fresh`/`cached`。
- 一个职位如果列表命中缓存、详情发起了新请求，最终计入 `全新评估`；为此维护「本次运行是否为该职位发过新请求」的集合，在职位完成时决定归入哪一栏。
- 上报以快照为单位，在批次开始/结束与详情判定后触发，并做节流（例如最快 250ms 一次），避免逐条请求拖慢运行。请求失败只记录日志，下一次状态变化继续尝试。
- 运行结束时主进程把 `simulationRunning` 置 `false`；进度快照保留到下次运行开始，供 `/mock/state` 查询。

备选「从缓存表反推进度」被否决：缓存无法区分「本次运行发现」「尚未开始」「正在请求」，也无法区分本次是否真的用了缓存。备选「只上报已完成数」被否决：无法满足「正在评估 / 待评估」两栏。

### D5 · 启动前校验顺序：配置 → 额度 → 启动

`handleSimulateRun` 在 AI 模式下的顺序：

1. 现有表单校验（`ensureFormValidForRun`）；
2. 模型配置校验：复用 `check-if-llm-config-list-valid`。失败且错误含 `CANNOT_FIND_VALID_CONFIG` 时，弹「大模型配置不存在或者包含无效配置，您是否希望查看并修正？」；用户选「是」后 `invoke('llm-config')` 打开配置窗口，然后无论用户是否修正都 `return false`。其他异常提示「大模型配置检查未通过，请重试」并返回。
3. 额度确认：`ElMessageBox.confirm`，`cancelButtonText: '取消运行'`，`confirmButtonText: '我已了解额度会被消耗，请继续运行'`，`type: 'warning'`，并且 `closeOnClickModal: false`、`closeOnPressEscape: false`。取消则返回。
4. 打开预览（带模拟运行标记）并启动 worker。

先校验配置再弹额度确认，是为了不在「注定启动不了」时先让用户确认消耗额度；「配置窗口关闭后不自动继续」与已读不回提醒器保持一致，用户需要重新点击入口。正则模式跳过 2、3 两步。

### D6 · 运行期间预览使用运行快照

`readBossConfig()` 改为按状态选择来源：`simulationRunning` 时读 `MOCK_RUN_CONFIG`（与 worker 同一份快照），否则读 `MOCK_BOSS_CONFIG`（预览表单）。这样运行中修改配置页既不影响 worker，也不会让预览标签与脚本判定对不上；运行结束后自动回到最新预览配置。

同时，模拟运行状态从 `false` 变为 `true` 时，mock 服务端的 AI 评估服务取消当前手动评估任务，避免「手动任务 + 运行脚本」同时写缓存与预览状态。浮窗在运行期间切成只读进度，不会产生新任务。

### D7 · 缓存语义与验证

不改变 `GEEKGEEKRUN_AI_FILTER_CACHE=readwrite`：列表/详情命中缓存仍跳过模型请求。新增的要求只在测试与注释层面固定：缓存不参与页面操作的控制流，命中只替换「模型调用」这一步。验证用 mock 站点 + 预置缓存 + 假模型响应：

- 列表阶段：每个职位仍进入列表遍历；
- 详情阶段：每个通过列表的职位仍打开 `/wapi/zpgeek/job/detail.json`；
- 判定为开聊的职位仍触发 `/wapi/zpgeek/friend/add.json`，判定为不合适的职位仍触发 `/wapi/zpgeek/negativefeedback/save.json`；
- 模型请求次数为 0，`cachedCount` 等于职位数，进度最终满足 `已完成 = 来自缓存`；
- 业务表无新增记录（dry-run）。

### D8 · 已在运行时不重复弹窗

入口在调用主进程前先经 `taskManagerStore.getRunningTasks()` 查同 worker 是否已在运行；已在运行时沿用现有「任务已在运行中」提示并返回，不展示模型校验/额度确认。`startMockSimulation()` 内部也先判断是否已有同名 worker；已有则返回 `{ isAlreadyRunning, runRecordId }`，不重写运行快照、运行态与进度，避免影响正在跑的实例。

## Risks / Trade-offs

- **[进度总量随列表加载增长]** → `共` 会从首批职位逐步变大，用户可能看到数字上涨。这是「已发现职位」口径的必然结果；在实现中用分组标题与固定列宽减少跳动，验收时以最终快照为准。
- **[`pointer-events: none` 使进度视图不可折叠、不可滚动]** → 这是有意为之：运行期间它只是状态显示，不能干扰脚本。运行结束后恢复完整浮窗。
- **[75% 透明度降低可读性]** → 只降低容器整体透明度，文字保持现状对比度；如果实机看不清，只调整到 0.8，不再降低。
- **[上报过于频繁拖慢运行]** → 按批次/详情完成触发并节流；上报请求失败只记日志，不进入判定链路。
- **[应用重启后运行态丢失]** → mock 服务是 Electron 主进程的子进程，主进程退出时一起退出，运行态与进度随之丢失；若 daemon 中的 worker 仍在跑，下次点击入口时 `isAlreadyRunning` 会把运行态重新置为 true。重启后先手动打开预览可能短暂看到可交互浮窗，记录为已知边界。
- **[快照目录被清理]** → 快照在 mock 服务的临时目录内，`stopMockServer()` 会一并删除；正在运行的 worker 已读完配置，不受影响。若 worker 在临时目录删除后重启，会退回真实配置——这与应用退出会停止模拟服务的既有约束一致。
- **[两次运行共用快照路径]** → 同一 workerId 只允许一个实例；D8 保证已在运行时不再重写快照。若未来允许多实例，需要把快照路径与进度按 runId 分开。
- **[额度提示与实际消耗不一致]** → 全量命中缓存时本次可能不消耗额度。提示保持保守的「会消耗真实额度」，并在弹窗正文补一句「命中缓存的职位不会重复请求模型」，避免用户误以为一定按职位数计费。
- **[运行中修改配置在预览上无即时反馈]** → 这是 D6 的预期行为；运行结束后预览自动切回最新配置。若用户需要边改边看，应使用「测试筛选条件」而不是运行中的预览。
- **[手动评估任务被取消]** → 模拟运行优先级更高；用户启动模拟即表示接受。任务状态会回到可重新发起的状态，不丢缓存。

## Migration Plan

1. 先落 mock 服务端：运行态与进度端点、预览按运行快照取配置；这些改动在未点击模拟运行前不生效，可单独回归。
2. 主进程：拆分预览配置与运行快照，注入运行快照路径与进度上报 URL，维护运行态。
3. worker：增加模拟运行专用的进度计数器与上报器；真实运行不创建上报器。
4. 渲染层：入口校验与额度确认；`PageJobsMain.vue` 增加只读进度视图与轮询切换。
5. 最后补全量缓存命中的自动化验证、进度契约测试与定向 E2E。
6. 回滚：移除进度上报 URL 即不再上报；移除进度视图条件即恢复可交互浮窗；移除运行快照注入即回到「预览与运行共用配置」。缓存行为本身未改，无需回滚数据。
