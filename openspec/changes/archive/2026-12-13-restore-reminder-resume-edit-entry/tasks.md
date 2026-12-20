## 1. 页面恢复按钮

- [x] 1.1 在大语言模型设置区恢复「编辑简历」按钮，点击 `invoke('resume-edit')` 打开维护窗口。
      —— `ReadNoReplyReminder.vue` 的 `handleClickEditResume`，埋点沿用 `edit_resume_clicked`。
- [x] 1.2 保留启用简历别名 / 期望职位摘要，文案改为与左侧入口并存的说法。
      —— 「多份简历可在左侧「全局设置 → 简历维护」中启用、切换、导入与重命名。」
- [x] 1.3 维护窗口关闭后重新读取 `resume-library:enabled-summary`。
      —— `handleClickEditResume` 在 `resume-edit` resolve 后调用 `fetchResumeContent()`；已有的 `resume-library:updated` 监听作为兜底。

## 2. 测试

- [x] 2.1 单测：摘要区展示「编辑简历」按钮；点击后调用 `resume-edit` 并重取摘要。
      —— `ReadNoReplyReminder.test.ts` 新增/改写两例。
- [x] 2.2 E2E：切换到「大语言模型」后按钮可见；点击后简历维护窗口打开。
      —— `e2e/reminder-config.spec.ts`。
- [x] 2.3 运行目标单测与构建产物上的目标 E2E 用例。
      —— `ReadNoReplyReminder.test.ts` 34 例通过（含新增 2 例）；`build:unpack` 后
      `playwright test e2e/reminder-config.spec.ts -g "编辑简历"` 3 例通过。

## 3. 验收

- [x] 3.1 `openspec validate restore-reminder-resume-edit-entry --strict` 通过。
      —— 2026-12-13 通过。
- [x] 3.2 全量门槛复核（2026-12-13）。
      —— `pnpm verify`、`pnpm verify:typecheck-ratchet`（93 = 基线）通过；全量单测
      2717/2719 通过，2 条失败为本机既有问题、不在本变更路径（`bundled.test.mjs` 的
      CRLF 比对、`scan.test.ts` 期望 Windows `AppData` 路径）；覆盖率插桩下 4 条重挂载
      用例超过默认 5s，按 20s 超时复跑后行覆盖率 86.05%，高于 80% 门槛。
