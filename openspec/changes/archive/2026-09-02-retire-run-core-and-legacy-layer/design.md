## 删除边界

### 必须删（零外部消费方 + 零测试依赖）

| 目标 | 消费方验证 |
|---|---|
| `packages/run-core-of-geek-auto-start-chat-with-boss/` 整个目录 | 全仓搜索只在注释里提过，唯一真消费方是 root `package.json` `start` 脚本（一起改） |
| `packages/ui/src/common/enums/auto-start-chat.ts` | 全仓搜索它的**导出**（`AUTO_CHAT_ERROR_EXIT_CODE`）只在自身测试和一个已归档的旧流程里用；ui 主流程的退出原因已经换成字符串 code，不走这个枚举了 |
| `packages/ui/src/common/enums/auto-start-chat.test.ts` | 同上 |

### protocol 包 —— legacy 层的"可删" vs "必留"

| 项 | 说明 |
|---|---|
| `legacyExitCode` 字段定义（reason 上的属性） | **删** —— 旧守护进程的 `resolveExitReason(exitCode: number)` 兜底需要 `CODE_BY_LEGACY_EXIT_CODE` 内部映射，但 reason 对象上不再挂这个字段 |
| `REASON_LIST_WITH_LEGACY_CODE` 数组 | **删** —— 上面删了，这个就没意义了 |
| `CODE_BY_LEGACY_EXIT_CODE` Map | **留** —— `resolveExitReason` 内部用它把未知退出码反查成 code，兜底路径 |
| `REASON_CODE_BY_LEGACY_CODE` 反向 Map | **删** —— 没人用 |
| `isKnownLegacyExitCode()` | **删** —— 外部没人调，内部 resolveExitReason 直接用 `.has()` |
| `fromLegacyExitCode()` | **删** —— 同上 |
| `toLegacyExitCode()` | **删** —— 同上 |
| `getNoAutoRestartLegacyExitCodes()` | **删** —— 同上 |
| `buildLegacyExitCodeEnum()` | **删** —— 同上 |

**关键**：旧守护进程的 fallback 逻辑（收到一个不在注册表的数字退出码时反查成 code）**必须保留**。只是删掉外部导出函数 + reason 对象上的 legacyExitCode 字段。

### 验证策略

1. 删完后全仓 grep `run-core-of-geek-auto-start-chat-with-boss` —— 只剩注释（允许），不剩 import
2. 删完后全仓 grep `legacyExitCode|toLegacyExitCode|fromLegacyExitCode` —— protocol 内部还剩 `CODE_BY_LEGACY_EXIT_CODE` + `resolveExitReason` 兜底代码，外部零引用
3. 三包 tsc 零错误
4. 全量测试 vitest run —— protocol 包的测试会减一半（legacy 相关的全删），daemon 218 + sqlite-plugin 23 + 其他包全绿
5. `pnpm start` 改后能启动 NestJS daemon（需要 build daemon 先）
