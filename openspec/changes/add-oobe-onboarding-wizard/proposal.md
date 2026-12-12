## Why

新用户第一次打开本程序时，需要依次完成用户协议、浏览器选择、BOSS 登录、大模型配置、职位筛选条件与「不合适处理」等多处配置，但这些入口分散在首启弹窗、左侧导航与各配置页里。新用户既不知道先做什么，也容易漏配关键项（例如没登录 BOSS、没配浏览器、没设置「不合适处理」），直到点「开始求职」才遇到失败。

本程序需要一个统一的 OOBE（Out-of-Box Experience）配置向导，把真正开始求职前必须完成的配置按顺序串起来，并把每一步解释清楚。用户提供了 10 步手稿与 13 张分镜草图，本变更把它们落成一个可实际保存配置的向导。

## What Changes

- 新增 `#/oobe` 配置向导页，以**带标题栏的独立 BrowserWindow**（主窗口为 parent；Windows/Linux 原生 modal，macOS 非 modal 子窗口 + 父窗口不可聚焦与点击遮罩）呈现，内容区铺满窗口、不留四周空白；点击父窗口时焦点回到向导，不会穿透到后方窗口。按 12 步组织：欢迎 → 用户协议 → 选择浏览器 → 登录 BOSS 直聘 → 大模型使用意愿 →（条件性）配置大模型 → 求职期望（工作地/经验、薪资、职位类型）→ 不合适处理 → 匹配方式 → 确认配置（含 AI 复核）→ 搜索条件（可选配置）→ 完成。
- 首次启动门槛从「协议弹窗 + 浏览器弹窗」改为优先打开向导窗口：
  - 新用户（无完成标志、无有效 BOSS 登录凭据）打开向导窗口，主窗口等其关闭后才进入主面板；
  - 已有有效登录凭据的老用户自动写完成标志并直接进入主面板，不被强制重走向导；
  - 向导中途退出的用户下次启动仍回到向导（开始标志优先于老用户迁移）。
- 用户协议仍只使用 `@geekgeekrun/landing-page` 的唯一正文源：向导内以 iframe 加载 `page.html#/term-of-use`，通过既有 `postMessage` 契约校验勾选；同意后写入首启协议标志，不同意则退出应用。已同意过协议（安装器或上次向导写入）时整步跳过，不重复展示。
- 浏览器步骤复用现有浏览器解析与下载能力，支持「自动检测 / 换一个浏览器 / 手动查找 / 直接下载 / 跳过」；不展示 Chrome/Edge 品牌图标；「重新检测」优先复用已保存且仍有效的浏览器记录，不会把当前可用浏览器判成未找到。登录步骤复用 Cookie 助手并新增自动拉起登录页、登录成功自动保存的可选模式；未登录时允许「跳过，稍后登录」继续配置，不再强制阻塞。
- 大模型步骤复用现有 `llm.json` 字段（Base URL、model、深度思考强度、解读最大输出 token、API Secret），保存前可「测试」；不使用大模型时跳过第 6 步。已配置 0/1 份时直接回填内联表单，点「保存并继续」立即写盘；多份配置时先让用户选择「使用配置大模型窗口」或「重置所有配置后重填」，也可跳过保留现有配置；配置窗口点「确定」后进入下一步，点「取消」或直接关窗停留在选择页，重置保存会整体覆盖 `llm.json`。
- 求职期望步骤写入现有 `boss.json` 筛选项：`expectCityList`、`expectWorkExpList`、5 种计薪方式及金额、职位类型正则（仅由 BOSS 官方职位类型枚举生成）、`jobFilterMatchType`。选择「AI 匹配」时用 `filter-prompt-builder` 生成并保存 `jobFilterLlmPrompt`；向导不采集但运行时会生效的默认活跃度（7）与默认标记策略（在 BOSS 上标记不合适）也必须写入 Prompt 表单，保证 Prompt 与实际筛选一致。
- 求职期望、不合适处理与确认页不继承任何现有筛选配置：进入步骤时城市、经验、薪资、职位类型、匹配方式、AI Prompt 与不合适策略均从空白/默认值开始，确认页只反映本次输入；完成时整体覆盖旧筛选与搜索条件。
- 完成向导时以模板默认值重建 `boss.json`，再整体覆盖向导字段：**所有筛选条件与搜索条件直接覆盖旧配置**；向导里没出现或留空的字段（期望公司、活跃度、职位来源、职位名称/描述正则、薪资上限等）回落默认值，而不是保留主面板旧值。组合推荐遍历方式（`combineRecommendJobFilterType`）不在向导中管理，随模板默认值落为固定组合（2）。
- 配置页「筛选条件遍历方式」下拉把「使用固定组合条件进行遍历」放在第一项；模板 `combineRecommendJobFilterType` 默认改为固定组合（2），使新用户（首次初始化与向导完成）默认使用固定组合遍历。枚举数值含义不变，旧配置按原值回显，字段缺失的兜底仍为自由组合。
- 覆盖 `boss.json` 之前，向导 SHALL 先读取旧配置，把其中真正设置过的筛选条件与 AI Prompt 写入现有筛选历史（`filter_history`，`regex` / `prompt` 两类）。只含模板默认值的旧配置不产生正则历史；历史写入失败只记日志，不阻断向导完成。
- 「不合适处理」步骤复用 `NotSuitStrategyCard` 的选项与默认值，只展示城市 / 工作经验 / 薪资 / 职位类型四类，并隐藏「标记不合适针对的职位范围」列（固定使用默认范围）；确认页按匹配方式分支——正则模式汇总筛选条件、不合适处理并可在已配置大模型时调用现有 `filter-authoring:explain-filters` 做「AI 复核」，AI 模式只展示匹配方式与 AI 筛选 Prompt，不再展示大模型配置状态。AI 复核的输入显式包含向导隐含的默认活跃度（7）与全部不合适处理策略，并告知模型范围不可见、固定为默认值；解释结果也必须覆盖这些语义。AI 模式生成 Prompt 期间禁用「保存并继续」与 Prompt 输入框；离开确认页时取消仍在进行的润色请求并重置 loading。
- 确认页之后新增「搜索条件」步骤：标题「BOSS直聘是否总在给你推荐与你的求职期望无关的职位？」，副标题中的「点击此处」经用户配置的浏览器（带 BOSS 登录凭据）打开职位推荐页 `https://www.zhipin.com/web/geek/jobs`，供用户手动确认推荐是否准确；下方提供两个上下排列的动作按钮，底部保留禁用的「下一步」占位按钮（文案「请从上方选项进行选择」）。点击「我暂时没有遇上这种情况，目前推荐的职位依然正常符合我的求职期望」直接进入完成页；点击「是的，BOSS直聘推荐的职位和我的求职期望无关，我期望设置搜索条件来更准确地搜索职位」直接展示与主配置页一致的职位来源列表（`JobSourceDragOrderer`），可启用推荐列表、为「通过搜索找到的职位」添加关键词；列表下方展示固定组合筛选条件（遍历方式固定为「使用固定组合条件进行遍历」，不展示下拉框，按上一步选择的城市每城生成一条仅含城市的条件，可继续编辑），保存时把 `jobSourceList`、`combineRecommendJobFilterType = 2`、`staticCombineRecommendJobFilterConditions` 与其余配置一起整体写入 `boss.json`。完成标志改由该步骤收尾时写入，而不是在确认页保存时提前写入。
- 左侧「全局设置」新增「配置向导」入口，可随时以新的模态窗口重走向导；完成向导后写入 `ui-oobe-complete-flag`，关闭向导窗口并回到主面板。主窗口在向导完成关闭后重新读取 `boss.json`，匹配方式与筛选条件立即同步，无需重启。
- 向导 UI 使用统一壳层（左侧步骤轨 + 右侧内容 + 固定底栏）与青绿色品牌视觉；所有步骤共用同一套按钮、标题、间距与状态反馈。

## Capabilities

### New Capabilities

- `onboarding`: 首次启动/手动重启的 OOBE 配置向导——入口与完成标志、12 步内容（含独立匹配方式与搜索条件步骤）、条件性大模型步骤、筛选条件与不合适处理的保存、AI 复核、步骤间校验与跳过语义。

### Modified Capabilities

- `desktop-app`: 首次启动协议门槛由「协议弹窗 + 浏览器弹窗」改为优先打开独立的 OOBE 模态窗口；首启标志与新的 OOBE 开始/完成标志共同决定启动行为，老用户迁移逻辑；引导页内嵌协议 iframe 并沿用同一消息契约；`BootstrapSplash` 在 `pre-enter-setting-ui` 返回后统一进入 `/main-layout`。
- `configuration`: 配置页「筛选条件遍历方式」下拉把「使用固定组合条件进行遍历」放在第一项，模板 `combineRecommendJobFilterType` 默认改为固定组合（2）；枚举数值含义不变，旧配置回显与字段缺失兜底行为不变。
- `llm-integration`: 大模型配置窗口每个模型条目新增「测试连接」按钮，与向导共用连接测试实现；测试不写盘、不关窗。

## Impact

- 主进程：新增 `features/oobe/state.ts`（标志与老用户迁移）、`features/oobe/window.ts`（独立模态窗口与完成 Promise）、`features/oobe/ipc.ts`（初始化状态、浏览器、登录、LLM、整体覆盖保存、完成/退出/重新打开）；`flow/OPEN_SETTING_WINDOW/ipc/index.ts` 的 `pre-enter-setting-ui` 打开并等待向导窗口；Cookie 助手窗口选项新增 `autoLaunch` / `autoSaveOnCookieCollected`。
- 预加载：`window.api.oobe` 新增 `saveCompleteConfig` / `openWizard` / `finishWizard` / `closeWizard`；类型声明同步。
- 渲染层：新增 `page/Oobe/**`（壳层、11 个步骤、筛选子步骤、组件与样式）、`#/oobe` 路由（仅供向导窗口）、左侧导航入口；`BootstrapSplash` 移除 `/oobe` 路由分支；从 `LlmConfig` 提取可复用的模型预设常量；职位来源列表的表单↔配置转换从主配置页抽到 `JobSourceDragOrderer/job-source-model` 供两处共用。
- 配置/存储：读取 `llm.json` / `storage/boss-cookies.json` / `last-used-browser-record`；筛选条件不从 `boss.json` 预填，完成时整体覆盖 `boss.json`；`default-config-file/boss.json` 的 `combineRecommendJobFilterType` 默认改为 2。新增 `storage/ui-oobe-started-flag`、`storage/ui-oobe-complete-flag`。
- 测试：新增 OOBE 纯逻辑单测（屏幕跳过、默认值、完整覆盖构造）与 E2E（独立窗口、协议校验与跳过、步骤跳转、整体覆盖保存、重新检测浏览器）；更新 `BootstrapSplash` 单测、E2E fixture（默认预置完成标志）与 Cookie 助手 IPC 测试。
- 不改变 worker、守护进程 HTTP/WS 契约、自动开聊运行时判定与现有配置字段语义。
