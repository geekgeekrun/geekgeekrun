# mock-boss-site

本地 Mock 的 BOSS 直聘职位列表页，用来调试 `geek-auto-start-chat-with-boss` 的
自动开聊流程。页面结构、Vue 实例字段和 wapi 路径都对齐真实站点。

职位数据默认由 dev server **直接只读查询本程序的运行时职位库**
（`server/job-source.mjs`）；库不存在或没有可用记录时，回退到仓库内置的
`data/jobs.json`（当前 62 条初始职位，E2E 的空库场景就靠它）。不写数据库；
库里有新职位，刷新页面即可看到（默认 5 秒缓存）。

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
| `MOCK_JOBS_SOURCE` | `auto` | `auto` 先读库失败回退 JSON；`db` 只读库；`json` 强制用内置数据 |
| `MOCK_JOBS_DB` | `$GEEKGEEKRUN_HOME/storage/public.db` | 直接指定要读的 `.db` 文件 |
| `MOCK_JOBS_JSON_PATH` | `data/jobs.json` | 指定 JSON 模式读取的数据文件；测试可用临时数据集 |
| `MOCK_BOSS_CONFIG` | 空 | 筛选预览使用的配置路径；配置页「测试筛选条件」会指向临时配置文件 |
| `MOCK_JOBS_COUNT` | `300` | 读库时最多取多少个职位（JSON 模式不截断）；配置页「测试筛选条件」拉起的预览实例固定取 500 |
| `MOCK_JOBS_MIN_COUNT` | `1` | 读库时至少要有多少条可用职位；默认 1 表示只要有职位就用库，低于该值时 `auto` 回退 JSON、`db` 模式报错 |
| `MOCK_JOBS_CACHE_MS` | `5000` | 数据缓存时长；设为 `0` 则每次请求都重读 |

> 读库依赖本机的 `sqlite3` 命令行工具；没有的话先安装（macOS 自带）。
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
  `jobFilterMatchType=ai` 时本地无法预测模型结果，只展示「AI 判定」提示。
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
```

`verify:automation` 会用一个临时 `GEEKGEEKRUN_HOME` 和临时浏览器 profile，
在 `newChatStartup` 钩子处主动中止；投递请求打到 mock 页面自己的
`friend/add.json`，不写库、不联系任何人。

加上 `MOCK_VERIFY_FILTERS=1` 会再写一份带城市/经验筛选的临时配置，
覆盖脚本操作城市弹窗与下拉的路径：

```bash
MOCK_VERIFY_FILTERS=1 pnpm --filter mock-boss-site verify:automation
```
