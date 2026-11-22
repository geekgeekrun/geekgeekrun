## Why

`retire-legacy-jsonl-protocol` 的验收 3.4 要求「跑一轮真实任务，比对落库条数与改造前一致」，但一直没有做（KI-11 修复后仍未做）。当前的真实 BOSS 运行只能证明「写入发生了」，不能证明「写入的条数与字段和直连时代一致」。这是数据面迁移唯一没有闭环的验证。

## What Changes

- 新增一套**可重复的落库等价性基线**：把自动开聊/标记/消息等 hook 的典型 payload 固化成 fixture，经 daemon 写入端点回放，断言各表行数、关键字段与去重行为符合基线。
- 新增真实运行的**落库条数对照清单**：给出运行前后各表的计数 SQL、应记录的条数与人工判定规则，供真实 BOSS 验收使用。
- 不改变产品行为、数据库 schema 或写入语义；本变更只补验证工件。
- 因无 spec 级行为变化，本变更在 `.openspec.yaml` 标记 `skip_specs: true`，归档时使用 `--skip-specs`。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

（无。纯验证工件，按 OpenSpec 约定以 `skip_specs: true` 跳过 delta。）

## Impact

- 新增 `scripts/verify-persistence-write-parity.mjs`（或等价测试）与 fixture/基线 JSON。
- 新增 `docs/dev/persistence-write-parity.md`：真实运行的计数 SQL 与判定规则。
- 可能新增 `packages/daemon/src/data/*.test.ts` 的基线断言；不修改迁移、实体或端点行为。
- 更新 `retire-legacy-jsonl-protocol` 的 3.4 复核记录（归档后执行）。
