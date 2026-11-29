## Context

现状（本变更前）：

- 简历只有一份，存于 `~/.geekgeekrun/config/resumes.json`，形状为 `[{ name: '旧简历', updateTime, content }]`；`content` 的类型是 `packages/ui/src/common/utils/resume.ts` 的 `ResumeContent`。该模型只有 4 项基本信息（姓名、工作年限、期望职位、期望薪资）与工作、项目两类经历，没有生日/联系方式/性别/籍贯/政治面貌，也没有教育经历；个人优势与各段描述都是纯文本 `textarea`。
- 编辑器是独立模态窗口（`packages/ui/src/main/features/resumeEditor/` + `page/ResumeEditor/index.vue`），入口只有「已读不回自动复聊」页的「编辑简历」按钮与 `--mode=resumeEditor` 独立助手。`fetch-resume-content` 是进程级 IPC，只返回首条内容的 `content`。
- 有效性判定 `checkIsResumeContentValid`：内容存在 + 第一条工作经历公司名 + 第一条项目经历项目名。
- AI 匹配（`jobFilterMatchType === 'ai'`）把用户 Prompt 与职位字段交给模型（`packages/geek-auto-start-chat-with-boss/llm-job-filter.mjs`），模型看不到任何简历；模拟运行的判定缓存键由「阶段 + 判定口径版本 + 服务商 + 模型 + Prompt + 职位快照」组成（`ai-filter-verification-cache.mjs`）。
- 配置读写统一经守护进程 `/api/config`（`config-store.ts`）；Nest 使用 platform-express，未显式设置 JSON 体积上限（框架默认 100KB）。

约束：

- 全量 ESM、Node 20、Electron 39；`packages/ui/src/main` 不能反向依赖 renderer；worker 逻辑位于 `packages/ui/src/main/flow/*`，可直接复用 `common/utils`。
- UI 模板硬规则：UnoCSS 类必须写在 `class` 里；所有模态框禁止遮罩/Esc 关闭。
- 日志与记录不得落简历正文（`data-persistence`、`mcp-integration` 的凭据/正文边界）。

## Goals / Non-Goals

**Goals:**

- 多份简历并存、每份有稳定标识、别名与启用开关，历史数据零操作迁移。
- 简历维护入口迁到全局设置，编辑器支持侧栏切换、草稿、未保存守卫与导入。
- 从 PDF/DOCX/Markdown/PPTX/PNG/JPEG 经大模型解析出结构化简历，一次导入产出一份结果。
- AI 匹配在勾选「使用简历进行匹配」时把所有启用简历拼进列表/详情 Prompt，并让缓存与快照随启用简历变化而失效。
- 为未来简历导出保留足够字段，不破坏现有读取方。

**Non-Goals:**

- 不做本地 OCR、不做 PDF 渲染成图；扫描件 PDF 引导用户改用图片。
- 不做简历导出功能本身（仅保留字段与原始结构化结果）。
- 不做逐份选择简历的控件；AI 匹配页的「使用简历进行匹配」只决定是否使用简历，具体参与哪些由每份简历的启用开关决定，勾选时一次运行会带上全部启用简历。
- 不做简历的云端同步、版本历史、diff 比较。
- 不改变已读不回与 AI 匹配的判定算法，只改变输入来源。
- 不引入富文本编辑（加粗/斜体/列表工具栏）与字数上限；长文本一律纯文本多行输入。字段级 AI 辅助见 D18。
- 不改 BOSS 站点上的简历，也不与其字段做双向同步。

## Decisions

### D1. `resumes.json` 保持顶层数组，条目扩展而不是包一层对象

条目形状：

```jsonc
[
  {
    "schemaVersion": 2,
    "id": "rs_5f0c…",            // 稳定标识；历史条目由 (legacy, index, updateTime) 派生
    "alias": "前端-杭州",
    "name": "前端-杭州",          // 兼容旧版本读取（与 alias 同步）
    "enabled": true,             // 是否参与 AI 匹配与已读不回生成；缺省视为 true
    "content": { /* ResumeContent */ },
    "createdAt": 1730000000000,
    "updatedAt": 1730000000000,
    "source": "manual",          // manual | import
    "importMeta": { "fileNames": [], "parsedAt": 0, "model": "" } // 仅 import 条目
  }
]
```

不包 `{ version, resumes: [] }` 的原因：仓库里全部读取方都在本变更内（worker、IPC、E2E），但外部（用户脚本、MCP 只读端点）仍可能按数组/首条读取；保持数组 + `name` 镜像使降级版本至少能读到第一份简历。`schemaVersion` 放在条目上，便于未来按条目升级；数组本身不需要版本号——历史条目天然缺 `id`，可被识别。

### D2. 初始选中取首条，不保留默认字段

- 评审确认：系统不提供「默认简历」概念，`isDefault` 字段已从条目结构与写入中移除；旧文件里的该字段读取时忽略。
- 维护窗口打开时选中首条；删除当前选中的条目后选中新的首条；摘要展示取第一份启用简历。
- **只有内容才是草稿**。「删除」「重命名（别名）」「启用开关」都是库级即时操作，立即写盘（只针对磁盘上的已保存条目）；新草稿的别名与启用状态在本地立即生效，随首次保存落盘。启用开关决定是否进入 AI 匹配与已读不回的内容，必须即改即用，不能等保存。
  理由：别名是用户对简历库的组织信息，改完还要记得点保存不符合直觉；删除是破坏性操作，也不应被「放弃修改」悄悄撤销。

### D3. 简历读取走「不删文件」的安全通道

现有 `readConfigFile()` 在 JSON 解析失败时会**删除**文件（`runtime-file-utils.mjs`）。简历文件一旦损坏，删除等于丢数据。因此：

- 新增 `packages/ui/src/common/utils/resume.ts` 的 `normalizeResumeFile(raw)` / `pickDefaultResume(file)`、`features/resumeEditor/library.ts` 的 `readResumeFileSafe()`，供 UI 与 worker 共用。
- **实现偏离（D3）**：UI 与 worker 的读取都直接走 `readResumeFileSafe()`（`fs.readFile + JSON.parse`，失败抛 `ResumeFileCorruptError`，绝不删除或改写原文件），没有使用 `config-store.readConfig`——因为它在守护进程不可达或文件损坏时会回落到会删除文件的 `readConfigFile`，正是要避免的行为。
- 写入仍经 `config-store.writeConfig`（守护进程原子写 + `config-updated` 广播；不可达时回落直接落盘）。
- worker 侧在 `boss-operation.ts` 等读取点改用同一安全读法，不再走 `readConfigFile('resumes.json')`。

### D4. 导入流水线：renderer 传字节 → 主进程抽取 → worker 包纯函数拼 Prompt/规范化 → 主进程调模型

```
renderer (ResumeEditor)           main process (features/resumeEditor)        worker package (pure)
  File.arrayBuffer()  ──IPC──▶  import/extract.ts  ──▶  resume-import.mjs buildResumeImportMessages()
  <──IPC── {content, warnings}  ◀──  gpt-request.completes()  ◀── normalizeImportedResume()
```

- 渲染层只负责收集文件与展示；不碰密钥、不发网络请求。
- 文件抽取依赖（`pdfjs-dist`、`jszip`）只在主进程；Prompt 与规范化放在 `packages/geek-auto-start-chat-with-boss/resume-import.mjs`，与 `filter-rule-generator.mjs` 同层，便于 node 单测。
- 传字节而不是传路径：Electron 39 已移除 `File.path`，用 `webUtils.getPathForFile` 需要额外 preload 能力且引入「渲染层给出的任意路径」的信任问题；`ArrayBuffer` 走结构化克隆即可，配合 20MB 上限体积可控。
- 注意：传给 IPC 的数据必须是普通对象/Uint8Array，不得是 Vue Proxy（沿用 `toIpcPlain()` 约定）。

### D5. 文件抽取策略：文本层抽取 + 图片直送视觉模型

| 类型 | 做法 |
|---|---|
| `.md`/`.markdown` | 按 UTF-8 解码为文本 |
| `.docx` | `jszip` 解包 `word/document.xml`，按段落标签切行、去标签、解码实体 |
| `.pptx` | `jszip` 解包 `ppt/slides/slide*.xml`（按页码排序），取 `<a:t>` 文本 |
| `.pdf` | `pdfjs-dist` legacy build 逐页 `getTextContent()` 拼接；无文本层时判为扫描件 |
| `.png`/`.jpg`/`.jpeg` | `nativeImage` 解码 → 等比缩到最长边 1600px → PNG → data URL 交视觉模型 |

- 不引入 `officeparser`/`mammoth`：前者对旧格式与版式支持不透明，后者只覆盖 docx；`jszip + XML 文本节点`足够，且没有原生依赖。
- `.doc`/`.ppt` 与 PDF 扫描件一样不做本地兜底，直接给出可操作的提示。
- 单次只接收**一个**文件（选择多个时只取第一个并提示）、单文件不超过 20MB；文本上限 60000 字符（超出截断并返回 warning）。

### D6. 视觉能力不做预检，按失败映射提示

模型是否支持图片输入无法从 `llm.json` 可靠判断；维护「模型能力表」会随服务商变化失真。做法是照常发送图片内容，捕获 400/415 等错误后映射为「当前模型不支持图片输入或调用失败，请更换模型或改用文本类文件」。解析失败不产生草稿。

### D7. 导入总是生成新草稿（唯一例外：当前是空白未保存草稿）

- 新草稿别名取第一个文件名去扩展名，按别名规则裁剪（去首尾空白、≤30 字、空则「简历N」）。
- 复用当前空白草稿的条件：该条目从未保存过且 `content` 为空——避免用户先点「新增简历」再导入时留下两份空草稿。
- 绝不覆盖已保存简历、绝不自动保存。理由：解析结果不可预期，覆盖是不可逆损失；多一条草稿的成本远低于丢内容。

### D8. 编辑器草稿模型与保存语义

渲染层维护：

```ts
type Draft = { id: string; alias: string; content: ResumeContent; enabled: boolean; saved: boolean; baseline: string }
// baseline = JSON.stringify({ alias, content }) 的最近一次保存值
// dirty = saved && JSON.stringify({alias, content}) !== baseline；新草稿恒为 dirty
```

- `已保存` 条目以 `id` 关联磁盘条目；新草稿用 `draft_<uuid>` 临时 id，首次保存时换成正式 `rs_<uuid>`。
- 允许空库：`entries` 为空、`selectedId` 为空时不创建草稿，主区显示空态与新增/导入提示，footer（保存/恢复）隐藏；删除最后一份直接进入该状态。
- 右侧表单继续持有 `formContent`，但选中项切换时把当前草稿写回 drafts、再把目标草稿载入表单；`content` 中编辑器未渲染的未知键原样保留并随保存写回。
- 「保存」= 校验当前 → 写当前条目的内容 → 更新 baseline → **保持窗口打开**并提示保存成功。保存本身不再触发关闭或未保存确认；关闭只走窗口右上角按钮的守卫。别名已即时保存，不再依赖「保存」。
- 内容不足（格式化后 < 800 字）时，保存前弹确认框，文案说明影响面：「简历内容可能不够充足（各个部分内容长度相加 <800 字）／对于自动开聊-AI筛选开启-使用简历进行匹配：开聊/标记不合适可能不准／对于已读不回自动提醒：后续大模型根据简历生成的内容将会有较大概率不符合预期（例如相同内容重复生成、生成预期之外的内容）／要继续保存吗？」确认后继续保存且窗口保持打开。
- 「恢复」= 把当前表单内容重置为 baseline；别名保持当前值；新草稿禁用。
- 「保存所有内容」= 逐条校验全部 dirty；任一失败则整体不写、定位到第一条失败项；全部通过则一次 `writeConfig` 写整库后关闭。
- 删除/启用开关是库级即时操作：读磁盘 → 应用变更 → 写回（不动内存里的草稿正文，草稿继续保留）。

### D9. 未保存关闭守卫由主进程拦截 `BrowserWindow.close`

渲染层无法用 `beforeunload` 弹异步对话框。做法：

- `createResumeEditorWindow()` 在 `win.on('close')` 中检查「本次是否已确认关闭」；未确认则 `preventDefault()` 并向渲染层发 `resume-editor:request-close`。
- 渲染层判断 dirty：无 → 回 `resume-editor:confirm-close`；有 → 弹三选一确认框，保存/放弃后再回确认，跳转则只关确认框。
- 主进程收到确认后置标志并 `win.close()`；渲染进程已销毁时不会再有请求，`close` 事件随之正常结束。
- 独立模式（`--mode=resumeEditor`）走同一窗口工厂，因此同一守卫自动生效。
- 该通道与 `close-resume-editor`（现有「取消」按钮）合并：取消按钮被移除后，所有关闭都走同一守卫。

### D10. 未保存确认框用自定义对话框而非 `ElMessageBox`

`ElMessageBox` 只支持两个按钮，本需求要三个，且「放弃」必须靠左。使用一个受控 `el-dialog`：按钮顺序「放弃未保存的内容 / 跳转到未保存的条目 / 保存所有内容（primary）」，显式设置 `:close-on-click-modal="false"`、`:close-on-press-escape="false"`，并在静态扫描 `modal-overlay-close.test.ts` 覆盖范围内。

### D11. AI 匹配：勾选时携带所有启用简历，缓存与快照纳入启用简历哈希

- `boss.json.jobFilterUseResume`（默认 `false`）是总开关：只有 `true` 时读取 `resumes.json` 中所有 `enabled !== false` 的简历，按 `# 简历：别名` 分节拼成 `resumeMarkdown`；未勾选时 `resumeMarkdown` 为空，行为与现状一致。
- `buildListFilterMessages({ prompt, jobs, resumeMarkdown })` / `buildDetailFilterMessages({ prompt, job, resumeMarkdown })`：非空时 user 消息 JSON 增加 `我的简历` 字段，system 说明「多份简历视为同一候选人的不同版本、任意一份匹配即符合，简历不得作为新增筛选条件」。
- `LLM_FILTER_PROMPT_VERSION` 由 3 升到 4：system 文案变化必须让旧缓存失效。
- 判定缓存键追加 `resumeHash`（**所有启用简历拼接文本**的 sha256，未勾选为空串）；启用集合或内容变化即失效。
- 筛选条件快照 `llmFilter` 记录 `useResume`（即 `jobFilterUseResume`）与 `resumeHash`，不写正文。
- worker 入口 `ensureLlmConfigForPromptFilter` 仅在勾选时要求至少一份已启用且有效的简历，否则弹窗终止；未勾选时不因简历状态阻止。**实现偏离**：预检复用现有前置校验失败路径，最终以 `LLM_UNAVAILABLE` 退出——不新增退出原因枚举。

### D12. 已读不回：启用简历池

- 保留 `fetch-resume-content` 通道名与「返回 `content`」的契约（返回首份简历的 content），避免破坏既有调用；页面改用新增的 `resume-library:enabled-summary` 展示启用简历的别名与第一份启用简历的期望职位。
- 简历库写入（save-entry/save-all/delete/rename/set-enabled）成功后，主进程向所有窗口广播 `resume-library:updated`；AI 匹配页与已读不回页监听并刷新摘要，覆盖「从全局设置进入维护、不经过去维护链接」的路径。
- `check-is-resume-content-valid` / `resume-content-enough-detect` 改为对**启用池**判定：至少一份有效；合计 LLM 投影 > 800 字。
- 页面移除「编辑简历」按钮与说明块；运行前的无效 / 未启用对话框确认按钮打开同一维护窗口。
- worker 的简历读取改为 `formatResumesForLlm(readResumeFileSafe())`，被关闭的简历不进入提示词。

### D13. AI 匹配页：保留勾选，只在没有可用简历时展示维护入口

- AI 标签页 Prompt 输入框下方保留「使用简历进行匹配」复选框（绑定 `formContent.jobFilterUseResume`）。
- 复选框下方始终显示说明「把简历里的一部分内容将作为筛选条件发给AI大模型」，并用 22px 左缩进与复选框 label 文本对齐。
- 仅当已勾选且 `resumeSummary.hasValid` 为假（没有启用简历，或启用简历均无效）时，在说明下方追加橙色「没有可用简历」与「去维护简历」按钮（`resume-edit`）；未勾选时不显示该提示。
- `validateJobFilterMatchType()` 仅在 AI 模式且已勾选时重新拉取 `resume-library:enabled-summary`：没有有效启用简历 → 弹出自定义 `el-dialog`（正文「你选择了使用简历进行匹配」+ 空行 + 具体原因；按钮「取消 / 好的，去编辑我的简历 / 继续运行，但不使用简历进行匹配」）。
- 「继续运行」为 primary/default，显示 10 秒倒计时（`…(5)`）；10 秒无操作自动选择它；点击该按钮以外的任意位置停止倒计时并隐藏数字。自动/手动选择它都会取消勾选 `jobFilterUseResume` 并继续原流程（保存/模拟不带简历）；「好的」打开维护窗口，选择后本次不继续；未勾选不校验。
- 对话框禁遮罩/Esc 关闭，与全局模态规则一致。
- `handleSave`（仅保存配置）不拦截；运行时预检与 worker 入口仍会拦截。

### D14. 用量记录新增场景码 `resumeParsing = 4`

`RequestSceneEnum` 追加 `4`；解析 IPC 在 `finally` 中记录，失败也记。枚举是落库字段，追加值不影响历史数据。

### D15. 守护进程 JSON 体积上限提高到 2MB

多份简历（含长描述与扩展字段）会让 `PUT /api/config/resumes.json` 超过 Express 默认 100KB。在 `packages/daemon/src/index.ts` 用 `NestExpressApplication` 的 `app.useBodyParser('json', { limit: '2mb' })` 统一提高，并补一条端点测试（大 body 可写入、非法 JSON 仍 400）。

### D16. 导入解析 Prompt（放在 `resume-import.mjs`，非 Claude Skill）

用户问的是「Prompt 或 Skill」：本功能运行在用户自己的模型配置上，不经过 Claude，因此写成一个**固定 system Prompt + 结构化输出校验器**，而不是 Skill。system 草案：

```
你是简历结构化解析器。用户会给你一份简历的一个文件（文本或图片）。

任务：解析这一个文件，输出一份严格 JSON。

规则：
1. 只输出 JSON 对象本身，不要 Markdown 代码块、不要解释。
2. 只依据输入内容，不得编造、补全或推断未写明的信息；无法识别简历内容时所有字段留空。
3. 输入里没有的字段一律留空：字符串用 ""，数组用 []。不确定的日期留 ""。
4. 只解析这一个文件，不要把它当成多份简历拼接。
5. 日期格式：生日、参加工作时间、工作/项目起止优先为 "YYYY-MM"；只能确定年份时写 "YYYY"（例如 "2019"），不得臆造月份；完全无法确定时留 ""。教育起止统一为 "YYYY"。
6. 期望薪资只取明确写出的数值（单位 k/月）；区间写成 ["下限","上限"]，只有一边时另一边为 ""。
7. 所有长文本字段输出纯文本：保留换行与 "- " 列表记号，MUST NOT 输出 HTML 或 Markdown 代码块。
8. 不要改写原文的实质内容；可以删去纯格式符号，但保留原始措辞与数字。

输出结构（字段名必须完全一致）：
{
  "name": "", "birthday": "", "expectJob": "", "expectCity": "",
  "expectSalary": ["", ""], "workYearDesc": "", "workStartYearMon": "",
  "email": "", "phone": "", "gender": "", "wechat": "", "hometown": "", "politicalStatus": "",
  "userDescription": "",
  "geekWorkExpList": [{ "company": "", "positionName": "", "startYearMon": "", "endYearMon": "", "performance": "", "workDescription": "" }],
  "geekProjExpList": [{ "name": "", "startYearMon": "", "endYearMon": "", "roleName": "", "projectDescription": "", "performance": "" }],
  "educationList": [{ "school": "", "degree": "", "startYear": "", "endYear": "", "major": "", "inSchoolDescription": "" }]
}
```

user 消息按文件顺序给出：文本文件为 `【文件：<name>】\n<text>`，图片为 image content part。调用参数：`maxTokens: 8192`、`temperature: 0.1`、失败重试 2 次。

规范化（`normalizeImportedResume`）：字符串一律 `String(x ?? '').trim()`（对象/数组转空串），防御性地剥掉 HTML 标签，数组保证为数组并逐项净化；生日/参加工作时间/工作与项目起止用 `^(\d{4})(?:[-/.年](\d{1,2}))?` 收敛为 `YYYY-MM` 或 `YYYY`，教育起止只取 `^(\d{4})`；薪资只保留数字字符。任何字段缺失不抛错；「无法从内容中抠出 JSON」报 `INVALID_RESUME_JSON`，全空结果报 `EMPTY_RESUME`——两者都按解析失败处理，不生成草稿。

错误归类（`features/llm-error.ts`）：重试耗尽后把供应商错误归为 `INSUFFICIENT_BALANCE` / `AUTH_FAILED` / `RATE_LIMITED` / `SERVER_UNAVAILABLE` / `NETWORK_ERROR` / `UNKNOWN_LLM_ERROR`，IPC 以「CODE：原始信息」抛出，渲染层映射成可操作提示（余额不足、密钥无效、请求过于频繁、服务商不可用、网络失败）。图片请求失败仍单独提示「模型可能不支持图片输入」。

### D17. 简历内容模型：补齐 BOSS 字段、纯文本存储、两种投影

`ResumeContent` 在现有字段基础上增加全部可选字段（历史简历读为空，无需迁移）：

| 字段 | 编辑器控件 | 进入 LLM 投影 | 仅本地/导出 |
|---|---|---|---|
| `name` 姓名 | 输入框 | ✓ | |
| `birthday` 生日 | 月份选择器 | | ✓ |
| `expectJob` 期望职位 | 输入框 | ✓ | |
| `expectCity` 期望城市 | 可搜索下拉（`BOSS_CITY_NAMES`，允许不在清单的导入值） | | ✓ |
| `expectSalary` 期望薪资 | 两个数字输入（现有） | | ✓ |
| `workYearDesc` 工作年限 | 输入框（现有） | ✓ | |
| `workStartYearMon` 参加工作时间 | 月份选择器 | ✓ | |
| `email` / `phone` / `wechat` | 输入框 | | ✓ |
| `gender` 性别 | 下拉（男/女/其他/空） | | ✓ |
| `hometown` 籍贯 | 输入框 | | ✓ |
| `politicalStatus` 政治面貌 | 下拉（常见枚举，可空） | | ✓ |
| `userDescription` 个人优势 | 多行纯文本 | ✓ | |
| `geekWorkExpList` 工作经历 | 现有列表 | ✓ | |
| `geekProjExpList` 项目经历 | 现有列表 | ✓ | |
| `educationList` 教育经历 | 列表：学校/学历（下拉）/起止年份/专业/在校经历 | ✓（含在校经历） | |

- **两种投影**：`formatResumeForLlm(entry)` 只输出上表「进入 LLM 投影」的字段；`formatResumeForExport(entry)` 输出全部字段。**实现偏离（D17）**：投影的唯一实现放在 `packages/geek-auto-start-chat-with-boss/resume-markdown.mjs`（自动开聊核心在勾选使用简历时也要把启用简历拼进 Prompt），`common/utils/resume.ts` 只保留带类型的薄包装；`formatResumeJsonToMarkdown` 继续可用，只增加教育经历与参加工作时间，不改变已有字段的取舍。
- **为什么排除个人信息**：邮箱/电话/微信/生日/性别/籍贯/政治面貌对职位匹配无增益，却会把身份信息送进第三方模型；期望薪资沿用现有「不提交给大模型」的产品承诺；期望城市由用户筛选条件与 Prompt 表达，放进简历会与用户要求冲突。
- **纯文本而不是富文本**：BOSS 的富文本工具栏与字数上限属于它自己的编辑体验，本产品只保存可供模型与导出使用的纯文本；字段级 AI 辅助按 D18 单独实现。导入模型输出不可控，HTML 会污染 Prompt；规范化时防御性剥掉 HTML 标签，只保留换行与 `- ` 列表记号。
- **不做强格式校验**：邮箱/电话可能来自非常规来源（国际号码、分机号），只做去空白，不因格式判定拦截保存。
- 条目级 `importMeta` 记录来源文件与模型，未来导出可据此提示「这是导入解析结果」。
- 不保存原始文本：`resumes.json` 体积、100KB→2MB 上限、以及正文不应扩散到记录/日志的约束都不支持把原文落盘；需要时由用户重新导入。

### D18. 字段级 AI 辅助：预览确认、纯文本回填、五个字段

- **覆盖字段**：个人优势、工作经历的工作描述、工作经历的工作业绩、项目经历的项目描述、项目经历的项目业绩。在校经历暂不提供（本轮需求只列了这五个）。
- **动作**：润色、简化、扩写、总结、AI 编辑（自定义要求）。
- **交互**：字段标签右侧放一组 `el-button link`；点击后按钮 loading、该字段 `textarea` 禁用（避免生成期间用户输入被覆盖）。成功后弹出「AI 生成结果」对话框：只读结果 + 「应用 / 取消 / 重新生成」。点「应用」才写入当前草稿并触发蓝点；取消、失败、关闭都保持原文。**为什么不做直接替换**：编辑器没有撤销栈，直接覆盖原文等于不可逆的数据丢失；预览确认只多一次点击。
- **AI 编辑**：同一个对话框先显示一行自定义要求输入框与「生成」，生成后在同框展示结果；固定动作不显示输入框。
- **Prompt 模块**：新增 `packages/geek-auto-start-chat-with-boss/resume-field-edit.mjs`（+ `.d.mts`），纯函数、可单测：
  - `buildFieldEditMessages({ action, fieldLabel, text, instruction, context })`
  - `normalizeFieldEditResult(content)`（剥 ``` 围栏、首尾引号与「以下是…」前缀，trim；为空视为失败）
- **System 约束**（每个请求都带）：

```
你是中文简历编辑助手。用户会给你一段简历中的文字和一个改写要求。
规则：
1. 只改写用户提供的这一段文字，不要输出解释、前后缀、引号或 Markdown 代码块。
2. 不得新增原文没有的事实、数字、公司、项目、时间或成果；不得改动专有名词与数字。
3. 保持第一人称、书面、简洁；保留原文的换行与 "- " 列表结构。
4. 输出纯文本。
```

  user 消息按动作给出目标：润色「信息量与长度相差不超过 20%」；简化「压缩到约 60%，保留关键职责与结果」；扩写「只依据原文事实扩写到 1.5–2 倍，信息不足时宁可少写」；总结「3–5 条以 `- ` 开头的要点，保留角色与关键成果」；AI 编辑「按用户要求改写：<instruction>」。
- **上下文**：工作字段附公司/职务/起止时间，项目字段附项目名称/角色/起止时间；全部取自 LLM 投影字段，MUST NOT 附个人信息。个人优势不附上下文。
- **模型与参数**：`pickUsableLlmConfig` 选模型，`maxTokens: 4096`、`temperature: 0.3`、失败重试 2 次；无可用模型直接报错并引导配置；结果为空按失败处理。
- **用量**：新场景码 `resumeEditing = 5`（见 llm-integration）。
- **不做配额**：「今日剩余 N 次」是 BOSS 自己的额度；本产品消耗用户自己的模型额度，只在按钮 tooltip 提示「将消耗模型额度」。
- **失败语义**：请求失败只提示，不改字段；预览结果不写盘，仍需用户点「保存」。

## Risks / Trade-offs

- [大模型解析质量不稳定] → Prompt 明确「缺失留空、不得编造」+ 规范化兜底 + 结果只进草稿不自动保存，用户可编辑后再保存。
- [简历变化后 AI 缓存返回旧判定] → 缓存键与快照加入 `resumeHash`，并升 `LLM_FILTER_PROMPT_VERSION`；单测覆盖「同 Prompt 不同简历不复用」。
- [损坏的简历文件被删除] → 简历读取改安全通道，解析失败保留原文件；单测覆盖。
- [多份简历撑爆配置端点体积] → 上限 20 条、导入文本/图片限额、daemon body limit 提到 2MB；超限时端点返回 413，UI 显示保存失败而不是静默丢数据。
- [关闭守卫与渲染进程失联] → 守卫状态在渲染层；若渲染进程已崩溃，窗口本身已不可交互，`close` 正常完成；不引入无限等待的 IPC。
- [导入对话框解析中用户关窗] → 解析中禁用「关闭/取消」与重复提交，避免请求完成后写入已销毁的窗口。
- [移除页面级「编辑简历」入口降低可发现性] → 全局设置保留显式入口，运行前的无效对话框仍可直接打开；页面保留启用简历摘要与提示。
- [旧版本降级] → 旧版本只读首条 `content`，`name` 镜像保证别名可见；多份简历只在升级后可见。
- [个人信息误入 LLM 投影] → 投影函数是唯一出口，单测逐字段断言邮箱/电话/微信/生日/性别/籍贯/政治面貌/期望薪资不出现在投影里；新增字段时必须同步更新该测试。
- [导入结果带 HTML 或富文本标记] → Prompt 明确要求纯文本，规范化再剥一次 HTML 标签，并保留 `- ` 列表与换行；单测覆盖。
- [期望城市清单过期] → 下拉只作为便捷输入，允许任意文本（导入值不在 `BOSS_CITY_NAMES` 时照常显示与保存）。
- [字段级 AI 扩写虚构事实或覆盖用户原文] → system 明确禁止新增事实与数字；结果必须经预览「应用」才回填；取消/失败/关闭都不改原文；E2E 覆盖取消与失败分支。
- [生成期间用户继续编辑同一字段导致结果覆盖新输入] → 生成过程中禁用该字段的输入与按钮，其他字段不受影响。
- [PDF 抽取依赖不稳] → 用 `pdfjs-dist` legacy build、无 worker 模式并补单测；若实测不稳定，回退为 `pdf-parse`（同一实现层替换，不影响接口）。

## Migration Plan

1. **纯读取改造（不改行为）**：新增 `normalizeResumeFile` / 安全读 / 初始选中 / 内容字段扩展（全部可选）与两种投影；旧格式被读成一条简历，历史简历缺少新字段时读为空。此阶段的 UI 与 worker 行为与现状一致。
2. **编辑器与入口**：侧栏、草稿、关闭守卫、保存语义、全局设置入口；此时仍只有一份简历也能工作。
3. **导入**：抽取、Prompt、规范化、导入对话框与新草稿。
4. **消费方切换**：已读不回始终取启用简历池；AI 匹配在勾选时取启用池，Prompt/缓存/快照纳入启用简历哈希；用量场景码；daemon body limit。
5. **测试与验收**：单测、E2E（解析 IPC 打桩）、`openspec validate --strict`、`pnpm test:unit`、`pnpm --filter geekgeekrun-ui typecheck`、打包后跑相关 E2E。

回滚：撤销本变更即可；期间写入的 `resumes.json` 仍可被旧版本按首条读取（`name` 镜像、`content` 未变），只是旧版本看不到第二份及以后。

## Open Questions

无。导入结果是否自动保存、初始选中哪一条、哪些简历参与匹配，均已在上述决策中确定：不自动保存、初始选中首条（无默认字段）、AI 匹配由 `jobFilterUseResume` 决定是否使用简历、具体参与由 `enabled` 开关决定且勾选时一次运行携带全部启用简历。
