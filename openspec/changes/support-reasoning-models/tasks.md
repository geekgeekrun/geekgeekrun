## 1. SDK 与请求适配

- [x] 1.1 把 `packages/utils` 的 `openai` 升级到 `6.49.0` 并更新 lockfile；确认 Node 20 下默认导入与 `chat.completions.create` 可用。验证：`gpt-request.test.mjs` 通过
- [x] 1.2 `completes()` 识别 OpenAI 推理 / DeepSeek 推理 / 普通模型，分别使用 `max_completion_tokens`、`max_tokens` 并省略不支持的采样参数；支持 `reasoningEffort` 与 `_extra`。验证：新增 5 条单测覆盖三类模型、思考强度、`_extra`，共 12 条通过
- [x] 1.3 更新 `gpt-request.d.mts` 的类型声明。验证：类型棘轮 114/114

## 2. 配置与 UI

- [x] 2.1 `llm.json` 模板新增 `reasoningEffort`；配置页删除「暂不支持推理模型」、新增「深度思考强度」下拉与 DeepSeek-R1 模板，保存/回显保留 `reasoningEffort` 与 `_extra`。验证：`LlmConfig/index.test.ts` 通过（含回显/保存 `_extra`）
- [x] 2.2 E2E：选择深度思考强度并保存到 `llm.json`、重开回显；页面不再出现「暂不支持推理模型」。验证：`llm-config-save.spec.ts` 2/2 通过

## 3. 验收

- [x] 3.1 全量单测、覆盖率、`pnpm verify`、类型棘轮通过。结果：175 文件 / 1724 用例全绿，行覆盖率 83.95%；526 引用可解析；类型错误 114/114
- [x] 3.2 `build:unpack` 后跑 LLM 配置 E2E（以及配置页 E2E）。结果：`llm-config-save` 2/2、`llm-config` 1/1、`auto-chat-config` 25/25 通过
- [x] 3.3 `openspec validate support-reasoning-models --strict` 通过
