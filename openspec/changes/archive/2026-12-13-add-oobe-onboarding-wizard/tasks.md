## 1. 主进程：OOBE 状态与 IPC

- [x] 1.1 新增 `packages/ui/src/main/features/oobe/state.ts`：完成标志路径与读写、`shouldShowOobe()`（只看完成标志：没有标志就展示，老用户升级也引导一次）、协议标志写入。
- [x] 1.2 新增 `packages/ui/src/main/features/oobe/ipc.ts`：初始化状态（Cookie/浏览器/LLM 配置/协议与完成标志）、浏览器检测/读取/保存/下载、同意协议、自动登录、保存与测试 LLM 配置、完成、退出。
- [x] 1.3 修改 `flow/OPEN_SETTING_WINDOW/ipc/index.ts`：注册 OOBE IPC；`pre-enter-setting-ui` 先判 OOBE，命中时打开并等待独立模态向导窗口；不写开始标志、不续跑；首次启动直接关窗且未同意协议时退出应用，否则继续原有协议/浏览器检查。
- [x] 1.4 修改 Cookie 助手：窗口选项新增 `autoLaunch` / `autoSaveOnCookieCollected` 与查询通道；`login-with-cookie-assistant.ts` 透传；渲染页按选项自动启动登录、Cookie 到达后自动保存。
- [x] 1.5 预加载新增 `window.api.oobe` 与类型声明（含 `saveCompleteConfig` / `openWizard` / `finishWizard` / `closeWizard`）。
- [x] 1.6 新增 `features/oobe/window.ts`：独立 BrowserWindow、单例复用、`oobe:window-complete` 完成与 `oobe:window-close` 关闭、窗口 `closed` 收尾的 Promise；欢迎页系统关闭按钮经 `oobe:set-close-guard` / `oobe:close-requested` 拦截并交给渲染层确认，完成或确认跳过时放行；Windows/Linux 用原生 modal，macOS 用非 modal 子窗口 + 父窗口不可聚焦与透明点击遮罩以保留标题栏（不能用 `setEnabled(false)`，它会附加 alpha=0.5 的假 sheet；也不能用 `setIgnoreMouseEvents(true)`，点击会穿透到后方窗口）。
- [x] 1.7 新增 `oobe:save-complete-config`：`buildCompleteBossConfigFromPayload` 以模板默认值为底整体覆盖 `boss.json`；空薪资类型回落 `[1]`，AI 无 Prompt 回落正则。
- [x] 1.8 新增 `oobe:get-previous-boss-config`：覆盖前读取旧 `boss.json`，供渲染层把旧筛选条件写入筛选历史；预加载与类型声明同步。
- [x] 1.9 模板 `default-config-file/boss.json` 的 `combineRecommendJobFilterType` 默认改为 2（固定组合），新用户首次初始化与向导整体覆盖都得到该默认值；配置页下拉把「使用固定组合条件进行遍历」放第一项，表单占位默认同步改为固定组合，旧配置缺字段的加载兜底仍为自由组合（与运行时一致）。
- [x] 1.10 左侧步骤轨把「搜索条件」作为独立阶段（phase = 搜索条件），与开始、准备、智能能力、求职期望、完成并列。
- [x] 1.11 移除「有有效 Cookie 即老用户、静默写完成标志并跳过」的迁移：`shouldShowOobe()` 只按完成标志判定，从旧版本升级的老用户也会被引导一次。

## 2. 渲染层：OOBE 壳层与路由

- [x] 2.1 `router/index.ts` 新增 `#/oobe`（标题「配置向导」，仅供独立向导窗口加载）；`BootstrapSplash` 只等待 `pre-enter-setting-ui` 返回后路由到 `/main-layout`，不再自行进入 `/oobe`。
- [x] 2.2 新增 `page/Oobe/state.ts`：步骤/屏幕模型、默认状态、LLM/Cookie/浏览器预填；求职期望与不合适处理从空白/默认值开始，不读取旧 `boss.json` 筛选配置；校验（协议/浏览器/登录/LLM/薪资/匹配方式）、保存载荷构造。
- [x] 2.3 新增 `page/Oobe/index.vue`：品牌壳层（左侧步骤轨 + 右侧标题/内容/底栏）、步骤过渡、上下步与子屏导航、完成/退出动作。
- [x] 2.4 新增 `page/Oobe/style` 或 scoped 样式：青绿品牌色覆盖、卡片/按钮/输入/步骤轨/空态/加载态，统一间距与状态反馈；壳层铺满窗口内容区，无四周留白、圆角与投影。

## 3. 渲染层：11 个步骤

- [x] 3.1 `StepWelcome`：欢迎语、约 3-5 分钟说明、开始配置。
- [x] 3.2 `StepAgreement`：landing-page iframe、`postMessage` 校验、不同意退出/同意并继续；打开向导时已同意协议则整步跳过（`skipAgreement` 会话快照，本次同意不会让屏幕消失）。
- [x] 3.3 `StepBrowser`：加载态、找到浏览器卡片（名称/路径/兼容性，不展示品牌图标）、重新检测/换一个浏览器/手动查找/直接下载/跳过；重新检测复用已保存记录，空结果时保留原浏览器。
- [x] 3.4 `StepBossLogin`：打开 BOSS 直聘网站（自动登录助手）、等待态、成功状态；未登录时下一步文案为「跳过，稍后登录」且保持可用，底栏不再展示强制登录提示。
- [x] 3.5 `StepLlmIntent`：三条能力说明 + 暂不使用/使用大模型两张选择卡。
- [x] 3.6 `StepLlmConfig`：0/1 份配置直接回填内联表单；多份配置先展示「使用配置窗口」与「重置后重填」；两个视图可独立后退（表单 → 选择页 → 大模型意愿，前进仍回选择页），选择页不展示「下一步」、提供「跳过」保留现有配置；保存后按实际数量决定视图（多份回选择页、只剩一份回内联表单），从下一步后退随之回到对应页面；内联表单点「保存并继续」立即写盘并进入下一步；配置窗口点「确定」立即写盘并进入下一步、点「取消」/关窗停留在选择页；重置保存整体覆盖 `llm.json`。表单含 Base URL（配置模板）、model、深度思考强度、解读最大输出 token、API Secret、测试。
- [x] 3.7 `StepFilters`：3 个子屏——工作地+经验（勾选卡）、薪资（5 种计薪方式、至少一项；全职 + 月薪 K 且输入框启用时「千元」加粗，输入框与单选按钮垂直居中，输入框下方右对齐展示 `即 {K × 1000} 元`，带千分位，切年包/空值时隐藏；月薪 K 与年包上限均为 10000）、职位类型（复用 BOSS 枚举选择器）。
- [x] 3.8 `StepNotSuit`：复用 `NotSuitStrategyCard`，仅城市/经验/薪资/职位类型四行；向导传 `hideScope` 隐藏范围列，三个范围字段固定写入 `NOT_SUIT_CONFIG_DEFAULTS` 默认值 `2`。
- [x] 3.8b `FilterMatchMode`：匹配方式改为独立步骤，位于不合适处理之后、确认设置之前；步骤轨新增「匹配方式」，总步数 12。
- [x] 3.9 `StepReview`：确认页按匹配方式分支——正则模式第一行展示占满整行的匹配方式，第二行用表格汇总筛选条件/筛选值/不合适处理，AI 复核保持在其后；AI 模式只展示占满整行的匹配方式与 AI 筛选 Prompt，不展示大模型配置状态。AI 模式下生成并编辑 Prompt（`buildOobePromptForm` 显式带入默认活跃度 7 与 `jobNotActiveStrategy` 1，使 Prompt 体现隐含的活跃度筛选与默认标记策略）；保存并继续。AI 复核配置由 `buildOobeExplanationConfig` 生成，显式带入默认活跃度 7 并展开 `state.notSuit` 全部策略；`filter-explainer.mjs` 白名单与提示词同步增加不合适处理说明和输出章节，避免解释遗漏隐含活跃度与策略。复核请求带 `scopeSelectionHidden`，提示词说明范围不可见且固定为默认值。Prompt 生成期间底栏按钮 loading 且禁用、Prompt 输入框禁用；返回上一步或离开页面时通过 `requestId` 取消润色请求并重置 loading。
- [x] 3.10 `StepDone`：完成祝贺、后续修改路径、完成按钮发送 `oobe:window-complete` 关闭向导窗口，主窗口随后进入主面板；两张说明卡片等宽等高、顶边对齐（清掉通用卡片相邻 margin）。
- [x] 3.11 左侧「全局设置」新增「配置向导」入口，调用 `window.api.oobe.openWizard()` 打开独立模态窗口；完成时提示「配置已更新」。主进程在向导 `completed=true` 关闭时向 parent 发送 `oobe:completed`；主面板监听后重读 `fetch-config-file-content`，同步匹配方式/筛选条件（`KeepAlive` 缓存时也生效）。
- [x] 3.12 大模型配置窗口每个条目在删除按钮后新增「测试连接」按钮（单条目也显示）；抽共享 `testLlmConnection`，注册/注销 `llm-config:test`，测试不保存不关窗。
- [x] 3.14 `StepSearch`：确认页之后询问「BOSS直聘是否总在给你推荐与你的求职期望无关的职位？」；副标题中的「点击此处」经 `open-site-with-boss-cookie` 在用户配置的浏览器打开 `https://www.zhipin.com/web/geek/jobs`，下方两个上下排列的动作按钮，底部保留禁用的「下一步」占位按钮（文案「请从上方选项进行选择」），点击第一个直接展示职位来源列表（复用 `JobSourceDragOrderer`，默认只有期望职位启用，添加关键词自动启用搜索来源），列表下方复用 `StaticCombineBossRecommendFilter` 展示固定组合条件（拖拽手柄样式与主配置页一致，补齐 el-card 局部变量；两处标题旁加入主配置页帮助提示；「添加条件」上方补 8px 间距）（遍历方式固定、无下拉框，按上一步城市每城生成一条仅含城市的条件，手动编辑后不被覆盖），点击第二个直接写完成标志并进入完成页；表单后退回询问视图并保留来源列表。完成标志改由本步骤收尾写入：点击第二个只写标志，列表视图保存时把 `jobSourceList`、`combineRecommendJobFilterType=2`、`staticCombineRecommendJobFilterConditions` 与其余配置整体再存一次后写标志（不再重复快照旧配置历史）；确认页按钮改为「保存并继续」且不再写完成标志。
- [x] 3.15 欢迎页对所有用户提供跳过入口：底栏在「开始配置」左侧显示「暂不配置，直接进入主界面」；点击该按钮或系统关闭按钮都先弹出关闭确认框（标题「你确认要关闭此向导吗？」、正文说明可从左侧导航重新打开、取消/确认，确认按钮 primary，禁遮罩/Esc/右上角关闭），取消留在欢迎页；确认后调用 `oobe:complete` 写完成标志并以 `oobe:window-close` 关闭窗口，不保存任何配置，也不发送 `oobe:completed`（避免主面板误提示「配置已更新」）；主进程在完成标志与协议标志都存在时直接放行，新用户缺少协议标志时补弹一次首启协议窗口；期间禁用主按钮。
- [x] 3.13 `StepReview` 保存前读取旧 `boss.json` 并调用 `savePreviousFilterHistory`：旧 Prompt 写入 Prompt 历史，旧正则条件经 `hasFilterConditions` 判定后写入正则历史；模板默认值不产生正则历史，写入失败只记日志、不阻断保存。
- [x] 3.16 配置页 AI 匹配标签页、AI 筛选 Prompt 下方新增「每次分析职位数」输入（`jobFilterListBatchSize`，默认 15，留空/无效回落 15）；归一化拆到无 Node 依赖的 `job-filter-batch-size.mjs`，配置页加载、保存与 worker 读取三处共用；worker 列表判定按该值分批。
- [x] 3.17 deepseek-reasoner 预置「解读最大输出 token」提到 32768（推理模型思考计入 max_tokens）；`requestLlmJsonWithRetry` 检测 `finish_reason === 'length'` 与「缺少 match/mismatch/unknown 数组」两种截断表现，报错提示减少「每次分析职位数」或调大 token；生成的 Prompt 里职位类型只写所选名称、不再概括「职位方向：上级分类」（避免「前端/移动开发」把同组 Android 卷进来）。

## 4. 复用与重构

- [x] 4.1 从 `LlmConfig/index.vue` 提取模型预设/服务商常量到共享模块，两处共用。
- [x] 4.2 `NotSuitStrategyCard` 增加可选 `only` 属性（默认不变）。
- [x] 4.3 `JobTypePickerDialog` 的 `apply` 事件回传所选名称（既有调用忽略额外参数）。

## 5. 测试与验证

- [x] 5.1 单测：`features/oobe/state.test.ts`（标志优先级、老用户升级仍展示、完成/跳过后的标志、协议写入）、OOBE 纯逻辑（校验/载荷/空白初始化/协议跳过、只按完成标志判定首启、中途退出不续跑、月薪 K→元千分位换算、匹配方式独立步骤位于不合适处理之后且确认页之前、搜索条件步骤位置与 jobSourceList 载荷、Prompt 表单包含默认活跃度与标记策略、AI 复核配置包含默认活跃度与全部不合适策略）、`NotSuitStrategyCard`（隐藏范围列后每行只剩策略下拉）、`filter-explainer.test.mjs`（白名单含策略字段、异常策略回落默认值、提示词含「不合适处理」章节与策略含义、`scopeSelectionHidden` 约束）、`gpt-request.test.mjs`（`completes` 透传 `AbortSignal`）、`buildCompleteBossConfigFromPayload`（默认重、空字段、AI 无 Prompt、批次字段无效回落 15）、`llm-job-filter-cache.test.mjs`（`normalizeJobFilterListBatchSize` 对 0/负数/小数/非数字/缺失统一回落 15）、`llm-job-filter.test.mjs`（`finish_reason=length` 报错带指引、缺少分类数组报错提示减少每次分析职位数）、`filter-prompt-builder.test.mjs`（职位类型只写所选名称、不概括职位方向，前端类不把 Android 卷进来）、`filter-assets.test.ts`（`hasFilterConditions` 对默认值/城市经验/薪资金额/计薪方式/活跃度/Prompt 的判定）、`job-source-model.test.ts`（表单↔配置转换）、`BootstrapSplash` 不再进入 `/oobe`、Cookie 助手选项通道。
- [x] 5.2 E2E fixture 默认写入 `ui-oobe-complete-flag`；`e2e/oobe-onboarding.spec.ts` 覆盖：独立窗口打开与主窗口等待、协议未勾选拦截、逐步配置（浏览器预置记录、Cookie 预置、LLM 预置）、完成时整体覆盖旧配置、空字段回默认、覆盖前把旧筛选条件与旧 Prompt 写入 daemon 筛选历史（直接查询 `/api/filter/history`）、月薪 K 换算备注（填写 20 显示「即 20,000 元」、千元在启用时加粗且为主文字色/未勾选时普通、输入框与单选按钮垂直居中、备注与输入框右边缘对齐、切年包隐藏并恢复「万元」普通样式、切回再显示、月薪 K 与年包输入 10001 均钳制为 10000）、不合适处理步骤不展示标记范围且保存后三个范围字段为默认值 2、欢迎页不再出现「中途退出/下次启动继续」文案、完成页两张说明卡片等宽等高且顶边对齐、匹配方式为第 9 步且位于不合适处理之后、Prompt 生成时底栏 loading/禁用且 Prompt 输入框禁用、返回上一步取消润色请求、确认页分支（正则模式匹配方式占满首行、筛选条件/筛选值/不合适处理合并为四行表格、AI 复核禁用；AI 模式只展示占满整行的匹配方式与 Prompt，不展示表格与已配置状态）、新用户默认固定组合遍历（OOBE 完成后 boss.json 的 combineRecommendJobFilterType 为 2）、配置页下拉第一项为固定组合、自由组合城市选择器用例显式种子 1、渲染保存用例断言遍历方式仍为固定组合、搜索条件步骤（询问视图标题为「BOSS直聘是否总在给你推荐…」、副标题「点击此处」通过 `open-site-with-boss-cookie` 打开 `/web/geek/jobs`、两个上下排列的动作按钮、底部为禁用的「下一步」占位并显示「请从上方选项进行选择」；点击第二个直接完成并保持默认职位来源；点击第一个展示职位来源列表、列表视图底栏显示「之后可以在主面板…随时调整」、拖拽手柄可见且带渐变样式、两处帮助入口可见且固定组合帮助内容可展开、「添加条件」上方间距 8px、添加关键词自动启用搜索来源、固定组合条件按已选城市每城生成一条且只有城市有值、保存后 boss.json 的 jobSourceList 含关键词 children 且 staticCombineRecommendJobFilterConditions 含两条城市条件、后退保留）、已同意协议跳过协议步骤、直接关窗后进入主面板、重新检测浏览器保留已可用结果、左侧导航重新打开向导、重新打开向导选择 AI 后主窗口匹配方式同步为 AI、多模型时配置窗口确定进入下一步、取消停留在选择页、重置后只保留一份配置、表单后退回选择页且再前进不跳过选择页、保存后只剩一份配置时后退直接回到内联表单、选择页不出现；内联配置点击保存并继续立即写盘；多模型选择页不展示「下一步」、可跳过且保留原配置；大模型配置窗口逐条测试按钮调用测试通道、展示结果且不写盘、AI 匹配下「每次分析职位数」可配置（种子 0 回落 15、填 10 保存写回 10、清空回落 15）。
  - 目标 E2E 用例逐条通过（`--workers=1 -g`）；`build:unpack` 成功。E2E 同时断言 macOS 上向导是非 modal 子窗口、标题包含「配置向导」、父窗口可聚焦性被关闭且未启用 `setEnabled(false)`；向导打开时父窗口出现点击遮罩，点击遮罩后焦点回到向导，向导关闭后遮罩移除。
- [x] 5.3 运行 `pnpm --filter geekgeekrun-ui typecheck`、相关单测、`pnpm test:coverage`（不跌破门槛）。
  - typecheck 棘轮 92/93 通过；相关单测全绿。全量 `pnpm test:unit` 261 文件 / 2793 条全绿——顺手修掉 2 条 skill-installer 既有失败（重新运行 `sync:skill-bundled` 同步 CRLF 漂移的 bundled 内容；Cherry Studio 单测按平台传 `platform` 并补 macOS 用例）。`pnpm test:coverage` 通过（测试范围内行覆盖 85.26%，≥80% 门槛）。OOBE 纯逻辑（model/store/state）已有单测，整窗页面按仓库约定排除覆盖率并交 E2E。
- [x] 5.4 如需打包验证：`pnpm --filter geekgeekrun-ui build`（或 `build:unpack`）并跑目标 E2E 用例。
- [x] 5.5 视觉留档：在相同窗口尺寸下截图各步骤（保存到 `test-results/`，不提交）。
- [x] 5.7 Windows/Linux 专项验收（2026-12-13，devbox + ubuntu2 容器）：原生 `modal: true` 分支、父窗口链路与整体运行已实跑通过。
  - Windows（devbox，`build:unpack` + `build:win` 均成功）：`oobe-platform-acceptance` 全部 PASS——`isModal=true`、有 parent、无 macOS 遮罩、关闭后父窗口恢复 enabled/focusable；「首次启动走完向导并整体覆盖配置」「老用户升级跳过」「系统关闭按钮确认」「新用户跳过补弹协议」用例全绿。
  - Linux（192.168.66.1 上的 ubuntu2 容器，Ubuntu 24.04.1 + XFCE/Xvnc，`build:unpack`）：同样验收项与 4 条用例全绿。
  - 容器首轮失败是环境问题：容器内 pnpm store 预置了 node ABI 的 better-sqlite3，`install-app-deps` 因 `/config/.npm` 属主为 root 而无法写缓存，静默沿用了旧二进制，daemon 查询返回 500（`Module did not self-register`）；`chown` 后重建 Electron ABI 并重新打包即通过，非产品缺陷。
  - 顺带修正跨平台 E2E：仅 macOS 断言父窗口遮罩；Linux 打包可执行文件名为 `geekgeekrun-ui`；协议 iframe 需等 `load` 完成再点「下一步」。
- [x] 5.6 补充老用户升级与跳过入口验证：`state.test.ts` 断言有有效 Cookie 但无完成标志时仍展示且不静默写标志；E2E 不再用 `GEEKGEEKRUN_FORCE_OOBE` 绕过判定，新增「老用户升级后展示一次、跳过按钮位于主按钮左侧、确认后写完成标志且配置不变」「新用户跳过向导后补弹一次协议窗口、同意后进入主面板」「欢迎页系统关闭按钮弹确认框、取消保留向导、确认后关闭」用例。
