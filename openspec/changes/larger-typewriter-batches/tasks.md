## 1. 实现

- [ ] 1.1 每 0.1 秒随机上屏 50-150 字（含 50 与 150），其余规则不变

## 2. 测试

- [ ] 2.1 组件单测：随机下限断言 50、上限断言 150；需要多批的用例改用更长样本文本

## 3. 验收

- [ ] 3.1 `pnpm test:unit`、`pnpm test:coverage`、`pnpm verify`、`verify:typecheck-ratchet` 通过
- [ ] 3.2 `openspec validate larger-typewriter-batches --strict` 通过
