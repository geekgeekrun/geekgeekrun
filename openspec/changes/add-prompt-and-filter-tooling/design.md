## Context

当前「职位列表筛选条件」是一个约 1400 行的超长卡片，里面同时有：

- 字符串/正则模式的全部字段（公司、城市、薪资、经验、详情正则、组合筛选、活跃度、标注策略）；
- 刚加入的 Prompt 输入与 AI 模式；
- 页面底部的多个“不匹配时”策略。

筛选条件的判定逻辑主要长在 `geek-auto-start-chat-with-boss/index.mjs` 的 Puppeteer 主循环里，配置页无法复用；LLM 能力已经由 `llm.json` + `utils/gpt-request` + `llm-job-filter.mjs` 提供。数据库由守护进程独占，界面经 HTTP 访问。

本次要在这套现状上增加“写规则”的辅助工具，但**不能**让辅助工具反过来污染自动开聊链路，也不能把 LLM 密钥或历史数据放到渲染层。

## Goals / Non-Goals

**Goals:**

- 让用户在正则模式与 AI 模式之间“翻译”和“起草”，而不是从零写。
- 让用户能回看、回填、收藏自己写过的 Prompt 和正则组合。
- 在不启动浏览器、不写业务数据的前提下，验证当前配置对一组职位的判定。
- 把不合适的标注策略从筛选字段里拆出去，降低配置页认知负担。

**Non-Goals:**

- 不自动保存用户未确认的生成结果。
- 不做云端同步或跨设备共享；历史/收藏只在本机数据库。
- 不修改自动开聊的默认判定行为；抽取评估器必须保持等价。
- 不把 LLM 密钥、cookie、简历正文放进历史记录或测试结果。
- 不实现“匹配测试直接开聊/标记 BOSS”。

## Decisions

### D1 · 页面信息架构：选项卡 + 独立标注 Card

「职位列表筛选条件」保留标题，下面用两个选项卡：

- `字符串/正则匹配`：原有全部输入 + 详情筛选；
- `AI匹配`：保留 Prompt、生成 Prompt 的工具栏（从当前正则生成/向导）与说明；AI 润色放在 Prompt 预览弹窗内；传统筛选字段全部隐藏。
- `字符串/正则匹配`：保留传统字段，并承载 Prompt→正则/手动输入 Prompt 生成正则工具。

字符串/正则模式里的所有“不匹配时 / 标记范围”策略移出该 Card，放到页面底部独立的「不合适标注」Card。原因：这些策略属于“动作”，不属于“筛选条件”，混排会让用户以为 AI 模式也要逐个配策略。

### D2 · Prompt 由本地模板生成，AI 润色是预览里的显式动作

- **生成**：以当前表单的有效值按固定模板拼装自然语言（城市、薪资、经验、学历、公司、关键词正则、活跃度、标注倾向），不依赖模型；
- **润色**：Prompt 预览弹窗底部的「AI 润色」把预览区当前草稿（允许用户先手改）连同原始表单一起交给模型，只允许改写措辞、不得增删条件；润色结果只替换预览内容，仍需用户点「应用到 Prompt」才回填；
- 润色缺少模型或请求失败时，保留当前草稿并明确提示“润色失败，已保留本地草稿”，MUST NOT 丢失用户已有输入或自动写入表单。

理由：本地模板保证“以表单为准”且没有模型也能用；LLM 只做润色，降低幻觉改变语义的风险。同一份表单的本地输出可单测。

> 2026-10-31 调整（用户拍板）：原设计在工具栏放 `filterPromptGenerationMode` 选择器（本地模板 / LLM 润色）。现去掉“先生成哪种”的前置选择——生成永远是本地模板，是否需要润色由用户在具体草稿的预览里决定。该字段原本也没进主进程保存白名单（`OPEN_SETTING_WINDOW/ipc` 只写显式列出的键），因此从模板与表单里直接删除、无需迁移。

### D3 · Prompt 向导由本地组装，条件结构化
### D3 · Prompt 向导由本地组装，条件结构化

向导把条件拆成结构化步骤（城市/薪资/经验/学历/公司/关键词/活跃度/标记），最终由同一个模板函数生成 Prompt。向导不直接调用 LLM；这样“向导生成”和“正则转换”共用一套可测试的组装逻辑。

### D4 · Prompt → 正则调用 LLM，严格 JSON + 字段级预览

- 复用 `llm.json` 与 `llm-job-filter.mjs` 的配置校验/重试约定；
- 要求模型返回固定 JSON，字段覆盖：期望投递公司、不希望投递公司正则、工作地、薪资上下限与计算方式、工作经验、职位名称/类型/描述正则、职位详情匹配逻辑、活跃度（项目表达映射为 0-10）；模型漏掉的字段由 `RULE_FIELD_DEFAULTS` 补齐，应用时显式重置为默认值；
- 对每个字段做正则编译校验；空字符串表示“该字段不生成”，不回填；
- 结果先以字段级 diff 预览，用户确认后逐字段写入；取消/解析失败/请求失败都不改表单；
- 未配置模型时拉起 `llmConfig` 助手，与 AI 筛选启动检查同一条路径。
- 另提供“手动输入 Prompt 生成正则”对话框：不要求先修改表单里的 Prompt；输入草稿写入 renderer `localStorage`（key `geekgeekrun.filter-rule-generator-prompt`），每次打开对话框回显，关闭不丢；生成/应用仍走同一套预览与字段校验；草稿不写入 boss.json、不自动进历史，避免把“临时输入”当成配置。

不把“调用 SKILL”当成运行时机制：`skills/geekgeekrun/SKILL.md` 是 Agent 使用说明，不是可调用 API。可复用的是其中的安全边界与提示词约定。

### D5 · 历史与收藏分两张表，按 kind + 内容 hash 去重

历史与收藏是两种生命周期不同的数据，分开存：

```text
filter_history / filter_favorite
  id           varchar PK   -- sha256(kind + '\n' + canonicalJson(content))
  kind         varchar      -- 'prompt' | 'regex'
  content      text         -- prompt 原文；或 {field: value} 的规范 JSON
  createdAt    datetime
  updatedAt    datetime
  lastUsedAt   datetime
```

- 两张表结构相同、端点分开：`/api/filter-history`、`/api/filter-favorites`；
- 删除历史 MUST NOT 影响收藏；收藏是独立记录，可从历史“收藏”时复制/upsert；
- 两张表各自按 `kind + id` 去重，不跨表去重；
- 历史按 `lastUsedAt DESC`；收藏也记录最后使用时间，回填时刷新；
- 正则 content 按字段名存，回填时只写存在的键，未出现的字段保持原值；
- 界面不直接开库，统一经守护进程端点。

### D6 · 匹配测试走“界面主进程评估”，首期只做正则模式

- 新增纯函数 `filter-evaluator.mjs`：输入职位 + 当前配置，输出 `{matched, reasons[]}`；覆盖城市、薪资、经验、学历、公司、职位名称/类型/描述正则、活跃度；
- 从自动开聊主循环抽取这些判断并让两侧共用（先做等价性测试，再删旧实现）；
- 首期测试窗口只开放正则模式：渲染层把当前表单配置 + 选中职位发给主进程（IPC），主进程用 evaluator 评估；纯本地、不出网、不写库；
- AI 模式测试是受控的第二步：用户主动点击“AI 测试”时先弹窗确认“会消耗模型额度”，确认后才由主进程用当前 Prompt + `llm.json` 调模型；未配置模型时引导配置并取消测试；
- 职位来源：已抓取职位经守护进程 `/api/records/jobLibrary` 读取；预置样例作为本地静态 JSON；
- 结果显示每个职位的匹配状态与逐条原因；不写 `mark_as_not_suit_log`、不写 `chat_startup_log`、不调用 `start_task`。

选择主进程而不是 daemon 的原因：daemon 目前不依赖 LLM 配置，把 LLM 调用塞进 daemon 会扩大底座职责；界面主进程本来就读配置，且测试是界面功能。

### D7 · 组件与文件落点

- 页面只保留编排：`GeekAutoStartChatWithBoss/index.vue` 拆出
  - `FilterModeTabs`（两个 tab 的容器）；
  - `PromptAuthoringPanel`（生成草稿/向导/从 Prompt 生成正则）；
  - `FilterHistoryPanel` / `FilterFavoritePanel`（Prompt 与正则两个视角）；
  - `NotSuitStrategyCard`（独立标注 Card）；
  - `FilterMatchTestDialog`（匹配测试）。
- 纯函数：
  - `filter-prompt-builder.mjs`（表单 → Prompt；向导 → Prompt）；
  - `filter-evaluator.mjs`（职位 + 配置 → 结果/原因）；
  - daemon 侧 `filter-library.service.ts` + `FilterHistory` / `FilterFavorite` 实体 + migration。

### D8 · 职位类型正则以 BOSS 官方枚举为唯一来源

BOSS 的职位类型是一棵固定枚举（当前一级 28 个、二级 161 个、三级 1098 个），`jobInfo.positionName` 取的是其中某个名称。让模型自由写 `expectJobTypeRegExpStr` 会造出“Java 开发”“C++”这类不在枚举里的词，看起来匹配、实际拦掉全部职位。因此：

- 数据：`packages/geek-auto-start-chat-with-boss/boss-position-types.json` 只保留 `code`/`name`/`subLevelModelList`；由 `scripts/sync-boss-position-types.mjs`（`pnpm run sync:boss-position-types`）手工从 BOSS 接口同步。运行时与测试一律读内置快照，不联网。
- 纯函数：`boss-position-types.mjs` 提供展开（每一层 `name`）、按 code/名称查找、目录文本、正则拼装。正则固定为 `^(?:...)$`，名称长度倒序，元字符转义；这样 `Java` 不会命中 `JavaScript`。
- UI：`JobTypePickerDialog` 用 `el-tree` 展示枚举，支持搜索与勾选；勾选一级/二级节点时收集它下面每一层的名称。主配置页与「通用职位条件配置」页的职位类型字段各有一个入口。枚举数据是深冻结的，传给 `el-tree` 前必须 clone（树会给节点数据挂 `$treeNodeId`）。
- Prompt → 正则：系统提示词带上完整枚举目录；模型只应输出目录里的名称。解析端把模型返回的 `|`/顿号/锚点/分组/转义写法拆成名称，逐个做大小写不敏感精确匹配；匹配到的节点连同全部子类型重新拼装正则，未匹配的名称忽略并写入 `errors`。全部不匹配时职位类型字段回落为空（不筛选），其余字段仍按完整字段集合/默认值规则处理。
- 取舍：没有为“C++ → C/C++”“Go → Golang”建别名表，避免把模型的近义词自由映射成错误分类；目录里已经给出官方写法，模型应照抄。若后续实际错配率高，再以显式、可测试的别名表增量补充。

## Risks / Trade-offs

- **Prompt → 正则不可靠**：模型可能生成过宽/过窄或非法正则。缓解：字段级预览、`new RegExp` 编译校验、默认不写入、用户确认；失败不改变表单。
- **BOSS 职位类型枚举会变**：平台新增/改名职位类型后，旧快照会把新名称判为“不在枚举中”。缓解：提供手工同步脚本与数据完整性单测；生成端对未知名称明确报错并保留其余字段，而不是静默放行。
- **LLM 润色改变语义**：只允许改写措辞，提示词明确禁止增删条件；预览中同时展示原始表单摘要，用户可拒绝采用。
- **评估器抽取导致行为漂移**：自动开聊主脚本是最敏感的一块。缓解：先逐字复制旧判断为纯函数，新旧跑同一 fixture 做等价性比对，全绿才替换；主脚本默认行为不变。
- **AI 测试消耗模型额度**：首期只做正则测试；AI 测试必须由用户点击并二次确认，未配置时阻止；不自动运行。
- **历史包含个人信息**：只存用户自己写的筛选文字/正则，不存 cookie/密钥/简历；提供删除；数据在本地 sqlite。
- **配置页继续膨胀**：本次以组件拆分为主，不在原文件里继续堆叠；新增组件单独测试。
- **历史与收藏拆表后的同步**：从历史收藏时需要复制到收藏表；删除历史不能影响收藏。两端点需要明确区分，避免“删除历史把收藏也删了”。
