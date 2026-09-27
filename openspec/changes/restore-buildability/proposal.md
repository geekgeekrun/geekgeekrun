## Why

> **回溯立项**：本变更的实现已先行落地（`61ba676 fix(ui): 恢复可构建性`），
> 此处补齐规范工件。之所以先改后立项：当时 `pnpm --filter geekgeekrun-ui build`
> 是失败的，而 `openspec validate` 之外的每一条验收门槛都要靠它——不先修，
> 立项本身也无从验收。

UI **构建不出来**，且已经持续了 13 个提交、跨 8 个已归档变更。三个缺陷互相掩护：

1. `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:313` 与 `:376`
   两处内层 `try` 未闭合——**语法错误**，文件无法解析。
   引入于 `c2db60a`：删除 worker 的 `app.dock` 收尾时，把
   `} finally { await app.dock?.hide() }` 连同内层 `try` 的闭合花括号一起删掉了。
2. `packages/geek-auto-start-chat-with-boss/index.mjs:12` 静态 import 了
   `@geekgeekrun/utils/puppeteer/local-storage.mjs`，该文件已被 `1439ff0` 以
   「零消费方」为由删除——那次判断只覆盖了已迁 Playwright 的 `packages/ui`，
   漏掉了这个仓库里**唯一仍是 Puppeteer** 的包。
3. `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts`
   整个文件体被 `141ac2d` 误删：提交信息称只改一行 import，实际 292 行删成 3 行，
   7 个导出全部消失。它们的消费方遍布已读不回提醒主流程、设置页 IPC 与 LLM 测试助手。

因为 (1) 让构建在 esbuild 转换阶段就停下，(2) 和 (3) 这两个更靠后的失败从未有机会
被报出来。`pnpm test:unit` 之所以一路全绿，是因为它碰不到这些文件
（`main/flow/**` 在 `coverage.exclude` 内，也没有任何测试导入它们）。

## What Changes

- 删掉两处多余的内层 `try`。**注意「只补一个闭合花括号」不可行**——裸 `try {}`
  无 `catch`/`finally` 本身就是非法语法；该内层 `try` 原本只为承载
  `finally { app.dock?.hide() }`，dock 调用既已有意移除，它就没有存在理由了。
  异常语义不变（照样落到外层 `catch`）。
- 恢复 `packages/utils/puppeteer/local-storage.mjs`（**只恢复这一个**，
  同目录另两个模块确无消费方）。文件头写明「什么前提下才可以再删它」。
- 从 `141ac2d^` 取回 `boss-operation.ts` 文件体，只施加该提交**声称**要做的那一处
  改动（`import { Page } from 'puppeteer'` → `import type { Page } from 'playwright'`）。
- 顺带修 `waitForPage` 的实参：Playwright 的 `Page` 上没有 `browser()` 方法
  （那是 Puppeteer 的 API），改为 `page.context()`。
- 给 `packages/utils/playwright/` 补 4 份 `.d.mts` 类型声明。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
（无——本变更不改变任何意图行为，只让代码回到规范早已描述的状态）

## Impact

- **代码**：`READ_NO_REPLY_AUTO_REMINDER_MAIN/{index,boss-operation}.ts`、
  `utils/puppeteer/local-storage.mjs`（恢复）、`utils/playwright/*.d.mts`（新增）。
- **行为**：`pnpm --filter geekgeekrun-ui build` 由失败转为成功；
  `pnpm test:e2e` 的前置阻塞（`build:unpack`）随之解除。
  已读不回提醒的发消息、取 LLM 回复、发「盼回复」表情三个核心动作恢复可用。
- **风险**：低。三处都是「恢复到原本应有的样子」，没有新增语义。
  `boss-operation.ts` 的恢复内容与 `141ac2d^` 的差异经核对**只有第 1 行**；
  其函数体用到的 `page.$` / `page.click` / `ElementHandle.click` / `type`
  已从 `playwright-core/types/types.d.ts` 逐个核对确属 Playwright 现有 API。
- **后续**：防回归手段不在本变更内——见 `close-verification-gaps`。
