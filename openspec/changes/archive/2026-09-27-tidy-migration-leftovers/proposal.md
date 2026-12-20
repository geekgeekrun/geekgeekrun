## Why

> **回溯立项**：实现已先行落地（`53fa4c7 chore: 清理 D/E/J 三组整洁度与兜底项`），
> 此处补齐规范工件。纯清理，无 spec delta。

评审在 `c4ebdb0..50c2910` 区间里攒下的一批遗留项。单个都不严重，但它们有个共同点：
**都是「迁移做了一半」留下的痕迹**，留着会持续误导读代码的人。

- 死代码与陈旧注释：`userProcessClients`（旧 JSONL 时代遗物，全仓无消费方）；
  `session-registry.ts` 仍写着「本阶段（P1）会话的建立与注销 MUST NOT 产生任何副作用」，
  而会话现在就是归属主体；`AUTO_CHAT_ERROR_EXIT_CODE` 零消费方却配着一段面向
  「消费方」的迁移说明；`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的兼容解析
  P8 说要删、没删。
- 重复实现：`parser.ts` 在 sqlite-plugin 与 daemon 各存一份，两边都有活消费方。
  薪资/规模解析规则改一处忘另一处，表现为「列表页显示与入库值对不上」。
- 兜底比看起来薄：`killProcessesMatching(taskId)` 按**命令行**匹配，
  而 taskId 只以环境变量注入，全仓只有登录采集把它拼进了 `--user-data-dir`。
- 安全面：`marker` 会被拼进 Windows 分支的 PowerShell 命令串，却不校验字符集。
- 构建不可复现：`release-ui.yml` 的三个构建 job 完全不装 Node，用 runner 自带版本
  ——而 better-sqlite3 是原生模块、对 ABI 敏感。
- 幽灵依赖：`geek-auto-start-chat-with-boss` 实际 import 六个未声明的包。
- 入参裸 `any`：`records.controller` 的 6 个写端点畸形请求体会穿到 TypeORM 才炸成 500。

## What Changes

见 tasks.md 的逐项清单（D/E/J 三组共 16 项）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
（无——本变更不改变任何意图行为。写入端点的字段白名单与账号持久化已在
`fix-migration-regressions` 中立规范；此处的入参校验只是把「畸形请求返回 400
而不是 500」这件事做对，不构成新的意图。）

## Impact

- **行为**：畸形写入请求现在返回 400 而不是 500；worker stderr 日志等级由 warn 升为
  error；自动开聊的浏览器临时 profile 目录名带上 taskId（不改变任何持久化行为，
  该处原本就没有 userDataDir）。其余为纯删除与注释订正。
- **风险**：低。
