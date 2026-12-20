## 1. 方向推断

- [x] 1.1 `boss-position-types.mjs` 新增 `findCommonBossPositionTypeAncestorName`：
      取一组枚举名称的最近共同祖分类，跨分类时返回空串

## 2. Prompt 改写

- [x] 2.1 `filter-prompt-builder.mjs` 新增确定性改写：纯字面量交替、枚举名称正则、
      `^(?!.*(A|B))` 简单排除；其余保留 `需匹配 /…/`
- [x] 2.2 正则表单与向导两条条件归一化都产出 `jobDirection` 与自然语言 `regexLines`
- [x] 2.3 `renderPromptFromConditions` 有方向时输出
      「职位方向：X（以下条件需全部匹配：…）」

## 3. 验证

- [x] 3.1 单测覆盖：交替、枚举、排除、复杂回退、方向推断、无方向时退回原句式
- [x] 3.2 按用户要求只跑改动部分：`filter-prompt-builder.test.mjs` +
      `boss-position-types.test.mjs` 56 passed；`build:unpack` 后目标 E2E
      「从当前字符串/正则匹配规则生成 Prompt」1 passed。全量 `pnpm test:unit` 与整套
      E2E 未跑（应用正在运行）；`pnpm verify`、`verify:typecheck-ratchet` 通过
- [x] 3.3 `openspec validate express-filter-rules-as-intent --strict` 通过
