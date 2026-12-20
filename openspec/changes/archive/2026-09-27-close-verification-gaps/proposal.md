## Why

> **回溯立项**：实现已先行落地（`092251c ci: 建立 push/PR 门槛`），此处补齐规范工件。

一个少了闭合花括号的语法错误让 UI **连续 13 个提交构建不出来**，跨越 8 个已归档变更，
没有任何人、任何机制发现。根因不是那次手误——手误总会发生——而是：

**仓库里根本没有 push / PR 上的 CI。** 唯一的 workflow 是 `release-ui.yml`，
只由 `ui-v*` tag 触发。`CLAUDE.md` 写着四条验收门槛，但没有任何机制去执行它们；
实际被人工跑过的只有 `pnpm test:unit`，而它恰好不加载那个编译不过的文件。

同期暴露的还有两条同类问题：

- `scripts/verify-p5-worker-clean.mjs` 是一次性人工核对脚本，全仓无任何调用方——
  写了、当时通过了、然后不防任何回归。
- 删除 `utils/puppeteer/` 时靠人工 grep 判断「零消费方」，漏掉一个消费方，
  直接把构建打断。这类判断不该由人做。

## What Changes

- 新增 `.github/workflows/ci.yml`：push（非 tag）与 PR 触发，顺序为
  静态校验 → 单测 → 构建（最快失败在前，构建做终审）。
- 新增 `scripts/verify-module-resolution.mjs`（`pnpm verify:modules`）：
  按**打包器与 TypeScript 的规则**静态校验内部模块引用是否可解析。
- 把既有的 `verify-p5-worker-clean.mjs` 接进流水线（`pnpm verify:worker-clean`）。
- 新增 `scripts/verify-typecheck-ratchet.mjs`（`pnpm verify:typecheck-ratchet`）：
  语法错误零容忍 + 历史类型欠账只降不升。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities
- `unit-testing`: 新增两条 requirement——「验收门槛 MUST 由机器在 push/PR 上执行」
  与「内部模块引用的静态可解析性校验」。前者把「门槛写在文档里」升级为
  「门槛是可执行的」；后者把「删文件前人工 grep 消费方」这件必然出错的事交给机器。

## Impact

- **代码**：新增 1 个 workflow + 2 个脚本 + 1 个基线文件，`package.json` 加 4 条 script。
- **行为**：不改变任何运行时行为。此后 push/PR 会跑门槛。
- **风险**：CI 可能因既有 flake 变红——已核实两类：`singleton.integration.test.ts`
  的并发用例（项目在 `6c7e038` 中已记为 pre-existing），以及与 `build` **并发**
  运行时的 better-sqlite3 ABI 冲突（CI 内为串行，不受影响）。
- **取舍**：typecheck 采用棘轮而非硬门槛。当前 131 个类型错误经核实属历史遗留，
  要求一次清零等于让这条门槛无限期进不了 CI——而「进不了 CI」正是本变更要消灭的。
