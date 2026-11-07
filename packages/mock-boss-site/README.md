# mock-boss-site

本地 Mock 的 BOSS 直聘职位列表页，用来调试 `geek-auto-start-chat-with-boss` 的
自动开聊流程。页面结构、Vue 实例字段和 wapi 路径都对齐真实站点。

职位数据由 dev server **直接只读查询本程序的运行时职位库**
（`server/job-source.mjs`），不生成快照文件、不写数据库；库里有新职位，
刷新页面即可看到（默认 5 秒缓存）。脱敏在每次读取时完成：招聘者姓名统一成
「招聘者」，头像与公司 logo 丢弃，职位 / 招聘者 / 公司 / 地址 id 换成
`mock-*`，地图 URL、经纬度、公司介绍、职位描述里的邮箱 / 手机号 / 外链移除。

- 技术栈：Vue 2.7 + Vite（Vue 2 的 `__vue__` 是自动开聊脚本读取职位数据的入口）
- 默认地址：`http://127.0.0.1:5180/web/geek/jobs`
- 数据库：`$GEEKGEEKRUN_HOME/storage/public.db`（默认 `~/.geekgeekrun/...`）

## 启动

```bash
cd packages/mock-boss-site
pnpm install --ignore-workspace   # 独立安装，不参与仓库 workspace 的 lockfile
pnpm dev
```

如果仓库根已经装好依赖，也可以在根目录执行 `pnpm install`，之后直接
`pnpm --filter mock-boss-site dev`。

可调的环境变量：

| 变量 | 默认 | 作用 |
|---|---|---|
| `MOCK_JOBS_DB` | `$GEEKGEEKRUN_HOME/storage/public.db` | 直接指定要读的 `.db` 文件 |
| `MOCK_JOBS_COUNT` | `300` | 最多取多少个职位 |
| `MOCK_JOBS_CACHE_MS` | `5000` | 数据缓存时长；设为 `0` 则每次请求都重读 |

> 读取依赖本机的 `sqlite3` 命令行工具；没有的话先安装（macOS 自带）。
> 数据库只读打开，不会影响正在运行的守护进程。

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

注意：隔离只针对**写入**。mock dev server 仍要读真实职位库，如果它也继承了
同一个临时 `GEEKGEEKRUN_HOME`，需要单独指定：

```bash
MOCK_JOBS_DB=$HOME/.geekgeekrun/storage/public.db pnpm --filter mock-boss-site dev
```

## 页面能力

- **翻页加载**：滚动到底部自动加载下一页，`__vue__.hasMore` 与真实站点一致。
- **职位搜索**：搜索框输入关键词后回车/点搜索，会请求
  `/wapi/zpgeek/search/joblist.json` 并按职位名、公司名过滤（假搜索）。
- **详情联动**：点击左侧卡片请求 `/wapi/zpgeek/job/detail.json`，
  右侧 `.job-detail-box` 的 `__vue__.data` 更新为
  `{ jobInfo, bossInfo, brandComInfo }`。
- **立即沟通**：点击后请求 `/wapi/zpgeek/friend/add.json?jobId=...` 并弹出一个
  mock 对话框；点「取消」关闭，不会联系任何人。
- **筛选条**：URL 无关的城市/薪资/经验/学历/行业/规模下拉只为兼容脚本的
  `setFilterCondition` 流程，点击只改外观，不过滤数据。

### 刻意不做的部分

- 不渲染 `.not-suitable`（「不合适」按钮）。脚本在按钮不存在时会退回本地标记；
  渲染它反而会让脚本去等 `negativefeedback/*.json` 的 UI 标记流程。
- 不加载真实图片、地图、埋点、登录 SDK，所有请求都在本机闭环。
- `pnpm preview` 只提供静态产物，不带 `/wapi` 假后端；请用 `pnpm dev`。

## 验证

`smoke` / `verify:automation` 需要 mock dev server 已经在运行。

```bash
# 页面契约：Vue 实例字段、详情点击、沟通请求、滚动翻页、搜索
pnpm --filter mock-boss-site smoke

# 端到端：真实自动开聊脚本 mainLoop 完成首次职位详情读取 + Mock 投递后停止
pnpm --filter mock-boss-site verify:automation
```

`verify:automation` 会用一个临时 `GEEKGEEKRUN_HOME` 和临时浏览器 profile，
在 `newChatStartup` 钩子处主动中止；投递请求打到 mock 页面自己的
`friend/add.json`，不写库、不联系任何人。

加上 `MOCK_VERIFY_FILTERS=1` 会再写一份带城市/经验筛选的临时配置，
覆盖脚本操作城市弹窗与下拉的路径：

```bash
MOCK_VERIFY_FILTERS=1 pnpm --filter mock-boss-site verify:automation
```
