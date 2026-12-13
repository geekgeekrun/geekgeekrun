## Context

三个缺陷叠加，导致 UI 长期无法构建。修复顺序本身是有约束的：只有 (1) 修好，
构建才能往下走到 (2)；(2) 修好才能走到 (3)。这意味着**修复过程本身就是发现过程**
——(3) 是在修完 (1)(2) 之后才第一次被 rollup 报出来的。

## Goals / Non-Goals

**Goals**
- 让 `pnpm --filter geekgeekrun-ui build` 恢复成功。
- 恢复被误删的导出，且**可证明**恢复内容与误删前等价。

**Non-Goals**
- 不修 `typecheck` 的 131 个类型错误。经核实它们是历史遗留：`tsconfig` 自
  `c4ebdb0` 起未改，且其中 8 个报错文件与 `c4ebdb0` **逐字相同**（26 处）。
  把它们一并清掉是另一摊活，塞进来只会让本变更无法验收。
- 不建立防回归机制（那是 `close-verification-gaps`）。

## Decisions

### D1：删掉多余的内层 `try`，而不是「补一个闭合花括号」

补闭合花括号会得到 `try { ... }` 后面直接跟语句——裸 `try` 无 `catch`/`finally`
本身非法。原结构是 `try { try { A } finally { B } } catch {}`，其中内层 `try`
存在的**唯一**理由是 `finally` 里的 `app.dock?.hide()`。dock 调用是 `1825e16`
有意移除的（worker 去 Electron 化），因此内层 `try` 应当一并移除。
异常传播路径不变：`A` 抛错仍落到外层 `catch`。

### D2：恢复 Puppeteer 版 helper，而不是改用 Playwright 版

`geek-auto-start-chat-with-boss/index.mjs` 确实仍是 Puppeteer 流程——
`:1721` 用的是 `page.setCookie`（Playwright 的对应物是 `context.addCookies`），
`initPuppeteer` 走 `puppeteer-extra`。Playwright 版 `setDomainLocalStorage`
的第一个入参是 `context` 而非 `browser`，两者签名不兼容，直接换会引入新缺陷。

删除本文件的前提是「自动开聊主脚本也迁到 Playwright」，这一点已写进文件头注释，
避免下一次「零消费方」判断再次漏掉它。

### D3：`boss-operation.ts` 从 `767dceb^` 取回，只施加该提交声称的那一处改动

不重写、不「顺手优化」。验收方式是**与 `767dceb^` 做 diff，差异必须只有第 1 行**
——这比读一遍代码可靠。该提交的判断本身没错（那些函数在 Playwright 下都能用，
已逐个核对 API 存在性），错的只是那次编辑。

### D4：`waitForPage` 传 `page.context()` 而非模块级 `context` 变量

两者运行时等价，但 `Page.context()` 是局部的、不依赖模块状态，也正好是原
`page.browser()` 的对应物，改动面最小。

### D5：给 `utils/playwright/` 补类型声明

这组 helper 是 Puppeteer→Playwright 迁移的公共承重件，此前是无类型声明的 `.mjs`，
参数隐式 `any`——D4 那个缺陷正是因此逃过 `tsc`。补 `.d.mts` 后已验证：
故意把实参改回 `.browser()`，`tsc` 报 `TS2339: Property 'browser' does not exist on type 'Page'`。

## Risks

- **恢复的文件体与当前代码其它部分不兼容**：已由 `build` 与 `typecheck` 覆盖，
  两者均通过。
- **Playwright 下 `page.$` / `ElementHandle.type` 是 deprecated API**：确实如此，
  但它们存在且可用。改写成 locator 属于行为变更，不应混进恢复性提交。

## Migration Plan

无数据或配置迁移。一次提交内完成，回滚即 `git revert`。
