## Context

`boss.json` 的筛选字段有两套“合法形状”：

- 配置页表单：`expectCompanies` 是字符串（逗号/换行分隔）、`expectSalaryTypeList` 是数字数组等；
- `boss.json`：`expectCompanies` 是字符串数组、其它字段与表单接近。

界面保存时由 `boss-config-from-ui.ts` 做一次形状转换；「使用大模型生成筛选条件」走的也是表单 → 保存这条链。Agent 直接写文件会绕过这次转换——实测出现过把字符串写进 `expectCompanies`、把不在枚举里的职位类型写进正则、以及漏掉字段的情况。

同时，Agent 无法可靠地重实现生成器：它依赖 BOSS 城市清单、职位类型枚举（1287 项）、字段默认值与负向先行断言升级规则。

## Goals / Non-Goals

**Goals:**

- 用户的一句话可以由 Agent 完整落到 `boss.json`，且与配置页的行为一致；
- 两种匹配方式都覆盖：字符串/正则（生成器）与 AI Prompt；
- 缺大模型配置时给出可识别的失败，让 Agent 能引导用户去配置；
- Agent 不需要读配置正文或 cookie 就能完成这件事。

**Non-Goals:**

- 不在 Agent 侧重实现 Prompt→正则的生成逻辑；
- 不新增第二套筛选字段或第二套默认值；
- 不改变运行期匹配语义（`jobFilterMatchType` 的 `regex` / `ai` 分支保持原样）；
- 不让 MCP 读取 `llm.json` / `resumes.json` 正文。

## Decisions

### D1：生成逻辑放在守护进程，直接复用 `filter-rule-generator.mjs`

端点 `POST /api/filters/configure` 在守护进程内调用：

- `buildRuleGenerationMessages(prompt)` → `completes(config, ...)` → `parseAndNormalizeRuleGeneration(content, { prompt })`。

这与界面 `filter-authoring/ipc.ts` 的 `onGenerateRules` 是同一套调用，重试次数与参数也一致（3 次、`maxTokens: 2048`、`temperature: 0.1`）。界面与 Agent 得到的是同一份结果，不存在两套口径。

备选：把生成放在 MCP 进程里——会违反“所有操作经守护进程”的约定，也无法复用 UI 的配置读取。

### D2：写入前做一次“表单 → boss.json”的形状收尾

`normalizeRuleFieldsForBoss` 只处理会写坏配置的差异：

- `expectCompanies`：字符串按中英文逗号/换行切分并去空白；缺省与空串统一为 `[]`；
- 其余字段保持生成器返回的形状（城市/经验已是数组，薪资是数字，正则是字符串）。

`buildConfiguredBossConfig` 把字段合并进现有 `boss.json`：

- `regex`：写入生成器返回的完整字段集合 + `jobFilterMatchType: "regex"`（与配置页“应用”一致：模型漏掉的字段用默认值覆盖，而不是保留旧值）；
- `ai`：只写 `jobFilterMatchType: "ai"` 与 `jobFilterLlmPrompt`，不动正则字段。

### D3：匹配方式由调用方显式给出

`matchType` 只接受 `"regex"` 与 `"ai"`；缺省返回 400。Agent 在用户没有明说时先问，不在服务端猜。

`ai` 模式下 Prompt 就是用户原话（`prompt` 去首尾空白），不做二次改写——用户说的话就是 AI 筛选 Prompt。

### D4：大模型缺失用 409 + 可识别 code

`pickUsableLlmConfig(llm.json)` 为 `null` 时返回：

```json
{ "code": "LLM_CONFIG_MISSING", "message": "没有可用的大模型配置，请先在 GeekGeekRun 里完成大模型配置" }
```

应用已有独立模式 `--mode=llmConfig`（窗口关闭即进程退出），Skill 用它把用户带到配置界面，关闭后重新查 `get_startup_state.llmConfigured`。这样“检查—配置—复查”的循环完全由 Agent 驱动，服务端不需要知道窗口何时关闭。

### D5：与 `PUT /api/config/boss.json` 共用写入通道

仍走 `ConfigService.set`（临时文件 + rename 原子写）并广播 `config-updated`，界面与 worker 能热更新。端点受全局令牌守卫保护，不标 `@Public()`。

## Risks / Trade-offs

- **[正则模式依赖外部模型，测试不触网]** → e2e 只覆盖 ai 模式与失败语义；生成器的纯函数由既有单测覆盖，字段收尾由新增单测覆盖。真实生成仍需要人工用已配置的模型验收。
- **[生成器返回值包含默认值]** → 会覆盖用户原有的未提及字段，这与配置页“应用生成结果”的行为一致；Skill 要求把关键字段与 errors 转述给用户确认。
- **[字段形状随配置页演进]** → 形状收尾集中在一个纯函数里，配置页新增字段时同步扩展并补测试。
