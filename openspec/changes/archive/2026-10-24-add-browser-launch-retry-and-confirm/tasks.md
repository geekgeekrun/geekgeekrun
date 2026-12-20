## 0. 前置

- [x] 0.1 确认口径：重试退避只保留在「浏览器进程启动」这一层（用户 2026-10-24 拍板）；进程级 `RestartPolicy` 已删除
      —— 依据：`packages/daemon/src/runtime/restart-policy.ts` 已移除，退出后固定 2s 重启
- [x] 0.2 确认主 spec 无同类 requirement：`browser-automation` 现有九条 requirement 均不涉及启动失败重试，delta 用 `ADDED`
      —— 依据：`openspec/specs/browser-automation/spec.md` 的 Requirement 列表

## 1. 退避策略

- [x] 1.1 新增纯策略模块：5s 起、每次翻倍、封顶 60s、最多 6 次尝试；成功一次即复位；暴露 `elapsedMs` 与 `nextDelayMs`
      —— 依据：`packages/utils/browser-launch-backoff.mjs` 的 `createBrowserLaunchBackoff()`
- [x] 1.2 次数耗尽时回调 `onExhausted`：`'continue'` 清零重来、`'abort'` 抛 `BrowserLaunchAbortedError`（code = `USER_REFUSED_CONTINUE`）；无回调或回调抛错时抛 `BrowserLaunchFailedError`
      —— 依据：同文件 `launchWithBackoff()` 的耗尽分支
- [x] 1.3 基准值可用 `GEEKGEEKRUND_BROWSER_LAUNCH_RETRY_BASE_MS` 覆盖，因子与封顶不可覆盖
      —— 依据：`resolveBrowserLaunchRetryOptions()`
- [x] 1.4 单测 14 例：递增、封顶、复位、耗尽、继续/中止/问不到、env 覆盖与非法值回落
      —— 依据：`browser-launch-backoff.test.mjs`

## 2. 两个 worker 接入

- [x] 2.1 自动开聊：`mainLoop` 的 `puppeteer.launch` 改走 `launchWithBackoff`，并注册征询回调
      —— 依据：`packages/geek-auto-start-chat-with-boss/index.mjs` 与 `flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts`
- [x] 2.2 已读不回：`bootstrap()` 外包 `launchWithBackoff`
      —— 依据：`flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`
- [x] 2.3 启动失败时删除本次新建的临时 profile 目录
      —— 依据：`launchBrowserOnce()` 的 catch
- [x] 2.4 两个 worker 的 catch 把 `BROWSER_LAUNCH_FAILED` 与 `USER_REFUSED_CONTINUE` 都按终态上报退出原因
      —— 依据：两处 catch 的 `launchExitCode` 分支

## 3. 征询弹窗

- [x] 3.1 messageBox 支持 `autoSelectMs`：第一个按钮显示倒计时，到点自动选中并关闭
      —— 依据：`messageBox/{window,standalone}.ts`、`renderer/page/MessageBox/index.vue`
- [x] 3.2 按钮下标 → 进程退出码（0 = 继续，1 = 中止），调用方据此判定
      —— 依据：`messageBox/ipc.ts` 的 `onClose`
- [x] 3.3 征询文案与退出码映射：「浏览器进程在 xx 秒内重启了 xx 次……是否继续运行？」+ 两个按钮
      —— 依据：`ui-request-client.ts` 的 `confirmBrowserLaunchRetry()`
- [x] 3.4 单测：文案/映射 5 例、倒计时 3 例
      —— 依据：`ui-request-client.test.ts`、`page/MessageBox/index.test.ts`

## 4. 退出原因

- [x] 4.1 新增 `BROWSER_LAUNCH_FAILED`（不可重启）
      —— 依据：`packages/protocol/exit-reasons.mjs`
- [x] 4.2 `USER_REFUSED_CONTINUE` 的生产方改为浏览器层征询（注释同步，不再写「没有生产方」）
      —— 依据：同文件该原因的注释
- [x] 4.3 协议「不可重启清单」更新为七条
      —— 依据：`exit-reasons.test.mjs`

## 5. 验收

- [x] 5.1 `openspec validate add-browser-launch-retry-and-confirm --strict` 通过
- [x] 5.2 全量单测：1370 passed / 8 failed——8 条均为本机沙箱禁 `ps` 的既有环境失败，与本变更无关
- [x] 5.3 `pnpm verify`、`pnpm verify:typecheck-ratchet`（117/117）通过
- 5.4 真机手动验收：以「存在但非浏览器」的可执行文件触发，确认 base=500ms 时弹窗、倒计时到点默认继续、点「中止」后终态退出且不重启
      —— **2026-11-22 复核：未做真机手工验收**（复核时应用正在运行，无法切换到隔离 runtime 做
      破坏性浏览器配置）。行为已由 `browser-launch-backoff.test.mjs`（17 例，含 base=500ms、
      3 次耗尽、继续/中止）、`ui-request-client.test.ts`（文案与退出码）、
      `standalone-assistant.spec.ts` 6.4（daemon 派生 messageBox 并回传 exitCode）覆盖；
      真机记录见 KI-29。按用户豁免关闭，不勾选。
      注：原文「约 15.5 秒」对应旧的 6 次尝试；2026-10-24 已降为 3 次尝试，base=500ms 时约 1.5 秒。
