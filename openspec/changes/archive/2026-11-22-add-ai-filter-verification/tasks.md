## 1. 缓存 key 与客户端

- [x] 1.1 在 `packages/geek-auto-start-chat-with-boss/` 新增 `ai-filter-verification-cache.mjs`：规范化阶段与职位快照，按 `sha256(stage|provider origin|model|prompt|jobSnapshot)` 生成 key；验证：单测覆盖同输入同 key、Prompt/模型/任一职位字段变化产生不同 key
- [x] 1.2 实现 daemon 缓存客户端：读 `run/daemon.lock` 后直接发 HTTP，提供批量读取、批量写入与 touch；明确绕过 `GEEKGEEKRUN_DRY_RUN` 的业务写入守卫，因为缓存不是业务数据；daemon 不可达时读取按未命中、写入静默跳过；验证：单测用假 fetch 覆盖命中、未命中、daemon 不可达、dry-run 下仍会读写缓存
- [x] 1.3 缓存 payload 只包含规范化判定与元数据，不含 API 密钥、Cookie、`thinkingContent`；验证：单测断言序列化结果不含敏感字段与思考内容

## 2. daemon 缓存表与端点

- [x] 2.1 新增 `AiFilterVerificationCache` 实体与迁移：`cache_key` 唯一索引、`stage`、`prompt_hash`、`model`、`encrypt_job_id`、`job_hash`、`decision_json`、`created_at`、`last_used_at`（索引）、`use_count`；注册到 `initDb`；验证：迁移在全新库与已有库上都能执行
- [x] 2.2 实现缓存服务：批量读取并节流更新 `last_used_at`；批量 upsert 依赖唯一 key；写入后按 `last_used_at` 淘汰到 10000 条以内；清理 30 天未使用条目；验证：单测覆盖重复 key、超限淘汰最久未使用、TTL 清理
- [x] 2.3 增加带 Bearer 鉴权的缓存控制器：`batch-get`、`upsert`、`prune`；验证：控制器测试覆盖鉴权失败、批量命中、写入后业务表无新增记录
- [x] 2.4 确认缓存表不影响现有业务查询与等价性测试；验证：运行 daemon 相关单测与 `equivalence.test.ts`

## 3. daemon 预览职位快照端点

- [x] 3.1 实现只读快照查询：返回与 mock `readRowsForJobs` 同构的 `jobJson` / `bossJson` / `companyJson` / `activeStatus` 行，使用 daemon 的数据库连接而不是 `sqlite3` CLI；验证：用 fixture 数据库断言字段与 mock 现有查询一致
- [x] 3.2 增加预览快照控制器端点（Bearer 鉴权）；无可用职位时返回空集；不发起任何 BOSS 请求、不写表；验证：控制器测试覆盖有数据、空库、鉴权失败
- [x] 3.3 确认大数量职位（至少 500 条）查询在可接受时间内返回；验证：fixture 压测或计时断言

## 4. 模拟运行接入缓存

- [x] 4.1 列表阶段接入缓存：仅当 `GEEKGEEKRUN_AI_FILTER_CACHE=readwrite` 时启用；命中项直接写入 `llmListDecisionByJobId` 与 `llmListAnalyzedJobIds`，未命中项才组批请求并回写；验证：单测用注入的 `request` 计数断言命中职位不发起模型调用
- [x] 4.2 详情阶段接入缓存：请求前查缓存，命中直接用；未命中请求成功后回写；验证：单测断言第二次相同判定不再调用 `request`
- [x] 4.3 缓存读写失败只记录日志，不中断列表筛选、详情判定、开聊或标记；验证：单测注入抛错的缓存客户端，断言运行继续并返回原判定
- [x] 4.4 真实运行（未设置环境变量）不读写缓存；验证：单测断言缓存客户端调用次数为 0，现有模型调用行为不变
- [x] 4.5 Prompt、模型或职位字段变化后不复用旧条目；验证：单测用同一职位分别改 Prompt/模型/描述断言重新请求
- [x] 4.6 模拟运行仍不写业务记录；验证：沿用 dry-run 单测，并新增断言缓存读写没有产生开聊/标记/AI 匹配记录

## 5. mock API 抽离与正式本地服务

- [x] 5.1 把 `server/mock-api-plugin.mjs` 的请求处理抽成与传输无关的 `createMockApiHandler()`；Vite 插件只负责把请求转给 handler；验证：现有 `preview:check`、`smoke` 契约脚本全绿
- [x] 5.2 新增正式本地 HTTP 服务：提供静态资源与 SPA fallback、`/wapi/*`、`/mock/*`；职位数据优先请求 daemon 快照端点，失败时回退随包 `data/jobs.json`；只绑定 `127.0.0.1` 与随机端口，提供就绪端点；验证：契约脚本对本地服务跑通列表、详情、筛选预览
- [x] 5.3 在预览服务内实现 AI 验证任务管理器：复用 `llm-job-filter.mjs` 与缓存客户端，列表每批 20 条、详情串行、支持取消、每次请求前校验 `promptHash`；验证：注入假模型响应的契约测试覆盖任务状态流转、去详情条件、取消、Prompt 变化
- [x] 5.4 在 handler 中增加 `POST /mock/ai-filter-verification`、`GET /mock/ai-filter-verification`、`POST /mock/ai-filter-verification/cancel`，并在 `/mock/filter-preview` 返回每个职位的验证状态；验证：契约测试覆盖缺模型配置、非法 jobIds、重复提交合并、Prompt 修改后旧结果过期
- [x] 5.5 增加构建脚本：生成 mock 站点静态产物，并用 esbuild 把本地服务及其纯 JS 依赖打成单文件；验证：`ELECTRON_RUN_AS_NODE=1 node <bundle>` 能在无 Vite、无 `sqlite3` CLI 的环境启动并响应契约请求

## 6. 打包与 UI 主进程产品化

- [x] 6.1 在 `electron-builder.yml` 增加 `extraResources`，随包分发 mock 静态产物与本地服务 bundle；`resolveMockPackageDir()` 在打包环境解析 `process.resourcesPath`；`isMockPreviewSupported()` 改为检查资源是否存在，不再要求 `!app.isPackaged`；验证：`build:unpack` 后目录中存在预览资源，单测覆盖打包/开发两种路径解析
- [x] 6.2 `mock-preview.ts` 在开发环境继续 spawn Vite dev server，在打包环境 spawn 本地服务 bundle；两者的临时配置、`MOCK_JOBS_COUNT=500`、端口探测、就绪等待、窗口尺寸与标题保持一致；验证：单测用 mock 的 spawn 断言两种环境的参数与清理逻辑
- [x] 6.3 渲染层恢复两个按钮在正式包的可见性；验证：打包后 E2E 断言按钮可见且可点击
- [x] 6.4 模拟运行注入 `GEEKGEEKRUN_AI_FILTER_CACHE=readwrite`；运行结束提示结果已更新；验证：单测与渲染层测试断言 env 与提示。
  > 2026-11-22 调整：模拟运行**不再自动打开预览窗口**，只启动 worker 的浏览器；
  > 预览改由「测试筛选条件」单独打开（已打开时仍实时刷新）。运行结束时未打开预览
  > 会提示可点「测试筛选条件」查看。
- [x] 6.5 应用退出或崩溃时停止本地服务与子进程；验证：单测覆盖 `before-quit` 与进程退出兜底，手工确认无遗留端口

## 7. 预览页交互

- [x] 7.1 AI 模式下职位卡片增加复选框与工具栏（已选数量、全选当前列表、清空、AI 验证所选）；正则模式不渲染；验证：扩展 `scripts/preview-contract.mjs` 断言 AI 模式可见、正则模式不可见。
  > 2026-11-22 起该工具栏移到预览窗口左下角的可折叠浮窗（见 `refine-prompt-wizard-and-ai-preview`），本条只记录当时的形态。
- [x] 7.2 发起验证前展示确认弹窗，包含会消耗模型额度、缓存命中数与预计新增调用数；缺少可用模型时展示配置指引且不发起请求；验证：契约脚本断言取消后无请求、确认后才出现任务
- [x] 7.3 卡片展示验证结果标签（通过/不通过/信息不足/待验证/验证中/来自缓存）与匹配度、原因类别；详情面板展示 `explain`、`reason`，不展示思考内容；验证：契约脚本断言各状态文案与详情字段
- [x] 7.4 验证进度、取消按钮与 Prompt 变化提示：进行中显示已完成数量并可取消；Prompt 变化后旧结果回到待验证且勾选保留；验证：契约脚本在任务执行中改配置，断言任务取消、卡片回到待验证、勾选仍在
- [x] 7.5 预览页复用现有 1 秒轮询同时刷新筛选预览与验证任务，不新增第二套定时器；验证：契约脚本或源码断言只有一条轮询链路

## 8. 一致性与验收

- [x] 8.1 新增开发/正式一致性契约测试：同一组请求分别打到 Vite dev server 与本地服务，比较职位列表、详情、`/mock/filter-preview`、`/mock/state` 的 JSON（忽略时间戳与端口）；AI 验证在注入相同模型响应时比较判定结果。验证：`pnpm --filter mock-boss-site verify:parity` 通过
- [x] 8.2 `pnpm --filter geekgeekrun-ui build:unpack` 后跑相关 E2E：两个按钮可见、打开预览、AI 多选与确认弹窗。验证：正式包 E2E 1 passed；真实批量验证与 Prompt 失效由 `verify:ai-verification-ui`（本地模型 stub）覆盖
- [x] 8.2b 模拟运行复用缓存的端到端 E2E（需要 daemon + LLM stub）：首次模拟写入缓存，第二次模拟命中缓存不再请求模型。当前缓存命中/回写由 `llm-job-filter-cache.test.mjs` 与 daemon 缓存测试覆盖，尚未做打包应用端到端。
  > 2026-11-22 完成：新增 `e2e/mock-simulation-cache.spec.ts`，打包产物上 1 passed（47.8s）。
  > 用 1 条 mock 职位 + 本地 LLM stub：第一次模拟运行列表/详情各请求一次模型；停止后
  > 第二次运行从 worker 日志等到「缓存命中 > 0、请求模型 0」，且 stub 的请求总数不变。
  > 日志经 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE=1` 写入隔离运行时目录，断言不依赖时序。
- [x] 8.3 `openspec validate add-ai-filter-verification --strict` 通过
- [x] 8.4 `pnpm test:unit` 全绿、`pnpm test:coverage` 不低于门槛、`pnpm verify` 与类型棘轮不超基线。验证（11-21 基线）：单测 2146 passed | 11 skipped；coverage 行 85.81%；verify 通过；类型棘轮 114 = 基线
- [x] 8.5 更新 `packages/mock-boss-site/README.md` 与相关文档：正式包预览入口、本地服务、daemon 快照与缓存表、LRU/失效规则、dry-run 只读边界
- [x] 8.6 处理与 `add-prompt-and-filter-tooling` 的冲突：移除「职位匹配测试窗口」delta、取消对应任务勾选并注明由 mock 预览取代。验证：两个变更的 `openspec validate --strict` 都通过
- [x] 8.7 手工走查：正式包中用真实 `llm.json` 批量评估 5 个职位 → 再次评估命中缓存 → 改 Prompt 回到待AI评估 → 模拟运行复用缓存（结果可在用户打开的预览中查看） → 业务库无新增开聊/标记记录。
  > 2026-11-22 干净重跑（Prompt 加唯一标记 `【重跑A】`）：同 5 个职位连跑两次，
  > 第一次 `ai-eval-done` cached 0 / requested 10（5 列表 + 5 详情），缓存表新增 10 行；
  > 第二次 cached 10 / requested 0，0.5 秒完成，缓存表新增 0 行，两次 promptHash 同为
  > `66c3a577…`。改 Prompt 后 `preview-prompt-state` 的 `jobsWithResult` 全部为 0；
  > 恢复原 Prompt 后为 10。模拟运行 `worker-llm-list` cached 9 / requested 1；
  > 当天 `chat_startup_log` / `mark_as_not_suit_log` 均 0 新增。
  > 注意：确认框的「缓存命中」数字不可作为判据（预检不查详情缓存，见 KI-43），
  > 以 `ai-eval-done.counts` 为准。
- [x] 8.8 合并 11-22 增量提交后重跑全量单测、coverage、打包 E2E。`bfadcaef` 时全量单测因 better-sqlite3 ABI 被运行中的 Electron 占用未执行；`fix-ai-salary-interval-semantics` 3.5 仍未勾。
  > 2026-11-22 完成：退出 Electron 后 `pnpm test:unit` 196 文件、2157 passed / 11 skipped；
  > `pnpm test:coverage` 行覆盖率 85.32%（门槛 80%）。`build:unpack` 后定向跑
  > `正式包中预览入口可见，AI 模式可多选并打开评估确认` 1 passed（按 CLAUDE.md 不跑
  > 全量 E2E）。模拟运行复用缓存仍单独记在 8.2b。
- [x] 8.9 复核实现与 OpenSpec 差异并回写 proposal/design/specs/tasks：缓存开关、取数顺序、缓存 key 版本、评估文案、unknown 缓存。验证：`openspec validate --strict` 通过

## 9. 2026-11-22 增量回写

- [x] 9.1 缓存开关：新增「使用缓存结果」（默认勾选）；取消勾选时 `skipCacheRead` 跳过读取、全部重新请求，新结果仍回写覆盖缓存；任务状态补 `useCache` 与 `pendingJobIds`。验证：`llm-job-filter-cache` / `ai-filter-verification` 单测通过（`dec3241f`）
- [x] 9.2 评估文案与状态：待AI评估、AI正在评估、AI评估结果来自缓存、待详情评估、详情评估中；未使用缓存时旧结果不直接展示。验证：`verify:ai-verification-ui` 与正式包 E2E 通过（`dec3241f` / `495fa7f0`）
- [x] 9.3 取数顺序统一：daemon 快照 → sqlite3 CLI → 随包 JSON；开发态等首个快照，正式服务监听前取一次并定期刷新。验证：`preview:check`、`smoke`、`verify:parity` 通过（`495fa7f0`）
- [x] 9.4 缓存 key 加入 `LLM_FILTER_PROMPT_VERSION`：只改 system 判定口径时旧结果不再命中。验证：`llm-job-filter-cache` / `ai-filter-verification-cache` 单测通过（`bfadcaef`）
- [x] 9.5 信息不足（unknown）也写入验证缓存；业务侧 `ai_match_record` 仍不落 unknown。验证：缓存包装层单测覆盖
- [x] 9.6 将上述决策回写 proposal/design/specs/tasks，并保留代码/接口/表名中的 `verification` 标识。验证：`openspec validate --strict` 通过
