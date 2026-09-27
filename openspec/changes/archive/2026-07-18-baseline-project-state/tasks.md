## 1. 准备

- [x] 1.1 确认基线对应 commit 为 `5921a97`，且工作区无未预期的源码改动（本变更只写 `openspec/specs/**`）
- [x] 1.2 确认内容来源 `reference-deepwiki-5921a97.md`（本变更夹内） 与当前代码一致（如已漂移，以代码为准并记录差异）

## 2. 逐能力核对 spec 保真度

> 每条 task：对照 deepwiki 对应章节 + 抽查真实源码，核对 requirement 覆盖度、scenario 可验证性、无臆造。核对由并行子代理执行，发现问题已回写修正。

- [x] 2.1 复核 `auto-chat-core`（§3–§4）— OK；修正「守护重启」措辞为进程内软重启
- [x] 2.2 复核 `read-no-reply-reminder`（§5）— 修正：上报关卡收窄、退出码去除 81、可重试/致命错误拆分、验证码 code===0、关卡顺序
- [x] 2.3 复核 `session-login`（§6）— 修正：CookieAssistant 窗口「无边框」→ `frame:true`
- [x] 2.4 复核 `browser-automation`（§7）— OK
- [x] 2.5 复核 `llm-integration`（§8.1–8.3, 8.6）— OK
- [x] 2.6 复核 `dingtalk-notification`（§8.4, 8.7）— 修正：多条合并同样带逐条时间戳与落款
- [x] 2.7 复核 `configuration`（§9）— 修正：补一次性升级迁移 requirement、单一正则回退加 `!jobDetail` 前置
- [x] 2.8 复核 `data-persistence`（§10）— 修正：「含 date」仅对 `boss_info` 成立
- [x] 2.9 复核 `process-management`（§2.3–2.6, §11）— OK；修正截图循环仅 `return` 不 `app.exit()`
- [x] 2.10 复核 `desktop-app`（§12–§13）— OK

## 3. 一致性与结构校验

- [x] 3.1 统一 10 份 spec 的粒度与术语（与 deepwiki §15 术语表对齐）
- [x] 3.2 运行 `openspec validate baseline-project-state --type change --strict` 通过
- [x] 3.3 确认所有 scenario 恰好 4 个井号、每条 requirement 至少一个 scenario、无 commit 号写入 spec 正文

## 4. 归档

- [x] 4.1 运行 `/opsx:archive`，将 delta specs 同步进 `openspec/specs/**` 作为后续变更的 diff 基准（71 条 requirement 同步至 10 个能力，校验通过）
- [x] 4.2 提交（commit message 中注明基线对应 `5921a97`、来源 deepwiki）
      —— 回填（2026-09-27）：本变更已提交并归档，依据即其归档目录本身
