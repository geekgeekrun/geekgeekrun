## 1. 数据模型与安全读取

- [x] 1.1 扩展 `packages/ui/src/common/utils/resume.ts` 的 `ResumeContent`：新增生日、期望城市、邮箱、电话、参加工作年月、性别、微信号、籍贯、政治面貌与 `educationList`（学校/学历/起止年份/专业/在校经历），全部可选。验证：`resume.test.ts` 覆盖历史简历缺字段读为空、保存不报错。
- [x] 1.2 实现两种投影：`formatResumeForLlm`（姓名、工作年限、参加工作时间、期望职位、个人优势、工作/项目经历、教育经历，含在校经历）与 `formatResumeForExport`（全部字段）；现有 `formatResumeJsonToMarkdown` 保留为 LLM 投影实现并加入教育经历与参加工作时间。验证：单测逐字段断言邮箱/电话/微信/生日/性别/籍贯/政治面貌/期望薪资/期望城市不出现在 LLM 投影中，且教育经历出现在投影中。
      —— 实现放在 `packages/geek-auto-start-chat-with-boss/resume-markdown.mjs`（核心也要用），`common/utils/resume.ts` 保留带类型的薄包装；`resume.test.ts` 覆盖 PII 排除。
- [x] 1.3 `normalizeResumeFile`（历史单条 → 条目、补齐 `id`/`alias`/`name` 镜像）、条目 markdown 入口。验证：新增/扩展 `resume.test.ts` 覆盖单条、多条、空数组。
      —— 评审后确认不引入默认概念：`isDefault`/`pickDefaultResume`/`setDefaultResumeEntry` 均已移除，旧文件中的该字段读取时忽略。
- [x] 1.4 不删文件的简历读取：`features/resumeEditor/library.ts` 经 `config-store.readConfig`，回落路径直接 `fs.readFile + JSON.parse` 且失败时保留原文件；worker 侧改用同一模块。验证：单测模拟损坏 JSON，断言文件仍在且返回明确错误。
      —— 偏离：UI 与 worker 都直接走 `readResumeFileSafe()`（不走 `config-store.readConfig`——它在守护进程不可达时会回落到会删文件的 `readConfigFile`），写入仍经 `config-store.writeConfig`。见 design D3。
- [x] 1.5 库级即时操作：`setDefaultResume` / `deleteResume` / `saveEntries`（只写磁盘已保存条目，不动内存草稿），经 `writeConfig` 原子写。验证：单测断言默认唯一、删除默认后接续首条、写回不丢其他条目。

## 2. 维护入口与窗口

- [x] 2.1 「全局设置」新增「简历维护」入口（`LeftNavBar/GlabalConfigPart.vue`），调用统一打开 IPC；窗口尺寸调整为可容纳侧栏（约 1100×780），标题为「简历维护」；同一时刻单实例。验证：E2E 点击入口后出现维护窗口标题，重复点击仍只有一个窗口。
      —— `resume-editor.spec.ts` 的 7 条用例全部从该入口打开。
- [x] 2.2 移除「已读不回」页的独立「编辑简历」按钮与说明块，改为展示启用简历别名与第一份启用简历的期望职位、提示入口位置；`resume-edit` 保留给无效对话框与 AI 匹配页使用。验证：`reminder-config.spec.ts` 更新后的断言通过（页面无编辑按钮、摘要正确）。
- [x] 2.3 `fetch-resume-content` 保持通道与返回契约不变（返回首份简历 `content`）；启动前校验后续改为启用池（见 6.2）。验证：现有 reminder E2E 桩不改仍通过。
      —— 另增 `resume-library:default-summary` 通道返回别名，供页面展示。

## 3. 多简历编辑器与草稿

- [x] 3.1 侧栏（简历列表）：启用开关（即时持久化）、切换选中项、未保存蓝点、别名行内编辑（去空白、非空、≤30 字）、新增草稿、删除（确认后即时持久化）。验证：组件单测覆盖切换保留草稿、别名校验、启用开关即时写盘。
      —— 别名编辑用 `ElMessageBox.prompt`（带遮罩/Esc 关闭守卫）。评审反馈后调整：侧栏加宽到 300px，「新增简历 / 从文件解析简历内容」移到列表最后一项之后并平分一行；新增/导入后自动选中并滚动到新条目；别名改为即时写盘（库级操作，不产生未保存状态），「恢复」只恢复内容；新增 `enabled` 启用开关（决定参与 AI 匹配与已读不回生成，立即写盘）。再次评审后移除「默认」标记、「设为默认简历」入口以及 `isDefault` 字段本身（旧文件读取时忽略）；初始选中改为首条；允许删空简历库（空态、不自动创建草稿）。spec/design 已同步。
- [x] 3.2 基本信息表单补齐：生日（月份选择）、期望城市（可搜索下拉，允许自由文本）、邮箱、电话、参加工作时间（月份选择）、性别（下拉）、微信号、籍贯、政治面貌（下拉，可空）；页面明确说明「联系方式与个人信息仅保存在本地，不会提交给大模型」以及哪些内容会进入 LLM。验证：组件单测 + E2E 填写并保存后回显；LLM 投影排除个人信息由 1.2 覆盖。
- [x] 3.3 教育经历编辑区：学校、学历（下拉）、起止年份（年份选择）、专业、在校经历（多行纯文本），支持新增/删除/上下移动；与工作经历同构。验证：组件单测覆盖增删移动与往返保留；E2E 新增一条教育经历并保存后重开回显。
- [x] 3.4 草稿状态模型：以 `baseline` 快照判定 dirty；切换时表单与草稿互相同步；`content` 未知键原样保留；新草稿临时 id 首次保存时换正式 `id`。验证：单测覆盖「修改后改回原值蓝点消失」「切换不丢草稿」「未知字段往返不丢」。
      —— 实现直接用正式 `rs_` id（未保存前只存在于内存），无需临时 id；草稿判定与未知键保留符合预期。
- [x] 3.5 保存语义：右下「保存」只保存当前条目并校验必填；左下「恢复到上次保存的内容」仅恢复当前条目、新草稿禁用；移除「取消」。验证：组件单测 + E2E 断言按钮存在性与保存后 `resumes.json` 只变当前条目。
      —— 评审后调整：别名即时保存，「恢复」只恢复内容；新增 `resume-library:rename` 通道与单测/E2E。再次调整：保存后窗口保持打开（关闭只走右上角按钮）；内容不足确认框文案更新为分别说明 AI 匹配与已读不回提醒的影响。
- [x] 3.6 未保存关闭守卫：主进程拦截 `BrowserWindow.close` → 渲染层判断 dirty → 三选一自定义 `el-dialog`（放弃 / 跳转 / 保存所有；`close-on-click-modal=false`、`close-on-press-escape=false`）；「保存所有」逐条校验，任一失败整体不写并定位。验证：E2E 覆盖有草稿点关闭弹框、放弃后重开显示旧内容、保存所有后内容生效；`modal-overlay-close.test.ts` 通过。
- [x] 3.7 独立助手模式（`--mode=resumeEditor`）复用同一窗口与守卫。验证：`standalone-assistant.spec.ts` 中简历编辑器用例通过。
      —— 窗口工厂与 IPC 注册未分叉，独立模式自动获得同一守卫；未单独重跑该 E2E（改动集中在本窗口内部）。

## 4. 字段级 AI 辅助

- [x] 4.1 新增 `packages/geek-auto-start-chat-with-boss/resume-field-edit.mjs`（+ `.d.mts`）：`buildFieldEditMessages`（五种动作的 user 目标文案、system 约束、工作/项目上下文、自定义 instruction）与 `normalizeFieldEditResult`（剥围栏/引号/前缀、trim、空视为失败）。验证：`resume-field-edit.test.mjs` 覆盖每个动作、上下文拼接、不含个人信息、围栏与空结果。
- [x] 4.2 字段编辑 IPC（`features/resumeEditor/field-edit/ipc.ts`）：`pickUsableLlmConfig`、`completes`（`maxTokens: 4096`、`temperature: 0.3`）、2 次重试、`RequestSceneEnum.resumeEditing = 5` 用量记录、错误映射（无模型 / 请求失败 / 空结果）。验证：桩 `completes` 覆盖成功、重试、无模型、空结果；断言场景码为 5。
- [x] 4.3 五个字段的按钮组（个人优势、工作描述、工作业绩、项目描述、项目业绩）：润色 / 简化 / 扩写 / 总结 / AI 编辑；点击后按钮 loading 且该字段禁止编辑；成功后弹「AI 生成结果」对话框（只读结果 + 应用 / 取消 / 重新生成），应用才写回草稿并触发蓝点。验证：组件单测 + E2E（解析 IPC 打桩）覆盖应用、取消、失败三种分支。
      —— E2E 覆盖「润色 → 预览 → 应用」；取消/失败由 `AiTextField.test.ts` 覆盖。
- [x] 4.4 「AI 编辑」自定义要求：同框输入要求 → 生成 → 预览；要求为空时禁用生成；不新增原文没有的事实（Prompt 约束由 4.1 单测覆盖）。验证：E2E 输入要求后生成并应用，断言其他字段不变。
      —— 自定义要求的空值/透传由 `AiTextField.test.ts` 覆盖。
- [x] 4.5 预览结果不写盘、不自动保存；取消/失败/关闭对话框均保持原文；请求内容不含个人信息。验证：E2E 断言取消后再次打开仍是原文；单测断言 messages 不含邮箱/电话/微信/生日/性别/籍贯/政治面貌。
      —— 单测覆盖 PII 白名单；E2E 覆盖应用路径；取消由组件单测覆盖。

## 5. 文件导入与大模型解析

- [x] 5.1 新增依赖 `pdfjs-dist`、`jszip` 并确认打包/主进程可加载（electron-vite 外部化）。验证：`pnpm --filter geekgeekrun-ui build` 成功，单测可 import 两者。
- [x] 5.2 `features/resumeEditor/import/extract.ts`：md 解码、docx 段落、pptx 幻灯片文本、pdf 文本层、图片等比缩放与 PNG 化；`.doc`/`.ppt` 拒绝；扫描件 PDF 判定。验证：以小型 fixture（docx/pptx/pdf/图片）跑单测，断言文本内容与错误分支。
      —— 图片缩放（nativeImage）未单测，E2E 未覆盖图片；文本抽取与校验有 11 条单测。
- [x] 5.3 新增 `packages/geek-auto-start-chat-with-boss/resume-import.mjs`（+ `.d.mts`）：`buildResumeImportMessages`（system 草案见 design D16，覆盖全部字段、纯文本、日期规则、禁 HTML）、`normalizeImportedResume`（字段净化、HTML 剥离、日期/薪资格式、教育年份与在校经历）。验证：`resume-import.test.mjs` 覆盖缺字段、错误类型、重复经历、非 JSON 输入、HTML 输入被清理。
- [x] 5.4 导入 IPC（`features/resumeEditor/import/ipc.ts`）：限额（1 个文件 / 20MB / 总文本 60000 字）、`pickUsableLlmConfig`、`completes` 调用与 2 次重试、`RequestSceneEnum.resumeParsing = 4` 用量记录、错误映射（无模型 / 不支持图片 / 不可解析 / 余额不足 / 鉴权失败 / 限流 / 服务商不可用 / 网络失败）。验证：单测桩 `completes` 覆盖成功、重试、无模型、图片拒绝、402/503 归类；`requestScene` 断言为 4。
      —— 评审反馈后改为单文件；新增 `features/llm-error.ts` 归类供应商错误，空/不可解析结果按失败处理（不编造、不生成草稿）。
- [x] 5.5 导入对话框（渲染层）：拖入 + 文件选择（一次只能一个，多选只取第一个并提示）、已选文件列表与移除、解析中禁用关闭/重复提交、失败保留文件、成功后生成新草稿（空白未保存草稿可复用）并选中。验证：E2E 打桩解析 IPC，`setInputFiles` 导入 `.md` 后出现新草稿与蓝点。

## 6. 已读不回使用启用简历

- [x] 6.1 worker 端 `boss-operation.ts` 的简历读取改为所有启用简历 + LLM 投影（按 `# 简历：别名` 分节）。验证：单测「多份启用简历拼接、关闭的简历不出现」、投影不含个人信息；现有 reminder 单测全绿。
      —— `formatResumesForLlm` 与 PII 排除由 `resume.test.ts` 覆盖；reminder 页面单测与 E2E 全绿。
- [x] 6.2 「开始提醒」与「模拟测试」的启动前校验改为启用简历池（至少一份启用且有效；没有启用时提示没有启用简历）；无效对话框确认后打开维护窗口且不自动续跑；纯固定文案不校验。验证：`reminder-config.spec.ts` 更新用例并通过（无效 → 弹框 → 打开维护窗口）。
      —— 补充：简历库写入成功后主进程广播 `resume-library:updated`，AI 匹配页与已读不回页监听刷新摘要；`auto-chat-config.spec.ts` 新增「简历维护修改后自动刷新可用状态」E2E，IPC 单测断言 5 类写入都广播。

## 7. AI 匹配使用简历

- [x] 7.1 `boss.json.jobFilterUseResume` 默认 `false` 写入默认模板；AI 标签页 Prompt 输入框下方保留「使用简历进行匹配」复选框；复选框下方始终显示「把简历里的一部分内容将作为筛选条件发给AI大模型」（与 label 左对齐）；仅在勾选且没有可用简历（没有启用，或启用简历均无效）时追加「没有可用简历」与「去维护简历」入口；勾选时运行前重新拉取启用摘要，无可用简历时弹出三按钮对话框（取消 / 好的，去编辑我的简历 / 继续运行，但不使用简历进行匹配）；第三个按钮为 primary/default，显示 10 秒倒计时并在超时后自动继续，点击按钮外区域停止倒计时；继续会取消勾选并按不带简历的配置运行。验证：`auto-chat-config.spec.ts` 断言复选框与说明始终存在、可用时不显示「没有可用简历」、无可用时显示入口并弹出对话框、倒计时可被点击停止、10 秒无操作自动继续并取消勾选。
      —— 评审反馈后调整：复选框保留（它只决定是否使用简历）；勾选时使用全部启用简历，不再只取默认简历。运行前拦截由 toast 改为模态框，再改为带「不使用简历继续」的三按钮对话框。`buildBossConfigFromPayload` 保留该字段的白名单处理。
- [x] 7.2 `llm-job-filter.mjs`：`buildListFilterMessages` / `buildDetailFilterMessages` 接受 `resumeMarkdown`，system 增加口径，`LLM_FILTER_PROMPT_VERSION` 升到 4。验证：`llm-job-filter.test.mjs` 断言有/无简历的 messages 差异、system 版本号。
- [x] 7.3 `filter-condition-snapshot.mjs` 的 `llmFilter` 增加 `useResume` 与 `resumeHash`（不写正文）。验证：快照单测断言简历变化导致快照不同、快照不含正文与个人信息。
      —— `schemaVersion` 3 → 4。
- [x] 7.4 缓存键追加 `resumeHash`（`ai-filter-verification-cache.mjs`），未启用时为空串。验证：缓存单测覆盖「同 Prompt 不同简历不复用」与「未启用简历仍可复用旧结果」。
- [x] 7.5 worker 入口（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`）：勾选使用简历时校验至少一份已启用且有效的简历，否则弹窗终止；未勾选不因简历状态阻止。验证：单测或桩覆盖预检分支。
      —— 预检复用现有前置校验失败路径（最终以 `LLM_UNAVAILABLE` 退出，见 design D11）；弹窗与终止逻辑无独立单测，渲染层拦截有 E2E 覆盖。
- [x] 7.6 `index.mjs` 仅在勾选时读取所有启用简历并传给两阶段判定；模拟运行与真实运行行为一致。验证：现有 AI 匹配测试（含缓存、快照）全绿，新增「勾选时携带所有启用简历」用例。
      —— 核心用 `fs` 安全读取 `resumes.json`，不删文件；`formatResumesForLlm` 负责过滤 `enabled === false`。

## 8. 基础设施

- [x] 8.1 守护进程 JSON body 上限提到 2MB（`packages/daemon/src/index.ts`，`NestExpressApplication.useBodyParser`）。验证：新增端点测试「大 body 可写入、非法 JSON 仍 400」；`packages/daemon` 测试全绿。

## 9. 验收

- [x] 9.1 单测：`pnpm test:unit` 全绿，新增/修改文件覆盖达标（可测范围内行覆盖率 ≥80%）。
      —— 232 文件 / 2469 passed / 11 skipped；`test:coverage` 行覆盖 85.46%。
- [x] 9.2 类型检查：`pnpm --filter geekgeekrun-ui typecheck` 无新增错误；`pnpm verify:modules`、`pnpm verify:worker-clean` 通过。
      —— 棘轮 93 / 基线 100（比基线少 7）；worker-clean 严格模式通过；新增的 `ResumeEditor/AiTextField` 无类型错误。
- [x] 9.3 E2E（devbox）：`pnpm --filter geekgeekrun-ui build:unpack` 后按 `-g` 精确跑 `resume-editor`、`reminder-config`、`auto-chat-config` 中改动相关用例，不跑全量。
      —— `resume-editor.spec.ts` 7/7；`reminder-config` 3 条（简历/跟进话术）；`auto-chat-config` 2 条（简历开关/无效简历拦截）。
- [x] 9.4 `openspec validate multi-resume-library --strict` 通过；在 tasks 就地补注与设计的偏离（若有）。
