---
name: geekgeekrun
description: 通过 MCP 操作 GeekGeekRun（BOSS直聘自动批量开聊/求职工具）：安装/启动客户端、准备浏览器、等待守护进程就绪；开始或停止批量开聊、轮询长时任务、查询开聊记录与职位库、管理定时任务、配置职位筛选条件（没有大模型时可直接写 boss.json 的正则/字符串），并守住凭据边界（不读取 cookie/简历正文）。Use when the user asks to 安装/打开/启动 GeekGeekRun、把客户端跑起来，或在 BOSS直聘 上找工作/求职/投简历/批量投递/批量开聊/自动开聊/筛选职位/催已读不回/查看开聊记录或职位库/配置筛选条件，or when geekgeekrun MCP tools are available or the daemon is not reachable. 用户没提 GeekGeekRun、但明确要在 BOSS直聘 上批量求职或自动开聊时，也使用本 Skill。
metadata:
  author: geekgeekrun-maintainer
  version: "1.0.0"
---

# geekgeekrun — Agent 交互指南

> 本文档告诉 Agent **怎么安全、高效地操作 geekgeekrun**。它不是工具清单——
> 工具会随版本演进，但交互模式和安全边界不变。
>
> 应用还没安装或没启动时，先看文末「准备与启动」一节，把成品客户端跑起来再回来。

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
- **`boss.json` 允许改**：职位来源列表、固定组合条件、求职期望、筛选条件、AI 匹配是否使用简历
  （`jobFilterUseResume`）等字段都可以直接读改写（本地文件，或 MCP `update_config`）。
  写之前先读完整文件，只改目标字段、其余原样保留；`boss.json` 不含凭据，可以读。
- **筛选条件有两条写入路径**：
  - 有大模型（`get_startup_state.llmConfigured === true`）时优先 `configure_filters`：
    它复用应用「使用大模型生成筛选条件」的同一套提示词与字段规范化；
  - 没有大模型、端点不可用，或用户只要几条明确的字符串/正则条件时，**直接写 `boss.json` 的字段**
    （见「路径 B」）。这条路径不需要任何模型，是正则/字符串筛选的正式路径，不是仅限旧版本。
- AI 匹配（`jobFilterLlmPrompt`）在运行期依赖大模型；没有大模型配置时不可用，不要承诺。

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
- 应用还没运行时，先按文末「准备与启动」把客户端拉起来——协议窗口只有应用能弹。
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
| **我来说条件** | 依次询问：城市、薪资范围、工作经验、职位方向（可给关键词）、要排除的具体公司（可选，仅限能点名的公司）或关键词。收集完后按下面「把用户的话写成筛选条件」执行；超出正则能力的条件要先告知会被丢弃并确认 |
| **随便投** | 明确告知：「当前没有筛选条件，会按推荐列表顺序处理，可能包含不符合你期望的职位。」用户确认后不再追问，直接开始 |

#### 把用户的话写成筛选条件

1. **先确定匹配方式**（用户没明说时必须问）：
   - **字符串/正则匹配**：规则是确定性的，写入 `boss.json`；有大模型时可交给 `configure_filters`
     生成，没有时由你直接写（路径 B）；
   - **AI 匹配**：从用户原话中**只提取与职位筛选相关的句子**作为「AI 筛选 Prompt」，保持原措辞；
     运行期由大模型按职位描述的整体含义判断。没有大模型配置时这条路不可用。

#### AI 筛选 Prompt 的写法（避免误杀）

AI 匹配的价值是**理解职位描述的整体含义**。一旦把条件写成「包含某关键词就排除」，模型就会按字面执行，
把「前端工程师（AI 辅助开发方向）」这类职位因为描述里提到 Java/后端而误判为不合适。

- **只提取，不改写**：prompt 只保留用户原话中的筛选条件（城市、方向、薪资、经验、排除的岗位/公司性质），
  保持用户措辞；**不得扩写成检查清单**，**不得加入用户没说的条件**（例如用户没提「人力」，就不要加）。
- **勾选「使用简历进行匹配」时不要把简历内容写进 Prompt**：应用会自动把已启用简历的 LLM 投影
  （技能/经历/学历等，已排除联系方式、生日、期望薪资）附在筛选请求里；Agent 不读取简历正文。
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

2. **选择写入路径**：

   | 路径 | 何时用 | 依赖 |
   |---|---|---|
   | **A：`configure_filters`** | 有大模型，用户要一句话生成规则或 AI 匹配 | `llmConfigured === true` |
   | **B：直接写 `boss.json`** | 没有大模型、没有该端点，或用户只要几条明确的字符串/正则 | 无（仅正则/字符串） |

   不要因为缺大模型就把用户打发去界面——正则/字符串筛选在路径 B 里完全可用。

#### 路径 A：configure_filters（需要大模型）

1. 看 `get_startup_state.llmConfigured`。为 `false` 时先问用户：
   - 愿意配大模型 → 打开配置窗口，关闭后重查，最多重复 3 次：
     ```powershell
     Start-Process -FilePath <geekgeekrun.exe 路径> -ArgumentList '--mode=llmConfig' -Wait
     ```
   - 不愿意配 → 正则/字符串改走路径 B；AI 匹配只能放弃并说明原因。
   - 读不到 `llmConfigured`（旧版没有该字段）时：要 AI 匹配就先打开 `--mode=llmConfig` 或直接问用户；
     只做正则则直接走路径 B。
2. 调用写入能力：
   - 有 MCP：`configure_filters { prompt, matchType: "regex" | "ai" }`。
   - 没有 MCP 但有 shell：`POST /api/filters/configure`，body 同上；token 与端口从
     `run/daemon.lock` 读取，使用规则同「启动任务的唯一正确方式」。
   - `regex` 模式返回 `fields` 与 `errors`：把关键字段和 errors 转述给用户确认；
     返回 409 / `LLM_CONFIG_MISSING` → 回到第 1 步。
   - `regex` 只覆盖字面字段；用户原话里的行业、公司规模/性质、「大厂/独角兽」等语义条件
     不会进入规则，按下面「先对齐能力边界」告知会被丢弃并确认。
   - 生成器当前不生成公司黑白名单；用户点名具体公司时，按「公司名筛选」规则在返回后直接补
     `blockCompanyNameRegExpStr`，白名单 `expectCompanies` 仍保持 `[]`。
3. 端点不存在（404）或工具列表里没有 `configure_filters`：**改走路径 B**；不要只让用户去界面。

#### 路径 B：直接写 boss.json（不需要大模型）

只适用于字符串/正则；AI 匹配必须在运行期调用大模型，没有配置时不可用。

**先对齐能力边界（只要最终走字符串/正则，无论路径 A 的 regex 还是路径 B）**：

正则/字符串只能做**字面**筛选。写入前把用户的条件逐条对照下表；超出能力的条件**必须明确
告诉用户「这些条件不支持，会被丢弃」并询问是否接受**。用户接受才继续；不接受就建议配置
大模型改用 AI 匹配，或让用户到界面手动填写。

| 用户的条件 | 能否用正则/字符串表达 | 处理 |
|---|---|---|
| 城市、工作经验、薪资区间、活跃度 | 能 | 写入对应字段 |
| 职位名称/类型/描述里的具体关键词 | 能 | 写名称/类型/描述正则 |
| 「不要外包/驻场/劳务派遣」 | 只能按字面 | 用下面的否定感知模板排除；说明这是字面匹配，可能误伤 |
| 具体公司名（如「不去软通动力、博彦科技」） | 能，仅限用户点名的公司 | 写入公司黑名单 |
| 行业（互联网/金融…）、公司规模、融资阶段、公司性质（国企/外企/上市公司）、「大厂/独角兽」 | **不能** | 告知将被丢弃，等用户确认 |
| 具体技术栈关键词（React、Vue、Go、Java 等） | 能按字面匹配名称/描述，但无法判断是不是**主要**技术栈 | 写入正则；提醒 JD 只是顺带提到也会命中，语义要求高时建议 AI 匹配 |
| 技术栈语义（主要使用 / 深度参与 / 只是了解 / 与我的简历匹配）、团队氛围、业务方向语义、成长空间 | **不能** | 告知将被丢弃，等用户确认 |
| 「不要全栈/后端/App」这类方向词 | 能按字面排除，但语义会误伤 | 可用名称/描述负向断言；先说明局限，语义要求高时建议 AI 匹配 |

确认时用一句话列出会被丢弃或只能近似表达的条件，例如：“正则匹配不表达『优先成都』的优先级，
四个城市会同等对待；『等等类似职位』只能按你列出的关键词做字面匹配，不能自动覆盖没列出的
相似岗位。这两点接受吗？”

技术栈关键词按字面写入时，建议和职位方向组合（例如名称正则 `前端` + 描述正则
`React|React\\.js|ReactJS`，`jobDetailRegExpMatchLogic: 1`），减少误伤；但它仍然只判断
「出现过」，无法判断「是不是主要技术栈」。

例如用户说「优先成都，西安、重庆、贵阳也可以；财务、会计、财会、出纳、审计等等类似职位；
总包 10w 或更高；5-10 年经验；排除外包、驻场、劳务派遣」，没有大模型时应：

- 能写入：城市 `["成都","西安","重庆","贵阳"]`（**没有优先级**，四城同等对待）、经验
  `["5-10年"]`、薪资类型 1 + 计算方式 2（年包）+ 下限 `10`、名称/描述正则
  （`财务|会计|财会|出纳|审计`；排除外包/驻场/劳务派遣用否定感知模板）；
- 必须告知：「优先成都」的优先级不表达；「等等类似职位」只能按上面列出的关键词字面匹配，
  不能自动覆盖没列出的相似岗位（需要更多岗位时让用户补充关键词，或改用 AI 匹配）；
- 公司白名单保持 `[]`；公司黑名单保持空（用户没有点名具体公司）。

**公司名筛选（硬规则）**：

- `expectCompanies`（公司白名单）**任何情况下都留空 `[]`**。不要根据「大厂/互联网/独角兽/不去外包」
  等描述生成公司白名单——公司主体太多，无法可靠枚举；填了只会把投递范围缩到这些名字。
- `blockCompanyNameRegExpStr`（公司黑名单）**默认留空**。只有用户明确点名具体公司时才填，
  用 `|` 连接这些名字，例如 `软通动力|博彦科技`。不要把「外包/驻场/劳务派遣」写进公司黑名单
  ——它们不是公司名，应放进名称/描述正则的排除模板；也不要从行业、规模、性质反推公司名。

**必须先拿到完整 `boss.json` 再改**（读改写方式见「职位来源与固定组合条件」的「读写方式」），
只改目标字段，其余原样保留。必设 `jobFilterMatchType: "regex"`；之前是 `"ai"` 的要改回来。

| 字段 | 作用 | 取值与判定 |
|---|---|---|
| `jobFilterMatchType` | 匹配方式 | `"regex"`；只有 `"ai"` 会走大模型，其余一律按 regex |
| `expectJobNameRegExpStr` | 职位名称正则 | 命中才通过；匹配 `jobName`；应用固定加 `im` 标志 |
| `expectJobTypeRegExpStr` | 职位类型/分类正则 | 命中才通过；匹配 BOSS 职位类型名（`positionName`），用官方分类名 |
| `expectJobDescRegExpStr` | 职位描述正则 | 命中才通过；匹配描述全文；应用已去掉换行 |
| `jobDetailRegExpMatchLogic` | 三个正则的组合 | `1`/省略 = 已填写的全部命中；`2` = 任一命中即可 |
| `expectCompanies` | 公司白名单 | **始终 `[]`，不要生成**；非空时只投这些公司，会大幅缩小范围 |
| `blockCompanyNameRegExpStr` | 公司黑名单 | 默认空字符串；仅用户点名具体公司时填，用 `|` 连接；不要写行业/外包等泛词 |
| `expectCityList` | 城市 | BOSS 城市名精确匹配（`深圳`，不是 `深圳市`）；`[]` = 不限 |
| `expectWorkExpList` | 工作经验 | 文案精确匹配：`在校生`、`应届生`、`1年以内`、`1-3年`、`3-5年`、`5-10年`、`10年以上`；`[]` = 不限 |
| `expectSalaryTypeList` | 计薪方式白名单 | `1`=月薪 K、`2`=元/月、`3`=元/周、`4`=元/天、`5`=元/时，至少一项；默认 `[1]`。只有五项全选且各类型区间都留空才完全不限制；`[]` 是无效配置，会拦下所有职位，不要写 |
| `expectSalaryCalculateWay` | 类型 1 的算法 | `1`=月薪 K，`2`=年包（万元/年） |
| `expectSalaryLow/High` 等 | 期望区间 | 类型 1 用 `expectSalaryLow/High`；类型 2-5 用 `expectSalaryMonthYuanLow/High`、`Week`、`Day`、`Hour`；区间有交集即通过，`null`/0 不设限 |
| `markAsNotActiveSelectedTimeRange` | 活跃度下限 | `0`=不筛选；`1`=半年前活跃 … `10`=3日内活跃；所选档位及更不活跃的都判为不匹配 |

**正则写法（很关键）**：

- 存**纯正则源码字符串**，不要带 `/.../` 定界符或 `i`/`m` 标志（应用会自己加 `im`）；
  JSON 里的反斜杠要转义，例如 `"\\d{3}"`。
- 写入前去掉首尾空白：只有全空白才被视为未配置，首尾空格会被当作正则的一部分。
- 空字符串 = 该维度不限制；不要用 `.*` 表示「不限」。
- 名称/类型/描述三个正则都是**白名单**（命中才通过）。排除必须写负向先行断言，但**不能**写
  `"^(?!.*(外包|驻场|劳务派遣))"` 这种朴素版本：名称/描述里常有「非外包」「不是外包」
  「不接受外包」「无需驻场」「外包勿扰」这类否定说法，朴素版本会把它们当成命中而误杀。
- **名称/描述**的排除词请直接用下面的模板（把 `外包|派遣|驻场` 换成用户要排除的词；写进 JSON 时
  `\s` 要写成 `\\s`）：
  ```text
  ^(?!.*(?<!(?:不(?![论管仅限止只])|无(?!论)|非|没|免|勿|拒绝|谢绝|杜绝)[^，。；;,.、！!？?\s]{0,4})(?:外包|派遣|驻场)(?!(?:勿|请勿|免谈|请绕行|绕行|谢绝|拒绝|不))))
  ```
  - 否定词到关键词之间最多隔 4 个字，且不能跨标点；「不要求学历，接受驻场」里的「驻场」不算被否定。
  - 同一段文字里只要还有一处**没被否定**的关键词，职位仍然会被排除。
  - 经 `configure_filters` / 配置页生成时，模型可以只写朴素版本，生成器会自动升级；
    **直接写 `boss.json` 没有这层升级**，必须用上面的模板。
  - 类型正则是 BOSS 官方分类名，不涉及这些否定说法，仍可用普通的 `^(?!.*(...))`。
  - 写入前用 Node 对模板做两个自测：对「公司承诺非外包，不驻场」应为 `true`，对「本岗位为外包驻场」应为 `false`：
    ```powershell
    node -e "const r=new RegExp(process.argv[1],'im'); console.log(r.test('公司承诺非外包，不驻场'), r.test('本岗位为外包驻场'))" "<模板>"
    ```
- 类型正则用 BOSS 官方分类名；用户只说「前端」这类泛称时，展开为
  `前端开发工程师|Web前端|H5前端|前端架构师` 等官方名称，或改用名称/描述正则。
- **写入前必须确认每个非空正则能被 JS 编译**。非法正则在「全部命中」模式下会被当作通过，
  等于规则失效。有 Node 时逐条校验：
  ```powershell
  node -e "new RegExp(process.argv[1], 'im')" "<正则>"
  ```
  没有 Node 就用当前 Agent 的运行时校验；编译不过就改到通过再写，不要写非法正则。

**写完确认**：

- 重新调用 `get_startup_state`，确认 `filters.configured === true`、`filters.matchType === "regex"`；
  旧版没有该字段时，重新读一遍 `boss.json` 确认已落盘。
- 向用户复述：名称/类型/描述各用了什么正则、公司黑白名单、城市/经验/薪资/活跃度限制。
- 不要为了验证筛选效果去启动任务或联网请求 BOSS。

约束：

- 空条件在本地匹配里**不产生限制**，所以「随便投」= 不做额外筛选，按当前配置直接跑。
- 既没有 `get_startup_state`、也没有本地 shell 时，读不到 `boss.json`（`get_config` 只返回文件名与修改时间）。这种情况直接问用户「是否已在应用里配置过筛选条件」，并请用户去应用里确认——**不要假装验证过**。
- 已配置时：用一两句话复述当前条件（城市/薪资/方向），让用户确认后开始。

## 简历库与 AI 匹配（多简历）

feature 后简历是**简历库**：入口在「全局设置 → 简历维护」，支持多份简历、启用开关、别名和「从文件解析简历内容」导入；没有「默认简历」。Agent 只引导用户操作，**不读取简历正文**。

- 已启用的简历会用于：**AI 匹配**（勾选「使用简历进行匹配」时）和**已读不回催单**的内容生成。
- 多份启用简历视为同一候选人的不同版本，任意一份匹配即可；关闭的简历不参与，也不参与「是否有可用简历」判定。
- 对应 `boss.json` 字段：`jobFilterUseResume: true`，仅在 `jobFilterMatchType: "ai"` 时生效；默认 `false`。
- 用户要用简历时：先请用户到「全局设置 → 简历维护」新增/导入并**启用至少一份**；用户确认后再把 `jobFilterUseResume` 设为 `true`（可与 AI 匹配 Prompt 一起直接写 `boss.json`）。
- **有效简历的最低要求**：应用只把「第一条工作经历的公司名 + 第一条项目经历的项目名」都非空的简历视为有效。
  解析结果缺这两项时，先让用户补充或说明会被判定为无效。
- **没有有效简历时不会阻断开聊**：即使 `jobFilterUseResume: true`，只要没有有效启用简历，
  本次运行会自动按「不带简历」匹配（prompt-only）继续，不会因为简历无效而终止。
  不要把它当作有效简历配置；用户补全简历后，下次运行会自然恢复使用简历。
- **启动任务前检查**：如果 `jobFilterMatchType: "ai"`、`jobFilterLlmPrompt` 非空且 `jobFilterUseResume: true`：
  - 本次会话里已经成功 `import_resumes` 过，且导入的简历满足上面的有效性要求 → 可以继续；
  - 没有有效简历时，先告诉用户「这次不会使用简历匹配，会继续开聊」；用户可以现在上传/维护简历，或直接继续；
  - 不需要为了继续而把 `jobFilterUseResume` 改成 `false`，也不要去读 `resumes.json` 检查正文。
  - `jobFilterMatchType` 不是 `ai` 或 Prompt 为空时，简历不参与匹配，上述检查不适用。
- **凭据边界**：`config/resumes.json` 是简历正文，Agent MUST NOT 读取、打印或转发；只能通过界面引导用户维护。

### 由 Agent 解析用户提供的简历

用户在对话里直接把简历（文件内容/文本）交给你，并要求用 AI 求职时，你可以先解析，再写入简历库：

1. **解析成下面的结构**（与应用「从文件解析简历内容」完全一致）；只依据原文，缺失留空，不编造；
   日期用 `YYYY-MM` 或 `YYYY`，长文本保持纯文本：

   ```json
   {"name":"","birthday":"","expectJob":"","expectCity":"","expectSalary":["",""],"workYearDesc":"","workStartYearMon":"","email":"","phone":"","gender":"","wechat":"","hometown":"","politicalStatus":"","userDescription":"","geekWorkExpList":[{"company":"","positionName":"","startYearMon":"","endYearMon":"","performance":"","workDescription":""}],"geekProjExpList":[{"name":"","startYearMon":"","endYearMon":"","roleName":"","projectDescription":"","performance":""}],"educationList":[{"school":"","degree":"","startYear":"","endYear":"","major":"","inSchoolDescription":""}]}
   ```

2. 用户一次传多份时，**分别解析**成多条（除非用户明确说这些文件属于同一份简历，才合并成一条）。
   用户以附件/文件形式上传时，先读取文件内容（PDF 提取文本；读不到就请用户粘贴关键文本），
   不要跳过解析。
3. **一次调用**写类工具 `import_resumes { resumes: [{ alias, content, enabled: true }, ...] }`，
   把本次上传的全部简历原子写入。语义是「以本次上传为准」：
   - 本次简历启用；
   - 如果某份解析结果与简历库里已有简历内容一致，服务端会直接启用已有那条并返回它的 id
     （`reused: true`），不会新增重复项；
   - 其余历史简历**保留但停用**，不会再参与 AI 匹配，用户仍可在简历维护里手动重新启用；
   - 你不需要读取或比较历史简历列表。
   成功返回 `added` 列表（含每条 `id` 与 `reused`）。
   - **没有 MCP 但有本地 shell**：直接用锁文件 token 调
     `POST http://127.0.0.1:<port>/api/resumes`，body 与上面相同；token/端口从
     `<运行时目录>\run\daemon.lock` 读取，规则同「启动任务的唯一正确方式」。
   - 两者都没有（旧版应用/无 MCP/无 shell）：不要手写 `resumes.json`，引导用户到
     「全局设置 → 简历维护」导入（应用内导入是追加，需要提醒用户停用旧简历）。
4. 导入成功后，如果要走 AI 匹配，把 `jobFilterUseResume` 设为 `true`，然后按正常流程开始匹配。
   - 有 MCP：直接改 `boss.json` 或 `update_config`；
   - 无 MCP 但有 shell：读完整 `boss.json`，只改这个字段后写回（或 `PUT /api/config/boss.json`，
     body `{data: <完整对象>}`）。
   用户以后修改/重新上传简历时，重复第 1–4 步即可；前一次上传的简历会自动停用。
5. 简历库最多 20 条（含历史）。超限时让用户到「全局设置 → 简历维护」删除不再需要的条目。
6. **隐私边界**：不要读取/复述历史简历，也不要把手机号、邮箱、微信等联系方式写进筛选 Prompt 或回复；
   应用发给大模型时会自动排除这些字段。

## 职位来源与固定组合条件（直接改 boss.json）

对应界面的两块：

- **「你想投递BOSS直聘上哪些列表里的职位？」** → `jobSourceList`
- **「你希望BOSS直聘为你筛选出什么样的职位？」** → `combineRecommendJobFilterType` + `staticCombineRecommendJobFilterConditions`

这两块允许直接改 `<运行时目录>\config\boss.json`（设置了 `GEEKGEEKRUN_HOME` 时以它为准），
不需要经过 `configure_filters`。

### 读写方式

- **本地有 shell**：读 `<运行时目录>\config\boss.json` 全文，只改目标字段，整份写回；
  也可以带锁文件 token 调 `GET /api/config/boss.json` 取 `{ data }`，改完用
  `PUT /api/config/boss.json`（body `{ data: <完整对象> }`）。两者都会触发 `config-updated`。
- **只有 MCP**：`update_config { name: "boss.json", data: <完整对象> }` 是**整份覆盖**，
  而 `get_config` 不返回正文；拿不到完整内容 **MUST NOT 盲写**（会把其它字段清空）。
  如实说明当前 MCP 读不到 `boss.json` 全文，让用户用有 shell 的客户端改，或去界面配置。
- 写入时保留未知字段与用户手写的来源条目，不要只写一个最小 JSON。

### 求职期望（expect 来源使用）

用户明确给出期望时，同步这些字段，让「根据设置的求职期望推荐的职位」有内容：

- 城市：`expectCityList`，字符串数组，用界面城市名（`深圳`，不是 `深圳市`）。
- 经验：`expectWorkExpList`，字符串数组，如 `["3-5年"]`。
- 月薪 K：`expectSalaryTypeList: [1]`、`expectSalaryLow: 20`、`expectSalaryHigh: 50`、
  `expectSalaryCalculateWay: 1`。
- 其它薪资口径（年包/元月/周/日/时）字段较多，不确定时保留原值，让用户在界面确认。

### 职位来源 jobSourceList

数组顺序就是界面顺序。默认建议：

| 顺序 | type | 默认 | 说明 |
|---|---|---|---|
| 1 | `expect` | 启用 | 根据求职期望推荐 |
| 2 | `search` | 启用 | 通过搜索找到的职位；按用户的期望职位/技术栈/方向生成 3-8 个不重复关键词 |
| 3 | `recommend` | 按用户意愿 | 推荐列表；用户没特别要求时可保持原值 |

```json
"jobSourceList": [
  { "type": "expect", "enabled": true },
  {
    "type": "search",
    "enabled": true,
    "children": [
      { "type": "search-kw", "enabled": true, "keyword": "前端" },
      { "type": "search-kw", "enabled": true, "keyword": "React" }
    ]
  },
  { "type": "recommend", "enabled": false }
]
```

- `search` 启用时至少一个 `keyword` 非空且启用；空关键词会被界面判为无效。
- 关键词来自用户期望，不要用泛词凑数；不要重复。
- 允许根据实际投递/开聊效果调整顺序（例如搜索来源明显更好时前置），但要向用户说明依据；
  没有数据不要臆测。
- 保留其它未识别条目与字段。

### 固定组合条件

优先 `combineRecommendJobFilterType: 2`（使用固定组合条件进行遍历）；
只有用户明确要自由组合时才用 `1`。

`staticCombineRecommendJobFilterConditions` 是数组，每项所有字段都可选：

```json
"combineRecommendJobFilterType": 2,
"staticCombineRecommendJobFilterConditions": [
  {},
  { "city": "深圳", "salary": 406, "experience": 104, "degree": 203 }
]
```

- **默认第一条放 `{}` 空条件**（不额外限制），除非你判断这份配置下已经没有职位可以被推荐。
- 不要写 `cityList` / `salaryList` 这类数组——那是自由组合 `anyCombineRecommendJobFilter` 的形状。
- 城市用界面城市名；其余用 code：
  - 薪资 `salary`：402=3K以下，403=3-5K，404=5-10K，405=10-20K，406=20-50K，407=50K以上
  - 经验 `experience`：101=经验不限，102=应届生，103=1年以内，104=1-3年，105=3-5年，106=5-10年，107=10年以上
  - 学历 `degree`：202=大专，203=本科，204=硕士，205=博士，206=高中，208=中专/中技，209=初中及以下
  - 规模 `scale`：301=0-20人，302=20-99人，303=100-499人，304=500-999人，305=1000-9999人，306=10000人以上
- 行业 `industry` 需要 BOSS 行业 code；不确定就省略，不要猜。
- 相同条件只保留第一次出现；运行时按第一次的顺序遍历。
- `isSkipEmptyConditionForCombineRecommendJobFilter` 只用于自由组合，固定组合下保持原值即可。

### 写回后确认

- 用一两句话向用户复述：来源顺序、启用了哪些搜索关键词、固定组合条件列表。
- 重新调用 `get_startup_state`，确认 `filters.configured` 与预期一致；只改了来源时也要说明当前筛选状态。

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
| 找不到 `geekgeekrun.exe` | 是否安装被取消/被拦截；注册表 InstallLocation；再问用户 |
| 安装包/浏览器下载失败 | 网络/代理；给用户 Releases 链接或交给应用「浏览器助手」，不要反复重试 |
| 应用启动但反复要浏览器 | `cache\chrome\win64-<buildId>\chrome-win64\chrome.exe` 是否存在、版本是否与应用匹配 |
| `/healthz` 不通 | 首次配置窗口是否停在协议/浏览器/登录步骤；等用户完成 |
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

## 准备与启动（应用未安装或未启动时）

只在应用不可用（找不到 `geekgeekrun.exe`、MCP 报 daemon 不可达、`/healthz` 不通）时走本节。
任何下载/安装动作都要**先征得用户同意**，且只从官方来源下载。运行时目录默认
`%USERPROFILE%\.geekgeekrun`，设置了 `GEEKGEEKRUN_HOME` 时以它为准。

应用是单实例的：重复启动只会把已有窗口带到前台。守护进程由应用自己拉起，启动后在运行时目录写
`run/daemon.lock`（含 `pid` / `port` / `token`）。锁文件**只取 port，不要打印内容**。

### 1. 找到或安装应用

```powershell
$rt = if ($env:GEEKGEEKRUN_HOME) { $env:GEEKGEEKRUN_HOME } else { Join-Path $env:USERPROFILE '.geekgeekrun' }
$candidates = @()
foreach ($root in @('HKCU:\Software\6e77d8c4-a51d-50a2-8d0d-bc2b82019990',
                    'HKLM:\Software\6e77d8c4-a51d-50a2-8d0d-bc2b82019990')) {
  $p = (Get-ItemProperty $root -ErrorAction SilentlyContinue).InstallLocation
  if ($p) { $candidates += (Join-Path $p 'geekgeekrun.exe') }
}
foreach ($k in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
                 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')) {
  Get-ItemProperty $k -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'GeekGeekRun*' -and $_.InstallLocation } |
    ForEach-Object { $candidates += (Join-Path $_.InstallLocation 'geekgeekrun.exe') }
}
$candidates += @(
  (Join-Path $env:LOCALAPPDATA 'Programs\geekgeekrun-ui\geekgeekrun.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\GeekGeekRun\geekgeekrun.exe'),
  (Join-Path $env:ProgramFiles 'geekgeekrun-ui\geekgeekrun.exe')
)
$exe = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
```

找到 → 第 2 步。没找到 → 先问用户：自己下载（给
<https://github.com/geekgeekrun/geekgeekrun/releases>）还是由 Agent 代装。同意代装时：

```powershell
$rel = Invoke-RestMethod 'https://api.github.com/repos/geekgeekrun/geekgeekrun/releases/latest' -Headers @{ 'User-Agent' = 'geekgeekrun' }
$asset = $rel.assets | Where-Object { $_.name -match '^geekgeekrun-ui_.*_x64_setup\.exe$' } | Select-Object -First 1
if (-not $asset) { throw '没有找到 Windows 安装包资源' }
$setup = Join-Path $env:TEMP $asset.name
Invoke-WebRequest $asset.browser_download_url -OutFile $setup
Start-Process -FilePath $setup -ArgumentList '/S' -Wait
```

`/S` 是静默安装；安装界面仍弹出就让用户点完。装完最多等 3 分钟重复上面的查找；仍未出现就查
杀毒拦截或让用户手动装，不要跳过。装完通常会自己启动，已启动则直接第 3 步。

### 2. 确认浏览器

应用会自己识别系统 Chrome / Edge，或在「浏览器助手」里下载受管理的 Chrome for Testing。
通常不需要 Agent 预装浏览器：直接启动应用（第 3 步），让它自己处理。

只有用户明确要求离线准备时才手动下载（约 170 MB）：按安装版本的 ProductVersion 取
`x.y.z`，从对应 tag 的 `packages/ui/src/common/constant.ts` 读 `EXPECT_CHROMIUM_BUILD_ID`；
取不到就取最新 Release 的同名文件，仍失败再用回退值并说明。解压后必须形成
`cache\chrome\win64-<buildId>\chrome-win64\chrome.exe`：

```powershell
$ver = ((Get-Item $exe).VersionInfo.ProductVersion -split '\.')[0..2] -join '.'
$u = "https://raw.githubusercontent.com/geekgeekrun/geekgeekrun/ui-v$ver/packages/ui/src/common/constant.ts"
$buildId = (((Invoke-WebRequest $u).Content | Select-String "EXPECT_CHROMIUM_BUILD_ID\s*=\s*'([^']+)'").Matches[0].Groups[1].Value)
$zip = Join-Path $env:TEMP "chrome-win64-$buildId.zip"
Invoke-WebRequest "https://registry.npmmirror.com/-/binary/chrome-for-testing/$buildId/win64/chrome-win64.zip" -OutFile $zip
$dest = Join-Path $rt "cache\chrome\win64-$buildId"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Expand-Archive -Path $zip -DestinationPath $dest -Force
Test-Path (Join-Path $dest 'chrome-win64\chrome.exe')   # 必须为 True
```

不要放进 PATH、不要覆盖用户自己的 Chrome；下载失败不要反复重试，交给应用的浏览器助手。

### 3. 启动应用

```powershell
Start-Process -FilePath $exe
```

只启动、不阻塞。不要附加开发参数，也不要用管理员权限。进程在但探活失败时先问用户要不要
重启，不要直接 `taskkill /F`。

### 4. 等守护进程就绪

每 2 秒读一次 `run\daemon.lock` 并探 `/healthz`，最多 60 秒：

```powershell
$lockPath = Join-Path $rt 'run\daemon.lock'
if (Test-Path $lockPath) {
  $lock = Get-Content $lockPath -Raw | ConvertFrom-Json
  try {
    $h = Invoke-RestMethod "http://127.0.0.1:$($lock.port)/healthz" -TimeoutSec 2
    if ($h.ok -and $h.pid -eq $lock.pid) { 'ready' }
  } catch { 'stale' }
}
```

ready → 第 5 步；超时 → 按「故障排查」处理，并**如实说明没有起来**。

### 5. 首次配置（不能跳过）

1. **用户协议**：`get_startup_state` 或 `<运行时目录>\storage\ui-first-launch-notice-flag`。
   未同意时协议窗口由应用自己弹，请用户阅读并点同意，轮询到已同意再继续。
   **不要替用户点同意，也不要自行创建标记文件。**
2. **浏览器助手**：应用弹出时让用户按提示完成；Agent 不代替点选。
3. **BOSS 登录**：引导用户用 Cookie 助手完成。Agent **不读取、不转发** cookie，也不代登录。
4. **筛选条件**：按本文「开始求职前 → 检查 2」执行。
5. **简历**：要用 AI 匹配或已读不回催单时，引导用户到「全局设置 → 简历维护」新增/导入并启用
   至少一份；Agent 不读取简历正文。
6. **开始任务**：按「启动任务的唯一正确方式」与「先查后动 + 轮询」执行。

边界：不删除或「清理」`~/.geekgeekrun`；配置只经界面、MCP 或 `boss.json` 修改；不通过源码构建
或开发命令来「启动产品」。
