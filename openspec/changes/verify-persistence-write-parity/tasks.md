## 1. Fixture 与基线

- [ ] 1.1 收集自动开聊主路径的典型 hook payload：职位详情、开聊、标记不合适、聊天消息、LLM 用量、招聘状态；固化为 fixture。
- [ ] 1.2 在隔离数据库上跑一遍端点写入，记录各表行数、关键字段、ChangeLog 条数与重复写入结果，形成基线 JSON。
- [ ] 1.3 基线断言失败时输出表名、期望/实际行数与差异字段。

## 2. 验证工件

- [ ] 2.1 新增 `scripts/verify-persistence-write-parity.mjs`（或 daemon 集成测试）回放 fixture 并断言基线。
- [ ] 2.2 新增 `docs/dev/persistence-write-parity.md`：真实 BOSS 运行前后的计数 SQL、应记录条数计算方式与判定规则。
- [ ] 2.3 在 README/开发文档中登记脚本入口与运行前提（隔离 `GEEKGEEKRUN_HOME`、daemon 构建）。

## 3. 验收

- [ ] 3.1 在隔离数据库上跑脚本/测试，断言通过；重复运行结果稳定。
- [ ] 3.2 真实 BOSS 跑一轮自动开聊，按清单填写运行前后计数并人工判定一致。
- [ ] 3.3 运行 `openspec validate verify-persistence-write-parity --strict`；归档时使用 `--skip-specs`，并回填 `retire-legacy-jsonl-protocol` 3.4 的复核记录。
