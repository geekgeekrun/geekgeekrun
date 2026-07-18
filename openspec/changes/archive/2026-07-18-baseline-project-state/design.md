## Context

项目为成熟的 pnpm monorepo（11 个 package），但 `openspec/specs/` 为空，缺少可供后续变更 diff 的行为基准。现状已在 `reference-deepwiki-5921a97.md`（本变更夹内）（6263 行，DeepWiki 风格）完整梳理，覆盖总览、架构、逐子系统深入与逐行解读。本变更把该文档提炼为 requirement 化的 capability specs，是一次**纯文档基线沉淀，不改动任何运行代码**。

- 基线对应 commit：`5921a97`
- 内容来源：`reference-deepwiki-5921a97.md`（本变更夹内）
- 约束：只读代码 / 只写 `openspec/specs/**`，不碰 `packages/**`

## Goals / Non-Goals

**Goals:**
- 将系统「当前行为」拆分为 10 个 capability，各产出一份 requirement + scenario 格式的 spec。
- 每条 requirement 用 SHALL/MUST 表述现状，每条 scenario 用 WHEN/THEN 且可作为潜在测试用例。
- 建立后续 `/opsx:propose` 变更的 diff 基准。

**Non-Goals:**
- 不引入新需求、不改变任何既有行为。
- 不修改源码、依赖、配置模板、数据库结构。
- 不覆盖 deepwiki §14（开发/构建指南）——那属工程文档，归 `CLAUDE.md`，非行为规范。
- 不追求逐行覆盖；spec 记录「对外可观察的行为契约」，实现细节留在 deepwiki。

## Decisions

**决策 1：按子系统边界划分 10 个 capability，而非单一大 spec。**
- 对应 deepwiki 的自然章节边界，便于后续变更精准定位。
- 映射关系：
  - `auto-chat-core` ← §3–§4
  - `read-no-reply-reminder` ← §5
  - `session-login` ← §6
  - `browser-automation` ← §7
  - `llm-integration` ← §8.1–8.3, 8.6
  - `dingtalk-notification` ← §8.4, 8.7
  - `configuration` ← §9
  - `data-persistence` ← §10
  - `process-management` ← §2.3–2.5, §11
  - `desktop-app` ← §12–§13
- 备选：单一 `spec.md` 描述整个系统——放弃，粒度过粗，变更无法局部 diff。

**决策 2：全部作为 New Capabilities（`## ADDED Requirements`）。**
- `openspec/specs/` 当前为空，无既有 requirement 可 MODIFY。

**决策 3：commit 号只写在 proposal/design，不写进 spec 正文。**
- spec 永远描述「现状」，溯源信息留在变更记录，避免 spec 内容随时间失真。

## Risks / Trade-offs

- [从文档而非直接读码提炼，可能与代码细节有偏差] → 以 deepwiki 为主要来源（其本身基于逐行解读），关键 requirement 保持在「可观察行为」层面而非实现细节，降低失真风险。
- [10 份 spec 由并行子代理产出，风格/粒度可能不一致] → 统一下发相同的格式规则与 requirement 粒度要求；归档前可 `openspec validate` 校验结构。
- [基线较粗，未逐一覆盖所有边角行为] → 可接受；基线求「覆盖主干行为契约」，细节在后续变更中按需补充。
