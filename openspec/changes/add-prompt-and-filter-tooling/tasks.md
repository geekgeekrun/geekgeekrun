## 1. 前置抽取与纯函数

- [x] 1.1 在 `packages/geek-auto-start-chat-with-boss/` 新增 `filter-prompt-builder.mjs`，实现「当前正则表单 → Prompt」与「向导结构化条件 → Prompt」两个纯函数；用单测覆盖固定输入输出、空条件与字段缺失
- [x] 1.2 从自动开聊主循环抽取 `filter-evaluator.mjs`：输入职位/详情 + 正则模式配置，输出 `{matched, reasons}`；先逐字复制旧判定，跑同一 fixture 与旧实现逐字段比对全绿后再替换调用点
- [x] 1.3 为评估器补充城市、薪资、经验、学历、公司、职位名称/类型/描述、活跃度的单测，断言原因列表与“未配置即不限”的语义
- [x] 1.4 新增本地预置测试职位 fixture（至少覆盖完全匹配、城市不符、薪资不符、经验不符、公司黑名单、描述正则不符、活跃度不足各一条），并校验 JSON 可被测试导入

## 2. 页面结构拆分

- [x] 2.1 把「职位列表筛选条件」改为「字符串/正则匹配」与「AI匹配」两个选项卡；断言切换后 AI 页显示 Prompt 与生成 Prompt 工具；Prompt→正则工具在字符串/正则页
- [x] 2.2 把字符串/正则中的全部“不匹配时/标记范围”策略拆到页面底部独立 Card，验证不再出现在筛选 Card 内
- [x] 2.3 已拆出 `PromptAuthoringPanel` / `FilterAssetList`（历史+收藏）/ `NotSuitStrategyCard` / `FilterMatchTestDialog`；`FilterModeTabs` 保留在页面内联（两个 pane 的 slot 内容占该文件绝大部分，单独拆出无收益，已在实现说明中记录偏离）
- [x] 2.4 为拆分后的组件补最小挂载测试，确保原有字段仍能读写 `formContent`，保存/校验入口不变

- [x] 2.5 两个选项卡本质是「筛选方式」单选：标题里加 radio 圆点（纯指示，点击仍由 `el-tabs` 接管，`jobFilterMatchType` 与运行时读取不变）；E2E 覆盖圆点选中态随标签互换、保存写回 `ai`/`regex`、已存 AI 时重开回显。**没有**把 `el-tabs` 换成 `el-radio-group`——用户要求外观保持选项卡

- [x] 2.6 历史记录/收藏的两块列表从选项卡面板里搬进右侧抽屉：标题行右上角两个入口（「历史记录」「收藏」），抽屉内容按当前单选的筛选方式切换（regex → 正则列表，ai → Prompt 列表），回填后关抽屉。新增 `FilterAssetDrawer`（`FilterAssetList` 加 `fill` 属性去掉内部限高与边框）。偏离：抽屉里**一次只放一个列表**（点哪个入口开哪个），而不是把两块原样并排搬进去——抽屉窄，并排会把摘要挤成窄条；列表以 `scope:kind` 作 key，避免关闭动画期间换了方式却不重新拉取。入口用绝对定位贴在标题行右侧，因为 `el-tabs` 没有右侧插槽

## 3. Prompt 辅助生成

- [x] 3.1 在 `boss.json` 增加 `filterPromptGenerationMode`（默认 `local`）与生成方式选择 UI；读取当前表单（含通用配置合并后的有效值）生成草稿，展示可编辑预览；单元测试断言空条件、完整条件与取消不覆盖原 Prompt
- [x] 3.2 实现 LLM 润色路径：先产本地基准草稿，只允许模型改写措辞；无模型/请求失败时保留本地草稿并提示
- [x] 3.3 实现 Prompt 生成向导：分步收集城市、薪资、经验、学历、公司白名单/黑名单、职位关键词、活跃度、标记倾向；支持上一步/下一步/取消，完成仅产出草稿
- [x] 3.4 为向导补组件测试：必填校验、取消不修改、完成后草稿包含全部已填条件

## 4. Prompt → 正则

- [x] 4.1 新增 Prompt→正则的模型调用与解析：复用 `llm.json`/`gpt-request` 约定，要求完整字段 JSON（公司/城市/薪资/经验/三正则/匹配逻辑/活跃度（项目表达））；缺失或非法值回落默认值；对每个正则做 `new RegExp` 编译校验
- [x] 4.2 失败路径：未配置模型时拉起 `llmConfig` 助手并阻止生成；请求重试后仍失败、返回非法 JSON、非法正则时保持表单不变并提示
- [x] 4.3 实现字段级预览/确认回填：只写入生成且校验通过的字段，未生成字段保持原值；单测覆盖部分字段、全部字段、取消
- [x] 4.4 在 `skills/geekgeekrun`/配置页文案中说明复用同一 LLM 配置与安全边界，不把 SKILL 当运行时 API
- [x] 4.5 在 Prompt→正则区域增加“手动输入 Prompt 生成正则”对话框；输入草稿存 localStorage 并在下次打开回显，关闭不丢，不写 boss.json/历史
- [x] 4.6 补对话框组件测试：回显上次输入、用对话框内容生成、取消不覆盖表单 Prompt

- [x] 4.7 强化 Prompt→正则的提示词并把校验收敛到配置页的合法取值：提示词加「正则语义（命中才通过、排除用负向先行断言）」「薪资单位随计算方式变」「工作经验可选项 / 城市目录」与 3 个示例；校验侧工作经验收敛到下拉选项、城市收敛到城市选择器目录、薪资两位小数+颠倒互换+单位提醒；预览薪资标签带单位。示例作为回归样本（零错误 + 排除写法经评估器实测）。**顺带发现旧提示词的缺陷**：它让模型无论月薪还是年包都按 K 输出，而年包在配置页是万元，会差 10 倍量级

- [x] 4.8 排除词识别否定说法：新增 `exclude-keyword-regexp.mjs`（`buildExcludeKeywordsLookahead` 构造、`upgradeExcludeLookaheads` 把朴素的 `^(?!.*(外包|驻场))` 确定性升级，幂等，带正则语法的不动）；Prompt→正则的名称/描述正则校验后升级，提示词告诉模型朴素写法即可；配置页「前端开发工程师（不考虑外包、兼职）」模板改用它。用例表覆盖被否定放行 / 真外包仍排除 / 「无论、不仅」不算否定 / 同段有未否定的仍排除 / 标点隔开不算被否定 / 长文本不卡顿，并对三处关键设计做了变异验证；E2E 选模板→保存→写盘。**已知局限**：否定词离关键词超过 4 字按未否定处理

## 5. 历史与收藏持久化

- [x] 5.1 新增 `FilterHistory` 与 `FilterFavorite` 实体、两张表的迁移与 `initDb` 注册；跑 `initDb(':memory:')` 验证全新库与已有库都能迁移
- [x] 5.2 实现 `filter-history` 与 `filter-favorite` 服务/控制器：按 `kind` 查询、保存/去重、删除、按最近使用排序；补端点测试
- [x] 5.3 统一内容规范化与 `sha256(kind + canonicalJson(content))` 去重；单测覆盖键序不同、Prompt/正则不同 kind、两张表各自去重
- [x] 5.4 `openspec validate add-prompt-and-filter-tooling --strict` 通过；delta 声明 17 张表与 FilterHistory/FilterFavorite，主 spec 的数量变更在 archive 时并入

## 6. 历史/收藏 UI

- [x] 6.1 实现 Prompt 历史面板：列表、回填、删除；回填后更新历史表最后使用时间
- [x] 6.2 实现 Prompt 收藏面板：从历史收藏/取消收藏、回填、删除；验证删除历史不影响收藏表
- [x] 6.3 实现正则/字符串历史面板：按字段生成摘要，回填只覆盖历史记录包含的字段；删除与排序符合 spec
- [x] 6.4 实现正则/字符串收藏面板：收藏/取消收藏、回填、删除；验证收藏表独立去重且未包含字段不被清空
- [x] 6.5 为四个面板（Prompt/正则 × 历史/收藏）补渲染层测试（空态、回填、删除、取消收藏），并验证不触碰 `boss.json`

## 7. 职位匹配测试窗口

- [x] 7.1 新增测试职位来源：从 `jobLibrary` 读取已抓取职位、加载本地预置 fixture；支持多选组合，断言不写数据库
- [x] 7.2 在 UI 主进程实现正则评估服务：接收当前表单配置 + 选中职位，走 `filter-evaluator`；先完成纯本地、不出网的测试窗口
- [x] 7.3 实现 AI 测试受控路径：用户点击“AI 测试”先弹窗确认消耗额度，确认后才调用 LLM；缺少模型时引导配置并取消
- [x] 7.4 实现测试窗口 UI：逐条展示匹配/不匹配与主要原因，AI 测试按钮明确标注消耗额度
- [x] 7.5 验证测试为只读：不创建 `mark_as_not_suit_log`/`chat_startup_log`、不启动任务、不调用 BOSS 页面；补单测/IPC 测试
- [x] 7.6 用同一份 fixture 比对测试窗口结果与自动开聊评估结果，断言口径一致

## 8. 验收

- [x] 8.1 `pnpm test:unit` 全绿、`pnpm test:coverage` 不低于 80%、`pnpm verify` 与类型棘轮不超基线
- [x] 8.2 `pnpm --filter geekgeekrun-ui build` 通过；`build:unpack` + `auto-chat-config.spec.ts` / `common-job-condition.spec.ts` 已在 macOS 本机通过（Windows 专项仍待 Windows 验收）
- [ ] 8.3 手工走查：正则→Prompt→向导→反向生成→收藏/回填→匹配测试完整闭环；确认取消/失败不写配置、不写数据库
- [x] 8.4 `openspec validate add-prompt-and-filter-tooling --strict` 通过，任务勾选与实现一致

## 9. 职位类型枚举（增量）

- [x] 9.1 内置 BOSS 职位类型快照（仅 `code`/`name`/`subLevelModelList`），提供 `pnpm run sync:boss-position-types` 手工同步脚本；数据单测断言结构、层级与名称
- [x] 9.2 `boss-position-types.mjs`：展开每一层、按 code/名称查找、目录文本、`^(?:...)$` 精确正则（长度倒序/元字符转义）+ 单测
- [x] 9.3 `JobTypePickerDialog`：搜索、勾选、预览、清空、应用；主配置页与「通用职位条件配置」页都有入口；组件单测
- [x] 9.4 Prompt→正则接入枚举：模型只输出目录名称；一级/二级名称展开为全部子类型；非枚举名称忽略并报错；单测
- [x] 9.5 E2E：主配置页勾选“后端开发”写回 `boss.json`；通用页勾选“前端/移动开发”写盘
