## Why

多简历库改造（2026-11-29 归档的 `multi-resume-library`）把「已读不回自动复聊」页的「编辑简历」按钮移除了，要求用户绕到左侧「全局设置 → 简历维护」。但用户调试已读不回的提示词与简历内容时最常停留在这个页面：发现期望职位不匹配、或大模型生成效果不佳时，需要离开当前页另找入口，多一步也容易误以为没有入口。用户要求把这个按钮加回来。

## What Changes

- 在「已读不回自动复聊」页的大语言模型设置区恢复「编辑简历」按钮，点击沿用既有 `resume-edit` IPC 打开简历维护模态窗口。
- 保留启用简历别名与期望职位摘要；文案不再声称「简历维护入口已移至左侧」，改为说明多份简历也可在全局设置中管理。
- 维护窗口关闭后重新拉取 `resume-library:enabled-summary`，保证摘要与刚保存的简历一致。
- 埋点沿用 `edit_resume_clicked`。
- 单测与 E2E 更新：断言按钮存在、点击后维护窗口打开。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `read-no-reply-reminder`: 该页恢复「编辑简历」快捷入口。
- `resume-library`: 简历维护入口同时存在于全局设置与该页，仍是同一个单例模态窗口。

## Impact

- `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.vue`
- `packages/ui/src/renderer/src/page/MainLayout/ReadNoReplyReminder.test.ts`
- `e2e/reminder-config.spec.ts`
- 不新增 IPC、不改简历库文件格式与窗口工厂。
