## Why

> **回溯立项**：实现已先行落地，此处补齐规范工件。缺陷记录见 `openspec/KNOWN-ISSUES.md` KI-36 ~ KI-41。

本轮交互走查里，Prompt 生成向导与 AI 筛选预览都发生了成体系的变化，但规范仍停在旧形态：

- 向导从配置页内的 `el-dialog` 变成独立模态窗口（固定 1000×640、不可缩放、展示时禁用主窗口），
  并改用 Promise 表达窗口生命周期；「工作经验」移到「薪资」之前、由单选改为多选复选框，
  「不筛选」是默认不勾选的复选框（勾选后隐藏其余内容），勾选实习时薪资的按日计薪强制勾选并禁用；
  活跃度初值改为沿用配置页当前值。现有 `add-prompt-and-filter-tooling` 的 delta 仍写着
  「②薪资、③工作经验」「工作经验先单选」，与实现相反。
- AI 筛选预览的入口从列表上方移到左下角可折叠浮窗；卡片改为「AI匹配度：N%」+ 与正则模式同款的
  处置标签，见解/原因/思考只在详情；详情把「AI 不通过（原因）」拆成两个标签、通过时不再重复分数；
  非 AI 模式不再展示任何 AI 判定。`add-ai-filter-verification` 的 delta 仍写「列表上方」。
- 生成规则预览表的薪资行缺少工作类型前缀，且会展示未勾选计薪方式的空行。

`c8d388fa` 已把 AI 评估的缓存开关、写回与两种形态取数顺序回写进 `add-ai-filter-verification`，
本变更不重复那部分，只补齐上述仍缺失的展示与向导行为。

## What Changes

- **Prompt 生成向导**：
  - 独立模态窗口：内容区 1000×640、不可缩放、父窗口禁用；完成 resolve 结构化条件、取消/关窗 resolve null；
  - 步骤顺序：工作地 → 工作经验 → 薪资 → 公司与关键词 → 活跃度 → 不合适处理 → 查看生成结果；
  - 工作经验复选框多选；「不筛选」默认不勾选并隐藏其余内容与分割线；快速填入下移；0-0 无效；
  - 勾选「实习」时薪资的「实习 / 兼职 - 按日计薪（元/天）」强制勾选且不可取消；
  - 活跃度初值沿用配置页当前值（默认 7 = 本月活跃）。
- **AI 评估预览**：左下角可折叠浮窗；卡片「AI匹配度」+ 正则同款处置标签；详情标签拆分与
  「AI 通过」去重分数；非 AI 模式隐藏 AI 区块；勾选缓存且已有缓存结果的职位不显示「AI正在评估」。
- **规则预览表**：薪资字段带工作类型前缀，只展示已勾选计薪方式的薪资行。
- **KNOWN-ISSUES**：补记 6 条本轮已修缺陷（KI-36 ~ KI-41）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 细化 Prompt 生成向导（窗口形态、步骤顺序、工作经验多选、实习联动的计薪方式、
  活跃度初值）、AI 评估的入口与卡片/详情展示结构、生成规则预览表的薪资行展示。
- `desktop-app`: 无需新增要求——开发态与正式包统一取守护进程快照、首个请求等待快照就绪的契约已由
  `c8d388fa` 写入 `add-ai-filter-verification` 的 desktop-app delta。

## Impact

- 向导：`packages/ui/src/main/features/filter-authoring/prompt-wizard-window.ts`、
  `packages/ui/src/renderer/src/features/filter-authoring/PromptWizardPanel.vue`、
  `PromptAuthoringPanel.vue`、`page/PromptWizard/index.vue`、preload / router / IPC；
  `packages/geek-auto-start-chat-with-boss/filter-prompt-builder.mjs`。
- AI 评估与预览：`packages/mock-boss-site/src/components/PageJobsMain.vue`、`JobDetail.vue`、
  `server/ai-filter-verification.mjs`、`server/filter-preview.mjs`。
- 规则预览：`packages/ui/src/renderer/src/features/filter-authoring/filter-rule-preview.ts`。
- 测试：`PromptWizardPanel.test.ts`、`filter-rule-preview.test.ts`、`ai-filter-verification.test.mjs`、
  `e2e/auto-chat-config.spec.ts`、`mock-boss-site/scripts/verify-ai-verification-ui.mjs`。
