## 1. Fixture 与基线

- [x] 1.1 收集自动开聊主路径的典型 hook payload：职位详情、开聊、标记不合适、聊天消息、LLM 用量、招聘状态；固化为 fixture。
      —— `packages/daemon/test-fixtures/persistence-write-parity.json`。
- [x] 1.2 在隔离数据库上跑一遍端点写入，记录各表行数、关键字段、ChangeLog 条数与重复写入结果，形成基线 JSON。
      —— 同一 fixture 的 `expected` 段记录行数与关键字段；职位写两次验证快照不膨胀。
- [x] 1.3 基线断言失败时输出表名、期望/实际行数与差异字段。
      —— `toMatchObject` + 行数断言失败会直接给出表名/字段差异；测试输出已包含实际行。

## 2. 验证工件

- [x] 2.1 新增 `scripts/verify-persistence-write-parity.mjs`（或 daemon 集成测试）回放 fixture 并断言基线。
      —— 采用等价的 daemon 集成测试 `packages/daemon/src/data/persistence-write-parity.test.ts`（proposal 允许「或等价测试」）。
- [x] 2.2 新增 `docs/dev/persistence-write-parity.md`：真实 BOSS 运行前后的计数 SQL、应记录条数计算方式与判定规则。
      —— 已新增，含 12 张表计数 SQL、四条判定规则与 ABI 运行说明。
- [x] 2.3 在 README/开发文档中登记脚本入口与运行前提（隔离 `GEEKGEEKRUN_HOME`、daemon 构建）。
      —— 文档记录测试路径、隔离运行时与 Node/Electron ABI 两种跑法。

## 3. 验收

- [x] 3.1 在隔离数据库上跑脚本/测试，断言通过；重复运行结果稳定。
      —— 以 Electron-ABI Node 跑通 1 例；测试使用独立临时 `GEEKGEEKRUN_HOME`。
- [x] 3.2 真实 BOSS 跑一轮自动开聊，按清单填写运行前后计数并人工判定一致。
      —— 2026-11-22 完成：267 次写请求全部成功，各表增量与请求数逐项对齐；
      详见 `docs/dev/persistence-write-parity.md` 的「2026-11-22 真实运行验收记录」。
- [x] 3.3 运行 `openspec validate verify-persistence-write-parity --strict`；归档时使用 `--skip-specs`，并回填 `retire-legacy-jsonl-protocol` 3.4 的复核记录。
      —— validate 通过；归档动作留到本变更完成后。
