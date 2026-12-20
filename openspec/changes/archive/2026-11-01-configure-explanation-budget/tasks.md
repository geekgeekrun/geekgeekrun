## 1. 配置与 UI

- [x] 1.1 `llm.json` 模板新增 `explanationMaxTokens: 4096`；`LlmConfigItem` 与默认项同步
- [x] 1.2 LLM 配置窗口新增「解读最大输出 token」数字输入（默认 4096，min 256 / max 32768 / step 256），保存/回显；非法或空值回落 4096
- [x] 1.3 DeepSeek 官网两个预设填 8192，其他预设填 4096

## 2. 解读请求

- [x] 2.1 `onExplainFilters` 读取 `llmConfig.explanationMaxTokens`（缺省 4096），单次请求，删除 4096→8192 重试
- [x] 2.2 空回答错误提示改为「调大解读最大输出 token」或「换用非推理模型」

## 3. 验证

- [x] 3.1 配置页单测：默认 4096、保存回显、预设值。验证：相关 23 条通过
- [x] 3.2 E2E：LLM 配置窗口默认 4096、保存重开回显、DeepSeek 预设 8192。验证：3/3 通过
- [x] 3.3 全量单测、覆盖率、`pnpm verify`、类型棘轮通过。结果：176 文件 / 1739 用例，行覆盖率 83.99%；531 引用可解析；类型错误 114/114
- [x] 3.4 `openspec validate configure-explanation-budget --strict` 通过
