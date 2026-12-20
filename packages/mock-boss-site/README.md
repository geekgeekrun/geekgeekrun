# mock-boss-site

本地 Mock 的 BOSS 直聘职位列表页，用来调试 `geek-auto-start-chat-with-boss` 的
自动开聊流程。页面结构、Vue 实例字段和 wapi 路径都对齐真实站点。

职位数据按固定顺序读取（`server/job-source.mjs`，开发态与正式包的本地服务一致）：
优先向守护进程要只读快照（`GET /api/preview/job-snapshots`），拿不到时用本机
`sqlite3` CLI 直接读运行时职位库，最后才回退仓库内置的 `data/jobs.json`
（当前 62 条初始职位，E2E 的空库场景就靠它）。不写数据库；库里有新职位，
刷新页面即可看到（默认 5 秒刷新）。守护进程快照这条路不依赖 `sqlite3` CLI，
Windows 上也能拿到职位库。

脱敏在读取 / 生成时完成：招聘者姓名统一成「招聘者」，头像与公司 logo 丢弃，
职位 / 招聘者 / 公司 / 地址 id 换成 `mock-*`；职位描述、经纬度、公司名、
地址、职位名保留；地图 URL、公司介绍移除。

详情里的 BOSS 活跃度取自 `boss_active_status_record` 的 `lastActiveStatus`
（同一 BOSS 取最新一条）；没有记录或值为空时返回 `null`，页面不展示，
脚本会按「未知活跃度」处理。不再用 `boss_info_change_log` 里的旧文案兜底。

- 技术栈：Vue 2.7 + Vite（Vue 2 的 `__vue__` 是自动开聊脚本读取职位数据的入口）
- 默认地址：`http://127.0.0.1:5180/web/geek/jobs`
- 数据库：`$GEEKGEEKRUN_HOME/storage/public.db`（默认 `~/.geekgeekrun/...`）

## 启动

先在仓库根安装依赖，然后：

```bash
pnpm --filter mock-boss-site dev
```

可调的环境变量：

| 变量 | 默认 | 作用 |
|---|---|---|
| `MOCK_JOBS_SOURCE` | `auto` | `auto` 依次尝试 daemon 快照 → `sqlite3` 读库 → JSON；`db` 只读库（daemon 优先，读不到报错）；`json` 强制用内置数据 |
| `MOCK_JOBS_DB` | `$GEEKGEEKRUN_HOME/storage/public.db` | 直接指定要读的 `.db` 文件 |
| `MOCK_JOBS_JSON_PATH` | `data/jobs.json` | 指定 JSON 模式读取的数据文件；测试可用临时数据集 |
| `MOCK_BOSS_CONFIG` | 空 | 筛选预览使用的配置路径；配置页「测试筛选条件」会指向临时配置文件 |
| `MOCK_RUN_CONFIG` | 空 | 模拟运行的不可变配置快照路径；运行期间预览优先读它，运行结束回到 `MOCK_BOSS_CONFIG` |
| `MOCK_JOBS_COUNT` | `300` | 读库时最多取多少个职位（JSON 模式不截断）；配置页「测试筛选条件」拉起的预览实例固定取 500 |
| `MOCK_JOBS_MIN_COUNT` | `1` | 读库时至少要有多少条可用职位；默认 1 表示只要有职位就用库，低于该值时 `auto` 回退 JSON、`db` 模式报错 |
| `MOCK_JOBS_CACHE_MS` | `5000` | 数据缓存时长；设为 `0` 则每次请求都重读 |

> daemon 快照是首选路径，不需要 `sqlite3` CLI；只有在守护进程未启动、
> 需要兜底读库时才用到 CLI（macOS 自带，Windows 需自行安装）。
> 数据库只读打开，不会影响正在运行的守护进程。

### 内置初始数据

`data/jobs.json` 默认由 `scripts/generate-initial-jobs.mjs` 从本机职位库随机抽取
50 条（默认 30 条前端开发工程师 + 20 条其他职位），再复用同一套构建逻辑脱敏。
当前仓库内的文件为 62 条（50 条生成 + 12 条指定真实职位）；重新生成会覆盖为 50 条。
需要重新生成时：

```bash
pnpm --filter mock-boss-site generate:initial-jobs
# 或指定数量 / 随机种子
node packages/mock-boss-site/scripts/generate-initial-jobs.mjs --frontend 30 --others 20 --seed 20261107
```

## 让自动开聊脚本跑在 mock 页面上

脚本通过环境变量 `GEEKGEEKRUN_MOCK_BOSS_URL` 切换站点根：

```bash
GEEKGEEKRUN_MOCK_BOSS_URL=http://127.0.0.1:5180 pnpm start
```

环境变量要设置在**守护进程**上（worker 会继承）；已经开着的守护进程需要重启。
不设置时仍走真实 `https://www.zhipin.com`。

### 不想写真实数据库

mock 页面本身不落库，但自动开聊的「开聊 / 不合适 / AI 匹配」记录仍会经过
守护进程写入运行时库。要彻底隔离，给一次运行指定临时运行时目录：

```bash
GEEKGEEKRUN_HOME=/tmp/ggr-mock-runtime \
GEEKGEEKRUN_MOCK_BOSS_URL=http://127.0.0.1:5180 \
pnpm start
```

首次启动会用模板生成一份默认配置；要测 AI 筛选，把真实的
`~/.geekgeekrun/config/llm.json` 复制过去即可。

注意：隔离只针对**写入**。mock dev server 默认仍要读真实职位库；如果它也继承了
同一个临时 `GEEKGEEKRUN_HOME`，要么单独指定库路径，要么直接用内置数据：

```bash
MOCK_JOBS_DB=$HOME/.geekgeekrun/storage/public.db pnpm --filter mock-boss-site dev
MOCK_JOBS_SOURCE=json pnpm --filter mock-boss-site dev
```

## 页面能力

- **翻页加载**：滚动到底部自动加载下一页，`__vue__.hasMore` 与真实站点一致。
- **职位搜索**：搜索框输入关键词后回车/点搜索，会请求
  `/wapi/zpgeek/search/joblist.json` 并按职位名、公司名过滤（假搜索）。
- **详情联动**：点击左侧卡片请求 `/wapi/zpgeek/job/detail.json`，
  右侧 `.job-detail-box` 的 `__vue__.data` 更新为
  `{ jobInfo, bossInfo, brandComInfo }`。
- **立即沟通**：点击后请求 `/wapi/zpgeek/friend/add.json?jobId=...`，展示与真实
  站点一致的全局遮罩「已向BOSS发送消息」，带「留在当前页」「继续沟通」两个按钮；
  不会联系任何人。
- **标记不合适**：入口只在两个求职期望 tab（`.not-suitable`）出现；点击后展示
  「选择原因，减少不合适职位推荐」弹窗，原因来自 `negativefeedback/reasons.json`，
  确定后 POST `negativefeedback/save.json`。
- **筛选预览**：每张列表卡片底部展示当前 `boss.json` 下脚本的处置结果，且只有一个
  标签：`🍀 开聊` / `❌ 标注不合适`（另附全部命中原因与标记处置）/
  `⭕️ 跳过 - 不查看详情` / `⭕️ 跳过 - 查看详情后，不做任何事情`。条件与处置策略直接
  复用脚本的 `filter-evaluator.mjs` / `not-suit-reasons.mjs`，不是另写一套。
  标记处置随当前列表变化：只有期望推荐 tab 的详情页有「不合适」入口，推荐 /
  搜索列表下配置成 BOSS 标记会降级为本地标记（与脚本的兜底一致），卡片上会标出降级原因。
  `jobFilterMatchType=ai` 时可在预览页勾选多个职位，点「AI 评估所选」按主流程的
  「列表粗筛 → 详情复核」两阶段调用模型，并在卡片/详情展示通过、不通过、信息不足
  与匹配理由；结果按内容哈希缓存在 daemon 数据库，Prompt、模型或职位字段变化后
  自动回到待评估。
- **字段高亮**：列表和详情的职位名称、职位类型、工作地、工作经验、薪资、公司名称、
  活跃状态，以及详情里的职位描述，按当前配置标出命中/不命中：命中淡绿、不命中淡红。
  只改背景，不改原字体颜色；公司名仍按 `expectCompanies` /
  `blockCompanyNameRegExpStr` 做片段级高亮，整家公司不在白名单时整段淡红。
  列表卡片的职位类型标签（蓝色）按 `expectJobTypeRegExpStr` 高亮，详情里的活跃状态
  按 `markAsNotActiveSelectedTimeRange` 高亮。
- **筛选条**：URL 无关的城市/薪资/经验/学历/行业/规模下拉只为兼容脚本的
  `setFilterCondition` 流程，点击只改外观，不过滤数据。

### 刻意不做的部分

- 不加载真实图片、地图、埋点、登录 SDK，所有请求都在本机闭环。
- `pnpm preview` 只提供静态产物，不带 `/wapi` 假后端；请用 `pnpm dev`。

## 验证

### 开聊脚本 E2E

根目录的 Playwright E2E 已包含 `e2e/mock-auto-chat.spec.ts`：测试自己启动
mock 站点（`MOCK_JOBS_SOURCE=json`，不依赖本机职位库），用隔离运行时目录启动
打包应用，真实 worker 打开 mock 职位页并完成一次开聊，最后通过 mock 站点的
`GET /mock/state` 断言 `friend/add` 已到达。运行前提与其它 E2E 相同：

```bash
pnpm --filter geekgeekrun-ui build:unpack
env -u ELECTRON_RUN_AS_NODE pnpm exec playwright test mock-auto-chat.spec.ts --workers=1
```

### 手工冒烟

`smoke` / `verify:automation` 需要 mock dev server 已经在运行。

```bash
# 页面契约：Vue 实例字段、详情点击、沟通请求、滚动翻页、搜索
pnpm --filter mock-boss-site smoke

# 端到端：真实自动开聊脚本 mainLoop 完成首次职位详情读取 + Mock 投递后停止
pnpm --filter mock-boss-site verify:automation

# 筛选预览契约：开聊 / 标记 / 跳过 / AI 模式 / 公司高亮
pnpm --filter mock-boss-site preview:check

# 全量缓存命中：页面操作仍发生、模型 0 次、进度最终全部来自缓存
pnpm --filter mock-boss-site verify:ai-cache-page-ops
```

`verify:automation` 会用一个临时 `GEEKGEEKRUN_HOME` 和临时浏览器 profile，
在 `newChatStartup` 钩子处主动中止；投递请求打到 mock 页面自己的
`friend/add.json`，不写库、不联系任何人。

加上 `MOCK_VERIFY_FILTERS=1` 会再写一份带城市/经验筛选的临时配置，
覆盖脚本操作城市弹窗与下拉的路径：

```bash
MOCK_VERIFY_FILTERS=1 pnpm --filter mock-boss-site verify:automation
```

## AI 评估与正式包预览

`jobFilterMatchType=ai` 时，预览页顶部会出现多选工具栏：

- 勾选单个职位、全选当前列表或清空选择；
- 「AI 评估所选」先调预检接口，展示缓存命中数与预计新增模型调用数，确认后才开始；
- 列表阶段通过的职位再逐条做详情判定；卡片显示结果标签，详情面板显示见解、理由与匹配度；
- 结果按 `阶段 + 模型 + Prompt + 职位可见字段` 的哈希缓存在 daemon 的
  `ai_filter_verification_cache` 表；同一内容再次评估不请求模型；
- Prompt、模型或职位字段变化会得到新哈希，旧结果自动回到待评估；评估过程中
  Prompt 变化会停止后续请求并把任务标记为已取消；
- 缓存上限 10000 条、TTL 30 天，按 `last_used_at` 做 LRU 淘汰。

「用当前配置模拟运行」在 AI 模式下会：

- 先校验 `llm.json` 是否有可用模型；无效时引导打开模型配置窗口，但本次不自动继续；
- 通过后再弹额度确认（「取消运行」/「我已了解额度会被消耗，请继续运行」）；
- 确认后**只启动 worker 的浏览器，不自动打开 Electron 预览**；需要看 AI 结果时用
  「测试筛选条件」单独打开预览（已打开会实时刷新）；
- 点击时把配置写成一份独立的运行快照，worker 与运行中的预览都读它；运行期间在配置页
  改筛选条件不会影响当次运行，worker 被守护进程重启后也继续读同一份快照；
- worker 读写同一份缓存（`GEEKGEEKRUN_AI_FILTER_CACHE=readwrite`），命中的职位不再
  请求模型；缓存只替换模型调用，列表遍历、打开详情、开聊/标记仍会按判定真实发生。

运行期间左下角浮窗切换为只读进度视图：容器 `pointer-events: none`、整体透明度 75%，
不拦截脚本点击，展示「正在评估 / 待评估 / 已完成 / 共」与「来自缓存 / 全新评估」六项
计数。worker 通过 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL` 上报计数；运行结束后浮窗恢复
为可交互形态。真实运行不读写缓存，也不上报进度，仍不写开聊/标记等业务记录。

### 正式包中的本地预览服务

`pnpm --filter mock-boss-site build:prod` 会生成：

- `dist/`：Vite 静态产物；
- `server-dist/production-server.mjs`：单文件本地服务，提供静态页面、`/wapi`
  假后端与 `/mock/*`（含 AI 评估端点）。

正式包的 `electron-builder.yml` 通过 `extraResources` 把它们与 `data/jobs.json`
复制到 `resources/mock-boss-site/`。UI 主进程在打包环境用
`ELECTRON_RUN_AS_NODE=1` 启动该服务；开发环境仍用 Vite dev server。两者共用
`createMockApiHandler()`，响应一致性由 `pnpm --filter mock-boss-site verify:parity`
校验。

服务只绑定 `127.0.0.1` 与随机端口。职位数据优先向 daemon 的
`GET /api/preview/job-snapshots` 取只读快照；daemon 不可达或没有职位时回退到
随包的 `data/jobs.json`。

### 验证脚本

```bash
# 筛选预览纯函数契约
pnpm --filter mock-boss-site preview:check

# 开发与正式本地服务响应一致性
pnpm --filter mock-boss-site verify:parity

# AI 模式多选、确认弹窗、正则模式隐藏（真实浏览器，不调用模型）
pnpm --filter mock-boss-site verify:ai-verification-ui
```
