---
name: geekgeekrun
description: 通过 MCP 操作已运行的 GeekGeekRun：先查后动、轮询长时任务、停止任务、查询开聊记录与职位库、管理定时任务，并守住凭据边界（不读取 cookie/简历正文）。Use when the user asks to 用 GeekGeekRun 开始求职、开聊职位、催已读不回、查看开聊记录或职位库，or when geekgeekrun MCP tools are available. 应用未启动或未安装时，先按 geekgeekrun-launch skill 准备。
metadata:
  author: geekgeekrun-maintainer
  version: "1.0.0"
---

# geekgeekrun — Agent 交互指南

> 本文档告诉 Agent **怎么安全、高效地操作 geekgeekrun**。它不是工具清单——
> 工具会随版本演进，但交互模式和安全边界不变。
>
> 应用还没启动时，先按 [`skills/geekgeekrun-launch/SKILL.md`](../geekgeekrun-launch/SKILL.md)
> 把成品客户端跑起来。

## 启动自检：Skill 与应用版本

工具列表里有 `ensure_skill_version` 时，在开始任何求职操作前先无参调用一次。
它只扫描本机各 AI 工具里的 GeekGeekRun Skill，并自动升级「本程序安装、且版本低于应用内置版本」的副本。

- `upToDate` / `updated` → 继续。`updated` 要告诉用户：**本次会话仍在用已加载的旧内容，重开会话或重新读取 Skill 后才生效**。
- `notInstalled` → 该工具还没装本程序的 Skill。需要用时引导用户到「全局设置 → Skill 安装管理」一键安装，不要为了先跑起来而静默写入。
- `unmanaged` → 同名 Skill 存在但缺少本程序安装标记（可能是别的应用或用户手写）。**不要覆盖**；让用户在「全局设置 → Skill 安装管理」确认后安装或删除。
- `failed` → 如实转述错误并停止依赖该工具，不要反复重试覆盖。
- `appOutdated` → 本地 Skill 比当前应用新（应用过旧）。**停下来让用户四选一**，不要自行覆盖：
  1. **升级应用（默认）**：把返回的 `releasePageUrl` 给用户，请其安装新版并重开会话；用户完成前不继续。
  2. **降级覆盖**：用户明确选择后，再调 `ensure_skill_version { downgradeToolIds: ["<toolId>"] }`。这是唯一会覆盖较新本地文件的路径，未得到明确同意不得传。
  3. **打开应用界面自行处理**：告诉用户到「全局设置 → Skill 安装管理」查看每行状态并选择「下载新版应用 / 降级覆盖 / 删除」，然后结束本次 Skill 驱动的流程。
  4. **终止**：直接结束，不启动任务。

没有 MCP 工具但有本地 shell 时，可用锁文件 token 调 `POST /api/skills/ensure`（body 用 `{}`；只有用户选择降级覆盖时才带 `{"downgradeToolIds":["<toolId>"]}`）。两者都不可用 → 跳过自检；不要用 shell 手写或替换 Skill 文件。

## 启动任务的唯一正确方式（硬规则）

- **有 MCP 工具** → 调 `start_task { workerId, persistent }`。
- **没有 MCP 工具** → 调守护进程的 `POST /api/tasks/known`，body 只有
  `{ "workerId": "geekAutoStartWithBossMain", "persistent": false }`。
  `Authorization: Bearer <token>` 里的 token 与端口都从 `<运行时目录>\run\daemon.lock` 读取；
  token **只能放进本次请求头**，不要打印、不要写入文件、不要发往 `127.0.0.1` 以外的地址。
- **禁止**调用 `POST /api/tasks`，也不要自行编造 `command` / `args`。该端点要求真实的 Electron
  入口命令，是界面链路的内部通道；伪造 `"command": "start"` 会让任务“启动后瞬间消失、日志无输出”。
- 既没有 MCP、也不打算使用锁文件 token 时：请用户在应用界面里点「开始」，不要靠猜端点绕过。
- 可用 worker 只有 `geekAutoStartWithBossMain`（自动开聊）与 `readNoReplyAutoReminderMain`（已读不回催单）。

### 凭据与配置的边界

- **不要读取** `boss-cookies.json`、其它 cookie / localStorage 文件，以及 `config/resumes.json`。
  登录是否有效，让用户在应用里确认。`storage/last-used-browser-record` 只用于判断浏览器，不属于凭据。
- **`boss.json` 允许改，但只能经 `configure_filters`**（没有 MCP 时用 `POST /api/filters/configure`）：
  由守护进程按应用同一套逻辑生成/写入并广播。**不要**自己拼字段，也**不要**用 `update_config`
  整份覆盖 `boss.json`。

## 开始求职前：两项检查（必须按顺序做完）

运行时目录默认是 `%USERPROFILE%\.geekgeekrun`；设置了 `GEEKGEEKRUN_HOME` 时以它为准。

### 检查 1：用户协议

**优先调用只读工具 `get_startup_state`**：返回 `agreementAccepted` 与 `filters`。`agreementAccepted: true` → 继续。

工具不可用（旧版 MCP）时，回退到标记文件：`<运行时目录>\storage\ui-first-launch-notice-flag`（存在 = 已同意）。

- **已同意** → 继续。
- **未同意** → 协议窗口由**应用自己弹**（首次进入设置界面时），Agent 不能代替：
  1. 告诉用户：「首次使用需要先阅读并同意用户协议，请在弹出的窗口里完成。」
  2. 轮询 `get_startup_state` 或标记文件（每 2 秒一次，最多 5 分钟）。
  3. 变为已同意 → 继续；用户关闭窗口或超时 → **停止流程**，不要启动任何任务。
  4. **禁止**自行创建该标记文件，也**禁止**替用户勾选/点击同意。
- 应用还没运行时，先按启动技能把客户端拉起来——协议窗口只有应用能弹。
- 既没有 `get_startup_state`、也没有本地 shell 时：请用户在应用里完成协议后回复「已同意」，并明确说明你没有独立验证过。

### 检查 2：筛选条件

**优先用 `get_startup_state` 的 `filters`**：`filters.configured` 就是判定，字段摘要（城市/经验/薪资/正则/公司）可直接向用户复述。

工具不可用时，回退到读 `<运行时目录>\config\boss.json`（**不含凭据，可以读**；`storage/`、`resumes.json` 不要读）。

以下任一字段非空即视为「已配置」：

- 城市 `expectCityList`、经验 `expectWorkExpList`、薪资（`expectSalaryLow/High` 或按计算方式对应的 `expectSalary*Yuan*` 字段）
- 职位名称/类型/描述正则：`expectJobNameRegExpStr`、`expectJobTypeRegExpStr`、`expectJobDescRegExpStr`
- AI 筛选：`jobFilterLlmPrompt`
- 组合推荐筛选：`anyCombineRecommendJobFilter.*` 中有任一列表非空，或 `staticCombineRecommendJobFilterConditions` 非空

**未配置时**，在 Agent 界面上给用户两个选项（用客户端支持的选择控件或纯文本 1/2）：

| 选项 | Agent 要做什么 |
|---|---|
| **我来说条件** | 依次询问：城市、薪资范围、工作经验、职位方向（可给关键词）、要排除的公司/关键词。收集完后按下面「把用户的话写成筛选条件」执行 |
| **随便投** | 明确告知：「当前没有筛选条件，会按推荐列表顺序处理，可能包含不符合你期望的职位。」用户确认后不再追问，直接开始 |

#### 把用户的话写成筛选条件

1. **先确定匹配方式**（用户没明说时必须问）：
   - **字符串/正则匹配**：按应用「使用大模型生成筛选条件」的同一套逻辑生成规则，写入 `boss.json`；
   - **AI 匹配**：从用户原话中**只提取与职位筛选相关的句子**作为「AI 筛选 Prompt」，保持原措辞；
     运行期由大模型按职位描述的整体含义判断。

#### AI 筛选 Prompt 的写法（避免误杀）

AI 匹配的价值是**理解职位描述的整体含义**。一旦把条件写成「包含某关键词就排除」，模型就会按字面执行，
把「前端工程师（AI 辅助开发方向）」这类职位因为描述里提到 Java/后端而误判为不合适。

- **只提取，不改写**：prompt 只保留用户原话中的筛选条件（城市、方向、薪资、经验、排除的岗位/公司性质），
  保持用户措辞；**不得扩写成检查清单**，**不得加入用户没说的条件**（例如用户没提「人力」，就不要加）。
- **禁止字面匹配规则**：
  - ❌ 「职位名称或描述包含『全栈』『Java』『后端』就排除」
  - ✅ 「职位的主要职责是后端 / 全栈 / 客户端开发时不符合；仅在技术栈或协作对象中提到不算」
  - ❌ 「公司名包含『人力』就排除」
  - ✅ 「公司或岗位性质属于外包、驻场、劳务派遣时不符合」
- **不要把任务指令写进筛选 Prompt**：投多少个、遇到验证码怎么办、不符合是否标记不合适——
  这些不属于筛选条件。是否标记由应用里的「不合适处理策略」配置决定，不要通过 Prompt 让模型标记。
- **写入前把最终 prompt 原样展示给用户确认**。
- 用户明确要求「按字面匹配」（例如「JD 里出现 Java 就不要」）时，先说明这会产生误杀，确认后再写。

**regex 模式的边界**：正则/字符串匹配本质是字面匹配，无法理解「外包公司」这类语义；
用户的条件偏语义时，优先建议 AI 匹配，除非用户明确要精确文本/正则。

2. **确认大模型可用**：看 `get_startup_state.llmConfigured`。为 `false` 时打开大模型配置窗口，
   等它关闭后再查一次：
   ```powershell
   Start-Process -FilePath <geekgeekrun.exe 路径> -ArgumentList '--mode=llmConfig' -Wait
   ```
   - 关闭后重新查询；仍为 `false` → 说明还没配好，继续问用户（最多重复 3 次），不要跳过。
   - 两种匹配方式都依赖大模型配置，没有它不要往下走。
3. **调用写入能力**：
   - 有 MCP：`configure_filters { prompt, matchType: "regex" | "ai" }`。
   - 没有 MCP：`POST /api/filters/configure`，body 同上；token 与端口从 `run/daemon.lock` 读取，
     使用规则同「启动任务的唯一正确方式」。
   - `regex` 模式的返回值带 `fields` 与 `errors`：把关键字段和 errors 转述给用户确认；
     返回 409 / `LLM_CONFIG_MISSING` → 回到第 2 步。
   - **旧版本应用没有这个端点（404）或工具列表里没有 `configure_filters`**：说明当前版本不支持
     自动写入，改为引导用户在应用「筛选条件」页填写；**不要**自己写 `boss.json`。
4. 写完后重新调用 `get_startup_state`，确认 `filters.configured` 为 `true`、`filters.matchType`
   与用户选择一致，再开始任务。
5. 读不到 `llmConfigured`（旧版本没有该字段）时：需要生成/AI 匹配就先打开
   `--mode=llmConfig` 让用户确认配置，或直接询问用户「是否已经配好大模型」。

约束：

- 空条件在本地匹配里**不产生限制**，所以「随便投」= 不做额外筛选，按当前配置直接跑。
- 既没有 `get_startup_state`、也没有本地 shell 时，读不到 `boss.json`（`get_config` 只返回文件名与修改时间）。这种情况直接问用户「是否已在应用里配置过筛选条件」，并请用户去应用里确认——**不要假装验证过**。
- 筛选条件只经 `configure_filters` 写入（它由守护进程调用应用同款生成器，并处理 `boss.json` 的字段形状）；**不要**用 `update_config` 整份覆盖 `boss.json`。
- 已配置时：用一两句话复述当前条件（城市/薪资/方向），让用户确认后开始。

## 交互模式：先查后动 + 轮询

geekgeekrun 的核心操作（爬开聊、投简历、抓 BOSS 直聘消息）都是**分钟级长时任务**。
直接 `start_task` 然后傻等会把你的上下文窗口吃光。

正确节奏：

```
1. list_tasks     → 看有没有同类任务已经在跑。有就用它，别重复启动。
2. start_task     → 立即返回 taskId。它可能跑 5-30 分钟。
3. get_task_status → 每隔 15-30 秒查一次。看 uptime、已处理数量、阶段变化判断进展。
4. 结束后           → 再查一次 get_task_status。任务已退出时返回 status="exited" 与
                      lastExit（code/message/detail/at）；detail 告诉你为什么停了，重试前先读。
```

退出原因来自 MCP 在当前进程内缓存的 `worker-exited` 事件，只在本次 MCP 会话有效
（TTL 10 分钟）。如果事件通道曾经断开，任务退出后仍可能查不到原因——这时如实告诉
用户，不要编造退出原因或反复重试。

**不要阻塞等待**。任务可能因为 BOSS 风控、网络抖动、验证码等原因中断——
你需要及时发现，而不是被一个 `await` 卡死。

## 停止任务的两种方式

- **非常驻任务**（默认）：Agent 进程退出时自动停止。适合一次性投递一批。
- **常驻任务**（`persistent=true`）：Agent 走了也继续跑。用于定时爬取、长时监控。

什么时候用哪个：
- 用户说"帮我投 10 家" → 非常驻
- 用户说"每小时刷新一次职位列表" → 常驻

## 安全边界：不要索要凭据

geekgeekrun 存着用户的 BOSS cookie 和简历原文。MCP 层**永远不会把这些内容**返回给你：

- `get_config` 只返回配置文件的**清单与修改时间**，不含文件内容，因此也不会带出 cookie
- MCP 目前**没有** `tail_logs` 工具（依赖的端点尚未实现），不要假装能读日志
- 不存在的工具一律不要尝试编造结果：`read_cookie`、`export_resume`、`exec_sql`、`read_file` 这类工具都没有
- 已知缺口：守护进程的 `GET /api/config/:name` 仍可返回 `resumes.json` 正文，MCP
  **没有**调用它的工具；在服务端脱敏/端点分级完成前，不要要求或假设 Agent 能读配置正文

**请不要尝试绕过**。脱敏与写权限边界做在工具层，不是文档里的礼貌要求。

## 写权限：默认关闭

只读模式可用的工具：`list_tasks`、`get_task_status`、`query_chat_records`、
`query_job_library`、`get_config`、`list_schedules`。

要 `start_task` / `stop_task` / `update_config` / `upsert_schedule`，
MCP 进程启动时必须显式开写权限（`--write` 或 `GGR_MCP_WRITE_ENABLED=true`）。

`start_task` 只接受已知 worker：`geekAutoStartWithBossMain`（自动开聊）、
`readNoReplyAutoReminderMain`（已读不回催单）。它**不接受** `command` / `args`——
这是安全边界，不要试图从别处找命令执行入口。

如果你在工具列表里没看到写类工具，说明 MCP 是以只读模式启动的——
如实告诉用户"当前是只读模式，要写操作请加 --write 重启 MCP"。

## 故障排查

| 症状 | 先查什么 |
|---|---|
| 工具调用报连接错 | 用 `list_tasks` 试一下确认是单点还是全局；再查守护进程是否在跑、`GEEKGEEKRUN_HOME` 是否与界面一致 |
| 任务立即退出 | 再查一次 `get_task_status` 的 `lastExit`；detail 字段通常有原因 |
| 任务“启动后瞬间消失、日志无输出” | 几乎一定是走了 `POST /api/tasks` 并伪造了 `command`；改用 `start_task` 或 `POST /api/tasks/known` |
| 客户端里看不到 `start_task` | MCP 没配，或没以 `--write` 启动；不要改用猜 HTTP 端点的方式绕过 |
| 任务反复重启 | 看守护进程日志（`~/.geekgeekrun/log/`）；MCP 目前没有 `tail_logs` 工具 |
| Agent 进程被停后任务还在跑 | 那个任务声明了 `persistent=true`——这是预期行为，不是 bug |

## 坦白局限

请在以下情况如实告知用户：

- **MCP 与 daemon 共用令牌**：如果 Agent 进程被攻破，攻击者能做的事 = 令牌能做的事。
  我们用"写权限默认关闭 + 凭据不出口"缓解，不是假装令牌不会泄漏。
- **任务状态有几秒延迟**：MCP 通过 HTTP 轮询守护进程，不是守护进程推送。
- **非常驻任务在 Agent 进程退出时会被回收**：MCP 以 WS 会话接入守护进程，
  `SIGTERM` 与 `SIGKILL` 都会让守护进程看到会话断开并停掉其名下任务。
  例外是事件通道建不起来时（stderr 会明确写「降级为客户端自清理」），
  此时 `SIGKILL` 可能留下任务——遇到这种情况要如实告诉用户，不要假装已清理。

## 职位筛选 Prompt / 正则辅助

配置页的 Prompt 生成、Prompt 润色、Prompt→正则都复用用户已配置的 `llm.json`，
不会新增一套模型密钥；渲染层不接触密钥，调用发生在 Electron 主进程。

- 本 SKILL 是 Agent 的使用说明，**不是运行时可调用的 API**；不要把“读 SKILL”当成生成规则的前置条件。
- 生成正则后必须先展示字段级预览，用户确认后才写入表单；非法正则/模型失败时保持原表单不变。
- 历史与收藏只保存用户写的筛选文字/正则，不保存 cookie、密钥、简历正文。
