## 1. 方向推断

- [ ] 1.1 `boss-position-types.mjs` 新增 `findCommonBossPositionTypeAncestorName`：
      取一组枚举名称的最近共同祖分类，跨分类时返回空串

## 2. Prompt 改写

- [ ] 2.1 `filter-prompt-builder.mjs` 新增确定性改写：纯字面量交替、枚举名称正则、
      `^(?!.*(A|B))` 简单排除；其余保留 `需匹配 /…/`
- [ ] 2.2 正则表单与向导两条条件归一化都产出 `jobDirection` 与自然语言 `regexLines`
- [ ] 2.3 `renderPromptFromConditions` 有方向时输出
      「职位方向：X（以下条件需全部匹配：…）」

## 3. 验证

- [ ] 3.1 单测覆盖：交替、枚举、排除、复杂回退、方向推断、无方向时退回原句式
- [ ] 3.2 `pnpm test:unit` 全绿；`pnpm verify` 与 `verify:typecheck-ratchet` 不回归
- [ ] 3.3 `openspec validate express-filter-rules-as-intent --strict` 通过
