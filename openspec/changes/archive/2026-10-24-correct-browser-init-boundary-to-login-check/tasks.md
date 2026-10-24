## 1. 实现

- [x] 1.1 自动开聊：标记点从 `basic-cookie-check fulfilled` 移到 `login-status-check fulfilled`
      —— 依据：`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts` 的 `userInfoResponse.code === 0` 分支
- [x] 1.2 已读不回：同样移动
      —— 依据：`flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` 的 `login-status-check fulfilled` 处
- [x] 1.3 模块与台账注释同步（「Cookie 格式检查」→「登录状态检查」）
      —— 依据：`browser-launch-backoff.mjs`、`KNOWN-ISSUES.md`、蓝图

## 2. 规范

- [x] 2.1 delta `MODIFIED` 修正判据与两条 scenario
- [x] 2.2 `openspec validate correct-browser-init-boundary-to-login-check --strict` 通过
- [x] 2.3 归档后主 spec 同步

## 3. 验收

- [x] 3.1 `browser-launch-backoff.test.mjs` 17/17（判据移动不影响策略单测）
- [x] 3.2 `pnpm verify`、`pnpm verify:typecheck-ratchet`（117/117）
