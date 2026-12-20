## Why

用户在 Agent 里提出求职条件时，条件已经是自然语言。此前的做法要么让 Agent 自己往 `boss.json` 拼字段（字段形状不对、职位类型不在 BOSS 枚举里、漏字段），要么要求用户手动去应用里配——前者会写坏配置，后者打断“说一句话就开始”的体验。

应用本身已经有成熟的两条路径：**「使用大模型生成筛选条件」**（`filter-rule-generator.mjs`：同一套提示词、字段规范化、BOSS 城市与职位类型枚举约束）和 **AI 匹配 Prompt**（`jobFilterLlmPrompt`）。Agent 需要的是把这两条路径暴露出来，而不是在外部重新实现一遍。

## What Changes

- 守护进程新增 `POST /api/filters/configure`：
  - `matchType: "regex"`：调用与界面「使用大模型生成筛选条件」**同一个生成器**，规范化后写入 `boss.json`；
  - `matchType: "ai"`：把用户原话写成 `jobFilterLlmPrompt` 并把 `jobFilterMatchType` 切到 `ai`；
  - 没有可用大模型配置时返回 409 + `code: LLM_CONFIG_MISSING`。
- `/api/startup-state` 增加 `llmConfigured` 与 `filters.matchType`，Agent 不必读配置正文就能判断要不要先配模型。
- MCP 新增写类工具 `configure_filters`（默认不注册，需要 `--write`）。
- 两个 Skill 更新：先问匹配方式；缺模型时打开 `geekgeekrun.exe --mode=llmConfig`，窗口关闭后重新检查——仍缺就继续问。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `filter-authoring`: 新增「Prompt 条件可经守护进程写入，且与配置页同一套生成与字段口径」。
- `mcp-integration`: 新增「筛选条件可由 Agent 配置」的写类工具与 LLM 缺失的失败语义。

## Impact

- `packages/daemon/src/filters/`：新增控制器、字段收尾纯函数与测试；`app.module.ts` / `index.ts` 注册与广播；新增对 `@geekgeekrun/geek-auto-start-chat-with-boss` 的依赖。
- `packages/daemon/src/startup/`：摘要增加 `llmConfigured` 与 `matchType`。
- `packages/mcp-server/`：客户端方法、写类工具、契约/写权限/入口工具清单、README。
- `skills/geekgeekrun/SKILL.md`、`skills/geekgeekrun-launch/SKILL.md`：匹配方式询问、模型配置窗口、写入流程。
- `pnpm-lock.yaml`：新增 workspace 依赖的 importer 记录。
