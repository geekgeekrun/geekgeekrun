## Why

简历目前只有一份，且入口藏在「已读不回自动复聊」页里：换方向求职时无法并存多份简历；内容只能手填，用户已有的 PDF/Word 简历无法复用；AI 职位匹配只能靠自然语言 Prompt 描述自己，模型看不到结构化的经历与技能。把简历从「一个表单」升级为「可导入、可多份并存的简历库」，才能让自动开聊真正按人岗匹配判断，也为后续帮用户输出简历留出数据基础。

## What Changes

- **简历库**：`resumes.json` 从「单条 `{name, content}`」扩展为「多条简历条目」（稳定 `id`、别名、内容、启用开关、来源、时间与导入元信息）。旧格式 MUST 可读，并迁移为首份简历；每份简历有一个「是否参与 AI 匹配与已读不回生成」的开关，切换立即生效。
- **简历内容模型**：按 BOSS 直聘简历编辑器的字段补齐基本信息（生日、期望城市、邮箱、电话、参加工作时间、性别、微信号、籍贯、政治面貌）与教育经历（学校/学历/起止年份/专业/在校经历）；长文本一律纯文本（保留换行与简单列表），不引入富文本工具栏与字数上限。联系方式与个人属性仅本地保存，MUST NOT 进入发给大模型的简历正文。
- **字段级 AI 辅助**：个人优势、工作描述、工作业绩、项目描述、项目业绩五个长文本字段提供「润色 / 简化 / 扩写 / 总结 / AI 编辑（自定义要求）」；结果先预览、确认后再回填当前字段，失败或取消不改变原文，且只修改当前草稿、不自动保存。
- **入口迁移**：新增「全局设置 → 简历维护」，以模态窗口打开现有简历编辑器；「已读不回自动复聊」页不再提供独立的编辑入口，仅显示所用简历摘要。
- **多简历编辑器**：左侧简历列表（启用开关、切换、未保存蓝点、别名编辑、新增、删除），切换不丢草稿；允许删空（空态展示新增/导入入口，不自动创建草稿）；右下「保存」只保存当前条目；左下「恢复到上次保存的内容」只恢复当前条目；移除「取消」；保存后窗口保持打开；带未保存草稿关闭窗口时弹出三选一确认（放弃 / 跳转到未保存条目 / 保存所有内容）。
- **文件导入与 LLM 解析**：支持拖入或选择**一个** PDF、DOCX、Markdown、PPTX、PNG、JPEG 文件交给大模型解析成结构化简历（一次解析产出一份结果），作为新的未保存草稿插入编辑器；选择多个文件时只使用第一个并提示。扫描件 PDF（无文本层）引导改用图片；`.doc`/`.ppt` 旧格式明确不支持。解析失败时不得编造内容，并尽量说明具体原因（余额不足 / 鉴权失败 / 限流 / 服务商不可用 / 网络失败）。
- **AI 匹配使用简历**：自动开聊「AI 匹配」保留「使用简历进行匹配」复选框（`boss.json.jobFilterUseResume`），复选框下方始终说明「把简历里的一部分内容将作为筛选条件发给AI大模型」。勾选后把**所有已启用简历**的 LLM 投影（按别名分节）拼入列表/详情两阶段的 Prompt；未勾选时行为与现状一致、不携带简历。勾选但**没有可用简历**（没有启用，或启用简历均无效）时追加「没有可用简历」与「去维护简历」入口；此时点模拟/正式运行 MUST 阻止并提示。AI 判定缓存与筛选条件快照 MUST 纳入启用简历内容的摘要哈希，简历变更后不得复用旧判定。
- **已读不回使用启用简历**：内容生成与启动前有效性校验统一取所有已启用简历（至少一份启用且有效）；没有启用简历或内容无效时弹引导对话框，直接打开简历维护窗口。
- **用量与预留**：简历解析请求记录 LLM 用量（新场景码）；导入结果保存教育经历与来源元信息，并提供「LLM 投影」与「导出投影」两种读取方式，后者为未来简历输出保留全部字段。
- **BREAKING（仅对内部读取方）**：`resumes.json` 顶层数组的元素形状变化。仓库内所有读取方（worker、IPC、E2E）随本变更一起迁移；旧文件保持可读。

## Capabilities

### New Capabilities

- `resume-library`: 简历库的文件格式与迁移、多份简历与启用开关、简历维护窗口与编辑器交互（侧栏、草稿、未保存守卫）、文件导入与大模型结构化解析、简历有效性判定。

### Modified Capabilities

- `read-no-reply-reminder`: 内容生成与启动前校验改为取所有已启用简历；简历编辑入口迁出该页。
- `auto-chat-core`: 「Prompt 驱动的 AI 职位筛选」在勾选使用简历时携带所有已启用简历；AI 判定缓存与筛选条件快照纳入启用简历内容哈希。
- `llm-integration`: LLM 用量记录增加「简历解析」场景码。
- `configuration`: `boss.json` 新增 `jobFilterUseResume` 开关字段（默认 `false`，缺失按 `false` 处理）。

## Impact

- **配置数据**：`~/.geekgeekrun/config/resumes.json` 结构扩展（旧格式兼容读取；新增 `enabled`，缺省视为启用）；`boss.json` 新增 `jobFilterUseResume`（默认 `false`）。守护进程 `/api/config` 的 JSON 请求体上限需从框架默认的 100KB 提高到足以容纳多份简历。
- **UI 主进程**：`packages/ui/src/main/features/resumeEditor/`（库读写、导入解析 IPC、窗口关闭守卫）、`features/llm-request-log.ts`（场景码）、`flow/OPEN_SETTING_WINDOW/ipc/index.ts`（有效性校验与打开入口）、`flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`（AI 模式简历预检）。
- **渲染层**：`page/ResumeEditor/`（侧栏、草稿状态、导入对话框）、`page/MainLayout/LeftNavBar/GlabalConfigPart.vue`（新入口）、`page/MainLayout/ReadNoReplyReminder.vue`、`page/MainLayout/GeekAutoStartChatWithBoss/index.vue`。
- **worker 包**：`geek-auto-start-chat-with-boss/llm-job-filter.mjs`（Prompt/缓存口径）、`filter-condition-snapshot.mjs`、`ai-filter-verification-cache.mjs`、`index.mjs`；新增 `resume-import.mjs`（解析 Prompt 与结果规范化）。
- **依赖**：新增 `pdfjs-dist`（PDF 文本层抽取）与 `jszip`（DOCX/PPTX 解包取文本）；图片走视觉模型，不引入本地 OCR。
- **测试**：上述纯函数与库读写的单测；`e2e/resume-editor.spec.ts` 扩展侧栏/草稿/关闭守卫/导入（解析 IPC 打桩）；`e2e/reminder-config.spec.ts` 与 `e2e/auto-chat-config.spec.ts` 覆盖启用简历与「使用简历进行匹配」开关。
