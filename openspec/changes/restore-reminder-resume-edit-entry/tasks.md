## 1. 页面恢复按钮

- [ ] 1.1 在大语言模型设置区恢复「编辑简历」按钮，点击 `invoke('resume-edit')` 打开维护窗口。
- [ ] 1.2 保留启用简历别名 / 期望职位摘要，文案改为与左侧入口并存的说法。
- [ ] 1.3 维护窗口关闭后重新读取 `resume-library:enabled-summary`。

## 2. 测试

- [ ] 2.1 单测：摘要区展示「编辑简历」按钮；点击后调用 `resume-edit` 并重取摘要。
- [ ] 2.2 E2E：切换到「大语言模型」后按钮可见；点击后简历维护窗口打开。
- [ ] 2.3 运行目标单测与构建产物上的目标 E2E 用例。

## 3. 验收

- [ ] 3.1 `openspec validate restore-reminder-resume-edit-entry --strict` 通过。
- [ ] 3.2 全量门槛复核（`pnpm verify`、`verify:typecheck-ratchet`、全量单测与覆盖率）。
