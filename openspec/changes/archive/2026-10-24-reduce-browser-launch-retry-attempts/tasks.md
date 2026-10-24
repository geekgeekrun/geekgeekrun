## 0. 前置

- [x] 0.1 确认改动面只需要一个默认常量：`BROWSER_LAUNCH_RETRY_DEFAULTS.maxAttempts` 6 → 3
      —— 依据：`packages/utils/browser-launch-backoff.mjs`

## 1. 实现

- [x] 1.1 `maxAttempts` 改为 3（首次 + 2 次重试，2 次等待，合计 15 秒）；倍率与 60s 封顶不动
      —— 依据：同文件 `BROWSER_LAUNCH_RETRY_DEFAULTS`
- [x] 1.2 注释同步：参数依据、env 覆盖说明、两个 worker 与 `ui-request-client` 里的次数/时长文案
      —— 依据：`browser-launch-backoff.mjs`、两处 worker 注释、`confirmBrowserLaunchRetry` 的文档注释
- [x] 1.3 弹窗倒计时随参数自动变化（耗尽时 `nextDelayMs = 5s × 2² = 20s`），不另设常量
      —— 依据：`launchWithBackoff` 耗尽分支把 `backoff.nextDelayMs` 传给 `onExhausted`

## 2. 测试

- [x] 2.1 默认序列改为 5 / 10 秒、第 3 次失败耗尽
- [x] 2.2 耗尽用例：3 次调用 / 2 次等待 / `detail.attempts = 3`
- [x] 2.3 「继续」用例：3 次失败 + 继续后的第 4 次；`onExhausted` 收到 `attempts=3`、`nextDelayMs=20_000`
- [x] 2.4 「中止」用例：3 次调用
      —— 依据：`packages/utils/browser-launch-backoff.test.mjs`（14 例全部通过）

## 3. 规范

- [x] 3.1 delta `MODIFIED` 整段替换主 spec 里的同名 requirement（次数、等待序列、三条 scenario 的数字）
- [x] 3.2 `openspec validate reduce-browser-launch-retry-attempts --strict` 通过
- [x] 3.3 归档后主 spec 同步（`openspec/specs/browser-automation/spec.md`）

## 4. 验收

- [x] 4.1 `browser-launch-backoff.test.mjs` 14/14
- [x] 4.2 `pnpm verify` 与 `pnpm verify:typecheck-ratchet`（117/117）通过
- [x] 4.3 `KNOWN-ISSUES.md` 里 KI-13 注释与 KI-29 的次数/时长同步为 3 次 / 15 秒
