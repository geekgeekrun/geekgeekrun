## Context

桌面端现在的首启链路是：主窗口加载 `/`（`BootstrapSplash`）→ 守护进程就绪 → `pre-enter-setting-ui`（缺协议标志时弹 `#/first-run-readme` 模态窗；无可用浏览器时弹浏览器助手）→ `router.replace('/main-layout')`。

这条链路只覆盖「协议」与「浏览器」两件事；BOSS 登录、大模型、筛选条件与「不合适处理」分散在左侧导航和两个配置页。新用户没有顺序感，也容易在真正开始求职时才发现缺配置。

用户的手稿要求 10 步：欢迎、协议、浏览器、登录 BOSS、大模型使用意愿、（条件性）配置大模型、求职期望、不合适处理、总览确认、完成。现有能力已经覆盖其中几乎全部底层动作：

- 协议：`@geekgeekrun/landing-page` 的 iframe + `postMessage` 契约；
- 浏览器：`resolveChromiumBrowser` / `saveLastUsedAndAvailableBrowserInfo` / 浏览器下载窗口；
- 登录：Cookie 助手窗口（含登录页子进程与 Cookie 回填）；
- 大模型：`llm.json` 与 `LlmConfig` 页已支持 Base URL / model / `reasoningEffort` / `explanationMaxTokens` / API Secret；
- 筛选：`boss.json` 已支持城市、经验、5 种计薪方式与范围、职位类型正则、`jobFilterMatchType` 与 `jobFilterLlmPrompt`；
- 不合适处理：`not-suit-strategy-options.mjs` 是唯一选项源，`NotSuitStrategyCard` 是现成组件；
- AI 复核：`filter-authoring:explain-filters` + `FilterExplanationDialog` 已实现流式解读。

因此本变更主要是**编排与呈现**：新建一套向导 UI，复用既有能力与唯一数据源，而不是另写一套配置逻辑。

## Goals / Non-Goals

**Goals:**

- 用一条线性、可回退、可跳过大模型步骤的 12 步向导完成首次配置（10 步手稿 + 独立匹配方式步骤 + 搜索条件步骤）。
- 每一步都实际读写现有配置/存储，完成后主面板立即体现设置。
- 首次启动自动进入向导；从旧版本升级的老用户也引导一次，可在欢迎页跳过；左侧导航可随时重启向导。
- 所有步骤视觉一致（同一壳层、同一套间距/按钮/状态反馈），协议仍只有一份正文源。
- 每个会产生配置写入的步骤都有可见的成功/失败反馈，不静默失败。

**Non-Goals:**

- 不新增职位筛选判定规则、不改变 worker 的匹配语义。
- 不重写 Cookie 助手、浏览器解析、LLM 请求或 Prompt 生成逻辑；只加可选的前置/后置行为。
- 不改变既有助手窗口（Cookie 助手、浏览器助手、下载窗口）的模态惯用法；OOBE 本身以独立模态窗口呈现（见 D1）。
- 不要求用户必须在向导里配置大模型或选择任何筛选条件（薪资计薪方式除外，手稿要求至少一项）。
- 不改变「老用户升级后第一次启动」以外的运行时行为。

## Decisions

### D1 向导作为独立的模态 BrowserWindow

新增 `features/oobe/window.ts` 的 `openOobeWindow()`，以主窗口为 parent 打开独立窗口（1280×720，min 1100×640），加载 `#/oobe`：

- Windows/Linux 使用原生 `modal: true`，窗口有独立标题栏；
- macOS 上 `modal: true` 的子窗口会变成附着在父窗口标题栏下方的 sheet（没有自己的标题栏），因此使用 `modal: false` 的子窗口；打开期间把父窗口设为 `setFocusable(false)`，并通知其渲染层铺一层透明遮罩拦截点击，关闭时移除遮罩并恢复可聚焦性。遮罩上的点击通过通用 `modal-child:focus` 把焦点交还当前子窗口（父窗口遮罩逻辑已抽到 `features/modal-child/block-parent`，简历维护窗口复用同一套）。**不能**用 `setIgnoreMouseEvents(true)`：它会让点击穿透父窗口，直接聚焦到父窗口后方的窗口；**不能**对父窗口用 `setEnabled(false)`：Electron 在 macOS 上会附一张 `alpha=0.5` 的假 sheet 来模拟禁用，整组窗口会变成半透明的「鬼影」；
- 无主窗口时退化为独立非模态窗口。

理由：

- 配置向导是「必须先完成或关闭才能继续」的一次性任务，独立模态窗口能阻止用户在配置中途操作主面板，语义比路由更准确。
- 主窗口的启动页保持原样，等 OOBE 窗口关闭后才 `router.replace('/main-layout')`；不需要在向导期间卸载主布局或隐藏主窗口。
- 窗口生命周期用 Promise 表示：渲染层完成时发送 `oobe:window-complete` → resolve `{ completed: true }`；用户直接关窗 → resolve `{ completed: false }`。`pre-enter-setting-ui` 与左侧导航都复用同一个 Promise。
- 向导以 `completed = true` 关闭时，主进程向 parent webContents 发送 `oobe:completed`；主面板（含 `KeepAlive` 缓存场景）收到后重读 `fetch-config-file-content`，立即同步匹配方式与筛选条件。
- 已有窗口时重复调用只聚焦，不会同时开出两个向导。

`#/oobe` 路由仍保留给该窗口使用；主窗口不会再主动路由到它。

### D2 固定 12 步步骤模型 + 条件性第 6 步 + 第 7 步的 3 个子屏 + 独立匹配方式步骤

步骤定义固定为 12 个（10 步手稿 + 独立匹配方式步骤 + 新增的搜索条件步骤），用一个 `screens` 列表承载实际渲染顺序：

```
welcome → agreement → browser → login → llmIntent
        → [llmConfig（仅当选择使用大模型）]
        → filters/city-exp → filters/salary → filters/jobType
        → notSuit → matchMode → review → search → done
```

- 左侧步骤轨永远显示 12 步；被跳过的大模型配置显示为「已跳过」，计数仍显示「第 N 步 / 共 12 步」，避免因跳步导致用户对进度产生歧义。「搜索条件」是独立阶段（phase = 搜索条件），与开始、准备、智能能力、求职期望、完成并列。
- 第 7 步内部的 3 个子屏共享同一个主步骤高亮，标题下显示子进度（如「工作地与经验 · 1/3」）。
- 匹配方式是第 9 步，独立于求职期望步骤，位于不合适处理之后、确认设置之前。
- 「上一步/下一步」由屏幕索引驱动；子屏的下一步先推进子屏，最后一个子屏才进入第 8 步（不合适处理）。
- 已完成步骤可点击回退；未来步骤不可点击跳转（必须按顺序完成校验）。

### D3 首启标志：只记完成标志，老用户升级也引导一次

只新增一个存储文件 `<runtime>/storage/ui-oobe-complete-flag`：向导完成或用户跳过时写入（内容为构建版本号）；存在即不再自动展示。**不再写「开始/进行中」标志**，也不恢复上次步骤——中途退出后下次启动从欢迎页重新开始。

`shouldShowOobe()` 只按完成标志判定：

1. 有完成标志 → 不展示；
2. 其余 → 展示（包括从旧版本升级、有有效 BOSS Cookie 但没有完成标志的老用户；E2E 可用 `GEEKGEEKRUN_FORCE_OOBE=1` 强制覆盖）。

欢迎页对**所有用户**都在「开始配置」左侧提供「暂不配置，直接进入主界面」。点击该按钮或窗口的系统关闭按钮时，都先弹出同一个确认框：

- 标题「你确认要关闭此向导吗？」，正文「关闭此向导将会到主界面，之后你可以通过主界面左侧导航“配置向导”重新打开本向导。」；
- 按钮为「取消 / 确认」，确认按钮为 primary；
- 禁止点遮罩、按 Esc 或右上角关闭（`showClose: false`）绕过；取消后留在欢迎页。

系统关闭按钮由主进程的窗口 `close` 事件拦截：渲染层在欢迎页把 `closeGuard` 置为 true，主进程 `preventDefault` 后向渲染层发送关闭请求；离开欢迎页后关闭开关，系统关闭按原逻辑直接关窗。确认关闭后只写完成标志、不改动任何配置，随后正常关闭窗口。老用户（协议标志已存在）由 `pre-enter-setting-ui` 直接放行进入主面板；新用户（尚未同意协议）仍会看到一次首启协议窗口，同意后再进入主面板。跳过不发送 `oobe:completed`，因此手动从导航打开时也不会误提示「配置已更新」。之后不再自动展示，仍可从「全局设置 → 配置向导」重新打开。

这样：

- 安装器可能已经写入首启协议标志，但没有 Cookie 仍是新用户，向导会展示；此时协议步骤整步跳过（`skipAgreement` 会话快照），不再展示已同意状态让用户重复确认；
- 新用户主动跳过也不会绕过协议门槛：向导关闭后补一次首启协议窗口；老用户升级后也不会被静默跳过，不会被反复打断；
- 中途退出不承诺续跑，避免欢迎页给出无法兑现的说明；未点跳过或完成就关窗，下次启动仍会展示。

协议标志仍在用户同意时立即写入（`oobe:accept-agreement`），因此中途退出后重进不会反复要求同意。`skipAgreement` 只在打开向导时取样：用户本次在协议页点「同意」不会让协议屏在流程中突然消失，只有下次打开向导才整步省略。

### D4 协议：iframe 唯一正文源

向导的协议步骤与 `FirstRunReadme` 使用完全相同的 iframe 源与消息契约：

- `src="landing-page/page.html#/term-of-use"`；
- 宿主 → iframe：`geekgeekrun:check-agreement`；
- iframe → 宿主：`geekgeekrun:agreement-result { ok }`、`geekgeekrun:open-external { url }`。

不相同的地方只有外壳：向导提供「不同意并退出 / 同意并继续」两个按钮，同意后写协议标志并进入下一步；协议正文与勾选逻辑一行都不复制进 UI 包。已同意过协议的用户（安装器写入或上次向导写入）不展示该步骤；首次启动时在协议步骤点「不同意并退出」或直接关窗且未同意，应用退出。

### D5 浏览器与登录：复用现有解析/窗口，只加轻量选项

- 自动检测与「重新检测」都调用 `resolveChromiumBrowser({ ignoreCached: false, noSave: true })`：先复用已保存且文件仍存在的浏览器记录，再扫描系统浏览器。这样重新检测不会因为忽略缓存而把当前可用浏览器判成「未找到」；失效记录由 `getLastUsedAndAvailableBrowser` 自行清理。
- 渲染层在重新检测返回 `null` 但此前已有可用浏览器时保留原结果并提示「这次没有检测到新的浏览器」，不把已可用状态清空。
- 浏览器步骤不展示 Chrome/Edge 等品牌图标，只展示名称、版本、路径与兼容性说明。
- 用户确认后才落盘 `last-used-browser-record`；「上一步/下一步」不会留下中间态。
- 手动查找复用 `choose-file` + `check-executable-file`；下载复用 `openBrowserDownloadWindow`。
- 登录复用 Cookie 助手窗口，新增两个可选参数：
  - `autoLaunch`：窗口加载后自动启动登录页浏览器，用户不必再点一次「启动浏览器」；
  - `autoSaveOnCookieCollected`：收到 Cookie 后自动保存并发送 `cookie-saved`，向导的 `startLogin()` Promise 随之 resolve。
  两者默认关闭，独立模式与常规入口行为不变。
- 登录步骤不强制阻塞：未取得有效 Cookie 时下一步仍可用，文案为「跳过，稍后登录」，点击直接进入大模型意愿步骤，不写 Cookie；登录成功后文案恢复「下一步」。底栏不再展示「完成登录后才能继续」一类提示，用户可先完成配置、稍后从主面板「编辑登录凭据」登录。

### D6 筛选条件：直接写现有字段，AI 模式复用 Prompt 构建器

- 城市：`expectCityList`（城市名来自 `CityChooser` 的同一份数据）。
- 工作经验：8 个勾选项映射到 `expectWorkExpList` 的 BOSS 名称（经验不限/在校生/应届生/1年以内/1-3年/3-5年/5-10年/10年以上）。
- 薪资：只采集**下限**，与手稿的「至少」一致，不提供上限输入；勾选即写入 `expectSalaryTypeList` 白名单，全职月薪复用 `expectSalaryLow + expectSalaryCalculateWay`，其余四种写入 `expectSalaryMonth|Week|Day|HourYuanLow`。所有类型的 High 字段显式写 `null`（包括已存在的上限），需要上限的用户在完成后到主面板调整。未勾选的类型范围同样写 `null`，避免残留旧值。手稿要求至少勾选一种，UI 在零勾选时阻止下一步。全职 + 月薪 K 且有正数下限时，输入框下方用 `formatMonthlySalaryYuan` 展示 `即 {K × 1000} 元`，数字带千分位并右对齐输入框；备注绝对定位、不参与行内垂直居中，输入框与月薪/年包按钮保持同一水平中心。「千元」单位仅在该行已勾选、输入框启用时加粗并使用主文字色。K 带小数时先按输入框 `precision=0` 四舍五入，保证与上方数字一致；切到年包或清空时隐藏备注，单位恢复普通样式。向导内全职工作的月薪 K 与年包上限都放宽到 10000，不改共享的 `SALARY_MAGNITUDE_LIMITS.month/annual`（主配置页仍为 300 / 200）。
- 职位类型：只能经 `buildJobTypeRegExpFromNames` 从 `boss-position-types.json` 生成 `expectJobTypeRegExpStr`；UI 复用 `JobTypePickerDialog`（增加回传所选名称），OOBE 不手写正则或枚举。
- 匹配方式：正则 / AI。AI 仅在本次向导已选择并成功保存大模型配置时可选；选择 AI 时在确认页用 `filter-authoring:build-prompt`（`mode: 'llm'`）生成 `jobFilterLlmPrompt`，复用 `filter-prompt-builder.mjs` 的条件渲染与润色消息。生成失败时保留本地草稿并明确提示，允许用户手工编辑。Prompt 表单快照由 `buildOobePromptForm` 生成：向导不采集活跃度，但它会按模板默认值落盘（活跃度 7、`jobNotActiveStrategy` 1），因此显式写入这两个值，让 Prompt 包含默认活跃度条件与「在 BOSS 上标记不合适」，避免 Prompt 与运行时不一致。
- 进入求职期望与匹配方式步骤时城市、经验、计薪方式/金额、职位类型、匹配方式与 AI Prompt 均为空白；不合适处理使用 `NOT_SUIT_CONFIG_DEFAULTS`，不读取旧 `boss.json` 的值。
- 保存走新的 `oobe:save-complete-config` → `buildCompleteBossConfigFromPayload`：以 `default-config-file/boss.json` 为底重建完整配置，再覆盖向导字段。未在向导中出现的字段（`expectCompanies`、职位名称/描述正则、活跃度、摸鱼模式、职位来源、组合推荐筛选条件、上限薪资等）一律回到模板默认值，而不是保留旧配置；空字段同样回落默认。这与主配置页的「合并保存」刻意不同，满足「配置完毕后所有配置直接覆盖」的要求。
- 整体覆盖前先通过 `oobe:get-previous-boss-config` 读取旧 `boss.json`，调用 `savePreviousFilterHistory` 将旧 Prompt 与旧正则条件写入 `filter_history`。`hasFilterConditions` 只把城市/经验/公司、职位三正则、屏蔽公司正则、薪资金额/非默认计薪方式、非默认活跃度视为「设置过」；模板默认值（月薪 `[1]`、活跃度 `7`、各种策略字段）不算，避免首次安装也产生一条空历史。写入复用主面板相同的 `savePromptHistory` / `saveRegexHistory`，失败只 `console.warn`，不阻断向导完成。
- 组合推荐遍历方式（`combineRecommendJobFilterType`）不在向导中管理：模板默认改为 `STATIC_COMBINE`（2），新用户首次初始化与向导整体覆盖都得到固定组合，静态条件为空数组；空静态条件与自由组合空条件的运行时行为一致（只按基础条件遍历一次）。配置页下拉把「使用固定组合条件进行遍历」放第一项，枚举数值不变，旧配置按原值回显；字段缺失时配置页与运行时的兜底仍为 `ANY_COMBINE`，不改变旧配置行为。
- AI 列表筛选的批次可配置：`boss.json` 新增 `jobFilterListBatchSize`（默认 15），配置页 AI 筛选 Prompt 下方可设置「每次分析职位数」；归一化拆到无 Node 依赖的 `job-filter-batch-size.mjs`，配置页加载、保存与 worker 读取三处共用（`llm-job-filter-cache.mjs` 会引入 `node:crypto`，不能进渲染层 bundle）。worker 列表判定按该值分批。
- 推理模型输出截断是列表判定的主要失败模式（deepseek-reasoner 的思考计入 `max_tokens`）：该预置的「解读最大输出 token」提到 32768；请求到 `finish_reason === 'length'` 或解析出缺少 `match/mismatch/unknown` 数组的 JSON（截断后解析器只抠出内层记录对象）时，报错信息带上「调大 token 或减少每次分析职位数」的指引，不再让用户看到无出路的失败。
- 生成的 AI Prompt 里职位类型只写所选名称本身，不再用 `findCommonBossPositionTypeAncestorName` 概括「职位方向：上级分类」——「前端/移动开发」这类一级方向会让模型把同组 Android 也当成目标，导致误投。
- `target-company-list.json` / `common-job-condition-config.json` 是已退役文件，只有在 `boss.json` 缺 `configVersion` 或仍带 `fieldsForUseCommonConfig` 时才会被迁移合并；写入的完整配置带最新版本号，因此不再改写这两个遗留文件。

### D7 不合适处理：复用唯一选项源，只展示四行

复用 `NotSuitStrategyCard`，为其增加可选的 `only` 与 `hideScope` 属性（默认全部六行、显示范围列，主配置页行为不变）。向导只展示：城市、工作经验、薪资、职位名称/类型/描述（手稿中的「职位类型」）。向导传 `hideScope`，隐藏「标记不合适针对的职位范围」列，范围字段固定写入 `NOT_SUIT_CONFIG_DEFAULTS` 的默认值 `2`；主配置页仍可选择范围。条件未设置时沿用组件的禁用与解释文案。

### D8 确认页与 AI 复核

- 确认页按匹配方式分支：字符串/正则模式第一行展示占满整行的匹配方式，第二行把筛选条件（工作地、工作经验、薪资、职位类型）与不合适处理合并为一张表（表头「筛选条件 / 筛选值 / 不合适处理」），AI 复核区域保持在其后；AI 模式只展示占满整行的匹配方式与 AI 筛选 Prompt，不再重复展示结构化筛选条件与不合适处理。
- 匹配方式卡片只展示当前匹配方式与说明，不展示大模型是否已配置或 model 名称。AI 模式底栏提示保存后继续配置搜索条件，不再提示使用 AI 复核。
- 「AI 复核」按钮仅在正则匹配且 `llm.json` 有可用配置时启用；点击后复用 `filter-authoring:explain-filters` 与 `FilterExplanationDialog` 的流式展示；复核不修改、不保存任何配置。
- 传给复核的配置由 `buildOobeExplanationConfig` 生成：显式写入默认活跃度 `7`，并展开 `state.notSuit` 的全部策略字段。`filter-explainer.mjs` 的白名单、字段含义、匹配过程与输出章节同步加入「不合适处理」，保证解释覆盖保存后实际生效的语义，尤其不能把向导未采集的活跃度说成「不筛选」。
- 复核请求额外携带 `scopeSelectionHidden: true`，提示词据此说明标记范围未在向导中展示、固定为默认值，禁止建议用户修改范围；同时说明 `expectCompanies` 为空时默认范围等同所有职位。
- AI 模式生成 Prompt 期间，确认页通过 `busy-change` 让底栏「保存并继续」进入 loading 且不可点击，Prompt 输入框禁用；润色请求带 `requestId`，返回上一步或离开页面时调用 `filter-authoring:cancel-build-prompt` 中止并向 OpenAI SDK 透传 `AbortSignal`，不再回落本地草稿或覆盖已离开的页面。
- 「保存并继续」先用向导结果整体覆盖 `boss.json`（失败则停留并提示），成功后进入搜索条件步骤；完成标志由搜索条件步骤收尾写入，而不是在确认页提前写入。完成页的「完成」发送 `oobe:window-complete` 关闭 OOBE 窗口，主窗口随后进入 `/main-layout`。

### D9 视觉系统：统一壳层，不逐页重复布局

- 向导窗口已经是独立窗口，主壳 MUST 直接铺满窗口内容区（`width/height: 100%`、无圆角/投影、无四周留白）；左侧深青绿步骤轨、右侧内容区、底栏固定。页面背景渐变与光斑只用于启动/加载态。
- 通过容器级 CSS 变量把 Element Plus 的主色在本页覆盖为品牌青绿（`#0f9c8b` 一族），所有按钮/输入焦点/复选框自动一致。
- 标题区固定为「eyebrow（第 N 步 / 共 12 步）+ 标题 + 一句话说明」；内容区可滚动，底栏永远可见。
- 步骤切换用轻量淡入 + 位移过渡；不使用弹窗堆叠（城市选择/职位类型/AI 复核等复用现有合规弹窗）。
- 遵循仓库硬规则：UnoCSS 工具类只写在 `class` 中；所有模态框禁止点遮罩/按 Esc 关闭；交互改动补 E2E。

### D10 老用户与中途退出的兼容

- 老用户升级不再静默迁移：没有完成标志就展示一次；所有用户的欢迎页都提供「暂不配置，直接进入主界面」，只写完成标志、不写协议标志、不改配置。协议标志缺失时，向导关闭后仍补一次首启协议窗口，协议门槛不降低。
- 向导中途退出不记录进行中状态；下次启动是否展示向导只按完成标志判断，不会续跑到原步骤；未点跳过或完成就关窗，下次仍会展示。
- 从左侧导航重启向导：以模态子窗口打开，读取 `llm.json` / Cookie / 浏览器记录做预填；求职期望、不合适处理与确认页不从 `boss.json` 继承任何筛选值，始终从空白开始。协议已同意时整步跳过协议，不重复校验。用户本次在向导里点「同意」只影响下次打开，避免当前屏幕突然消失。

### D11 大模型步骤：单配置内联编辑，多配置先选择处理方式

- 只统计真正填过 URL 或 model 的条目；默认 `llm.json` 里的空模板不算「配置过大模型」。
- 0 或 1 份已配置条目：直接展示内联表单；1 份时回填该配置。保存沿用 `mergeOobeLlmConfig`，不产生重复条目。
- 多于 1 份：不直接展示表单，提供两个明确动作：
  - 「使用“配置大模型”窗口进行配置」：以向导窗口为 parent 打开现有 `createLlmConfigWindow`；点「确定」保存后向导进入下一步；点「取消」或直接关窗时停留在选择页，只重新读取 `llm.json` 状态（AI 匹配是否可用）。
  - 「重置所有大模型配置以重新配置」：切换到空表单；保存走 `oobe:overwrite-llm-config`，只写当前这一份配置，整份覆盖 `llm.json` 中的其它条目。
- 选择页与表单是同一主步骤内的两个视图（`llmConfigView`），但导航语义是独立的两页：进入表单时保留 `llmConfigChoiceRequired`；表单的「上一步」先回到选择页，选择页再后退才回到大模型意愿；从大模型意愿前进时仍进入选择页，不能直接跳到表单。
- 保存成功后按**当前实际配置数量**重新计算选择页是否需要：仍有多份时回到选择页（下一步后退直接回选择页）；只剩一份时直接展示内联表单（下一步后退回到该表单，不再出现选择页）。
- 内联表单点「保存并继续」时 MUST 校验并立即写入 `llm.json`（重置则整份覆盖）；从配置窗口点「确定」同样立即写盘。选择「暂不使用大模型」不会删除已有文件。
- 多配置模式下选择页底部不展示「下一步」（没有可执行的保存动作）；提供「跳过」按钮：保留现有 `llm.json` 不变（不保存当前表单内容），直接进入下一步。
- 大模型配置窗口的每个条目在左侧操作列、删除按钮之后提供「测试连接」按钮（单条目也显示）：使用该条目当前表单值调用共享的 `testLlmConnection`，不保存、不关窗；结果展示在 Base URL 下方并以消息提示同步。

### D12 搜索条件步骤：确认页之后询问，点击选项直接执行

在第 10 步确认设置与第 12 步完成之间插入第 11 步「搜索条件」：

- 步骤内部两个视图（`searchView`）：`question` 的标题为「BOSS直聘是否总在给你推荐与你的求职期望无关的职位？」，副标题为「你可以点击此处打开BOSS直聘职位推荐页面来手动确认」；「点击此处」经 `open-site-with-boss-cookie` 以 BOSS 登录凭据在用户配置的浏览器打开 `https://www.zhipin.com/web/geek/jobs`，避免用户还要在系统浏览器里重新登录。下方提供两个上下排列的动作按钮，点击即执行；底部保留一个**禁用的「下一步」占位按钮**（文案「请从上方选项进行选择」），动作不依赖它：
  1. 「是的，BOSS直聘推荐的职位和我的求职期望无关，我期望设置搜索条件来更准确地搜索职位」→ 直接切到表单视图（不保存）。
  2. 「我暂时没有遇上这种情况，目前推荐的职位依然正常符合我的求职期望」→ 写完成标志并直接进入完成页。
- 询问视图不展示功能介绍卡片或操作提示；「之后可以在主面板…随时调整」这句提示放在职位来源列表视图的底栏（`oobe-footer__left`），不占用询问视图与完成页。
- `form` 展示与主配置页一致的职位来源列表（标题「你想投递BOSS直聘上哪些列表里的职位？」+ `JobSourceDragOrderer`）。表单的「上一步」回到询问视图（保留已设置的来源列表），再次点击第一个按钮可回到列表；询问视图再后退才回到确认页。
- 列表下方加入「你希望BOSS直聘为你筛选出什么样的职位？」区块：遍历方式固定为 `STATIC_COMBINE`，用静态文本展示「筛选条件遍历方式：使用固定组合条件进行遍历」，不渲染主配置页的下拉框；条件表复用 `StaticCombineBossRecommendFilter`，保留添加/删除/排序/编辑能力，并展示当前组合条件数。两处标题旁复用主配置页的帮助提示（对照图与自动组合说明图），「添加条件」上方补 8px 间距。
- 进入列表视图时按 `state.cities` 生成固定组合条件（每城一条、仅 `city` 有值），通过 `staticConditionsSourceCities` 记录上次自动生成的城市：当前条件仍与自动生成结果一致（或为空）才按最新城市重建；用户手动改过则保留。这样返回修改城市不会覆盖手工条件。
- 保存时把 `combineRecommendJobFilterType = 2` 与 `staticCombineRecommendJobFilterConditions` 一并写入；未选择城市时为空数组，运行时由 `formatStaticCombineFilters` 兜底为一次初始空条件遍历。
- 保存与完成标志：确认页的保存不再写完成标志（按钮改为「保存并继续」）；完成标志改由搜索条件步骤收尾时写入——回答「否」时只写标志，回答「是」时把 `jobSourceList` 与其余配置一起经 `oobe:save-complete-config` 整体再存一次（该次不重复快照旧配置历史，快照只在确认页保存前做一次）。
- 只有 `searchIntent === 'yes'` 时载荷才携带 `jobSourceList`；回答「否」时不携带，整体覆盖回落模板默认值（只投递期望职位）。
- 职位来源列表复用主配置页的 `JobSourceDragOrderer`，表单 ↔ 配置转换抽到共享模块 `JobSourceDragOrderer/job-source-model`（纯搬运，主配置页行为不变）。默认状态只有「根据设置的求职期望推荐的职位」启用；为「通过搜索找到的职位」添加关键词会自动启用该来源（组件既有行为）。

## Risks / Trade-offs

- [首启行为变化影响既有 E2E] → E2E fixture 默认预置 `ui-oobe-complete-flag`，既有用例继续走主界面；OOBE 专用 spec 删除完成标志后走真实判定（老用户同样展示），强制开关只保留给显式覆盖测试。
- [老用户升级被打断] → 只引导一次；所有用户都可「暂不配置，直接进入主界面」，跳过不修改配置；新用户随后仍需同意协议；不记录开始标志，中途退出也不会被特殊续跑。
- [AI Prompt 生成依赖网络/模型] → 失败时明确提示并保留本地草稿，不阻断保存；用户可编辑或稍后在主配置页重新生成。
- [浏览器检测耗时较长] → 步骤内展示加载态，并提供「跳过」；重新检测期间保留已有结果，检测不落盘，用户确认才保存。
- [配置整体覆盖] → 以模板默认值重建 `boss.json` 再覆盖向导字段；用户在主面板里配置但向导未覆盖的项（公司白名单、活跃度、职位来源等）会在完成向导后恢复默认。这是产品明确要求，确认页会提示。覆盖前会把旧筛选条件与 Prompt 快照到筛选历史，用户仍可从历史记录恢复旧条件。
- [旧配置只有默认值] → `hasFilterConditions` 为 false 时不写正则历史，只按非空 Prompt 写 Prompt 历史；避免每台新机器都留下一条「全是默认值」的历史记录。
- [Windows 专用浏览器路径/注册表逻辑无法在 macOS 实跑] → 不修改解析器本身，仅调用；相关平台差异由既有单测覆盖。

## Migration Plan

1. 发布后首次启动：所有没有完成标志的用户（含已有有效 Cookie 的老用户）进入向导；老用户在欢迎页可点「暂不配置，直接进入主界面」跳过，之后不再自动展示。
2. 可从左侧导航「全局设置 → 配置向导」随时重启；完成标志不会被清除，仅重走流程。
3. 回滚：删除 `features/oobe/window.ts` 与 `pre-enter` 中的 `openOobeWindow()` 分支即可恢复旧首启（协议/浏览器弹窗）链路；存储中的两个新标志文件不影响旧版本读取。

## Open Questions

- 手稿中的「AI 复核」按钮文案可能也有「AI 修复」之意；本变更按「复核（解释筛选条件）」落地，不自动改写配置。
- 职位类型在 AI 模式下的表达：本变更把所选类型同时写入职位类型正则并纳入生成 Prompt 的结构化条件，运行时 AI 判定仍按用户 Prompt 执行。
